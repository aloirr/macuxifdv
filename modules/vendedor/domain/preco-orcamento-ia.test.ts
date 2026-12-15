import { describe, expect, it } from 'vitest';
import { precoOrcamentoIa } from './preco-orcamento-ia';

const produto = {
  unidade_base: 'UN', caixa_master_unidade: 'CX', caixa_master_fator: 10,
  preco_unitario_cents: 1000, preco_caixa_master_cents: 9000,
  faixas: [{ medida: 'CX', quantidade_minima: 2, preco_unidade_cents: 800 }],
};

describe('Preço de revisão idêntico ao Novo pedido', () => {
  it('duas caixas com faixa melhor que o preço próprio e 10% de prazo', () => {
    expect(precoOrcamentoIa(produto, 'cx', 2, 10)).toEqual({
      fator: 10, quantidadeBase: 20, precoEmbalagemCents: 8800, subtotalCents: 17600,
    });
  });
  it('preço próprio vence se menor e não há dupla aplicação do prazo', () => {
    expect(precoOrcamentoIa(produto, 'CX', 1, -10)?.subtotalCents).toBe(8100);
    expect(precoOrcamentoIa({ ...produto, preco_caixa_master_cents: 7500 }, 'CX', 2, 10)?.subtotalCents).toBe(16500);
  });
  it('não fraciona unidades ou caixas e verifica a quebra de faixa quando muda a quantidade', () => {
    expect(precoOrcamentoIa(produto, 'UN', 1.25)).toBeNull();
    expect(precoOrcamentoIa(produto, 'CX', 1.25)).toBeNull();
    expect(precoOrcamentoIa({ ...produto, preco_unitario_cents: 20_000_000_000, caixa_master_fator: null }, 'UN', 1_000_000)).toBeNull();
    expect(precoOrcamentoIa({ ...produto, unidade_base: 'KG' }, 'KG', 1.25)?.subtotalCents).toBe(1250);
    expect(precoOrcamentoIa(produto, 'CX', 1, 10)?.precoEmbalagemCents).toBe(9900);
  });
  it('sem preço próprio multiplica a base, nunca usa uma embalagem desconhecida', () => {
    expect(precoOrcamentoIa({ ...produto, preco_caixa_master_cents: null }, 'CX', 1)?.subtotalCents).toBe(10000);
    expect(precoOrcamentoIa(produto, 'UN', 2)?.subtotalCents).toBe(2000);
    expect(precoOrcamentoIa(produto, 'FD', 1)).toBeNull();
    expect(precoOrcamentoIa(produto, 'UN', 0.00001)).toBeNull();
    expect(precoOrcamentoIa({ ...produto, preco_caixa_master_cents: 0 }, 'CX', 1)).toBeNull();
  });
});
