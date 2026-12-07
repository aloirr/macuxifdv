import type { ClienteBanco, ContextoConsulta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { CONSULTA_FORMAS_PAGAMENTO, FormasPagamentoSaidaSchema } from '../contracts';
import manifest from '../manifest';
import { apiVendedor } from './index';
import { consultaFormasPagamento } from './formas-pagamento';

const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';

describe('FDV-02 / RN-VEN-24: consultaFormasPagamento (unitário)', () => {
  it('está registrada em manifest.ofereceConsultas e em apiVendedor.consultas', () => {
    expect(manifest.ofereceConsultas).toContain(CONSULTA_FORMAS_PAGAMENTO.nome);
    expect(apiVendedor.consultas?.some((c) => c.consulta.nome === CONSULTA_FORMAS_PAGAMENTO.nome)).toBe(true);
  });

  it('consulta vendedor.forma_pagamento filtrando por tenant_id e deleted_at IS NULL e devolve id, external_id, codigo, nome e ativo', async () => {
    const chamadas: Array<{ sql: string; params: unknown[] }> = [];
    const linhas = [
      { id: ID_1, external_id: null, codigo: 'AVISTA', nome: 'À vista', ativo: true },
      { id: ID_2, external_id: 'FP-BOL', codigo: 'BOLETO', nome: 'Boleto', ativo: false },
    ];
    const db = {
      async query(sql: string, params: unknown[] = []) {
        chamadas.push({ sql, params });
        return { rows: linhas };
      },
    } as unknown as ClienteBanco;
    const ctx = {
      db,
      usuario: { id: 'u1', perfil: 'admin', tenant_id: TENANT_A },
    } as unknown as ContextoConsulta;

    const r = FormasPagamentoSaidaSchema.parse(await consultaFormasPagamento.executar({}, ctx));
    expect(r.formas).toEqual(linhas);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.sql).toMatch(/from vendedor\.forma_pagamento/i);
    expect(chamadas[0]!.sql).toMatch(/tenant_id\s*=\s*\$1/i);
    expect(chamadas[0]!.sql).toMatch(/deleted_at\s+is\s+null/i);
    expect(chamadas[0]!.params).toEqual([TENANT_A]);
  });
});
