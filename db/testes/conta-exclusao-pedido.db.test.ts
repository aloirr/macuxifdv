/**
 * 0120 — pedido de exclusão da conta feito pelo próprio usuário (T-0221; desenho docs/desenho/T-0221.md §3.5 e §3.8; ADR 0088;
 * RN-CORE-97). Dicionário: docs/banco/core.md ("0120"). O que o BANCO garante:
 * - colunas comuns (regra 5) e as do desenho, com o espelho Drizzle igual;
 * - RN-CORE-97 (b): no máximo um pedido aberto ('pedida', vivo) por usuário — índice único parcial conta_exclusao_pedido_aberto_uk;
 *   o decidido ou o apagado não conta, e o pedido de outro usuário ou de outro tenant também não;
 * - RN-CORE-97 (c): recusa só com motivo (10..500) e decisão (quem e quando) só fora de 'pedida' (23514);
 * - isolamento entre os dois tenants pela RLS (macuxi_app não lê, não grava e não muda linha do outro tenant) e sem DELETE físico;
 * - RN-CORE-97 (e): DELETE da localização (core.ponto_trajeto e core.deslocamento_dia) pelo macuxi_app só no próprio tenant e só
 *   de usuário inativo e sem senha (política restritiva so_anonimizado); o tenant A não apaga linha de B.
 * O número é provisório e o teste acha a migração pelo nome. Estático na sessão; banco (fixture, ROLLBACK) e up/down num banco efêmero.
 */
import pg from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemCore from '../../modules/core/db/nuvem';
import { DOIS_TENANTS, EXCLUSOES_CONTA_FIXTURE, ORDEM_TABELAS, RASTREAMENTO_FIXTURE, T0170_FIXTURE } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { TABELAS_FORA_DO_SYNC, TABELAS_SEM_LEITURA, TABELAS_SO_POR_FUNCAO } from '../src/excecoes';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, retratoDoCatalogo } from './util';

const NOME = 'core_conta_exclusao_pedido';
const migracoes = lerMigracoes();
const m = migracoes.find((x) => x.nome === NOME)!;
const anterior = migracoes[migracoes.indexOf(m) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m.up);
const down = semComentarios(m.down);
const umaLinha = up.replace(/\s+/g, ' ');
const TABELA = 'core.conta_exclusao_pedido';
const LOCALIZACAO = ['core.ponto_trajeto', 'core.deslocamento_dia'] as const;
const corpo = new RegExp(`create table ${TABELA.replace('.', '\\.')} \\(([\\s\\S]*?)\\n\\);`).exec(up)?.[1] ?? '';
const colunasDoSql = [...corpo.matchAll(/^\s+([a-z_]+)\s+(?:uuid|text|timestamptz)\b/gm)].map((x) => x[1]!);

describe('0120 pedido de exclusão da conta (estático)', () => {
  it('nome com up e down; a migração existe uma vez só', () => {
    expect(m).toBeDefined();
    expect(migracoes.filter((x) => x.nome === NOME)).toHaveLength(1);
    expect(m.down.length).toBeGreaterThan(0);
  });

  it('regra 5 e §3.5: colunas comuns e as do desenho; espelho Drizzle igual; FKs, CHECKs e índices', () => {
    expect(colunasDoSql).toEqual([
      'id', 'tenant_id', 'usuario_id', 'origem', 'situacao', 'motivo_recusa', 'pedida_em', 'decidida_por', 'decidida_em',
      'created_at', 'updated_at', 'deleted_at', 'external_id',
    ]);
    expect(getTableConfig(nuvemCore.contaExclusaoPedido).columns.map((c) => c.name).sort()).toEqual([...colunasDoSql].sort());
    expect(nuvemCore.ORIGENS_CONTA_EXCLUSAO_BANCO).toEqual(['app', 'web']);
    expect(nuvemCore.SITUACOES_CONTA_EXCLUSAO_BANCO).toEqual(['pedida', 'executada', 'recusada']);
    for (const trecho of [
      "situacao text not null default 'pedida'",
      'pedida_em timestamptz not null',
      'constraint conta_exclusao_pedido_tenant_id_uk unique (tenant_id, id)',
      'constraint conta_exclusao_pedido_usuario_fk foreign key (tenant_id, usuario_id) references core.usuario (tenant_id, id)',
      'constraint conta_exclusao_pedido_decidida_por_fk foreign key (tenant_id, decidida_por) references core.usuario (tenant_id, id)',
      "constraint conta_exclusao_pedido_origem_valida check (origem in ('app', 'web'))",
      "constraint conta_exclusao_pedido_situacao_valida check (situacao in ('pedida', 'executada', 'recusada'))",
      "create unique index conta_exclusao_pedido_aberto_uk on core.conta_exclusao_pedido (tenant_id, usuario_id) where situacao = 'pedida' and deleted_at is null;",
      'create unique index conta_exclusao_pedido_external_uk on core.conta_exclusao_pedido (tenant_id, external_id) where external_id is not null and deleted_at is null;',
      'create trigger conta_exclusao_pedido_updated_at before update on core.conta_exclusao_pedido for each row execute function plataforma.definir_updated_at();',
    ]) expect(umaLinha, trecho).toContain(trecho);
    // nenhuma função SECURITY DEFINER nova: a lista das sa_* e o kit do Conector não mudam
    expect(up).not.toMatch(/create (or replace )?function/);
  });

  it('RLS enable + force, isolamento_tenant, manutencao e leitura; app select, insert e update (sem delete); fora do sync', () => {
    expect(up).toContain(`alter table ${TABELA} enable row level security;`);
    expect(up).toContain(`alter table ${TABELA} force row level security;`);
    expect(umaLinha).toContain(`create policy isolamento_tenant on ${TABELA} for all to macuxi_app using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());`);
    expect(up).toContain(`create policy manutencao on ${TABELA} for all to macuxi_manutencao using (true) with check (true);`);
    expect(up).toContain(`create policy leitura on ${TABELA} for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());`);
    expect([...up.matchAll(/grant ([a-z, ]+) on core\.conta_exclusao_pedido to macuxi_app;/g)].map((x) => x[1])).toEqual(['select, insert, update']);
    expect(up).not.toMatch(/grant [^;]* on core\.conta_exclusao_pedido to (macuxi_worker|macuxi_portal)/);
    expect(TABELAS_FORA_DO_SYNC as readonly string[]).toContain(TABELA);
    expect(TABELAS_SO_POR_FUNCAO as readonly string[]).not.toContain(TABELA);
    expect(TABELAS_SEM_LEITURA as readonly string[]).not.toContain(TABELA);
    expect(ORDEM_TABELAS as readonly string[]).toContain(TABELA);
  });

  it('RN-CORE-97 (e): DELETE da localização só ao macuxi_app, com a política restritiva so_anonimizado nas 2 tabelas', () => {
    for (const t of LOCALIZACAO) {
      const rel = t.slice(5);
      expect(umaLinha).toContain(`create policy so_anonimizado on ${t} as restrictive for delete to macuxi_app using (exists (select 1 from core.usuario u where u.tenant_id = ${rel}.tenant_id and u.id = ${rel}.usuario_id and not u.ativo and u.senha_hash is null and u.senha_temporaria_hash is null));`);
      expect([...up.matchAll(new RegExp(`grant ([a-z, ]+) on ${t.replace('.', '\\.')} to ([a-z_]+);`, 'g'))].map((x) => `${x[1]} ${x[2]}`)).toEqual(['delete macuxi_app']);
    }
  });

  it('down idempotente tira o DELETE e a política da localização e apaga a tabela, sem criar nada', () => {
    expect(down.trim().split(/\n/)).toEqual([
      'revoke delete on core.deslocamento_dia from macuxi_app;',
      'drop policy if exists so_anonimizado on core.deslocamento_dia;',
      'revoke delete on core.ponto_trajeto from macuxi_app;',
      'drop policy if exists so_anonimizado on core.ponto_trajeto;',
      `drop table if exists ${TABELA};`,
    ]);
  });
});

describe.skipIf(semBanco())('0120 pedido de exclusão da conta (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const A = DOIS_TENANTS.A;
  const B = DOIS_TENANTS.B;
  const F = EXCLUSOES_CONTA_FIXTURE;
  const app = <T extends pg.QueryResultRow = Record<string, unknown>>(tenant: string, sql: string, params: unknown[] = []) =>
    comoPapel<T>(admin, 'macuxi_app', sql, params, tenant);
  const INS = `insert into ${TABELA} (id, tenant_id, usuario_id, origem, pedida_em) values ($1, $2, $3, $4, now())`;
  let n = 0;
  const novoId = () => `cccccccc-0221-4000-8000-${String(++n).padStart(12, '0')}`;

  it('fixture: A com o pedido aberto da assistente e B com o recusado do vendedor-B (teste de vazamento)', async () => {
    await emTransacao(admin, null, async () => {
      const r = await admin.query(`select id, tenant_id, usuario_id, origem, situacao, decidida_por from ${TABELA} where id = any($1) order by tenant_id`, [[F.A, F.B]]);
      expect(r.rows).toEqual([
        { id: F.A, tenant_id: A.tenantId, usuario_id: A.usuarios.assistente, origem: 'app', situacao: 'pedida', decidida_por: null },
        { id: F.B, tenant_id: B.tenantId, usuario_id: B.usuarios.vendedor, origem: 'web', situacao: 'recusada', decidida_por: B.usuarios.admin },
      ].sort((x, y) => x.tenant_id.localeCompare(y.tenant_id)));
    });
  });

  it('RLS: o macuxi_app de A só vê, grava e muda linhas de A; de B nada; sem contexto nada; sem DELETE físico', async () => {
    await emTransacao(admin, null, async () => {
      expect((await app<{ id: string }>(A.tenantId, `select id from ${TABELA}`)).rows.map((x) => x.id)).toEqual([F.A]);
      expect((await app<{ id: string }>(B.tenantId, `select id from ${TABELA}`)).rows.map((x) => x.id)).toEqual([F.B]);
      expect((await app(A.tenantId, `select 1 from ${TABELA} where id = $1`, [F.B])).rows).toEqual([]);
      expect((await app('', `select 1 from ${TABELA}`)).rows).toEqual([]);
      // gravar linha de B no contexto de A: WITH CHECK da política (42501)
      expect((await erroDe(app(A.tenantId, INS, [novoId(), B.tenantId, B.usuarios.admin, 'app'])))?.code).toBe('42501');
      // mudar ou apagar linha de B no contexto de A não alcança nada
      expect((await app(A.tenantId, `update ${TABELA} set deleted_at = now() where id = $1`, [F.B])).rowCount).toBe(0);
      expect((await erroDe(app(A.tenantId, `update ${TABELA} set tenant_id = $2 where id = $1`, [F.A, B.tenantId])))?.code).toBe('42501');
      // usuário de B no tenant A: a FK composta recusa (23503)
      expect((await erroDe(app(A.tenantId, INS, [novoId(), A.tenantId, B.usuarios.vendedor, 'app'])))?.code).toBe('23503');
      expect((await erroDe(app(A.tenantId, `delete from ${TABELA} where id = $1`, [F.A])))?.code).toBe('42501');
      // a leitura só-leitura (0078) vê só o próprio tenant
      const leitura = await comoPapel<{ tenant_id: string }>(admin, 'macuxi_leitura', `select tenant_id from ${TABELA}`, [], A.tenantId);
      expect(leitura.rows).toEqual([{ tenant_id: A.tenantId }]);
      for (const papel of ['macuxi_worker', 'macuxi_portal']) {
        expect((await erroDe(comoPapel(admin, papel, `select 1 from ${TABELA}`)))?.code, papel).toBe('42501');
      }
    });
  });

  it('RN-CORE-97 (b): um pedido aberto por usuário (23505 no índice parcial); decidido ou apagado libera; outro usuário e outro tenant não contam', async () => {
    await emTransacao(admin, null, async () => {
      // a assistente de A já tem o aberto da fixture
      const e = await erroDe(app(A.tenantId, INS, [novoId(), A.tenantId, A.usuarios.assistente, 'web']));
      expect(e).toMatchObject({ code: '23505', message: expect.stringContaining('conta_exclusao_pedido_aberto_uk') });
      // outro usuário de A abre o dele; o vendedor-B (recusado na fixture) abre um novo em B
      expect((await app(A.tenantId, INS, [novoId(), A.tenantId, A.usuarios.vendedor2, 'app'])).rowCount).toBe(1);
      expect((await app(B.tenantId, INS, [novoId(), B.tenantId, B.usuarios.vendedor, 'web'])).rowCount).toBe(1);
      // executado, o da assistente deixa de ser aberto e ela pode pedir de novo; o novo segura o terceiro
      expect((await app(A.tenantId, `update ${TABELA} set situacao = 'executada', decidida_por = $2, decidida_em = now() where id = $1`, [F.A, A.usuarios.admin])).rowCount).toBe(1);
      const novo = novoId();
      expect((await app(A.tenantId, INS, [novo, A.tenantId, A.usuarios.assistente, 'web'])).rowCount).toBe(1);
      expect((await erroDe(app(A.tenantId, INS, [novoId(), A.tenantId, A.usuarios.assistente, 'app'])))?.code).toBe('23505');
      // apagado (deleted_at) também sai do índice
      await app(A.tenantId, `update ${TABELA} set deleted_at = now() where id = $1`, [novo]);
      expect((await app(A.tenantId, INS, [novoId(), A.tenantId, A.usuarios.assistente, 'app'])).rowCount).toBe(1);
      // o índice serve a busca do aberto do usuário
      await admin.query('set local enable_seqscan = off');
      const plano = (await admin.query(`explain select id from ${TABELA} where tenant_id = $1 and usuario_id = $2 and situacao = 'pedida' and deleted_at is null`, [A.tenantId, A.usuarios.assistente])).rows.map((x: { 'QUERY PLAN': string }) => x['QUERY PLAN']).join('\n');
      expect(plano).toContain('conta_exclusao_pedido_aberto_uk');
    });
  });

  it('RN-CORE-97 (e): o macuxi_app apaga a localização do usuário anonimizado do próprio tenant; de B, de usuário ativo ou sem contexto, nada', async () => {
    await emTransacao(admin, null, async () => {
      const R = RASTREAMENTO_FIXTURE;
      const D = T0170_FIXTURE;
      const existe = async (t: string, id: string) => (await admin.query(`select 1 from ${t} where id = $1`, [id])).rowCount;
      const anonimizar = (tenant: string, uid: string) =>
        admin.query('update core.usuario set ativo = false, senha_hash = null, senha_temporaria_hash = null where tenant_id = $1 and id = $2', [tenant, uid]);
      const apagar = (tenant: string, t: string, id: string) => app(tenant, `delete from ${t} where id = $1`, [id]).then((r) => r.rowCount);
      // fixture: ponto do vendedor-2 (A) e do vendedor-B; km do promotor (A) e do vendedor-B
      const linhas = [
        { t: 'core.ponto_trajeto', a: R.A.ponto, b: R.B.ponto, uA: A.usuarios.vendedor2 },
        { t: 'core.deslocamento_dia', a: D.A.deslocamento, b: D.B.deslocamento, uA: A.usuarios.promotor },
      ];
      // usuário ainda ativo (com senha): a política restritiva barra, sem erro e sem apagar
      await admin.query("update core.usuario set senha_hash = '$argon2id$v=19$m=1,t=1,p=1$c2FsdA$aGFzaA' where id = any($1)", [[A.usuarios.vendedor2, A.usuarios.promotor]]);
      for (const l of linhas) {
        expect(await apagar(A.tenantId, l.t, l.a), l.t).toBe(0);
        expect(await existe(l.t, l.a), l.t).toBe(1);
      }
      // inativo, mas ainda com senha: também barra
      await admin.query('update core.usuario set ativo = false where id = any($1)', [[A.usuarios.vendedor2, A.usuarios.promotor]]);
      for (const l of linhas) expect(await apagar(A.tenantId, l.t, l.a), l.t).toBe(0);
      // vendedor-B anonimizado em B: o tenant A não alcança a linha de B (nem pelo id nem pelo usuário); sem contexto, nada
      await anonimizar(B.tenantId, B.usuarios.vendedor);
      for (const l of linhas) {
        expect(await apagar(A.tenantId, l.t, l.b), l.t).toBe(0);
        expect((await app(A.tenantId, `delete from ${l.t} where usuario_id = $1`, [B.usuarios.vendedor])).rowCount, l.t).toBe(0);
        expect(await apagar('', l.t, l.b), l.t).toBe(0);
        expect(await existe(l.t, l.b), l.t).toBe(1);
      }
      // anonimizados em A: o DELETE do próprio tenant apaga a linha (e só a dele); B segue intacto
      await anonimizar(A.tenantId, A.usuarios.vendedor2);
      await anonimizar(A.tenantId, A.usuarios.promotor);
      for (const l of linhas) {
        expect((await app(A.tenantId, `delete from ${l.t} where usuario_id = $1`, [l.uA])).rowCount, l.t).toBe(1);
        expect(await existe(l.t, l.a), l.t).toBe(0);
        expect(await existe(l.t, l.b), l.t).toBe(1);
      }
      // B apaga a do vendedor-B anonimizado no próprio contexto
      for (const l of linhas) expect(await apagar(B.tenantId, l.t, l.b), l.t).toBe(1);
      // os outros papéis continuam sem DELETE
      for (const papel of ['macuxi_leitura', 'macuxi_worker', 'macuxi_portal']) {
        expect((await erroDe(comoPapel(admin, papel, 'delete from core.ponto_trajeto', [], A.tenantId)))?.code, papel).toBe('42501');
      }
    });
  });

  it('RN-CORE-97 (c): recusa só com motivo 10..500; decisão (quem e quando) só fora de "pedida"; origem e situação válidas (23514)', async () => {
    await emTransacao(admin, null, async () => {
      const upd = (sets: string, params: unknown[] = []) => erroNoSavepoint(admin, `update ${TABELA} set ${sets} where id = '${F.A}'`, params);
      const ok = async (sets: string, params: unknown[] = []) => expect(await upd(sets, params), sets).toBeNull();
      const recusa = (sets: string, params: unknown[] = []) => upd(sets, params).then((e) => e?.code);
      const ADM = A.usuarios.admin;
      expect(await recusa(`situacao = 'recusada', decidida_por = $1, decidida_em = now()`, [ADM])).toBe('23514'); // sem motivo
      expect(await recusa(`situacao = 'recusada', decidida_por = $1, decidida_em = now(), motivo_recusa = '   curto   '`, [ADM])).toBe('23514');
      expect(await recusa(`situacao = 'recusada', decidida_por = $1, decidida_em = now(), motivo_recusa = $2`, [ADM, 'x'.repeat(501)])).toBe('23514');
      expect(await recusa(`situacao = 'recusada', motivo_recusa = 'Pedidos em aberto.'`)).toBe('23514'); // sem quem e quando
      expect(await recusa(`situacao = 'recusada', decidida_por = $1, motivo_recusa = 'Pedidos em aberto.'`, [ADM])).toBe('23514'); // sem quando
      expect(await recusa(`decidida_por = $1, decidida_em = now()`, [ADM])).toBe('23514'); // decisão com 'pedida'
      expect(await recusa(`motivo_recusa = 'Pedidos em aberto.'`)).toBe('23514'); // motivo sem recusa
      expect(await recusa(`situacao = 'executada', decidida_por = $1, decidida_em = now(), motivo_recusa = 'Pedidos em aberto.'`, [ADM])).toBe('23514');
      expect(await recusa(`situacao = 'cancelada'`)).toBe('23514');
      expect(await recusa(`origem = 'bko'`)).toBe('23514');
      expect(await recusa(`decidida_por = $1, decidida_em = now(), situacao = 'executada'`, [B.usuarios.admin])).toBe('23503'); // admin de outro tenant
      await ok(`situacao = 'recusada', decidida_por = $1, decidida_em = now(), motivo_recusa = $2`, [ADM, 'x'.repeat(500)]);
      await ok(`situacao = 'recusada', decidida_por = $1, decidida_em = now(), motivo_recusa = 'Pedidos em aberto.'`, [ADM]);
      const r = await admin.query<{ updated_at: Date; created_at: Date }>(`select updated_at, created_at from ${TABELA} where id = $1`, [F.A]);
      expect(r.rows[0]!.updated_at.getTime()).toBeGreaterThanOrEqual(r.rows[0]!.created_at.getTime());
    });
  });
});

describe.skipIf(semBanco())('0120 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up cria a tabela com RLS forçado; down volta ao catálogo anterior; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);
      expect((await migrarUp(c, { ate: m.versao })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      const depois = await retratoDoCatalogo(c);
      expect(depois).toContain(`rel ${TABELA} r rls=true force=true`);
      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: m.versao });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
