/**
 * RN-VEN-12: crédito disponível do cliente. Função pura, a MESMA do Novo pedido (app), do servidor (revalidação) e da ficha do
 * cliente. Valores em centavos inteiros.
 *  - base = crédito disponível informado pelo ERP; sem ele, limite − saldo em aberto;
 *  - soma o crédito de devolução / NCC separado (`credito_devolucao_cents >= 0`) sem alterar `limite_cents` (T-0240);
 *  - desconta os pedidos aprovados e ainda não faturados; com o crédito do ERP, o pedido integrado não desconta (o ERP já descontou);
 *  - pode ficar negativo.
 */

/** Financeiro do cliente (centavos). `credito_disponivel_erp_cents` nulo = o ERP não informou o disponível. */
export interface FinanceiroParaCreditoDisponivel {
  limite_cents: number;
  saldo_aberto_cents: number;
  credito_disponivel_erp_cents: number | null;
  /** T-0240 (aditivo): crédito de devolução / NCC separado do limite (>= 0). */
  credito_devolucao_cents?: number | null;
}

/** RN-VEN-12: status do pedido que pesam no crédito (aprovado e ainda não faturado); `integrated` = o ERP já recebeu. */
export const STATUS_QUE_PESAM_NO_CREDITO: ReadonlySet<string> = new Set(['approved', 'sent_to_erp', 'integrated']);

/** Pedido do cliente com o status; `creditoDisponivel` ignora por dentro os que não pesam. */
export interface PedidoDoCliente {
  status: string;
  total_cents: number;
}

export interface EntradaCreditoDisponivel {
  financeiro: FinanceiroParaCreditoDisponivel;
  pedidos: readonly PedidoDoCliente[];
}

export interface CreditoDisponivel {
  limite_cents: number;
  disponivel_cents: number;
  /** T-0240: crédito de devolução / NCC separado (>= 0). */
  credito_devolucao_cents: number;
}

export function creditoDisponivel(i: EntradaCreditoDisponivel): CreditoDisponivel {
  const f = i.financeiro;
  const base = f.credito_disponivel_erp_cents ?? f.limite_cents - f.saldo_aberto_cents;
  const ncc =
    typeof f.credito_devolucao_cents === 'number' && Number.isFinite(f.credito_devolucao_cents)
      ? Math.max(0, Math.trunc(f.credito_devolucao_cents))
      : 0;
  const descontar = i.pedidos
    .filter((p) => STATUS_QUE_PESAM_NO_CREDITO.has(p.status))
    .filter((p) => f.credito_disponivel_erp_cents == null || p.status !== 'integrated')
    .reduce((s, p) => s + p.total_cents, 0);
  return { limite_cents: f.limite_cents, disponivel_cents: base + ncc - descontar, credito_devolucao_cents: ncc };
}
