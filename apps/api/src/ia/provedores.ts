/**
 * Porta única `AdaptadorProvedorIa` e 3 adaptadores oficiais:
 * - Anthropic (`claude`): `/v1/messages` com Prompt Caching (`cache_control: ephemeral`) e Tool Use;
 * - OpenAI (`chatgpt`): `/v1/chat/completions` com Function Calling + `/v1/audio/transcriptions` em memória;
 * - Google (`gemini`): `/v1beta/models/<modelo>:generateContent` com Function Declarations + áudio transitório em memória.
 *
 * Toda chamada HTTP de saída valida allowlist estrita de hosts oficiais (`HOSTS_OFICIAIS_IA`, RN-IA-03) e passa pelo
 * cliente anti-SSRF `@macuxi/platform-sdk/http-saida` (injetável em testes — nunca chama API paga no CI).
 */
import {
  HOSTS_OFICIAIS_IA,
  type ProvedorIa,
} from '@macuxi/platform-sdk';
import {
  criarClienteHttpSaida,
  ErroHttpSaida,
  type ClienteHttpSaida,
} from '@macuxi/platform-sdk/http-saida';

export interface DefinicaoFerramentaIa {
  readonly nome: string;
  readonly descricao: string;
  readonly parametrosSchema: Record<string, unknown>;
}

export interface ChamadaFerramentaIa {
  readonly id: string;
  readonly nome: string;
  readonly argumentos: Record<string, unknown>;
  /** Metadado opaco retornado pelo Gemini 3.x/4 (`thoughtSignature`) que precisa ser reenviado no turno `model`. */
  readonly assinaturaPensamento?: string;
}

export class ErroProvedorIa extends Error {
  constructor(
    public readonly provedor: ProvedorIa,
    public readonly statusHttp: number,
    public readonly codigoProvedor: string,
    public readonly detalheProvedor?: string,
  ) {
    super(`${provedor.toUpperCase()}_HTTP_${statusHttp}`);
    this.name = 'ErroProvedorIa';
  }
}

export interface MensagemCicloIa {
  readonly papel: 'usuario' | 'assistente' | 'ferramenta';
  readonly texto?: string;
  readonly chamadas?: readonly ChamadaFerramentaIa[];
  readonly chamada_id?: string;
  readonly ferramenta_nome?: string;
  readonly resultado_json?: string;
}

export interface UsoTokensIa {
  readonly tokens_entrada: number;
  readonly tokens_cache_leitura: number;
  readonly tokens_saida: number;
}

export interface RespostaTurnoIa {
  readonly texto: string;
  readonly chamadas: readonly ChamadaFerramentaIa[];
  readonly uso: UsoTokensIa;
}

export interface ResultadoTesteConexaoIa {
  readonly ok: boolean;
  readonly modelo_testado: string;
  readonly latencia_ms: number;
  readonly erro_codigo?: string;
  readonly mensagem: string;
}

export interface AdaptadorProvedorIa {
  readonly provedor: ProvedorIa;
  testarConexao(entrada: { modelo: string; chaveApi: string }): Promise<ResultadoTesteConexaoIa>;
  executarTurno(entrada: {
    modelo: string;
    chaveApi: string;
    sistema: string;
    mensagens: readonly MensagemCicloIa[];
    ferramentas: readonly DefinicaoFerramentaIa[];
  }): Promise<RespostaTurnoIa>;
  gerarResumoExecutivo(entrada: {
    modelo: string;
    chaveApi: string;
    promptAgregadoAnonimo: string;
  }): Promise<{ resumoMarkdown: string; uso: UsoTokensIa }>;
  /** Transcreve áudio em memória e descarta o buffer imediatamente em `finally` (RN-IA-07). */
  transcreverAudioEmMemoria?(entrada: {
    modelo: string;
    chaveApi: string;
    audioBuffer: Buffer;
    mimeType: string;
  }): Promise<string>;
}

export const TIMEOUT_ORCAMENTO_IA_MS = 25_000;
export const TIMEOUT_TESTE_IA_MS = 10_000;

/** Trava anti-SSRF extra: garante que a URL pertence exatamente ao host HTTPS oficial do provedor (RN-IA-03). */
export function validarUrlOficialProvedorIa(provedor: ProvedorIa, urlTexto: string): string {
  const url = new URL(urlTexto);
  const esperado = HOSTS_OFICIAIS_IA[provedor];
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== esperado) {
    throw new ErroHttpSaida('DESTINO_BLOQUEADO', url.host || null);
  }
  return url.toString();
}

function parseJsonSeguro(texto: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(texto);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function traduzirStatusErroProvedor(status: number): { codigo: string; mensagem: string } {
  if (status === 401 || status === 403) return { codigo: 'CHAVE_INVALIDA', mensagem: 'Chave de API recusada pelo provedor.' };
  if (status === 404) return { codigo: 'MODELO_NAO_ENCONTRADO', mensagem: 'Modelo não encontrado na conta do provedor.' };
  if (status === 429) return { codigo: 'LIMITE_PROVEDOR', mensagem: 'Limite de requisições atingido no provedor.' };
  if (status >= 500) return { codigo: 'PROVEDOR_INDISPONIVEL', mensagem: 'Provedor temporariamente indisponível.' };
  return { codigo: `HTTP_${status}`, mensagem: `Erro HTTP ${status} retornado pelo provedor.` };
}

function ehModeloGemini3Ou4(modelo: string): boolean {
  const limpo = modelo.trim().replace(/^models\//i, '');
  return /^gemini-(?:3|4)(?:\.|-|$)/i.test(limpo);
}

function ehIdSinteticoGemini(id: string | undefined): boolean {
  return !id || /^gem_\d+$/.test(id);
}

function extrairDetalheErroGoogle(corpoUtf8: string, chaveApi?: string): string | null {
  const dados = parseJsonSeguro(corpoUtf8);
  const errObj = dados.error && typeof dados.error === 'object' ? (dados.error as Record<string, unknown>) : null;
  const bruto = typeof errObj?.message === 'string' ? errObj.message : '';
  if (!bruto.trim()) return null;
  let limpo = bruto.replace(/\s+/g, ' ').trim();
  if (chaveApi && chaveApi.length >= 6) {
    limpo = limpo.split(chaveApi).join('[redigido]');
  }
  return limpo.slice(0, 160);
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Adaptador Anthropic (Claude) — Prompt Caching + Tool Use
// ---------------------------------------------------------------------------------------------------------------------

export function criarAdaptadorClaude(http?: ClienteHttpSaida): AdaptadorProvedorIa {
  const clienteTeste = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_TESTE_IA_MS, maxRedirecionamentos: 0 });
  const clienteCiclo = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_ORCAMENTO_IA_MS, maxRedirecionamentos: 0 });

  const endpoint = () => validarUrlOficialProvedorIa('claude', 'https://api.anthropic.com/v1/messages');

  return {
    provedor: 'claude',
    async testarConexao({ modelo, chaveApi }) {
      const inicio = Date.now();
      try {
        const res = await clienteTeste.requisitar({
          url: endpoint(),
          metodo: 'POST',
          chaveLimite: 'ia:claude',
          cabecalhos: {
            'content-type': 'application/json',
            'x-api-key': chaveApi,
            'anthropic-version': '2023-06-01',
          },
          corpo: JSON.stringify({
            model: modelo,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        });
        const latencia_ms = Math.max(1, Date.now() - inicio);
        if (res.status >= 200 && res.status < 300) {
          return { ok: true, modelo_testado: modelo, latencia_ms, mensagem: `Conexão validada (${latencia_ms} ms).` };
        }
        const err = traduzirStatusErroProvedor(res.status);
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: err.codigo, mensagem: err.mensagem };
      } catch (e) {
        const latencia_ms = Math.max(1, Date.now() - inicio);
        const cod = e instanceof ErroHttpSaida ? e.codigo : 'REDE';
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: cod, mensagem: 'Falha ao conectar à API da Anthropic.' };
      }
    },

    async executarTurno({ modelo, chaveApi, sistema, mensagens, ferramentas }) {
      const messages = mensagens.map((m) => {
        if (m.papel === 'usuario') return { role: 'user', content: m.texto ?? '' };
        if (m.papel === 'assistente') {
          const blocks: Record<string, unknown>[] = [];
          if (m.texto) blocks.push({ type: 'text', text: m.texto });
          for (const ch of m.chamadas ?? []) {
            blocks.push({ type: 'tool_use', id: ch.id, name: ch.nome, input: ch.argumentos });
          }
          return { role: 'assistant', content: blocks };
        }
        return {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: m.chamada_id ?? 'tool', content: m.resultado_json ?? '{}' }],
        };
      });

      const tools = ferramentas.map((f, i) => ({
        name: f.nome,
        description: f.descricao,
        input_schema: f.parametrosSchema,
        ...(i === ferramentas.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}),
      }));

      const res = await clienteCiclo.requisitar({
        url: endpoint(),
        metodo: 'POST',
        chaveLimite: 'ia:claude',
        cabecalhos: {
          'content-type': 'application/json',
          'x-api-key': chaveApi,
          'anthropic-version': '2023-06-01',
        },
        corpo: JSON.stringify({
          model: modelo,
          max_tokens: 1536,
          temperature: 0.1,
          system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
          tools,
          messages,
        }),
      });
      if (res.status < 200 || res.status >= 300) {
        const err = traduzirStatusErroProvedor(res.status);
        throw new ErroProvedorIa('claude', res.status, err.codigo);
      }
      const dados = parseJsonSeguro(res.corpo.toString('utf8'));
      const content = Array.isArray(dados.content) ? (dados.content as Record<string, unknown>[]) : [];
      const textos: string[] = [];
      const chamadas: ChamadaFerramentaIa[] = [];
      for (const b of content) {
        if (b.type === 'text' && typeof b.text === 'string') textos.push(b.text);
        if (b.type === 'tool_use' && typeof b.name === 'string') {
          chamadas.push({
            id: typeof b.id === 'string' ? b.id : `tu_${chamadas.length + 1}`,
            nome: b.name,
            argumentos: b.input && typeof b.input === 'object' ? (b.input as Record<string, unknown>) : {},
          });
        }
      }
      const usage = (dados.usage && typeof dados.usage === 'object' ? dados.usage : {}) as Record<string, unknown>;
      return {
        texto: textos.join('\n').trim(),
        chamadas,
        uso: {
          tokens_entrada: Number(usage.input_tokens ?? 0),
          tokens_cache_leitura: Number(usage.cache_read_input_tokens ?? 0),
          tokens_saida: Number(usage.output_tokens ?? 0),
        },
      };
    },

    async gerarResumoExecutivo({ modelo, chaveApi, promptAgregadoAnonimo }) {
      const turno = await this.executarTurno({
        modelo,
        chaveApi,
        sistema: 'Você é um analista comercial da Macuxi FDV. Escreva um resumo executivo objetivo em português do Brasil baseado exclusivamente nos números agregados anônimos recebidos.',
        mensagens: [{ papel: 'usuario', texto: promptAgregadoAnonimo }],
        ferramentas: [],
      });
      return { resumoMarkdown: turno.texto || 'Resumo indisponível no momento.', uso: turno.uso };
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Adaptador OpenAI (ChatGPT) — Function Calling + Transcrição em Memória
// ---------------------------------------------------------------------------------------------------------------------

export function criarAdaptadorChatGpt(http?: ClienteHttpSaida): AdaptadorProvedorIa {
  const clienteTeste = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_TESTE_IA_MS, maxRedirecionamentos: 0 });
  const clienteCiclo = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_ORCAMENTO_IA_MS, maxRedirecionamentos: 0 });

  const endpointChat = () => validarUrlOficialProvedorIa('chatgpt', 'https://api.openai.com/v1/chat/completions');
  const endpointAudio = () => validarUrlOficialProvedorIa('chatgpt', 'https://api.openai.com/v1/audio/transcriptions');

  return {
    provedor: 'chatgpt',
    async testarConexao({ modelo, chaveApi }) {
      const inicio = Date.now();
      try {
        const res = await clienteTeste.requisitar({
          url: endpointChat(),
          metodo: 'POST',
          chaveLimite: 'ia:chatgpt',
          cabecalhos: {
            'content-type': 'application/json',
            authorization: `Bearer ${chaveApi}`,
          },
          corpo: JSON.stringify({
            model: modelo,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        });
        const latencia_ms = Math.max(1, Date.now() - inicio);
        if (res.status >= 200 && res.status < 300) {
          return { ok: true, modelo_testado: modelo, latencia_ms, mensagem: `Conexão validada (${latencia_ms} ms).` };
        }
        const err = traduzirStatusErroProvedor(res.status);
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: err.codigo, mensagem: err.mensagem };
      } catch (e) {
        const latencia_ms = Math.max(1, Date.now() - inicio);
        const cod = e instanceof ErroHttpSaida ? e.codigo : 'REDE';
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: cod, mensagem: 'Falha ao conectar à API da OpenAI.' };
      }
    },

    async executarTurno({ modelo, chaveApi, sistema, mensagens, ferramentas }) {
      const messages: Record<string, unknown>[] = [{ role: 'system', content: sistema }];
      for (const m of mensagens) {
        if (m.papel === 'usuario') {
          messages.push({ role: 'user', content: m.texto ?? '' });
        } else if (m.papel === 'assistente') {
          messages.push({
            role: 'assistant',
            content: m.texto ?? null,
            ...(m.chamadas && m.chamadas.length > 0
              ? {
                  tool_calls: m.chamadas.map((ch) => ({
                    id: ch.id,
                    type: 'function',
                    function: { name: ch.nome, arguments: JSON.stringify(ch.argumentos) },
                  })),
                }
              : {}),
          });
        } else {
          messages.push({ role: 'tool', tool_call_id: m.chamada_id ?? 'tool', content: m.resultado_json ?? '{}' });
        }
      }

      const body: Record<string, unknown> = {
        model: modelo,
        temperature: 0.1,
        messages,
      };
      if (ferramentas.length > 0) {
        body.tools = ferramentas.map((f) => ({
          type: 'function',
          function: { name: f.nome, description: f.descricao, parameters: f.parametrosSchema },
        }));
      }

      const res = await clienteCiclo.requisitar({
        url: endpointChat(),
        metodo: 'POST',
        chaveLimite: 'ia:chatgpt',
        cabecalhos: {
          'content-type': 'application/json',
          authorization: `Bearer ${chaveApi}`,
        },
        corpo: JSON.stringify(body),
      });
      if (res.status < 200 || res.status >= 300) {
        const err = traduzirStatusErroProvedor(res.status);
        throw new ErroProvedorIa('chatgpt', res.status, err.codigo);
      }
      const dados = parseJsonSeguro(res.corpo.toString('utf8'));
      const choices = Array.isArray(dados.choices) ? (dados.choices as Record<string, unknown>[]) : [];
      const msg = (choices[0]?.message ?? {}) as Record<string, unknown>;
      const toolCalls = Array.isArray(msg.tool_calls) ? (msg.tool_calls as Record<string, unknown>[]) : [];
      const chamadas: ChamadaFerramentaIa[] = toolCalls.map((tc, idx) => {
        const fn = (tc.function ?? {}) as Record<string, unknown>;
        return {
          id: typeof tc.id === 'string' ? tc.id : `tc_${idx + 1}`,
          nome: typeof fn.name === 'string' ? fn.name : '',
          argumentos: typeof fn.arguments === 'string' ? parseJsonSeguro(fn.arguments) : {},
        };
      });
      const usage = (dados.usage ?? {}) as Record<string, unknown>;
      const details = (usage.prompt_tokens_details ?? {}) as Record<string, unknown>;
      return {
        texto: typeof msg.content === 'string' ? msg.content.trim() : '',
        chamadas,
        uso: {
          tokens_entrada: Number(usage.prompt_tokens ?? 0),
          tokens_cache_leitura: Number(details.cached_tokens ?? 0),
          tokens_saida: Number(usage.completion_tokens ?? 0),
        },
      };
    },

    async gerarResumoExecutivo({ modelo, chaveApi, promptAgregadoAnonimo }) {
      const turno = await this.executarTurno({
        modelo,
        chaveApi,
        sistema: 'Você é um analista comercial da Macuxi FDV. Escreva um resumo executivo objetivo em português do Brasil baseado exclusivamente nos números agregados anônimos recebidos.',
        mensagens: [{ papel: 'usuario', texto: promptAgregadoAnonimo }],
        ferramentas: [],
      });
      return { resumoMarkdown: turno.texto || 'Resumo indisponível no momento.', uso: turno.uso };
    },

    async transcreverAudioEmMemoria({ chaveApi, audioBuffer, mimeType }) {
      const boundary = `----macuxiIaAudio${Date.now()}`;
      try {
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'webm';
        const cabecalhoArquivo = Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="voz.${ext}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
          'utf8',
        );
        const corpoModelo = Buffer.from(
          `\r\n--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\ngpt-4o-mini-transcribe\r\n` +
            `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\npt\r\n--${boundary}--\r\n`,
          'utf8',
        );
        const multipart = Buffer.concat([cabecalhoArquivo, audioBuffer, corpoModelo]);
        const res = await clienteCiclo.requisitar({
          url: endpointAudio(),
          metodo: 'POST',
          chaveLimite: 'ia:chatgpt-audio',
          cabecalhos: {
            'content-type': `multipart/form-data; boundary=${boundary}`,
            authorization: `Bearer ${chaveApi}`,
          },
          corpo: multipart,
        });
        if (res.status < 200 || res.status >= 300) throw new Error(`CHATGPT_AUDIO_HTTP_${res.status}`);
        const dados = parseJsonSeguro(res.corpo.toString('utf8'));
        return typeof dados.text === 'string' ? dados.text.trim() : '';
      } finally {
        // RN-IA-07: descarte imediato do áudio em memória
        audioBuffer.fill(0);
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Adaptador Google (Gemini) — Function Declarations + Áudio Transitório em Memória
// ---------------------------------------------------------------------------------------------------------------------

export function criarAdaptadorGemini(http?: ClienteHttpSaida): AdaptadorProvedorIa {
  const clienteTeste = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_TESTE_IA_MS, maxRedirecionamentos: 0 });
  const clienteCiclo = http ?? criarClienteHttpSaida({ timeoutMs: TIMEOUT_ORCAMENTO_IA_MS, maxRedirecionamentos: 0 });

  const endpoint = (modelo: string) =>
    validarUrlOficialProvedorIa(
      'gemini',
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`,
    );

  return {
    provedor: 'gemini',
    async testarConexao({ modelo, chaveApi }) {
      const inicio = Date.now();
      try {
        const res = await clienteTeste.requisitar({
          url: endpoint(modelo),
          metodo: 'POST',
          chaveLimite: 'ia:gemini',
          cabecalhos: {
            'content-type': 'application/json',
            'x-goog-api-key': chaveApi,
          },
          corpo: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
            generationConfig: { maxOutputTokens: 64 },
          }),
        });
        const latencia_ms = Math.max(1, Date.now() - inicio);
        if (res.status >= 200 && res.status < 300) {
          return { ok: true, modelo_testado: modelo, latencia_ms, mensagem: `Conexão validada (${latencia_ms} ms).` };
        }
        const err = traduzirStatusErroProvedor(res.status);
        const detalhe = res.status === 404 || res.status === 400 ? extrairDetalheErroGoogle(res.corpo.toString('utf8'), chaveApi) : null;
        const mensagem = detalhe ? `${err.mensagem} (${detalhe})` : err.mensagem;
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: err.codigo, mensagem };
      } catch (e) {
        const latencia_ms = Math.max(1, Date.now() - inicio);
        const cod = e instanceof ErroHttpSaida ? e.codigo : 'REDE';
        return { ok: false, modelo_testado: modelo, latencia_ms, erro_codigo: cod, mensagem: 'Falha ao conectar à API do Gemini.' };
      }
    },

    async executarTurno({ modelo, chaveApi, sistema, mensagens, ferramentas }) {
      const contents: Array<{ role: 'user' | 'model'; parts: Record<string, unknown>[] }> = [];
      let ultimoFoiFerramenta = false;

      for (const m of mensagens) {
        if (m.papel === 'usuario') {
          contents.push({ role: 'user', parts: [{ text: m.texto ?? '' }] });
          ultimoFoiFerramenta = false;
        } else if (m.papel === 'assistente') {
          const parts: Record<string, unknown>[] = [];
          if (m.texto) parts.push({ text: m.texto });
          for (const ch of m.chamadas ?? []) {
            const idReal = !ehIdSinteticoGemini(ch.id) ? ch.id : undefined;
            parts.push({
              functionCall: {
                ...(idReal ? { id: idReal } : {}),
                name: ch.nome,
                args: ch.argumentos,
              },
              ...(ch.assinaturaPensamento ? { thoughtSignature: ch.assinaturaPensamento } : {}),
            });
          }
          contents.push({ role: 'model', parts });
          ultimoFoiFerramenta = false;
        } else {
          const idReal = !ehIdSinteticoGemini(m.chamada_id) ? m.chamada_id : undefined;
          const parteResposta: Record<string, unknown> = {
            functionResponse: {
              ...(idReal ? { id: idReal } : {}),
              name: m.ferramenta_nome ?? 'ferramenta',
              response: parseJsonSeguro(m.resultado_json ?? '{}'),
            },
          };
          if (ultimoFoiFerramenta && contents.length > 0) {
            contents[contents.length - 1]!.parts.push(parteResposta);
          } else {
            contents.push({ role: 'user', parts: [parteResposta] });
            ultimoFoiFerramenta = true;
          }
        }
      }

      const generationConfig: Record<string, unknown> = ehModeloGemini3Ou4(modelo)
        ? { maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'LOW' } }
        : { temperature: 0.1, maxOutputTokens: 4096 };

      const body: Record<string, unknown> = {
        systemInstruction: { parts: [{ text: sistema }] },
        contents,
        generationConfig,
      };
      if (ferramentas.length > 0) {
        body.tools = [
          {
            functionDeclarations: ferramentas.map((f) => ({
              name: f.nome,
              description: f.descricao,
              parameters: f.parametrosSchema,
            })),
          },
        ];
      }

      const res = await clienteCiclo.requisitar({
        url: endpoint(modelo),
        metodo: 'POST',
        chaveLimite: 'ia:gemini',
        cabecalhos: {
          'content-type': 'application/json',
          'x-goog-api-key': chaveApi,
        },
        corpo: JSON.stringify(body),
      });
      if (res.status < 200 || res.status >= 300) {
        const err = traduzirStatusErroProvedor(res.status);
        const detalhe = extrairDetalheErroGoogle(res.corpo.toString('utf8'), chaveApi) ?? undefined;
        throw new ErroProvedorIa('gemini', res.status, err.codigo, detalhe);
      }
      const dados = parseJsonSeguro(res.corpo.toString('utf8'));
      const candidates = Array.isArray(dados.candidates) ? (dados.candidates as Record<string, unknown>[]) : [];
      const content = (candidates[0]?.content ?? {}) as Record<string, unknown>;
      const parts = Array.isArray(content.parts) ? (content.parts as Record<string, unknown>[]) : [];
      const textos: string[] = [];
      const chamadas: ChamadaFerramentaIa[] = [];
      for (const p of parts) {
        if (typeof p.text === 'string' && p.thought !== true) textos.push(p.text);
        if (p.functionCall && typeof p.functionCall === 'object') {
          const fc = p.functionCall as Record<string, unknown>;
          if (typeof fc.name === 'string') {
            const idReal = typeof fc.id === 'string' && fc.id.trim().length > 0 ? fc.id.trim() : `gem_${chamadas.length + 1}`;
            const assinaturaPensamento =
              typeof p.thoughtSignature === 'string' && p.thoughtSignature.trim().length > 0
                ? p.thoughtSignature.trim()
                : undefined;
            chamadas.push({
              id: idReal,
              nome: fc.name,
              argumentos: fc.args && typeof fc.args === 'object' ? (fc.args as Record<string, unknown>) : {},
              ...(assinaturaPensamento ? { assinaturaPensamento } : {}),
            });
          }
        }
      }
      const usage = (dados.usageMetadata ?? {}) as Record<string, unknown>;
      return {
        texto: textos.join('\n').trim(),
        chamadas,
        uso: {
          tokens_entrada: Number(usage.promptTokenCount ?? 0),
          tokens_cache_leitura: Number(usage.cachedContentTokenCount ?? 0),
          tokens_saida: Number(usage.candidatesTokenCount ?? 0),
        },
      };
    },

    async gerarResumoExecutivo({ modelo, chaveApi, promptAgregadoAnonimo }) {
      const turno = await this.executarTurno({
        modelo,
        chaveApi,
        sistema: 'Você é um analista comercial da Macuxi FDV. Escreva um resumo executivo objetivo em português do Brasil baseado exclusivamente nos números agregados anônimos recebidos.',
        mensagens: [{ papel: 'usuario', texto: promptAgregadoAnonimo }],
        ferramentas: [],
      });
      return { resumoMarkdown: turno.texto || 'Resumo indisponível no momento.', uso: turno.uso };
    },

    async transcreverAudioEmMemoria({ modelo, chaveApi, audioBuffer, mimeType }) {
      try {
        const res = await clienteCiclo.requisitar({
          url: endpoint(modelo),
          metodo: 'POST',
          chaveLimite: 'ia:gemini-audio',
          cabecalhos: {
            'content-type': 'application/json',
            'x-goog-api-key': chaveApi,
          },
          corpo: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: 'Transcreva fielmente em português do Brasil o áudio de pedido comercial abaixo. Devolva apenas o texto transcrito.' },
                  { inlineData: { mimeType, data: audioBuffer.toString('base64') } },
                ],
              },
            ],
          }),
        });
        if (res.status < 200 || res.status >= 300) {
          const err = traduzirStatusErroProvedor(res.status);
          const detalhe = extrairDetalheErroGoogle(res.corpo.toString('utf8'), chaveApi) ?? undefined;
          throw new ErroProvedorIa('gemini', res.status, err.codigo, detalhe);
        }
        const dados = parseJsonSeguro(res.corpo.toString('utf8'));
        const candidates = Array.isArray(dados.candidates) ? (dados.candidates as Record<string, unknown>[]) : [];
        const content = (candidates[0]?.content ?? {}) as Record<string, unknown>;
        const parts = Array.isArray(content.parts) ? (content.parts as Record<string, unknown>[]) : [];
        return parts
          .filter((p) => p.thought !== true)
          .map((p) => (typeof p.text === 'string' ? p.text : ''))
          .join(' ')
          .trim();
      } finally {
        // RN-IA-07: descarte imediato do áudio em memória
        audioBuffer.fill(0);
      }
    },
  };
}

export type MapaAdaptadoresIa = Readonly<Record<ProvedorIa, AdaptadorProvedorIa>>;

export function criarAdaptadoresIaPadrao(http?: ClienteHttpSaida): MapaAdaptadoresIa {
  return {
    claude: criarAdaptadorClaude(http),
    chatgpt: criarAdaptadorChatGpt(http),
    gemini: criarAdaptadorGemini(http),
  };
}
