import { describe, expect, it } from 'vitest';
import { sqlPrazoPagamento } from './sync';
import { rotaListarFormasEPrazos, rotaListarFormasEPrazosParaPedido } from './formas-pagamento';

describe('RN-VEN-46 / RN-VEN-48: o percentual e o valor mínimo do prazo chegam ao BKO e ao aparelho como número', () => {
  it('o sync de prazos devolve percentual_ajuste convertido de numeric (string do pg) para float com 2 casas', () => {
    const { sql } = sqlPrazoPagamento({ ate: '2026-11-15T00:00:00.000Z', desde: null, limite: 10 } as never);
    expect(sql).toContain('round(percentual_ajuste, 2)::float8 as percentual_ajuste');
  });
  it('a listagem do BKO devolve percentual_ajuste e valor_minimo_cents convertidos no SQL', async () => {
    const consultas: string[] = [];
    const ctx = { comTenant: async (f: (db: unknown) => unknown) => f({ query: async (s: string) => (consultas.push(s), { rows: [] }) }) };
    await rotaListarFormasEPrazos.executar(ctx as never);
    const sqlPrazo = consultas.find((s) => s.includes('prazo_pagamento'));
    expect(sqlPrazo).toContain('round(percentual_ajuste, 2)::float8 as percentual_ajuste');
    expect(sqlPrazo).toContain('coalesce(valor_minimo_cents, 0)::float8 as valor_minimo_cents');
  });
  it('GET /v1/vendedor/pedidos/formas-pagamento permite leitura a perfis com pedido.criar sem abrir escrita', async () => {
    expect(rotaListarFormasEPrazosParaPedido.metodo).toBe('GET');
    expect(rotaListarFormasEPrazosParaPedido.caminho).toBe('pedidos/formas-pagamento');
    expect(rotaListarFormasEPrazosParaPedido.acao).toBe('pedido.criar');
    const consultas: string[] = [];
    const ctx = { comTenant: async (f: (db: unknown) => unknown) => f({ query: async (s: string) => (consultas.push(s), { rows: [] }) }) };
    await rotaListarFormasEPrazosParaPedido.executar(ctx as never);
    const sqlPrazo = consultas.find((s) => s.includes('prazo_pagamento'));
    expect(sqlPrazo).toContain('coalesce(valor_minimo_cents, 0)::float8 as valor_minimo_cents');
    expect(sqlPrazo).toContain('ativo = true');
  });
});
