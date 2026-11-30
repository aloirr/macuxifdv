/**
 * 0111 — e-mail único entre as empresas (T-0209, ADR 0078 D2; RN-CORE-32, RN-CORE-58). Dicionário: docs/banco/core.md e
 * docs/banco/plataforma.md, "0111".
 * - conferência antes de tudo: e-mail vivo repetido entre empresas aborta a 0111 SÓ com o número (sem e-mail nem empresa) e
 *   nada muda;
 * - core.usuario_email_global_uk (lower(btrim(email))) entre os vivos, fora o provisório @sem-email.invalid; o
 *   usuario_email_uk da 0002 fica;
 * - plataforma.tenant_por_email (0 ou 1 linha: id e status da empresa) e plataforma.email_em_outra_empresa (sem contexto =
 *   42501), SECURITY DEFINER com EXECUTE só ao macuxi_app;
 * - integracao.lote_linha_erro_codigo_valido com 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA'.
 * Banco: papel de aplicação sobre a fixture dois-tenants, sempre com ROLLBACK; aborto e up/down num banco efêmero.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODIGOS_ERRO_LINHA } from '../../modules/integracao/contracts/lote';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, listarAplicadas, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comCliente, emTransacao, erroDe, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const m111 = migracoes.find((m) => m.versao === '0111')!;
const anterior = migracoes[migracoes.indexOf(m111) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m111.up);
const down = semComentarios(m111.down);
const FUNCOES = ['plataforma.tenant_por_email(text)', 'plataforma.email_em_outra_empresa(text)'];
const CODIGO_NOVO = 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA';
const CODIGOS_0010 = ['registro_invalido', 'external_id_invalido', 'campo_obrigatorio', 'tipo_invalido', 'formato_invalido', 'valor_fora_da_faixa', 'valor_nao_permitido', 'campo_desconhecido', 'regra_invalida', 'referencia_ausente', 'falha_processamento'];
const codigosDoCheck = (sql: string) => [...(/check \(codigo in \(([^)]*)\)\)/.exec(sql)?.[1] ?? '').matchAll(/'([A-Za-z_]+)'/g)].map((x) => x[1]);

/** Erro do Postgres com o nome da constraint. */
async function erroComConstraint(p: Promise<unknown>): Promise<{ code?: string; constraint?: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    return { code: err.code, constraint: err.constraint };
  }
}

describe('0111 e-mail único entre as empresas (estático)', () => {
  it('nome e posição: 0111_core_usuario_email_global; nenhuma migração anterior cria as 2 funções nem o índice', () => {
    expect(`${m111.versao}_${m111.nome}`).toBe('0111_core_usuario_email_global');
    for (const m of migracoes.filter((x) => x.versao < '0111')) {
      expect(`${m.up}\n${m.down}`, m.versao).not.toMatch(/tenant_por_email|email_em_outra_empresa|usuario_email_global_uk/);
    }
  });

  it('a conferência vem antes de tudo e a mensagem leva só o número', () => {
    const conferencia = up.indexOf('do $$');
    expect(conferencia).toBeGreaterThanOrEqual(0);
    for (const depois of ['create unique index', 'create function', 'alter table']) expect(up.indexOf(depois), depois).toBeGreaterThan(conferencia);
    expect(up).toContain("raise exception '0111: % e-mails repetidos entre empresas; nada foi alterado.', v_n");
    expect(up).toContain("having count(distinct u.tenant_id) > 1");
    expect(up).toContain("pg_catalog.pg_has_role(current_user, 'macuxi_manutencao', 'USAGE')");
  });

  it('índice único parcial global; o usuario_email_uk da 0002 fica', () => {
    expect(up).toContain(
      "create unique index usuario_email_global_uk on core.usuario (lower(btrim(email)))\n  where deleted_at is null and lower(btrim(email)) not like '%@sem-email.invalid';",
    );
    expect(up).not.toMatch(/usuario_email_uk\b/);
    expect(down).not.toMatch(/usuario_email_uk\b/);
  });

  it('as 2 funções: SECURITY DEFINER, stable, pg_temp por último; revoke de PUBLIC e EXECUTE só ao macuxi_app', () => {
    expect(up).toMatch(/create function plataforma\.tenant_por_email\(p_email text\)\n {2}returns table \(tenant_id uuid, status text\)\n {2}language sql stable security definer\n {2}set search_path = pg_catalog, plataforma, pg_temp/);
    expect(up).toMatch(/create function plataforma\.email_em_outra_empresa\(p_email text\)\n {2}returns boolean\n {2}language plpgsql stable security definer\n {2}set search_path = pg_catalog, plataforma, pg_temp/);
    for (const f of FUNCOES) expect(up).toContain(`revoke all on function ${f} from public;`);
    expect([...up.matchAll(/grant ([^;]*);/g)].map((x) => x[1])).toEqual(FUNCOES.map((f) => `execute on function ${f} to macuxi_app`));
    // tenant_por_email devolve só o id e o status da empresa (nada do usuário)
    const corpo = /create function plataforma\.tenant_por_email[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(up)![1]!;
    expect(corpo).toContain('select t.id, t.status');
    expect(corpo).not.toMatch(/senha_hash|u\.id|u\.nome/);
  });

  it('CHECK do código do erro de linha: o da 0010 + o código novo, NOT VALID + VALIDATE; o contrato cabe nele; down volta ao da 0010', () => {
    expect(codigosDoCheck(up)).toEqual([...CODIGOS_0010, CODIGO_NOVO]);
    for (const c of CODIGOS_ERRO_LINHA) expect(codigosDoCheck(up), c).toContain(c);
    expect(up).toContain('alter table integracao.lote_linha_erro validate constraint lote_linha_erro_codigo_valido;');
    expect(codigosDoCheck(down)).toEqual(CODIGOS_0010);
    expect(down).toContain(`update integracao.lote_linha_erro set codigo = 'regra_invalida' where codigo = '${CODIGO_NOVO}';`);
  });

  it('down apaga as 2 funções e o índice', () => {
    for (const f of FUNCOES) expect(down).toContain(`drop function if exists ${f};`);
    expect(down).toContain('drop index if exists core.usuario_email_global_uk;');
  });
});

describe.skipIf(semBanco())('0111 e-mail único entre as empresas (banco, papel de aplicação)', () => {
  let app: pg.Client;
  beforeAll(async () => {
    app = new pg.Client({ connectionString: banco().urlApp });
    await app.connect();
  });
  afterAll(async () => {
    await app?.end();
  });

  const inserir = (tenant: string, email: string, apagado = false) =>
    app.query(
      `insert into core.usuario (tenant_id, nome, email, perfil, deleted_at) values ($1, 'Teste 0111', $2, 'vendedor', ${apagado ? 'now()' : 'null'})`, // hora-fixa-ok: só apaga
      [tenant, email],
    );

  it('fixture sem e-mail vivo repetido entre as empresas', async () => {
    await comCliente(banco().urlAdmin, async (c) => {
      const r = await c.query<{ n: string }>(`select count(*) as n from (select lower(btrim(email)) from core.usuario
         where deleted_at is null and lower(btrim(email)) not like '%@sem-email.invalid' group by 1 having count(distinct tenant_id) > 1) r`);
      expect(r.rows[0]!.n).toBe('0');
    });
  });

  it('unicidade global: o e-mail vivo de A em B dá 23505 no usuario_email_global_uk, sem diferenciar maiúsculas (espaço já cai no usuario_email_formato da 0002)', async () => {
    for (const email of [DOIS_TENANTS.emailVendedor, DOIS_TENANTS.emailVendedor.toUpperCase()]) {
      const e = await erroComConstraint(emTransacao(app, B.tenantId, () => inserir(B.tenantId, email)));
      expect(e, email).toEqual({ code: '23505', constraint: 'usuario_email_global_uk' });
    }
  });

  it('fora da unicidade: o provisório @sem-email.invalid nas duas empresas e o usuário apagado', async () => {
    await comCliente(banco().urlAdmin, async (c) => {
      await c.query('begin');
      try {
        const ins = (tenant: string, email: string, apagado = false) =>
          c.query(`insert into core.usuario (tenant_id, nome, email, perfil, deleted_at) values ($1, 'Teste 0111', $2, 'vendedor', ${apagado ? 'now()' : 'null'})`, [tenant, email]); // hora-fixa-ok: só apaga
        await ins(A.tenantId, 'erp-v0111@sem-email.invalid');
        await ins(B.tenantId, 'erp-v0111@sem-email.invalid');
        await ins(B.tenantId, DOIS_TENANTS.emailVendedor, true); // apagado em B com o e-mail vivo de A
        const r = await c.query<{ n: string }>("select count(*) as n from core.usuario where lower(btrim(email)) in ('erp-v0111@sem-email.invalid', $1)", [DOIS_TENANTS.emailVendedor]);
        expect(r.rows[0]!.n).toBe('4');
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('tenant_por_email sem contexto: 0 ou 1 linha, só (tenant_id, status) da empresa', async () => {
    for (const [email, t] of [[DOIS_TENANTS.emailVendedor, A], [` ${DOIS_TENANTS.emailVendedorB.toUpperCase()} `, B]] as const) {
      const r = await app.query('select * from plataforma.tenant_por_email($1)', [email]);
      expect(r.rows, email).toEqual([{ tenant_id: t.tenantId, status: 'ativo' }]);
      expect(r.fields.map((f) => f.name)).toEqual(['tenant_id', 'status']);
    }
    for (const email of ['ninguem@exemplo.com.br', '', 'erp-v0111@sem-email.invalid']) {
      expect((await app.query('select * from plataforma.tenant_por_email($1)', [email])).rowCount, email).toBe(0);
    }
    expect((await app.query('select * from plataforma.tenant_por_email(null)')).rowCount).toBe(0);
  });

  it('tenant_por_email: usuário apagado e empresa apagada ficam fora; o provisório também (mesmo em duas empresas)', async () => {
    await comCliente(banco().urlAdmin, async (c) => {
      await c.query('begin');
      try {
        await c.query("select set_config('app.tenant_id', $1, true)", [A.tenantId]);
        await c.query("insert into core.usuario (tenant_id, nome, email, perfil) values ($1, 'P', 'prov-0111@sem-email.invalid', 'vendedor'), ($2, 'P', 'prov-0111@sem-email.invalid', 'vendedor')", [A.tenantId, B.tenantId]);
        const porEmail = async (e: string) => (await c.query('select * from plataforma.tenant_por_email($1)', [e])).rows;
        expect(await porEmail('prov-0111@sem-email.invalid')).toEqual([]);
        await c.query('update core.usuario set deleted_at = now() where id = $1', [B.usuarios.vendedor]); // hora-fixa-ok: só apaga
        expect(await porEmail(DOIS_TENANTS.emailVendedorB)).toEqual([]);
        expect(await porEmail(DOIS_TENANTS.emailVendedor)).toEqual([{ tenant_id: A.tenantId, status: 'ativo' }]);
        await c.query('update plataforma.tenant set deleted_at = now() where id = $1', [A.tenantId]); // hora-fixa-ok: só apaga
        expect(await porEmail(DOIS_TENANTS.emailVendedor)).toEqual([]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('email_em_outra_empresa: sem contexto = 42501; o e-mail de A é "outra empresa" em B e não em A; provisório e vazio = false', async () => {
    for (const ctx of [null, '']) {
      const e = await erroDe(emTransacao(app, ctx, () => app.query('select plataforma.email_em_outra_empresa($1)', [DOIS_TENANTS.emailVendedor])));
      expect(e?.code, String(ctx)).toBe('42501');
    }
    const em = (tenant: string, email: string | null) =>
      emTransacao(app, tenant, async () => (await app.query<{ r: boolean }>('select plataforma.email_em_outra_empresa($1) as r', [email])).rows[0]!.r);
    expect(await em(B.tenantId, DOIS_TENANTS.emailVendedor)).toBe(true);
    expect(await em(B.tenantId, ` ${DOIS_TENANTS.emailVendedor.toUpperCase()} `)).toBe(true);
    expect(await em(A.tenantId, DOIS_TENANTS.emailVendedor)).toBe(false);
    expect(await em(A.tenantId, DOIS_TENANTS.emailVendedorB)).toBe(true);
    expect(await em(A.tenantId, 'ninguem@exemplo.com.br')).toBe(false);
    expect(await em(A.tenantId, '')).toBe(false);
    expect(await em(A.tenantId, null)).toBe(false);
    // provisório: em B existe o mesmo provisório gravado em A nesta transação, e mesmo assim é false
    await emTransacao(app, A.tenantId, async () => {
      await inserir(A.tenantId, 'erp-x0111@sem-email.invalid');
      await app.query("select set_config('app.tenant_id', $1, true)", [B.tenantId]);
      expect((await app.query<{ r: boolean }>('select plataforma.email_em_outra_empresa($1) as r', ['erp-x0111@sem-email.invalid'])).rows[0]!.r).toBe(false);
    });
  });

  it('EXECUTE só ao macuxi_app (nem PUBLIC, nem worker, portal ou leitura)', async () => {
    await comCliente(banco().urlAdmin, async (c) => {
      for (const f of FUNCOES) {
        const r = await c.query<{ papel: string }>(
          `select coalesce(r.rolname, 'PUBLIC') as papel
             from pg_proc p, aclexplode(p.proacl) a left join pg_roles r on r.oid = a.grantee
            where p.oid = $1::regprocedure and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner`,
          [f],
        );
        expect(r.rows.map((x) => x.papel), f).toEqual(['macuxi_app']);
        const d = await c.query<{ prosecdef: boolean; provolatile: string }>('select prosecdef, provolatile from pg_proc where oid = $1::regprocedure', [f]);
        expect(d.rows[0], f).toEqual({ prosecdef: true, provolatile: 's' });
      }
    });
  });

  it('o lote aceita o código novo no erro de linha', async () => {
    await comCliente(banco().urlAdmin, async (c) => {
      const r = await c.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'lote_linha_erro_codigo_valido'");
      expect(r.rows[0]!.def).toContain(`'${CODIGO_NOVO}'::text`);
    });
  });
});

describe.skipIf(semBanco())('0111 aborto e up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('e-mail repetido entre duas empresas: aborta só com o número e nada muda; resolvido, sobe; down volta ao catálogo; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const T1 = 'a0111000-0000-4000-8000-000000000001';
      const T2 = 'a0111000-0000-4000-8000-000000000002';
      await c.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 'empresa0111a', 'Um'), ($2, 'empresa0111b', 'Dois')", [T1, T2]);
      const usuario = (tenant: string, email: string, apagado = false) =>
        c.query<{ id: string }>(`insert into core.usuario (tenant_id, nome, email, perfil, deleted_at) values ($1, 'U', $2, 'vendedor', ${apagado ? 'now()' : 'null'}) returning id`, [tenant, email]); // hora-fixa-ok: só apaga
      const repetido = (await usuario(T1, 'pessoa.x0111@exemplo.com.br')).rows[0]!.id;
      await usuario(T2, 'Pessoa.X0111@Exemplo.com.br');
      await usuario(T1, 'erp-1@sem-email.invalid');
      await usuario(T2, 'erp-1@sem-email.invalid');
      await usuario(T1, 'apagado@exemplo.com.br', true);
      await usuario(T2, 'apagado@exemplo.com.br');
      await usuario(T1, 'mesma.empresa@exemplo.com.br', true);
      await usuario(T1, 'mesma.empresa@exemplo.com.br');

      const antes = await retratoDoCatalogo(c);
      const e = await erroDe(migrarUp(c, { ate: '0111' }));
      expect(e?.message).toBe('Falha ao aplicar 0111_core_usuario_email_global.up.sql: 0111: 1 e-mails repetidos entre empresas; nada foi alterado.');
      for (const proibido of ['pessoa', 'x0111', 'exemplo', T1, T2, 'empresa0111']) expect(e?.message).not.toContain(proibido);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      expect((await listarAplicadas(c)).map((a) => a.versao)).not.toContain('0111');

      // resolvido (o repetido de T1 apagado): sobe
      await c.query('update core.usuario set deleted_at = now() where id = $1', [repetido]); // hora-fixa-ok: só apaga
      expect((await migrarUp(c, { ate: '0111' })).aplicadas).toEqual(['0111_core_usuario_email_global']);
      const depois = await retratoDoCatalogo(c);
      const nome = (l: string) => l.split(' ').slice(0, 2).join(' ');
      expect(depois.filter((l) => !antes.includes(l)).map(nome).sort()).toEqual([
        'con integracao.lote_linha_erro_codigo_valido',
        'fn plataforma.email_em_outra_empresa(p_email',
        'fn plataforma.tenant_por_email(p_email',
        'idx core',
        'rel core.usuario_email_global_uk',
      ]);
      expect(antes.filter((l) => !depois.includes(l)).map(nome)).toEqual(['con integracao.lote_linha_erro_codigo_valido']);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0111_core_usuario_email_global']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m111.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0111' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
