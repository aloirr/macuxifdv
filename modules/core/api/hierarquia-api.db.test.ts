/**
 * T-0214 × Postgres real (fixture dois-tenants, papel macuxi_app, RLS; precisa das migrações 0116 e 0117): carteira com histórico,
 * "Acessa o sistema" e Empresa › Dados cadastrais. Prova o isolamento entre os tenants (usuário, cliente e histórico do outro tenant
 * nunca aparecem nem se movem), o reenvio idempotente e o histórico imutável. Pula sem Postgres e antes da migração 0116.
 */
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { AcessoBanco, RotaModulo, UsuarioAutenticado } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { perfisDeFabrica } from '../domain';
import { carteiraDoUsuario } from './carteira';
import { rotasDeCarteiraMovimentos } from './carteira-movimentos';
import { rotasDeUsuarioAcesso } from './usuario-acesso';
import { usuariosVisiveisDoUsuario } from './usuarios-visiveis';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const OPERACAO = '22222222-2222-4222-8222-222222222222';

describe.skipIf(semBanco())('Core T-0214 × Postgres: carteira com histórico, acesso e empresa', () => {
  let pool: pg.Pool;
  let acesso: AcessoBanco;
  let migrado = false;
  const usuario = (id: string, perfil: UsuarioAutenticado['perfil'], tenant = A.tenantId): UsuarioAutenticado => ({ id, tenant_id: tenant, perfil });
  const adminA = usuario(A.usuarios.admin, 'admin');
  const adminB = usuario(B.usuarios.admin, 'admin', B.tenantId);
  const todas: readonly RotaModulo[] = [...rotasDeCarteiraMovimentos, ...rotasDeUsuarioAcesso];
  const chamar = (metodo: string, caminho: string, u: UsuarioAutenticado, extra: { corpo?: unknown; query?: unknown; params?: unknown } = {}) => {
    const r = todas.find((x) => x.metodo === metodo && x.caminho === caminho)!;
    const ctx = {
      usuario: { ...u, perfis: perfisDeFabrica(u.perfil) },
      requestId: 'req-t0214',
      agora: () => new Date(),
      fuso: () => 'America/Manaus',
      comTenant: (fn: (db: pg.ClientBase, tx: unknown) => Promise<unknown>) => comTenant(pool, u.tenant_id, (c) => fn(c, { publicar: async () => ({}) })),
      carteira: () => carteiraDoUsuario(u, acesso),
      usuariosVisiveis: () => usuariosVisiveisDoUsuario(u, acesso),
      corpo: r.corpo ? r.corpo.parse(extra.corpo ?? {}) : {},
      query: r.query ? r.query.parse(extra.query ?? {}) : {},
      params: r.params ? r.params.parse(extra.params ?? {}) : {},
    };
    return r.executar(ctx as never) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    acesso = { comTenant: (t: string, fn: (db: pg.ClientBase) => Promise<unknown>) => comTenant(pool, t, fn) } as unknown as AcessoBanco;
    const r = await pool.query("select to_regclass('core.carteira_movimento') is not null as ok");
    migrado = r.rows[0]?.ok === true;
  });
  afterAll(async () => {
    await pool.end();
  });

  it('RN-CORE-86 e RN-CORE-87: transferir grava os movimentos, o reenvio devolve o mesmo resultado sem gravar de novo e o outro tenant não vê nada', async (ctx) => {
    if (!migrado) return ctx.skip();
    const corpo = { id: OPERACAO, tipo: 'transferir', papel: 'vendedor', de_usuario_id: A.usuarios.vendedor1, para_usuario_id: A.usuarios.vendedor2, clientes: { todos: true }, motivo: 'Teste T-0214' };
    const previa = await chamar('POST', 'carteira/movimentos/previa', adminA, { corpo });
    expect(previa.afetados).toBe(2); // c1 e c3 (a carteira da fixture do vendedor 1)
    const antes = await comTenant(pool, A.tenantId, async (c) => Number((await c.query('select count(*) as n from core.carteira_movimento where operacao_id = $1', [OPERACAO])).rows[0].n));
    expect(antes).toBe(0); // a prévia não grava
    const r1 = await chamar('POST', 'carteira/movimentos', adminA, { corpo });
    const r2 = await chamar('POST', 'carteira/movimentos', adminA, { corpo });
    expect(r2).toEqual(r1);
    const movimentos = await comTenant(pool, A.tenantId, async (c) => (await c.query('select efeito, usuario_id, autor_id from core.carteira_movimento where operacao_id = $1 order by efeito, usuario_id', [OPERACAO])).rows);
    expect(movimentos).toHaveLength(r1.afetados * 2);
    expect(movimentos.every((m: { autor_id: string }) => m.autor_id === A.usuarios.admin)).toBe(true);
    const historico = await chamar('GET', 'carteira/movimentos', adminA, { query: { usuario_id: A.usuarios.vendedor2 } });
    expect(historico.itens.length).toBeGreaterThanOrEqual(r1.afetados);
    // isolamento: o admin do tenant B não vê o histórico do A e não consegue operar com usuários do A
    expect((await chamar('GET', 'carteira/movimentos', adminB)).itens.filter((i: { operacao_id: string }) => i.operacao_id === OPERACAO)).toHaveLength(0);
    await expect(chamar('POST', 'carteira/movimentos', adminB, { corpo: { ...corpo, id: '33333333-3333-4333-8333-333333333333' } })).rejects.toMatchObject({ detalhes: expect.objectContaining({ erro: 'USUARIO_INVALIDO' }) });
  });

  it('RN-CORE-87: o histórico é imutável para a aplicação (sem update nem delete)', async (ctx) => {
    if (!migrado) return ctx.skip();
    await expect(comTenant(pool, A.tenantId, (c) => c.query('update core.carteira_movimento set motivo = $1', ['x']))).rejects.toThrow(/permission denied/i);
    await expect(comTenant(pool, A.tenantId, (c) => c.query('delete from core.carteira_movimento'))).rejects.toThrow(/permission denied/i);
  });

  it('RN-CORE-85: o acesso de usuário de outro tenant é 404 (RLS) e o do próprio tenant liga e desliga', async (ctx) => {
    if (!migrado) return ctx.skip();
    await expect(chamar('PUT', 'usuarios/:id/acesso', adminB, { params: { id: A.usuarios.vendedor2 }, corpo: { acessa_sistema: false } })).rejects.toMatchObject({ status: 404 });
    const off = await chamar('PUT', 'usuarios/:id/acesso', adminA, { params: { id: A.usuarios.vendedor2 }, corpo: { acessa_sistema: false } });
    expect(off).toEqual({ id: A.usuarios.vendedor2, acessa_sistema: false, sessoes_revogadas: true });
    const de = await comTenant(pool, A.tenantId, async (c) => (await c.query('select acessa_sistema from core.usuario where id = $1', [A.usuarios.vendedor2])).rows[0].acessa_sistema);
    expect(de).toBe(false);
    const on = await chamar('PUT', 'usuarios/:id/acesso', adminA, { params: { id: A.usuarios.vendedor2 }, corpo: { acessa_sistema: true } });
    expect(on.acessa_sistema).toBe(true);
  });

  it('RN-CORE-83: superiores possíveis do vendedor só trazem supervisores do próprio tenant', async (ctx) => {
    if (!migrado) return ctx.skip();
    const a = await chamar('GET', 'usuarios/superiores-possiveis', adminA, { query: { cargo: 'vendedor' } });
    expect(a.itens.length).toBeGreaterThan(0);
    expect(a.itens.every((i: { cargo: string }) => i.cargo === 'supervisor' || i.cargo === 'gerente')).toBe(true);
    const b = await chamar('GET', 'usuarios/superiores-possiveis', adminB, { query: { cargo: 'vendedor' } });
    const idsA = new Set<string>(a.itens.map((i: { id: string }) => i.id));
    expect(b.itens.some((i: { id: string }) => idsA.has(i.id))).toBe(false);
  });
});
