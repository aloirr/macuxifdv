/**
 * POST /v1/publico/conta/exclusao × Postgres real (T-0221, RN-CORE-97 a; fixture dois-tenants, RLS): a empresa vem do e-mail
 * (`plataforma.tenant_por_email`), a senha é conferida no tenant (argon2id real), o pedido é gravado pelo serviço do Core com a
 * origem `web` e o UUID da página, e `core.usuario.exclusao_pedida@1` sai na mesma transação, sem e-mail no evento; o e-mail
 * `conta_exclusao_recebida` é enfileirado (porta em memória) só quando o pedido é criado. Senha errada não grava
 * nem conta tentativa para o bloqueio do login; senha certa vencida e usuário bloqueado não gravam; o mesmo `id` não cria outro pedido nem outro evento; cada e-mail grava só no próprio
 * tenant. Usuários descartáveis (faixa `0e9d0000`). Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { hashSenha } from '@macuxi/db';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { criarServicoEmailMemoria, ROTA_CONTA_EXCLUSAO_PUBLICA } from '@macuxi/platform-sdk';
import Fastify, { type FastifyInstance } from 'fastify';
import pg from 'pg';
import type { ZodTypeAny } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBancoApp } from '../src/banco';
import { registrarRotaContaExclusaoPublica } from '../src/conta-exclusao-publica';
import { MODULOS_API } from '../src/modulos';

const A = DOIS_TENANTS.A.tenantId;
const B = DOIS_TENANTS.B.tenantId;
const FAIXA = '0e9d0000';
const id = (n: number) => `${FAIXA}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SENHA = 'Senha#Exclusao2026';
const EVENTO = 'core.usuario.exclusao_pedida@1';

describe.skipIf(semBanco())('API × Postgres: exclusão da conta pela página pública (RN-CORE-97)', () => {
  let admin: pg.Pool;
  let pool: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  const email = criarServicoEmailMemoria();
  const recebidos = (n: number) => email.enviadosContaExclusao.filter((m) => m.usuario_id === id(n));
  const emailDe = (n: number) => `exclusao.publica.${n}@t0221.exemplo`;

  const limpar = async () => {
    const f = `'${FAIXA}-%'`;
    await admin.query(`delete from plataforma.evento where nome = $1 and (agregado_id::text like ${f} or usuario_id::text like ${f})`, [EVENTO]);
    await admin.query(`delete from core.conta_exclusao_pedido where id::text like ${f} or usuario_id::text like ${f}`);
    await admin.query(`delete from core.usuario where id::text like ${f}`);
  };
  const pedir = (email: string, senha: string, pedido: string) =>
    app.inject({ method: 'POST', url: ROTA_CONTA_EXCLUSAO_PUBLICA, payload: { id: pedido, email, senha }, remoteAddress: `10.9.0.${++ip}` });
  const pedidos = async (usuario: string) => (await admin.query<{ id: string; tenant_id: string; origem: string; situacao: string }>('select id, tenant_id, origem, situacao from core.conta_exclusao_pedido where usuario_id = $1', [usuario])).rows;
  const eventos = async (usuario: string) => (await admin.query<{ tenant_id: string; payload: Record<string, unknown> }>('select tenant_id, payload from plataforma.evento where nome = $1 and usuario_id = $2', [EVENTO, usuario])).rows;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    await limpar();
    const hash = hashSenha(SENHA);
    const criar = (n: number, tenant: string, perfil = 'vendedor') =>
      admin.query('insert into core.usuario (id, tenant_id, nome, email, perfil, ativo, senha_hash) values ($1, $2, $3, $4, $5, true, $6)', [id(n), tenant, `Pessoa ${n}`, emailDe(n), perfil, hash]);
    await criar(1, A);
    await criar(2, A);
    await criar(3, B);
    await criar(4, A);
    await criar(5, A);
    await admin.query("update core.usuario set trocar_senha = true, senha_expira_em = now() - interval '1 day' where id = $1", [id(4)]);
    await admin.query('update core.usuario set bloqueado_em = now() where id = $1', [id(5)]);
    app = Fastify();
    app.setErrorHandler((e: { statusCode?: number }, _req, reply) => reply.code(e.statusCode ?? 500).send({}));
    registrarRotaContaExclusaoPublica(app, {
      banco: criarBancoApp(pool),
      manifestos: MODULOS_API.map((m) => m.manifesto),
      validar: (schema: ZodTypeAny, valor: unknown) => schema.parse(valor),
      relogio: () => new Date(),
      email,
      pisoMs: 0,
    });
  });

  afterAll(async () => {
    await limpar().catch(() => undefined);
    await Promise.all([app?.close(), pool?.end(), admin?.end()]);
  });

  it('senha certa: pedido `pedida` de origem web com o UUID da página, no tenant do e-mail, e o evento sem dado pessoal', async () => {
    const r = await pedir(emailDe(1), SENHA, id(101));
    expect([r.statusCode, r.json()]).toEqual([202, {}]);
    expect(await pedidos(id(1))).toEqual([{ id: id(101), tenant_id: A, origem: 'web', situacao: 'pedida' }]);
    const ev = await eventos(id(1));
    expect(ev).toHaveLength(1);
    expect(ev[0]!.tenant_id).toBe(A);
    expect(ev[0]!.payload).toMatchObject({ pedido_id: id(101), usuario_id: id(1), origem: 'web' });
    expect(JSON.stringify(ev[0]!.payload)).not.toContain('@');
    expect(recebidos(1).map((m) => m.modelo)).toEqual(['conta_exclusao_recebida']);
  });

  it('idempotente: o mesmo id (e outro id com o pedido aberto) responde 202 sem outro pedido nem outro evento', async () => {
    expect((await pedir(emailDe(1), SENHA, id(101))).statusCode).toBe(202);
    expect((await pedir(emailDe(1), SENHA, id(102))).statusCode).toBe(202);
    expect((await pedidos(id(1))).map((p) => p.id)).toEqual([id(101)]);
    expect(await eventos(id(1))).toHaveLength(1);
    expect(recebidos(1)).toHaveLength(1);
  });

  it('senha errada e e-mail inexistente: 202 igual, nada gravado e nenhuma tentativa contada para o login', async () => {
    expect((await pedir(emailDe(2), 'Senha#Errada2026', id(201))).statusCode).toBe(202);
    expect((await pedir('ninguem.t0221@nao.exemplo', SENHA, id(202))).statusCode).toBe(202);
    expect(await pedidos(id(2))).toEqual([]);
    const u = (await admin.query<{ tentativas_falhas: number; bloqueio_ate: Date | null }>('select tentativas_falhas, bloqueio_ate from core.usuario where id = $1', [id(2)])).rows[0]!;
    expect(u).toEqual({ tentativas_falhas: 0, bloqueio_ate: null });
    expect(recebidos(2)).toEqual([]);
  });

  it('multi-tenant: o e-mail da empresa B grava em B; o id já usado em A não vaza nem sobrescreve', async () => {
    expect((await pedir(emailDe(3), SENHA, id(301))).statusCode).toBe(202);
    expect(await pedidos(id(3))).toEqual([{ id: id(301), tenant_id: B, origem: 'web', situacao: 'pedida' }]);
    // o UUID de um pedido de A, pedido por um usuário de B: 202 igual, A intacto
    expect((await pedir(emailDe(3), SENHA, id(101))).statusCode).toBe(202);
    expect(await pedidos(id(1))).toEqual([{ id: id(101), tenant_id: A, origem: 'web', situacao: 'pedida' }]);
    expect((await eventos(id(3))).map((e) => e.tenant_id)).toEqual([B]);
    expect(recebidos(3)).toHaveLength(1);
  });

  it('senha certa, mas vencida, e usuário bloqueado: 202 igual e nada gravado (nem pedido nem evento)', async () => {
    expect((await pedir(emailDe(4), SENHA, id(401))).statusCode).toBe(202);
    expect((await pedir(emailDe(5), SENHA, id(501))).statusCode).toBe(202);
    expect(await pedidos(id(4))).toEqual([]);
    expect(await pedidos(id(5))).toEqual([]);
    expect(await eventos(id(4))).toEqual([]);
    expect(await eventos(id(5))).toEqual([]);
    expect([...recebidos(4), ...recebidos(5)]).toEqual([]);
  });
});
