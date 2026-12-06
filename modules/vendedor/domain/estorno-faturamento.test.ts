import { describe, expect, it } from 'vitest';
import { planejarEstornoFaturamento, type ItemPedidoParaEstorno, type NotaFaturamentoPedido } from './estorno-faturamento';

const ITENS_PEDIDO: ItemPedidoParaEstorno[] = [
  { sequencia: 1, produto_id: 'prod-1', quantidade: 10 },
  { sequencia: 2, produto_id: 'prod-2', quantidade: 5 },
];

const NF_1: NotaFaturamentoPedido = {
  id: 'fat-1',
  nota_numero: '1001',
  nota_serie: '1',
  nota_total_cents: 60_000,
  itens: [
    { sequencia: 1, produto_id: 'prod-1', quantidade: 6, total_cents: 60_000 },
  ],
};

const NF_2: NotaFaturamentoPedido = {
  id: 'fat-2',
  nota_numero: '1002',
  nota_serie: '1',
  nota_total_cents: 90_000,
  itens: [
    { sequencia: 1, produto_id: 'prod-1', quantidade: 4, total_cents: 40_000 },
    { sequencia: 2, produto_id: 'prod-2', quantidade: 5, total_cents: 50_000 },
  ],
};

describe('RN-VEN-49: estorno reversível de faturamento por NF', () => {
  it('RN-VEN-49: estorna somente a NF cancelada sem zerar outras NFs ativas e volta status de invoiced para invoiced_partial', () => {
    const res = planejarEstornoFaturamento({
      itensPedido: ITENS_PEDIDO,
      notas: [NF_1, NF_2],
      notaCancelar: {
        numero_nf: '1002',
        serie_nf: '1',
        cancelada_em: '2026-12-06T09:00:00Z',
        motivo: 'Cancelamento SEFAZ NF 1002',
      },
    });

    expect(res.acao).toBe('aplicar');
    if (res.acao !== 'aplicar') return;

    expect(res.notaCanceladaId).toBe('fat-2');
    expect(res.quantidadesEstornadasPorSequencia).toEqual({ 1: 4, 2: 5 });
    expect(res.itensRecalculados).toEqual([
      { sequencia: 1, produto_id: 'prod-1', quantidade_pedida: 10, qtd_faturada: 6, saldo_restante: 4 },
      { sequencia: 2, produto_id: 'prod-2', quantidade_pedida: 5, qtd_faturada: 0, saldo_restante: 5 },
    ]);
    expect(res.totalFaturadoCents).toBe(60_000);
    expect(res.notasAtivasRestantes).toBe(1);
    expect(res.statusNovo).toBe('invoiced_partial');
    expect(res.posicaoOperacionalNova).toBe('faturado_parcial');
  });

  it('RN-VEN-49: ao cancelar a última NF ativa, zera o acumulado e retorna o status para o status base (integrated / sent_to_erp / approved)', () => {
    const res = planejarEstornoFaturamento({
      itensPedido: ITENS_PEDIDO,
      notas: [NF_1, { ...NF_2, cancelada_em: '2026-12-06T09:00:00Z' }],
      notaCancelar: {
        numero_nf: '1001',
        serie_nf: '1',
        cancelada_em: '2026-12-06T10:00:00Z',
        motivo: 'NF 1001 cancelada',
      },
      statusBaseSemFaturamento: 'sent_to_erp',
    });

    expect(res.acao).toBe('aplicar');
    if (res.acao !== 'aplicar') return;

    expect(res.totalFaturadoCents).toBe(0);
    expect(res.notasAtivasRestantes).toBe(0);
    expect(res.itensRecalculados.every((i) => i.qtd_faturada === 0)).toBe(true);
    expect(res.statusNovo).toBe('sent_to_erp');
    expect(res.posicaoOperacionalNova).toBe('liberado');
  });

  it('RN-VEN-49: é idempotente ao receber cancelamento repetido da mesma NF e ignora NF inexistente', () => {
    const repetido = planejarEstornoFaturamento({
      itensPedido: ITENS_PEDIDO,
      notas: [{ ...NF_1, cancelada_em: '2026-12-06T09:00:00Z' }],
      notaCancelar: { numero_nf: '1001', serie_nf: '1', cancelada_em: '2026-12-06T09:05:00Z' },
    });
    expect(repetido).toEqual({ acao: 'ignorar', motivo: 'nota_ja_cancelada' });

    const inexistente = planejarEstornoFaturamento({
      itensPedido: ITENS_PEDIDO,
      notas: [NF_1],
      notaCancelar: { numero_nf: '9999', serie_nf: '1', cancelada_em: '2026-12-06T09:05:00Z' },
    });
    expect(inexistente).toEqual({ acao: 'ignorar', motivo: 'nota_nao_encontrada' });
  });

  it('RN-VEN-49: preserva precisão decimal em quantidades fracionárias (ADR 0076)', () => {
    const res = planejarEstornoFaturamento({
      itensPedido: [{ sequencia: 1, produto_id: 'prod-frac', quantidade: 1.5 }],
      notas: [
        { id: 'f1', nota_numero: '2001', nota_serie: '1', nota_total_cents: 5_000, itens: [{ sequencia: 1, produto_id: 'prod-frac', quantidade: 0.75, total_cents: 5_000 }] },
        { id: 'f2', nota_numero: '2002', nota_serie: '1', nota_total_cents: 5_000, itens: [{ sequencia: 1, produto_id: 'prod-frac', quantidade: 0.75, total_cents: 5_000 }] },
      ],
      notaCancelar: { numero_nf: '2002', serie_nf: '1', cancelada_em: '2026-12-06T09:00:00Z' },
    });
    expect(res.acao).toBe('aplicar');
    if (res.acao !== 'aplicar') return;
    expect(res.itensRecalculados[0]).toEqual({
      sequencia: 1,
      produto_id: 'prod-frac',
      quantidade_pedida: 1.5,
      qtd_faturada: 0.75,
      saldo_restante: 0.75,
    });
    expect(res.statusNovo).toBe('invoiced_partial');
  });
});
