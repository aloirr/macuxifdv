/**
 * Push `cliente_foto` (RN-CORE-38; T-0147): carteira, tipo, todo perfil só adiciona (a mais recente vale), perfis de leitura do arquivo e idempotência.
 * Sem banco: o `db` falso responde por trecho de SQL.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ContextoBase, ItemPush } from '@macuxi/platform-sdk';
import { receberFotosPdv } from './foto-pdv-push';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CLIENTE = U(2);
const TIPO = U(3);
const EU = U(9);

interface Cenario {
  perfil?: string;
  carteira?: Set<string> | 'tenant';
  tipo?: { sensivel: boolean; fachada: boolean; ativo: boolean } | null;
  vigente?: boolean;
  ja?: { cliente_id: string; foto_tipo_id: string; enviado_por: string } | null;
}

function montar(c: Cenario = {}) {
  const sqls: string[] = [];
  const registrarArquivo = vi.fn(async () => ({ criado: true }));
  const descartarArquivos = vi.fn(async () => ({ descartados: 0 }));
  const db = {
    query: vi.fn(async (sql: string) => {
      sqls.push(sql);
      if (sql.includes('from core.cliente_foto where id')) return { rows: c.ja ? [c.ja] : [] };
      if (sql.includes('from core.cliente where')) return { rows: [{ '?column?': 1 }] };
      if (sql.includes('from core.foto_tipo')) return { rows: c.tipo === null ? [] : [{ id: TIPO, ...(c.tipo ?? { sensivel: false, fachada: true, ativo: true }) }] };
      if (sql.includes('from core.cliente_foto where cliente_id')) return { rows: c.vigente ? [{ id: U(50), tirada_em: '2026-11-01T10:00:00.000Z', recebida_em: '2026-11-01T10:00:00.000Z', vigente: true }] : [] };
      if (sql.includes('insert into core.cliente_foto')) return { rows: [{ recebida_em: '2026-11-10T15:00:01.000Z' }] };
      return { rows: [] };
    }),
  };
  const ctx = {
    usuario: { id: EU, perfil: c.perfil ?? 'vendedor' },
    carteira: async () => c.carteira ?? new Set([CLIENTE]),
    comTenant: async (fn: (d: unknown, t: unknown) => Promise<unknown>) => fn(db, { registrarArquivo, descartarArquivos }),
  } as unknown as ContextoBase;
  return { ctx, sqls, registrarArquivo, descartarArquivos };
}
const item = (extra: Record<string, unknown> = {}): ItemPush => ({
  id: U(1),
  operacao: 'upsert',
  payload: { id: U(1), cliente_id: CLIENTE, foto_tipo_id: TIPO, arquivo_id: U(4), origem: 'camera', tirada_em: '2026-11-10T15:00:00.000Z', ...extra },
}) as ItemPush;

describe('RN-CORE-38: receber o push cliente_foto', () => {
  it('RN-CORE-38: fachada aceita referencia o arquivo sem restrição de perfil (regra da carteira)', async () => {
    const m = montar();
    expect(await receberFotosPdv(m.ctx, [item()])).toEqual([{ id: U(1), status: 'aceito' }]);
    expect(m.registrarArquivo).toHaveBeenCalledWith(expect.objectContaining({ id: U(4), finalidade: 'pdv', entidade: 'cliente_foto', entidade_id: U(1), cliente_id: CLIENTE, perfis_leitura: null }));
  });
  it('RN-CORE-38: tipo sensível grava admin, analista, gerente e supervisor em perfis_leitura', async () => {
    const m = montar({ tipo: { sensivel: true, fachada: false, ativo: true } });
    await receberFotosPdv(m.ctx, [item()]);
    expect(m.registrarArquivo).toHaveBeenCalledWith(expect.objectContaining({ perfis_leitura: ['admin', 'analista', 'gerente', 'supervisor'] }));
  });
  it('RN-CORE-38: cliente fora da carteira é recusado e nada é gravado', async () => {
    const m = montar({ carteira: new Set() });
    expect(await receberFotosPdv(m.ctx, [item()])).toMatchObject([{ status: 'rejeitado', codigo: 'FORA_DA_CARTEIRA' }]);
    expect(m.registrarArquivo).not.toHaveBeenCalled();
  });
  it('RN-CORE-38: tipo inexistente ou inativo é recusado', async () => {
    const m = montar({ tipo: null });
    expect(await receberFotosPdv(m.ctx, [item()])).toMatchObject([{ status: 'rejeitado', codigo: 'FOTO_TIPO_NAO_ENCONTRADO' }]);
    const n = montar({ tipo: { sensivel: false, fachada: true, ativo: false } });
    expect(await receberFotosPdv(n.ctx, [item()])).toMatchObject([{ status: 'rejeitado', codigo: 'FOTO_TIPO_NAO_ENCONTRADO' }]);
  });
  it('RN-CORE-38: vendedor e supervisor ADICIONAM foto do tipo que já tem (nunca 422); RN-CORE-81: a anterior continua viva, mas deixa de ser a vigente', async () => {
    const v = montar({ vigente: true });
    expect(await receberFotosPdv(v.ctx, [item()])).toEqual([{ id: U(1), status: 'aceito' }]);
    const s = montar({ vigente: true, perfil: 'supervisor' });
    expect(await receberFotosPdv(s.ctx, [item()])).toEqual([{ id: U(1), status: 'aceito' }]);
    // RN-CORE-81: com 1 viva a anterior fica (só deixa de ser a vigente); nada é excluído nem descartado
    expect(s.sqls.some((q) => q.includes('set vigente = false where id'))).toBe(true);
    expect(s.sqls.some((q) => q.includes('set deleted_at'))).toBe(false);
    expect(s.descartarArquivos).not.toHaveBeenCalled();
  });
  it('RN-CORE-38: reenviar o mesmo comando é aceito sem gravar de novo; id de outro dono é recusado', async () => {
    const m = montar({ ja: { cliente_id: CLIENTE, foto_tipo_id: TIPO, enviado_por: EU } });
    expect(await receberFotosPdv(m.ctx, [item()])).toEqual([{ id: U(1), status: 'aceito' }]);
    expect(m.registrarArquivo).not.toHaveBeenCalled();
    const o = montar({ ja: { cliente_id: CLIENTE, foto_tipo_id: TIPO, enviado_por: U(77) } });
    expect(await receberFotosPdv(o.ctx, [item()])).toMatchObject([{ status: 'rejeitado', codigo: 'ID_EM_USO' }]);
  });
  it('RN-CORE-38: o aparelho não remove foto e o id do item tem de conferir com o payload', async () => {
    const m = montar();
    expect(await receberFotosPdv(m.ctx, [{ ...item(), operacao: 'remover' } as ItemPush])).toMatchObject([{ codigo: 'OPERACAO_NAO_SUPORTADA' }]);
    expect(await receberFotosPdv(m.ctx, [item({ id: U(5) })])).toMatchObject([{ codigo: 'PAYLOAD_INVALIDO' }]);
  });
});
