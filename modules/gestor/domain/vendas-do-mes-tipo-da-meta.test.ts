import { describe, expect, it } from 'vitest';
import { baseDaLista, faturadoLiquido, tipoDaMetaDeVenda } from './apuracao';
import { CLIENTE_A, CLIENTE_B, meta, pedidoCriado, statusAlterado, u, VENDEDOR } from './fixtures';
import { painelDoMes, vendasDoPeriodo } from './painel';
import { aplicarEventos, estadoInicial, type EventoRecebido, type FatoFaturamento } from './projecao';

const montar = (eventos: EventoRecebido[], fat: FatoFaturamento[] = []) => ({ ...aplicarEventos(estadoInicial(), eventos).estado, faturamentos_da_meta: fat });
const ap = (n: number, total: number, cliente: string, em: string): EventoRecebido[] => [
  pedidoCriado({ pedido: u(1000 + n), vendedor: VENDEDOR, total, em, cliente }),
  statusAlterado({ pedido: u(1000 + n), vendedor: VENDEDOR, para: 'aprovado', em }),
];
const nota = (valor: number, em: string, cliente: string | null = CLIENTE_A, extra: Partial<FatoFaturamento> = {}): FatoFaturamento => ({ vendedor_id: VENDEDOR, cliente_id: cliente, faturado_em: em, valor_cents: valor, cancelado_cents: null, devolvido_cents: null, ...extra });
const PEDIDOS = [...ap(1, 10_000, CLIENTE_A, '2026-11-03T15:00:00Z'), ...ap(2, 5_000, CLIENTE_B, '2026-11-04T15:00:00Z')];
const NOTAS = [nota(4_000, '2026-11-10T15:00:00Z'), nota(3_000, '2026-11-12T15:00:00Z', CLIENTE_B, { devolvido_cents: 500 })];
const metaFat = meta(VENDEDOR, '2026-11', 100_000, '2026-11-01T10:00:00Z', undefined, 'faturamento');

describe('RN-CORE-21: a base das vendas vem do tipo da meta de venda da pessoa', () => {
  it('RN-CORE-21: sem meta, ou com meta de pedido, vale pedido aprovado na emissão', () => {
    const s = montar(PEDIDOS, NOTAS);
    expect(tipoDaMetaDeVenda(s, VENDEDOR, '2026-11')).toBeNull();
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-30').vendas_cents).toBe(15_000);
    const p = montar([...PEDIDOS, meta(VENDEDOR, '2026-11', 100_000, '2026-11-01T10:00:00Z', undefined, 'pedido')], NOTAS);
    expect(vendasDoPeriodo(p, VENDEDOR, '2026-11-01', '2026-11-30').vendas_cents).toBe(15_000);
  });

  it('RN-CORE-21: meta de faturamento apura só o faturado na data do faturamento, líquido de cancelamento e devolução (parcial soma só a nota)', () => {
    const s = montar([...PEDIDOS, metaFat], NOTAS);
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-30').vendas_cents).toBe(6_500);
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-11', '2026-11-30').vendas_cents).toBe(2_500);
    expect(painelDoMes(s, VENDEDOR, '2026-11-20').atingimento_pct).toBe(6.5);
  });

  it('RN-CORE-21: devolução avulsa (valor 0 e devolvido na competência) abate; o total nunca fica abaixo de zero', () => {
    expect(faturadoLiquido([nota(4_000, '2026-11-10T15:00:00Z'), nota(0, '2026-11-11T15:00:00Z', null, { devolvido_cents: 1_000 })], VENDEDOR, () => true)).toEqual({ valor_cents: 3_000, notas: 1 });
    expect(faturadoLiquido([nota(0, '2026-11-11T15:00:00Z', null, { devolvido_cents: 1_000 })], VENDEDOR, () => true).valor_cents).toBe(0);
  });

  it('RN-CORE-21: o divisor do Ticket médio não conta a nota de pedido cancelado (valor − cancelado = 0) nem a devolução avulsa', () => {
    const fatos = [nota(30_000, '2026-11-10T15:00:00Z'), nota(10_000, '2026-11-11T15:00:00Z', null, { cancelado_cents: 10_000 }), nota(0, '2026-11-12T15:00:00Z', null, { devolvido_cents: 1_000 })];
    expect(faturadoLiquido(fatos, VENDEDOR, () => true).notas).toBe(1);
  });

  it('RN-CORE-21: meta de faturamento sem nota (consulta indisponível) apura 0, sem cair em pedido aprovado', () => {
    const s = montar([...PEDIDOS, metaFat]);
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-30').vendas_cents).toBe(0);
  });

  it('RN-CORE-20: positivados contam SEMPRE por pedido aprovado emitido no período, qualquer que seja o tipo da meta', () => {
    const s = montar([...PEDIDOS, metaFat], [nota(4_000, '2026-11-10T15:00:00Z')]);
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-30').clientes_positivados).toBe(2);
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-03').clientes_positivados).toBe(1);
  });

  it('RN-CORE-20/21: com meta de faturamento, Pedidos e Vendas do dia seguem por pedido aprovado; só vendas do mês e Ticket médio seguem as notas (ticket = faturado ÷ notas)', () => {
    const s = montar([...PEDIDOS, metaFat], NOTAS);
    const mes = vendasDoPeriodo(s, VENDEDOR, '2026-11-01', '2026-11-30');
    expect(mes).toMatchObject({ vendas_cents: 6_500, pedidos: 2, ticket_medio_cents: 3_250 });
    const dia = vendasDoPeriodo(s, VENDEDOR, '2026-11-03', '2026-11-03', {}, true);
    expect(dia).toMatchObject({ vendas_cents: 10_000, pedidos: 1 });
    expect(vendasDoPeriodo(s, VENDEDOR, '2026-11-10', '2026-11-10')).toMatchObject({ vendas_cents: 4_000, pedidos: 0 });
  });

  it('RN-CORE-21: o rótulo da base é pela meta de cada pessoa quando a lista mistura tipos (misto)', () => {
    const s = montar([metaFat, meta(u(101), '2026-11', 1, '2026-11-01T10:00:00Z', undefined, 'pedido')]);
    expect(baseDaLista(s, [VENDEDOR], '2026-11')).toBe('faturado');
    expect(baseDaLista(s, [u(101), u(102)], '2026-11')).toBe('aprovado');
    expect(baseDaLista(s, [VENDEDOR, u(102)], '2026-11')).toBe('faturado'); // quem não tem meta de venda fica fora do rótulo (mesmo critério do BKO Indicadores)
    expect(baseDaLista(s, [VENDEDOR, u(101)], '2026-11')).toBe('misto');
    expect(baseDaLista(s, [], '2026-11')).toBe('aprovado');
  });
});
