import { describe, expect, it } from 'vitest';
import {
  calcularPrecoCaixaMasterAutomatico,
  montarLinhasTabelaPreco,
  normalizarUnidadePreco,
  resolverPrecoUnidadeNaTabela,
} from './preco-unidade';

const P1 = '0b000000-0000-4000-8000-000000000001';
const P2 = '0b000000-0000-4000-8000-000000000002';

describe('RN-CAT-20 / RN-VEN-15: Tabela de Preços por Produto + Unidade e fallback automático da Caixa Master', () => {
  it('RN-CAT-20: calcula o fallback automático da Caixa Master como Math.round(preco_base * caixa_master_quantidade)', () => {
    expect(calcularPrecoCaixaMasterAutomatico(1590, 12)).toBe(19080);
    expect(calcularPrecoCaixaMasterAutomatico(333, 3)).toBe(999);
    expect(calcularPrecoCaixaMasterAutomatico(105, 1.5)).toBe(158);
    expect(() => calcularPrecoCaixaMasterAutomatico(0, 12)).toThrow();
    expect(() => calcularPrecoCaixaMasterAutomatico(1000, 0)).toThrow();
  });

  it('RN-VEN-15: preço próprio da Caixa Master vence o fallback automático quando cadastrado', () => {
    expect(
      resolverPrecoUnidadeNaTabela({
        precoBaseCents: 1000,
        precoProprioUnidadeCents: 11000,
        ehCaixaMaster: true,
        caixaMasterQuantidade: 12,
      }),
    ).toEqual({ preco_cents: 11000, tem_preco_proprio: true });

    expect(
      resolverPrecoUnidadeNaTabela({
        precoBaseCents: 1000,
        precoProprioUnidadeCents: null,
        ehCaixaMaster: true,
        caixaMasterQuantidade: 12,
      }),
    ).toEqual({ preco_cents: 12000, tem_preco_proprio: false });
  });

  it('RN-CAT-20: monta 2 linhas (UN + CX) com fallback automático quando só a unidade base tem preço, e usa o preço próprio quando ambos existem', () => {
    const produtos = [
      { id: P1, sku: 'OLEO-5W30', nome: 'Óleo 5W30 Sintético', unidade: 'L', caixa_master_unidade: 'CX', caixa_master_quantidade: 12 },
      { id: P2, sku: 'FILT-01', nome: 'Filtro de Óleo', unidade: 'UN', caixa_master_unidade: 'FD', caixa_master_quantidade: 24 },
    ];
    const precos = [
      { produto_id: P1, unidade: 'L', preco_cents: 3500, vigencia_inicio: null, vigencia_fim: null },
      { produto_id: P2, unidade: 'UN', preco_cents: 1500, vigencia_inicio: null, vigencia_fim: null },
      { produto_id: P2, unidade: 'FD', preco_cents: 33600, vigencia_inicio: null, vigencia_fim: null },
    ];

    const linhas = montarLinhasTabelaPreco(produtos, precos);
    expect(linhas).toEqual([
      {
        produto_id: P2,
        sku: 'FILT-01',
        nome: 'Filtro de Óleo',
        unidade: 'UN',
        quantidade_embalagem: 1,
        preco_cents: 1500,
        eh_caixa_master: false,
        tem_preco_proprio: true,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
      {
        produto_id: P2,
        sku: 'FILT-01',
        nome: 'Filtro de Óleo',
        unidade: 'FD',
        quantidade_embalagem: 24,
        preco_cents: 33600,
        eh_caixa_master: true,
        tem_preco_proprio: true,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
      {
        produto_id: P1,
        sku: 'OLEO-5W30',
        nome: 'Óleo 5W30 Sintético',
        unidade: 'L',
        quantidade_embalagem: 1,
        preco_cents: 3500,
        eh_caixa_master: false,
        tem_preco_proprio: true,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
      {
        produto_id: P1,
        sku: 'OLEO-5W30',
        nome: 'Óleo 5W30 Sintético',
        unidade: 'CX',
        quantidade_embalagem: 12,
        preco_cents: 42000,
        eh_caixa_master: true,
        tem_preco_proprio: false,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
    ]);
  });

  it('RN-CAT-20: normaliza sigla de unidade para maiúsculas com fallback UN', () => {
    expect(normalizarUnidadePreco(' cx ')).toBe('CX');
    expect(normalizarUnidadePreco(null, 'balde')).toBe('BALDE');
    expect(normalizarUnidadePreco('', '')).toBe('UN');
  });
});
