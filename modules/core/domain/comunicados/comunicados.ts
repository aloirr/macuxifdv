/**
 * Sino de notificações do BKO (T-0217; ADR 0084; RN-CORE-93 a RN-CORE-96). Funções puras: o lido por usuário, a ordem e a paginação por
 * cursor. A pendência operacional (recusa do ERP etc.) nunca é comunicado (RN-CORE-96): vive em `core.notificacao`, não aqui.
 */
import { codificarCursorNotificacoes, NOTIFICACOES_BKO_LIMITE_MAX, NOTIFICACOES_BKO_LIMITE_PADRAO } from '@macuxi/platform-sdk';

/** RN-CORE-94: lido = leitura gravada do usuário OU publicado antes da criação dele (comunicado anterior à conta conta como lido). */
export function comunicadoLido(e: { publicado_em: string; lida_em: string | null; usuario_criado_em: string }): boolean {
  if (e.lida_em !== null) return true;
  return Date.parse(e.publicado_em) < Date.parse(e.usuario_criado_em);
}

/** RN-CORE-93: do mais novo para o mais antigo (`publicado_em` desc, depois `id` desc). */
export function ordenarComunicados<T extends { publicado_em: string; id: string }>(linhas: readonly T[]): T[] {
  return [...linhas].sort((a, b) => {
    const d = Date.parse(b.publicado_em) - Date.parse(a.publicado_em);
    if (d !== 0) return d;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

/** RN-CORE-93: limite padrão 20, máximo 50; valor ausente ou inválido volta ao padrão. */
export function limiteDaPagina(pedido: number | undefined): number {
  if (pedido === undefined || !Number.isInteger(pedido) || pedido < 1) return NOTIFICACOES_BKO_LIMITE_PADRAO;
  return Math.min(pedido, NOTIFICACOES_BKO_LIMITE_MAX);
}

/** RN-CORE-93: recebe até `limite + 1` linhas já ordenadas; a linha a mais só indica próxima página e não é entregue. */
export function paginaDeNotificacoes<T extends { publicado_em: string; id: string }>(linhas: readonly T[], limite: number): { itens: T[]; proximo_cursor: string | null } {
  const itens = linhas.slice(0, limite);
  const ultimo = itens[itens.length - 1];
  const temMais = linhas.length > limite && ultimo !== undefined;
  return { itens, proximo_cursor: temMais ? codificarCursorNotificacoes(ultimo) : null };
}
