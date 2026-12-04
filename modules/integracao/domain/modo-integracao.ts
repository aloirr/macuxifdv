/**
 * Regras puras do modo de integração da empresa (`integracao.empresa_modo`), trava anti-duplicidade 409 e escopos
 * granulares da API REST do FDV (ADR 0089, T-0227 Fase 2B; RN-INT-24, RN-INT-26, RN-INT-33).
 *
 * Sem I/O: delega diretamente à fonte única em `@macuxi/platform-sdk` (`bloqueioHubPorModo`,
 * `avaliarTransicaoModoIntegracao`, `escopoRestPermitido`).
 */
import {
  avaliarTransicaoModoIntegracao,
  bloqueioHubPorModo,
  ESCOPO_LEGADO_CONECTOR,
  escopoRestPermitido,
  MODO_INTEGRACAO_PADRAO,
  ModoIntegracaoEmpresa,
  TRANSICOES_MODO_INTEGRACAO,
  type AcaoEscopoRestFdv,
  type CodigoBloqueioHubPorModo,
  type ContextoLegadoConector,
  type MotivoTransicaoModoInvalida,
  type RecursoApiRestFdv,
} from '@macuxi/platform-sdk';

/**
 * Resolve o modo vigente da empresa a partir do valor do banco (`RN-INT-24`).
 * Ausência de linha em `integracao.empresa_modo` equivale sempre a `hub_proprio` (100% retrocompatível).
 */
export function resolverModoIntegracao(modoBruto: string | null | undefined): ModoIntegracaoEmpresa {
  if (!modoBruto) return MODO_INTEGRACAO_PADRAO;
  const parsed = ModoIntegracaoEmpresa.safeParse(modoBruto);
  return parsed.success ? parsed.data : MODO_INTEGRACAO_PADRAO;
}

export type DecisaoBloqueioEscritaHub =
  | { readonly permitido: true }
  | {
      readonly permitido: false;
      readonly status: 409;
      readonly codigo: CodigoBloqueioHubPorModo;
      readonly mensagem: string;
      readonly detalhes: {
        readonly modo_atual: Exclude<ModoIntegracaoEmpresa, 'hub_proprio'>;
        readonly entidade: string;
      };
      readonly erros: readonly [{ readonly codigo: CodigoBloqueioHubPorModo; readonly campo: null; readonly mensagem: string }];
    };

/**
 * Avalia a trava anti-duplicidade do Hub externo (`RN-INT-24`):
 * - Leituras (`GET`, `POST /sinal`) são sempre permitidas;
 * - Os 3 recursos exclusivos do FDV (`transportadoras`, `tabelas-escalonadas`, `rotas` e suas entidades legadas) são permitidos;
 * - Em `em_virada_validacao` → recusa escrita nos 14 recursos alinhados ao ERP com HTTP `409 EM_VIRADA_VALIDACAO`;
 * - Em `consumidor_erp_rest` → recusa escrita nos 14 recursos alinhados ao ERP com HTTP `409 MODO_CONSUMIDOR_ERP_ATIVO`.
 */
export function avaliarBloqueioEscritaHub(entrada: {
  modo: ModoIntegracaoEmpresa;
  recursoOuEntidade: string;
  operacao?: 'leitura' | 'escrita';
}): DecisaoBloqueioEscritaHub {
  const resultado = bloqueioHubPorModo(entrada);
  if (!resultado.bloqueado) {
    return { permitido: true };
  }
  return {
    permitido: false,
    status: resultado.status,
    codigo: resultado.codigo,
    mensagem: resultado.mensagem,
    detalhes: resultado.detalhes,
    erros: [{ codigo: resultado.codigo, campo: null, mensagem: resultado.mensagem }],
  };
}

export interface EstadoEmpresaModoPersistido {
  readonly modo: ModoIntegracaoEmpresa;
  readonly motivo: string | null;
  readonly virada_iniciada_em: string | null;
  readonly virada_concluida_em: string | null;
  readonly ultima_reconciliacao_em: string | null;
  readonly reconciliacao_ok: boolean;
  readonly pausarWorkerErp: boolean;
}

export type DecisaoMudancaModoIntegracao =
  | {
      readonly ok: true;
      readonly de: ModoIntegracaoEmpresa;
      readonly para: ModoIntegracaoEmpresa;
      readonly estado: EstadoEmpresaModoPersistido;
      readonly transicoes_permitidas: readonly ModoIntegracaoEmpresa[];
    }
  | {
      readonly ok: false;
      readonly status: 409;
      readonly motivo: MotivoTransicaoModoInvalida;
      readonly mensagem: string;
    };

/**
 * Avalia uma transição de `integracao.empresa_modo` (`RN-INT-33`) e calcula os carimbos de virada/reconciliação
 * a gravar na tabela, sem efeitos colaterais.
 */
export function avaliarMudancaModoIntegracao(entrada: {
  de: ModoIntegracaoEmpresa;
  para: ModoIntegracaoEmpresa;
  agoraIso: string;
  motivo?: string | null;
  reconciliacaoOk?: boolean;
  pedidoTesteValidado?: boolean;
  workerErpPausado?: boolean;
  viradaIniciadaEmAtual?: string | null;
  viradaConcluidaEmAtual?: string | null;
  ultimaReconciliacaoEmAtual?: string | null;
}): DecisaoMudancaModoIntegracao {
  const avaliacao = avaliarTransicaoModoIntegracao({
    de: entrada.de,
    para: entrada.para,
    reconciliacaoOk: entrada.reconciliacaoOk,
    pedidoTesteValidado: entrada.pedidoTesteValidado,
    workerErpPausado: entrada.workerErpPausado,
  });
  if (!avaliacao.ok) {
    return {
      ok: false,
      status: 409,
      motivo: avaliacao.motivo,
      mensagem: avaliacao.mensagem,
    };
  }

  const motivoLimpo = entrada.motivo?.trim() || null;
  let viradaIniciadaEm = entrada.viradaIniciadaEmAtual ?? null;
  let viradaConcluidaEm = entrada.viradaConcluidaEmAtual ?? null;
  let ultimaReconciliacaoEm = entrada.ultimaReconciliacaoEmAtual ?? null;
  let reconciliacaoOk = entrada.reconciliacaoOk === true;
  let pausarWorkerErp = false;

  if (entrada.para === 'em_virada_validacao') {
    viradaIniciadaEm = entrada.agoraIso;
    viradaConcluidaEm = null;
    reconciliacaoOk = false;
  } else if (entrada.para === 'consumidor_erp_rest') {
    viradaIniciadaEm = viradaIniciadaEm ?? entrada.agoraIso;
    viradaConcluidaEm = entrada.agoraIso;
    ultimaReconciliacaoEm = ultimaReconciliacaoEm ?? entrada.agoraIso;
    reconciliacaoOk = true;
  } else if (entrada.para === 'hub_proprio') {
    viradaConcluidaEm = null;
    reconciliacaoOk = false;
    pausarWorkerErp = entrada.de === 'consumidor_erp_rest';
  }

  return {
    ok: true,
    de: entrada.de,
    para: entrada.para,
    estado: {
      modo: entrada.para,
      motivo: motivoLimpo,
      virada_iniciada_em: viradaIniciadaEm,
      virada_concluida_em: viradaConcluidaEm,
      ultima_reconciliacao_em: ultimaReconciliacaoEm,
      reconciliacao_ok: reconciliacaoOk,
      pausarWorkerErp,
    },
    transicoes_permitidas: [...TRANSICOES_MODO_INTEGRACAO[entrada.para]],
  };
}

export type DecisaoEscopoCredencial =
  | { readonly permitido: true }
  | {
      readonly permitido: false;
      readonly status: 403;
      readonly codigo: 'ESCOPO_INSUFICIENTE';
      readonly mensagem: string;
    };

/**
 * Verifica permissão granular `<recurso>:<acao>` com compatibilidade integral para credenciais legadas `integracao.v1`
 * (`RN-INT-26`). Nunca expõe a lista de escopos da chave na mensagem de erro.
 */
export function avaliarEscopoCredencial(entrada: {
  escopos: readonly string[] | null | undefined;
  recurso: RecursoApiRestFdv;
  acao: AcaoEscopoRestFdv;
  contextoLegado?: ContextoLegadoConector;
}): DecisaoEscopoCredencial {
  const lista = entrada.escopos && entrada.escopos.length > 0 ? entrada.escopos : [ESCOPO_LEGADO_CONECTOR];
  if (escopoRestPermitido(lista, entrada.recurso, entrada.acao, entrada.contextoLegado)) {
    return { permitido: true };
  }
  return {
    permitido: false,
    status: 403,
    codigo: 'ESCOPO_INSUFICIENTE',
    mensagem: 'Credencial sem permissão para esta operação. Revise os escopos da chave no portal de integração.',
  };
}
