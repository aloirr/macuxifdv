/**
 * Contratos da API REST própria do Macuxi FDV e do Consumidor Nativo do Macuxi ERP (ADR 0089, T-0227 Fase 2B;
 * RN-INT-24 a RN-INT-28, RN-INT-32, RN-INT-33).
 *
 * Reutiliza integralmente a fonte única em `@macuxi/platform-sdk` (`api-rest-v1.ts`) para eliminar qualquer duplicidade
 * entre SDK, módulo `integracao`, API e BKO.
 */
import { z } from 'zod';
import {
  ACOES_ESCOPO_REST_FDV,
  AcaoEscopoRestFdv,
  BACKOFF_CONSUMIDOR_ERP_MINUTOS,
  CABECALHOS_API_REST_FDV,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  CursorDeltaDados,
  ENTIDADES_LEGADAS_HUB_FDV,
  ESCOPO_LEGADO_CONECTOR,
  ESCOPOS_API_REST_FDV_VALIDOS,
  EscopoApiRestFdvSchema,
  EscopoCredencialFdvSchema,
  EXTERNAL_ID_REST_MAX,
  IDS_PRESET_ESCOPOS_REST_FDV,
  JANELA_ANTI_REPLAY_WEBHOOK_S,
  JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
  LIMITE_LISTA_DELTA_MAX,
  LIMITE_LISTA_DELTA_MIN,
  LIMITE_LISTA_DELTA_PADRAO,
  MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV,
  MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO,
  METADADOS_RECURSOS_REST_FDV,
  MODO_INTEGRACAO_PADRAO,
  MODOS_INTEGRACAO_EMPRESA,
  ModoIntegracaoEmpresa,
  ORDEM_DELTA_RECURSOS_ERP,
  PREFIXO_API_REST_ALIAS,
  PREFIXO_API_REST_CANONICO,
  PRESETS_ESCOPOS_REST_FDV,
  QueryListaDeltaFdv,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_API_REST_FDV,
  RECURSOS_EXCLUSIVOS_FDV,
  RecursoApiRestFdv,
  TAMANHO_PREFIXO_SEGREDO,
  TRANSICOES_MODO_INTEGRACAO,
  mascararPrefixoSegredo,
  type CodigoBloqueioHubPorModo,
  type ContextoLegadoConector,
  type EntidadeLegadaHubFdv,
  type EscopoApiRestFdv,
  type IdentificadorRest,
  type MetadadosRecursoRestFdv,
  type MotivoTransicaoModoInvalida,
  type OrigemRecursoRestFdv,
  type PresetEscoposRestFdv,
  type PresetEscoposRestFdvId,
  type RecursoAlinhadoErp,
  type RecursoExclusivoFdv,
  type ResultadoBloqueioHubPorModo,
  type ResultadoTransicaoModo,
} from '@macuxi/platform-sdk';
import { DataHoraUtc, Uuid } from './base';
import { ConectorIdentificador } from './hub';

export {
  ACOES_ESCOPO_REST_FDV,
  AcaoEscopoRestFdv,
  BACKOFF_CONSUMIDOR_ERP_MINUTOS,
  CABECALHOS_API_REST_FDV,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  CursorDeltaDados,
  ENTIDADES_LEGADAS_HUB_FDV,
  ESCOPO_LEGADO_CONECTOR,
  ESCOPOS_API_REST_FDV_VALIDOS,
  EscopoApiRestFdvSchema,
  EscopoCredencialFdvSchema,
  EXTERNAL_ID_REST_MAX,
  IDS_PRESET_ESCOPOS_REST_FDV,
  JANELA_ANTI_REPLAY_WEBHOOK_S,
  JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
  LIMITE_LISTA_DELTA_MAX,
  LIMITE_LISTA_DELTA_MIN,
  LIMITE_LISTA_DELTA_PADRAO,
  MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV,
  MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO,
  METADADOS_RECURSOS_REST_FDV,
  MODO_INTEGRACAO_PADRAO,
  MODOS_INTEGRACAO_EMPRESA,
  ModoIntegracaoEmpresa,
  ORDEM_DELTA_RECURSOS_ERP,
  PREFIXO_API_REST_ALIAS,
  PREFIXO_API_REST_CANONICO,
  PRESETS_ESCOPOS_REST_FDV,
  QueryListaDeltaFdv,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_API_REST_FDV,
  RECURSOS_EXCLUSIVOS_FDV,
  RecursoApiRestFdv,
  TAMANHO_PREFIXO_SEGREDO,
  TRANSICOES_MODO_INTEGRACAO,
  mascararPrefixoSegredo,
  type CodigoBloqueioHubPorModo,
  type ContextoLegadoConector,
  type EntidadeLegadaHubFdv,
  type EscopoApiRestFdv,
  type IdentificadorRest,
  type MetadadosRecursoRestFdv,
  type MotivoTransicaoModoInvalida,
  type OrigemRecursoRestFdv,
  type PresetEscoposRestFdv,
  type PresetEscoposRestFdvId,
  type RecursoAlinhadoErp,
  type RecursoExclusivoFdv,
  type ResultadoBloqueioHubPorModo,
  type ResultadoTransicaoModo,
};

export type EscopoCredencialFdv = z.infer<typeof EscopoCredencialFdvSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// 1. Trava anti-duplicidade 409 e gestão do modo de integração da empresa (RN-INT-24, RN-INT-33)
// ---------------------------------------------------------------------------------------------------------------------

export const CODIGOS_BLOQUEIO_HUB_MODO = ['MODO_CONSUMIDOR_ERP_ATIVO', 'EM_VIRADA_VALIDACAO'] as const;
export const CodigoBloqueioHubModoSchema = z.enum(CODIGOS_BLOQUEIO_HUB_MODO);

/** Corpo do HTTP 409 Conflict emitido quando o Hub externo tenta escrever em empresa fora de `hub_proprio` (RN-INT-24). */
export const RecusaBloqueioHubModo = z.object({
  codigo: CodigoBloqueioHubModoSchema,
  mensagem: z.string().min(1),
  detalhes: z.object({
    modo_atual: z.enum(['em_virada_validacao', 'consumidor_erp_rest']),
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
// 2. Gestão de credenciais com `nome` e `escopos[]` (RN-INT-26, RN-INT-27)
// ---------------------------------------------------------------------------------------------------------------------

/** Nome amigável da credencial em `integracao.credencial.nome` (`1..120` chars, alinhado à migração 0123). */
export const NomeCredencialFdv = z
  .string()
  .trim()
  .min(1, 'informe o nome da credencial')
  .max(120, 'nome da credencial aceita até 120 caracteres');
export type NomeCredencialFdv = z.infer<typeof NomeCredencialFdv>;

/** Lista de escopos granulares `<recurso>:<acao>` (ou legado `integracao.v1`), sem repetição (RN-INT-26). */
export const ListaEscoposCredencialFdv = z
  .array(EscopoCredencialFdvSchema)
  .min(1, 'escolha ao menos um escopo para a credencial')
  .refine((l) => new Set(l).size === l.length, 'escopo repetido na lista da credencial');
export type ListaEscoposCredencialFdv = z.infer<typeof ListaEscoposCredencialFdv>;

/** Atualização de metadados (`nome` e/ou `escopos[]`) da credencial ativa de um Conector/Integração (RN-INT-26, RN-INT-27). */
export const CredencialAtualizarEntrada = z
  .object({
    nome: NomeCredencialFdv.nullish(),
    escopos: ListaEscoposCredencialFdv.optional(),
  })
  .refine((v) => v.nome !== undefined || v.escopos !== undefined, 'informe nome ou escopos para atualizar a credencial');
export type CredencialAtualizarEntrada = z.infer<typeof CredencialAtualizarEntrada>;

// ---------------------------------------------------------------------------------------------------------------------
// 3. Configuração da conexão com o Macuxi ERP (integracao.conexao_erp_rest — RN-INT-28, RN-INT-32)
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
});
export type ConexaoErpRestEntrada = z.infer<typeof ConexaoErpRestEntrada>;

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
  })
  .strict();
export type ConexaoErpRestResumo = z.infer<typeof ConexaoErpRestResumo>;

/** Envelope de consulta da conexão Macuxi ERP (`conexao: null` quando ainda não configurada). */
export const ConexaoErpRestResposta = z
  .object({
    conexao: ConexaoErpRestResumo.nullable(),
  })
  .strict();
export type ConexaoErpRestResposta = z.infer<typeof ConexaoErpRestResposta>;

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
  });
}
