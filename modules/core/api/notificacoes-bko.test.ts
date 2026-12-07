/**
 * Sino do BKO (T-0217, RN-CORE-93 a RN-CORE-96) sem banco: banco falso que registra o SQL. O comportamento sobre dados reais (RLS,
 * lido por usuário, recusa do ERP fora do sino) está em `notificacoes-bko.db.test.ts`.
 */
import { ErroHttpModulo, ErroNaoEncontrado, type ClienteBanco, type ContextoRota } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { rotasDeNotificacoesBko } from './notificacoes-bko';

const U1 = '0e217000-0000-4000-8000-000000000001';
const T1 = '0e217000-0000-4000-8000-0000000000a1';
const id = (n: number) => `0e217000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, publicado_em: string, lida = false) => ({ id: id(n), tipo: 'aviso', titulo: `T${n}`, texto: '', link: null, publicado_em, lida });

function ctxDe(rows: unknown[], extra: { n?: string; vivo?: boolean; erro?: unknown; rowCount?: number } = {}) {
  const sqls: Array<{ sql: string; valores: readonly unknown[] }> = [];
  const db = {
    query: async (sql: string, valores: readonly unknown[] = []) => {
      sqls.push({ sql, valores });
      if (extra.erro) throw extra.erro;
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: extra.n ?? '0' }], rowCount: 1 };
      if (/select tenant_id from core\.comunicado where id/.test(sql)) return extra.vivo === false ? { rows: [], rowCount: 0 } : { rows: [{ tenant_id: T1 }], rowCount: 1 };
      if (/^\s*insert/.test(sql)) return { rows: [], rowCount: extra.rowCount ?? 1 };
      return { rows, rowCount: rows.length };
    },
  } as unknown as ClienteBanco;
  const ctx = { usuario: { id: U1, tenant_id: T1, perfil: 'admin' }, comTenant: async (fn: (db: ClienteBanco) => unknown) => fn(db) } as unknown as ContextoRota;
  return { ctx, sqls };
}
const rota = (metodo: string, caminho: string) => rotasDeNotificacoesBko.find((r) => r.metodo === metodo && r.caminho === caminho)!;
const rodar = (r: ReturnType<typeof rota>, ctx: ContextoRota, extra: Record<string, unknown> = {}) => r.executar({ ...ctx, query: {}, params: {}, corpo: {}, ...extra } as never);

describe('rotas do sino do BKO (RN-CORE-93 a RN-CORE-96)', () => {
  it('as três rotas são do BKO, com a ação notificacao.ler, sem carteira, sem cache e aceitam super_admin', () => {
    expect(rotasDeNotificacoesBko).toHaveLength(3);
    for (const r of rotasDeNotificacoesBko) expect(r).toMatchObject({ superficie: 'bko', acao: 'notificacao.ler', carteira: 'nao_se_aplica', semCache: true, superAdmin: 'aceita' });
  });

  it('super_admin: retorna lista vazia / nao_lidas 0 e não tenta INSERT em core.comunicado_leitura', async () => {
    const { ctx, sqls } = ctxDe([item(1, '2026-11-25T10:00:00.000000Z')], { n: '5' });
    const ctxSa = { ...ctx, superAdmin: { id: '0e217000-0000-4000-8000-0000000000ff', sessao_id: '0e217000-0000-4000-8000-0000000000fe' } } as unknown as ContextoRota;

    expect(await rodar(rota('GET', 'notificacoes/bko'), ctxSa, { query: { limite: 20 } })).toEqual({
      itens: [],
      nao_lidas: 0,
      proximo_cursor: null,
    });
    expect(await rodar(rota('POST', 'notificacoes/bko/lidas'), ctxSa)).toEqual({ marcadas: 0, nao_lidas: 0 });
    expect(await rodar(rota('POST', 'notificacoes/bko/:id/lida'), ctxSa, { params: { id: id(1) } })).toEqual({
      id: id(1),
      lida: true,
    });
    expect(sqls).toEqual([]);
  });

  it('RN-CORE-93: a página usa o limite + 1, entrega o limite e devolve o cursor <publicado_em>~<id> e as não lidas de todas as páginas', async () => {
    const { ctx, sqls } = ctxDe([item(3, '2026-11-25T10:00:00.000000Z'), item(2, '2026-11-24T10:00:00.000000Z'), item(1, '2026-11-23T10:00:00.000000Z', true)], { n: '7' });
    const r = (await rodar(rota('GET', 'notificacoes/bko'), ctx, { query: { limite: 2 } })) as { itens: unknown[]; nao_lidas: number; proximo_cursor: string | null };
    expect(r.itens).toHaveLength(2);
    expect(r.nao_lidas).toBe(7);
    expect(r.proximo_cursor).toBe(`2026-11-24T10:00:00.000000Z~${id(2)}`);
    expect(sqls[0]!.valores).toEqual([U1, null, null, 3]);
  });

  it('RN-CORE-93: com o cursor, a consulta recebe a hora e o id; sem linha a mais não há próximo cursor', async () => {
    const { ctx, sqls } = ctxDe([item(1, '2026-11-23T10:00:00.000000Z')]);
    const cursor = `2026-11-24T10:00:00.000000Z~${id(2)}`;
    const r = (await rodar(rota('GET', 'notificacoes/bko'), ctx, { query: { cursor, limite: 20 } })) as { proximo_cursor: string | null };
    expect(r.proximo_cursor).toBeNull();
    expect(sqls[0]!.valores).toEqual([U1, '2026-11-24T10:00:00.000000Z', id(2), 21]);
  });

  it('RN-CORE-96: o sino lê só core.comunicado, nunca core.notificacao (recusa do ERP fica de fora)', async () => {
    const { ctx, sqls } = ctxDe([]);
    await rodar(rota('GET', 'notificacoes/bko'), ctx, { query: { limite: 20 } });
    await rodar(rota('POST', 'notificacoes/bko/lidas'), ctx);
    for (const s of sqls) expect(s.sql).not.toMatch(/core\.notificacao\b/);
  });

  it('RN-CORE-94: marcar todas grava só as publicadas desde a criação do usuário e devolve a contagem', async () => {
    const { ctx, sqls } = ctxDe([], { rowCount: 4 });
    expect(await rodar(rota('POST', 'notificacoes/bko/lidas'), ctx)).toEqual({ marcadas: 4, nao_lidas: 0 });
    expect(sqls[0]!.sql).toMatch(/c\.publicado_em >= u\.created_at/);
    expect(sqls[0]!.sql).toMatch(/on conflict do nothing/);
    expect(sqls[0]!.valores).toEqual([U1]);
  });

  it('RN-CORE-94: marcar uma lê o id vivo e grava a leitura do usuário da sessão, idempotente', async () => {
    const { ctx, sqls } = ctxDe([]);
    expect(await rodar(rota('POST', 'notificacoes/bko/:id/lida'), ctx, { params: { id: id(5) } })).toEqual({ id: id(5), lida: true });
    expect(sqls[1]!.sql).toMatch(/on conflict do nothing/);
    expect(sqls[1]!.valores).toEqual([T1, U1, id(5)]);
  });

  it('RN-CORE-93: id de outra empresa, retirado ou inexistente é 404 NOTIFICACAO_NAO_ENCONTRADA', async () => {
    const { ctx } = ctxDe([], { vivo: false });
    await expect(rodar(rota('POST', 'notificacoes/bko/:id/lida'), ctx, { params: { id: id(9) } })).rejects.toBeInstanceOf(ErroNaoEncontrado);
    await expect(rodar(rota('POST', 'notificacoes/bko/:id/lida'), ctx, { params: { id: id(9) } })).rejects.toMatchObject({ codigo: 'NOTIFICACAO_NAO_ENCONTRADA' });
  });

  it('sem a tabela (migração 0117 ainda não aplicada) responde 503 NOTIFICACOES_INDISPONIVEIS', async () => {
    const { ctx } = ctxDe([], { erro: Object.assign(new Error('relation does not exist'), { code: '42P01' }) });
    const e = await rodar(rota('GET', 'notificacoes/bko'), ctx, { query: { limite: 20 } }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErroHttpModulo);
    expect(e).toMatchObject({ status: 503, codigo: 'NOTIFICACOES_INDISPONIVEIS' });
  });
});
