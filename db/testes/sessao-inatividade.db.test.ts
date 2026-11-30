/**
 * 0113 — início e último uso da sessão do BKO e do portal (v1.0.44, T-0211, ADR 0079 D3, D4, D7 e D7a; RN-CORE-82). Dicionário:
 * docs/banco/core.md e docs/banco/plataforma.md, "0113". O que o BANCO garante:
 * - core.sessao: canal ('app' por padrão; 'web' só com iniciada_em e ultimo_uso_em; ultimo_uso_em >= iniciada_em). O INSERT de
 *   hoje, sem as colunas, continua valendo e grava 'app' (D6: Campo e Gestão não mudam);
 * - preenchimento sem anistia: linha viva sem aparelho = 'web', iniciada_em = menor created_at da família (no mesmo tenant),
 *   ultimo_uso_em = created_at da própria linha; usada, revogada, vencida ou com aparelho fica 'app', com os tempos nulos;
 * - sa_sessao_valida: mesma assinatura, só leitura (não grava ultimo_uso_em), devolve criada_em e ultimo_uso_em;
 * - sa_marcar_uso_portal: grava now() só na sessão viva pedida e devolve o valor; inválida 28000;
 * - as 2: SECURITY DEFINER, search_path fixo com pg_temp por último, EXECUTE só ao macuxi_portal;
 * - up/down volta exatamente ao catálogo, ao texto e aos grants anteriores.
 * Estático (sempre) + banco (fixture dois-tenants, sempre com ROLLBACK; up/down num banco efêmero).
 */
import crypto from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0113, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, HASH_TESTE, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const VERSAO = '0113';
const m113 = migracoes.find((m) => m.versao === VERSAO)!;
const ANTERIOR = migracoes[migracoes.indexOf(m113) - 1]!.versao;
const m077 = migracoes.find((m) => m.versao === '0077')!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m113.up);
const down = semComentarios(m113.down);
const A = DOIS_TENANTS.A.tenantId;
const B = DOIS_TENANTS.B.tenantId;
const ADMIN_A = DOIS_TENANTS.A.usuarios.admin;
const ADMIN_B = DOIS_TENANTS.B.usuarios.admin;
const SEM_SESSAO = '00000000-0000-4000-8000-000000000113';
const VALIDA = 'plataforma.sa_sessao_valida(uuid)';
const MARCAR = 'plataforma.sa_marcar_uso_portal(uuid)';
const hash = () => crypto.randomBytes(32).toString('hex');

/** Bloco `create function <nome>(` ... `$$;` do texto. */
function funcao(sql: string, nome: string): string {
  const i = sql.indexOf(`create function ${nome}(`);
  if (i < 0) return '';
  return sql.slice(i, sql.indexOf('$$;', sql.indexOf('$$', i) + 2) + 3);
}

describe('0113 sessão por inatividade (estático)', () => {
  it('nome; 3 colunas e 3 checks em core.sessao; preenchimento só da linha viva sem aparelho; SELECT do macuxi_leitura', () => {
    expect(m113.nome).toBe('core_sessao_inatividade');
    expect(up).toContain("alter table core.sessao add column canal text not null default 'app';");
    expect(up).toContain('alter table core.sessao add column iniciada_em timestamptz;');
    expect(up).toContain('alter table core.sessao add column ultimo_uso_em timestamptz;');
    expect(up).toContain("check (canal in ('app', 'web'))");
    expect(up).toMatch(/sessao_web_tempos\s+check \(canal = 'app' or \(iniciada_em is not null and ultimo_uso_em is not null\)\)/);
    expect(up).toContain('sessao_uso_depois_do_inicio check (ultimo_uso_em >= iniciada_em)');
    expect(up).toMatch(/s\.revogado_em is null and s\.usado_em is null and s\.expira_em > now\(\) and s\.dispositivo_id is null/);
    expect(up).toContain('grant select (canal, iniciada_em, ultimo_uso_em) on core.sessao to macuxi_leitura;');
    expect(up).not.toMatch(/create (unique )?index|create policy|create table/);
    for (const c of ['ultimo_uso_em', 'iniciada_em', 'canal']) expect(down).toContain(`alter table core.sessao drop column if exists ${c};`);
  });

  it('sa_sessao_valida só leitura (sem update, volatile como na 0077) com criada_em e ultimo_uso_em; sa_marcar_uso_portal nova; DEFINER, search_path fixo, EXECUTE só ao portal', () => {
    const valida = funcao(up, 'plataforma.sa_sessao_valida');
    expect(valida).toMatch(/criada_em timestamptz, ultimo_uso_em timestamptz\)\s+language sql volatile security definer\s+set search_path = pg_catalog, plataforma, pg_temp\s/);
    expect(valida).not.toMatch(/\bupdate\b|\binsert\b|\bdelete\b/);
    const marcar = funcao(up, 'plataforma.sa_marcar_uso_portal');
    expect(marcar).toMatch(/returns timestamptz\s+language plpgsql volatile security definer\s+set search_path = pg_catalog, plataforma, pg_temp\s/);
    expect(marcar).toContain("errcode = '28000'");
    for (const f of [VALIDA, MARCAR]) {
      expect(up).toContain(`revoke all on function ${f} from public, macuxi_app, macuxi_worker;`);
      expect(up).toContain(`grant execute on function ${f} to macuxi_portal;`);
    }
    expect(up.match(/\bgrant execute\b/g)).toHaveLength(2);
    expect(up.match(/\bcreate function\b/g)).toHaveLength(2);
    expect(FUNCOES_SA_0113).toEqual([MARCAR]);
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0113, VALIDA]));
  });

  it('down: apaga a sa_marcar_uso_portal e volta a sa_sessao_valida ao texto exato da 0077, com os grants', () => {
    expect(down).toContain(`drop function if exists ${MARCAR};`);
    const de077 = funcao(m077.up, 'plataforma.sa_sessao_valida');
    expect(de077).toContain('set ultimo_uso_em = now()');
    expect(funcao(m113.down, 'plataforma.sa_sessao_valida')).toBe(de077);
    expect(down).toContain(`revoke all on function ${VALIDA} from public, macuxi_app, macuxi_worker;`);
    expect(down).toContain(`grant execute on function ${VALIDA} to macuxi_portal;`);
  });
});

describe.skipIf(semBanco())('0113 sessão por inatividade (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query<T>(sql, params)).rows;
  const portal = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => comoPapel<T>(admin, 'macuxi_portal', sql, params).then((r) => r.rows);
  /** Sessão do portal de admin do cliente na empresa dada, aberta há 2 h, com o último uso há 30 min. */
  async function sessaoPortal(t: string, u: string) {
    const sid = (await portal<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify({ tipo: 'admin_cliente', empresas: [{ tenant_id: t, usuario_id: u }] })]))[0]!.sessao_id;
    await q("update plataforma.portal_sessao set criada_em = now() - interval '2 hours', ultimo_uso_em = now() - interval '30 minutes', expira_em = now() + interval '6 hours' where id = $1", [sid]);
    return sid;
  }
  const usoDe = async (sid: string) => (await q<{ u: Date }>('select ultimo_uso_em as u from plataforma.portal_sessao where id = $1', [sid]))[0]!.u;
  const agora = async () => (await q<{ t: Date }>('select now() as t'))[0]!.t;

  it('core.sessao: o INSERT de hoje grava app sem tempos; web exige início e uso, uso >= início; canal fora da lista 23514', async () => {
    await emTransacao(admin, null, async () => {
      const ins = (extra: string, valores: string) =>
        `insert into core.sessao (tenant_id, usuario_id, familia_id, token_hash, expira_em${extra}) values ($1, $2, gen_random_uuid(), $3, now() + interval '30 days'${valores}) returning canal, iniciada_em, ultimo_uso_em`;
      expect(await q(ins('', ''), [A, ADMIN_A, hash()])).toEqual([{ canal: 'app', iniciada_em: null, ultimo_uso_em: null }]);
      const t = await agora();
      expect(await q(ins(', canal, iniciada_em, ultimo_uso_em', ", 'web', now(), now()"), [A, ADMIN_A, hash()])).toEqual([{ canal: 'web', iniciada_em: t, ultimo_uso_em: t }]);
      for (const [extra, valores] of [
        [', canal', ", 'web'"],
        [', canal, iniciada_em', ", 'web', now()"],
        [', canal, iniciada_em, ultimo_uso_em', ", 'web', now(), now() - interval '1 minute'"],
        [', canal', ", 'gestao'"],
      ] as const) {
        expect((await erroNoSavepoint(admin, ins(extra, valores), [A, ADMIN_A, hash()]))?.code, `${extra} ${valores}`).toBe('23514');
      }
    });
  });

  it('macuxi_app grava e lê as colunas só no próprio tenant (RLS); o macuxi_leitura lê as 3 colunas novas', async () => {
    await emTransacao(admin, null, async () => {
      const id = (await comoPapel<{ id: string }>(admin, 'macuxi_app', "insert into core.sessao (tenant_id, usuario_id, familia_id, token_hash, expira_em, canal, iniciada_em, ultimo_uso_em) values ($1, $2, gen_random_uuid(), $3, now() + interval '30 days', 'web', now(), now()) returning id", [A, ADMIN_A, hash()], A)).rows[0]!.id;
      expect((await comoPapel(admin, 'macuxi_app', 'select canal from core.sessao where id = $1', [id], B)).rows).toEqual([]);
      expect((await comoPapel(admin, 'macuxi_app', "update core.sessao set ultimo_uso_em = now() where id = $1 returning id", [id], B)).rows).toEqual([]);
      expect((await comoPapel(admin, 'macuxi_leitura', 'select canal, iniciada_em is not null as i, ultimo_uso_em is not null as u from core.sessao where id = $1', [id], A)).rows).toEqual([{ canal: 'web', i: true, u: true }]);
    });
  });

  it('sa_sessao_valida: só leitura, devolve criada_em e ultimo_uso_em; inválida = 0 linhas', async () => {
    await emTransacao(admin, null, async () => {
      const sid = await sessaoPortal(A, ADMIN_A);
      const antes = await usoDe(sid);
      const linha = (await portal<Record<string, unknown>>('select * from plataforma.sa_sessao_valida($1)', [sid]))[0]!;
      expect(Object.keys(linha)).toEqual(['tipo', 'super_admin_id', 'tenant_id', 'usuario_id', 'expira_em', 'sem_filial', 'criada_em', 'ultimo_uso_em']);
      expect(linha).toMatchObject({ tipo: 'admin_cliente', tenant_id: A, usuario_id: ADMIN_A, ultimo_uso_em: antes });
      expect((linha.criada_em as Date).getTime()).toBe((await agora()).getTime() - 2 * 3600_000);
      expect(await usoDe(sid)).toEqual(antes);
      expect(await portal('select * from plataforma.sa_sessao_valida($1)', [SEM_SESSAO])).toEqual([]);
    });
  });

  it('sa_marcar_uso_portal: grava now() só na sessão pedida e devolve o valor; a do tenant B fica; revogada ou inexistente 28000', async () => {
    await emTransacao(admin, null, async () => {
      const sid = await sessaoPortal(A, ADMIN_A);
      const sidB = await sessaoPortal(B, ADMIN_B);
      const usoB = await usoDe(sidB);
      const t = await agora();
      expect(await portal('select plataforma.sa_marcar_uso_portal($1) as u', [sid])).toEqual([{ u: t }]);
      expect(await usoDe(sid)).toEqual(t);
      expect(await usoDe(sidB)).toEqual(usoB);
      expect((await erroDe(portal('select plataforma.sa_marcar_uso_portal($1)', [SEM_SESSAO])))?.code).toBe('28000');
      await portal('select plataforma.sa_revogar($1)', [sidB]);
      expect((await erroDe(portal('select plataforma.sa_marcar_uso_portal($1)', [sidB])))?.code).toBe('28000');
      expect(await usoDe(sidB)).toEqual(usoB);
    });
  });

  it('conformidade: as 2 são SECURITY DEFINER com search_path fixo (pg_temp por último); EXECUTE só ao macuxi_portal; app e worker 42501', async () => {
    await emTransacao(admin, null, async () => {
      for (const f of [VALIDA, MARCAR]) {
        expect(await q(`select p.prosecdef as definer, p.proconfig as config from pg_proc p where p.oid = $1::regprocedure`, [f]), f).toEqual([{ definer: true, config: ['search_path=pg_catalog, plataforma, pg_temp'] }]);
        expect(await q(`select has_function_privilege('macuxi_portal', $1, 'EXECUTE') as p, has_function_privilege('macuxi_app', $1, 'EXECUTE') as a, has_function_privilege('macuxi_worker', $1, 'EXECUTE') as w, has_function_privilege('macuxi_leitura', $1, 'EXECUTE') as l, has_function_privilege('public', $1, 'EXECUTE') as pub`, [f]), f).toEqual([{ p: true, a: false, w: false, l: false, pub: false }]);
      }
      expect(await q(`select provolatile as v from pg_proc where oid = $1::regprocedure`, [VALIDA])).toEqual([{ v: 'v' }]);
      for (const papel of ['macuxi_app', 'macuxi_worker', 'macuxi_leitura']) {
        expect((await erroDe(comoPapel(admin, papel, 'select plataforma.sa_marcar_uso_portal(null)', [], A)))?.code, papel).toBe('42501');
      }
    });
  });
});

describe.skipIf(semBanco())('0113 sessão por inatividade (preenchimento e up/down, banco efêmero)', () => {
  let b: BancoDeTeste;
  const T1 = 'cccccccc-0000-4000-8000-000000001131';
  const T2 = 'cccccccc-0000-4000-8000-000000001132';
  const U1 = 'cccccccc-0113-4000-8000-000000000101';
  const U2 = 'cccccccc-0113-4000-8000-000000000102';
  const D1 = 'cccccccc-0113-4000-8000-000000000201';
  const FAM = 'cccccccc-0113-4000-8000-000000000301'; // a mesma família nos 2 tenants: o início não mistura tenants
  const S = {
    webUsada: 'cccccccc-0113-4000-8000-000000000401', // T1/FAM, login há 5 h, já rotacionada
    webViva: 'cccccccc-0113-4000-8000-000000000402', // T1/FAM, rotação há 30 min -> web (início 5 h, uso 30 min)
    app: 'cccccccc-0113-4000-8000-000000000403', // com aparelho -> app
    revogada: 'cccccccc-0113-4000-8000-000000000404', // sem aparelho, revogada -> app
    vencida: 'cccccccc-0113-4000-8000-000000000405', // sem aparelho, vencida -> app
    antiga: 'cccccccc-0113-4000-8000-000000000406', // sem aparelho, login há 13 h, nunca rotacionada -> web (cai no teto)
    t2: 'cccccccc-0113-4000-8000-000000000407', // T2/FAM, login há 1 h -> web (início 1 h, não o de T1)
  };
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('preenchimento sem anistia (linha viva sem aparelho = web, início da família no tenant); down volta ao catálogo, ao texto e aos grants; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: ANTERIOR });
      const funcoes = async () =>
        (
          await c.query<{ f: string; src: string; vol: string; acl: string }>(
            `select p.oid::regprocedure::text as f, p.prosrc as src, p.provolatile as vol, coalesce(p.proacl::text, '') as acl
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'plataforma' and p.proname in ('sa_sessao_valida', 'sa_marcar_uso_portal') order by 1`,
          )
        ).rows;
      const colunas = async () =>
        (await c.query<{ x: string }>("select grantee || ' ' || column_name || ' ' || privilege_type as x from information_schema.column_privileges where table_schema = 'core' and table_name = 'sessao' and grantee = 'macuxi_leitura' order by 1")).rows.map((r) => r.x);
      const antes = { catalogo: await retratoDoCatalogo(c), funcoes: await funcoes(), colunas: await colunas() };

      for (const [t, cod] of [[T1, 'antigo1131'], [T2, 'antigo1132']] as const) {
        await c.query('insert into plataforma.tenant (id, codigo, nome) values ($1, $2, $2)', [t, cod]);
      }
      for (const [u, t, email] of [[U1, T1, 'u1131@exemplo.com.br'], [U2, T2, 'u1132@exemplo.com.br']] as const) {
        await c.query("insert into core.usuario (id, tenant_id, nome, email, perfil, senha_hash) values ($1, $2, 'Pessoa', $3, 'analista', $4)", [u, t, email, HASH_TESTE]);
      }
      await c.query('insert into core.dispositivo (id, tenant_id, usuario_id) values ($1, $2, $3)', [D1, T1, U1]);
      const sessao = (id: string, t: string, u: string, fam: string, criadaHa: string, extra: { disp?: string; usada?: boolean; revogada?: boolean; vencida?: boolean } = {}) =>
        c.query(
          `insert into core.sessao (id, tenant_id, usuario_id, familia_id, token_hash, dispositivo_id, expira_em, usado_em, revogado_em, created_at, updated_at)
           values ($1, $2, $3, $4, $5, $6, case when $9 then now() - interval '1 minute' else now() + interval '30 days' end,
                   case when $7 then now() - interval '30 minutes' end, case when $8 then now() end, now() - $10::interval, now() - $10::interval)`,
          [id, t, u, fam, hash(), extra.disp ?? null, extra.usada ?? false, extra.revogada ?? false, extra.vencida ?? false, criadaHa],
        );
      await sessao(S.webUsada, T1, U1, FAM, '5 hours', { usada: true });
      await sessao(S.webViva, T1, U1, FAM, '30 minutes');
      await sessao(S.app, T1, U1, crypto.randomUUID(), '2 hours', { disp: D1 });
      await sessao(S.revogada, T1, U1, crypto.randomUUID(), '2 hours', { revogada: true });
      await sessao(S.vencida, T1, U1, crypto.randomUUID(), '40 days', { vencida: true });
      await sessao(S.antiga, T1, U1, crypto.randomUUID(), '13 hours');
      await sessao(S.t2, T2, U2, FAM, '1 hour');

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([`${VERSAO}_core_sessao_inatividade`]);
      const depois = { catalogo: await retratoDoCatalogo(c), funcoes: await funcoes(), colunas: await colunas() };
      expect(antes.catalogo.filter((x) => !depois.catalogo.includes(x))).toEqual([]);
      expect(depois.catalogo.filter((x) => !antes.catalogo.includes(x))).toEqual([
        "col core.sessao.canal text nn=true",
        'col core.sessao.iniciada_em timestamp with time zone nn=false',
        'col core.sessao.ultimo_uso_em timestamp with time zone nn=false',
        "con core.sessao_canal_valido CHECK ((canal = ANY (ARRAY['app'::text, 'web'::text])))",
        "con core.sessao_uso_depois_do_inicio CHECK ((ultimo_uso_em >= iniciada_em))",
        "con core.sessao_web_tempos CHECK (((canal = 'app'::text) OR ((iniciada_em IS NOT NULL) AND (ultimo_uso_em IS NOT NULL))))",
        'fn plataforma.sa_marcar_uso_portal(p_sid uuid)',
      ]);
      expect(depois.colunas.filter((x) => !antes.colunas.includes(x))).toEqual(['macuxi_leitura canal SELECT', 'macuxi_leitura iniciada_em SELECT', 'macuxi_leitura ultimo_uso_em SELECT']);

      const estado = async () =>
        (
          await c.query<{ id: string; canal: string; inicio: string | null; uso: string | null }>(
            `select id, canal, round(extract(epoch from now() - iniciada_em) / 60)::text as inicio, round(extract(epoch from now() - ultimo_uso_em) / 60)::text as uso
               from core.sessao where id = any($1::uuid[]) order by id`,
            [Object.values(S)],
          )
        ).rows;
      const esperado = [
        { id: S.webUsada, canal: 'app', inicio: null, uso: null },
        { id: S.webViva, canal: 'web', inicio: '300', uso: '30' },
        { id: S.app, canal: 'app', inicio: null, uso: null },
        { id: S.revogada, canal: 'app', inicio: null, uso: null },
        { id: S.vencida, canal: 'app', inicio: null, uso: null },
        { id: S.antiga, canal: 'web', inicio: '780', uso: '780' },
        { id: S.t2, canal: 'web', inicio: '60', uso: '60' },
      ];
      expect(await estado()).toEqual(esperado);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${VERSAO}_core_sessao_inatividade`]);
      expect({ catalogo: await retratoDoCatalogo(c), funcoes: await funcoes(), colunas: await colunas() }).toEqual(antes);
      await c.query(m113.down); // idempotente
      expect(await retratoDoCatalogo(c)).toEqual(antes.catalogo);

      await migrarUp(c, { ate: VERSAO });
      expect({ catalogo: await retratoDoCatalogo(c), funcoes: await funcoes(), colunas: await colunas() }).toEqual(depois);
      expect(await estado()).toEqual(esperado);
    });
  });
});
