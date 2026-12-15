/**
 * Testes unitários e de integração da API do Assistente IA (ADR 0090, RF-IA-01..08, RN-IA-01..12).
 *
 * REGRA: 100% dublês/mocks — ZERO chamada a APIs pagas externas no CI.
 * Cobre:
 * - Cofre AES-256-GCM + HKDF-SHA256 (cifrar, decifrar, AAD inválido falha, versão ausente falha, zero vazamento);
 * - Os 3 adaptadores oficiais (Claude com Prompt Caching + Tool Use, ChatGPT com Function Calling + Áudio em memória,
 *   Gemini com Function Declarations + Áudio em memória) + trava anti-SSRF de hosts oficiais;
 * - Rotas Superadmin `/v1/plataforma/ia/*` (config sem cifra, salvar/trocar chave, testar conexão, revogar com senha,
 *   travas, cotas de empresa/usuário, monitoramento nos 4 períodos, resumo executivo 100% agregado anônimo);
 * - Rota `POST /v1/vendedor/orcamentos/gerar-ia`:
 *   - Regra 7 (`RN-IA-06`): Promotor recebe `403 PROIBIDO_PROMOTOR` ANTES de chamar qualquer provedor de IA;
 *   - Travas (`RN-IA-04`/`05`): teto global 100% (`429 IA_TETO_GLOBAL_ATINGIDO`), cota de usuário (`429 IA_COTA_USUARIO_ATINGIDA`);
 *   - Tool calling fechado (`RN-IA-08`/`09`, `RN-VEN-15`, `RN-VEN-42`, `RN-CORE-18`): preço por unidade base + Caixa Master,
 *     zero custo exposto, alertas padronizados e 100% LGPD (telemetria gravada sem prompt bruto, sem áudio e sem PII).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { AcessoBanco, ClienteBanco, ProvedorIa } from '@macuxi/platform-sdk';
import { carregarChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import type { ClienteHttpSaida, PedidoHttpSaida } from '@macuxi/platform-sdk/http-saida';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { MODULOS_API } from '../src/modulos';
import { cifrarChaveProvedorIa, decifrarChaveProvedorIa } from '../src/ia/cofre';
import { montarRascunhoDeterministico, type ClienteCarteiraIa, type FonteDadosFerramentasIa, type ProdutoCatalogoIa } from '../src/ia/ferramentas';
import {
  criarAdaptadorChatGpt,
  criarAdaptadorClaude,
  criarAdaptadorGemini,
  validarUrlOficialProvedorIa,
  type AdaptadorProvedorIa,
  type MapaAdaptadoresIa,
} from '../src/ia/provedores';
import type { FontePortalIa, ProvedorCifraBanco } from '../src/ia/rotas-portal';
import type { ContextoExecucaoIaBanco, FonteExecucaoIa, TelemetriaAnonimaIa } from '../src/ia/rotas-vendedor';

const CHAVE_MESTRA_B64 = randomBytes(32).toString('base64');
const CHAVES_TESTE = carregarChavesSegredos({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_B64 });

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_VENDEDOR = '22222222-2222-4222-8222-222222222222';
const USER_PROMOTOR = '33333333-3333-4333-8333-333333333333';
const CLIENTE_ID = '44444444-4444-4444-8444-444444444444';
const FILIAL_ID = '55555555-5555-4555-8555-555555555555';
const PROD_1 = '66666666-6666-4666-8666-666666666661';
const PROD_2 = '66666666-6666-4666-8666-666666666662';
const CONFIG_CLAUDE_ID = '77777777-7777-4777-8777-777777777771';

function criarBancoMock(): AcessoBanco & {
  verificar(): Promise<void>;
  fechar(): Promise<void>;
  horizonteSync(): Promise<Date>;
  instanteSync(): Promise<Date>;
} {
  const db: ClienteBanco = {
    query: async () => ({ rows: [], rowCount: 0 }),
  };
  return {
    comTenant: async (_t, fn) => fn(db),
    semTenant: async (fn) => fn(db),
    verificar: async () => {},
    fechar: async () => {},
    horizonteSync: async () => new Date('2026-09-01T00:00:00Z'),
    instanteSync: async () => new Date('2026-12-05T22:00:00Z'),
  };
}

describe('Assistente IA — Cofre AES-256-GCM + HKDF-SHA256 (RN-IA-02)', () => {
  it('cifra e decifra chave com AAD do provedor e bloqueia adulteração ou outro provedor', () => {
    const segredo = 'sk-ant-api03-segredo-ultra-confidencial';
    const cifrada = cifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'claude',
      configId: CONFIG_CLAUDE_ID,
      chaveApi: segredo,
    });
    expect(cifrada.iv).toHaveLength(12);
    expect(cifrada.tag).toHaveLength(16);
    expect(cifrada.cifrado.toString('utf8')).not.toContain(segredo);

    const ok = decifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'claude',
      configId: CONFIG_CLAUDE_ID,
      ...cifrada,
    });
    expect(ok).toBe(segredo);

    // AAD trocado (outro provedor) nunca decifra
    const outroProvedor = decifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'chatgpt',
      configId: CONFIG_CLAUDE_ID,
      ...cifrada,
    });
    expect(outroProvedor).toBeNull();

    // Versão inexistente nunca decifra
    const versaoErrada = decifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'claude',
      configId: CONFIG_CLAUDE_ID,
      ...cifrada,
      versao: 99,
    });
    expect(versaoErrada).toBeNull();
  });
});

describe('Assistente IA — 3 Adaptadores Oficiais e Anti-SSRF (RN-IA-01/03/07)', () => {
  it('RN-IA-03: bloqueia qualquer host fora da allowlist HTTPS oficial', () => {
    expect(() => validarUrlOficialProvedorIa('claude', 'http://api.anthropic.com/v1/messages')).toThrow();
    expect(() => validarUrlOficialProvedorIa('claude', 'https://evil.example.com/v1/messages')).toThrow();
    expect(() => validarUrlOficialProvedorIa('chatgpt', 'https://169.254.169.254/latest/meta-data')).toThrow();
    expect(validarUrlOficialProvedorIa('gemini', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent')).toContain('generativelanguage.googleapis.com');
  });

  it('Claude: envia x-api-key, cache_control ephemeral e interpreta tool_use + cache_read_input_tokens', async () => {
    const pedidos: PedidoHttpSaida[] = [];
    const http: ClienteHttpSaida = {
      async requisitar(p) {
        pedidos.push(p);
        return {
          status: 200,
          cabecalhos: {},
          corpo: Buffer.from(
            JSON.stringify({
              content: [
                { type: 'text', text: 'Consultando catálogo' },
                { type: 'tool_use', id: 'tu_1', name: 'buscar_produtos_catalogo', input: { cliente_id: CLIENTE_ID, consulta: 'filtro' } },
              ],
              usage: { input_tokens: 500, cache_read_input_tokens: 300, output_tokens: 120 },
            }),
          ),
        };
      },
    };
    const claude = criarAdaptadorClaude(http);
    const turno = await claude.executarTurno({
      modelo: 'claude-haiku-5-5',
      chaveApi: 'sk-ant-test-key',
      sistema: 'Sistema teste',
      mensagens: [{ papel: 'usuario', texto: 'Quero filtro' }],
      ferramentas: [{ nome: 'buscar_produtos_catalogo', descricao: 'Busca', parametrosSchema: { type: 'object' } }],
    });
    expect(pedidos[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(pedidos[0]!.cabecalhos?.['x-api-key']).toBe('sk-ant-test-key');
    expect(String(pedidos[0]!.corpo)).toContain('"cache_control":{"type":"ephemeral"}');
    expect(turno.chamadas).toHaveLength(1);
    expect(turno.chamadas[0]!.nome).toBe('buscar_produtos_catalogo');
    expect(turno.uso).toEqual({ tokens_entrada: 500, tokens_cache_leitura: 300, tokens_saida: 120 });
  });

  it('ChatGPT: envia Bearer, interpreta tool_calls e zera buffer de áudio em memória após transcrever (RN-IA-07)', async () => {
    const http: ClienteHttpSaida = {
      async requisitar(p) {
        if (p.url.includes('/audio/transcriptions')) {
          return { status: 200, cabecalhos: {}, corpo: Buffer.from(JSON.stringify({ text: 'Duas caixas de filtro hilux' })) };
        }
        return {
          status: 200,
          cabecalhos: {},
          corpo: Buffer.from(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [{ id: 'tc_1', function: { name: 'buscar_clientes_carteira', arguments: '{"termo":"Alfa"}' } }],
                  },
                },
              ],
              usage: { prompt_tokens: 400, prompt_tokens_details: { cached_tokens: 100 }, completion_tokens: 80 },
            }),
          ),
        };
      },
    };
    const chatgpt = criarAdaptadorChatGpt(http);
    const turno = await chatgpt.executarTurno({
      modelo: 'gpt-4.1-mini',
      chaveApi: 'sk-proj-test-key',
      sistema: 'Sistema',
      mensagens: [{ papel: 'usuario', texto: 'Alfa' }],
      ferramentas: [],
    });
    expect(turno.chamadas[0]!.nome).toBe('buscar_clientes_carteira');
    expect(turno.uso.tokens_cache_leitura).toBe(100);

    const buf = Buffer.from('audio-bruto-sensivel-teste');
    const texto = await chatgpt.transcreverAudioEmMemoria!({
      modelo: 'gpt-4.1-mini',
      chaveApi: 'sk-proj-test-key',
      audioBuffer: buf,
      mimeType: 'audio/webm',
    });
    expect(texto).toBe('Duas caixas de filtro hilux');
    // RN-IA-07: buffer zerado imediatamente
    expect(buf.every((b) => b === 0)).toBe(true);
  });

  it('Gemini 3.5/3.8: preserva thoughtSignature + id em multi-turno, agrupa functionResponse paralelo, omite temperature, filtra thought e diagnostica 404', async () => {
    const corposEnviados: Record<string, unknown>[] = [];
    const urlsEnviadas: string[] = [];
    let chamada = 0;

    const http: ClienteHttpSaida = {
      async requisitar(p) {
        urlsEnviadas.push(p.url);
        corposEnviados.push(JSON.parse(String(p.corpo ?? '{}')) as Record<string, unknown>);
        chamada += 1;

        if (chamada === 1) {
          // Turno 1: Gemini 3.5 retorna pensamento interno (thought: true) + 2 functionCalls paralelos com id real e thoughtSignature
          return {
            status: 200,
            cabecalhos: {},
            corpo: Buffer.from(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      parts: [
                        { text: 'raciocínio interno secreto que não deve aparecer', thought: true },
                        { text: 'Consultando cliente e catálogo.' },
                        {
                          functionCall: { id: 'call_cli_1', name: 'buscar_clientes_carteira', args: { termo: 'Oficina' } },
                          thoughtSignature: 'sig-turno-1-a',
                        },
                        {
                          functionCall: { id: 'call_prod_2', name: 'buscar_produtos_catalogo', args: { cliente_id: CLIENTE_ID, consulta: 'hilux' } },
                          thoughtSignature: 'sig-turno-1-b',
                        },
                      ],
                    },
                  },
                ],
                usageMetadata: { promptTokenCount: 300, cachedContentTokenCount: 80, candidatesTokenCount: 95 },
              }),
            ),
          };
        }

        if (chamada === 2) {
          // Turno 2 com gemini-3.8-flash: recebe model com id+thoughtSignature e user com 2 functionResponse agrupados
          return {
            status: 200,
            cabecalhos: {},
            corpo: Buffer.from(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      parts: [
                        { text: 'pensamento final oculto', thought: true },
                        {
                          functionCall: {
                            id: 'call_rasc_3',
                            name: 'montar_rascunho_orcamento',
                            args: { cliente_id: CLIENTE_ID, itens: [{ product_id: PROD_1, unidade: 'CX', quantidade: 2 }] },
                          },
                          thoughtSignature: 'sig-turno-2',
                        },
                      ],
                    },
                  },
                ],
                usageMetadata: { promptTokenCount: 450, cachedContentTokenCount: 120, candidatesTokenCount: 110 },
              }),
            ),
          };
        }

        // Chamada 3: testarConexao com 404 do Google (modelo indisponível para a chave)
        return {
          status: 404,
          cabecalhos: {},
          corpo: Buffer.from(
            JSON.stringify({
              error: {
                code: 404,
                message: 'models/gemini-2.5-flash is no longer available to new users',
                status: 'NOT_FOUND',
              },
            }),
          ),
        };
      },
    };

    const gemini = criarAdaptadorGemini(http);

    // Turno 1: gemini-3.5-flash-lite
    const turno1 = await gemini.executarTurno({
      modelo: 'gemini-3.5-flash-lite',
      chaveApi: 'AIzaSyTestKey123',
      sistema: 'Sistema',
      mensagens: [{ papel: 'usuario', texto: 'Quero 2 caixas de filtro Hilux para Oficina' }],
      ferramentas: [{ nome: 'buscar_clientes_carteira', descricao: 'Clientes', parametrosSchema: { type: 'object' } }],
    });

    expect(urlsEnviadas[0]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(turno1.texto).toBe('Consultando cliente e catálogo.');
    expect(turno1.texto).not.toContain('raciocínio interno');
    expect(turno1.chamadas).toEqual([
      {
        id: 'call_cli_1',
        nome: 'buscar_clientes_carteira',
        argumentos: { termo: 'Oficina' },
        assinaturaPensamento: 'sig-turno-1-a',
      },
      {
        id: 'call_prod_2',
        nome: 'buscar_produtos_catalogo',
        argumentos: { cliente_id: CLIENTE_ID, consulta: 'hilux' },
        assinaturaPensamento: 'sig-turno-1-b',
      },
    ]);
    const genCfg1 = corposEnviados[0]!.generationConfig as Record<string, unknown>;
    expect(genCfg1.maxOutputTokens).toBe(4096);
    expect(genCfg1.temperature).toBeUndefined();
    expect(genCfg1.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });

    // Turno 2: gemini-3.8-flash reenviando model (id + thoughtSignature) e 2 functionResponses agrupados no mesmo turno user
    const turno2 = await gemini.executarTurno({
      modelo: 'gemini-3.8-flash',
      chaveApi: 'AIzaSyTestKey123',
      sistema: 'Sistema',
      mensagens: [
        { papel: 'usuario', texto: 'Quero 2 caixas de filtro Hilux para Oficina' },
        { papel: 'assistente', texto: turno1.texto, chamadas: turno1.chamadas },
        { papel: 'ferramenta', chamada_id: 'call_cli_1', ferramenta_nome: 'buscar_clientes_carteira', resultado_json: '{"clientes":[]}' },
        { papel: 'ferramenta', chamada_id: 'call_prod_2', ferramenta_nome: 'buscar_produtos_catalogo', resultado_json: '{"produtos":[]}' },
      ],
      ferramentas: [],
    });

    expect(urlsEnviadas[1]).toContain('/models/gemini-3.8-flash:generateContent');
    expect(turno2.texto).toBe('');
    expect(turno2.chamadas[0]!.id).toBe('call_rasc_3');
    expect(turno2.chamadas[0]!.assinaturaPensamento).toBe('sig-turno-2');

    const contents2 = corposEnviados[1]!.contents as Array<{ role: string; parts: Record<string, unknown>[] }>;
    // 3 turnos exatos: user → model (com 2 functionCalls + thoughtSignature) → UM ÚNICO user (com 2 functionResponses paralelos)
    expect(contents2).toHaveLength(3);
    expect(contents2[1]!.role).toBe('model');
    expect(contents2[1]!.parts).toEqual([
      { text: 'Consultando cliente e catálogo.' },
      {
        functionCall: { id: 'call_cli_1', name: 'buscar_clientes_carteira', args: { termo: 'Oficina' } },
        thoughtSignature: 'sig-turno-1-a',
      },
      {
        functionCall: { id: 'call_prod_2', name: 'buscar_produtos_catalogo', args: { cliente_id: CLIENTE_ID, consulta: 'hilux' } },
        thoughtSignature: 'sig-turno-1-b',
      },
    ]);
    expect(contents2[2]!.role).toBe('user');
    expect(contents2[2]!.parts).toEqual([
      { functionResponse: { id: 'call_cli_1', name: 'buscar_clientes_carteira', response: { clientes: [] } } },
      { functionResponse: { id: 'call_prod_2', name: 'buscar_produtos_catalogo', response: { produtos: [] } } },
    ]);

    // Teste de conexão: maxOutputTokens=64 + extração de diagnóstico real em HTTP 404
    const teste404 = await gemini.testarConexao({ modelo: 'gemini-2.5-flash', chaveApi: 'AIzaSyTestKey123' });
    const genCfgTeste = corposEnviados[2]!.generationConfig as Record<string, unknown>;
    expect(genCfgTeste.maxOutputTokens).toBe(64);
    expect(teste404.ok).toBe(false);
    expect(teste404.erro_codigo).toBe('MODELO_NAO_ENCONTRADO');
    expect(teste404.mensagem).toContain('no longer available to new users');
  });
});

describe('Assistente IA — Domínio Determinístico Caixa Master e Alertas (RN-IA-09, RN-VEN-15, RN-VEN-42)', () => {
  it('calcula preço por unidade base × fator Caixa Master em centavos e agrega alertas sem duplicar', () => {
    const cliente: ClienteCarteiraIa = {
      id: CLIENTE_ID,
      codigo: 'CLI-01',
      nome: 'Oficina Modelo',
      filial_id: FILIAL_ID,
      tabela_preco_id: null,
      tabela_preco_nome: 'Atacado',
      bloqueado: false,
      cadastro_incompleto: false,
      limite_disponivel_cents: 50_000,
      inadimplente: false,
    };
    const p1: ProdutoCatalogoIa = {
      product_id: PROD_1,
      sku: 'FLT-100',
      nome: 'Filtro de Óleo Hilux',
      aplicacao: 'Hilux 2.8',
      unidade_base: 'UN',
      caixa_master_unidade: 'CX',
      caixa_master_fator: 12,
      preco_unitario_cents: 2500, // R$ 25,00 por UN => CX c/ 12 = R$ 300,00 (30.000 cents)
      estoque_disponivel_base: 10, // menor que 24 UN base (2 CX) => gera alerta de estoque
    };
    const rascunho = montarRascunhoDeterministico({
      telemetriaId: randomUUID(),
      cliente,
      produtosPorId: new Map([[PROD_1, p1]]),
      itensSolicitados: [{ product_id: PROD_1, unidade: 'CX', quantidade: 2 }],
      pagamento: { forma_pagamento_id: null, forma_pagamento_nome: null, prazo_pagamento_id: null, prazo_pagamento_nome: null },
      cotaUsuario: { usado_mes: 1, limite_mes: 300 },
    });
    expect(rascunho.itens[0]!.fator_embalagem).toBe(12);
    expect(rascunho.itens[0]!.quantidade_base).toBe(24);
    expect(rascunho.itens[0]!.preco_unitario_cents).toBe(2500);
    expect(rascunho.itens[0]!.preco_embalagem_cents).toBe(30_000);
    expect(rascunho.itens[0]!.subtotal_cents).toBe(60_000);
    expect(rascunho.total_cents).toBe(60_000);
    // Estoque insuficiente + acima do limite de crédito (50.000 cents)
    expect(rascunho.alertas.map((a) => a.tipo)).toEqual(['estoque', 'credito']);
  });

  it('RN-CAT-20 / Frente B: aplica preço próprio da Caixa Master quando cadastrado na tabela e suporta unidade até 10 caracteres', () => {
    const cliente: ClienteCarteiraIa = {
      id: CLIENTE_ID,
      codigo: 'CLI-02',
      nome: 'Auto Peças Manaus',
      filial_id: FILIAL_ID,
      tabela_preco_id: null,
      tabela_preco_nome: 'Atacado',
      bloqueado: false,
      cadastro_incompleto: false,
      limite_disponivel_cents: 500_000,
      inadimplente: false,
    };
    const p1: ProdutoCatalogoIa = {
      product_id: PROD_1,
      sku: 'OLE-5W30',
      nome: 'Óleo Sintético 5W30',
      aplicacao: 'Linha leve',
      unidade_base: 'UN',
      caixa_master_unidade: 'CAIXAMAST',
      caixa_master_fator: 12,
      preco_unitario_cents: 2500, // UN = R$ 25,00 (fallback seria R$ 300,00)
      preco_caixa_master_cents: 27_600, // Preço próprio da Caixa Master = R$ 276,00
      estoque_disponivel_base: 100,
    };
    const rascunho = montarRascunhoDeterministico({
      telemetriaId: randomUUID(),
      cliente,
      produtosPorId: new Map([[PROD_1, p1]]),
      itensSolicitados: [{ product_id: PROD_1, unidade: 'caixamast', quantidade: 2 }],
      pagamento: { forma_pagamento_id: null, forma_pagamento_nome: null, prazo_pagamento_id: null, prazo_pagamento_nome: null },
      cotaUsuario: { usado_mes: 1, limite_mes: 300 },
    });
    expect(rascunho.itens[0]!.unidade).toBe('CAIXAMAST');
    expect(rascunho.itens[0]!.preco_unitario_cents).toBe(2500);
    expect(rascunho.itens[0]!.preco_embalagem_cents).toBe(27_600);
    expect(rascunho.itens[0]!.subtotal_cents).toBe(55_200);
    expect(rascunho.total_cents).toBe(55_200);
    expect(rascunho.alertas).toEqual([]);
  });
});

describe('Assistente IA — Rotas API (Portal Superadmin + Vendedor + Regra 7 Promotor + LGPD)', () => {
  function montarAmbienteTeste(op: {
    cargo?: 'vendedor' | 'promotor';
    permissoes?: string[];
    gastoGlobalMicroUsd?: number;
    usoUsuarioMes?: number;
    aposProvedor?: 'cota' | 'carteira' | 'empresa' | 'teto' | 'troca' | 'revogado' | 'vinculo' | 'compra';
    complemento?: boolean;
    cotaUsuario?: number;
    empresaHabilitada?: boolean;
  } = {}) {
    const cifradaClaude = cifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'claude',
      configId: CONFIG_CLAUDE_ID,
      chaveApi: 'sk-ant-api03-chave-secreta-teste',
    });

    const telemetriasGravadas: TelemetriaAnonimaIa[] = [];
    const chamadasAdaptador = vi.fn();

    let turnoIdx = 0;
    const adaptadorMock: AdaptadorProvedorIa = {
      provedor: 'claude',
      async testarConexao({ modelo }) {
        return { ok: true, modelo_testado: modelo, latencia_ms: 42, mensagem: 'Conexão validada (42 ms).' };
      },
      async executarTurno(entrada) {
        chamadasAdaptador(entrada);
        turnoIdx += 1;
        if (op.complemento && turnoIdx === 1) {
          return {
            texto: '',
            chamadas: [{ id: 'c1', nome: 'sugerir_cross_sell_e_mix',
              argumentos: { cliente_id: CLIENTE_ID, modo: 'cross_sell_ultima_compra' } }],
            uso: { tokens_entrada: 600, tokens_cache_leitura: 200, tokens_saida: 90 },
          };
        }
        if (turnoIdx === 1) {
          return {
            texto: '',
            chamadas: [
              { id: 'c1', nome: 'buscar_clientes_carteira', argumentos: { termo: 'Oficina' } },
              { id: 'c2', nome: 'buscar_produtos_catalogo', argumentos: { cliente_id: CLIENTE_ID, pecas: [{ consulta: 'filtro óleo', quantidade: 1, unidade: 'CX', veiculo: { modelo: 'Hilux' } }] } },
            ],
            uso: { tokens_entrada: 600, tokens_cache_leitura: 200, tokens_saida: 90 },
          };
        }
        return {
          texto: 'Rascunho pronto.',
          chamadas: [
            {
              id: 'c3',
              nome: 'montar_rascunho_orcamento',
              argumentos: {
                cliente_id: CLIENTE_ID,
                itens: [{ product_id: PROD_1, unidade: 'CX', quantidade: 1, justificativa_curta: 'Pedido do cliente' }],
              },
            },
          ],
          uso: { tokens_entrada: 700, tokens_cache_leitura: 400, tokens_saida: 110 },
        };
      },
      async gerarResumoExecutivo({ promptAgregadoAnonimo }) {
        chamadasAdaptador({ resumoPrompt: promptAgregadoAnonimo });
        return {
          resumoMarkdown: '- 42 orçamentos gerados com 71% de conversão.\n- Principal termo técnico: filtro.',
          uso: { tokens_entrada: 300, tokens_cache_leitura: 0, tokens_saida: 80 },
        };
      },
    };

    const adaptadores: MapaAdaptadoresIa = {
      claude: adaptadorMock,
      chatgpt: { ...adaptadorMock, provedor: 'chatgpt' },
      gemini: { ...adaptadorMock, provedor: 'gemini' },
    };

    const provedorSalvo: ProvedorCifraBanco = {
      id: CONFIG_CLAUDE_ID,
      provedor: 'claude',
      ativo: true,
      modelo_padrao: 'claude-haiku-5-5',
      modelo_complexo: 'claude-sonnet-5-5',
      modelo_customizado_id: null,
      chave_api_cifrada_b64: cifradaClaude.cifrado.toString('base64'),
      chave_api_iv_b64: cifradaClaude.iv.toString('base64'),
      chave_api_tag_b64: cifradaClaude.tag.toString('base64'),
      chave_versao: cifradaClaude.versao,
    };

    const fontePortal: FontePortalIa = {
      painelConfig: async () => ({
        provedores: [
          {
            id: CONFIG_CLAUDE_ID,
            provedor: 'claude',
            ativo: true,
            modelo_padrao: 'claude-haiku-5-5',
            modelo_complexo: 'claude-sonnet-5-5',
            modelo_customizado_id: null,
            chave_configurada: true,
            chave_prefixo: 'sk-ant-a...',
            ultimo_teste_em: null,
            ultimo_teste_ok: null,
            ultimo_teste_latencia_ms: null,
          },
        ],
        travas: {
          teto_mensal_usd_cents: 50_000,
          cambio_usd_brl_milesimos: 5800,
          alerta_percentual: 80,
          pausar_automaticamente_100: true,
          cota_mensal_usuario_padrao: 300,
          gasto_mes_micro_usd: 100_000,
        },
      }),
      salvarProvedor: async (_sid, dados) => ({
        id: CONFIG_CLAUDE_ID,
        provedor: dados.provedor as ProvedorIa,
        ativo: Boolean(dados.definir_como_ativo ?? true),
        modelo_padrao: String(dados.modelo_padrao),
        modelo_complexo: String(dados.modelo_complexo),
        modelo_customizado_id: (dados.modelo_customizado_id as string | null) ?? null,
        chave_configurada: true,
        chave_prefixo: String(dados.chave_api_prefixo ?? 'sk-ant-a...'),
        ultimo_teste_em: null,
        ultimo_teste_ok: null,
        ultimo_teste_latencia_ms: null,
      }),
      obterProvedorCifra: async () => provedorSalvo,
      registrarTeste: async () => ({ ok: true }),
      revogarChave: async (_sid, prov) => ({ revogado: true, provedor: prov }),
      salvarTravas: async (_sid, dados) => dados,
      atualizarEmpresa: async (_sid, tenantId, dados) => ({ tenant_id: tenantId, ...dados }),
      atualizarUsuarioCota: async (_sid, tenantId, usuarioId, cotaMensal, bloqueado) => ({
        tenant_id: tenantId,
        usuario_id: usuarioId,
        cota_mensal: cotaMensal,
        bloqueado,
      }),
      monitoramento: async (_sid, periodo) => ({
        periodo,
        periodo_inicio: '2026-12-01T04:00:00Z',
        periodo_fim: '2026-12-05T22:00:00Z',
        kpis: {
          orcamentos_gerados: 42,
          empresas_ativas: 3,
          usuarios_ativos: 9,
          tokens_entrada: 50_000,
          tokens_cache_leitura: 20_000,
          tokens_saida: 12_000,
          custo_estimado_usd_cents: 1250,
          custo_estimado_brl_cents: 7250,
          percentual_teto_global: 2.5,
          taxa_conversao_pct: 71.4,
        },
        por_empresa: [
          {
            tenant_id: TENANT_ID,
            empresa_nome: 'Distribuidora Confidencial SA',
            habilitado: true,
            pausada: false,
            orcamentos_gerados: 42,
            usuarios_ativos: 9,
            cota_mensal_empresa: 1000,
            cota_mensal_usuario_padrao: 300,
            custo_estimado_usd_cents: 1250,
            taxa_conversao_pct: 71.4,
            excecao: null,
          },
        ],
        por_usuario: [],
        pesquisas_lgpd: {
          intencoes: [{ codigo: 'busca_veiculo_peca', rotulo: 'Orçamento por veículo/peça', quantidade: 28, participacao_pct: 66.7 }],
          termos_tecnicos: [{ termo: 'filtro', ocorrencias: 18 }],
          motivos_atrito: [{ codigo: 'sem_estoque_filial', rotulo: 'Sem estoque na filial', ocorrencias: 4 }],
        },
        ultimo_resumo_executivo: null,
      }),
      salvarResumoExecutivo: async (_sid, dados) => ({
        id: randomUUID(),
        periodo_codigo: dados.periodo_codigo,
        provedor: dados.provedor,
        modelo: dados.modelo,
        resumo_markdown: dados.resumo_markdown,
        created_at: '2026-12-05T22:00:00Z',
      }),
      obterHashSuperAdmin: async () => 'hash-sa-teste',
    };

    const fonteExec: FonteExecucaoIa = {
      async obterContexto(): Promise<ContextoExecucaoIaBanco> {
        return {
          provedor_ativo: op.aposProvedor === 'revogado' && turnoIdx ? null : {
            id: op.aposProvedor === 'troca' && turnoIdx ? randomUUID() : CONFIG_CLAUDE_ID,
            provedor: 'claude',
            modelo_padrao: 'claude-haiku-5-5',
            modelo_complexo: 'claude-sonnet-5-5',
            modelo_customizado_id: null,
            chave_api_cifrada_b64: cifradaClaude.cifrado.toString('base64'),
            chave_api_iv_b64: cifradaClaude.iv.toString('base64'),
            chave_api_tag_b64: cifradaClaude.tag.toString('base64'),
            chave_versao: cifradaClaude.versao,
          },
          travas: {
            teto_mensal_usd_cents: 50_000,
            cambio_usd_brl_milesimos: 5800,
            alerta_percentual: 80,
            pausar_automaticamente_100: true,
            cota_mensal_usuario_padrao: 300,
            gasto_global_mes_micro_usd: op.aposProvedor === 'teto' && turnoIdx ? 500_000_000 : op.gastoGlobalMicroUsd ?? 100_000,
          },
          empresa: {
            habilitado: op.empresaHabilitada ?? true,
            pausada: op.aposProvedor === 'empresa' && turnoIdx > 0,
            cota_mensal_empresa: 1000,
            cota_mensal_usuario_padrao: 300,
            uso_empresa_mes: 12,
          },
          usuario: {
            cota_mensal: op.cotaUsuario ?? 300,
            bloqueado: false,
            uso_usuario_mes: op.aposProvedor === 'cota' && turnoIdx ? 300 : op.usoUsuarioMes ?? 5,
          },
        };
      },
      async obterStatus() {
        return { disponivel: true, habilitado_empresa: true, provedor_configurado: true, usado_mes: 5, limite_mes: 300 };
      },
      async registrarTelemetria(_db, t) {
        telemetriasGravadas.push(t);
      },
      async marcarConversao() {
        return true;
      },
    };

    const complemento = {
      product_id: PROD_1, sku: 'FLT-100', nome: 'Filtro', aplicacao: null, marca: 'Filtros',
      unidade_base: 'UN', caixa_master_unidade: 'CX', caixa_master_fator: 12,
      preco_unitario_cents: 2500, estoque_disponivel_base: 50, preco_caixa_master_cents: null,
    };
    const fonteTools: FonteDadosFerramentasIa = {
      async buscarClientesCarteira() {
        return [
          {
            id: CLIENTE_ID,
            codigo: 'CLI-10',
            nome: 'Oficina Central',
            filial_id: FILIAL_ID,
            tabela_preco_id: FILIAL_ID,
            tabela_preco_nome: 'Atacado',
            bloqueado: false,
            cadastro_incompleto: false,
            limite_disponivel_cents: 500_000,
            inadimplente: false,
          },
        ];
      },
      async lerHistoricoComprasCliente() {
        const mudou = op.aposProvedor === 'compra' && turnoIdx > 1;
        return { cliente_id: CLIENTE_ID, total_pedidos: 4, ticket_medio_cents: 120_000, top_produtos: op.complemento
          ? [{ product_id: mudou ? PROD_1 : PROD_2, sku: mudou ? 'FLT-100' : 'OLE-1', nome: 'Peça', unidade_habitual: 'UN', quantidade_media: 1 }]
          : [] };
      },
      async buscarProdutosCatalogo() {
        return [{
          consulta: 'filtro', situacao: 'confirmada', pendencia: null, alternativas: [],
          produtos: [{
            product_id: PROD_1,
            sku: 'FLT-100',
            nome: 'Filtro Óleo Hilux',
            aplicacao: 'Hilux 2.8',
            unidade_base: 'UN',
            caixa_master_unidade: 'CX',
            caixa_master_fator: 12,
            preco_unitario_cents: 2500,
            estoque_disponivel_base: 50,
            preco_caixa_master_cents: null, marca: 'Filtro', origem: 'texto', motivo: 'Hilux 2.8',
          }],
        }];
      },
      async confirmarSugestoes(_ctx, _db, _tx, _cli, ids) { return ids.includes(PROD_1) ? [complemento] : []; },
      async sugerirCrossSellEMix(_db, _cli, _modo, ids) {
        return ids.includes(PROD_2) && !(op.aposProvedor === 'vinculo' && turnoIdx > 1) ? [complemento] : [];
      },
      async buscarProdutosPorIds() {
        return [];
      },
      async buscarPagamentoPadrao() {
        return { forma_pagamento_id: null, forma_pagamento_nome: 'Boleto', prazo_pagamento_id: null, prazo_pagamento_nome: '30 dias' };
      },
    };

    const cargo = op.cargo ?? 'vendedor';
    const app = createApp({
      modulos: MODULOS_API.filter((m) => ['core', 'catalogo', 'vendedor'].includes(m.manifesto.id)),
      banco: criarBancoMock(),
      bancoPortal: criarBancoMock(),
      licencas: async () => ({
        ativosNoTenant: ['core', 'catalogo', 'vendedor'],
        doPerfil: ['core', 'catalogo', 'vendedor'],
        removidosDoUsuario: [],
        parametros: {},
      }),
      autenticar: async () => ({
        id: cargo === 'promotor' ? USER_PROMOTOR : USER_VENDEDOR,
        tenant_id: TENANT_ID,
        perfil: cargo,
        cargo,
      }),
      carteira: async () => new Set(op.aposProvedor === 'carteira' && turnoIdx ? [] : [CLIENTE_ID]),
      autenticarPortal: async () => ({
        tipo: 'super_admin',
        id: '99999999-9999-4999-8999-999999999999',
        sessao_id: '88888888-8888-4888-8888-888888888888',
      }),
      chavesIa: CHAVES_TESTE,
      adaptadoresIa: adaptadores,
      fontePortalIa: fontePortal,
      fonteExecucaoIa: fonteExec,
      fonteFerramentasIa: fonteTools,
      verificarSenhaIa: async (_hash, senha) => senha === 'SenhaMaster123!',
    });

    return { app, adaptadores, telemetriasGravadas, chamadasAdaptador };
  }

  it('RN-IA-06 / Regra 7 INEGOCIÁVEL: Promotor recebe 403 PROIBIDO_PROMOTOR antes de tocar no provedor IA', async () => {
    const { app, chamadasAdaptador } = montarAmbienteTeste({ cargo: 'promotor' });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: 'Montar orçamento filtro hilux', canal: 'texto', origem_app: 'campo' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().codigo).toBe('PROIBIDO_PROMOTOR');
    expect(chamadasAdaptador).not.toHaveBeenCalled();

    const statusPromotor = await app.inject({
      method: 'GET',
      url: '/v1/vendedor/orcamentos/ia/status',
      headers: { authorization: 'Bearer tok' },
    });
    expect(statusPromotor.statusCode).toBe(200);
    expect(statusPromotor.json().disponivel).toBe(false);
  });

  it('RN-IA-04 e RN-IA-05: bloqueia com 429 ao atingir 100% do teto global ou cota do usuário', async () => {
    const teto = montarAmbienteTeste({ gastoGlobalMicroUsd: 500_000_000 }); // US$ 500,00 = 100%
    const rTeto = await teto.app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: 'Filtro óleo hilux', canal: 'texto', origem_app: 'bko' },
    });
    expect(rTeto.statusCode).toBe(429);
    expect(rTeto.json().codigo).toBe('IA_TETO_GLOBAL_ATINGIDO');

    const cota = montarAmbienteTeste({ usoUsuarioMes: 300, cotaUsuario: 300 });
    const rCota = await cota.app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: 'Filtro óleo hilux', canal: 'texto', origem_app: 'bko' },
    });
    expect(rCota.statusCode).toBe(429);
    expect(rCota.json().codigo).toBe('IA_COTA_USUARIO_ATINGIDA');
  });

  it.each([['cota', 429], ['carteira', 403]] as const)('reconfere %s depois da chamada ao provedor e mantém os custos sem debitar um rascunho', async (aposProvedor, status) => {
    const { app, telemetriasGravadas } = montarAmbienteTeste({ aposProvedor });
    const res = await app.inject({
      method: 'POST', url: '/v1/vendedor/orcamentos/gerar-ia', headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: '1 caixa filtro de óleo hilux', canal: 'texto', origem_app: 'campo', cliente_id: CLIENTE_ID },
    });
    expect(res.statusCode, res.body).toBe(status);
    expect(telemetriasGravadas).toHaveLength(1);
    expect(telemetriasGravadas[0]).toMatchObject({ resultado: 'bloqueado_regra', qtd_itens_sugeridos: 0 });
    expect(telemetriasGravadas[0]!.tokens_entrada).toBeGreaterThan(0);
  });

  it.each([['cota', 429], ['empresa', 403], ['teto', 429], ['revogado', 503], ['troca', 503],
    ['vinculo', 422], ['compra', 422], [undefined, 200]] as const)(
    'revalida a configuração e o complemento da última compra entre turnos (%s)', async (aposProvedor, status) => {
      const { app, chamadasAdaptador, telemetriasGravadas } = montarAmbienteTeste({ complemento: true, aposProvedor });
      const res = await app.inject({
        method: 'POST', url: '/v1/vendedor/orcamentos/gerar-ia', headers: { authorization: 'Bearer tok' },
        payload: {
          solicitacao: 'Complementar a última compra do cliente com itens de cross-sell compatíveis em estoque.',
          atalho_rapido: 'cross_sell_ultima_compra', canal: 'texto', origem_app: 'campo', cliente_id: CLIENTE_ID,
        },
      });
      expect(res.statusCode, res.body).toBe(status);
      const segundoTurno = status === 200 || status === 422;
      expect(chamadasAdaptador).toHaveBeenCalledTimes(segundoTurno ? 2 : 1);
      expect(telemetriasGravadas).toHaveLength(1);
      expect(telemetriasGravadas[0]).toMatchObject({
        resultado: status === 200 ? 'rascunho_gerado' : status === 422 ? 'sem_correspondencia' : 'bloqueado_regra',
        qtd_itens_sugeridos: Number(status === 200), tokens_entrada: segundoTurno ? 1300 : 600,
      });
      if (status === 200) expect(res.json().itens[0].product_id).toBe(PROD_1);
    },
  );

  it('RN-IA-07/08/09: gera rascunho com Caixa Master determinística e grava telemetria 100% LGPD (zero PII)', async () => {
    const { app, telemetriasGravadas, chamadasAdaptador } = montarAmbienteTeste();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: {
        solicitacao: 'Montar 1 caixa filtro de óleo hilux para João CPF 123.456.789-01 tel (92) 99123-4567 joao@oficina.com.br',
        canal: 'texto',
        origem_app: 'bko',
        atalho_rapido: 'veiculo_peca',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.itens).toHaveLength(1);
    expect(body.itens[0].unidade).toBe('CX');
    expect(body.itens[0].fator_embalagem).toBe(12);
    expect(body.itens[0].preco_unitario_cents).toBe(2500);
    expect(body.itens[0].preco_embalagem_cents).toBe(30_000);
    expect(body.total_cents).toBe(30_000);
    expect(chamadasAdaptador).toHaveBeenCalledTimes(1);
    expect(telemetriasGravadas[0]!.qtd_chamadas_ferramenta).toBe(2);

    // RN-IA-07: telemetria gravada 100% livre de PII e sem prompt bruto
    expect(telemetriasGravadas).toHaveLength(1);
    const serialized = JSON.stringify(telemetriasGravadas[0]);
    expect(serialized).not.toContain('123.456.789-01');
    expect(serialized).not.toContain('99123-4567');
    expect(serialized).not.toContain('joao@oficina.com.br');
    expect(telemetriasGravadas[0]!.termos_tecnicos).not.toContain('joao');
    expect(telemetriasGravadas[0]!.termos_tecnicos).toContain('filtro');
    expect(telemetriasGravadas[0]!.termos_tecnicos).toContain('hilux');
  });

  it('nunca retorna HTTP 502 quando o provedor falha: 422 IA_MODELO_INDISPONIVEL em 404/400 e 503 IA_ERRO_PROVEDOR em 5xx/rede', async () => {
    const { ErroProvedorIa } = await import('../src/ia/provedores');
    const erro404 = montarAmbienteTeste();
    vi.spyOn(erro404.adaptadores.claude, 'executarTurno').mockRejectedValueOnce(
      new ErroProvedorIa('gemini', 404, 'MODELO_NAO_ENCONTRADO', 'no longer available to new users'),
    );
    const r404 = await erro404.app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: 'Filtro óleo hilux', canal: 'texto', origem_app: 'campo' },
    });
    expect(r404.statusCode).toBe(422);
    expect(r404.json().codigo).toBe('IA_MODELO_INDISPONIVEL');
    expect(r404.json().mensagem).toContain('modelo de IA');

    const erro500 = montarAmbienteTeste();
    vi.spyOn(erro500.adaptadores.claude, 'executarTurno').mockRejectedValueOnce(
      new ErroProvedorIa('gemini', 503, 'PROVEDOR_INDISPONIVEL'),
    );
    const r500 = await erro500.app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: { solicitacao: 'Filtro óleo hilux', canal: 'texto', origem_app: 'campo' },
    });
    expect(r500.statusCode).toBe(503);
    expect(r500.json().codigo).toBe('IA_ERRO_PROVEDOR');
  });

  it('Portal Superadmin /v1/plataforma/ia/*: salva chave sem retornar texto plano, testa, revoga com senha e gera resumo executivo sem nome de empresa', async () => {
    const { app, chamadasAdaptador } = montarAmbienteTeste();
    const hdr = { authorization: 'Bearer sa-tok' };

    const cfg = await app.inject({ method: 'GET', url: '/v1/plataforma/ia/config', headers: hdr });
    expect(cfg.statusCode).toBe(200);
    expect(JSON.stringify(cfg.json())).not.toContain('chave-secreta-teste');

    const salvar = await app.inject({
      method: 'PUT',
      url: '/v1/plataforma/ia/provedores',
      headers: hdr,
      payload: {
        provedor: 'claude',
        definir_como_ativo: true,
        modelo_padrao: 'claude-haiku-5-5',
        modelo_complexo: 'claude-sonnet-5-5',
        chave_api: 'sk-ant-api03-nova-chave-secreta-1234',
      },
    });
    expect(salvar.statusCode).toBe(200);
    expect(JSON.stringify(salvar.json())).not.toContain('nova-chave-secreta');
    expect(salvar.json().chave_prefixo).toBe('sk-ant-a...');

    const testar = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/ia/provedores/testar',
      headers: hdr,
      payload: { provedor: 'claude' },
    });
    expect(testar.statusCode).toBe(200);
    expect(testar.json().ok).toBe(true);

    const revErrada = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/ia/provedores/revogar',
      headers: hdr,
      payload: { provedor: 'claude', senha: 'errada' },
    });
    expect(revErrada.statusCode).toBe(403);

    const revOk = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/ia/provedores/revogar',
      headers: hdr,
      payload: { provedor: 'claude', senha: 'SenhaMaster123!' },
    });
    expect(revOk.statusCode).toBe(200);

    const resumo = await app.inject({
      method: 'POST',
      url: '/v1/plataforma/ia/resumo-executivo',
      headers: hdr,
      payload: { periodo: 'mes_atual' },
    });
    expect(resumo.statusCode).toBe(200);
    const chamadaResumo = chamadasAdaptador.mock.calls.at(-1)?.[0] as { resumoPrompt: string };
    // RN-IA-07: resumo executivo nunca envia nome de empresa ou dado pessoal ao provedor
    expect(chamadaResumo.resumoPrompt).not.toContain('Distribuidora Confidencial SA');
    expect(chamadaResumo.resumoPrompt).toContain('"orcamentos_gerados":42');
  });

  it('POST /v1/vendedor/orcamentos/sugerir-itens-ia: bloqueia Promotor com 403 PROIBIDO_PROMOTOR antes de tocar na IA', async () => {
    const { app, chamadasAdaptador } = montarAmbienteTeste({ cargo: 'promotor' });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/sugerir-itens-ia',
      headers: { authorization: 'Bearer tok' },
      payload: {
        cliente_id: CLIENTE_ID,
        forma_pagamento_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        itens_atuais: [],
        origem_app: 'campo',
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().codigo).toBe('PROIBIDO_PROMOTOR');
    expect(chamadasAdaptador).not.toHaveBeenCalled();
  });

  it('test_RN_VEN_22_sugestao_ia_sempre_acima_do_pedido_minimo: sugerir-itens-ia chama IA FORA de transação PG, nunca duplica SKU do carrinho, supera piso mínimo (+25%) e grava telemetria mix_valor_alvo', async () => {
    const FORMA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const PRAZO_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const PROD_3 = '66666666-6666-4666-8666-666666666663';
    const cifradaClaude = cifrarChaveProvedorIa(CHAVES_TESTE, {
      provedor: 'claude',
      configId: CONFIG_CLAUDE_ID,
      chaveApi: 'sk-ant-api03-chave-secreta-teste',
    });

    let emTransacaoPg = false;
    let iaChamadaDentroDeTx: boolean | null = null;
    let promptEnviadoAoProvedor = '';
    const telemetriasGravadas: TelemetriaAnonimaIa[] = [];

    const dbMock: ClienteBanco = { query: async () => ({ rows: [], rowCount: 0 }) };
    const bancoComRastreador: AcessoBanco & {
      verificar(): Promise<void>;
      fechar(): Promise<void>;
      horizonteSync(): Promise<Date>;
      instanteSync(): Promise<Date>;
    } = {
      comTenant: async (_t, fn) => {
        emTransacaoPg = true;
        try {
          return await fn(dbMock);
        } finally {
          emTransacaoPg = false;
        }
      },
      semTenant: async (fn) => fn(dbMock),
      verificar: async () => {},
      fechar: async () => {},
      horizonteSync: async () => new Date('2026-09-01T00:00:00Z'),
      instanteSync: async () => new Date('2026-12-05T22:00:00Z'),
    };

    const adaptadorSugestao: AdaptadorProvedorIa = {
      provedor: 'claude',
      async testarConexao({ modelo }) {
        return { ok: true, modelo_testado: modelo, latencia_ms: 10, mensagem: 'ok' };
      },
      async executarTurno(entrada) {
        iaChamadaDentroDeTx = emTransacaoPg;
        promptEnviadoAoProvedor = entrada.mensagens.map((m) => m.texto ?? '').join('\n');
        return {
          texto: '',
          chamadas: [
            {
              id: 's1',
              nome: 'selecionar_itens_sugestao',
              argumentos: {
                itens: [
                  // Tenta duplicar PROD_1 (já no carrinho) e propõe PROD_2 abaixo do piso mínimo
                  { product_id: PROD_1, unidade: 'UN', quantidade: 1, justificativa_curta: 'Duplicado' },
                  { product_id: PROD_2, unidade: 'UN', quantidade: 1, justificativa_curta: 'Complemento inicial' },
                ],
              },
            },
          ],
          uso: { tokens_entrada: 400, tokens_cache_leitura: 100, tokens_saida: 70 },
        };
      },
      async gerarResumoExecutivo() {
        return { resumoMarkdown: '', uso: { tokens_entrada: 0, tokens_cache_leitura: 0, tokens_saida: 0 } };
      },
    };

    const fonteToolsSugestao: FonteDadosFerramentasIa = {
      async buscarClientesCarteira() {
        return [];
      },
      async buscarClientePorIdCarteira() {
        return {
          id: CLIENTE_ID,
          codigo: 'CLI-10',
          nome: 'Oficina Sigilosa Ltda',
          filial_id: FILIAL_ID,
          tabela_preco_id: FILIAL_ID,
          tabela_preco_nome: 'Atacado',
          bloqueado: false,
          cadastro_incompleto: false,
          limite_disponivel_cents: 500_000,
          inadimplente: false,
          bairro: 'Centro',
          cidade: 'Manaus',
          uf: 'AM',
          porte: 'MEDIO',
          canal: 'OFICINA',
          segmento: 'AUTOPECAS',
          formas_pagamento: ['BOL'],
          prazo_medio_max_dias: 60,
        };
      },
      async lerHistoricoComprasCliente() {
        return { cliente_id: CLIENTE_ID, total_pedidos: 0, ticket_medio_cents: 0, top_produtos: [] };
      },
      async confirmarSugestoes(_ctx, db, _tx, cli, ids) {
        const cliente = await this.buscarClientePorIdCarteira!(db, new Set([cli.id]), cli.id);
        if (!cliente) return [];
        const mix = await this.sugerirMixPerfilRegiao!(db, cliente, [], 25);
        const produtos = await this.buscarProdutosPorIds(db, cliente, ids);
        return [...produtos, ...mix.candidatos_perfil_regiao].filter((p) => ids.includes(p.product_id))
          .map((p) => ({ ...p, marca: 'Fictícia', preco_caixa_master_cents: p.preco_caixa_master_cents ?? null,
            saldo_interno: p.estoque_disponivel_base, estoque_disponivel_base: null }));
      },
      async buscarProdutosCatalogo() {
        return [];
      },
      async sugerirCrossSellEMix() {
        return [];
      },
      async buscarProdutosPorIds(_db, _cli, ids) {
        return ids.includes(PROD_1)
          ? [
              {
                product_id: PROD_1,
                sku: 'FLT-100',
                nome: 'Filtro Óleo Hilux',
                aplicacao: 'Hilux',
                unidade_base: 'UN',
                caixa_master_unidade: 'CX',
                caixa_master_fator: 12,
                preco_unitario_cents: 10_000,
                estoque_disponivel_base: 50,
              },
            ]
          : [];
      },
      async buscarPagamentoPadrao() {
        return { forma_pagamento_id: FORMA_ID, forma_pagamento_nome: 'Boleto', prazo_pagamento_id: PRAZO_ID, prazo_pagamento_nome: '30/60 dias' };
      },
      async resolverPagamentoParaCliente() {
        return {
          forma_pagamento_id: FORMA_ID,
          forma_pagamento_codigo: 'BOL',
          forma_pagamento_nome: 'Boleto',
          prazo_pagamento_id: PRAZO_ID,
          prazo_pagamento_codigo: 'B3060',
          prazo_pagamento_nome: '30/60 dias',
          prazo_valor_minimo_cents: 100_000,
          prazo_percentual_ajuste: 0,
          prazo_medio_dias: 45,
        };
      },
      async sugerirMixPerfilRegiao() {
        return {
          fonte_mix: 'perfil_bairro_cidade',
          escopo_geografico_usado: 'bairro_cidade',
          clientes_no_perfil: 4,
          ticket_medio_historico_cliente_cents: 0,
          ticket_medio_perfil_regiao_cents: 110_000,
          candidatos_historico_cliente: [],
          candidatos_perfil_regiao: [
            {
              product_id: PROD_2,
              sku: 'PST-200',
              nome: 'Pastilha Freio',
              aplicacao: 'Corolla',
              unidade_base: 'UN',
              caixa_master_unidade: null,
              caixa_master_fator: null,
              preco_unitario_cents: 30_000,
              estoque_disponivel_base: 20,
              origem_candidato: 'perfil_regiao',
              frequencia_pedidos: 9,
              quantidade_media_sugerida: 1,
              clientes_distintos_anonimos: 4,
              motivo_anonimo: 'Alto giro em clientes do mesmo perfil no bairro e cidade',
            },
            {
              product_id: PROD_3,
              sku: 'VEL-300',
              nome: 'Jogo Vela Ignição',
              aplicacao: 'Universal',
              unidade_base: 'UN',
              caixa_master_unidade: 'CX',
              caixa_master_fator: 6,
              preco_unitario_cents: 15_000,
              preco_caixa_master_cents: 85_000,
              estoque_disponivel_base: 30,
              origem_candidato: 'perfil_regiao',
              frequencia_pedidos: 7,
              quantidade_media_sugerida: 1,
              clientes_distintos_anonimos: 3,
              motivo_anonimo: 'Alto giro em clientes do mesmo perfil no bairro e cidade',
            },
          ],
          candidatos_catalogo_filial: [],
        };
      },
    };

    const app = createApp({
      modulos: MODULOS_API.filter((m) => ['core', 'catalogo', 'vendedor'].includes(m.manifesto.id)),
      banco: bancoComRastreador,
      bancoPortal: criarBancoMock(),
      licencas: async () => ({
        ativosNoTenant: ['core', 'catalogo', 'vendedor'],
        doPerfil: ['core', 'catalogo', 'vendedor'],
        removidosDoUsuario: [],
        parametros: { vendedor: { pedido_minimo_cents: 80_000, credito_excedido_acao: 'aprovacao' } },
      }),
      autenticar: async () => ({ id: USER_VENDEDOR, tenant_id: TENANT_ID, perfil: 'vendedor', cargo: 'vendedor' }),
      carteira: async () => new Set([CLIENTE_ID]),
      chavesIa: CHAVES_TESTE,
      adaptadoresIa: {
        claude: adaptadorSugestao,
        chatgpt: { ...adaptadorSugestao, provedor: 'chatgpt' },
        gemini: { ...adaptadorSugestao, provedor: 'gemini' },
      },
      fonteExecucaoIa: {
        async obterContexto() {
          return {
            provedor_ativo: {
              id: CONFIG_CLAUDE_ID,
              provedor: 'claude',
              modelo_padrao: 'claude-haiku-5-5',
              modelo_complexo: 'claude-sonnet-5-5',
              modelo_customizado_id: null,
              chave_api_cifrada_b64: cifradaClaude.cifrado.toString('base64'),
              chave_api_iv_b64: cifradaClaude.iv.toString('base64'),
              chave_api_tag_b64: cifradaClaude.tag.toString('base64'),
              chave_versao: cifradaClaude.versao,
            },
            travas: {
              teto_mensal_usd_cents: 50_000,
              cambio_usd_brl_milesimos: 5800,
              alerta_percentual: 80,
              pausar_automaticamente_100: true,
              cota_mensal_usuario_padrao: 300,
              gasto_global_mes_micro_usd: 100_000,
            },
            empresa: { habilitado: true, pausada: false, cota_mensal_empresa: 1000, cota_mensal_usuario_padrao: 300, uso_empresa_mes: 1 },
            usuario: { cota_mensal: 300, bloqueado: false, uso_usuario_mes: 4 },
          };
        },
        async obterStatus() {
          return { disponivel: true, habilitado_empresa: true, provedor_configurado: true, usado_mes: 4, limite_mes: 300 };
        },
        async registrarTelemetria(_db, t) {
          telemetriasGravadas.push(t);
        },
        async marcarConversao() {
          return true;
        },
      },
      fonteFerramentasIa: fonteToolsSugestao,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/sugerir-itens-ia',
      headers: { authorization: 'Bearer tok' },
      payload: {
        cliente_id: CLIENTE_ID,
        forma_pagamento_id: FORMA_ID,
        prazo_pagamento_id: PRAZO_ID,
        itens_atuais: [{ product_id: PROD_1, unidade: 'UN', quantidade: 2 }], // R$ 200 no carrinho
        origem_app: 'bko',
      },
    });

    expect(res.statusCode).toBe(200);
    // Chamada HTTP ao provedor ocorreu FORA de transação PG
    expect(iaChamadaDentroDeTx).toBe(false);
    // ZERO PII no prompt enviado ao provedor
    expect(promptEnviadoAoProvedor).not.toContain('Oficina Sigilosa Ltda');
    expect(promptEnviadoAoProvedor).not.toMatch(/estoque_disponivel_base|saldo_interno/);
    const body = res.json();
    expect(body.itens.every((i: { estoque_disponivel_base: number | null }) => i.estoque_disponivel_base === null)).toBe(true);
    expect(body.itens.map((i: { product_id: string }) => i.product_id)).not.toContain(PROD_1);
    expect(body.resumo.subtotal_carrinho_atual_cents).toBe(20_000);
    expect(body.resumo.piso_minimo_cents).toBe(100_000);
    expect(body.resumo.piso_estrito_acima_minimo_cents).toBe(125_000);
    expect(body.resumo.total_projetado_cents).toBeGreaterThan(body.resumo.piso_minimo_cents);
    expect(body.resumo.total_projetado_cents).toBeGreaterThanOrEqual(body.resumo.piso_estrito_acima_minimo_cents);
    expect(body.resumo.fonte_mix).toBe('perfil_bairro_cidade');

    // Telemetria compatível com CHECKs da migration 0128
    expect(telemetriasGravadas).toHaveLength(1);
    expect(telemetriasGravadas[0]!.atalho_utilizado).toBe('mix_valor_alvo');
    expect(telemetriasGravadas[0]!.intencao_principal).toBe('mix_valor_alvo');
    expect(telemetriasGravadas[0]!.resultado).toBe('rascunho_gerado');
  });

  it('POST /v1/vendedor/orcamentos/gerar-ia: aplica cliente_id, forma_pagamento_id e prazo_pagamento_id validados e bloqueia cliente fora da carteira', async () => {
    const FORMA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const PRAZO_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const CLIENTE_FORA = '99999999-9999-4999-8999-999999999991';
    const { app, chamadasAdaptador } = montarAmbienteTeste();

    const fora = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: {
        solicitacao: 'Filtro óleo hilux 1 caixa',
        canal: 'texto',
        origem_app: 'campo',
        cliente_id: CLIENTE_FORA,
        forma_pagamento_id: FORMA_ID,
        prazo_pagamento_id: PRAZO_ID,
      },
    });
    expect(fora.statusCode).toBe(403);
    expect(fora.json().codigo).toBe('CLIENTE_FORA_DA_CARTEIRA');
    expect(chamadasAdaptador).not.toHaveBeenCalled();

    const ok = await app.inject({
      method: 'POST',
      url: '/v1/vendedor/orcamentos/gerar-ia',
      headers: { authorization: 'Bearer tok' },
      payload: {
        solicitacao: 'Filtro óleo hilux 1 caixa',
        canal: 'texto',
        origem_app: 'campo',
        cliente_id: CLIENTE_ID,
        forma_pagamento_id: FORMA_ID,
        prazo_pagamento_id: PRAZO_ID,
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().cliente.id).toBe(CLIENTE_ID);
    expect(ok.json().forma_pagamento_id).toBe(FORMA_ID);
    expect(ok.json().prazo_pagamento_id).toBe(PRAZO_ID);
  });
});
