/**
 * Foco dos popups do kit web (Dialog e Drawer do `overlay.tsx`, painel do sino em `notificacoes.ts`): a lista do que
 * recebe o Tab e a prisão do Tab. Puro, sem DOM nem React, para o painel do sino usar sem puxar o overlay (RD-3890).
 */

/** O que recebe o Tab dentro de um popup, na ordem do documento. */
export const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Prende o Tab dentro do popup: do último campo volta ao primeiro e, com Shift, do primeiro vai ao último.
 * Devolve o índice que deve receber o foco, ou `null` quando o navegador pode seguir sozinho.
 * `atual` = -1 quando o foco está fora do popup.
 */
export function alvoDoTab(total: number, atual: number, shift: boolean): number | null {
  if (total === 0) return null;
  if (atual < 0) return shift ? total - 1 : 0;
  if (shift && atual === 0) return total - 1;
  if (!shift && atual === total - 1) return 0;
  return null;
}
