/**
 * 0140 — Subdomínio único por empresa (`plataforma.tenant.slug_subdominio`), diretório de identidades
 * (Hub HMAC) e Painel Unificado `Plataforma › Contas` (T-0250, Paridade 1:1 com ERP 0146).
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comCliente, emTransacao, erroDe } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const HASH_A = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdGZpY3RpY2lvQQ$aGFzaGZpY3RpY2lvQQ';
const HASH_B = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdGZpY3RpY2lvQg$aGFzaGZpY3RpY2lvQg';

describe.skipIf(semBanco())('0140 subdomínio único por empresa e identidade única (banco)', () => {
  let portal: pg.Client;
  let app: pg.Client;
  let sid: string;

  beforeAll(async () => {
    portal = new pg.Client({ connectionString: banco().urlPortal ?? undefined });
    app = new pg.Client({ connectionString: banco().urlApp ?? undefined });
    await portal.connect();
    await app.connect();

    // Cria super-admin e sessão do portal no banco de teste
    sid = randomUUID();
    const saId = randomUUID();
    await comCliente(banco().urlAdmin, async (admin) => {
      await admin.query(
        `insert into plataforma.super_admin (id, nome, email, senha_hash, perfil_plataforma, ativo)
         values ($1, 'Master 0140', $2, $3, 'superadmin', true)`,
        [saId, `master.0140.${saId.slice(0, 8)}@exemplo.invalid`, HASH_A],
      );
      await admin.query(
        `insert into plataforma.portal_sessao (id, tipo, super_admin_id, expira_em, ultimo_uso_em)
         values ($1, 'super_admin', $2, now() + interval '4 hours', now())`,
        [sid, saId],
      );
    });
  });

  afterAll(async () => {
    await portal?.end();
    await app?.end();
  });

  it('(a) slug_subdominio: unicidade, bloqueio de reservados e exposição em dados_da_empresa_atual', async () => {
    await emTransacao(portal, null, async () => {
      const r1 = await portal.query<{ r: { tenant_id: string; slug_subdominio: string } }>(
        `select plataforma.sa_definir_subdominio_empresa($1, $2, 'thathyany') as r`,
        [sid, A.tenantId],
      );
      expect(r1.rows[0]!.r.slug_subdominio).toBe('thathyany');

      for (const reservado of ['erp', 'fdv', 'mail', 'api', 'send', 'links', 'macuxi']) {
        await portal.query('savepoint sp_res');
        const err = await erroDe(
          portal.query(`select plataforma.sa_definir_subdominio_empresa($1, $2, $3)`, [sid, B.tenantId, reservado]),
        );
        expect(err?.code, reservado).toBe('22023');
        await portal.query('rollback to savepoint sp_res');
      }

      await portal.query('savepoint sp_dup');
      const dup = await erroDe(
        portal.query(`select plataforma.sa_definir_subdominio_empresa($1, $2, 'thathyany')`, [sid, B.tenantId]),
      );
      expect(dup?.code).toBe('23505');
      await portal.query('rollback to savepoint sp_dup');
    });

    await emTransacao(app, A.tenantId, async () => {
      const dados = await app.query<{ r: { slug_subdominio: string | null } }>(
        `select plataforma.dados_da_empresa_atual() as r`,
      );
      expect(dados.rows[0]!.r.slug_subdominio).toBeTruthy();

      const sub = await app.query<{ s: string | null }>(`select plataforma.tenant_subdominio_da_sessao() as s`);
      expect(sub.rows[0]!.s).toBe(dados.rows[0]!.r.slug_subdominio);
    });
  });

  it('(b) identidade_liberar_acesso, identidade_consultar_por_email, identidade_sincronizar_local e sa_contas_unificadas_listar', async () => {
    const email = 'carlos.silva@alfa-pecas.macuxifdv.com.br';
    // Define o subdomínio fora da transação do app e restaura ao final
    const antes = await comCliente(banco().urlAdmin, async (admin) => {
      const r = await admin.query<{ slug_subdominio: string | null }>('select slug_subdominio from plataforma.tenant where id = $1', [A.tenantId]);
      return r.rows[0]?.slug_subdominio ?? null;
    });
    try {
      await portal.query(`select plataforma.sa_definir_subdominio_empresa($1, $2, 'alfa-pecas')`, [sid, A.tenantId]);

      // Subdomínio errado é recusado (macuxi_app, conforme 0143)
      const errSub = await erroDe(
        app.query(
          `select plataforma.identidade_liberar_acesso($1, 'carlos@errado.macuxifdv.com.br', 'Carlos Silva', 'vendedor', $2)`,
          [A.tenantId, HASH_A],
        ),
      );
      expect(errSub?.code).toBe('22023');

      // Libera acesso com mesmo hash Argon2id e trocar_senha = false
      const lib = await app.query<{ r: { email: string; trocar_senha: boolean; ativo: boolean; perfil: string } }>(
        `select plataforma.identidade_liberar_acesso($1, $2, 'Carlos Silva', 'vendedor', $3) as r`,
        [A.tenantId, email, HASH_A],
      );
      expect(lib.rows[0]!.r).toMatchObject({
        email,
        trocar_senha: false,
        ativo: true,
        perfil: 'vendedor',
      });

      // Consulta de identidade retorna hash Argon2id e módulos
      const ident = await app.query<{
        r: { encontrada: boolean; slug_subdominio: string; senha_hash_argon2id: string; sistemas_ativos: string[] };
      }>(`select plataforma.identidade_consultar_por_email($1) as r`, [email]);
      expect(ident.rows[0]!.r.encontrada).toBe(true);
      expect(ident.rows[0]!.r.slug_subdominio).toBe('alfa-pecas');
      expect(ident.rows[0]!.r.senha_hash_argon2id).toBe(HASH_A);
      expect(ident.rows[0]!.r.sistemas_ativos).toEqual(['fdv']);

      // Painel unificado lista sem expor senha_hash (macuxi_portal)
      const lista = await portal.query<{ r: { contas: Array<Record<string, unknown>> } }>(
        `select plataforma.sa_contas_unificadas_listar($1) as r`,
        [sid],
      );
      const conta = lista.rows[0]!.r.contas.find((c) => c.email === email);
      expect(conta).toBeTruthy();
      expect(conta!.fdv_perfil).toBe('vendedor');
      expect(conta).not.toHaveProperty('senha_hash');
      expect(conta).not.toHaveProperty('senha_hash_argon2id');

      // Atualização de acesso via painel unificado (macuxi_portal)
      const upd = await portal.query<{ r: { perfil: string; ativo: boolean } }>(
        `select plataforma.sa_conta_fdv_atualizar_acesso($1, $2, true, 'promotor', array['core','catalogo','promotor']) as r`,
        [sid, email],
      );
      expect(upd.rows[0]!.r.perfil).toBe('promotor');

      // Sincronização local atualiza senha e inativa (macuxi_app)
      const sync = await app.query<{ r: { fdv_atualizado: boolean } }>(
        `select plataforma.identidade_sincronizar_local($1, $2, false, 'Carlos S.') as r`,
        [email, HASH_B],
      );
      expect(sync.rows[0]!.r.fdv_atualizado).toBe(true);

      const apos = await app.query<{ r: { ativa: boolean; senha_hash_argon2id: string; nome: string } }>(
        `select plataforma.identidade_consultar_por_email($1) as r`,
        [email],
      );
      expect(apos.rows[0]!.r.ativa).toBe(false);
      expect(apos.rows[0]!.r.senha_hash_argon2id).toBe(HASH_B);
      expect(apos.rows[0]!.r.nome).toBe('Carlos S.');
    } finally {
      await comCliente(banco().urlAdmin, async (admin) => {
        await admin.query('update core.usuario set filial_cadastro_id = null where lower(email) = lower($1)', [email]);
        await admin.query('delete from core.usuario_filial where usuario_id in (select id from core.usuario where lower(email) = lower($1))', [email]);
        await admin.query('delete from plataforma.usuario_modulo where usuario_id in (select id from core.usuario where lower(email) = lower($1))', [email]);
        await admin.query('delete from core.usuario where lower(email) = lower($1)', [email]);
        await admin.query('update plataforma.tenant set slug_subdominio = $2 where id = $1', [A.tenantId, antes]);
      });
    }
  });

  it('(c) up/down limpo da 0140 em banco efêmero', async () => {
    const m140 = lerMigracoes().find((m) => m.versao === '0140');
    expect(m140?.nome).toBe('subdominio_empresa_e_identidade_unica');

    let ef: BancoDeTeste | undefined;
    try {
      ef = await criarBancoDeTeste();
      await comAdmin(ef.nome, async (admin) => {
        await migrarUp(admin);
        await migrarDown(admin, { passos: 1 });
        await migrarUp(admin);
      });
    } finally {
      if (ef) await ef.apagar();
    }
  });
});
