import { describe, expect, it } from 'vitest';

import { composicaoDerivada, composicaoDoPedido, pctSobreCents, tabelaCheiaDerivadaCents } from './composicao-pedido';
import { tabelaAjustadaCents } from './preco-pedido';

const fecha = (c: { tabela_cents: number; financeiro_cents: number; desconto_cents: number; acrescimo_cents: number }) => c.tabela_cents + c.financeiro_cents - c.desconto_cents + c.acrescimo_cents;

describe('RN-VEN-50/03: pctSobreCents', () => {
  it('RN-VEN-50: 2 casas, meia para cima, calculado dos centavos', () => {
    expect(pctSobreCents(510, 10_200)).toBe(5);
    expect(pctSobreCents(100, 10_200)).toBe(0.98);
    expect(pctSobreCents(1, 3)).toBe(33.33);
    expect(pctSobreCents(2, 3)).toBe(66.67);
  });
  it('RN-VEN-50: base 0 = 0,00', () => {
    expect(pctSobreCents(10, 0)).toBe(0);
  });
});

describe('RN-VEN-43: tabelaCheiaDerivadaCents', () => {
  it('RN-VEN-43: bp 0 devolve a ajustada', () => {
    expect(tabelaCheiaDerivadaCents(12_345, 0)).toBe(12_345);
  });
  it('RN-VEN-43: inversa da tabela ajustada, meia para cima', () => {
    expect(tabelaCheiaDerivadaCents(10_200, 200)).toBe(10_000);
    expect(tabelaCheiaDerivadaCents(9_829, -171)).toBe(10_000);
  });
  it('RN-VEN-43: tabela ajustada da derivada fica a 1 centavo da original (bp -9.999..9.999, tabela 0..10^7)', () => {
    for (const bp of [-9_999, -5_000, -171, -1, 1, 171, 200, 5_000, 9_999]) {
      for (const a of [0, 1, 2, 99, 100, 1_001, 123_456, 9_999_999, 10_000_000]) {
        expect(Math.abs(tabelaAjustadaCents(tabelaCheiaDerivadaCents(a, bp), bp) - a)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('RN-VEN-50/02/45: composicaoDoPedido', () => {
  it('RN-VEN-50: exemplo do desenho (tabela 100,00, prazo +2,00%, desconto 5% no item, acréscimo do pedido R$ 1,00)', () => {
    // item: tabela ajustada 102,00; desconto 5% = 96,90 final; acréscimo do pedido 1,00 -> total 97,90
    const c = composicaoDoPedido([{ preco_tabela_cheia_cents: 10_000, preco_tabela_cents: 10_200, preco_unitario_cents: 9_690, quantidade: 1 }], { desconto_valor_cents: 0, acrescimo_valor_cents: 100, prazo_percentual_ajuste: 2 });
    expect(c).toEqual({ tabela_cents: 10_000, financeiro_cents: 200, financeiro_pct: 2, desconto_cents: 510, desconto_pct: 5, acrescimo_cents: 100, acrescimo_pct: 0.98 });
    expect(fecha(c)).toBe(9_790);
  });
  it('RN-VEN-45: prazo negativo dá financeiro negativo', () => {
    const c = composicaoDoPedido([{ preco_tabela_cheia_cents: 10_000, preco_tabela_cents: 9_829, preco_unitario_cents: 9_829, quantidade: 2 }], { desconto_valor_cents: 0, acrescimo_valor_cents: 0, prazo_percentual_ajuste: -1.71 });
    expect(c.financeiro_cents).toBe(-342);
    expect(c.financeiro_pct).toBe(-1.71);
    expect(c.desconto_cents).toBe(0);
    expect(fecha(c)).toBe(19_658);
  });
  it('RN-VEN-50: desconto num item e acréscimo noutro, os dois colunas > 0', () => {
    const c = composicaoDoPedido(
      [
        { preco_tabela_cheia_cents: 1_000, preco_tabela_cents: 1_000, preco_unitario_cents: 900, quantidade: 3 },
        { preco_tabela_cheia_cents: 500, preco_tabela_cents: 500, preco_unitario_cents: 550, quantidade: 2 },
      ],
      { desconto_valor_cents: 0, acrescimo_valor_cents: 0, prazo_percentual_ajuste: null },
    );
    expect(c.desconto_cents).toBe(300);
    expect(c.acrescimo_cents).toBe(100);
    expect(c.financeiro_cents).toBe(0);
    expect(c.financeiro_pct).toBe(0);
    expect(fecha(c)).toBe(2_700 + 1_100);
  });
  it('RN-VEN-02: desconto do pedido soma ao desconto dos itens; quantidade decimal e caixa', () => {
    const c = composicaoDoPedido([{ preco_tabela_cheia_cents: 1_200, preco_tabela_cents: 1_200, preco_unitario_cents: 1_100, quantidade: 1.5 }], { desconto_valor_cents: 50, acrescimo_valor_cents: 0, prazo_percentual_ajuste: null });
    // linha tabela 1800, final 1650, desconto itens 150 + pedido 50
    expect(c.tabela_cents).toBe(1_800);
    expect(c.desconto_cents).toBe(200);
    expect(fecha(c)).toBe(1_600);
  });
  it('RN-VEN-50: base 0 não divide por zero', () => {
    const c = composicaoDoPedido([{ preco_tabela_cheia_cents: 0, preco_tabela_cents: 0, preco_unitario_cents: 0, quantidade: 1 }], { desconto_valor_cents: 0, acrescimo_valor_cents: 0, prazo_percentual_ajuste: null });
    expect(c.desconto_pct).toBe(0);
    expect(c.acrescimo_pct).toBe(0);
  });
});

describe('RN-VEN-50: composicaoDerivada', () => {
  const base = { total_tabela_cents: 10_200, total_cents: 9_790, desconto_valor_cents: 0, acrescimo_valor_cents: 100, prazo_percentual_ajuste: 2 };
  it('RN-VEN-50: o gravado tem prioridade', () => {
    const c = composicaoDerivada({ ...base, total_tabela_cheia_cents: 10_000, desconto_total_cents: 510, acrescimo_total_cents: 100 });
    expect(c).toEqual({ tabela_cents: 10_000, financeiro_cents: 200, financeiro_pct: 2, desconto_cents: 510, desconto_pct: 5, acrescimo_cents: 100, acrescimo_pct: 0.98 });
  });
  it('RN-VEN-50: colunas nulas derivam do próprio pedido e o Total fecha', () => {
    const c = composicaoDerivada({ ...base, total_tabela_cheia_cents: null, desconto_total_cents: null, acrescimo_total_cents: null });
    expect(c.tabela_cents).toBe(10_000);
    expect(c.financeiro_cents).toBe(200);
    // itens líquidos = 9790 + 0 - 100 - 10200 = -510 -> desconto 510; acréscimo do pedido 100
    expect(c.desconto_cents).toBe(510);
    expect(c.acrescimo_cents).toBe(100);
    expect(fecha(c)).toBe(9_790);
  });
  it('RN-VEN-50: pedido antigo sem prazo (bp 0) e com acréscimo líquido nos itens', () => {
    const c = composicaoDerivada({ total_tabela_cents: 1_000, total_tabela_cheia_cents: null, desconto_total_cents: null, acrescimo_total_cents: null, total_cents: 1_150, desconto_valor_cents: 0, acrescimo_valor_cents: 0, prazo_percentual_ajuste: null });
    expect(c).toMatchObject({ tabela_cents: 1_000, financeiro_cents: 0, financeiro_pct: 0, desconto_cents: 0, acrescimo_cents: 150, acrescimo_pct: 15 });
    expect(fecha(c)).toBe(1_150);
  });
  it('RN-VEN-50: derivado fecha o Total com desconto e acréscimo do pedido e prazo negativo', () => {
    const c = composicaoDerivada({ total_tabela_cents: 9_829, total_tabela_cheia_cents: null, desconto_total_cents: null, acrescimo_total_cents: null, total_cents: 9_000, desconto_valor_cents: 300, acrescimo_valor_cents: 0, prazo_percentual_ajuste: -1.71 });
    expect(fecha(c)).toBe(9_000);
  });
});
