import { describe, expect, it } from 'vitest';
import { avaliarGatilhoCifFilial } from './cif-filial';
import { simularImpostosPedidoLocal } from './impostos';
import { corteDoItemNoPedido, etapasOperacionaisDoPedido } from './operacional-ui';
import {
  aplicarItensRepetidosNoRascunho,
  formatarPrevisaoChegada,
  ordenarSimilaresEmEstoque,
  trocarProdutoPorSimilarNoRascunho,
} from './similares-previsao';

describe('T-0246 (RN-VEN-49): simularImpostosPedidoLocal', () => {
  it('calcula ICMS-ST, IPI e Desconto SUFRAMA em centavos inteiros com arredondamento half-up', () => {
    const res = simularImpostosPedidoLocal({
      itens: [
        {
          sequencia: 1,
          produto_id: 'p-1',
          produto_codigo: 'BAP-1001',
          subtotal_cents: 100_000, // R$ 1.000,00
          aliquota_st_bps: 803, // 8,03% -> 8.030 centavos
          aliquota_ipi_bps: 300, // 3,00% -> 3.000 centavos
          desconto_suframa_bps: 700, // 7,00% -> 7.000 centavos
        },
        {
          sequencia: 2,
          produto_id: 'p-2',
          produto_codigo: 'BAP-2002',
          subtotal_cents: 333, // R$ 3,33
          aliquota_st_bps: 150, // 1,50% -> 4,995 -> 5 centavos (half-up)
          aliquota_ipi_bps: 0,
          desconto_suframa_bps: 0,
        },
      ],
    });

    expect(res.origem).toBe('local');
    expect(res.subtotal_mercadorias_cents).toBe(100_333);
    expect(res.v_icms_st_cents).toBe(8_035);
    expect(res.v_ipi_cents).toBe(3_000);
    expect(res.v_desconto_suframa_cents).toBe(7_000);
    expect(res.total_impostos_por_fora_cents).toBe(4_035);
    expect(res.total_com_impostos_cents).toBe(104_368);
    expect(res.itens).toHaveLength(2);
    expect(res.itens[0]?.total_com_impostos_cents).toBe(104_030);
    expect(res.itens[1]?.v_icms_st_cents).toBe(5);
  });

  it('nunca gera total negativo mesmo com desconto SUFRAMA máximo', () => {
    const res = simularImpostosPedidoLocal({
      itens: [{ subtotal_cents: 5_000, desconto_suframa_bps: 10_000 }],
    });
    expect(res.v_desconto_suframa_cents).toBe(5_000);
    expect(res.total_com_impostos_cents).toBe(0);
  });
});

describe('T-0247 (RN-VEN-50): avaliarGatilhoCifFilial', () => {
  it('retorna progresso e texto limpo quando falta valor para Frete CIF grátis', () => {
    const r = avaliarGatilhoCifFilial({
      valorPedidoCents: 180_000,
      minimoCifCents: 250_000,
      minimoFaturamentoCents: 50_000,
      modalidadePadrao: 'cif',
    });
    expect(r.configurado).toBe(true);
    expect(r.atingido).toBe(false);
    expect(r.faltaCents).toBe(70_000);
    expect(r.progressoPct).toBe(72);
    expect(r.abaixoMinimoFaturamento).toBe(false);
    expect(r.textoStatus).toMatch(/Faltam R\$\s*700,00 para Frete CIF grátis/);
    expect(r.modalidadePadrao).toBe('CIF');
  });

  it('retorna texto limpo de Frete CIF grátis atingido quando supera mínimo', () => {
    const r = avaliarGatilhoCifFilial({
      valorPedidoCents: 310_000,
      minimoCifCents: 250_000,
      minimoFaturamentoCents: 100_000,
    });
    expect(r.atingido).toBe(true);
    expect(r.faltaCents).toBe(0);
    expect(r.progressoPct).toBe(100);
    expect(r.textoStatus).toBe('Frete CIF grátis atingido');
  });

  it('sinaliza quando pedido está abaixo do mínimo de faturamento da filial', () => {
    const r = avaliarGatilhoCifFilial({
      valorPedidoCents: 30_000,
      minimoCifCents: null,
      minimoFaturamentoCents: 50_000,
    });
    expect(r.configurado).toBe(false);
    expect(r.textoStatus).toBeNull();
    expect(r.abaixoMinimoFaturamento).toBe(true);
    expect(r.faltaFaturamentoCents).toBe(20_000);
  });
});

describe('T-0245 + T-0244: similares, previsão de chegada e repetição de itens', () => {
  it('formata previsão de chegada com data BR, número da OC e quantidade', () => {
    const p = formatarPrevisaoChegada({
      previsao_chegada_em: '2026-12-18',
      oc_numero: '918',
      oc_quantidade_escala4: 4_000_000,
      unidade: 'UN',
    });
    expect(p).toEqual({
      titulo: 'Previsto: 18/12/2026',
      subtitulo: 'OC #918 · 400 UN',
    });
    expect(formatarPrevisaoChegada(null)).toBeNull();
  });

  it('filtra similares sem saldo e ordena por prioridade (ordem) e maior saldo', () => {
    const ordenados = ordenarSimilaresEmEstoque([
      { sku: 'SKU-ZERO', quantidade_base: 0, ordem: 0 },
      { sku: 'SKU-B', quantidade_base: 10, ordem: 2 },
      { sku: 'SKU-A', quantidade_base: 5, ordem: 1 },
      { sku: 'SKU-A2', quantidade_base: 25, ordem: 1 },
    ]);
    expect(ordenados.map((s) => s.sku)).toEqual(['SKU-A2', 'SKU-A', 'SKU-B']);
  });

  it('substitui produto sem estoque por similar preservando quantidade total', () => {
    const prox = trocarProdutoPorSimilarNoRascunho(
      { 'prod-1': 3, 'prod-1:CX': 2, 'prod-outro': 1 },
      'prod-1',
      'prod-sim',
    );
    expect(prox).toEqual({ 'prod-outro': 1, 'prod-sim': 5 });
  });

  it('aplica itens repetidos de Cliente 360 casando por produto_id ou SKU', () => {
    const r = aplicarItensRepetidosNoRascunho(
      { 'p-1': 2 },
      [
        { produto_id: 'p-1', quantidade: 3, unidade: 'UN' },
        { produto_codigo: 'bap-200', quantidade: 4, unidade: 'CX' },
        { produto_codigo: 'INEXISTENTE', quantidade: 1, unidade: 'UN' },
        { produto_id: 'p-1', quantidade: 0, unidade: 'UN' },
      ],
      [
        { id: 'p-1', erp_code: 'BAP-100', unit: 'UN' },
        { id: 'p-2', erp_code: 'BAP-200', unit: 'UN' },
      ],
    );
    expect(r.adicionados).toBe(2);
    expect(r.ignorados).toBe(2);
    expect(r.lines).toEqual({ 'p-1': 5, 'p-2:CX': 4 });
  });
});

describe('T-0242: etapasOperacionaisDoPedido e corteDoItemNoPedido', () => {
  it('monta 4 estágios sem badge verde e aplica selo Corte parcial somente na exceção', () => {
    const etapas = etapasOperacionaisDoPedido({
      posicao_operacional: 'em_separacao',
      status: 'integrated',
      temCorte: true,
    });
    expect(etapas).toHaveLength(4);
    expect(etapas[0]?.estado).toBe('concluido');
    expect(etapas[1]?.estado).toBe('concluido');
    expect(etapas[2]?.estado).toBe('atual');
    expect(etapas[2]?.seloExcecao).toEqual({ texto: 'Corte parcial', tom: 'warning' });
    expect(etapas[3]?.estado).toBe('pendente');
    // nenhum selo nas etapas normais
    expect(etapas[0]?.seloExcecao).toBeNull();
    expect(etapas[1]?.seloExcecao).toBeNull();
  });

  it('aplica selo Bloqueado crédito na etapa 1 quando posicao_operacional = bloqueado_credito', () => {
    const etapas = etapasOperacionaisDoPedido({
      posicao_operacional: 'bloqueado_credito',
      status: 'received',
    });
    expect(etapas[0]?.estado).toBe('atual');
    expect(etapas[0]?.seloExcecao).toEqual({ texto: 'Bloqueado crédito', tom: 'danger' });
  });

  it('RN-VEN-30: pedido cancelado não mostra Separação nem etapas futuras de um cache antigo', () => {
    expect(etapasOperacionaisDoPedido({ status: 'cancelled', posicao_operacional: 'em_separacao' })).toEqual([]);
  });

  it('localiza corte por item pela sequência ou código ERP', () => {
    const corte = corteDoItemNoPedido(
      { erp_code: 'BAP-99', quantity: 10 },
      1,
      [{ sequencia: 1, produto_external_id: 'BAP-99', quantidade_pedida: 10, quantidade_atendida: 6, quantidade_cortada: 4, motivo: 'Saldo insuficiente' }],
    );
    expect(corte).toEqual({
      qtdPedida: 10,
      qtdAtendida: 6,
      qtdCortada: 4,
      motivo: 'Saldo insuficiente',
      cortado: true,
    });
  });
});
