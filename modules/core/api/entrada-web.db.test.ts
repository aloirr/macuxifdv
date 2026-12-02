import { randomUUID } from 'node:crypto';
import { comTenant } from '@macuxi/db/teste';
import { banco, estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import type { AcessoBanco, ClienteBanco } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contextoPublico, hashBarato, SEGREDO } from './apoio-teste';
import { criarAutenticacao } from './autenticacao';
import { entrarWeb } from './entrada-web';
import { criarSuperAdmin } from './super-admin';

const estado = estadoBanco();
describe.skipIf(semBanco() || !estado.disponivel || !estado.urlPortal)('T-0226, RN-CORE-33: login web entre papéis reais do PostgreSQL', () => {
  let admin: pg.Pool;
  let app: pg.Pool;
  let portal: pg.Pool;
  const pedido = randomUUID();
  const email = `t0226-${pedido}@exemplo.invalid`;
  const segredoPortal = `${SEGREDO}-plataforma`;
  const senha = 'Senha-Ficticia-do-Teste';
  const id = randomUUID();
  let superId: string | undefined;
  const auth = criarAutenticacao({ segredo: () => SEGREDO });
  const sa = criarSuperAdmin({ segredo: () => segredoPortal });

  const semTenant = (pool: pg.Pool): AcessoBanco['semTenant'] => async (fn) => {
    const c = await pool.connect();
    try { return await fn(c as unknown as ClienteBanco); } finally { c.release(); }
  };
  const entrar = (email: string, senha: string) => {
    const acesso: AcessoBanco = {
      comTenant: (tid, fn) => comTenant(app, tid, c => fn(c as unknown as ClienteBanco)),
      semTenant: semTenant(app),
    };
    return entrarWeb({ ...contextoPublico({ email, senha }, acesso, () => new Date()),
      requestId: pedido, dbPortal: { semTenant: semTenant(portal) } }, auth, sa);
  };

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: banco().urlAdmin });
    app = new pg.Pool({ connectionString: banco().urlApp });
    portal = new pg.Pool({ connectionString: banco().urlPortal! });
    const hash = await hashBarato(senha);
    const usuario = await admin.query(
      "INSERT INTO core.usuario (id,tenant_id,nome,email,perfil,senha_hash) SELECT $1,tenant_id,'Usuário de teste',$2,'gerente',$3 FROM core.usuario WHERE email='gerente@exemplo.com.br' RETURNING id",
      [id, email, hash],
    );
    expect(usuario.rowCount).toBe(1);
  });
  afterAll(async () => {
    if (superId) await admin.query('UPDATE plataforma.super_admin SET ativo=false WHERE id=$1', [superId]);
    await admin?.query('UPDATE core.usuario SET ativo=false, deleted_at=now() WHERE id=$1', [id]);
    await Promise.all([admin?.end(), app?.end(), portal?.end()]);
  });
  it('antes da sobreposição vai ao BKO; com super de mesma senha passa à plataforma, audita e não cria outra família', async () => {
    const tenant = await entrar(email, senha);
    expect(tenant).toMatchObject({ destino: 'bko', sessao: { usuario: { id } } });
    expect(tenant).not.toHaveProperty('portal');
    const familias = async () => (await admin.query('SELECT count(distinct familia_id)::int AS n FROM core.sessao WHERE usuario_id=$1', [id])).rows[0].n;
    const antes = await familias();
    const criado = await admin.query('SELECT plataforma.criar_super_admin($1::jsonb) AS r', [
      JSON.stringify({ acao: 'criar', email, nome: 'Plataforma de teste', senha_hash: await hashBarato(senha) }),
    ]);
    superId = criado.rows[0].r.super_admin_id;
    expect(superId).toBeTruthy();
    const p = await entrar(email, senha);
    expect(p).toMatchObject({ destino: 'plataforma', sessao: { tipo: 'super_admin', empresa: null } });
    expect(await familias()).toBe(antes);
    const auditoria = await admin.query('SELECT acao,rota,status FROM plataforma.auditoria_plataforma WHERE super_admin_id=$1 AND request_id=$2', [superId, pedido]);
    expect(auditoria.rows).toContainEqual({ acao: 'sa.login.ok', rota: '/v1/auth/entrar', status: 200 });
  });
});
