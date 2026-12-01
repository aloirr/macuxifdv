/**
 * Sino de notificações do BKO (T-0217; ADR 0084; RN-CORE-93 a RN-CORE-96). Função pura da paginação por cursor (o lido por usuário, RN-CORE-94, e a ordem
 * ficam no SQL de `api/notificacoes-bko.ts`, cobertos pelo db test). A pendência operacional (recusa do ERP etc.) nunca é comunicado (RN-CORE-96): vive em `core.notificacao`, não aqui.
 */
import { codificarCursorNotificacoes } from '@macuxi/platform-sdk';

/** RN-CORE-93: recebe até `limite + 1` linhas já ordenadas; a linha a mais só indica próxima página e não é entregue. */
export function paginaDeNotificacoes<T extends { publicado_em: string; id: string }>(linhas: readonly T[], limite: number): { itens: T[]; proximo_cursor: string | null } {
  const itens = linhas.slice(0, limite);
  const ultimo = itens[itens.length - 1];
  const temMais = linhas.length > limite && ultimo !== undefined;
  return { itens, proximo_cursor: temMais ? codificarCursorNotificacoes(ultimo) : null };
}
