/**
 * RN-CORE-82 × Postgres (ADR 0079; T-0211; migração 0113): o SQL do repositório da sessão do BKO. O login com `app: 'web'` grava
 * `canal = 'web'`, `iniciada_em` e `ultimo_uso_em`; o `autenticar` marca o uso só com `x-macuxi-uso: 1` e passado 1 min, encerra a
 * família com 61 min sem uso e no teto de 12 h; o refresh copia início e último uso e não conta como uso; o app (canal `app`) não
 * ganha nada. Cada teste usa a sessão que ele mesmo abriu (família própria) e confere pela linha do banco.
 */
import { comTenant } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { CABECALHO_USO, ErroHttpModulo, type AcessoBanco, type ClienteBanco } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODIGOS_AUTH, LoginSenhaRequestSchema } from '../contracts';
import { contextoPublico, SEGREDO } from './apoio-teste';
import { criarAutenticacao } from './autenticacao';
import { assinarAcesso, verificarJwtAcesso } from './seguranca';

const SENHA = process.env.MACUXI_SENHA_TESTE ?? 'Teste@1234';
const MIN = 60_000;
const ADMIN_A = 'admin@exemplo.com.br';
const ADMIN_B = 'admin.b@exemplo.com.br';

describe.skipIf(semBanco())('RN-CORE-82 × Postgres: sessão do BKO por inatividade', () => {
  let pool: pg.Pool;
  let acesso: AcessoBanco;
  const auth = criarAutenticacao({ segredo: () => SEGREDO });

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    acesso = {
      comTenant: (tenantId, fn) => comTenant(pool, tenantId, (c) => fn(c as unknown as ClienteBanco)),
      semTenant: async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const r = await fn(c as unknown as ClienteBanco);
          await c.query('commit');
          return r;
        } catch (e) {
          await c.query('rollback').catch(() => undefined);
          throw e;
        } finally {
          c.release();
        }
      },
    };
  });
  afterAll(async () => {
    await pool?.end();
  });

  let ip = 10;
  /** IP próprio por entrada (o limite de falhas é por IP + e-mail). */
  const entrar = (email: string, app: 'web' | 'campo' | undefined, agora: Date) =>
    auth.login(contextoPublico(LoginSenhaRequestSchema.parse({ email, senha: SENHA, ...(app ? { app } : {}) }), acesso, () => agora, `203.0.113.${ip++}`));
  const linhas = (tenantId: string, familiaId: string) =>
    comTenant(pool, tenantId, async (c) => (await c.query<{ canal: string; iniciada_em: Date | null; ultimo_uso_em: Date | null; revogado_em: Date | null; usado_em: Date | null }>('select canal, iniciada_em, ultimo_uso_em, revogado_em, usado_em from core.sessao where familia_id = $1 order by created_at', [familiaId])).rows);
  const acessoEm = (r: { access_token: string }, em: Date): string => {
    const c = verificarJwtAcesso(r.access_token, new Date(), SEGREDO) ?? verificarJwtAcesso(r.access_token, new Date(Date.now() - 365 * 24 * 60 * MIN), SEGREDO)!;
    return assinarAcesso({ sub: c.sub, tid: c.tid, perfil: c.perfil, sv: c.sv ?? 0, fid: c.fid ?? null }, em, new Date(em.getTime() + 15 * MIN), SEGREDO);
  };
  async function falha(p: Promise<unknown>): Promise<ErroHttpModulo> {
    try {
      await p;
    } catch (x) {
      expect(x).toBeInstanceOf(ErroHttpModulo);
      return x as ErroHttpModulo;
    }
    throw new Error('deveria ter falhado');
  }

  it('RN-CORE-82: login web grava canal web com início e último uso; login do app (campo) grava canal app sem tempos', async () => {
    const t = new Date();
    const web = await entrar(ADMIN_A, 'web', t);
    const fid = verificarJwtAcesso(web.access_token, t, SEGREDO)!.fid!;
    const tenantA = verificarJwtAcesso(web.access_token, t, SEGREDO)!.tid;
    const [l] = await linhas(tenantA, fid);
    expect(l).toMatchObject({ canal: 'web', revogado_em: null });
    expect(l!.iniciada_em!.getTime()).toBe(t.getTime());
    expect(l!.ultimo_uso_em!.getTime()).toBe(t.getTime());

    const app = await entrar('vendedor@exemplo.com.br', 'campo', t);
    const ca = verificarJwtAcesso(app.access_token, t, SEGREDO)!;
    expect(ca.fid).toBeUndefined();
    const doApp = await comTenant(pool, ca.tid, async (c) => (await c.query<{ canal: string; iniciada_em: Date | null; ultimo_uso_em: Date | null }>('select canal, iniciada_em, ultimo_uso_em from core.sessao where usuario_id = $1 order by created_at desc limit 1', [ca.sub])).rows[0]);
    expect(doApp).toEqual({ canal: 'app', iniciada_em: null, ultimo_uso_em: null });
  });

  it('RN-CORE-82: o uso marca a linha do banco só com x-macuxi-uso: 1 e depois de 1 min; 59 min sem uso passa, 61 min encerra a família', async () => {
    const t = new Date();
    const r = await entrar(ADMIN_A, 'web', t);
    const c = verificarJwtAcesso(r.access_token, t, SEGREDO)!;
    const em = (min: number) => new Date(t.getTime() + min * MIN);
    const usar = (min: number, uso: boolean) => auth.autenticar({ authorization: `Bearer ${acessoEm(r, em(min))}`, ...(uso ? { [CABECALHO_USO]: '1' } : {}) }, acesso, em(min));
    await usar(0.5, true); // menos de 1 min desde o login: não grava
    expect((await linhas(c.tid, c.fid!))[0]!.ultimo_uso_em!.getTime()).toBe(t.getTime());
    await usar(20, false); // sem o cabeçalho: não conta
    expect((await linhas(c.tid, c.fid!))[0]!.ultimo_uso_em!.getTime()).toBe(t.getTime());
    expect(await usar(59, false)).toMatchObject({ id: c.sub, tenant_id: c.tid });
    await usar(50, true);
    expect((await linhas(c.tid, c.fid!))[0]!.ultimo_uso_em!.getTime()).toBe(em(50).getTime());
    expect(await usar(100, false)).toMatchObject({ id: c.sub }); // 50 min depois da marca
    const x = await falha(usar(111, false)); // 61 min depois da marca
    expect([x.status, x.codigo]).toEqual([401, CODIGOS_AUTH.sessaoInativa]);
    expect((await linhas(c.tid, c.fid!)).every((l) => l.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: o teto de 12 h encerra a família no banco mesmo com uso recente', async () => {
    const t = new Date();
    const r = await entrar(ADMIN_A, 'web', t);
    const c = verificarJwtAcesso(r.access_token, t, SEGREDO)!;
    const em = (min: number) => new Date(t.getTime() + min * MIN);
    const usar = (min: number) => auth.autenticar({ authorization: `Bearer ${acessoEm(r, em(min))}`, [CABECALHO_USO]: '1' }, acesso, em(min));
    for (let m = 50; m < 12 * 60; m += 50) await usar(m);
    await usar(12 * 60 - 1);
    const x = await falha(usar(12 * 60));
    expect([x.status, x.codigo]).toEqual([401, CODIGOS_AUTH.sessaoTeto]);
    expect((await linhas(c.tid, c.fid!)).every((l) => l.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: o refresh copia início e último uso para a linha nova, não conta como uso e confere o estado', async () => {
    const t = new Date();
    const r = await entrar(ADMIN_A, 'web', t);
    const c = verificarJwtAcesso(r.access_token, t, SEGREDO)!;
    const n = await auth.refresh(contextoPublico({ refresh_token: r.refresh_token }, acesso, () => new Date(t.getTime() + 30 * MIN)));
    expect(verificarJwtAcesso(n.access_token, new Date(t.getTime() + 30 * MIN), SEGREDO)?.fid).toBe(c.fid);
    const ls = await linhas(c.tid, c.fid!);
    expect(ls).toHaveLength(2);
    expect(ls[1]).toMatchObject({ canal: 'web' });
    expect(ls[1]!.iniciada_em!.getTime()).toBe(t.getTime());
    expect(ls[1]!.ultimo_uso_em!.getTime()).toBe(t.getTime()); // o refresh não renovou o uso
    const x = await falha(auth.refresh(contextoPublico({ refresh_token: n.refresh_token! }, acesso, () => new Date(t.getTime() + 61 * MIN))));
    expect([x.status, x.codigo]).toEqual([401, CODIGOS_AUTH.sessaoInativa]);
  });

  it('RN-CORE-82: corrida Continuar + refresh no banco: a marca que ficou só na linha rotacionada vale (maior da família) e a sessão não cai', async () => {
    const t = new Date();
    const r = await entrar(ADMIN_A, 'web', t);
    const c = verificarJwtAcesso(r.access_token, t, SEGREDO)!;
    const n = await auth.refresh(contextoPublico({ refresh_token: r.refresh_token }, acesso, () => new Date(t.getTime() + 30 * MIN)));
    const marca = new Date(t.getTime() + 50 * MIN);
    await comTenant(pool, c.tid, (cl) => cl.query('update core.sessao set ultimo_uso_em = $2 where familia_id = $1 and usado_em is not null', [c.fid, marca]));
    const m = await auth.refresh(contextoPublico({ refresh_token: n.refresh_token! }, acesso, () => new Date(t.getTime() + 100 * MIN)));
    expect(m.refresh_token).toBeTruthy();
    const ls = await linhas(c.tid, c.fid!);
    expect(ls[ls.length - 1]!.ultimo_uso_em!.getTime()).toBe(marca.getTime());
  });

  it('RN-CORE-82: o "Continuar" grava o uso na hora; a sessão de outra empresa não é tocada (RLS)', async () => {
    const t = new Date();
    const a = await entrar(ADMIN_A, 'web', t);
    const b = await entrar(ADMIN_B, 'web', t);
    const ca = verificarJwtAcesso(a.access_token, t, SEGREDO)!;
    const cb = verificarJwtAcesso(b.access_token, t, SEGREDO)!;
    const em = (min: number) => new Date(t.getTime() + min * MIN);
    const ctx = { ...contextoPublico({}, acesso, () => em(58)), cabecalhos: { authorization: `Bearer ${acessoEm(a, em(58))}` } };
    const r = await auth.continuar(ctx as never);
    expect(r.expira_inatividade_em).toBe(em(118).toISOString());
    expect((await linhas(ca.tid, ca.fid!))[0]!.ultimo_uso_em!.getTime()).toBe(em(58).getTime());
    expect((await linhas(cb.tid, cb.fid!))[0]!.ultimo_uso_em!.getTime()).toBe(t.getTime());
    // 61 min sem uso na outra empresa encerra só a família dela
    const x = await falha(auth.autenticar({ authorization: `Bearer ${acessoEm(b, em(61))}` }, acesso, em(61)));
    expect(x.codigo).toBe(CODIGOS_AUTH.sessaoInativa);
    expect((await linhas(cb.tid, cb.fid!)).every((l) => l.revogado_em)).toBe(true);
    expect((await linhas(ca.tid, ca.fid!)).every((l) => !l.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: o app (canal app) com 2 h sem uso e 13 h de idade segue renovando e autenticando, sem nada gravado a mais', async () => {
    const t = new Date();
    const r = await entrar('vendedor@exemplo.com.br', 'campo', t);
    const c = verificarJwtAcesso(r.access_token, t, SEGREDO)!;
    const em = (min: number) => new Date(t.getTime() + min * MIN);
    const n = await auth.refresh(contextoPublico({ refresh_token: r.refresh_token }, acesso, () => em(120)));
    const quem = await auth.autenticar({ authorization: `Bearer ${n.access_token}`, [CABECALHO_USO]: '1' }, acesso, new Date(Date.now()));
    expect(quem).toMatchObject({ id: c.sub });
    expect(quem).not.toHaveProperty('sessao_web');
    const n2 = await auth.refresh(contextoPublico({ refresh_token: n.refresh_token! }, acesso, () => em(13 * 60)));
    expect(n2.access_token).toBeTruthy();
    expect(n2).not.toHaveProperty('expira_teto_em');
    const doApp = await comTenant(pool, c.tid, async (cl) => (await cl.query<{ canal: string; iniciada_em: Date | null; ultimo_uso_em: Date | null; revogado_em: Date | null }>('select canal, iniciada_em, ultimo_uso_em, revogado_em from core.sessao where usuario_id = $1 and revogado_em is null and usado_em is null order by created_at desc limit 1', [c.sub])).rows[0]);
    expect(doApp).toEqual({ canal: 'app', iniciada_em: null, ultimo_uso_em: null, revogado_em: null });
  });
});
