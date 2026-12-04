/**
 * Regras puras do receptor e da fila de Webhooks do Macuxi ERP (ADR 0089 §3.3, ADR 0027 §7; RN-INT-30).
 *
 * Sem I/O: valida cabeçalhos, delega a assinatura HMAC-SHA256 + janela anti-replay ±5 min + janela dupla de
 * rotação de 24 h à fonte única `verificarAssinaturaWebhookErp` de `@macuxi/platform-sdk`, resolve qual recurso
 * incremental cada evento dispara e controla as transições `recebido -> processando -> concluido | falhou`.
 */
import {
  CABECALHOS_API_REST_FDV,
  JANELA_ANTI_REPLAY_WEBHOOK_S,
  JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
  verificarAssinaturaWebhookErp,
  type RecursoAlinhadoErp,
  type ResultadoVerificacaoWebhookErp,
} from '@macuxi/platform-sdk';
import type { EstadoWebhookRecebidoErp, EventoWebhookErpConhecido } from '../contracts';
import { limparControlesAscii, temControleAscii, textoLimpo } from './texto-erp';

const MAX_WEBHOOK_ID = 128;
const MAX_EVENTO_NOME = 120;
const MAX_TIMESTAMP_CHARS = 12;
const MAX_ERRO_WEBHOOK = 500;

/** Calcula `agora + 24 h` em ISO-8601 UTC para a janela dupla de rotação de segredo HMAC (`RN-INT-30`). */
export function calcularExpiracaoRotacaoWebhook(agoraIso: string): string {
  const baseMs = Date.parse(agoraIso);
  if (!Number.isFinite(baseMs)) {
    throw new RangeError('calcularExpiracaoRotacaoWebhook: agoraIso inválido');
  }
  return new Date(baseMs + JANELA_ROTACAO_SEGREDO_WEBHOOK_H * 60 * 60 * 1000).toISOString();
}

export interface CabecalhosWebhookErpValidados {
  readonly webhookId: string;
  readonly eventoNome: string;
  readonly timestampBruto: string;
  readonly assinatura: string;
}

export type ResultadoExtracaoCabecalhosWebhook =
  | { readonly ok: true; readonly cabecalhos: CabecalhosWebhookErpValidados }
  | { readonly ok: false; readonly status: 401; readonly codigo: 'CABECALHO_INVALIDO'; readonly campo: string; readonly mensagem: string };

function lerCabecalho(mapa: Readonly<Record<string, string | string[] | undefined>>, nomeLower: string): string | null {
  for (const [k, v] of Object.entries(mapa)) {
    if (k.toLowerCase() !== nomeLower) continue;
    const valor = Array.isArray(v) ? v[0] : v;
    return textoLimpo(valor);
  }
  return null;
}

/**
 * Extrai e pré-valida os 4 cabeçalhos obrigatórios do webhook do Macuxi ERP (`RN-INT-30`):
 * `X-Macuxi-Webhook-Id`, `X-Macuxi-Webhook-Event`, `X-Macuxi-Webhook-Timestamp` e `X-Macuxi-Webhook-Signature`.
 * O formato numérico e a coerência de `X-Macuxi-Webhook-Timestamp` com `t=` são validados na fonte única do SDK
 * (`verificarAssinaturaWebhookErp`).
 */
export function extrairCabecalhosWebhookErp(
  cabecalhos: Readonly<Record<string, string | string[] | undefined>>,
): ResultadoExtracaoCabecalhosWebhook {
  const webhookId = lerCabecalho(cabecalhos, CABECALHOS_API_REST_FDV.webhookId);
  if (!webhookId || webhookId.length > MAX_WEBHOOK_ID || temControleAscii(webhookId)) {
    return {
      ok: false,
      status: 401,
      codigo: 'CABECALHO_INVALIDO',
      campo: CABECALHOS_API_REST_FDV.webhookId,
      mensagem: 'Cabeçalho X-Macuxi-Webhook-Id ausente ou inválido.',
    };
  }

  const eventoNome = lerCabecalho(cabecalhos, CABECALHOS_API_REST_FDV.webhookEvent);
  if (!eventoNome || eventoNome.length > MAX_EVENTO_NOME || temControleAscii(eventoNome)) {
    return {
      ok: false,
      status: 401,
      codigo: 'CABECALHO_INVALIDO',
      campo: CABECALHOS_API_REST_FDV.webhookEvent,
      mensagem: 'Cabeçalho X-Macuxi-Webhook-Event ausente ou inválido.',
    };
  }

  const timestampBruto = lerCabecalho(cabecalhos, CABECALHOS_API_REST_FDV.webhookTimestamp);
  if (!timestampBruto || timestampBruto.length > MAX_TIMESTAMP_CHARS || temControleAscii(timestampBruto)) {
    return {
      ok: false,
      status: 401,
      codigo: 'CABECALHO_INVALIDO',
      campo: CABECALHOS_API_REST_FDV.webhookTimestamp,
      mensagem: 'Cabeçalho X-Macuxi-Webhook-Timestamp ausente ou inválido.',
    };
  }

  const assinatura = lerCabecalho(cabecalhos, CABECALHOS_API_REST_FDV.webhookSignature);
  if (!assinatura || temControleAscii(assinatura)) {
    return {
      ok: false,
      status: 401,
      codigo: 'CABECALHO_INVALIDO',
      campo: CABECALHOS_API_REST_FDV.webhookSignature,
      mensagem: 'Cabeçalho X-Macuxi-Webhook-Signature ausente ou inválido.',
    };
  }

  return {
    ok: true,
    cabecalhos: {
      webhookId,
      eventoNome,
      timestampBruto,
      assinatura,
    },
  };
}

export type ResultadoValidacaoWebhookErp =
  | {
      readonly ok: true;
      readonly webhookId: string;
      readonly eventoNome: string;
      readonly timestampS: number;
      readonly usouSegredoAnterior: boolean;
    }
  | {
      readonly ok: false;
      readonly status: 401;
      readonly codigo: Exclude<ResultadoVerificacaoWebhookErp, { ok: true }>['codigo'];
      readonly mensagem: string;
    };

/**
 * Valida cabeçalhos + anti-replay (±5 min) + HMAC-SHA256 (segredo atual e anterior na janela de 24 h) (`RN-INT-30`).
 * Nunca expõe segredo, assinatura esperada ou detalhes internos na mensagem.
 */
export function validarRequisicaoWebhookErp(entrada: {
  cabecalhos: Readonly<Record<string, string | string[] | undefined>>;
  corpoUtf8: string;
  segredoAtual: string;
  segredoAnterior?: string | null;
  rotacaoAte?: number | Date | string | null;
  agoraS?: number;
  janelaSegundos?: number;
}): ResultadoValidacaoWebhookErp {
  const extraidos = extrairCabecalhosWebhookErp(entrada.cabecalhos);
  if (!extraidos.ok) {
    return { ok: false, status: 401, codigo: extraidos.codigo, mensagem: extraidos.mensagem };
  }

  const verificacao = verificarAssinaturaWebhookErp({
    assinaturaCabecalho: extraidos.cabecalhos.assinatura,
    timestampCabecalho: extraidos.cabecalhos.timestampBruto,
    corpoUtf8: entrada.corpoUtf8,
    segredoAtual: entrada.segredoAtual,
    segredoAnterior: entrada.segredoAnterior,
    rotacaoAte: entrada.rotacaoAte,
    agoraS: entrada.agoraS,
    janelaSegundos: entrada.janelaSegundos ?? JANELA_ANTI_REPLAY_WEBHOOK_S,
  });

  if (!verificacao.ok) {
    const mensagem =
      verificacao.codigo === 'ASSINATURA_EXPIRADA'
        ? 'Assinatura de webhook fora da janela anti-replay permitida.'
        : verificacao.codigo === 'ASSINATURA_INVALIDA'
          ? 'Assinatura HMAC do webhook inválida.'
          : 'Cabeçalhos de autenticação do webhook inválidos.';
    return { ok: false, status: 401, codigo: verificacao.codigo, mensagem };
  }

  return {
    ok: true,
    webhookId: extraidos.cabecalhos.webhookId,
    eventoNome: extraidos.cabecalhos.eventoNome,
    timestampS: verificacao.timestampS,
    usouSegredoAnterior: verificacao.usouSegredoAnterior,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Mapeamento de eventos de webhook do Macuxi ERP → ação incremental do consumidor (ADR 0027 §7.1, RN-INT-30)
// ---------------------------------------------------------------------------------------------------------------------

export type AcaoWebhookErp =
  | { readonly tipo: 'teste' }
  | {
      readonly tipo: 'sincronizar_recurso';
      readonly recurso: Exclude<RecursoAlinhadoErp, 'pedidos' | 'pre-cadastros'>;
      readonly thin: boolean;
      readonly registroId: string | null;
      readonly externalId: string | null;
      /** Quando `faturamento.nota.autorizada@v1` informar `pedido_uuid`, consulta também o retorno do pedido (`RN-INT-31`). */
      readonly pedidoRetorno?: { readonly pedidoId: string | null; readonly pedidoUuid: string };
    }
  | { readonly tipo: 'sincronizar_condicoes'; readonly recursos: readonly ['formas-pagamento', 'prazos-pagamento'] }
  | { readonly tipo: 'sincronizar_pedido_retorno'; readonly pedidoId: string | null; readonly pedidoUuid: string | null }
  | { readonly tipo: 'sincronizar_pre_cadastro_retorno'; readonly preCadastroId: string | null; readonly clienteUuid: string | null }
  | { readonly tipo: 'ignorar_desconhecido'; readonly eventoNormalizado: string };

interface DefinicaoEventoWebhook {
  readonly tipo: 'teste' | 'recurso' | 'condicoes' | 'pedido' | 'pre_cadastro';
  readonly recurso?: Exclude<RecursoAlinhadoErp, 'pedidos' | 'pre-cadastros'>;
  readonly thin?: boolean;
  readonly consultarPedidoSeVinculado?: boolean;
}

const CATALOGO_EVENTOS: Readonly<Record<EventoWebhookErpConhecido, DefinicaoEventoWebhook>> = Object.freeze({
  'cadastros.filial.alterada@v1': { tipo: 'recurso', recurso: 'filiais', thin: false },
  'cadastros.vendedor.alterado@v1': { tipo: 'recurso', recurso: 'vendedores', thin: false },
  'cadastros.catalogo_no.alterado@v1': { tipo: 'recurso', recurso: 'catalogo', thin: false },
  'cadastros.condicao_pagamento.alterada@v1': { tipo: 'condicoes' },
  'cadastros.produto.alterado@v1': { tipo: 'recurso', recurso: 'produtos', thin: false },
  'cadastros.preco.alterado@v1': { tipo: 'recurso', recurso: 'precos', thin: false },
  'cadastros.estoque.alterado@v1': { tipo: 'recurso', recurso: 'estoque', thin: false },
  'cadastros.cliente.alterado@v1': { tipo: 'recurso', recurso: 'clientes', thin: true },
  'cadastros.cliente_endereco.alterado@v1': { tipo: 'recurso', recurso: 'enderecos', thin: true },
  'cadastros.pre_cadastro.decidido@v1': { tipo: 'pre_cadastro', thin: true },
  'pedido.pedido.recebido@v1': { tipo: 'pedido' },
  'pedido.pedido.aprovado@v1': { tipo: 'pedido' },
  'pedido.pedido.recusado@v1': { tipo: 'pedido' },
  'pedido.pedido.cancelado@v1': { tipo: 'pedido' },
  'pedido.pedido.faturado@v1': { tipo: 'pedido' },
  'faturamento.titulo.gerado@v1': { tipo: 'recurso', recurso: 'titulos', thin: false },
  'faturamento.titulo.baixado@v1': { tipo: 'recurso', recurso: 'titulos', thin: false },
  'faturamento.nota.autorizada@v1': {
    tipo: 'recurso',
    recurso: 'notas-fiscais',
    thin: false,
    consultarPedidoSeVinculado: true,
  },
  'faturamento.nota.cancelada@v1': { tipo: 'recurso', recurso: 'notas-fiscais', thin: false },
  'plataforma.webhook.teste@v1': { tipo: 'teste' },
});

/** Normaliza eventos no formato interno `@1` para o formato público `@v1` da ADR 0027 §7.1. */
export function normalizarNomeEventoWebhookErp(eventoNome: string): string {
  return eventoNome.trim().replace(/@(\d+)$/, '@v$1');
}

function extrairDados(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const obj = payload as Record<string, unknown>;
  if (obj.dados && typeof obj.dados === 'object' && !Array.isArray(obj.dados)) {
    return obj.dados as Record<string, unknown>;
  }
  return obj;
}

/**
 * Resolve qual sincronização incremental o consumidor do Macuxi ERP deve executar para um webhook recebido (`RN-INT-30`).
 */
export function resolverAcaoWebhookErp(eventoNome: string, payload?: unknown): AcaoWebhookErp {
  const normalizado = normalizarNomeEventoWebhookErp(eventoNome);
  const def = Object.prototype.hasOwnProperty.call(CATALOGO_EVENTOS, normalizado)
    ? CATALOGO_EVENTOS[normalizado as EventoWebhookErpConhecido]
    : undefined;
  if (!def) {
    return { tipo: 'ignorar_desconhecido', eventoNormalizado: normalizado };
  }
  const dados = extrairDados(payload);
  const id = textoLimpo(dados.id);
  const externalId = textoLimpo(dados.external_id);

  switch (def.tipo) {
    case 'teste':
      return { tipo: 'teste' };
    case 'condicoes':
      return { tipo: 'sincronizar_condicoes', recursos: ['formas-pagamento', 'prazos-pagamento'] };
    case 'pedido':
      return {
        tipo: 'sincronizar_pedido_retorno',
        pedidoId: id,
        pedidoUuid: externalId ?? textoLimpo(dados.pedido_uuid),
      };
    case 'pre_cadastro':
      return {
        tipo: 'sincronizar_pre_cadastro_retorno',
        preCadastroId: id,
        clienteUuid: externalId ?? textoLimpo(dados.cliente_uuid),
      };
    case 'recurso': {
      const pedidoUuid = def.consultarPedidoSeVinculado
        ? (textoLimpo(dados.pedido_uuid) ?? textoLimpo(dados.pedido_external_id))
        : null;
      return {
        tipo: 'sincronizar_recurso',
        recurso: def.recurso!,
        thin: def.thin === true,
        registroId: id,
        externalId,
        ...(pedidoUuid ? { pedidoRetorno: { pedidoId: textoLimpo(dados.pedido_id), pedidoUuid } } : {}),
      };
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Máquina de estados da fila `integracao.webhook_recebido` (`recebido -> processando -> concluido | falhou`)
// ---------------------------------------------------------------------------------------------------------------------

const TRANSICOES_WEBHOOK_RECEBIDO: Readonly<Record<EstadoWebhookRecebidoErp, readonly EstadoWebhookRecebidoErp[]>> = Object.freeze({
  recebido: Object.freeze(['processando'] as const),
  processando: Object.freeze(['concluido', 'falhou', 'recebido'] as const),
  concluido: Object.freeze([] as const),
  falhou: Object.freeze(['recebido'] as const),
});

/** Confere se a transição de estado de `integracao.webhook_recebido` é permitida (`RN-INT-30`). */
export function transicaoEstadoWebhookPermitida(de: EstadoWebhookRecebidoErp, para: EstadoWebhookRecebidoErp): boolean {
  return TRANSICOES_WEBHOOK_RECEBIDO[de].includes(para);
}

/** Sanitiza a mensagem de erro gravada em `integracao.webhook_recebido.erro` (sem controle ASCII, limite 500 chars). */
export function sanitizarErroWebhookErp(codigo: string, detalhe?: string | null): string {
  const base = detalhe ? `${codigo}: ${detalhe}` : codigo;
  const limpo = limparControlesAscii(base);
  return (limpo.length > 0 ? limpo : 'ERRO_PROCESSAMENTO_WEBHOOK').slice(0, MAX_ERRO_WEBHOOK);
}
