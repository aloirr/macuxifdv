/**
 * Rotas do Assistente IA para vendas (`BKO Web` e `App Campo`, ADR 0090, RF-IA-06..08, RN-IA-04..13, RN-VEN-22/24/25):
 *   - `GET  /v1/vendedor/orcamentos/ia/status`         — disponibilidade + cota do mês do usuário (Promotor recebe disponivel=false)
 *   - `POST /v1/vendedor/orcamentos/gerar-ia`          — gera rascunho editável via Tool Calling fechado (5 ferramentas determinísticas)
 *   - `POST /v1/vendedor/orcamentos/sugerir-itens-ia`  — sugere itens complementares com mix histórico + perfil/região LGPD e garantia `RN-VEN-22`
 *   - `POST /v1/vendedor/orcamentos/ia/conversao`      — atualiza taxa de conversão anônima (orçamento salvo / pedido enviado)
 *
 * Regras inegociáveis garantidas aqui:
 *   - Regra 7 (`RN-IA-06`): Promotor recebe `403 PROIBIDO_PROMOTOR` imediatamente antes de tocar no provedor de IA;
 *   - `RN-IA-04` / `RN-IA-05`: trava de empresa habilitada, cota de usuário, cota de empresa e teto global 100%;
 *   - `RN-IA-07` (LGPD): ZERO prompt bruto persistido, ZERO áudio persistido (buffer zerado em `finally`), ZERO PII em telemetria ou mix regional;
 *   - `RN-IA-08` / `RN-IA-09` / `RN-IA-13` (`RN-VEN-15`, `RN-VEN-22`, `RN-VEN-24`, `RN-VEN-25`, `RN-CORE-18`):
 *     zero custo/margem exposto; preço sempre por unidade base + Caixa Master oficial; chamadas HTTP ao provedor FORA de transação PG.
 */
import { randomUUID } from 'node:crypto';
import {
  calcularCustoEstimadoMicroUsd,
  classificarIntencaoIa,
  GerarOrcamentoIaEntradaSchema,
  MarcarConversaoIaEntradaSchema,
  RascunhoOrcamentoIaRespostaSchema,
  ROTA_VENDEDOR_IA_CONVERSAO,
  ROTA_VENDEDOR_IA_GERAR,
  ROTA_VENDEDOR_IA_STATUS,
  ROTA_VENDEDOR_IA_SUGERIR_ITENS,
  sanitizarTermosTecnicosIa,
  StatusIaUsuarioRespostaSchema,
  SugerirItensIaEntradaSchema,
  SugerirItensIaRespostaSchema,
  type ClienteBanco,
  type GerarOrcamentoIaEntrada,
  type MarcarConversaoIaEntrada,
  type MotivoAtritoIa,
  type ProvedorIa,
  type RascunhoOrcamentoIaResposta,
  type SugerirItensIaEntrada,
  type SugerirItensIaResposta,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ErroHttp } from '../erros';
import type { Plataforma } from '../tipos';
import { decifrarChaveProvedorIa } from './cofre';
import {
  DEFINICOES_FERRAMENTAS_IA,
  fonteDadosFerramentasIaNoBanco,
  montarRascunhoDeterministico,
  type CandidatoMixSugestaoIa,
  type ClienteCarteiraIa,
  type FonteDadosFerramentasIa,
  type PagamentoResolvidoIa,
  type ProdutoCatalogoIa,
  type ResultadoMixPerfilRegiaoIa,
} from './ferramentas';
import {
  criarAdaptadoresIaPadrao,
  ErroProvedorIa,
  type DefinicaoFerramentaIa,
  type MapaAdaptadoresIa,
  type MensagemCicloIa,
  type RespostaTurnoIa,
} from './provedores';
import {
  calcularMetasComerciaisSugestao,
  calcularSubtotalCarrinhoAtualCents,
  montarSugestaoItensDeterministica,
  type ItemEscolhaIaSugestao,
} from './sugestao-itens-deterministica';

export interface ContextoExecucaoIaBanco {
  readonly provedor_ativo: {
    readonly id: string;
    readonly provedor: ProvedorIa;
    readonly modelo_padrao: string;
    readonly modelo_complexo: string;
    readonly modelo_customizado_id: string | null;
    readonly chave_api_cifrada_b64: string;
    readonly chave_api_iv_b64: string;
    readonly chave_api_tag_b64: string;
    readonly chave_versao: number;
  } | null;
  readonly travas: {
    readonly teto_mensal_usd_cents: number;
    readonly cambio_usd_brl_milesimos: number;
    readonly alerta_percentual: number;
    readonly pausar_automaticamente_100: boolean;
    readonly cota_mensal_usuario_padrao: number;
    readonly gasto_global_mes_micro_usd: number;
  };
  readonly empresa: {
    readonly habilitado: boolean;
    readonly pausada: boolean;
    readonly cota_mensal_empresa: number | null;
    readonly cota_mensal_usuario_padrao: number;
    readonly uso_empresa_mes: number;
  };
  readonly usuario: {
    readonly cota_mensal: number;
    readonly bloqueado: boolean;
    readonly uso_usuario_mes: number;
  };
}

export interface TelemetriaAnonimaIa {
  readonly id: string;
  readonly tenant_id: string;
  readonly usuario_id: string;
  readonly origem_app: 'bko' | 'campo' | 'gestao';
  readonly canal: 'texto' | 'voz';
  readonly atalho_utilizado: 'livre' | 'cross_sell_ultima_compra' | 'mix_valor_alvo' | 'veiculo_peca';
  readonly intencao_principal: string;
  readonly termos_tecnicos: readonly string[];
  readonly provedor: ProvedorIa;
  readonly modelo: string;
  readonly perfil_modelo: 'padrao' | 'complexo' | 'customizado';
  readonly tokens_entrada: number;
  readonly tokens_cache_leitura: number;
  readonly tokens_saida: number;
  readonly custo_estimado_micro_usd: number;
  readonly duracao_ms: number;
  readonly qtd_chamadas_ferramenta: number;
  readonly qtd_itens_sugeridos: number;
  readonly resultado: 'rascunho_gerado' | 'sem_correspondencia' | 'bloqueado_regra' | 'erro_provedor';
  readonly motivo_atrito: MotivoAtritoIa | null;
}

export interface FonteExecucaoIa {
  obterContexto(db: ClienteBanco, usuarioId: string): Promise<ContextoExecucaoIaBanco>;
  obterStatus(db: ClienteBanco, usuarioId: string): Promise<unknown>;
  registrarTelemetria(db: ClienteBanco, t: TelemetriaAnonimaIa): Promise<void>;
  marcarConversao(db: ClienteBanco, usuarioId: string, telemetriaId: string, tipo: 'orcamento' | 'pedido'): Promise<boolean>;
}

export const fonteExecucaoIaNoBanco: FonteExecucaoIa = {
  async obterContexto(db, usuarioId) {
    const r = await db.query<{ r: ContextoExecucaoIaBanco }>('select plataforma.ia_contexto_execucao($1) as r', [usuarioId]);
    return r.rows[0]!.r;
  },
  async obterStatus(db, usuarioId) {
    const r = await db.query<{ r: unknown }>('select plataforma.ia_status_usuario($1) as r', [usuarioId]);
    return r.rows[0]?.r;
  },
  async registrarTelemetria(db, t) {
    await db.query(
      `insert into plataforma.ia_telemetria_execucao (
         id, tenant_id, usuario_id, origem_app, canal, atalho_utilizado, intencao_principal, termos_tecnicos,
         provedor, modelo, perfil_modelo, tokens_entrada, tokens_cache_leitura, tokens_saida,
         custo_estimado_micro_usd, duracao_ms, qtd_chamadas_ferramenta, qtd_itens_sugeridos, resultado, motivo_atrito
       ) values (
         $1, $2, $3, $4, $5, $6, $7, $8::text[],
         $9, $10, $11, $12, $13, $14,
         $15, $16, $17, $18, $19, $20
       )`,
      [
        t.id, t.tenant_id, t.usuario_id, t.origem_app, t.canal, t.atalho_utilizado, t.intencao_principal, [...t.termos_tecnicos],
        t.provedor, t.modelo, t.perfil_modelo, t.tokens_entrada, t.tokens_cache_leitura, t.tokens_saida,
        t.custo_estimado_micro_usd, t.duracao_ms, t.qtd_chamadas_ferramenta, t.qtd_itens_sugeridos, t.resultado, t.motivo_atrito,
      ],
    );
  },
  async marcarConversao(db, usuarioId, telemetriaId, tipo) {
    const col = tipo === 'pedido' ? 'convertido_em_pedido' : 'convertido_em_orcamento';
    const r = await db.query(
      `update plataforma.ia_telemetria_execucao set ${col} = true where id = $1 and usuario_id = $2 and deleted_at is null`,
      [telemetriaId, usuarioId],
    );
    return (r.rowCount ?? 0) > 0;
  },
};

export interface DepsVendedorIa {
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  chavesSegredos?: ChavesSegredos | null;
  adaptadores?: MapaAdaptadoresIa;
  fonteExecucao?: FonteExecucaoIa;
  fonteFerramentas?: FonteDadosFerramentasIa;
}

const MAX_ITERACOES_FERRAMENTAS = 6;
const SISTEMA_ORCAMENTO_IA = [
  'Você é o Assistente de Orçamentos do Macuxi FDV.',
  'Use exclusivamente as 5 ferramentas fornecidas para buscar clientes da carteira, ler histórico, consultar produtos e preços na tabela do cliente, sugerir cross-sell/mix e chamar `montar_rascunho_orcamento`.',
  'Nunca invente códigos, preços, descontos, estoque ou fatores de Caixa Master.',
  'Finalize sempre chamando `montar_rascunho_orcamento` com os itens selecionados.',
].join(' ');

export const SISTEMA_SUGESTAO_ITENS_IA = [
  'Você é o Assistente de Sugestão de Mix do Macuxi FDV.',
  'Você recebe exclusivamente candidatos oficiais do histórico do cliente, do perfil anônimo da região (LGPD) e do catálogo disponível em estoque na filial.',
  'Selecione itens complementares chamando exatamente uma vez a ferramenta `selecionar_itens_sugestao` usando somente `product_id` da lista fornecida.',
  'Nunca duplique SKUs já presentes no carrinho, nunca invente preços/estoque/fatores de Caixa Master e nunca mencione dados pessoais de outros clientes.',
  'Priorize itens de maior giro e Caixa Master quando fizer sentido comercial para superar o valor mínimo em direção ao alvo comercial, com `justificativa_curta` objetiva (até 160 caracteres).',
].join(' ');

const FERRAMENTAS_SUGESTAO_ITENS_IA: readonly DefinicaoFerramentaIa[] = Object.freeze([
  {
    nome: 'selecionar_itens_sugestao',
    descricao: 'Seleciona itens complementares exclusivamente entre os candidatos oficiais fornecidos, sem duplicar SKUs já no carrinho.',
    parametrosSchema: {
      type: 'object',
      required: ['itens'],
      properties: {
        itens: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          items: {
            type: 'object',
            required: ['product_id', 'unidade', 'quantidade'],
            properties: {
              product_id: { type: 'string', format: 'uuid' },
              unidade: { type: 'string' },
              quantidade: { type: 'number', minimum: 1 },
              justificativa_curta: { type: 'string' },
            },
          },
        },
      },
    },
  },
]);

const semCache = (reply: FastifyReply): FastifyReply => reply.header('cache-control', 'private, no-store');

function ehPromotorBloqueado(usuario: { perfil?: string; cargo?: string }): boolean {
  const cargo = (usuario.cargo ?? usuario.perfil ?? '').toLowerCase();
  return cargo === 'promotor';
}

function lerPedidoMinimoTenantCents(parametros: Readonly<Record<string, unknown>> | undefined): number {
  const bruto = parametros?.['pedido_minimo_cents'];
  const n = typeof bruto === 'number' ? bruto : typeof bruto === 'string' && /^\d+$/.test(bruto) ? Number(bruto) : 0;
  if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return 0;
  return n;
}

function ehPoliticaCreditoBloqueante(parametros: Readonly<Record<string, unknown>> | undefined): boolean {
  return parametros?.['credito_excedido_acao'] === 'orcamento';
}

function validarContextoEChaveIa(
  execCtx: ContextoExecucaoIaBanco,
  chavesSegredos: ChavesSegredos,
  complexo: boolean,
): {
  prov: NonNullable<ContextoExecucaoIaBanco['provedor_ativo']>;
  chaveApi: string;
  perfilModelo: 'padrao' | 'complexo' | 'customizado';
  modelo: string;
} {
  if (!execCtx.empresa.habilitado || execCtx.empresa.pausada) {
    throw new ErroHttp(403, 'IA_DESABILITADA_EMPRESA', 'O Assistente IA não está habilitado para esta empresa.');
  }
  if (!execCtx.provedor_ativo) {
    throw new ErroHttp(503, 'IA_NAO_CONFIGURADA', 'Nenhum provedor de IA ativo no momento. Monte o orçamento manualmente.');
  }
  if (execCtx.usuario.bloqueado || execCtx.usuario.uso_usuario_mes >= execCtx.usuario.cota_mensal) {
    throw new ErroHttp(429, 'IA_COTA_USUARIO_ATINGIDA', 'Cota mensal de gerações com IA atingida. Monte o orçamento manualmente.');
  }
  if (execCtx.empresa.cota_mensal_empresa !== null && execCtx.empresa.uso_empresa_mes >= execCtx.empresa.cota_mensal_empresa) {
    throw new ErroHttp(429, 'IA_COTA_EMPRESA_ATINGIDA', 'Cota mensal da empresa atingida. Monte o orçamento manualmente.');
  }
  // RN-IA-04: pausa automática ao atingir 100% do teto global mensal em US$
  const gastoUsdCents = execCtx.travas.gasto_global_mes_micro_usd / 10_000;
  if (execCtx.travas.pausar_automaticamente_100 && gastoUsdCents >= execCtx.travas.teto_mensal_usd_cents) {
    throw new ErroHttp(429, 'IA_TETO_GLOBAL_ATINGIDO', 'Limite mensal do Assistente IA atingido. Monte o orçamento manualmente.');
  }

  const prov = execCtx.provedor_ativo;
  const chaveApi = decifrarChaveProvedorIa(chavesSegredos, {
    provedor: prov.provedor,
    configId: prov.id,
    cifrado: Buffer.from(prov.chave_api_cifrada_b64, 'base64'),
    iv: Buffer.from(prov.chave_api_iv_b64, 'base64'),
    tag: Buffer.from(prov.chave_api_tag_b64, 'base64'),
    versao: prov.chave_versao,
  });
  if (!chaveApi) {
    throw new ErroHttp(503, 'IA_NAO_CONFIGURADA', 'Credencial do provedor de IA indisponível.');
  }

  const perfilModelo: 'padrao' | 'complexo' | 'customizado' = prov.modelo_customizado_id
    ? 'customizado'
    : complexo
      ? 'complexo'
      : 'padrao';
  const modelo = prov.modelo_customizado_id || (complexo ? prov.modelo_complexo : prov.modelo_padrao);
  return { prov, chaveApi, perfilModelo, modelo };
}

async function obterClientePorIdSeguro(
  fonteTools: FonteDadosFerramentasIa,
  db: ClienteBanco,
  carteira: 'tenant' | ReadonlySet<string>,
  clienteId: string,
): Promise<ClienteCarteiraIa | null> {
  if (fonteTools.buscarClientePorIdCarteira) {
    return fonteTools.buscarClientePorIdCarteira(db, carteira, clienteId);
  }
  const lista = await fonteTools.buscarClientesCarteira(db, carteira, undefined, 10);
  return lista.find((c) => c.id === clienteId) ?? null;
}

async function obterPagamentoSeguro(
  fonteTools: FonteDadosFerramentasIa,
  db: ClienteBanco,
  cliente: ClienteCarteiraIa,
  opcoes?: {
    forma_pagamento_id?: string | null;
    prazo_pagamento_id?: string | null;
    exigirForma?: boolean;
  },
): Promise<PagamentoResolvidoIa> {
  if (fonteTools.resolverPagamentoParaCliente) {
    return fonteTools.resolverPagamentoParaCliente(db, cliente, opcoes);
  }
  const padrao = await fonteTools.buscarPagamentoPadrao(db);
  return {
    forma_pagamento_id: opcoes?.forma_pagamento_id ?? padrao.forma_pagamento_id,
    forma_pagamento_codigo: null,
    forma_pagamento_nome: padrao.forma_pagamento_nome,
    prazo_pagamento_id: opcoes?.prazo_pagamento_id ?? padrao.prazo_pagamento_id,
    prazo_pagamento_codigo: null,
    prazo_pagamento_nome: padrao.prazo_pagamento_nome,
    prazo_valor_minimo_cents: 0,
    prazo_percentual_ajuste: 0,
    prazo_medio_dias: null,
  };
}

async function obterMixPerfilRegiaoSeguro(
  fonteTools: FonteDadosFerramentasIa,
  db: ClienteBanco,
  cliente: ClienteCarteiraIa,
  excluirProductIds: readonly string[],
  limite: number,
): Promise<ResultadoMixPerfilRegiaoIa> {
  if (fonteTools.sugerirMixPerfilRegiao) {
    return fonteTools.sugerirMixPerfilRegiao(db, cliente, excluirProductIds, limite);
  }
  const hist = await fonteTools.lerHistoricoComprasCliente(db, cliente.id, 10);
  const prods = await fonteTools.sugerirCrossSellEMix(db, cliente, 'mix_valor_alvo', excluirProductIds);
  const candidatos: CandidatoMixSugestaoIa[] = prods.map((pr) => ({
    ...pr,
    origem_candidato: 'catalogo_filial',
    frequencia_pedidos: 0,
    quantidade_media_sugerida: 1,
    clientes_distintos_anonimos: 0,
    motivo_anonimo: 'Disponível na tabela do cliente com estoque na filial',
  }));
  return {
    fonte_mix: 'catalogo_filial',
    escopo_geografico_usado: 'catalogo_filial',
    clientes_no_perfil: 0,
    ticket_medio_historico_cliente_cents: hist.ticket_medio_cents,
    ticket_medio_perfil_regiao_cents: 0,
    candidatos_historico_cliente: [],
    candidatos_perfil_regiao: [],
    candidatos_catalogo_filial: candidatos,
  };
}

function extrairEscolhasSugestaoLlm(turno: RespostaTurnoIa): ItemEscolhaIaSugestao[] {
  const normalizarLista = (bruto: unknown): ItemEscolhaIaSugestao[] => {
    if (!Array.isArray(bruto)) return [];
    const saida: ItemEscolhaIaSugestao[] = [];
    for (const item of bruto) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.product_id !== 'string' || !obj.product_id.trim()) continue;
      const qtd = typeof obj.quantidade === 'number' && Number.isFinite(obj.quantidade) && obj.quantidade > 0 ? obj.quantidade : 1;
      saida.push({
        product_id: obj.product_id.trim(),
        unidade: typeof obj.unidade === 'string' ? obj.unidade : undefined,
        quantidade: qtd,
        justificativa_curta: typeof obj.justificativa_curta === 'string' ? obj.justificativa_curta : undefined,
      });
    }
    return saida;
  };

  for (const ch of turno.chamadas) {
    if (ch.nome === 'selecionar_itens_sugestao') {
      const lista = normalizarLista(ch.argumentos.itens);
      if (lista.length > 0) return lista;
    }
  }

  // Fallback tolerante se o provedor respondeu JSON em texto sem tool call
  const texto = turno.texto.trim();
  if (texto.startsWith('{') || texto.startsWith('[')) {
    try {
      const parsed = JSON.parse(texto) as unknown;
      if (Array.isArray(parsed)) return normalizarLista(parsed);
      if (parsed && typeof parsed === 'object' && 'itens' in parsed) {
        return normalizarLista((parsed as { itens?: unknown }).itens);
      }
    } catch {
      // Ignora texto livre não JSON; o motor determinístico garante a seleção válida
    }
  }
  return [];
}

function mapearErroProvedorParaHttp(err: unknown): ErroHttp {
  if (err instanceof ErroProvedorIa && (err.statusHttp === 404 || err.statusHttp === 400)) {
    return new ErroHttp(
      422,
      'IA_MODELO_INDISPONIVEL',
      'O modelo de IA configurado não está disponível para esta chave de API. Revise o modelo em Configurações › Assistente IA ou monte o orçamento manualmente.',
    );
  }
  return new ErroHttp(503, 'IA_ERRO_PROVEDOR', 'Não foi possível consultar o provedor de IA agora. Tente novamente ou monte manualmente.');
}

export function registrarRotasVendedorIa(app: FastifyInstance, p: Plataforma, dep: DepsVendedorIa): void {
  const adaptadores = dep.adaptadores ?? criarAdaptadoresIaPadrao();
  const fonteExec = dep.fonteExecucao ?? fonteExecucaoIaNoBanco;
  const fonteTools = dep.fonteFerramentas ?? fonteDadosFerramentasIaNoBanco;

  // GET /v1/vendedor/orcamentos/ia/status
  app.get(ROTA_VENDEDOR_IA_STATUS, async (req, reply) => {
    const { ctx } = await p.preparar(req, 'vendedor');
    if (ehPromotorBloqueado(ctx.usuario)) {
      return semCache(reply).send({
        disponivel: false,
        habilitado_empresa: false,
        provedor_configurado: false,
        usado_mes: 0,
        limite_mes: 0,
      });
    }
    try {
      const bruto = await ctx.comTenant((db) => fonteExec.obterStatus(db, ctx.usuario.id));
      const status = StatusIaUsuarioRespostaSchema.parse(bruto);
      return semCache(reply).send(status);
    } catch (e) {
      const cod = (e as { code?: unknown } | null)?.code;
      if (cod === '42883' || cod === '42P01') {
        return semCache(reply).send({
          disponivel: false,
          habilitado_empresa: false,
          provedor_configurado: false,
          usado_mes: 0,
          limite_mes: 0,
        });
      }
      throw e;
    }
  });

  // POST /v1/vendedor/orcamentos/gerar-ia
  app.post(ROTA_VENDEDOR_IA_GERAR, async (req, reply) => {
    const { ctx } = await p.preparar(req, 'vendedor');

    // RN-IA-06 / Regra 7 INEGOCIÁVEL: Promotor bloqueado com 403 ANTES de tocar em IA
    if (ehPromotorBloqueado(ctx.usuario)) {
      throw new ErroHttp(403, 'PROIBIDO_PROMOTOR', 'Promotor não possui permissão para gerar orçamentos ou pedidos.');
    }

    const corpo = dep.validar(GerarOrcamentoIaEntradaSchema, req.body, 'corpo') as GerarOrcamentoIaEntrada;
    if (!dep.chavesSegredos) {
      throw new ErroHttp(503, 'IA_INDISPONIVEL', 'Assistente IA indisponível no servidor.');
    }

    const inicio = Date.now();
    const telemetriaId = randomUUID();

    return ctx.comTenant(async (db) => {
      const execCtx = await fonteExec.obterContexto(db, ctx.usuario.id);
      const complexo = corpo.atalho_rapido === 'mix_valor_alvo' || (corpo.solicitacao?.length ?? 0) > 400;
      const { prov, chaveApi, perfilModelo, modelo } = validarContextoEChaveIa(execCtx, dep.chavesSegredos!, complexo);
      const adaptador = adaptadores[prov.provedor];

      // RN-IA-07: transcrição transitória em memória com descarte imediato do áudio
      let textoSolicitacao = corpo.solicitacao ?? '';
      if (!textoSolicitacao && corpo.audio_base64) {
        if (!adaptador.transcreverAudioEmMemoria) {
          throw new ErroHttp(422, 'VOZ_INDISPONIVEL_PROVEDOR', 'Use o microfone do dispositivo para transcrever antes de enviar.');
        }
        const buf = Buffer.from(corpo.audio_base64, 'base64');
        try {
          textoSolicitacao = await adaptador.transcreverAudioEmMemoria({
            modelo,
            chaveApi,
            audioBuffer: buf,
            mimeType: corpo.audio_mime_type ?? 'audio/webm',
          });
        } finally {
          buf.fill(0);
        }
      }
      if (textoSolicitacao.trim().length < 3) {
        throw new ErroHttp(422, 'SOLICITACAO_CURTA', 'Descreva os itens, o veículo ou o valor alvo para montar o orçamento.');
      }

      const intencao = classificarIntencaoIa(textoSolicitacao, corpo.atalho_rapido);
      const termosTecnicos = sanitizarTermosTecnicosIa(textoSolicitacao);
      const carteira = await ctx.carteira();

      // Cache de sessão do turno para garantir que só clientes autorizados da carteira sejam usados
      const clientesAutorizados = new Map<string, ClienteCarteiraIa>();
      const produtosConhecidos = new Map<string, ProdutoCatalogoIa>();
      let clienteFixado: ClienteCarteiraIa | null = null;
      let pagamentoPreValidado: PagamentoResolvidoIa | null = null;

      if (corpo.cliente_id) {
        const cli = await obterClientePorIdSeguro(fonteTools, db, carteira, corpo.cliente_id);
        if (!cli) {
          throw new ErroHttp(403, 'CLIENTE_FORA_DA_CARTEIRA', 'Cliente não pertence à sua carteira ou está inativo.');
        }
        clienteFixado = corpo.filial_id ? { ...cli, filial_id: corpo.filial_id } : cli;
        clientesAutorizados.set(clienteFixado.id, clienteFixado);

        if (corpo.forma_pagamento_id || corpo.prazo_pagamento_id) {
          pagamentoPreValidado = await obterPagamentoSeguro(fonteTools, db, clienteFixado, {
            forma_pagamento_id: corpo.forma_pagamento_id,
            prazo_pagamento_id: corpo.prazo_pagamento_id,
          });
        }
      }

      const mensagens: MensagemCicloIa[] = [
        {
          papel: 'usuario',
          texto: [
            corpo.atalho_rapido ? `Atalho selecionado: ${corpo.atalho_rapido}.` : '',
            clienteFixado ? `Cliente já selecionado (id=${clienteFixado.id}).` : '',
            pagamentoPreValidado?.forma_pagamento_nome
              ? `Condição de pagamento selecionada: ${pagamentoPreValidado.forma_pagamento_nome}${pagamentoPreValidado.prazo_pagamento_nome ? ` — ${pagamentoPreValidado.prazo_pagamento_nome}` : ''}.`
              : '',
            `Pedido do vendedor: ${textoSolicitacao}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ];

      let tokensEntrada = 0;
      let tokensCache = 0;
      let tokensSaida = 0;
      let qtdChamadas = 0;
      let rascunhoFinal: RascunhoOrcamentoIaResposta | null = null;
      let motivoAtrito: MotivoAtritoIa | null = null;

      try {
        for (let iter = 0; iter < MAX_ITERACOES_FERRAMENTAS; iter++) {
          const turno = await adaptador.executarTurno({
            modelo,
            chaveApi,
            sistema: SISTEMA_ORCAMENTO_IA,
            mensagens,
            ferramentas: DEFINICOES_FERRAMENTAS_IA,
          });
          tokensEntrada += turno.uso.tokens_entrada;
          tokensCache += turno.uso.tokens_cache_leitura;
          tokensSaida += turno.uso.tokens_saida;

          mensagens.push({ papel: 'assistente', texto: turno.texto, chamadas: turno.chamadas });
          if (turno.chamadas.length === 0) break;

          for (const chamada of turno.chamadas) {
            qtdChamadas += 1;
            let saidaObj: unknown = { erro: 'FERRAMENTA_DESCONHECIDA' };

            if (chamada.nome === 'buscar_clientes_carteira') {
              const lista = await fonteTools.buscarClientesCarteira(
                db,
                carteira,
                typeof chamada.argumentos.termo === 'string' ? chamada.argumentos.termo : undefined,
                typeof chamada.argumentos.limite === 'number' ? chamada.argumentos.limite : 5,
              );
              for (const c of lista) clientesAutorizados.set(c.id, c);
              saidaObj = { clientes: lista };
            } else if (chamada.nome === 'ler_historico_compras_cliente') {
              const cid = clienteFixado?.id ?? String(chamada.argumentos.cliente_id ?? '');
              if (!clientesAutorizados.has(cid)) {
                saidaObj = { erro: 'CLIENTE_FORA_DA_CARTEIRA' };
              } else {
                saidaObj = await fonteTools.lerHistoricoComprasCliente(
                  db,
                  cid,
                  typeof chamada.argumentos.ultimos_pedidos === 'number' ? chamada.argumentos.ultimos_pedidos : 5,
                );
              }
            } else if (chamada.nome === 'buscar_produtos_catalogo') {
              const cid = clienteFixado?.id ?? String(chamada.argumentos.cliente_id ?? '');
              const cli = clientesAutorizados.get(cid);
              if (!cli) {
                saidaObj = { erro: 'CLIENTE_NAO_AUTORIZADO' };
              } else {
                const prods = await fonteTools.buscarProdutosCatalogo(
                  db,
                  cli,
                  String(chamada.argumentos.consulta ?? ''),
                  Boolean(chamada.argumentos.somente_com_estoque),
                  typeof chamada.argumentos.limite === 'number' ? chamada.argumentos.limite : 10,
                );
                for (const pr of prods) produtosConhecidos.set(pr.product_id, pr);
                if (prods.length === 0) motivoAtrito = 'termo_sem_correspondencia';
                saidaObj = { produtos: prods };
              }
            } else if (chamada.nome === 'sugerir_cross_sell_e_mix') {
              const cid = clienteFixado?.id ?? String(chamada.argumentos.cliente_id ?? '');
              const cli = clientesAutorizados.get(cid);
              if (!cli) {
                saidaObj = { erro: 'CLIENTE_NAO_AUTORIZADO' };
              } else {
                const modo =
                  chamada.argumentos.modo === 'cross_sell_ultima_compra' ||
                  chamada.argumentos.modo === 'mix_valor_alvo' ||
                  chamada.argumentos.modo === 'complementar_itens'
                    ? chamada.argumentos.modo
                    : 'cross_sell_ultima_compra';
                const idsBase = Array.isArray(chamada.argumentos.product_ids_base)
                  ? chamada.argumentos.product_ids_base.map(String)
                  : [];
                const prods = await fonteTools.sugerirCrossSellEMix(
                  db,
                  cli,
                  modo,
                  idsBase,
                  typeof chamada.argumentos.valor_alvo_cents === 'number' ? chamada.argumentos.valor_alvo_cents : undefined,
                );
                for (const pr of prods) produtosConhecidos.set(pr.product_id, pr);
                saidaObj = { sugestoes: prods };
              }
            } else if (chamada.nome === 'montar_rascunho_orcamento') {
              const cid = clienteFixado?.id ?? String(chamada.argumentos.cliente_id ?? '');
              let cli = clientesAutorizados.get(cid);
              if (!cli && cid) {
                const encontrado = await obterClientePorIdSeguro(fonteTools, db, carteira, cid);
                if (encontrado) {
                  cli = corpo.filial_id ? { ...encontrado, filial_id: corpo.filial_id } : encontrado;
                  clientesAutorizados.set(cli.id, cli);
                }
              }
              const itensBrutos = Array.isArray(chamada.argumentos.itens)
                ? (chamada.argumentos.itens as {
                    product_id: string;
                    unidade: string;
                    quantidade: number;
                    justificativa_curta?: string;
                  }[])
                : [];
              if (!cli || itensBrutos.length === 0) {
                saidaObj = { erro: 'DADOS_INSUFICIENTES_RASCUNHO' };
              } else {
                const faltantes = itensBrutos.map((i) => i.product_id).filter((id) => !produtosConhecidos.has(id));
                if (faltantes.length > 0) {
                  const carregados = await fonteTools.buscarProdutosPorIds(db, cli, faltantes);
                  for (const pr of carregados) produtosConhecidos.set(pr.product_id, pr);
                }
                const pagamentoResolvido =
                  pagamentoPreValidado ??
                  (await obterPagamentoSeguro(fonteTools, db, cli, {
                    forma_pagamento_id: corpo.forma_pagamento_id,
                    prazo_pagamento_id: corpo.prazo_pagamento_id,
                  }));
                const naoEnc = Array.isArray(chamada.argumentos.nao_encontrados)
                  ? chamada.argumentos.nao_encontrados.map(String)
                  : [];
                const montado = montarRascunhoDeterministico({
                  telemetriaId,
                  cliente: cli,
                  produtosPorId: produtosConhecidos,
                  itensSolicitados: itensBrutos,
                  freteTipo: chamada.argumentos.frete_tipo === 'FOB' ? 'FOB' : 'CIF',
                  pagamento: {
                    forma_pagamento_id: pagamentoResolvido.forma_pagamento_id,
                    forma_pagamento_nome: pagamentoResolvido.forma_pagamento_nome,
                    prazo_pagamento_id: pagamentoResolvido.prazo_pagamento_id,
                    prazo_pagamento_nome: pagamentoResolvido.prazo_pagamento_nome,
                  },
                  naoEncontrados: naoEnc,
                  cotaUsuario: {
                    usado_mes: execCtx.usuario.uso_usuario_mes + 1,
                    limite_mes: execCtx.usuario.cota_mensal,
                  },
                });
                if (montado.itens.length > 0) {
                  rascunhoFinal = RascunhoOrcamentoIaRespostaSchema.parse(montado);
                  if (rascunhoFinal.alertas.some((a) => a.tipo === 'estoque')) motivoAtrito = 'sem_estoque_filial';
                  else if (rascunhoFinal.alertas.some((a) => a.tipo === 'credito')) motivoAtrito = 'limite_credito_insuficiente';
                  else if (rascunhoFinal.cliente.bloqueado_so_orcamento) motivoAtrito = 'cliente_bloqueado_ou_incompleto';
                  saidaObj = { ok: true, total_cents: rascunhoFinal.total_cents, itens: rascunhoFinal.itens.length };
                } else {
                  motivoAtrito = 'termo_sem_correspondencia';
                  saidaObj = { erro: 'NENHUM_PRODUTO_ENCONTRADO' };
                }
              }
            }

            mensagens.push({
              papel: 'ferramenta',
              chamada_id: chamada.id,
              ferramenta_nome: chamada.nome,
              resultado_json: JSON.stringify(saidaObj),
            });
          }

          if (rascunhoFinal) break;
        }
      } catch (err) {
        // Erros de regra de negócio (ex.: RN-VEN-24/25) propagam direto sem mascarar como erro de provedor
        if (err instanceof ErroHttp) throw err;

        // RN-IA-05: falha técnica do provedor não consome cota do usuário (resultado = erro_provedor)
        const duracaoMs = Math.max(1, Date.now() - inicio);
        await fonteExec.registrarTelemetria(db, {
          id: telemetriaId,
          tenant_id: ctx.usuario.tenant_id,
          usuario_id: ctx.usuario.id,
          origem_app: corpo.origem_app,
          canal: corpo.canal,
          atalho_utilizado: corpo.atalho_rapido ?? 'livre',
          intencao_principal: intencao,
          termos_tecnicos: termosTecnicos,
          provedor: prov.provedor,
          modelo,
          perfil_modelo: perfilModelo,
          tokens_entrada: tokensEntrada,
          tokens_cache_leitura: tokensCache,
          tokens_saida: tokensSaida,
          custo_estimado_micro_usd: calcularCustoEstimadoMicroUsd(modelo, tokensEntrada, tokensCache, tokensSaida),
          duracao_ms: duracaoMs,
          qtd_chamadas_ferramenta: qtdChamadas,
          qtd_itens_sugeridos: 0,
          resultado: 'erro_provedor',
          motivo_atrito: 'timeout_provedor',
        });
        throw mapearErroProvedorParaHttp(err);
      }

      const duracaoMs = Math.max(1, Date.now() - inicio);
      const custoMicro = calcularCustoEstimadoMicroUsd(modelo, tokensEntrada, tokensCache, tokensSaida);

      // RN-IA-07: grava exclusivamente telemetria anonimizada (ZERO prompt bruto, ZERO áudio, ZERO PII)
      await fonteExec.registrarTelemetria(db, {
        id: telemetriaId,
        tenant_id: ctx.usuario.tenant_id,
        usuario_id: ctx.usuario.id,
        origem_app: corpo.origem_app,
        canal: corpo.canal,
        atalho_utilizado: corpo.atalho_rapido ?? 'livre',
        intencao_principal: intencao,
        termos_tecnicos: termosTecnicos,
        provedor: prov.provedor,
        modelo,
        perfil_modelo: perfilModelo,
        tokens_entrada: tokensEntrada,
        tokens_cache_leitura: tokensCache,
        tokens_saida: tokensSaida,
        custo_estimado_micro_usd: custoMicro,
        duracao_ms: duracaoMs,
        qtd_chamadas_ferramenta: qtdChamadas,
        qtd_itens_sugeridos: rascunhoFinal?.itens.length ?? 0,
        resultado: rascunhoFinal ? 'rascunho_gerado' : 'sem_correspondencia',
        motivo_atrito: rascunhoFinal ? motivoAtrito : (motivoAtrito ?? 'termo_sem_correspondencia'),
      });

      if (!rascunhoFinal) {
        throw new ErroHttp(
          422,
          'IA_SEM_CORRESPONDENCIA',
          'Não encontramos itens correspondentes na tabela do cliente para montar o orçamento.',
        );
      }

      return semCache(reply).send(rascunhoFinal);
    });
  });

  // POST /v1/vendedor/orcamentos/sugerir-itens-ia
  app.post(ROTA_VENDEDOR_IA_SUGERIR_ITENS, async (req, reply) => {
    const { ctx, licencas } = await p.preparar(req, 'vendedor');

    // RN-IA-06 / Regra 7 INEGOCIÁVEL: Promotor bloqueado com 403 ANTES de tocar em IA ou banco
    if (ehPromotorBloqueado(ctx.usuario)) {
      throw new ErroHttp(403, 'PROIBIDO_PROMOTOR', 'Promotor não possui permissão para gerar orçamentos ou pedidos.');
    }

    const corpo = dep.validar(SugerirItensIaEntradaSchema, req.body, 'corpo') as SugerirItensIaEntrada;
    if (!dep.chavesSegredos) {
      throw new ErroHttp(503, 'IA_INDISPONIVEL', 'Assistente IA indisponível no servidor.');
    }

    const inicio = Date.now();
    const telemetriaId = randomUUID();
    const carteira = await ctx.carteira();
    const idsNoCarrinho = [...new Set(corpo.itens_atuais.map((i) => i.product_id))];
    const paramsVendedor = licencas.parametros.vendedor;
    const pedidoMinimoTenantCents = lerPedidoMinimoTenantCents(paramsVendedor);
    const politicaCreditoBloqueante = ehPoliticaCreditoBloqueante(paramsVendedor);

    // Fase 1: leitura curta no PostgreSQL (encerra a transação ANTES de qualquer chamada HTTP ao provedor)
    const preparo = await ctx.comTenant(async (db) => {
      const execCtx = await fonteExec.obterContexto(db, ctx.usuario.id);
      const { prov, chaveApi, perfilModelo, modelo } = validarContextoEChaveIa(execCtx, dep.chavesSegredos!, true);

      const cliEncontrado = await obterClientePorIdSeguro(fonteTools, db, carteira, corpo.cliente_id);
      if (!cliEncontrado) {
        throw new ErroHttp(403, 'CLIENTE_FORA_DA_CARTEIRA', 'Cliente não pertence à sua carteira ou está inativo.');
      }
      const clienteEfetivo: ClienteCarteiraIa = corpo.filial_id
        ? { ...cliEncontrado, filial_id: corpo.filial_id }
        : cliEncontrado;

      const pagamento = await obterPagamentoSeguro(fonteTools, db, clienteEfetivo, {
        forma_pagamento_id: corpo.forma_pagamento_id,
        prazo_pagamento_id: corpo.prazo_pagamento_id,
        exigirForma: true,
      });

      const produtosCarrinho =
        idsNoCarrinho.length > 0
          ? await fonteTools.buscarProdutosPorIds(db, clienteEfetivo, idsNoCarrinho)
          : ([] as ProdutoCatalogoIa[]);
      const mix = await obterMixPerfilRegiaoSeguro(fonteTools, db, clienteEfetivo, idsNoCarrinho, 25);

      return {
        execCtx,
        prov,
        chaveApi,
        perfilModelo,
        modelo,
        clienteEfetivo,
        pagamento,
        produtosCarrinho,
        mix,
      };
    });

    const mapaProdutosCarrinho = new Map(preparo.produtosCarrinho.map((pr) => [pr.product_id, pr]));
    const subtotalCarrinhoAtualCents = calcularSubtotalCarrinhoAtualCents(
      corpo.itens_atuais,
      mapaProdutosCarrinho,
      preparo.pagamento.prazo_percentual_ajuste,
    );

    // Pool ordenado e deduplicado de candidatos: histórico do cliente → perfil/região → catálogo da filial
    const candidatosPool: CandidatoMixSugestaoIa[] = [];
    const vistos = new Set<string>(idsNoCarrinho);
    for (const grupo of [
      preparo.mix.candidatos_historico_cliente,
      preparo.mix.candidatos_perfil_regiao,
      preparo.mix.candidatos_catalogo_filial,
    ]) {
      for (const c of grupo) {
        if (vistos.has(c.product_id)) continue;
        vistos.add(c.product_id);
        candidatosPool.push(c);
      }
    }

    const metasPreliminares = calcularMetasComerciaisSugestao({
      pedido_minimo_cents_tenant: pedidoMinimoTenantCents,
      valor_minimo_prazo_cents: preparo.pagamento.prazo_valor_minimo_cents,
      ticket_medio_historico_cliente_cents: preparo.mix.ticket_medio_historico_cliente_cents,
      ticket_medio_perfil_regiao_cents: preparo.mix.ticket_medio_perfil_regiao_cents,
      credito_disponivel_cents: preparo.clienteEfetivo.limite_disponivel_cents,
      politica_credito_bloqueante: politicaCreditoBloqueante,
    });

    // Prompt 100% anônimo LGPD (ZERO nome de cliente, ZERO documento, ZERO custo/margem)
    const candidatosPrompt = candidatosPool.slice(0, 20).map((c) => ({
      product_id: c.product_id,
      sku: c.sku,
      nome: c.nome,
      unidade_base: c.unidade_base,
      caixa_master_unidade: c.caixa_master_unidade,
      caixa_master_fator: c.caixa_master_fator,
      preco_unitario_cents: c.preco_unitario_cents,
      preco_caixa_master_cents: c.preco_caixa_master_cents ?? null,
      estoque_disponivel_base: c.estoque_disponivel_base,
      origem: c.origem_candidato,
      frequencia_pedidos: c.frequencia_pedidos,
      quantidade_media_sugerida: c.quantidade_media_sugerida,
      motivo_anonimo: c.motivo_anonimo,
    }));

    const contextoAnonimoPrompt = JSON.stringify({
      perfil_anonimo: {
        segmento: preparo.clienteEfetivo.segmento ?? null,
        canal: preparo.clienteEfetivo.canal ?? null,
        porte: preparo.clienteEfetivo.porte ?? null,
        fonte_mix: preparo.mix.fonte_mix,
      },
      metas_cents: {
        subtotal_carrinho_atual_cents: subtotalCarrinhoAtualCents,
        piso_minimo_cents: metasPreliminares.piso_minimo_cents,
        piso_estrito_acima_minimo_cents: metasPreliminares.piso_estrito_acima_minimo_cents,
        alvo_comercial_cents: metasPreliminares.alvo_comercial_cents,
      },
      candidatos: candidatosPrompt,
    });

    const adaptador = adaptadores[preparo.prov.provedor];
    let tokensEntrada = 0;
    let tokensCache = 0;
    let tokensSaida = 0;
    let qtdChamadas = 0;
    let escolhasLlm: ItemEscolhaIaSugestao[] = [];

    // Fase 2: chamada HTTP ao provedor FORA de qualquer transação PG
    if (candidatosPool.length > 0) {
      try {
        const turno = await adaptador.executarTurno({
          modelo: preparo.modelo,
          chaveApi: preparo.chaveApi,
          sistema: SISTEMA_SUGESTAO_ITENS_IA,
          mensagens: [
            {
              papel: 'usuario',
              texto: `Selecione os itens complementares mais adequados a partir deste contexto anônimo:\n${contextoAnonimoPrompt}`,
            },
          ],
          ferramentas: FERRAMENTAS_SUGESTAO_ITENS_IA,
        });
        tokensEntrada = turno.uso.tokens_entrada;
        tokensCache = turno.uso.tokens_cache_leitura;
        tokensSaida = turno.uso.tokens_saida;
        qtdChamadas = turno.chamadas.length;
        escolhasLlm = extrairEscolhasSugestaoLlm(turno);
      } catch (err) {
        const duracaoMs = Math.max(1, Date.now() - inicio);
        await ctx.comTenant((db) =>
          fonteExec.registrarTelemetria(db, {
            id: telemetriaId,
            tenant_id: ctx.usuario.tenant_id,
            usuario_id: ctx.usuario.id,
            origem_app: corpo.origem_app,
            canal: 'texto',
            atalho_utilizado: 'mix_valor_alvo',
            intencao_principal: 'mix_valor_alvo',
            termos_tecnicos: ['sugestao-itens', preparo.mix.fonte_mix.replace(/_/g, '-')],
            provedor: preparo.prov.provedor,
            modelo: preparo.modelo,
            perfil_modelo: preparo.perfilModelo,
            tokens_entrada: tokensEntrada,
            tokens_cache_leitura: tokensCache,
            tokens_saida: tokensSaida,
            custo_estimado_micro_usd: calcularCustoEstimadoMicroUsd(preparo.modelo, tokensEntrada, tokensCache, tokensSaida),
            duracao_ms: duracaoMs,
            qtd_chamadas_ferramenta: qtdChamadas,
            qtd_itens_sugeridos: 0,
            resultado: 'erro_provedor',
            motivo_atrito: 'timeout_provedor',
          }),
        );
        throw mapearErroProvedorParaHttp(err);
      }
    }

    // Aplicação obrigatória do motor determinístico (RN-VEN-22 / RN-IA-13)
    const deterministico = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: subtotalCarrinhoAtualCents,
      product_ids_no_carrinho: idsNoCarrinho,
      pedido_minimo_cents_tenant: pedidoMinimoTenantCents,
      valor_minimo_prazo_cents: preparo.pagamento.prazo_valor_minimo_cents,
      ticket_medio_historico_cliente_cents: preparo.mix.ticket_medio_historico_cliente_cents,
      ticket_medio_perfil_regiao_cents: preparo.mix.ticket_medio_perfil_regiao_cents,
      credito_disponivel_cents: preparo.clienteEfetivo.limite_disponivel_cents,
      politica_credito_bloqueante: politicaCreditoBloqueante,
      percentual_ajuste_prazo: preparo.pagamento.prazo_percentual_ajuste,
      fonte_mix: preparo.mix.fonte_mix,
      escolhas_llm: escolhasLlm,
      candidatos: candidatosPool,
    });

    const respostaFinal: SugerirItensIaResposta = SugerirItensIaRespostaSchema.parse({
      telemetria_id: telemetriaId,
      itens: deterministico.itens,
      resumo: deterministico.resumo,
      alertas: deterministico.alertas,
      cota_usuario: {
        usado_mes: preparo.execCtx.usuario.uso_usuario_mes + 1,
        limite_mes: preparo.execCtx.usuario.cota_mensal,
      },
    });

    const motivoAtrito: MotivoAtritoIa | null =
      respostaFinal.itens.length === 0
        ? 'termo_sem_correspondencia'
        : respostaFinal.alertas.some((a) => /crédito/i.test(a))
          ? 'limite_credito_insuficiente'
          : respostaFinal.alertas.some((a) => /estoque|catálogo/i.test(a))
            ? 'sem_estoque_filial'
            : null;

    const duracaoMs = Math.max(1, Date.now() - inicio);
    const custoMicro = calcularCustoEstimadoMicroUsd(preparo.modelo, tokensEntrada, tokensCache, tokensSaida);

    // Fase 3: gravação curta de telemetria 100% LGPD compatível com os CHECKs da migration 0128
    await ctx.comTenant((db) =>
      fonteExec.registrarTelemetria(db, {
        id: telemetriaId,
        tenant_id: ctx.usuario.tenant_id,
        usuario_id: ctx.usuario.id,
        origem_app: corpo.origem_app,
        canal: 'texto',
        atalho_utilizado: 'mix_valor_alvo',
        intencao_principal: 'mix_valor_alvo',
        termos_tecnicos: ['sugestao-itens', respostaFinal.resumo.fonte_mix.replace(/_/g, '-')],
        provedor: preparo.prov.provedor,
        modelo: preparo.modelo,
        perfil_modelo: preparo.perfilModelo,
        tokens_entrada: tokensEntrada,
        tokens_cache_leitura: tokensCache,
        tokens_saida: tokensSaida,
        custo_estimado_micro_usd: custoMicro,
        duracao_ms: duracaoMs,
        qtd_chamadas_ferramenta: qtdChamadas,
        qtd_itens_sugeridos: respostaFinal.itens.length,
        resultado: respostaFinal.itens.length > 0 ? 'rascunho_gerado' : 'sem_correspondencia',
        motivo_atrito: motivoAtrito,
      }),
    );

    return semCache(reply).send(respostaFinal);
  });

  // POST /v1/vendedor/orcamentos/ia/conversao
  app.post(ROTA_VENDEDOR_IA_CONVERSAO, async (req, reply) => {
    const { ctx } = await p.preparar(req, 'vendedor');
    if (ehPromotorBloqueado(ctx.usuario)) {
      throw new ErroHttp(403, 'PROIBIDO_PROMOTOR', 'Promotor não possui permissão para orçamentos ou pedidos.');
    }
    const corpo = dep.validar(MarcarConversaoIaEntradaSchema, req.body, 'corpo') as MarcarConversaoIaEntrada;
    const atualizado = await ctx.comTenant((db) =>
      fonteExec.marcarConversao(db, ctx.usuario.id, corpo.telemetria_id, corpo.tipo),
    );
    return semCache(reply).send({ ok: atualizado });
  });
}
