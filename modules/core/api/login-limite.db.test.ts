/**
 * T-0026 × Postgres: limite de FALHAS de login por IP real (atrás do túnel todos chegam pelo mesmo proxy).
 * Entradas certas não consomem o limite; falhas do mesmo IP + e-mail bloqueiam (429); IPs diferentes
 * não se bloqueiam. Falhas usam e-mail inexistente (não mexe em tentativas de usuário real dos outros testes).
 */
import { comTenant } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { ErroHttpModulo, type AcessoBanco, type ClienteBanco } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LoginSenhaRequestSchema, SessaoRespostaSchema } from '../contracts';
import { contextoPublico, SEGREDO, senhasDeTeste } from './apoio-teste';
import { criarAutenticacao, LIMITE_SESSOES_SIMULTANEAS } from './autenticacao';
import { verificarJwtAcesso } from './seguranca';

const SENHA = process.env.MACUXI_SENHA_TESTE ?? 'Teste@1234';

describe.skipIf(semBanco())('T-0026 × Postgres: limite de falhas de login por IP real', () => {
  let pool: pg.Pool;
  let acesso: AcessoBanco;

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

  const entrar = (auth: ReturnType<typeof criarAutenticacao>, ip: string, email: string, senha = SENHA) =>
    auth.login(contextoPublico(LoginSenhaRequestSchema.parse({ email, senha }), acesso, () => new Date(), ip));
  const status = async (p: Promise<unknown>) => {
    try {
      await p;
      return 200;
    } catch (e) {
      if (e instanceof ErroHttpModulo) return e.status;
      throw e;
    }
  };

  it('RF-CORE-01 (T-0026): 10 logins certos seguidos do mesmo IP não dão 429', async () => {
    const auth = criarAutenticacao({ segredo: () => SEGREDO });
    for (let i = 0; i < 10; i++) {
      const r = SessaoRespostaSchema.parse(await entrar(auth, '203.0.113.10', 'gerente@exemplo.com.br'));
      expect(r.usuario.perfil).toBe('gerente');
    }
  });

  it('RF-CORE-01 (T-0026): falhas seguidas do mesmo IP + e-mail bloqueiam (429), mesmo com a senha certa depois; outro IP segue livre', async () => {
    const auth = criarAutenticacao({ segredo: () => SEGREDO });
    const ruim = 'ninguem-t0026@exemplo.com.br';
    for (let i = 0; i < 10; i++) expect(await status(entrar(auth, '203.0.113.20', ruim))).toBe(401);
    expect(await status(entrar(auth, '203.0.113.20', ruim))).toBe(429);
    // dois IPs atrás do mesmo proxy não se bloqueiam
    expect(await status(entrar(auth, '203.0.113.21', ruim))).toBe(401);
    expect(await status(entrar(auth, '203.0.113.21', 'gerente@exemplo.com.br'))).toBe(200);
    // o IP bloqueado entra normalmente com OUTRO e-mail (a chave inclui o e-mail)
    expect(await status(entrar(auth, '203.0.113.20', 'gerente@exemplo.com.br'))).toBe(200);
  });
  it('RF-CORE-01 (T-0209, 2A-08): 100 falhas com e-mails diferentes do mesmo IP dão 429; outro IP segue; sucesso não conta', async () => {
    const auth = criarAutenticacao({ segredo: () => SEGREDO, senhas: senhasDeTeste() });
    for (let i = 0; i < 100; i++) {
      expect(await status(entrar(auth, '203.0.113.30', `spray${i}-t0209@exemplo.com.br`))).toBe(401);
      if (i % 20 === 0) expect(await status(entrar(auth, '203.0.113.31', 'gerente@exemplo.com.br'))).toBe(200);
    }
    expect(await status(entrar(auth, '203.0.113.30', 'spray-novo-t0209@exemplo.com.br'))).toBe(429);
    expect(await status(entrar(auth, '203.0.113.30', 'gerente@exemplo.com.br'))).toBe(429);
    expect(await status(entrar(auth, '203.0.113.32', 'spray0-t0209@exemplo.com.br'))).toBe(401);
  });

  it('RF-CORE-01 (2A-07): acima do limite de 5 sessões simultâneas no Postgres real, a sessão mais antiga é revogada imediatamente', async () => {
    const auth = criarAutenticacao({ segredo: () => SEGREDO, senhas: senhasDeTeste() });
    const abrir = (i: number) =>
      auth.login(
        contextoPublico(
          LoginSenhaRequestSchema.parse({ email: 'analista@exemplo.com.br', senha: SENHA, app: 'web' }),
          acesso,
          () => new Date(),
          `203.0.113.${40 + i}`,
        ),
      );
    const sessoes = [];
    for (let i = 0; i < LIMITE_SESSOES_SIMULTANEAS; i++) sessoes.push(await abrir(i));
    for (const s of sessoes) {
      expect(await auth.autenticar({ authorization: `Bearer ${s.access_token}` }, acesso, new Date())).not.toBeNull();
    }
    const sexta = await abrir(9);
    expect(await auth.autenticar({ authorization: `Bearer ${sessoes[0]!.access_token}` }, acesso, new Date())).toBeNull();
    expect(
      await status(auth.refresh(contextoPublico({ refresh_token: sessoes[0]!.refresh_token }, acesso, () => new Date(), '203.0.113.49'))),
    ).toBe(401);
    for (const s of [...sessoes.slice(1), sexta]) {
      expect(await auth.autenticar({ authorization: `Bearer ${s.access_token}` }, acesso, new Date())).not.toBeNull();
    }
  });

  it('RF-CORE-01 (2A-07): sessões web já expiradas por inatividade no Postgres não consomem o limite de 5 sessões ativas', async () => {
    const t0 = new Date();
    let agoraAtual = t0;
    const auth = criarAutenticacao({ segredo: () => SEGREDO, senhas: senhasDeTeste() });
    const abrirComHora = (app: 'web' | undefined, ip: string, disp?: string) =>
      auth.login(
        contextoPublico(
          LoginSenhaRequestSchema.parse({ email: 'admin.b@exemplo.com.br', senha: SENHA, ...(app ? { app } : {}), ...(disp ? { dispositivo_id: disp } : {}) }),
          acesso,
          () => agoraAtual,
          ip,
        ),
      );
    const seed = await abrirComHora(undefined, '203.0.113.59', '5d000000-0000-4000-8000-000000000599');
    const tenantB = seed.tenant.id;
    await comTenant(pool, tenantB, (c) => c.query('update core.sessao set revogado_em = $2 where usuario_id = $1 and revogado_em is null', [seed.usuario.id, agoraAtual]));

    const appViva = await abrirComHora(undefined, '203.0.113.60', '5d000000-0000-4000-8000-000000000601');
    const fidViva = verificarJwtAcesso(appViva.access_token, t0, SEGREDO)!.fid!;
    await abrirComHora('web', '203.0.113.61');
    agoraAtual = new Date(t0.getTime() + 61 * 60_000);
    for (let i = 0; i < 4; i++) {
      await abrirComHora(undefined, `203.0.113.${62 + i}`, `5d000000-0000-4000-8000-00000000061${i}`);
    }
    const antes = await comTenant(pool, tenantB, async (c) => (await c.query<{ revogado_em: Date | null }>('select revogado_em from core.sessao where familia_id = $1 and usado_em is null', [fidViva])).rows);
    expect(antes).toHaveLength(1);
    expect(antes[0]!.revogado_em).toBeNull();
    const sexta = await abrirComHora(undefined, '203.0.113.69', '5d000000-0000-4000-8000-000000000699');
    const depois = await comTenant(pool, tenantB, async (c) => (await c.query<{ revogado_em: Date | null }>('select revogado_em from core.sessao where familia_id = $1 and usado_em is null', [fidViva])).rows);
    expect(depois[0]!.revogado_em).not.toBeNull();
    expect(await status(auth.refresh(contextoPublico({ refresh_token: appViva.refresh_token }, acesso, () => agoraAtual, '203.0.113.70')))).toBe(401);
    expect(await auth.autenticar({ authorization: `Bearer ${sexta.access_token}` }, acesso, agoraAtual)).not.toBeNull();
  });
});
