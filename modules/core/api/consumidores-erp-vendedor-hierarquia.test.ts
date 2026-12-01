/**
 * T-0214 (ADR 0081 §5.5; RN-CORE-83, RN-CORE-84, RN-CORE-85): o vendedor novo da carga do ERP nasce sem acesso e a hierarquia vinda do
 * ERP (supervisor e gerente, opcionais) grava o superior e publica `core.usuario.hierarquia_alterada@1`. Banco falso por trecho do SQL.
 */
import type { ClienteBanco, ContextoConsumo } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { consumidorVendedorDoErp } from './consumidores-erp-vendedor';

const V = '0b000000-0000-4000-8000-000000000001';
const S = '0b000000-0000-4000-8000-000000000002';
const G = '0b000000-0000-4000-8000-000000000003';

function ambiente(opcoes: { vendedorExiste?: boolean; superiorAtual?: string | null; acessa?: boolean } = {}) {
  const chamadas: Array<{ sql: string; valores: readonly unknown[] }> = [];
  const eventos: Array<{ nome: string; payload: Record<string, unknown> }> = [];
  const superior = { v: opcoes.superiorAtual ?? null, s: null as string | null };
  const db = {
    query: async (sql: string, valores: readonly unknown[] = []) => {
      chamadas.push({ sql, valores });
      const t = sql.trim();
      if (/erp_alterado_em::text/.test(t) && /where external_id = \$1/.test(t) && opcoes.vendedorExiste) return { rows: [{ id: V, email: 'v@x.com', erp_alterado_em: null, desligado_no_bko_em: null }], rowCount: 1 };
      if (/^select id from core.usuario where external_id = \$1/.test(t)) return { rows: [{ id: V }], rowCount: 1 };
      if (/select u.id, h.cargo, u.superior_id, u.ativo, u.acessa_sistema/.test(t))
        return {
          rows: [
            { id: V, cargo: 'vendedor', superior_id: superior.v, ativo: true, acessa_sistema: opcoes.acessa ?? false },
            { id: S, cargo: 'supervisor', superior_id: superior.s, ativo: true, acessa_sistema: true },
            { id: G, cargo: 'gerente', superior_id: null, ativo: true, acessa_sistema: true },
          ],
          rowCount: 3,
        };
      if (/select id, external_id from core.usuario where external_id is not null/.test(t))
        return { rows: [{ id: V, external_id: 'V-100' }, { id: S, external_id: 'S-1' }, { id: G, external_id: 'G-1' }], rowCount: 3 };
      if (/^update core.usuario set superior_id = \$2 where id = \$1 and superior_id is null/.test(t)) superior.s = valores[1] as string;
      else if (/^update core.usuario set superior_id = \$2 where id = \$1/.test(t)) superior.v = valores[1] as string | null;
      return { rows: [], rowCount: 0 };
    },
  } as unknown as ClienteBanco;
  const avisos: Array<{ obj: unknown; msg: string }> = [];
  const ctx = {
    db,
    envelope: { evento_id: 'e1' },
    log: { info: () => undefined, error: () => undefined, warn: (obj: unknown, msg: string) => void avisos.push({ obj, msg }) },
    publicar: async (def: { nome: string }, payload: Record<string, unknown>) => void eventos.push({ nome: def.nome, payload }),
  } as unknown as ContextoConsumo;
  return { ctx, chamadas, eventos, avisos };
}

const payload = (extra: Record<string, unknown>) =>
  ({
    lote_id: '0e500000-0000-4000-8000-000000000001',
    entidade: 'vendedor',
    external_id: 'V-100',
    acao: 'criado',
    hash: 'h',
    ocorrido_em: '2026-11-30T10:00:00Z',
    registro: { external_id: 'V-100', alterado_em: '2026-11-30T10:00:00Z', ativo: true, nome: 'Vera Vendedora', email: 'vera@exemplo.com.br', ...extra },
  }) as never;

describe('RN-CORE-85: o vendedor novo da carga do ERP nasce sem acesso', () => {
  it('RN-CORE-85: o insert grava acessa_sistema = false; vendedor que já existe não tem o acesso mexido pela carga', async () => {
    const novo = ambiente();
    await consumidorVendedorDoErp.executar(payload({}), novo.ctx);
    const insert = novo.chamadas.find((c) => /^insert into core.usuario/.test(c.sql.trim()))!;
    expect(insert.sql).toMatch(/acessa_sistema\)/);
    expect(insert.sql).toMatch(/\$4::timestamptz, false\)/);
    const existente = ambiente({ vendedorExiste: true });
    await consumidorVendedorDoErp.executar(payload({ acao: 'atualizado' }), existente.ctx);
    expect(existente.chamadas.some((c) => /acessa_sistema\s*=/.test(c.sql))).toBe(false);
    // caso 11: o reenvio cai no `do update` do mesmo insert, que não escreve a coluna (só a criação grava false)
    const doUpdate = insert.sql.slice(insert.sql.indexOf('do update set'));
    expect(doUpdate).not.toMatch(/acessa_sistema/);
  });
});

describe('RN-CORE-83/84: hierarquia vinda do ERP', () => {
  it('RN-CORE-83: supervisor_external_id grava o superior do vendedor e publica hierarquia_alterada com origem erp', async () => {
    const a = ambiente({ vendedorExiste: true });
    await consumidorVendedorDoErp.executar(payload({ acao: 'atualizado', supervisor_external_id: 'S-1' }), a.ctx);
    expect(a.chamadas.find((c) => /^update core.usuario set superior_id = \$2 where id = \$1$/.test(c.sql.trim()))?.valores).toEqual([V, S]);
    const ev = a.eventos.filter((e) => e.nome === 'core.usuario.hierarquia_alterada@1');
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toMatchObject({ usuario_id: V, superior_id: S, superior_anterior_id: null, origem: 'erp' });
  });

  it('RN-CORE-84: o gerente do ERP completa o supervisor sem superior; o herdado do vendedor passa a ser o gerente', async () => {
    const a = ambiente({ vendedorExiste: true });
    await consumidorVendedorDoErp.executar(payload({ acao: 'atualizado', supervisor_external_id: 'S-1', gerente_external_id: 'G-1' }), a.ctx);
    expect(a.chamadas.find((c) => /superior_id is null/.test(c.sql))?.valores).toEqual([S, G]);
    expect(a.eventos.filter((e) => e.nome === 'core.usuario.hierarquia_alterada@1').length).toBeGreaterThanOrEqual(1);
  });

  it('RN-CORE-83: código desconhecido não altera nada, avisa no log da linha (só o código do ERP) e não publica', async () => {
    const a = ambiente({ vendedorExiste: true });
    await consumidorVendedorDoErp.executar(payload({ acao: 'atualizado', supervisor_external_id: 'NAO-EXISTE' }), a.ctx);
    expect(a.chamadas.some((c) => /^update core.usuario set superior_id/.test(c.sql.trim()))).toBe(false);
    expect(a.eventos).toHaveLength(0);
    expect(a.avisos.find((x) => /vínculo não alterado/.test(x.msg))?.obj).toEqual({ external_id: 'V-100', aviso: 'referencia_fraca_ausente' });
  });

  it('RN-CORE-83: sem os dois campos (payload antigo do v1) o consumidor não lê a hierarquia nem grava superior', async () => {
    const a = ambiente({ vendedorExiste: true });
    await consumidorVendedorDoErp.executar(payload({ acao: 'atualizado' }), a.ctx);
    expect(a.chamadas.some((c) => /superior_id/.test(c.sql))).toBe(false);
  });
});
