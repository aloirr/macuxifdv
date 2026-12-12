/**
 * RN-VEN-49 (Benchmark Mercos, migração 0134): estorno reversível de faturamento de uma NF específica no pedido.
 *
 * Ao receber cancelamento/estorno de uma NF vinculada ao pedido:
 *  - Estorna exclusivamente as quantidades daquela NF (identificada por `nota_numero` + `nota_serie`), preservando
 *    intactas todas as demais NFs ativas do mesmo pedido;
 *  - Recalcula `qtd_faturada` acumulada por item (usando aritmética decimal exata de `@macuxi/comum/quantidade`)
 *    e `total_faturado_cents` a partir das NFs restantes ativas;
 *  - Recalcula automaticamente o status do pedido:
 *      * todas as quantidades pedidas atendidas -> `'invoiced'` (`faturado`);
 *      * ao menos uma quantidade faturada > 0 -> `'invoiced_partial'` (`faturado_parcial`);
 *      * nenhuma quantidade faturada restante -> volta ao status base (`'integrated'`, `'sent_to_erp'` ou `'approved'`).
 *  - 100% idempotente: cancelar uma NF já cancelada retorna `{ acao: 'ignorar', motivo: 'nota_ja_cancelada' }`.
 */
import { somarQuantidades } from '@macuxi/comum/quantidade';
import type { OrderStatus } from './order';
import type { PosicaoOperacionalPedidoVendedor } from './retorno-erp';

export interface ItemPedidoParaEstorno {
  readonly sequencia: number;
  readonly produto_id: string;
  readonly quantidade: number;
}

export interface ItemNotaFaturamento {
  readonly sequencia: number;
  readonly produto_id: string;
  readonly quantidade: number;
  readonly total_cents: number;
}

export interface NotaFaturamentoPedido {
  readonly id: string;
  readonly nota_numero: string | null;
  readonly nota_serie: string | null;
  readonly nota_total_cents: number | null;
  readonly itens: readonly ItemNotaFaturamento[];
  readonly cancelada_em?: string | null;
}

export type StatusBaseSemFaturamento = 'integrated' | 'sent_to_erp' | 'approved';

export interface EntradaEstornoFaturamento {
  readonly itensPedido: readonly ItemPedidoParaEstorno[];
  readonly notas: readonly NotaFaturamentoPedido[];
  readonly notaCancelar: {
    readonly numero_nf: string;
    readonly serie_nf?: string | null;
    readonly cancelada_em: string;
    readonly motivo?: string | null;
  };
  /** Status de retorno quando nenhuma NF ativa resta no pedido (padrão: `'integrated'`). */
  readonly statusBaseSemFaturamento?: StatusBaseSemFaturamento;
}

export interface ItemFaturamentoRecalculado {
  readonly sequencia: number;
  readonly produto_id: string;
  readonly quantidade_pedida: number;
  readonly qtd_faturada: number;
  readonly saldo_restante: number;
}

export type ResultadoEstornoFaturamento =
  | { readonly acao: 'ignorar'; readonly motivo: 'nota_nao_encontrada' | 'nota_ja_cancelada' }
  | {
      readonly acao: 'aplicar';
      readonly notaCanceladaId: string;
      readonly numeroNf: string;
      readonly serieNf: string;
      readonly canceladaEm: string;
      readonly motivo: string | null;
      readonly quantidadesEstornadasPorSequencia: Record<number, number>;
      readonly itensRecalculados: ItemFaturamentoRecalculado[];
      readonly totalFaturadoCents: number;
      readonly notasAtivasRestantes: number;
      readonly statusNovo: OrderStatus;
      readonly posicaoOperacionalNova: PosicaoOperacionalPedidoVendedor;
    };

function normalizarTexto(s: string | null | undefined): string {
  return (s ?? '').trim();
}

function somaItensNotaCents(nota: NotaFaturamentoPedido): number {
  if (nota.nota_total_cents !== null && nota.nota_total_cents !== undefined) {
    return Math.max(0, Math.trunc(nota.nota_total_cents));
  }
  return nota.itens.reduce((acc, item) => acc + Math.max(0, Math.trunc(item.total_cents)), 0);
}

/**
 * RN-VEN-49: planeja o estorno reversível de uma NF específica e recalcula acumulado e status do pedido.
 */
export function planejarEstornoFaturamento(entrada: EntradaEstornoFaturamento): ResultadoEstornoFaturamento {
  const numeroAlvo = normalizarTexto(entrada.notaCancelar.numero_nf);
  const serieAlvo = normalizarTexto(entrada.notaCancelar.serie_nf);

  const mesmaNota = entrada.notas.filter(
    (n) => normalizarTexto(n.nota_numero) === numeroAlvo && normalizarTexto(n.nota_serie) === serieAlvo,
  );
  const correspondente = mesmaNota.find((n) => !n.cancelada_em);
  if (!correspondente) {
    return { acao: 'ignorar', motivo: mesmaNota.length ? 'nota_ja_cancelada' : 'nota_nao_encontrada' };
  }

  const quantidadesEstornadasPorSequencia: Record<number, number> = {};
  for (const item of correspondente.itens) {
    quantidadesEstornadasPorSequencia[item.sequencia] = somarQuantidades(
      quantidadesEstornadasPorSequencia[item.sequencia] ?? 0,
      item.quantidade,
    );
  }

  const idsCancelados = new Set(mesmaNota.map((n) => n.id));
  const notasAtivasRestantes = entrada.notas.filter((n) => !idsCancelados.has(n.id) && !n.cancelada_em);

  const acumuladoPorSequencia = new Map<number, number>();
  let totalFaturadoCents = 0;

  for (const nota of notasAtivasRestantes) {
    totalFaturadoCents += somaItensNotaCents(nota);
    for (const item of nota.itens) {
      acumuladoPorSequencia.set(
        item.sequencia,
        somarQuantidades(acumuladoPorSequencia.get(item.sequencia) ?? 0, item.quantidade),
      );
    }
  }

  let algumFaturado = false;
  let todosCompletos = entrada.itensPedido.length > 0;

  const itensRecalculados: ItemFaturamentoRecalculado[] = entrada.itensPedido.map((item) => {
    const faturada = acumuladoPorSequencia.get(item.sequencia) ?? 0;
    if (faturada > 0) algumFaturado = true;
    if (faturada < item.quantidade) todosCompletos = false;
    const saldo = Math.max(0, Number((item.quantidade - faturada).toFixed(4)));
    return {
      sequencia: item.sequencia,
      produto_id: item.produto_id,
      quantidade_pedida: item.quantidade,
      qtd_faturada: faturada,
      saldo_restante: saldo,
    };
  });

  const statusBase: StatusBaseSemFaturamento = entrada.statusBaseSemFaturamento ?? 'integrated';
  let statusNovo: OrderStatus;
  let posicaoOperacionalNova: PosicaoOperacionalPedidoVendedor;

  if (!algumFaturado && notasAtivasRestantes.length === 0) {
    statusNovo = statusBase;
    posicaoOperacionalNova = 'liberado';
  } else if (todosCompletos && algumFaturado) {
    statusNovo = 'invoiced';
    posicaoOperacionalNova = 'faturado';
  } else if (algumFaturado) {
    statusNovo = 'invoiced_partial';
    posicaoOperacionalNova = 'faturado_parcial';
  } else {
    statusNovo = statusBase;
    posicaoOperacionalNova = 'liberado';
  }

  return {
    acao: 'aplicar',
    notaCanceladaId: correspondente.id,
    numeroNf: numeroAlvo,
    serieNf: serieAlvo,
    canceladaEm: entrada.notaCancelar.cancelada_em,
    motivo: normalizarTexto(entrada.notaCancelar.motivo) || null,
    quantidadesEstornadasPorSequencia,
    itensRecalculados,
    totalFaturadoCents,
    notasAtivasRestantes: notasAtivasRestantes.length,
    statusNovo,
    posicaoOperacionalNova,
  };
}
