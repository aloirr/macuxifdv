/**
 * 0146 (2A-01) — Ao suspender empresa via plataforma.sa_inativar_tenant, revogar imediatamente
 * todas as sessões ativas em core.sessao (e portal_sessao de admin_cliente) e incrementar
 * sessao_versao de todos os usuários do tenant na mesma transação, sem afetar outros tenants.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SituacaoEmpresaRespostaSchema } from '@macuxi/platform-sdk';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, HASH_TESTE, retratoDoCatalogo } from './util';

const VERSAO = '0146';
const MIGRACAO = `${VERSAO}_sa_inativar_tenant_revogar_sessoes`;
const migracoes = lerMigracoes();
const m146 = migracoes.find((m) => m.versao === VERSAO)!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');

const id = (n: number) => `01460000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TENANT_ALVO = id(101);
const TENANT_OUTRO = id(102);
const CODIGO_ALVO = 'revoga0146a';
const CODIGO_OUTRO = 'revoga0146b';
const hashToken = (s: string) => s.padEnd(64, '0').slice(0, 64);

describe('0146 sa_inativar_tenant revoga sessões (estático)', () => {
  it('fica imediatamente após 0145 e preserva SECURITY DEFINER, search_path e privilégios', () => {
    const nomes = migracoes.map((m) => `${m.versao}_${m.nome}`);
    expect(nomes[nomes.indexOf('0145_vendedor_chave_nfe_alfanumerica') + 1]).toBe(MIGRACAO);

    const up = semComentarios(m146.up);
    expect(up).toMatch(/create or replace function plataforma\.sa_inativar_tenant\(p_sid uuid, p_tenant uuid, p_motivo text\)/);
    expect(up).toMatch(/language plpgsql volatile security definer\s+set search_path = pg_catalog, plataforma, pg_temp/);
    expect(up).toContain('revoke all on function plataforma.sa_inativar_tenant(uuid, uuid, text) from public, macuxi_app, macuxi_worker;');
    expect(up).toContain('grant execute on function plataforma.sa_inativar_tenant(uuid, uuid, text) to macuxi_portal;');
  });
});

describe.skipIf(semBanco())('0146 sa_inativar_tenant revoga sessões e sobe sessao_versao (PG16 real)', () => {
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });

  afterAll(async () => {
    await admin?.end();
  });

  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await admin.query<T>(sql, params)).rows;

  const portal = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await comoPapel<{ r: T }>(admin, 'macuxi_portal', sql, params)).rows[0]!.r;

  const abrirPortal = async (payload: unknown) =>
    (await comoPapel<{ sessao_id: string }>(admin, 'macuxi_portal', 'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify(payload)])).rows[0]!;

  async function criarSuperAdminSessao() {
    const sa = (await q<{ r: { super_admin_id: string } }>(
      'select plataforma.criar_super_admin($1::jsonb) as r',
      [JSON.stringify({ acao: 'criar', email: 'operador.0146@macuxi.exemplo', nome: 'Operador 0146', senha_hash: HASH_TESTE })],
    ))[0]!.r;
    return (await abrirPortal({ tipo: 'super_admin', super_admin_id: sa.super_admin_id })).sessao_id;
  }

  it('2A-01: suspender tenant revoga 100% das sessões de core.sessao e portal_sessao do tenant, incrementa sessao_versao e não toca em outro tenant', async () => {
    await emTransacao(admin, null, async () => {
      await q('insert into plataforma.tenant (id, codigo, nome) values ($1, $2, $3)', [TENANT_ALVO, CODIGO_ALVO, 'Empresa Alvo 0146']);
      await q('insert into plataforma.tenant (id, codigo, nome) values ($1, $2, $3)', [TENANT_OUTRO, CODIGO_OUTRO, 'Empresa Outro 0146']);

      const [adminAlvo] = await q<{ id: string }>(
        `insert into core.usuario (tenant_id, nome, email, perfil, senha_hash, sessao_versao)
         values ($1, 'Admin Alvo 0146', 'admin.alvo@revoga0146.exemplo', 'admin', $2, 0)
         returning id`,
        [TENANT_ALVO, HASH_TESTE],
      );
      const [vendAlvo] = await q<{ id: string }>(
        `insert into core.usuario (tenant_id, nome, email, perfil, senha_hash, sessao_versao)
         values ($1, 'Vendedor Alvo 0146', 'vend.alvo@revoga0146.exemplo', 'vendedor', $2, 3)
         returning id`,
        [TENANT_ALVO, HASH_TESTE],
      );
      const [adminOutro] = await q<{ id: string }>(
        `insert into core.usuario (tenant_id, nome, email, perfil, senha_hash, sessao_versao)
         values ($1, 'Admin Outro 0146', 'admin.outro@revoga0146.exemplo', 'admin', $2, 0)
         returning id`,
        [TENANT_OUTRO, HASH_TESTE],
      );
      const [vendOutro] = await q<{ id: string }>(
        `insert into core.usuario (tenant_id, nome, email, perfil, senha_hash, sessao_versao)
         values ($1, 'Vendedor Outro 0146', 'vend.outro@revoga0146.exemplo', 'vendedor', $2, 2)
         returning id`,
        [TENANT_OUTRO, HASH_TESTE],
      );

      const sessaoAlvo1 = id(201);
      const sessaoAlvo2 = id(202);
      const sessaoAlvoJaRevogada = id(203);
      const sessaoOutro1 = id(204);
      const sessaoOutro2 = id(205);

      const inseridas = await q<{ id: string; revogado_em: Date | null }>(
        `insert into core.sessao (id, tenant_id, usuario_id, familia_id, token_hash, expira_em, revogado_em)
         values
           ($1, $2, $3, $1, $4, now() + interval '30 days', null),
           ($5, $2, $6, $5, $7, now() + interval '30 days', null),
           ($8, $2, $6, $8, $9, now() + interval '30 days', now() - interval '10 days'),
           ($10, $11, $12, $10, $13, now() + interval '30 days', null),
           ($14, $11, $15, $14, $16, now() + interval '30 days', null)
         returning id, revogado_em`,
        [
          sessaoAlvo1, TENANT_ALVO, adminAlvo!.id, hashToken('a1'),
          sessaoAlvo2, vendAlvo!.id, hashToken('a2'),
          sessaoAlvoJaRevogada, hashToken('a3'),
          sessaoOutro1, TENANT_OUTRO, adminOutro!.id, hashToken('b1'),
          sessaoOutro2, vendOutro!.id, hashToken('b2'),
        ],
      );
      const revogadaAntes = inseridas.find((s) => s.id === sessaoAlvoJaRevogada)!.revogado_em!.toISOString();

      const sidPortalAlvo = (await abrirPortal({ tipo: 'admin_cliente', empresas: [{ tenant_id: TENANT_ALVO, usuario_id: adminAlvo!.id }] })).sessao_id;
      const sidPortalOutro = (await abrirPortal({ tipo: 'admin_cliente', empresas: [{ tenant_id: TENANT_OUTRO, usuario_id: adminOutro!.id }] })).sessao_id;
      const sidSuperAdmin = await criarSuperAdminSessao();

      const resp = SituacaoEmpresaRespostaSchema.parse(
        await portal('select plataforma.sa_inativar_tenant($1, $2, $3) as r', [sidSuperAdmin, TENANT_ALVO, 'inadimplencia']),
      );
      expect(resp).toMatchObject({ tenant_id: TENANT_ALVO, status: 'suspenso', motivo: 'inadimplencia', resultado: 'alterado' });

      // Tenant alvo suspenso; outro tenant intacto
      expect(await q('select id, status from plataforma.tenant where id in ($1, $2) order by id', [TENANT_ALVO, TENANT_OUTRO])).toEqual([
        { id: TENANT_ALVO, status: 'suspenso' },
        { id: TENANT_OUTRO, status: 'ativo' },
      ]);

      // core.sessao: todas as sessões vivas do tenant alvo revogadas; já revogada preservada; outro tenant intacto
      const sessoesAlvo = await q<{ id: string; revogado_em: Date | null }>(
        'select id, revogado_em from core.sessao where tenant_id = $1 order by id',
        [TENANT_ALVO],
      );
      expect(sessoesAlvo).toHaveLength(3);
      expect(sessoesAlvo[0]!.id).toBe(sessaoAlvo1);
      expect(sessoesAlvo[0]!.revogado_em).not.toBeNull();
      expect(sessoesAlvo[1]!.id).toBe(sessaoAlvo2);
      expect(sessoesAlvo[1]!.revogado_em).not.toBeNull();
      expect(sessoesAlvo[2]!.id).toBe(sessaoAlvoJaRevogada);
      expect(sessoesAlvo[2]!.revogado_em?.toISOString()).toBe(revogadaAntes);

      const sessoesOutro = await q<{ id: string; revogado_em: Date | null }>(
        'select id, revogado_em from core.sessao where tenant_id = $1 order by id',
        [TENANT_OUTRO],
      );
      expect(sessoesOutro).toEqual([
        { id: sessaoOutro1, revogado_em: null },
        { id: sessaoOutro2, revogado_em: null },
      ]);

      // core.usuario: sessao_versao incrementado para todos os usuários do tenant alvo; intocado no outro tenant
      const usuariosAlvo = await q<{ id: string; sessao_versao: number }>(
        'select id, sessao_versao from core.usuario where tenant_id = $1 order by email',
        [TENANT_ALVO],
      );
      expect(usuariosAlvo).toEqual([
        { id: adminAlvo!.id, sessao_versao: 1 },
        { id: vendAlvo!.id, sessao_versao: 4 },
      ]);

      const usuariosOutro = await q<{ id: string; sessao_versao: number }>(
        'select id, sessao_versao from core.usuario where tenant_id = $1 order by email',
        [TENANT_OUTRO],
      );
      expect(usuariosOutro).toEqual([
        { id: adminOutro!.id, sessao_versao: 0 },
        { id: vendOutro!.id, sessao_versao: 2 },
      ]);

      // plataforma.portal_sessao: sessão admin_cliente do tenant alvo revogada; outro tenant e super_admin seguem válidos
      const portalAlvo = await q<{ revogada_em: Date | null }>('select revogada_em from plataforma.portal_sessao where id = $1', [sidPortalAlvo]);
      expect(portalAlvo[0]!.revogada_em).not.toBeNull();
      expect((await comoPapel(admin, 'macuxi_portal', 'select * from plataforma.sa_sessao_valida($1)', [sidPortalAlvo])).rowCount).toBe(0);

      const portalOutro = await q<{ revogada_em: Date | null }>('select revogada_em from plataforma.portal_sessao where id = $1', [sidPortalOutro]);
      expect(portalOutro[0]!.revogada_em).toBeNull();
      expect((await comoPapel(admin, 'macuxi_portal', 'select * from plataforma.sa_sessao_valida($1)', [sidPortalOutro])).rowCount).toBe(1);
      expect((await comoPapel(admin, 'macuxi_portal', 'select * from plataforma.sa_sessao_valida($1)', [sidSuperAdmin])).rowCount).toBe(1);

      // Idempotência: chamar de novo retorna sem_mudanca e não incrementa sessao_versao outra vez
      const resp2 = SituacaoEmpresaRespostaSchema.parse(
        await portal('select plataforma.sa_inativar_tenant($1, $2, $3) as r', [sidSuperAdmin, TENANT_ALVO, 'outro']),
      );
      expect(resp2).toEqual({ ...resp, resultado: 'sem_mudanca' });
      const usuariosAlvoApos = await q<{ id: string; sessao_versao: number }>(
        'select id, sessao_versao from core.usuario where tenant_id = $1 order by email',
        [TENANT_ALVO],
      );
      expect(usuariosAlvoApos).toEqual([
        { id: adminAlvo!.id, sessao_versao: 1 },
        { id: vendAlvo!.id, sessao_versao: 4 },
      ]);
    });
  });

  it('preserva SECURITY DEFINER, search_path e privilégios EXECUTE exclusivos do macuxi_portal', async () => {
    const [info] = await q<{
      definer: boolean;
      config: string[] | null;
      portal: boolean;
      app: boolean;
      worker: boolean;
      pub: boolean;
    }>(
      `select p.prosecdef as definer,
              p.proconfig as config,
              has_function_privilege('macuxi_portal', p.oid, 'execute') as portal,
              has_function_privilege('macuxi_app', p.oid, 'execute') as app,
              has_function_privilege('macuxi_worker', p.oid, 'execute') as worker,
              has_function_privilege('public', p.oid, 'execute') as pub
         from pg_proc p
        where p.oid = 'plataforma.sa_inativar_tenant(uuid, uuid, text)'::regprocedure`,
    );
    expect(info).toEqual({
      definer: true,
      config: ['search_path=pg_catalog, plataforma, pg_temp'],
      portal: true,
      app: false,
      worker: false,
      pub: false,
    });
  });
});

describe.skipIf(semBanco())('0146 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;

  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });

  afterAll(async () => {
    await b?.apagar();
  });

  it('up troca apenas o corpo de plataforma.sa_inativar_tenant e down restaura exatamente a definição da 0072', async () => {
    await comAdmin(b.nome, async (c) => {
      const inspecionar = async () =>
        (await c.query<{ def: string; acl: string | null }>(
          `select pg_get_functiondef('plataforma.sa_inativar_tenant(uuid, uuid, text)'::regprocedure) as def,
                  proacl::text as acl
             from pg_proc
            where oid = 'plataforma.sa_inativar_tenant(uuid, uuid, text)'::regprocedure`,
        )).rows[0]!;

      await migrarUp(c, { ate: '0145' });
      const catalogoAntes = await retratoDoCatalogo(c);
      const fnAntes = await inspecionar();
      expect(fnAntes.def).not.toContain('update core.sessao');

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
      const catalogoDepois = await retratoDoCatalogo(c);
      const fnDepois = await inspecionar();
      expect(catalogoDepois).toEqual(catalogoAntes);
      expect(fnDepois.acl).toBe(fnAntes.acl);
      expect(fnDepois.def).toContain('update core.sessao');
      expect(fnDepois.def).toContain('sessao_versao = u.sessao_versao + 1');

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([MIGRACAO]);
      expect(await retratoDoCatalogo(c)).toEqual(catalogoAntes);
      expect(await inspecionar()).toEqual(fnAntes);

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
      expect(await retratoDoCatalogo(c)).toEqual(catalogoDepois);
      expect(await inspecionar()).toEqual(fnDepois);
    });
  });
});
