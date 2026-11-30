/**
 * Exclusão da conta pedida pelo próprio usuário (RN-CORE-97; T-0221, ADR 0088; LGPD art. 18, VI). Funções puras: quem pede,
 * quem decide, o que a execução apaga ou guarda e a regra do usuário anonimizado. A API sempre revalida e grava.
 */
import { CODIGO_RN_CORE_97, MENSAGEM_MOTIVO_CURTO, MENSAGEM_MOTIVO_LONGO, MOTIVO_RECUSA_MAX, MOTIVO_RECUSA_MIN, TEXTOS_EXCLUSAO_CONTA, type SituacaoContaExclusao } from '../contracts/conta-exclusao';

/** Domínio reservado (RFC 2606) do e-mail das contas anonimizadas: nunca recebe mensagem e fica fora de qualquer e-mail real. */
const DOMINIO_ANONIMIZADO = 'excluido.invalid';
const EMAIL_ANONIMIZADO = /^excluido\+[0-9a-f-]{36}@excluido\.invalid$/;

export const emailAnonimizado = (usuarioId: string): string => `excluido+${usuarioId}@${DOMINIO_ANONIMIZADO}`;
export const nomeAnonimizado = (usuarioId: string): string => `Usuário excluído ${usuarioId.slice(0, 8)}`;

/** RN-CORE-97 (g): a conta anonimizada é a que tem o e-mail gravado pela execução (a anonimização não tem volta). */
export const ehContaAnonimizada = (email: string): boolean => EMAIL_ANONIMIZADO.test(email.trim().toLowerCase());

/** RN-CORE-97 (g): nem a carga do ERP nem o BKO ativam a conta anonimizada. */
export const podeAtivarUsuario = (u: { email: string }): boolean => !ehContaAnonimizada(u.email);

interface PedidoGravado {
  id: string;
  usuario_id: string;
  situacao: SituacaoContaExclusao;
}

export type DecisaoDoPedido =
  | { acao: 'criar' }
  | { acao: 'devolver'; pedido_id: string }
  | { acao: 'recusar'; codigo: string; mensagem: string };

/**
 * RN-CORE-97 (a), (b) e (d): o que fazer com o pedido de exclusão de um usuário autenticado.
 * `pedidoDoId` é a linha que já tem o `id` do pedido (reenvio da fila); `pedidoAberto`, a aberta do usuário (índice parcial).
 */
export function decidirPedidoDeExclusao(e: {
  idDoPedido: string;
  usuarioId: string;
  /** O usuário que pede é `admin` (conta o único administrador, RN-CORE-97 d). */
  ehAdmin: boolean;
  ativo: boolean;
  email: string;
  /** Outros usuários `admin` ativos do mesmo tenant (sem contar quem pede). */
  outrosAdminsAtivos: number;
  pedidoDoId: PedidoGravado | null;
  pedidoAberto: PedidoGravado | null;
}): DecisaoDoPedido {
  if (e.pedidoDoId) {
    if (e.pedidoDoId.usuario_id !== e.usuarioId) {
      return { acao: 'recusar', codigo: 'ID_EM_USO', mensagem: 'Este identificador de pedido já pertence a outro registro. Gere um novo e tente de novo.' };
    }
    return { acao: 'devolver', pedido_id: e.pedidoDoId.id };
  }
  if (e.pedidoAberto) return { acao: 'devolver', pedido_id: e.pedidoAberto.id };
  if (!e.ativo || ehContaAnonimizada(e.email)) {
    return { acao: 'recusar', codigo: CODIGO_RN_CORE_97, mensagem: 'Esta conta já está desativada. Fale com o administrador da sua empresa.' };
  }
  if (e.ehAdmin && e.outrosAdminsAtivos < 1) {
    return { acao: 'recusar', codigo: CODIGO_RN_CORE_97, mensagem: TEXTOS_EXCLUSAO_CONTA.unicoAdmin };
  }
  return { acao: 'criar' };
}

export type ResultadoDaDecisao =
  | { ok: true; situacao: 'executada' | 'recusada'; motivo: string | null }
  | { ok: false; status: 403 | 422; codigo: string; mensagem: string };

/** RN-CORE-97 (c): só o `admin` decide, uma única vez, e a recusa tem motivo de 10 a 500 letras. */
export function decidirDecisaoDaExclusao(e: {
  /** Quem decide é `admin` (a rota já exige a ação; aqui é a defesa). */
  decisorEhAdmin: boolean;
  decisorId: string;
  pedido: PedidoGravado;
  acao: 'executar' | 'recusar';
  motivo?: string;
}): ResultadoDaDecisao {
  if (!e.decisorEhAdmin) {
    return { ok: false, status: 403, codigo: 'SEM_PERMISSAO', mensagem: 'Só o administrador da empresa decide o pedido de exclusão de conta.' };
  }
  if (e.pedido.situacao !== 'pedida') {
    return { ok: false, status: 422, codigo: CODIGO_RN_CORE_97, mensagem: 'Este pedido já foi decidido. Atualize a lista.' };
  }
  if (e.pedido.usuario_id === e.decisorId) {
    return { ok: false, status: 422, codigo: CODIGO_RN_CORE_97, mensagem: 'Outro administrador precisa decidir o pedido da sua conta.' };
  }
  if (e.acao === 'executar') return { ok: true, situacao: 'executada', motivo: null };
  const motivo = (e.motivo ?? '').trim();
  if (motivo.length < MOTIVO_RECUSA_MIN) return { ok: false, status: 422, codigo: CODIGO_RN_CORE_97, mensagem: MENSAGEM_MOTIVO_CURTO };
  if (motivo.length > MOTIVO_RECUSA_MAX) return { ok: false, status: 422, codigo: CODIGO_RN_CORE_97, mensagem: MENSAGEM_MOTIVO_LONGO };
  return { ok: true, situacao: 'recusada', motivo };
}

/** Tabelas do Core cujo dado do usuário a execução apaga (localização, aparelhos, foto e contato). */
export const TABELAS_APAGADAS_NA_EXCLUSAO = ['ponto_trajeto', 'deslocamento_dia', 'dispositivo', 'usuario_avatar', 'usuario_contato'] as const;
/** Registros que ficam pelo prazo legal, ligados a um usuário que já não identifica a pessoa (RN-CORE-97 f). */
export const REGISTROS_GUARDADOS_NA_EXCLUSAO = ['pedido', 'visita', 'nota_erp', 'titulo', 'meta', 'auditoria'] as const;
export const ANOS_DE_GUARDA_LEGAL = 5;

/** RN-CORE-97 (e) e (f): o que a execução faz com a conta (o serviço aplica, em uma transação). */
export function planoDeAnonimizacao(usuarioId: string) {
  return {
    nome: nomeAnonimizado(usuarioId),
    email: emailAnonimizado(usuarioId),
    desativarLogin: true,
    encerrarSessoes: true,
    limparSenhas: true,
    apagar: TABELAS_APAGADAS_NA_EXCLUSAO,
    guardar: REGISTROS_GUARDADOS_NA_EXCLUSAO,
    guardar_anos: ANOS_DE_GUARDA_LEGAL,
  } as const;
}
