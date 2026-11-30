/**
 * ADR 0078, D5 (defesa no Core): o 23505 no índice global de e-mail não cria nem altera o e-mail, registra só o `external_id`
 * no log e não derruba o consumo. Banco falso: grava as consultas e simula a violação do índice.
 */
import type { ClienteBanco, ContextoConsumo } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { consumidorVendedorDoErp } from './consumidores-erp-vendedor';

const EMAIL_EM_USO = 'dono.do.email@outra-empresa.com.br';

function ambiente(opcoes: { existente?: { id: string; email: string } } = {}) {
  const chamadas: Array<{ sql: string; valores: readonly unknown[] }> = [];
  const avisos: Array<{ obj: unknown; msg: string }> = [];
  const db = {
    query: async (sql: string, valores: readonly unknown[] = []) => {
      chamadas.push({ sql, valores });
      if (/erp_alterado_em::text/.test(sql) && /where external_id = \$1/.test(sql) && opcoes.existente) {
        return { rows: [{ id: opcoes.existente.id, email: opcoes.existente.email, erp_alterado_em: null, desligado_no_bko_em: null }], rowCount: 1 };
      }
      const t = sql.trim();
      const grava = /^insert into core.usuario/.test(t) ? valores[2] : /^update core.usuario set nome/.test(t) ? valores[4] : undefined;
      if (grava === EMAIL_EM_USO) throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'usuario_email_global_uk' });
      return { rows: [], rowCount: 0 };
    },
  } as unknown as ClienteBanco;
  const ctx = {
    db,
    envelope: { evento_id: 'e1' },
    log: { info: () => undefined, error: () => undefined, warn: (obj: unknown, msg: string) => void avisos.push({ obj, msg }) },
  } as unknown as ContextoConsumo;
  return { ctx, chamadas, avisos };
}

const payload = (email: string | null) =>
  ({
    lote_id: '0e500000-0000-4000-8000-000000000001',
    entidade: 'vendedor',
    external_id: 'V-100',
    acao: 'criado',
    hash: 'h',
    ocorrido_em: '2026-11-28T10:00:00Z',
    registro: { external_id: 'V-100', alterado_em: '2026-11-28T10:00:00Z', ativo: true, nome: 'Vera Vendedora', email },
  }) as never;

describe('RN-CORE-32 (D5): e-mail do vendedor do ERP já vivo em outra empresa', () => {
  it('RN-CORE-32: na criação, o 23505 do índice global desfaz só a gravação, cria o vendedor com o e-mail provisório e não derruba o consumo', async () => {
    const { ctx, chamadas, avisos } = ambiente();
    await expect(consumidorVendedorDoErp.executar(payload(EMAIL_EM_USO), ctx)).resolves.toBeUndefined();
    const sqls = chamadas.map((c) => c.sql.trim());
    expect(sqls).toContain('savepoint email_global');
    expect(sqls).toContain('rollback to savepoint email_global');
    const inserts = chamadas.filter((c) => /^insert into core.usuario/.test(c.sql.trim()));
    expect(inserts).toHaveLength(2);
    expect(inserts[0]!.valores[2]).toBe(EMAIL_EM_USO);
    expect(String(inserts[1]!.valores[2])).toMatch(/@sem-email\.invalid$/);
    const aviso = avisos.find((a) => /outra empresa/.test(a.msg));
    expect(aviso?.obj).toEqual({ external_id: 'V-100' });
    expect(JSON.stringify(avisos)).not.toContain(EMAIL_EM_USO);
  });

  it('RN-CORE-32: na atualização, o 23505 não altera o e-mail (nome e ordem do ERP seguem)', async () => {
    const { ctx, chamadas } = ambiente({ existente: { id: 'u-1', email: 'V-100@sem-email.invalid' } });
    await expect(consumidorVendedorDoErp.executar(payload(EMAIL_EM_USO), ctx)).resolves.toBeUndefined();
    const updates = chamadas.filter((c) => /^update core.usuario set nome/.test(c.sql.trim()));
    expect(updates).toHaveLength(2);
    expect(updates[1]!.valores[4]).toBeNull();
  });

  it('RN-CORE-32: qualquer outro erro do banco continua subindo (só o índice global é tolerado)', async () => {
    const { ctx } = ambiente();
    const q = ctx.db.query.bind(ctx.db);
    (ctx.db as { query: unknown }).query = async (sql: string, v: readonly unknown[]) => {
      if (/^insert into core.usuario/.test(sql.trim())) throw Object.assign(new Error('outra'), { code: '23505', constraint: 'usuario_external_uk' });
      return q(sql, v);
    };
    await expect(consumidorVendedorDoErp.executar(payload('novo@x.com'), ctx)).rejects.toThrow('outra');
  });
});
