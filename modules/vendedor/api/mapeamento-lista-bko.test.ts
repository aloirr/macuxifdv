import { describe, expect, it } from 'vitest';
import { Order } from '../contracts';
import { type LinhaPedido, paraOrder } from './mapeamento';

const linha = (over: Partial<LinhaPedido> = {}): LinhaPedido => ({
  id: '11111111-1111-4111-8111-111111111111', numero: '000021', vendedor_id: '22222222-2222-4222-8222-222222222222', vendedor_nome: 'Carla Lima',
  cliente_id: '33333333-3333-4333-8333-333333333333', cliente_nome: 'Mercado Bom Preço',
  cliente_resumo: { razao_social: 'Mercado Bom Preço Ltda', nome_fantasia: 'Mercado Bom Preço', documento: '', endereco: '', bairro: '', cidade: 'Boa Vista', uf: 'RR', codigo_erp: 'C5007' },
  tabela_preco_id: null, condicao_pagamento: null, condicao_pagamento_descricao: null, status: 'pending_approval', desconto_pct: 12, total_tabela_cents: 1000, total_cents: 880,
  nivel_aprovacao: 'gerente', motivos_aprovacao: ['desconto'], motivo_rejeicao: null, numero_erp: null, criado_no_aparelho_em: null, recebido_em: '2026-11-18T13:12:00.000Z',
  created_at: '2026-11-18T13:12:00.000Z', updated_at: '2026-11-18T13:12:00.000Z', itens: 1, unidades: 1, observacao: 'Entregar pela manhã', ...over,
});

describe('BKO > Pedidos: a lista já traz os dados da tabela (R-20261118-214740, aditivo)', () => {
  it('devolve código, UF, cidade do retrato do cliente, a observação e os motivos', () => {
    const o = paraOrder(linha(), {}, 'gerente');
    expect(o).toMatchObject({ customer_code: 'C5007', customer_uf: 'RR', customer_city: 'Boa Vista', order_note: 'Entregar pela manhã', approval_reasons: ['desconto'] });
    expect(Order.safeParse(o).success).toBe(true);
  });
  it('pedido antigo sem retrato nem observação continua válido (campos ausentes)', () => {
    const o = paraOrder(linha({ cliente_resumo: null, observacao: null, motivos_aprovacao: null }), {}, 'gerente');
    expect(o.customer_code).toBeUndefined();
    expect(o.order_note).toBeUndefined();
    expect(o.approval_reasons).toBeUndefined();
    expect(Order.safeParse(o).success).toBe(true);
  });
  it('motivos só aparecem enquanto o pedido espera aprovação (RF-VEN-09)', () => {
    expect(paraOrder(linha({ status: 'approved' }), {}, 'gerente').approval_reasons).toBeUndefined();
  });
});

describe('RN-VEN-50: composição, filial e código na lista (aditivo, sem nova versão)', () => {
  const antigo = (o: ReturnType<typeof paraOrder>) => {
    const { branch_code: _b, seller_code: _s, composicao: _c, ...resto } = o;
    void _b; void _s; void _c;
    return resto;
  };
  it('RN-VEN-50: devolve branch_code do retrato e a composição que fecha o Total; o bigint do pg (string) vale', () => {
    const o = paraOrder(linha({ filial: { codigo: '0002', nome: 'Boa Vista' }, total_tabela_cheia_cents: '1000', desconto_total_cents: '120', acrescimo_total_cents: '0' }), {}, 'gerente');
    expect(o.branch_code).toBe('0002');
    expect(o.composicao).toMatchObject({ tabela_cents: 1000, financeiro_cents: 0, desconto_cents: 120, desconto_pct: 12, acrescimo_cents: 0 });
    expect(Order.safeParse(o).success).toBe(true);
  });
  it('RN-VEN-50: sem retrato da filial, branch_code é null; colunas nulas derivam e o Total fecha', () => {
    const o = paraOrder(linha(), {}, 'gerente');
    expect(o.branch_code).toBeNull();
    const c = o.composicao!;
    expect(c.tabela_cents + c.financeiro_cents - c.desconto_cents + c.acrescimo_cents).toBe(880);
  });
  it('RN-VEN-50: o Order antigo (sem os três campos) continua válido e acréscimo acima de 100% é aceito', () => {
    expect(Order.safeParse(antigo(paraOrder(linha(), {}, 'gerente'))).success).toBe(true);
    const o = paraOrder(linha(), {}, 'gerente');
    expect(Order.safeParse({ ...o, composicao: { ...o.composicao!, acrescimo_pct: 250 } }).success).toBe(true);
  });
});

