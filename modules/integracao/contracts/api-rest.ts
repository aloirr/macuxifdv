/**
 * Contratos da API REST própria do Macuxi FDV e do Consumidor Nativo do Macuxi ERP (ADR 0089, T-0227 Fase 2B;
 * RN-INT-24 a RN-INT-28, RN-INT-32, RN-INT-33).
 *
 * Reutiliza integralmente a fonte única em `@macuxi/platform-sdk` (`api-rest-v1.ts`) para eliminar qualquer duplicidade
 * entre SDK, módulo `integracao`, API e BKO.
 */
import { z } from 'zod';
import {
  CADENCIA_DELTA_MIN_MINUTOS,
  ModoIntegracaoEmpresa,
  TAMANHO_PREFIXO_SEGREDO,
  mascararPrefixoSegredo,
} from '@macuxi/platform-sdk';
import { DataHoraUtc, Uuid } from './base';
import { ConectorIdentificador } from './hub';

export {
  AcaoEscopoRestFdv,
  CABECALHOS_API_REST_FDV,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  CursorDeltaDados,
  ESCOPO_LEGADO_CONECTOR,
  ESCOPOS_API_REST_FDV_VALIDOS,
  EscopoApiRestFdvSchema,
  EscopoCredencialFdvSchema,
  METADADOS_RECURSOS_REST_FDV,
  MODO_INTEGRACAO_PADRAO,
  MODOS_INTEGRACAO_EMPRESA,
  ModoIntegracaoEmpresa,
  PRESETS_ESCOPOS_REST_FDV,
  QueryListaDeltaFdv,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_API_REST_FDV,
  RECURSOS_EXCLUSIVOS_FDV,
  RecursoApiRestFdv,
  TRANSICOES_MODO_INTEGRACAO,
  type CodigoBloqueioHubPorModo,
  type ContextoLegadoConector,
  type EscopoApiRestFdv,
  type IdentificadorRest,
  type MetadadosRecursoRestFdv,
  type MotivoTransicaoModoInvalida,
  type OrigemRecursoRestFdv,
  type PresetEscoposRestFdv,
  type PresetEscoposRestFdvId,
  type ResultadoBloqueioHubPorModo,
  type ResultadoTransicaoModo,
} from '@macuxi/platform-sdk';

// ---------------------------------------------------------------------------------------------------------------------
// 1. Métodos de idempotência, trava anti-duplicidade 409 e gestão do modo de integração (RN-INT-24, RN-INT-25, RN-INT-33)
// ---------------------------------------------------------------------------------------------------------------------

/** Métodos HTTP protegidos por `Idempotency-Key` 24 h nas rotas REST unitárias (`integracao.idempotencia_api`, RN-INT-25). */
export const METODOS_IDEMPOTENCIA_API = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type MetodoIdempotenciaApi = (typeof METODOS_IDEMPOTENCIA_API)[number];

export const CODIGOS_BLOQUEIO_HUB_MODO = [
  'MODO_CONSUMIDOR_ERP_ATIVO',
  'EM_VIRADA_VALIDACAO',
  'MODO_COMPAT_MAXPEDIDO_ATIVO',
] as const;
export const CodigoBloqueioHubModoSchema = z.enum(CODIGOS_BLOQUEIO_HUB_MODO);

/** Corpo do HTTP 409 Conflict emitido quando o Hub externo tenta escrever em empresa fora de `hub_proprio` (RN-INT-24, RN-INT-35). */
export const RecusaBloqueioHubModo = z.object({
  codigo: CodigoBloqueioHubModoSchema,
  mensagem: z.string().min(1),
  detalhes: z.object({
    modo_atual: z.enum(['em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido']),
    entidade: z.string().min(1),
  }),
  erros: z
    .array(
      z.object({
        codigo: CodigoBloqueioHubModoSchema,
        campo: z.string().nullable(),
        mensagem: z.string().min(1),
      }),
    )
    .min(1)
    .optional(),
  requisicao_id: z.string().nullish(),
});
export type RecusaBloqueioHubModo = z.infer<typeof RecusaBloqueioHubModo>;

/** `GET /v1/integracao/modo`: estado vigente da empresa em `integracao.empresa_modo` (ausência de linha = `hub_proprio`). */
export const EmpresaModoResumo = z.object({
  modo: ModoIntegracaoEmpresa,
  origem: z.enum(['padrao', 'configurado']),
  alterado_em: DataHoraUtc.nullable(),
  alterado_por_usuario_id: Uuid.nullable(),
  motivo: z.string().max(500).nullable(),
  virada_iniciada_em: DataHoraUtc.nullable(),
  virada_concluida_em: DataHoraUtc.nullable(),
  ultima_reconciliacao_em: DataHoraUtc.nullable(),
  reconciliacao_ok: z.boolean(),
  transicoes_permitidas: z.array(ModoIntegracaoEmpresa),
});
export type EmpresaModoResumo = z.infer<typeof EmpresaModoResumo>;

/** `PUT /v1/integracao/modo`: transição controlada pela máquina de estados da RN-INT-33. */
export const EmpresaModoAlterarEntrada = z.object({
  modo: ModoIntegracaoEmpresa,
  motivo: z.string().trim().min(1, 'motivo não pode ser vazio').max(500, 'motivo aceita até 500 caracteres').nullish(),
  /** Pré-condição da RN-INT-33 para `em_virada_validacao -> consumidor_erp_rest`. */
  reconciliacao_ok: z.boolean().optional(),
  /** Pré-condição da RN-INT-33 para `em_virada_validacao -> consumidor_erp_rest`. */
  pedido_teste_validado: z.boolean().optional(),
  /** Pré-condição da RN-INT-33 para rollback `consumidor_erp_rest -> hub_proprio`. */
  worker_erp_pausado: z.boolean().optional(),
});
export type EmpresaModoAlterarEntrada = z.infer<typeof EmpresaModoAlterarEntrada>;

// ---------------------------------------------------------------------------------------------------------------------
// 2. Configuração da conexão com o Macuxi ERP (integracao.conexao_erp_rest — RN-INT-28, RN-INT-32)
// ---------------------------------------------------------------------------------------------------------------------

const REGEX_URL_HTTPS_ERP = /^https:\/\/[A-Za-z0-9.:[\]-]+(\/[^\s?#@]*)?$/;

/** URL base HTTPS do Macuxi ERP, alinhada ao CHECK `conexao_erp_rest_url_https` da migração 0123. */
export const UrlBaseErpRestSchema = z
  .string()
  .trim()
  .max(500, 'url_base aceita até 500 caracteres')
  .regex(REGEX_URL_HTTPS_ERP, 'url_base deve começar com https:// e não pode conter query, fragmento ou credenciais');
export type UrlBaseErpRestSchema = z.infer<typeof UrlBaseErpRestSchema>;

/** Entrada para configurar ou atualizar `integracao.conexao_erp_rest` (segredos só entram aqui e nunca saem). */
export const ConexaoErpRestEntrada = z.object({
  url_base: UrlBaseErpRestSchema,
  conector_id: ConectorIdentificador,
  /** Chave de API gerada no Macuxi ERP (obrigatória na criação; opcional na edição quando mantida). */
  chave_api: z.string().trim().min(16, 'chave_api deve ter ao menos 16 caracteres').max(512).optional(),
  /** Segredo HMAC-SHA256 do Webhook gerado no Macuxi ERP (opcional; nunca retornado em claro). */
  webhook_segredo: z.string().trim().min(16, 'webhook_segredo deve ter ao menos 16 caracteres').max(512).nullish(),
  /** Cadência delta em minutos (piso oficial 15 min, máximo 1440 min — RN-INT-32). */
  cadencia_delta_min: z
    .number()
    .int('cadencia_delta_min deve ser um número inteiro')
    .min(CADENCIA_DELTA_MIN_MINUTOS, `cadencia_delta_min mínima é ${CADENCIA_DELTA_MIN_MINUTOS} minutos (RN-INT-32)`)
    .max(1440, 'cadencia_delta_min aceita até 1440 minutos')
    .default(CADENCIA_DELTA_MIN_MINUTOS),
  webhook_ativo: z.boolean().default(false),
  ativo: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if (v.webhook_segredo === null && v.webhook_ativo) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['webhook_segredo'],
      message: 'Não é possível remover o segredo do webhook mantendo webhook_ativo = true. Desative o webhook ou informe um novo segredo.',
    });
  }
});
export type ConexaoErpRestEntrada = z.infer<typeof ConexaoErpRestEntrada>;

/** Prefixo da rota canônica agnóstica do receptor de webhooks de API do ERP no FDV (ADR 0089 §3.3, RN-INT-30). */
export const CAMINHO_BASE_WEBHOOK_ERP = '/integracao/v1/webhooks/erp' as const;

/** Prefixo legado mantido como alias retrocompatível para integrações já configuradas. */
export const CAMINHO_BASE_WEBHOOK_ERP_LEGADO = '/integracao/v1/webhooks/macuxi-erp' as const;

/** Monta o caminho canônico do receptor de webhooks de API do ERP para a empresa (`/integracao/v1/webhooks/erp/:tenant_codigo`). */
export function montarCaminhoWebhookErp(tenantCodigo: string): string {
  const limpo = tenantCodigo.trim();
  if (!limpo) {
    throw new RangeError('montarCaminhoWebhookErp: tenantCodigo é obrigatório');
  }
  return `${CAMINHO_BASE_WEBHOOK_ERP}/${encodeURIComponent(limpo)}`;
}

/** Identificador do conector técnico interno em `integracao.conector` usado pelo consumidor REST do ERP. */
export const IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP = 'macuxi-erp-rest' as const;

/** Diagnóstico de transporte HTTP dos cursores REST (`integracao.erp_cursor`, CICLO-02/03). */
export const ConexaoErpRestTransporteHttp = z
  .object({
    status: z.enum(['ok', 'com_falha', 'nunca_sincronizado']),
    recursos_com_falha: z.number().int().nonnegative(),
    tentativas_falha_total: z.number().int().nonnegative(),
    ultimo_erro_codigo: z.string().max(100).nullable(),
  })
  .strict();
export type ConexaoErpRestTransporteHttp = z.infer<typeof ConexaoErpRestTransporteHttp>;

/** Registro rejeitado na aplicação dos lotes do consumidor REST (`integracao.lote_linha_erro`, CICLO-02/03). */
export const ConexaoErpRestRegistroAfetado = z
  .object({
    entidade: z.string().min(1).max(60),
    external_id: z.string().max(255).nullable(),
    campo: z.string().max(100).nullable(),
    codigo: z.string().min(1).max(80),
    mensagem: z.string().min(1).max(1000),
    ocorrido_em: DataHoraUtc,
  })
  .strict();
export type ConexaoErpRestRegistroAfetado = z.infer<typeof ConexaoErpRestRegistroAfetado>;

/** Diagnóstico de aplicação dos dados nos lotes do conector REST (`integracao.lote` + `integracao.lote_linha_erro`). */
export const ConexaoErpRestAplicacaoDados = z
  .object({
    status: z.enum(['ok', 'com_rejeicoes', 'falhou', 'sem_lotes']),
    lotes_com_erro: z.number().int().nonnegative(),
    linhas_rejeitadas: z.number().int().nonnegative(),
    registros_afetados: z.array(ConexaoErpRestRegistroAfetado),
  })
  .strict();
export type ConexaoErpRestAplicacaoDados = z.infer<typeof ConexaoErpRestAplicacaoDados>;

/**
 * Saída pública de `integracao.conexao_erp_rest` (`.strict()` — RN-INT-28):
 * expõe APENAS prefixos mascarados (`mascararPrefixoSegredo`), nunca a chave de API, o segredo HMAC ou bytes cifrados.
 */
export const ConexaoErpRestResumo = z
  .object({
    id: Uuid,
    url_base: UrlBaseErpRestSchema,
    conector_id: ConectorIdentificador,
    chave_api_prefixo: z.string().min(4).max(16),
    chave_api_mascarada: z.string().min(4),
    tem_chave_api: z.boolean(),
    webhook_segredo_prefixo: z.string().min(4).max(16).nullable(),
    webhook_segredo_mascarado: z.string().nullable(),
    tem_webhook_segredo: z.boolean(),
    webhook_rotacao_ativa: z.boolean(),
    webhook_rotacao_expira_em: DataHoraUtc.nullable(),
    /** URL canônica do receptor de webhooks do tenant (`/integracao/v1/webhooks/erp/:tenant_codigo`). */
    webhook_url: z.string().min(1).max(300).nullable().optional(),
    cadencia_delta_min: z.number().int().min(CADENCIA_DELTA_MIN_MINUTOS).max(1440),
    webhook_ativo: z.boolean(),
    ultimo_sincronismo_em: DataHoraUtc.nullable(),
    ultimo_status: z.string().max(80).nullable(),
    ultimo_teste_em: DataHoraUtc.nullable(),
    ultimo_teste_ok: z.boolean().nullable(),
    pausado_em: DataHoraUtc.nullable(),
    motivo_pausa: z.string().max(300).nullable(),
    ativo: z.boolean(),
    atualizado_em: DataHoraUtc,
    /** Diagnóstico separado do transporte HTTP REST (aditivo/opcional para retrocompatibilidade). */
    transporte_http: ConexaoErpRestTransporteHttp.optional(),
    /** Diagnóstico separado da aplicação dos dados nos lotes do Hub (aditivo/opcional para retrocompatibilidade). */
    aplicacao_dados: ConexaoErpRestAplicacaoDados.optional(),
  })
  .strict();
export type ConexaoErpRestResumo = z.infer<typeof ConexaoErpRestResumo>;

/** Envelope de consulta da conexão com API do ERP (`conexao: null` quando ainda não configurada). */
export const ConexaoErpRestResposta = z
  .object({
    conexao: ConexaoErpRestResumo.nullable(),
    /** Caminho canônico do receptor de webhooks da empresa (mesmo antes de salvar a conexão). */
    webhook_url: z.string().min(1).max(300).nullable().optional(),
  })
  .strict();
export type ConexaoErpRestResposta = z.infer<typeof ConexaoErpRestResposta>;

/** Resposta de `PUT /v1/integracao/conexao-erp` (expõe `webhook_segredo_gerado` uma única vez só quando gerado pelo FDV). */
export const ConexaoErpRestSalvarResposta = z
  .object({
    conexao: ConexaoErpRestResumo,
    webhook_segredo_gerado: z.string().min(16).max(512).optional(),
  })
  .strict();
export type ConexaoErpRestSalvarResposta = z.infer<typeof ConexaoErpRestSalvarResposta>;

/** Diagnóstico de `POST /v1/integracao/conexao-erp/testar` (sem chave, cabeçalho nem corpo bruto do ERP). */
export const ConexaoErpRestTesteResultado = z
  .object({
    ok: z.boolean(),
    status_http: z.number().int().min(100).max(599).nullable(),
    codigo_erro: z.string().max(80).nullable(),
    mensagem: z.string().min(1).max(300),
    latencia_ms: z.number().int().nonnegative(),
    testado_em: DataHoraUtc,
    escopo_insuficiente: z.boolean(),
  })
  .strict();
export type ConexaoErpRestTesteResultado = z.infer<typeof ConexaoErpRestTesteResultado>;

/** Entrada de `POST /v1/integracao/conexao-erp/rotacionar-webhook` (omitido = gera `whsec_...` com 24 h de convivência). */
export const ConexaoErpRestRotacionarWebhookEntrada = z.object({
  webhook_segredo: z.string().trim().min(16, 'webhook_segredo deve ter ao menos 16 caracteres').max(512).optional(),
});
export type ConexaoErpRestRotacionarWebhookEntrada = z.infer<typeof ConexaoErpRestRotacionarWebhookEntrada>;

/** Resposta de `POST /v1/integracao/conexao-erp/rotacionar-webhook`. */
export const ConexaoErpRestRotacaoWebhookResposta = z
  .object({
    conexao: ConexaoErpRestResumo,
    webhook_segredo_gerado: z.string().min(16).max(512).optional(),
    rotacao_expira_em: DataHoraUtc.nullable(),
  })
  .strict();
export type ConexaoErpRestRotacaoWebhookResposta = z.infer<typeof ConexaoErpRestRotacaoWebhookResposta>;

/** Resposta de `DELETE /v1/integracao/conexao-erp` (desativação lógica; gatilho do banco zera todas as cifras). */
export const ConexaoErpRestDesativadaResposta = z
  .object({
    desativada: z.boolean(),
    id: Uuid,
  })
  .strict();
export type ConexaoErpRestDesativadaResposta = z.infer<typeof ConexaoErpRestDesativadaResposta>;

/** Monta `ConexaoErpRestResumo` mascarando prefixos e descartando qualquer campo sensível (RN-INT-28). */
export function montarResumoConexaoErpRest(entrada: {
  id: string;
  url_base: string;
  conector_id: string;
  chave_api_prefixo: string;
  tem_chave_api: boolean;
  webhook_segredo_prefixo: string | null;
  tem_webhook_segredo: boolean;
  webhook_rotacao_expira_em: string | null;
  webhook_url?: string | null;
  cadencia_delta_min: number;
  webhook_ativo: boolean;
  ultimo_sincronismo_em: string | null;
  ultimo_status: string | null;
  ultimo_teste_em: string | null;
  ultimo_teste_ok: boolean | null;
  pausado_em: string | null;
  motivo_pausa: string | null;
  ativo: boolean;
  atualizado_em: string;
  transporte_http?: ConexaoErpRestTransporteHttp;
  aplicacao_dados?: ConexaoErpRestAplicacaoDados;
  agora?: string;
}): ConexaoErpRestResumo {
  const agoraMs = entrada.agora ? Date.parse(entrada.agora) : Date.now();
  const expiraMs = entrada.webhook_rotacao_expira_em ? Date.parse(entrada.webhook_rotacao_expira_em) : Number.NaN;
  const webhookRotacaoAtiva = Number.isFinite(expiraMs) && expiraMs > agoraMs;
  const prefixoChave = entrada.chave_api_prefixo.slice(0, TAMANHO_PREFIXO_SEGREDO);
  const prefixoWebhook = entrada.webhook_segredo_prefixo ? entrada.webhook_segredo_prefixo.slice(0, TAMANHO_PREFIXO_SEGREDO) : null;
  return ConexaoErpRestResumo.parse({
    id: entrada.id,
    url_base: entrada.url_base,
    conector_id: entrada.conector_id,
    chave_api_prefixo: prefixoChave,
    chave_api_mascarada: mascararPrefixoSegredo(prefixoChave),
    tem_chave_api: entrada.tem_chave_api,
    webhook_segredo_prefixo: prefixoWebhook,
    webhook_segredo_mascarado: prefixoWebhook ? mascararPrefixoSegredo(prefixoWebhook) : null,
    tem_webhook_segredo: entrada.tem_webhook_segredo,
    webhook_rotacao_ativa: webhookRotacaoAtiva,
    webhook_rotacao_expira_em: entrada.webhook_rotacao_expira_em,
    ...(entrada.webhook_url !== undefined ? { webhook_url: entrada.webhook_url } : {}),
    cadencia_delta_min: entrada.cadencia_delta_min,
    webhook_ativo: entrada.webhook_ativo,
    ultimo_sincronismo_em: entrada.ultimo_sincronismo_em,
    ultimo_status: entrada.ultimo_status,
    ultimo_teste_em: entrada.ultimo_teste_em,
    ultimo_teste_ok: entrada.ultimo_teste_ok,
    pausado_em: entrada.pausado_em,
    motivo_pausa: entrada.motivo_pausa,
    ativo: entrada.ativo,
    atualizado_em: entrada.atualizado_em,
    ...(entrada.transporte_http !== undefined ? { transporte_http: entrada.transporte_http } : {}),
    ...(entrada.aplicacao_dados !== undefined ? { aplicacao_dados: entrada.aplicacao_dados } : {}),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Webhooks do Macuxi ERP e Consumidor REST Delta (ADR 0089 §3.2–§3.3, ADR 0027 §4/§7; RN-INT-29..32)
// ---------------------------------------------------------------------------------------------------------------------

/** Estados da fila `integracao.webhook_recebido` (espelhando o CHECK da migração 0123). */
export const ESTADOS_WEBHOOK_RECEBIDO_ERP = ['recebido', 'processando', 'concluido', 'falhou'] as const;
export const EstadoWebhookRecebidoErp = z.enum(ESTADOS_WEBHOOK_RECEBIDO_ERP);
export type EstadoWebhookRecebidoErp = z.infer<typeof EstadoWebhookRecebidoErp>;

/** Catálogo oficial dos eventos públicos de webhook emitidos pelo Macuxi ERP (ADR 0027 §7.1). */
export const EVENTOS_WEBHOOK_ERP_CONHECIDOS = [
  'cadastros.filial.alterada@v1',
  'cadastros.vendedor.alterado@v1',
  'cadastros.condicao_pagamento.alterada@v1',
  'cadastros.produto.alterado@v1',
  'cadastros.preco.alterado@v1',
  'cadastros.estoque.alterado@v1',
  'cadastros.cliente.alterado@v1',
  'cadastros.cliente_endereco.alterado@v1',
  'cadastros.pre_cadastro.decidido@v1',
  'pedido.pedido.recebido@v1',
  'pedido.pedido.aprovado@v1',
  'pedido.pedido.recusado@v1',
  'pedido.pedido.cancelado@v1',
  'pedido.pedido.faturado@v1',
  'faturamento.titulo.gerado@v1',
  'faturamento.titulo.baixado@v1',
  'faturamento.nota.autorizada@v1',
  'faturamento.nota.cancelada@v1',
  'plataforma.webhook.teste@v1',
] as const;
export type EventoWebhookErpConhecido = (typeof EVENTOS_WEBHOOK_ERP_CONHECIDOS)[number];

/** Envelope JSON enviado pelo despachante de webhooks do Macuxi ERP (ADR 0027 §7.2). */
export const WebhookErpEnvelope = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  evento: z.string().trim().min(1).max(120).optional(),
  tenant_codigo: z.string().trim().min(1).max(100).optional(),
  ocorrido_em: z.string().datetime({ offset: true }).optional(),
  dados: z.record(z.unknown()).optional(),
});
export type WebhookErpEnvelope = z.infer<typeof WebhookErpEnvelope>;

/** Resposta 202 Accepted do receptor `POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo` (RN-INT-30). */
export const WebhookErpAceitoResposta = z
  .object({
    aceito: z.literal(true),
    webhook_id: z.string().min(1).max(128),
    duplicado: z.boolean(),
    status: z.enum(['recebido', 'ja_recebido']),
  })
  .strict();
export type WebhookErpAceitoResposta = z.infer<typeof WebhookErpAceitoResposta>;

/** Envelope paginado padrão de `GET /v1/<recurso>` da ADR 0027 §4 (RN-INT-32). */
export const RespostaListaDeltaErp = z.object({
  itens: z.array(z.record(z.unknown())),
  proximo_cursor: z.string().min(1).max(2048).nullable(),
  tem_mais: z.boolean(),
  servidor_em: z.string().datetime({ offset: true }),
});
export type RespostaListaDeltaErp = z.infer<typeof RespostaListaDeltaErp>;

// ---------------------------------------------------------------------------------------------------------------------
// 4. Gestão BKO/Portal do Modo 3 — Compatibilidade Plug-and-Play (ADR 0092, RN-INT-35, RN-INT-36, RN-INT-39)
//    Sem nenhum nome legado de protocolo nos contratos públicos do módulo (Regra 1).
// ---------------------------------------------------------------------------------------------------------------------

export const CompatEndpointMetricaResumo = z.object({
  endpoint: z.string().min(1).max(80),
  modo_tratamento: z.enum(['ativo', 'passivo']),
  direcao: z.enum(['entrada', 'saida_retorno']),
  ultima_chamada_em: DataHoraUtc,
  total_chamadas: z.number().int().nonnegative(),
  total_registros: z.number().int().nonnegative(),
  ultimo_lote_registros: z.number().int().nonnegative(),
  ultimo_status_http: z.number().int().min(100).max(599),
});
export type CompatEndpointMetricaResumo = z.infer<typeof CompatEndpointMetricaResumo>;

export const CompatModoStatusResposta = z.object({
  ativo: z.boolean(),
  modo_empresa: ModoIntegracaoEmpresa,
  url_unica: z.string().min(1).max(500),
  login: z.string().nullable(),
  ultimo_login_em: DataHoraUtc.nullable(),
  ultima_carga_em: DataHoraUtc.nullable(),
  endpoints_ativos: z.number().int().nonnegative(),
  endpoints_passivos: z.number().int().nonnegative(),
  pedidos_retornados_hoje: z.number().int().nonnegative(),
  endpoints: z.array(CompatEndpointMetricaResumo),
});
export type CompatModoStatusResposta = z.infer<typeof CompatModoStatusResposta>;

export const CompatCredencialGeradaResposta = z.object({
  url_unica: z.string().min(1).max(500),
  login: z.string().min(4).max(64),
  senha: z.string().min(12).max(128),
  versao_senha: z.number().int().positive(),
});
export type CompatCredencialGeradaResposta = z.infer<typeof CompatCredencialGeradaResposta>;

export const CompatModoDesativadoResposta = z.object({
  ok: z.literal(true),
  modo_empresa: z.literal('hub_proprio'),
  revogadas: z.number().int().nonnegative(),
});
export type CompatModoDesativadoResposta = z.infer<typeof CompatModoDesativadoResposta>;


