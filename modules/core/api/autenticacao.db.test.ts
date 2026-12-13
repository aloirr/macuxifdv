/**
 * Regressão DB em PostgreSQL 16 real para os achados de auditoria 2A-01 (P0) e 2A-04 (P1):
 * - 2A-01 (RN-PLA-07 / RN-CORE-32): empresa suspensa diretamente em `plataforma.tenant` bloqueia imediatamente
 *   `autenticar()`, `refresh()` e `continuar()` tanto no BKO (`web`) quanto no app (`campo`), além de bloquear novo login.
 * - 2A-04 (RF-CORE-01): logout no canal `app` (via `refresh_token` ou via `Authorization: Bearer`) revoga imediatamente
 *   a família e faz `autenticar()` rejeitar o `access_token` antigo na próxima chamada (`null`/HTTP 401), sem derrubar
 *   outra sessão independente do mesmo usuário.
 */
import { randomUUID } from 'node:crypto';
import { comTenant } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { ErroHttpModulo, type AcessoBanco, type ClienteBanco } from '@macuxi/platform-sdk';
import pg from 'pg';
import { ZodError } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODIGOS_AUTH, LoginSenhaRequestSchema } from '../contracts';
import { contextoPublico, hashBarato, SEGREDO } from './apoio-teste';
import { criarAutenticacao } from './autenticacao';
import { verificarJwtAcesso } from './seguranca';

const SENHA = 'Senha@Teste2026!';

describe.skipIf(semBanco())('Regressão DB (2A-01 e 2A-04): suspensão de empresa e logout imediato no app', () => {
  let admin: pg.Pool;
  let pool: pg.Pool;
  let acesso: AcessoBanco;
  const auth = criarAutenticacao({ segredo: () => SEGREDO });

  const sufixo = randomUUID().slice(0, 8);
  const tenantId = randomUUID();
  const codigoTenant = `aud-${sufixo}`;
  const adminId = randomUUID();
  const vendedorId = randomUUID();
  const emailAdmin = `admin-aud-${sufixo}@exemplo.invalid`;
  const emailVendedor = `vend-aud-${sufixo}@exemplo.invalid`;

  let ip = 20;
  const entrar = (email: string, app: 'web' | 'campo', agora: Date, dispositivo_id?: string) =>
    auth.login(
      contextoPublico(
        LoginSenhaRequestSchema.parse({ email, senha: SENHA, app, ...(dispositivo_id ? { dispositivo_id } : {}) }),
        acesso,
        () => agora,
        `198.51.100.${ip++}`,
      ),
    );

  async function falha(p: Promise<unknown>): Promise<ErroHttpModulo> {
    try {
      await p;
    } catch (x) {
      expect(x).toBeInstanceOf(ErroHttpModulo);
      return x as ErroHttpModulo;
    }
    throw new Error('deveria ter falhado');
  }

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 2 });
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    acesso = {
      comTenant: (tid, fn) => comTenant(pool, tid, (c) => fn(c as unknown as ClienteBanco)),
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

    const hash = await hashBarato(SENHA);
    await admin.query(
      `insert into plataforma.tenant (id, codigo, nome, fuso, status)
       values ($1, $2, 'Empresa Auditoria Core', 'America/Manaus', 'ativo')`,
      [tenantId, codigoTenant],
    );
    await admin.query(
      `insert into core.usuario (id, tenant_id, nome, email, perfil, senha_hash)
       values ($1, $3, 'Admin Auditoria', $4, 'admin', $6),
              ($2, $3, 'Vendedor Auditoria', $5, 'vendedor', $6)`,
      [adminId, vendedorId, tenantId, emailAdmin, emailVendedor, hash],
    );
  });

  afterAll(async () => {
    if (admin) {
      await admin.query("update plataforma.tenant set status = 'encerrado', deleted_at = now() where id = $1", [tenantId]).catch(() => undefined);
      await admin.query('update core.usuario set ativo = false, deleted_at = now() where tenant_id = $1', [tenantId]).catch(() => undefined);
    }
    await Promise.all([admin?.end(), pool?.end()]);
  });

  it('2A-04 (RF-CORE-01): logout no canal app (via refresh_token e via Bearer) invalida access_token imediatamente sem derrubar outra sessão', async () => {
    const agora = new Date();
    const disp1 = randomUUID();
    const disp2 = randomUUID();

    const s1 = await entrar(emailVendedor, 'campo', agora, disp1);
    const s2 = await entrar(emailVendedor, 'campo', agora, disp2);

    const c1 = verificarJwtAcesso(s1.access_token, agora, SEGREDO)!;
    const c2 = verificarJwtAcesso(s2.access_token, agora, SEGREDO)!;
    expect(c1.fid).toBeTruthy();
    expect(c2.fid).toBeTruthy();
    expect(c1.fid).not.toBe(c2.fid);

    // Antes do logout, ambas as sessões autenticam (200)
    expect(await auth.autenticar({ authorization: `Bearer ${s1.access_token}` }, acesso, agora)).toMatchObject({ id: vendedorId, tenant_id: tenantId });
    expect(await auth.autenticar({ authorization: `Bearer ${s2.access_token}` }, acesso, agora)).toMatchObject({ id: vendedorId, tenant_id: tenantId });

    // Logout da sessão 1 via refresh_token (fluxo mobile padrão)
    await auth.logout(contextoPublico({ refresh_token: s1.refresh_token }, acesso, () => agora));

    // Próxima chamada imediata com o mesmo access_token da sessão 1 falha (null → HTTP 401)
    expect(await auth.autenticar({ authorization: `Bearer ${s1.access_token}` }, acesso, agora)).toBeNull();
    const erroRefresh1 = await falha(auth.refresh(contextoPublico({ refresh_token: s1.refresh_token }, acesso, () => agora)));
    expect(erroRefresh1.status).toBe(401);
    expect(erroRefresh1.codigo).toBe(CODIGOS_AUTH.sessao);

    // Sessão 2 (outro aparelho do mesmo usuário) segue ativa
    expect(await auth.autenticar({ authorization: `Bearer ${s2.access_token}` }, acesso, agora)).toMatchObject({ id: vendedorId, tenant_id: tenantId });

    // T-0117 CK-05 (CSRF): logout com corpo vazio e sem Authorization: Bearer rejeita com ZodError (400 VALIDACAO na API)
    await expect(auth.logout(contextoPublico({}, acesso, () => agora))).rejects.toBeInstanceOf(ZodError);

    // Logout da sessão 2 apenas via Bearer JWT (sem refresh_token no corpo)
    await auth.logout({ ...contextoPublico({}, acesso, () => agora), cabecalhos: { authorization: `Bearer ${s2.access_token}` } });

    expect(await auth.autenticar({ authorization: `Bearer ${s2.access_token}` }, acesso, agora)).toBeNull();
    const erroRefresh2 = await falha(auth.refresh(contextoPublico({ refresh_token: s2.refresh_token }, acesso, () => agora)));
    expect(erroRefresh2.status).toBe(401);
  });

  it('2A-01 (RN-PLA-07 / RN-CORE-32): suspender tenant no banco bloqueia imediatamente autenticar(), refresh(), continuar() e login para BKO e App', async () => {
    const agora = new Date();
    const disp = randomUUID();

    const sessaoBko = await entrar(emailAdmin, 'web', agora);
    const sessaoApp = await entrar(emailVendedor, 'campo', agora, disp);

    // Confirma que ambas autenticam antes da suspensão
    expect(await auth.autenticar({ authorization: `Bearer ${sessaoBko.access_token}` }, acesso, agora)).toMatchObject({ id: adminId, tenant_id: tenantId });
    expect(await auth.autenticar({ authorization: `Bearer ${sessaoApp.access_token}` }, acesso, agora)).toMatchObject({ id: vendedorId, tenant_id: tenantId });

    try {
      // Simula suspensão direta em plataforma.tenant (mesmo sem tocar core.sessao ou core.usuario.sessao_versao)
      await admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [tenantId]);

      // Novo login bloqueado com 403 EMPRESA_SUSPENSA
      const erroLogin = await falha(entrar(emailAdmin, 'web', agora));
      expect([erroLogin.status, erroLogin.codigo]).toEqual([403, CODIGOS_AUTH.empresaSuspensa]);

      // Tokens já emitidos antes da suspensão são bloqueados imediatamente (null → HTTP 401)
      expect(await auth.autenticar({ authorization: `Bearer ${sessaoBko.access_token}` }, acesso, agora)).toBeNull();
      expect(await auth.autenticar({ authorization: `Bearer ${sessaoApp.access_token}` }, acesso, agora)).toBeNull();

      // Continuar (BKO) também bloqueia imediatamente (401)
      const erroContinuar = await falha(
        auth.continuar({ ...contextoPublico({}, acesso, () => agora), cabecalhos: { authorization: `Bearer ${sessaoBko.access_token}` } } as never),
      );
      expect(erroContinuar.status).toBe(401);

      // Refresh já emitido (BKO e App) falha imediatamente com 401 e revoga a família
      const erroRefreshBko = await falha(auth.refresh(contextoPublico({ refresh_token: sessaoBko.refresh_token }, acesso, () => agora)));
      expect([erroRefreshBko.status, erroRefreshBko.codigo]).toEqual([401, CODIGOS_AUTH.sessao]);

      const erroRefreshApp = await falha(auth.refresh(contextoPublico({ refresh_token: sessaoApp.refresh_token }, acesso, () => agora)));
      expect([erroRefreshApp.status, erroRefreshApp.codigo]).toEqual([401, CODIGOS_AUTH.sessao]);

      // Confirma que as famílias foram revogadas no banco
      const vivas = await admin.query<{ n: number }>(
        'select count(*)::int as n from core.sessao where tenant_id = $1 and revogado_em is null',
        [tenantId],
      );
      expect(vivas.rows[0]!.n).toBe(0);
    } finally {
      await admin.query("update plataforma.tenant set status = 'ativo' where id = $1", [tenantId]);
    }
  });

  it('2A-01 (sessao_versao): incrementar core.usuario.sessao_versao bloqueia imediatamente access_token emitido antes', async () => {
    const agora = new Date();
    const sessaoApp = await entrar(emailVendedor, 'campo', agora, randomUUID());
    expect(await auth.autenticar({ authorization: `Bearer ${sessaoApp.access_token}` }, acesso, agora)).toMatchObject({ id: vendedorId, tenant_id: tenantId });

    await admin.query('update core.usuario set sessao_versao = sessao_versao + 1 where id = $1', [vendedorId]);

    expect(await auth.autenticar({ authorization: `Bearer ${sessaoApp.access_token}` }, acesso, agora)).toBeNull();
  });
});
