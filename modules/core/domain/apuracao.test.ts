import { describe, expect, it } from 'vitest';
import {
  dataDoFechamento,
  itensPorPedidoDoPeriodo,
  limitarRealizadoPartido,
  periodoFechado,
  positivadosDoDia,
  positivadosPorDia,
  positivadosDoPeriodo,
  realizadoPartido,
  realizadoPorTipo,
  situacaoDoPeriodo,
  type FaturamentoApuravel,
  type PedidoDaMeta,
} from './apuracao';
import { liquidoFaturado } from '../contracts/meta';

const MANAUS = 'America/Manaus';
const V1 = '00000000-0000-4000-8000-000000000001';
const V2 = '00000000-0000-4000-8000-000000000002';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';

const pedido = (extra: Partial<PedidoDaMeta> = {}): PedidoDaMeta => ({
  vendedor_id: V1,
  cliente_id: C1,
  // 31/10 às 22h no fuso de Manaus (UTC-4) = 01/11 02h UTC: o mês certo depende do fuso do tenant
  emitido_em: '2026-11-01T02:00:00Z',
  status: 'aprovado',
  total_cents: 10_000,
  ...extra,
});
const faturamento = (extra: Partial<FaturamentoApuravel> = {}): FaturamentoApuravel => ({
  vendedor_id: V1,
  cliente_id: C1,
  faturado_em: '2026-11-03T15:00:00Z',
  valor_cents: 7_000,
  ...extra,
});

describe('RN-CORE-21: meta de pedido conta os aprovados na data de emissão', () => {
  it('RN-CORE-21: pedido emitido em 31/10 e aprovado em 02/11 conta em outubro, não em novembro', () => {
    const p = pedido({ aprovado_em: '2026-11-02T14:00:00Z' });
    expect(realizadoPorTipo('pedido', { pedidos: [p] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(10_000);
    expect(realizadoPorTipo('pedido', { pedidos: [p] }, { usuario_id: V1, periodo: '2026-11', fuso: MANAUS })).toBe(0);
  });

  it('RN-CORE-21: aprovado, integrado e faturado contam', () => {
    const pedidos = (['aprovado', 'integrado', 'faturado'] as const).map((status) => pedido({ status }));
    expect(realizadoPorTipo('pedido', { pedidos }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(30_000);
  });

  it('RN-CORE-21: aguardando aprovação, rejeitado, cancelado e orçamento não contam', () => {
    const pedidos = (['aguardando', 'rejeitado', 'cancelado', 'orcamento'] as const).map((status) => pedido({ status }));
    expect(realizadoPorTipo('pedido', { pedidos }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(0);
  });

  it('RN-CORE-21: a data de emissão é a do fuso do tenant (22h de Manaus em 31/10 é 01/11 em UTC)', () => {
    const p = pedido();
    expect(realizadoPorTipo('pedido', { pedidos: [p] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(10_000);
    expect(realizadoPorTipo('pedido', { pedidos: [p] }, { usuario_id: V1, periodo: '2026-10', fuso: 'UTC' })).toBe(0);
  });

  it('RN-CORE-21: pedido em nome do vendedor conta para o vendedor, não para quem digitou; outro vendedor não entra', () => {
    const feito = pedido({ vendedor_id: V1, criado_por: V2 });
    const outro = pedido({ vendedor_id: V2, total_cents: 99 });
    expect(realizadoPorTipo('pedido', { pedidos: [feito, outro] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(10_000);
  });

  it('RN-CORE-21: líquido de cancelamento parcial; o frete (incluído no total) não entra no realizado', () => {
    const p = pedido({ total_cents: 10_000, cancelado_cents: 2_500, frete_cents: 800 });
    expect(realizadoPorTipo('pedido', { pedidos: [p] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(6_700);
  });
});

describe('RN-CORE-21: meta de faturamento conta o valor faturado na data do faturamento', () => {
  it('RN-CORE-21: pedido de outubro faturado em novembro conta em novembro, na meta de faturamento', () => {
    const f = faturamento();
    expect(realizadoPorTipo('faturamento', { faturamentos: [f] }, { usuario_id: V1, periodo: '2026-11', fuso: MANAUS })).toBe(7_000);
    expect(realizadoPorTipo('faturamento', { faturamentos: [f] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(0);
  });

  it('RN-CORE-21: faturamento parcial soma cada retorno; devolução e cancelamento abatem; nunca fica negativo', () => {
    const lista = [faturamento({ valor_cents: 4_000 }), faturamento({ valor_cents: 3_000, faturado_em: '2026-11-10T15:00:00Z' }), faturamento({ valor_cents: 500, devolvido_cents: 800 })];
    // corte em zero só no total (nunca por nota): a nota com devolução maior que o valor debita as outras (4000 + 3000 - 300)
    expect(realizadoPorTipo('faturamento', { faturamentos: lista }, { usuario_id: V1, periodo: '2026-11', fuso: MANAUS })).toBe(6_700);
    expect(liquidoFaturado([faturamento({ valor_cents: 500, cancelado_cents: 300, devolvido_cents: 800 }), faturamento({ valor_cents: 1_000 })])).toBe(400);
    expect(liquidoFaturado([faturamento({ valor_cents: 500, devolvido_cents: 800 })])).toBe(0);
  });

  it('RN-CORE-21: devolução avulsa debita a competência da emissão da devolução, sem desconto duplo e sem virar fatura', () => {
    const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS };
    const fat = faturamento({ valor_cents: 7_000 });
    const avulsa = faturamento({ valor_cents: 0, devolvido_cents: 2_000, devolucao_avulsa: true, faturado_em: '2026-11-20T15:00:00Z' });
    expect(realizadoPorTipo('faturamento', { faturamentos: [fat, avulsa] }, o)).toBe(5_000);
    // devolução emitida em dezembro não mexe em novembro; em dezembro abate e nunca fica negativo
    const dez = faturamento({ valor_cents: 0, devolvido_cents: 2_000, devolucao_avulsa: true, faturado_em: '2026-12-05T15:00:00Z' });
    expect(realizadoPorTipo('faturamento', { faturamentos: [fat, dez] }, o)).toBe(7_000);
    expect(realizadoPorTipo('faturamento', { faturamentos: [fat, dez] }, { ...o, periodo: '2026-12' })).toBe(0);
  });

  it('RN-CORE-21: meta de pedido não recebe devolução; RN-CORE-20: positivado só por pedido aprovado emitido, não por faturamento', () => {
    const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS };
    const avulsa = faturamento({ valor_cents: 0, devolvido_cents: 2_000, devolucao_avulsa: true });
    const so = realizadoPorTipo('pedido', { pedidos: [pedido()] }, { ...o, periodo: '2026-10' });
    expect(realizadoPorTipo('pedido', { pedidos: [pedido()], faturamentos: [avulsa] }, { ...o, periodo: '2026-10' })).toBe(so);
    expect(positivadosDoPeriodo([], o)).toBe(0);
  });

  it('RN-CORE-21: a meta de faturamento ignora os pedidos aprovados e a de pedido ignora os faturamentos', () => {
    expect(realizadoPorTipo('faturamento', { pedidos: [pedido()] }, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(0);
    expect(realizadoPorTipo('pedido', { faturamentos: [faturamento()] }, { usuario_id: V1, periodo: '2026-11', fuso: MANAUS })).toBe(0);
  });
});

describe('RN-CORE-20: positivado pela mesma regra da meta de pedido', () => {
  it('RN-CORE-20: conta clientes distintos com pedido aprovado emitido no período; aprovação tardia não muda o mês', () => {
    const pedidos = [
      pedido({ cliente_id: C1, aprovado_em: '2026-11-02T14:00:00Z' }),
      pedido({ cliente_id: C1, total_cents: 500 }),
      pedido({ cliente_id: C2, status: 'aguardando' }),
      pedido({ cliente_id: C2, status: 'rejeitado' }),
    ];
    expect(positivadosDoPeriodo(pedidos, { usuario_id: V1, periodo: '2026-10', fuso: MANAUS })).toBe(1);
    expect(positivadosDoPeriodo(pedidos, { usuario_id: V1, periodo: '2026-11', fuso: MANAUS })).toBe(0);
  });
});

describe('RN-CORE-21: fechamento no 2º dia útil do mês seguinte', () => {
  it('RN-CORE-21: outubro/2026 fecha em 04/11 (01/11 é domingo, 02/11 é Finados, feriado do tenant)', () => {
    // 02/11 segunda (feriado), 03/11 terça = 1º dia útil, 04/11 quarta = 2º dia útil
    expect(dataDoFechamento('2026-10', ['2026-11-02'])).toBe('2026-11-04');
  });

  it('RN-CORE-21: sem feriado, o 2º dia útil de novembro/2026 é 03/11 (01/11 é domingo)', () => {
    expect(dataDoFechamento('2026-10')).toBe('2026-11-03');
  });

  it('RN-CORE-21: virada de ano (01/01/2027 é sexta) e feriado no começo do mês', () => {
    expect(dataDoFechamento('2026-12')).toBe('2027-01-04');
    expect(dataDoFechamento('2026-12', ['2027-01-01'])).toBe('2027-01-05');
  });

  it('RN-CORE-21: até o fechamento o período é "parcial"; no dia do fechamento e depois, "fechado"', () => {
    expect(situacaoDoPeriodo('2026-10', '2026-11-03', ['2026-11-02'])).toBe('parcial');
    expect(situacaoDoPeriodo('2026-10', '2026-11-04', ['2026-11-02'])).toBe('fechado');
    expect(periodoFechado('2026-10', '2026-12-01')).toBe(true);
  });

  it('RN-CORE-21: o mês corrente e os futuros são sempre parciais', () => {
    expect(situacaoDoPeriodo('2026-11', '2026-11-15')).toBe('parcial');
    expect(situacaoDoPeriodo('2026-12', '2026-11-15')).toBe('parcial');
  });
});

describe('RN-CORE-26: realizado partido em até ontem × hoje, no fuso do tenant', () => {
  const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS, hoje: '2026-11-10' };
  it('RN-CORE-26: pedido emitido em 09/11 às 23h30 em Manaus (10/11 03h30 UTC) conta em "até ontem" no dia 10', () => {
    const p = pedido({ emitido_em: '2026-11-10T03:30:00Z', total_cents: 5_000 });
    const r = realizadoPartido('pedido', { pedidos: [p] }, o);
    expect(r.venda_cents).toEqual({ ate_ontem: 5_000, hoje: 0 });
  });
  it('RN-CORE-26: pedido emitido hoje (10/11 10h em Manaus) conta em "hoje"; pedido de amanhã não conta', () => {
    const hoje = pedido({ emitido_em: '2026-11-10T14:00:00Z', total_cents: 7_000 });
    const amanha = pedido({ emitido_em: '2026-11-11T14:00:00Z', total_cents: 900 });
    expect(realizadoPartido('pedido', { pedidos: [hoje, amanha] }, o).venda_cents).toEqual({ ate_ontem: 0, hoje: 7_000 });
  });
  it('RN-CORE-26: pedido emitido em 31/10 e aprovado em 02/11 não entra em novembro', () => {
    const p = pedido({ emitido_em: '2026-10-31T20:00:00Z', aprovado_em: '2026-11-02T14:00:00Z' });
    const r = realizadoPartido('pedido', { pedidos: [p] }, o);
    expect(r.venda_cents).toEqual({ ate_ontem: 0, hoje: 0 });
    expect(r.positivacao).toEqual({ ate_ontem: 0, hoje: 0 });
  });
  it('RN-CORE-26: meta de faturamento usa faturado_em', () => {
    const f = [faturamento({ faturado_em: '2026-11-05T15:00:00Z', valor_cents: 4_000 }), faturamento({ faturado_em: '2026-11-10T15:00:00Z', valor_cents: 3_000 })];
    const p = pedido({ emitido_em: '2026-11-10T15:00:00Z', total_cents: 99_000 });
    expect(realizadoPartido('faturamento', { pedidos: [p], faturamentos: f }, o).venda_cents).toEqual({ ate_ontem: 4_000, hoje: 3_000 });
  });
  it('RN-CORE-26: o cliente positivado ontem que comprou de novo hoje não conta em positivacao.hoje; o novo conta', () => {
    const ontem = pedido({ emitido_em: '2026-11-09T14:00:00Z', cliente_id: C1 });
    const hojeC1 = pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1 });
    const hojeC2 = pedido({ emitido_em: '2026-11-10T15:00:00Z', cliente_id: C2 });
    expect(realizadoPartido('pedido', { pedidos: [ontem, hojeC1] }, o).positivacao).toEqual({ ate_ontem: 1, hoje: 0 });
    expect(realizadoPartido('pedido', { pedidos: [ontem, hojeC1, hojeC2] }, o).positivacao).toEqual({ ate_ontem: 1, hoje: 1 });
  });
  it('RN-CORE-26: só o vendedor da meta entra', () => {
    const outro = pedido({ vendedor_id: V2, emitido_em: '2026-11-10T14:00:00Z' });
    expect(realizadoPartido('pedido', { pedidos: [outro] }, o).venda_cents).toEqual({ ate_ontem: 0, hoje: 0 });
  });
});

describe('RN-CORE-20/26: clientes positivados do dia (lista que alimenta indicador_diario.clientes_positivados_ids)', () => {
  const o = { usuario_id: V1, dia: '2026-11-10', fuso: MANAUS };
  it('RN-CORE-20: cliente com dois pedidos no dia entra uma vez; a contagem é o tamanho da lista (CHECK da 0023)', () => {
    const ps = [pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C2 }), pedido({ emitido_em: '2026-11-10T15:00:00Z', cliente_id: C2 }), pedido({ emitido_em: '2026-11-10T16:00:00Z', cliente_id: C1 })];
    expect(positivadosDoDia(ps, o)).toEqual({ clientes_positivados_ids: [C1, C2], clientes_positivados: 2 });
  });
  it('RN-CORE-26: o dia civil é o do fuso do tenant (23h30 em Manaus de 09/11 é 03h30 UTC de 10/11 e fica no dia 09)', () => {
    const p = pedido({ emitido_em: '2026-11-10T03:30:00Z', cliente_id: C1 });
    expect(positivadosDoDia([p], o).clientes_positivados).toBe(0);
    expect(positivadosDoDia([p], { ...o, dia: '2026-11-09' }).clientes_positivados_ids).toEqual([C1]);
  });
  it('RN-CORE-20: só pedido aprovado, do vendedor e com cliente conta; cancelado/aguardando e pedido sem cliente ficam fora', () => {
    const ps = [
      pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1, status: 'cancelado' }),
      pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1, status: 'aguardando' }),
      pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: null }),
      pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1, vendedor_id: V2 }),
    ];
    expect(positivadosDoDia(ps, o)).toEqual({ clientes_positivados_ids: [], clientes_positivados: 0 });
  });
  it('RN-CORE-26: cancelamento que tira o cliente do dia: regravar a lista sem ele zera a contagem do dia', () => {
    const p = pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1 });
    expect(positivadosDoDia([p], o).clientes_positivados).toBe(1);
    expect(positivadosDoDia([{ ...p, status: 'cancelado' }], o)).toEqual({ clientes_positivados_ids: [], clientes_positivados: 0 });
  });
});

describe('RN-CORE-26: positivados de cada dia do mês (T-0073)', () => {
  const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS };
  it('RN-CORE-20: agrupa por dia civil do fuso, cliente repetido no dia conta uma vez e o mês vizinho fica fora', () => {
    const ps = [
      pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1 }),
      pedido({ emitido_em: '2026-11-10T15:00:00Z', cliente_id: C1 }),
      pedido({ emitido_em: '2026-11-11T14:00:00Z', cliente_id: C2 }),
      pedido({ emitido_em: '2026-12-01T10:00:00Z', cliente_id: C2 }),
    ];
    expect(positivadosPorDia(ps, o)).toEqual([
      { dia: '2026-11-10', clientes_positivados_ids: [C1], clientes_positivados: 1 },
      { dia: '2026-11-11', clientes_positivados_ids: [C2], clientes_positivados: 1 },
    ]);
  });
  it('RN-CORE-26: dia já gravado cujo único pedido foi cancelado volta com lista vazia (zera); dia de outro mês gravado é ignorado', () => {
    expect(positivadosPorDia([], { ...o, diasGravados: ['2026-11-10', '2026-10-31'] })).toEqual([{ dia: '2026-11-10', clientes_positivados_ids: [], clientes_positivados: 0 }]);
  });
  it('RN-CORE-26: rodar duas vezes com a mesma fonte dá o mesmo resultado (idempotente)', () => {
    const ps = [pedido({ emitido_em: '2026-11-10T14:00:00Z', cliente_id: C1 })];
    expect(positivadosPorDia(ps, o)).toEqual(positivadosPorDia(ps, o));
  });
});

describe('T-0170 (A-4): itens por pedido do período', () => {
  const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS };
  const nov = (itens: number | undefined, extra: Partial<PedidoDaMeta> = {}) => pedido({ emitido_em: '2026-11-10T14:00:00Z', ...(itens === undefined ? {} : { itens_distintos: itens }), ...extra });
  it('T-0170: média em centésimos sobre os pedidos aprovados do mês (outro vendedor, outro mês e não aprovado ficam fora)', () => {
    const ps = [nov(4), nov(5), nov(9, { vendedor_id: V2 }), nov(9, { status: 'rascunho' }), pedido({ itens_distintos: 9 })];
    expect(itensPorPedidoDoPeriodo(ps, o)).toBe(450);
    expect(itensPorPedidoDoPeriodo([nov(1), nov(1), nov(2)], o)).toBe(133);
  });
  it('T-0170 (A-3): sem pedido no mês, realizado 0', () => {
    expect(itensPorPedidoDoPeriodo([], o)).toBe(0);
  });
  it('T-0170: pedido sem itens_distintos (Vendedor antigo) deixa o indicador sem dado, nunca zero', () => {
    expect(itensPorPedidoDoPeriodo([nov(4), nov(undefined)], o)).toBeNull();
  });
});

describe('RN-CORE-21: competência exata no fuso do tenant e realizado nunca negativo', () => {
  const fat = (extra: object) => faturamento({ valor_cents: 0, devolvido_cents: 2_000, devolucao_avulsa: true, ...extra });
  const mes = (periodo: string, fontes: ReturnType<typeof faturamento>[]) => realizadoPorTipo('faturamento', { faturamentos: fontes }, { usuario_id: V1, periodo, fuso: MANAUS });
  it('RN-CORE-21: borda do fim do mês: faturamento e devolução em 01/10 00:00Z (30/09 20h em Manaus) entram em setembro; 01/10 04:00Z (00h local) entra em outubro', () => {
    const base = faturamento({ valor_cents: 10_000, faturado_em: '2026-09-10T15:00:00Z' });
    const dentro = fat({ faturado_em: '2026-10-01T00:00:00Z' });
    const fora = fat({ faturado_em: '2026-10-01T04:00:00Z' });
    expect(mes('2026-09', [base, dentro])).toBe(8_000);
    expect(mes('2026-09', [base, fora])).toBe(10_000);
    expect(mes('2026-10', [dentro])).toBe(0);
    expect(mes('2026-10', [faturamento({ valor_cents: 5_000, faturado_em: '2026-10-01T04:00:00Z' })])).toBe(5_000);
    expect(mes('2026-09', [faturamento({ valor_cents: 5_000, faturado_em: '2026-10-01T03:59:59Z' })])).toBe(5_000);
  });
  it('RN-CORE-21: borda do início do mês: 01/09 03:59:59Z (31/08 23h59 em Manaus) fica em agosto; 01/09 04:00Z entra em setembro', () => {
    const ago = faturamento({ valor_cents: 3_000, faturado_em: '2026-09-01T03:59:59Z' });
    const set = faturamento({ valor_cents: 4_000, faturado_em: '2026-09-01T04:00:00Z' });
    expect(mes('2026-08', [ago, set])).toBe(3_000);
    expect(mes('2026-09', [ago, set])).toBe(4_000);
  });
  it('RN-CORE-21: limite do Início: devolução maior que as vendas de hoje ou do mês todo nunca deixa realizado negativo e a soma se mantém', () => {
    const o = { usuario_id: V1, periodo: '2026-11', fuso: MANAUS, hoje: '2026-11-10' };
    expect(limitarRealizadoPartido({ ate_ontem: 50_000, hoje: -20_000 })).toEqual({ ate_ontem: 30_000, hoje: 0 });
    expect(limitarRealizadoPartido({ ate_ontem: 50_000, hoje: -90_000 })).toEqual({ ate_ontem: 0, hoje: 0 });
    expect(limitarRealizadoPartido({ ate_ontem: 10, hoje: 5 })).toEqual({ ate_ontem: 10, hoje: 5 });
    const f = [faturamento({ faturado_em: '2026-11-09T14:00:00Z', valor_cents: 50_000 }), fat({ faturado_em: '2026-11-10T14:00:00Z', devolvido_cents: 90_000 })];
    expect(realizadoPartido('faturamento', { faturamentos: f }, o).venda_cents).toEqual({ ate_ontem: 0, hoje: 0 });
  });
});
