import { describe, expect, it } from 'vitest';
import { ROTA_DA_DECISAO, type Order } from '../../contracts';
import {
  ACOES_DO_PENDENTE,
  acoesDoPedido,
  COLUNAS_DA_TABELA,
  colunasVisiveis,
  condicaoDoPedido,
  formatarCentavosCelula,
  formatarPctCelula,
  motivoDoPedido,
  SEM_VALOR,
  textoOuTraco,
  valoresFinanceirosDoPedido,
} from './tabela-pedidos';

const pedido = (over: Partial<Order> = {}): Order => ({
  id: 'o1',
  number: '000021',
  idempotency_key: 'o1',
  seller_id: 's1',
  seller_name: 'Carla Lima',
  seller_code: 'V-07',
  customer_id: 'c1',
  customer_name: 'Mercado Bom Preço',
  customer_code: 'C-0412',
  branch_id: 'b1',
  branch_name: 'Matriz',
  price_table_id: null,
  discount_pct: 0,
  subtotal_cents: 98_000,
  discount_cents: 0,
  total_cents: 98_000,
  payment_terms: 'Boleto 30/60/90',
  status: 'pending_approval',
  pending_reason: '',
  rejection_reason: '',
  erp_order_code: '',
  created_offline_at: null,
  received_at: '2026-11-18T13:12:00.000Z',
  updated_at: '2026-11-18T13:12:00.000Z',
  items_count: 1,
  units: 1,
  ...over,
});

describe('BKO > Pedidos: tabela de 18 colunas em paridade com RN-PED-10 do ERP (T-0224 Item 9)', () => {
  it('T-0224 Item 9: expõe exatamente as 18 colunas na ordem aprovada, com unidades na 2ª linha do cabeçalho', () => {
    expect(COLUNAS_DA_TABELA).toHaveLength(18);
    expect(COLUNAS_DA_TABELA.map((c) => (c.unidade ? `${c.titulo} ${c.unidade}` : c.titulo))).toEqual([
      'Filial',
      'Número',
      'Data',
      'Cód. cliente',
      'Cliente',
      'Cód. vendedor',
      'Vendedor',
      'Vlr. tabela R$',
      'Financ. %',
      'Financ. R$',
      'Desc. %',
      'Desc. R$',
      'Acrésc. %',
      'Acrésc. R$',
      'Total R$',
      'Condição',
      'Situação',
      'Ações',
    ]);
    expect(COLUNAS_DA_TABELA.filter((c) => c.unidade).every((c) => c.numero)).toBe(true);
  });

  it('T-0224 Item 9: Filial, Número e Cliente fixos à esquerda; Situação e Ações fixos à direita; Ações sempre presente', () => {
    const fixas = Object.fromEntries(COLUNAS_DA_TABELA.filter((c) => c.fixa).map((c) => [c.id, c.fixa]));
    expect(fixas).toEqual({ filial: 'esquerda', numero: 'esquerda', cliente: 'esquerda', situacao: 'direita', acoes: 'direita' });
    expect(colunasVisiveis([pedido({ status: 'received' })])).toHaveLength(18);
    expect(colunasVisiveis([pedido()])).toHaveLength(18);
  });

  it('RN-PED-10: Vlr. tabela + Financ. R$ − Desc. R$ + Acrésc. R$ = Total; financeiro com sinal e zero vira "—"', () => {
    const p = pedido({
      subtotal_cents: 98_000,
      prazo_percentual_ajuste: 2,
      financial_cents: 1_960,
      discount_pct: 5,
      order_discount_value_cents: 4_998,
      total_cents: 94_962,
    });
    const v = valoresFinanceirosDoPedido(p);
    expect(v.valorTabelaCents + v.financCents - v.descCents + v.acrescCents).toBe(v.totalCents);
    expect([
      formatarCentavosCelula(v.valorTabelaCents, { sempreMostrar: true }),
      formatarPctCelula(v.financPct, { sinal: true }),
      formatarCentavosCelula(v.financCents, { sinal: true }),
      formatarPctCelula(v.descPct),
      formatarCentavosCelula(v.descCents),
      formatarPctCelula(v.acrescPct),
      formatarCentavosCelula(v.acrescCents),
      formatarCentavosCelula(v.totalCents, { sempreMostrar: true }),
    ]).toEqual(['980,00', '+2,00', '+19,60', '5,00', '49,98', SEM_VALOR, SEM_VALOR, '949,62']);
  });

  it('RN-PED-10: desconto financeiro negativo mostra sinal negativo; acréscimo comercial mostra sem sinal', () => {
    const p = pedido({
      subtotal_cents: 100_000,
      prazo_percentual_ajuste: -1.5,
      financial_cents: -1_500,
      surcharge_pct: 3,
      order_surcharge_value_cents: 2_955,
      total_cents: 101_455,
    });
    const v = valoresFinanceirosDoPedido(p);
    expect(formatarPctCelula(v.financPct, { sinal: true })).toBe('-1,50');
    expect(formatarCentavosCelula(v.financCents, { sinal: true })).toBe('-15,00');
    expect(formatarPctCelula(v.acrescPct)).toBe('3,00');
    expect(formatarCentavosCelula(v.acrescCents)).toBe('29,55');
    expect(formatarCentavosCelula(v.descCents)).toBe(SEM_VALOR);
  });

  it('Condição prioriza forma + prazo e cai para payment_terms ou traço', () => {
    expect(condicaoDoPedido(pedido({ forma_pagamento_nome: 'Boleto', prazo_descricao: '30/60/90' }))).toBe('Boleto 30/60/90');
    expect(condicaoDoPedido(pedido({ forma_pagamento_nome: 'PIX', prazo_descricao: null }))).toBe('PIX');
    expect(condicaoDoPedido(pedido({ payment_terms: 'À vista' }))).toBe('À vista');
    expect(condicaoDoPedido(pedido({ payment_terms: '' }))).toBe(SEM_VALOR);
  });

  it('RF-VEN-09: ações de aprovação só no pedido aguardando aprovação para quem pode decidir', () => {
    expect(acoesDoPedido(pedido()).map((a) => a.rotulo)).toEqual(['Aprovar', 'Rejeitar', 'Devolver ao vendedor']);
    for (const status of ['received', 'approved', 'integrated', 'rejected', 'cancelled', 'invoiced'] as const) expect(acoesDoPedido(pedido({ status }))).toEqual([]);
    expect(acoesDoPedido(pedido({ pode_decidir: false }))).toEqual([]);
    expect(acoesDoPedido(pedido({ pode_decidir: true })).length).toBe(3);
  });

  it('RN-GES-08 e P6 A: Aprovar, Rejeitar (recusar) e Devolver ao vendedor (rejeitar)', () => {
    const a = Object.fromEntries(ACOES_DO_PENDENTE.map((x) => [x.id, x]));
    expect(a.aprovar).toMatchObject({ decisao: 'aprovar' });
    expect(a.devolver).toMatchObject({ decisao: 'devolver' });
    expect(a.rejeitar).toMatchObject({ decisao: 'recusar' });
    expect(ACOES_DO_PENDENTE.map((x) => ROTA_DA_DECISAO[x.decisao])).toEqual(['aprovar', 'recusar', 'rejeitar']);
  });

  it('RN-VEN-30 (T-0184): motivoDoPedido lista os motivos sem repetir o estado', () => {
    const ap = (motivo: 'credito' | 'inadimplencia' | 'desconto', estado: 'pendente' | 'aprovada' | 'devolvida' | 'rejeitada' | 'encerrada') => ({ motivo, nivel: 'gerente' as const, estado, texto_pendencia: '', decidida_por_id: null, decidida_em: null, texto_decisao: null });
    expect(motivoDoPedido(pedido({ approval_reasons: ['credito'], aprovacoes: [ap('credito', 'pendente'), ap('inadimplencia', 'aprovada')] }))).toBe('Crédito, Inadimplente');
    expect(motivoDoPedido(pedido({ approval_reasons: ['desconto'], effective_discount_pct: 8.8 }))).toBe('Desconto 8,8%');
    expect(motivoDoPedido(pedido({ status: 'approved' }))).toBe(SEM_VALOR);
  });

  it('célula vazia mostra traço', () => {
    expect(textoOuTraco('')).toBe('—');
    expect(textoOuTraco(null)).toBe('—');
    expect(textoOuTraco('  ')).toBe('—');
    expect(textoOuTraco('Entregar pela manhã')).toBe('Entregar pela manhã');
  });
});
