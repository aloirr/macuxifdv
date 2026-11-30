/**
 * 0057 — fotos do PDV (T-0147, RN-CORE-38, ADR 0041; desenho docs/desenho/T-0147.md §3 e §7; pedido
 * R-20261110-065020-engenheiro-software). O que o BANCO garante:
 * - core.foto_tipo: nome único vivo sem diferenciar maiúsculas, UM tipo fachada vivo, fachada nunca sensível nem apagada; a
 *   "Fachada" (obrigatória) nasce com o tenant (gatilho tenant_semear_foto_tipo) e foi semeada nos que já existiam;
 * - core.cliente_foto: uma viva por (cliente, tipo), arquivo único no tenant, origem camera|galeria, FKs compostas;
 * - core.cliente.inativado_em: gatilho marca ao inativar, limpa ao reativar;
 * - plataforma.arquivo.perfis_leitura: nula ou 1..7 PERFIS sem nulo;
 * - a consulta do pull devolve arquivo_id NULO para tipo sensível.
 * Banco: papel de APLICAÇÃO sobre a fixture dois-tenants (ROLLBACK); up/down com dados num banco efêmero (CI).
 *
 * 0110 — até 3 fotos por item (T-0200, RN-CORE-81; desenho docs/desenho/fotos-cliente.md §3 e §10 linha 2):
 * - core.cliente_foto.vigente: backfill = a viva; uma vigente por item (23505), vivas não vigentes livres; vigente apagada = 23514;
 * - plataforma.arquivo.descartado_em (descarte definitivo; deleted_at sozinho, como o do "zerar dados" da 0100, não é
 *   descarte), bytes_removidos_em e as funções arquivos_descartados/marcar_bytes_removidos, só do macuxi_worker e só das
 *   fotos do cliente (core/pdv/cliente_foto);
 * - RLS entre tenants nas colunas novas; down aborta com 2 vivas no item e, sem elas, volta ao catálogo da 0109.
 */
import pg from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { PERFIS } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemCore from '../../modules/core/db/nuvem';
import * as esquemaPlataforma from '../esquema/plataforma';
import { DOIS_TENANTS, FOTOS_PDV_FIXTURE, PERFIS_LEITURA_DOC_SENSIVEL } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { idFotoTipoFachada } from '../src/ids';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const FA = FOTOS_PDV_FIXTURE.A;
const migracoes = lerMigracoes();
const m57 = migracoes.find((m) => m.versao === '0057')!;
const m110 = migracoes.find((m) => m.versao === '0110')!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m57.up);
const up110 = semComentarios(m110.up);
const down110 = semComentarios(m110.down);
const FUNCOES_0110 = ['plataforma.arquivos_descartados(integer)', 'plataforma.marcar_bytes_removidos(uuid[])'] as const;

/**
 * Consulta de referência do pull de `cliente_foto` (docs/banco/core.md, "0057"): arquivo_id NULO quando o tipo é sensível.
 * O Core usa a mesma expressão na coluna `colunas` do provedor de sync.
 */
const COLUNAS_PULL_CLIENTE_FOTO =
  "cliente_id, foto_tipo_id, case when (select t.sensivel from core.foto_tipo t where t.tenant_id = core.cliente_foto.tenant_id and t.id = core.cliente_foto.foto_tipo_id) then null else arquivo_id end as arquivo_id, origem, to_char(tirada_em at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as tirada_em";

describe('0057 fotos do PDV (estático)', () => {
  it('nome e posição: 0057_core_foto_pdv logo depois da 0056', () => {
    const nomes = migracoes.map((m) => `${m.versao}_${m.nome}`);
    expect(nomes[nomes.indexOf('0056_core_filial') + 1]).toBe('0057_core_foto_pdv');
  });

  it('foto_tipo: nome único sem maiúsculas, uma fachada viva, fachada não sensível nem apagada; semeadura pelo gatilho', () => {
    expect(up).toContain('create unique index foto_tipo_nome_uk on core.foto_tipo (tenant_id, lower(nome)) where deleted_at is null;');
    expect(up).toContain('create unique index foto_tipo_fachada_uk on core.foto_tipo (tenant_id) where fachada and deleted_at is null;');
    expect(up).toContain('constraint foto_tipo_fachada_nao_sensivel check (not (fachada and sensivel))');
    expect(up).toContain('constraint foto_tipo_fachada_viva check (not fachada or deleted_at is null)');
    expect(up).toContain("plataforma.uuid_de_chave(p_tenant::text || ':core.foto_tipo:fachada'), p_tenant, 'Fachada', true, false, true, 0, true");
    expect(up).toMatch(/create trigger tenant_semear_foto_tipo after insert on plataforma\.tenant\s+for each row execute function core\.semear_tenant_foto_tipo\(\);/);
    expect(up).toContain('select core.semear_foto_tipo(t.id) from plataforma.tenant t;');
    expect(up).not.toMatch(/provisionar_tenant/);
  });

  it('cliente_foto: uma viva por (cliente, tipo), arquivo único, sem FK para plataforma.arquivo', () => {
    expect(up).toContain('create unique index cliente_foto_vigente_uk on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where deleted_at is null;');
    expect(up).toContain('create unique index cliente_foto_arquivo_uk on core.cliente_foto (tenant_id, arquivo_id);');
    expect(up).not.toMatch(/references plataforma\.arquivo/);
    expect(up).toContain("constraint cliente_foto_origem_valida check (origem in ('camera', 'galeria'))");
  });

  it('perfis_leitura: CHECK com exatamente os PERFIS do platform-sdk', () => {
    const m = /perfis_leitura <@ array\[([^\]]*)\]::text\[\]/.exec(up);
    expect([...(m?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!).sort()).toEqual([...PERFIS].sort());
    for (const p of PERFIS_LEITURA_DOC_SENSIVEL) expect(PERFIS).toContain(p);
  });

  it('espelho Drizzle: foto_tipo, cliente_foto, cliente.inativado_em e arquivo.perfis_leitura', () => {
    expect(getTableConfig(nuvemCore.fotoTipo).columns.map((c) => c.name).sort()).toEqual(
      ['id', 'tenant_id', 'created_at', 'updated_at', 'deleted_at', 'external_id', 'nome', 'obrigatorio', 'sensivel', 'fachada', 'ordem', 'ativo'].sort(),
    );
    expect(getTableConfig(nuvemCore.clienteFoto).columns.map((c) => c.name).sort()).toEqual(
      ['id', 'tenant_id', 'created_at', 'updated_at', 'deleted_at', 'external_id', 'cliente_id', 'foto_tipo_id', 'arquivo_id', 'origem', 'enviado_por', 'tirada_em', 'vigente'].sort(),
    );
    const vg = getTableConfig(nuvemCore.clienteFoto).columns.find((c) => c.name === 'vigente');
    expect([vg?.getSQLType(), vg?.notNull, vg?.default]).toEqual(['boolean', true, false]);
    const ina = getTableConfig(nuvemCore.cliente).columns.find((c) => c.name === 'inativado_em');
    expect([ina?.getSQLType(), ina?.notNull]).toEqual(['timestamp with time zone', false]);
    const pl = getTableConfig(esquemaPlataforma.arquivo).columns.find((c) => c.name === 'perfis_leitura');
    expect([pl?.getSQLType(), pl?.notNull]).toEqual(['text[]', false]);
    const br = getTableConfig(esquemaPlataforma.arquivo).columns.find((c) => c.name === 'bytes_removidos_em');
    expect([br?.getSQLType(), br?.notNull]).toEqual(['timestamp with time zone', false]);
  });

  it('fixture: a Fachada é a do gatilho (idFotoTipoFachada)', () => {
    expect(FA.tipos.fachada).toBe(idFotoTipoFachada(A.tenantId));
    expect(FOTOS_PDV_FIXTURE.B.tipos.fachada).toBe(idFotoTipoFachada(B.tenantId));
  });
});

describe.skipIf(semBanco())('0057 fotos do PDV (banco, papel de aplicação)', () => {
  let app: pg.Client;
  let admin: pg.Client;
  beforeAll(async () => {
    app = new pg.Client({ connectionString: banco().urlApp });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await app.connect();
    await admin.connect();
  });
  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });
  const q = (sql: string, p: unknown[] = []) => app.query(sql, p);

  it('tipos de A: Fachada (gatilho) e CNH (fixture); B não aparece', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const r = await q('select id, nome, obrigatorio, sensivel, fachada from core.foto_tipo order by ordem');
      expect(r.rows).toEqual([
        { id: FA.tipos.fachada, nome: 'Fachada', obrigatorio: true, sensivel: false, fachada: true },
        { id: FA.tipos.cnh, nome: 'CNH do sócio', obrigatorio: true, sensivel: true, fachada: false },
      ]);
    });
  });

  it('foto_tipo: nome repetido sem diferenciar maiúsculas = 23505; segunda fachada = 23505; fachada sensível ou apagada = 23514', async () => {
    await emTransacao(app, A.tenantId, async () => {
      for (const [sql, p, code] of [
        ["insert into core.foto_tipo (tenant_id, nome) values ($1, 'cnh DO SÓCIO')", [A.tenantId], '23505'],
        ["insert into core.foto_tipo (tenant_id, nome, fachada) values ($1, 'Frente', true)", [A.tenantId], '23505'],
        ['update core.foto_tipo set sensivel = true where id = $1', [FA.tipos.fachada], '23514'],
        ['update core.foto_tipo set deleted_at = now() where id = $1', [FA.tipos.fachada], '23514'],
        ["insert into core.foto_tipo (tenant_id, nome) values ($1, '   ')", [A.tenantId], '23514'],
      ] as const) {
        await q('savepoint s');
        expect(await erroDe(q(sql, [...p])), sql).toMatchObject({ code });
        await q('rollback to savepoint s');
      }
    });
  });

  it('cliente_foto (0110): segunda VIGENTE do item = 23505; viva não vigente passa; vigente apagada = 23514; apagar desliga a vigente; origem inválida = 23514; arquivo repetido = 23505', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const nova = (id: string, arquivo: string, vigente: boolean, origem = 'camera') =>
        q('insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por, vigente) values ($1, $2, $3, $4, $5, $6, $7, $8)', [
          id, A.tenantId, A.clientes.c1, FA.tipos.fachada, arquivo, origem, A.usuarios.supervisor, vigente,
        ]);
      const id1 = 'aaaaaaaa-000c-4000-8000-000000000901';
      const arq1 = 'aaaaaaaa-002c-4000-8000-000000000901';
      // a da fixture é a vigente do item
      expect((await q('select vigente from core.cliente_foto where id = $1', [FA.fotos.c1Fachada])).rows).toEqual([{ vigente: true }]);
      await q('savepoint s');
      expect(await erroDe(nova(id1, arq1, true))).toMatchObject({ code: '23505', message: expect.stringContaining('cliente_foto_vigente_uk') });
      await q('rollback to savepoint s');
      // até 3 vivas (RN-CORE-81, limite da API): a nova entra não vigente e a troca da vigente segue a ordem do desenho §5.1
      await nova(id1, arq1, false);
      await q('update core.cliente_foto set vigente = false where id = $1', [FA.fotos.c1Fachada]);
      await q('update core.cliente_foto set vigente = true where id = $1', [id1]);
      const vivas = await q('select id, vigente from core.cliente_foto where cliente_id = $1 and foto_tipo_id = $2 and deleted_at is null order by id', [A.clientes.c1, FA.tipos.fachada]);
      expect(vivas.rows).toEqual([
        { id: FA.fotos.c1Fachada, vigente: false },
        { id: id1, vigente: true },
      ]);
      await q("insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por, deleted_at) values ('aaaaaaaa-000c-4000-8000-000000000905', $1, $2, $3, 'aaaaaaaa-002c-4000-8000-000000000905', 'camera', $4, now())", [
        A.tenantId, A.clientes.c1, FA.tipos.fachada, A.usuarios.supervisor,
      ]);
      for (const [sql, p, code, nome] of [
        ['update core.cliente_foto set vigente = true where id = $1', ['aaaaaaaa-000c-4000-8000-000000000905'], '23514', 'cliente_foto_vigente_viva'],
        ["insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por, vigente, deleted_at) values ('aaaaaaaa-000c-4000-8000-000000000904', $1, $2, $3, 'aaaaaaaa-002c-4000-8000-000000000904', 'camera', $4, true, now())", [A.tenantId, A.clientes.c1, FA.tipos.cnh, A.usuarios.supervisor], '23514', 'cliente_foto_vigente_viva'],
        ["insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por) values ('aaaaaaaa-000c-4000-8000-000000000902', $1, $2, $3, 'aaaaaaaa-002c-4000-8000-000000000902', 'scanner', $4)", [A.tenantId, A.clientes.c1, FA.tipos.fachada, A.usuarios.supervisor], '23514', 'cliente_foto_origem_valida'],
        ["insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por) values ('aaaaaaaa-000c-4000-8000-000000000903', $1, $2, $3, $4, 'camera', $5)", [A.tenantId, A.clientes.c1, FA.tipos.fachada, FA.arquivos.c1Fachada, A.usuarios.supervisor], '23505', 'cliente_foto_arquivo_uk'],
      ] as const) {
        await q('savepoint s');
        expect(await erroDe(q(sql, [...p])), nome).toMatchObject({ code, message: expect.stringContaining(nome) });
        await q('rollback to savepoint s');
      }
      // apagar a não vigente (a 4ª exclui a mais antiga) passa
      expect((await q('update core.cliente_foto set deleted_at = now() where id = $1 and not vigente', [FA.fotos.c1Fachada])).rowCount).toBe(1);
      // apagar só com deleted_at (o "zerar dados" da 0100, o push de antes da T-0200) desliga a vigente (gatilho), sem 23514
      await q('update core.cliente_foto set deleted_at = now() where id = $1', [id1]);
      expect((await q('select vigente from core.cliente_foto where id = $1', [id1])).rows).toEqual([{ vigente: false }]);
    });
  });

  it('pull: arquivo_id nulo no tipo sensível, presente na fachada', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const r = await q(`select id, ${COLUNAS_PULL_CLIENTE_FOTO} from core.cliente_foto where cliente_id = $1 order by id`, [A.clientes.c1]);
      expect(r.rows.map((x: { id: string; arquivo_id: string | null }) => [x.id, x.arquivo_id])).toEqual([
        [FA.fotos.c1Fachada, FA.arquivos.c1Fachada],
        [FA.fotos.c1Cnh, null],
      ]);
    });
  });

  it('cliente.inativado_em: marca ao inativar, mantém em outra alteração, limpa ao reativar', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const ler = async () => (await q('select inativado_em from core.cliente where id = $1', [A.clientes.c2])).rows[0]!.inativado_em as Date | null;
      expect(await ler()).toBeNull();
      await q('update core.cliente set ativo = false where id = $1', [A.clientes.c2]);
      const marcado = await ler();
      expect(marcado).toBeInstanceOf(Date);
      await q("update core.cliente set nome_fantasia = 'Outro', ativo = false where id = $1", [A.clientes.c2]);
      expect(await ler()).toEqual(marcado);
      await q('update core.cliente set ativo = true where id = $1', [A.clientes.c2]);
      expect(await ler()).toBeNull();
      const novo = await q("insert into core.cliente (tenant_id, razao_social, ativo) values ($1, 'Inativo T57', false) returning inativado_em", [A.tenantId]);
      expect(novo.rows[0]!.inativado_em).toBeInstanceOf(Date);
    });
  });

  it('arquivo.perfis_leitura: a CNH da fixture restrita; vazio, perfil desconhecido ou nulo na lista = 23514', async () => {
    await emTransacao(app, A.tenantId, async () => {
      expect((await q('select perfis_leitura from plataforma.arquivo where id = $1', [FA.arquivos.c1Cnh])).rows[0]!.perfis_leitura).toEqual([...PERFIS_LEITURA_DOC_SENSIVEL]);
      for (const v of ['{}', '{diretor}', '{admin,NULL}']) {
        await q('savepoint s');
        expect(await erroDe(q('update plataforma.arquivo set perfis_leitura = $2::text[] where id = $1', [FA.arquivos.c1Fachada, v])), v).toMatchObject({
          code: '23514',
          message: expect.stringContaining('arquivo_perfis_leitura_validos'),
        });
        await q('rollback to savepoint s');
      }
      await q("update plataforma.arquivo set perfis_leitura = '{admin}' where id = $1", [FA.arquivos.c1Fachada]);
    });
  });

  it('vazamento: B não vê nem altera tipos e fotos de A', async () => {
    await emTransacao(app, B.tenantId, async () => {
      expect((await q('select id from core.cliente_foto where id = $1', [FA.fotos.c1Cnh])).rowCount).toBe(0);
      // 0110: as colunas novas herdam o RLS (B não lê nem muda vigente nem bytes_removidos_em de A)
      expect((await q('select vigente from core.cliente_foto where id = $1', [FA.fotos.c1Fachada])).rowCount).toBe(0);
      expect((await q('update core.cliente_foto set vigente = false where id = $1', [FA.fotos.c1Fachada])).rowCount).toBe(0);
      expect((await q('select bytes_removidos_em from plataforma.arquivo where id = $1', [FA.arquivos.c1Fachada])).rowCount).toBe(0);
      expect((await q('update plataforma.arquivo set bytes_removidos_em = now() where id = $1', [FA.arquivos.c1Fachada])).rowCount).toBe(0);
      expect((await q('update core.foto_tipo set nome = $2 where id = $1', [FA.tipos.cnh, 'X'])).rowCount).toBe(0);
    });
  });

  it('tenant novo (gatilho, como o provisionar_tenant) nasce com a Fachada obrigatória; semear de novo não duplica', async () => {
    await emTransacao(admin, null, async () => {
      const t = (await admin.query<{ id: string }>("insert into plataforma.tenant (codigo, nome) values ('t57-novo', 'Novo T57') returning id")).rows[0]!.id;
      const f = await admin.query('select id, nome, obrigatorio, sensivel, fachada from core.foto_tipo where tenant_id = $1', [t]);
      expect(f.rows).toEqual([{ id: idFotoTipoFachada(t), nome: 'Fachada', obrigatorio: true, sensivel: false, fachada: true }]);
      await admin.query('select core.semear_foto_tipo($1)', [t]);
      expect((await admin.query('select count(*)::int as n from core.foto_tipo where tenant_id = $1', [t])).rows[0]!.n).toBe(1);
    });
  });

  it('pull por cliente usa cliente_foto_cliente_ix', async () => {
    await emTransacao(app, A.tenantId, async () => {
      await q('set local enable_seqscan = off');
      const plano = (await q(`explain select id from core.cliente_foto where tenant_id = '${A.tenantId}' and cliente_id = '${A.clientes.c1}'`)).rows
        .map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN'])
        .join('\n');
      expect(plano).toMatch(/cliente_foto_(cliente_ix|vigente_uk|item_ix)/);
    });
  });
});

describe.skipIf(semBanco())('0057 up/down com dados (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T = 'cccccccc-0000-4000-8000-000000000057';
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('backfill: Fachada no tenant que já existia e inativado_em do cliente inativo; down volta ao catálogo da 0056; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0056' });
      const antes = await retratoDoCatalogo(c);
      await c.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 'antigo57', 'Antigo')", [T]);
      await c.query("insert into core.cliente (id, tenant_id, razao_social, ativo) values ('cccccccc-0004-4000-8000-000000000057', $1, 'C', false)", [T]);
      expect((await migrarUp(c, { ate: '0057' })).aplicadas).toEqual(['0057_core_foto_pdv']);
      const depois = await retratoDoCatalogo(c);
      expect(depois).toContain('col plataforma.arquivo.perfis_leitura text[] nn=false');
      expect((await c.query('select id, nome from core.foto_tipo where tenant_id = $1', [T])).rows).toEqual([{ id: idFotoTipoFachada(T), nome: 'Fachada' }]);
      expect((await c.query('select inativado_em is not null as ok from core.cliente where tenant_id = $1', [T])).rows).toEqual([{ ok: true }]);
      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0057_core_foto_pdv']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m57.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0057' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe('0110 até 3 fotos por item (estático)', () => {
  it('nome e posição: 0110_core_cliente_foto_tres logo depois da 0109', () => {
    const nomes = migracoes.map((m) => `${m.versao}_${m.nome}`);
    expect(nomes[nomes.indexOf('0109_plataforma_perfis_leitura_concessao') + 1]).toBe('0110_core_cliente_foto_tres');
  });

  it('cliente_foto: vigente com backfill da viva, índice único só da vigente viva, CHECK e índice do item', () => {
    expect(up110).toContain('alter table core.cliente_foto add column vigente boolean not null default false;');
    expect(up110).toContain('update core.cliente_foto set vigente = true where deleted_at is null;');
    expect(up110).toContain('drop index core.cliente_foto_vigente_uk;');
    expect(up110).toContain('create unique index cliente_foto_vigente_uk on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where vigente and deleted_at is null;');
    expect(up110).toContain('add constraint cliente_foto_vigente_viva check (not vigente or deleted_at is null);');
    expect(up110).toContain('create index cliente_foto_item_ix on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where deleted_at is null;');
    // o limite de 3 é do domínio (RN-CORE-81), não de gatilho: os 2 gatilhos só cuidam da vigente ao apagar e ao restaurar
    expect([...up110.matchAll(/create trigger ([a-z_]+)/g)].map((m) => m[1])).toEqual(['cliente_foto_desligar_vigente', 'cliente_foto_religar_vigente']);
    expect(up110).toMatch(/before update of deleted_at on core\.cliente_foto\s+for each row when \(old\.deleted_at is null and new\.deleted_at is not null and new\.vigente\)/);
  });

  it('arquivo: descartado_em, bytes_removidos_em, índice parcial e as 2 funções SECURITY DEFINER só do worker, só das fotos do cliente', () => {
    expect(up110).toContain('alter table plataforma.arquivo add column descartado_em timestamptz;');
    expect(up110).toContain('alter table plataforma.arquivo add column bytes_removidos_em timestamptz;');
    expect(up110).toMatch(/create index arquivo_descartado_ix on plataforma\.arquivo \(descartado_em, id\)\s+where descartado_em is not null and bytes_removidos_em is null and chave_armazenamento is not null;/);
    // a fila é o descarte definitivo (descartado_em), nunca o deleted_at (o "zerar dados" da 0100 é restaurável)
    expect([...up110.matchAll(/and a\.descartado_em is not null|where a\.descartado_em is not null/g)]).toHaveLength(2);
    expect(up110).not.toMatch(/a\.deleted_at/);
    for (const f of FUNCOES_0110) {
      expect(up110).toContain(`revoke all on function ${f} from public;`);
      expect(up110).toContain(`grant execute on function ${f} to macuxi_worker;`);
    }
    expect([...up110.matchAll(/security definer\s+set search_path = pg_catalog, plataforma, pg_temp/g)]).toHaveLength(2);
    expect([...up110.matchAll(/and a\.modulo = 'core' and a\.finalidade = 'pdv' and a\.entidade = 'cliente_foto'/g)]).toHaveLength(2);
    expect(up110).not.toMatch(/to macuxi_(app|portal|leitura)/);
    expect(up110).not.toMatch(/sa_/);
  });

  it('down: aborta com mais de uma viva no item e desfaz tudo o que o up cria', () => {
    expect(down110).toMatch(/having count\(\*\) > 1/);
    expect(down110).toContain("using errcode = '23505'");
    for (const trecho of [
      'drop function if exists plataforma.marcar_bytes_removidos(uuid[]);',
      'drop function if exists plataforma.arquivos_descartados(integer);',
      'drop index if exists plataforma.arquivo_descartado_ix;',
      'alter table plataforma.arquivo drop column if exists bytes_removidos_em;',
      'alter table plataforma.arquivo drop column if exists descartado_em;',
      'drop trigger if exists cliente_foto_religar_vigente on core.cliente_foto;',
      'drop function if exists core.cliente_foto_religar_vigente();',
      'drop trigger if exists cliente_foto_desligar_vigente on core.cliente_foto;',
      'drop function if exists core.cliente_foto_desligar_vigente();',
      'drop index if exists core.cliente_foto_item_ix;',
      'alter table core.cliente_foto drop constraint if exists cliente_foto_vigente_viva;',
      'create unique index cliente_foto_vigente_uk on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where deleted_at is null;',
      'alter table core.cliente_foto drop column if exists vigente;',
    ]) {
      expect(down110).toContain(trecho);
    }
  });
});

describe.skipIf(semBanco())('0110 até 3 fotos por item (banco)', () => {
  it('funções do expurgo dos bytes: EXECUTE só ao macuxi_worker (nem app, nem portal, nem leitura, nem public)', async () => {
    const admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    try {
      for (const f of FUNCOES_0110) {
        const r = await admin.query<{ papel: string; pode: boolean }>(
          "select p as papel, has_function_privilege(p, $1, 'execute') as pode from unnest(array['macuxi_worker', 'macuxi_app', 'macuxi_portal', 'macuxi_leitura']) p",
          [f],
        );
        expect(r.rows, f).toEqual([
          { papel: 'macuxi_worker', pode: true },
          { papel: 'macuxi_app', pode: false },
          { papel: 'macuxi_portal', pode: false },
          { papel: 'macuxi_leitura', pode: false },
        ]);
        const pub = await admin.query<{ n: number }>(
          "select count(*)::int as n from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::regprocedure and a.grantee = 0",
          [f],
        );
        expect(pub.rows[0]!.n, `${f}: public`).toBe(0);
      }
    } finally {
      await admin.end();
    }
  });

  it('o app chamando as funções = 42501', async () => {
    const app = new pg.Client({ connectionString: banco().urlApp });
    await app.connect();
    try {
      await emTransacao(app, A.tenantId, async () => {
        for (const sql of ['select * from plataforma.arquivos_descartados(10)', "select plataforma.marcar_bytes_removidos('{}'::uuid[])"]) {
          await app.query('savepoint s');
          expect(await erroDe(app.query(sql)), sql).toMatchObject({ code: '42501' });
          await app.query('rollback to savepoint s');
        }
      });
    } finally {
      await app.end();
    }
  });
});

describe.skipIf(semBanco())('0110 up/down com dados e funções do worker (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T1 = 'cccccccc-0000-4000-8000-000000000110';
  const T2 = 'cccccccc-0000-4000-8000-000000000210';
  const U1 = 'cccccccc-0001-4000-8000-000000000110';
  const U2 = 'cccccccc-0001-4000-8000-000000000210';
  const C1 = 'cccccccc-0004-4000-8000-000000000110';
  const C2 = 'cccccccc-0004-4000-8000-000000000210';
  const TIPO_DOC = 'cccccccc-0005-4000-8000-000000000110';
  const F = (n: number) => `cccccccc-000c-4000-8000-${String(n).padStart(12, '0')}`;
  const ARQ = (n: number) => `cccccccc-002c-4000-8000-${String(n).padStart(12, '0')}`;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  /** Base na 0109: 2 tenants, usuário e cliente em cada, um tipo documento em T1. */
  async function base(c: pg.ClientBase): Promise<void> {
    for (const [t, cod] of [[T1, 'fotos110a'], [T2, 'fotos110b']] as const) await c.query('insert into plataforma.tenant (id, codigo, nome) values ($1, $2, $2)', [t, cod]);
    await c.query(
      "insert into core.usuario (id, tenant_id, nome, email, perfil) values ($1, $2, 'Usuária Teste', 'u1f110@exemplo.com.br', 'vendedor'), ($3, $4, 'Usuária Teste', 'u2f110@exemplo.com.br', 'vendedor')",
      [U1, T1, U2, T2],
    );
    await c.query("insert into core.cliente (id, tenant_id, razao_social) values ($1, $2, 'Cliente Teste'), ($3, $4, 'Cliente Teste')", [C1, T1, C2, T2]);
    await c.query("insert into core.foto_tipo (id, tenant_id, nome, sensivel) values ($1, $2, 'Documento Teste', true)", [TIPO_DOC, T1]);
  }
  const foto = (c: pg.ClientBase, n: number, t: string, cliente: string, tipo: string, usuario: string, apagada: boolean) =>
    c.query(
      `insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, enviado_por, deleted_at) values ($1, $2, $3, $4, $5, $6, ${apagada ? 'now()' : 'null'})`,
      [F(n), t, cliente, tipo, ARQ(n), usuario],
    );

  it('backfill (vigente = a viva), down aborta com 2 vivas no item, sem elas volta ao catálogo da 0109 (idempotente) e up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0109' });
      const antes = await retratoDoCatalogo(c);
      await base(c);
      const fachada1 = idFotoTipoFachada(T1);
      await foto(c, 1, T1, C1, fachada1, U1, true); // substituída antes da 0110: fica apagada e não vigente
      await foto(c, 2, T1, C1, fachada1, U1, false);
      await foto(c, 3, T1, C1, TIPO_DOC, U1, false);
      await foto(c, 4, T2, C2, idFotoTipoFachada(T2), U2, false);
      expect((await migrarUp(c, { ate: '0110' })).aplicadas).toEqual(['0110_core_cliente_foto_tres']);
      const depois = await retratoDoCatalogo(c);
      expect(depois).toContain('col core.cliente_foto.vigente boolean nn=true');
      expect(depois).toContain('col plataforma.arquivo.bytes_removidos_em timestamp with time zone nn=false');
      expect(depois).toContain('col plataforma.arquivo.descartado_em timestamp with time zone nn=false');
      const vig = await c.query<{ id: string; vigente: boolean; apagada: boolean }>(
        'select id, vigente, deleted_at is not null as apagada from core.cliente_foto where tenant_id in ($1, $2) order by id',
        [T1, T2],
      );
      expect(vig.rows).toEqual([
        { id: F(1), vigente: false, apagada: true },
        { id: F(2), vigente: true, apagada: false },
        { id: F(3), vigente: true, apagada: false },
        { id: F(4), vigente: true, apagada: false },
      ]);

      // segunda viva (não vigente) no item da fachada de T1: o down aborta (23505) e nada muda
      await foto(c, 5, T1, C1, fachada1, U1, false);
      await c.query('begin');
      expect(await erroDe(c.query(m110.down))).toMatchObject({ code: '23505', message: expect.stringContaining('mais de uma foto viva') });
      await c.query('rollback');
      await expect(migrarDown(c, { passos: 1 })).rejects.toThrow(/mais de uma foto viva/);
      expect(await retratoDoCatalogo(c)).toEqual(depois);

      // sem as excedentes, o down passa e volta ao catálogo da 0109
      await c.query('update core.cliente_foto set deleted_at = now() where id = $1', [F(5)]);
      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0110_core_cliente_foto_tres']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m110.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0110' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });

  it('gatilhos: apagar desliga a vigente; restaurar (como o restaurar_limpeza da 0100) religa a mais recente só no item sem vigente', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c);
      await c.query('begin');
      try {
        if ((await c.query('select 1 from plataforma.tenant where id = $1', [T1])).rowCount === 0) await base(c);
        const fachada1 = idFotoTipoFachada(T1);
        const ins = (n: number, tipo: string, tirada: string | null, vigente: boolean) =>
          c.query('insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, enviado_por, tirada_em, vigente) values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8)', [
            F(200 + n), T1, C1, tipo, ARQ(200 + n), U1, tirada, vigente,
          ]);
        // hora-fixa-ok: só ordenam as fotos do item entre si; nunca comparados ao now() do banco
        const h = (hh: number) => `2026-11-2${hh}T12:00:00Z`;
        await c.query('update core.cliente_foto set deleted_at = now() where tenant_id = $1 and cliente_id = $2 and deleted_at is null', [T1, C1]);
        // fachada: 3 vivas (a 3 mais recente pela tirada_em, a vigente); documento: 1 viva vigente
        await ins(1, fachada1, h(1), false);
        await ins(2, fachada1, null, false); // sem tirada_em: vale a hora em que chegou (agora), a mais recente de todas
        await ins(3, fachada1, h(3), true);
        await ins(4, TIPO_DOC, h(2), true);
        const vigentes = async () =>
          (await c.query<{ id: string }>('select id from core.cliente_foto where tenant_id = $1 and cliente_id = $2 and vigente order by id', [T1, C1])).rows.map((r) => r.id);
        expect(await vigentes()).toEqual([F(203), F(204)]);
        // zerar (um UPDATE só de deleted_at nas 4): nenhuma vigente, sem 23514
        const ids = [F(201), F(202), F(203), F(204)];
        await c.query('update core.cliente_foto set deleted_at = now(), updated_at = now() where id = any($1::uuid[])', [ids]);
        expect(await vigentes()).toEqual([]);
        // restaurar o documento e duas da fachada: em cada item, a mais recente viva vira a vigente
        await c.query('update core.cliente_foto set deleted_at = null, updated_at = now() where id = any($1::uuid[])', [[F(201), F(203), F(204)]]);
        expect(await vigentes()).toEqual([F(203), F(204)]);
        // restaurar a outra da fachada com o item já com vigente: nada muda (uma vigente por item)
        await c.query('update core.cliente_foto set deleted_at = null where id = $1', [F(202)]);
        expect(await vigentes()).toEqual([F(203), F(204)]);
        // apagar tudo e restaurar as 3 da fachada juntas: a sem tirada_em (recebida agora) é a mais recente
        await c.query('update core.cliente_foto set deleted_at = now() where id = any($1::uuid[])', [ids]);
        await c.query('update core.cliente_foto set deleted_at = null where id = any($1::uuid[])', [[F(201), F(202), F(203)]]);
        expect(await vigentes()).toEqual([F(202)]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('worker: arquivos_descartados só das fotos do cliente descartadas com bytes, mais antigas primeiro; marcar_bytes_removidos idempotente; parâmetros inválidos = 22023; outros papéis = 42501', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c);
      await c.query('begin');
      try {
        if ((await c.query('select 1 from plataforma.tenant where id = $1', [T1])).rowCount === 0) await base(c);
        // apagado = descarte definitivo (deleted_at e descartado_em, como o descartarArquivos); soDeleted = só deleted_at
        const arquivo = (n: number, t: string, u: string, o: { modulo?: string; finalidade?: string; entidade?: string; chave?: boolean; apagado?: string | null; soDeleted?: boolean }) =>
          c.query(
            'insert into plataforma.arquivo (id, tenant_id, modulo, finalidade, entidade, entidade_id, enviado_por, chave_armazenamento, deleted_at, descartado_em) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz)',
            [ARQ(100 + n), t, o.modulo ?? 'core', o.finalidade ?? 'pdv', o.entidade ?? 'cliente_foto', F(100 + n), u, o.chave === false ? null : `${t}/core/2026-11/${ARQ(100 + n)}.jpg`, o.apagado ?? null, o.soDeleted ? null : (o.apagado ?? null)],
          );
        // hora-fixa-ok: só ordenam os descartes entre si; nunca comparados ao now() do banco
        const dia = (d: number) => `2026-11-${d}T10:00:00Z`;
        await arquivo(1, T1, U1, { apagado: dia(20) }); // sai (o mais antigo)
        await arquivo(2, T2, U2, { apagado: dia(21) }); // sai (outro tenant: o worker varre todos)
        await arquivo(3, T1, U1, {}); // vivo: fica
        await arquivo(4, T1, U1, { apagado: dia(19), chave: false }); // sem bytes (nunca subiu): fica
        await arquivo(5, T1, U1, { apagado: dia(18), finalidade: 'print_diagnostico', modulo: 'plataforma', entidade: 'diagnostico' }); // outro uso: fica
        await arquivo(6, T1, U1, { apagado: dia(18), entidade: 'visita' }); // outra entidade: fica
        await arquivo(7, T1, U1, { apagado: dia(18), modulo: 'promotor' }); // outro módulo: fica
        await arquivo(8, T1, U1, { apagado: dia(17), soDeleted: true }); // só deleted_at (zerar dados da 0100, restaurável): fica

        const descartados = async (limite: number) =>
          (await comoPapel<{ id: string; tenant_id: string; chave: string }>(c, 'macuxi_worker', 'select * from plataforma.arquivos_descartados($1)', [limite])).rows.filter((r) =>
            [T1, T2].includes(r.tenant_id),
          );
        expect(await descartados(1000)).toEqual([
          { id: ARQ(101), tenant_id: T1, chave: `${T1}/core/2026-11/${ARQ(101)}.jpg` },
          { id: ARQ(102), tenant_id: T2, chave: `${T2}/core/2026-11/${ARQ(102)}.jpg` },
        ]);
        const marcar = (ids: string[]) => comoPapel<{ n: number }>(c, 'macuxi_worker', 'select plataforma.marcar_bytes_removidos($1::uuid[]) as n', [ids]);
        // só os da fila contam (o vivo, o sem bytes e os de outro uso não são marcados)
        expect((await marcar([ARQ(101), ARQ(103), ARQ(104), ARQ(105), ARQ(106), ARQ(107), ARQ(108)])).rows[0]!.n).toBe(1);
        expect((await marcar([ARQ(101)])).rows[0]!.n).toBe(0);
        expect((await marcar([])).rows[0]!.n).toBe(0);
        expect(await descartados(1000)).toEqual([{ id: ARQ(102), tenant_id: T2, chave: `${T2}/core/2026-11/${ARQ(102)}.jpg` }]);
        const marcados = await c.query('select id from plataforma.arquivo where bytes_removidos_em is not null and tenant_id in ($1, $2)', [T1, T2]);
        expect(marcados.rows).toEqual([{ id: ARQ(101) }]);

        for (const [sql, p] of [
          ['select * from plataforma.arquivos_descartados(null)', []],
          ['select * from plataforma.arquivos_descartados(0)', []],
          ['select * from plataforma.arquivos_descartados(1001)', []],
          ['select plataforma.marcar_bytes_removidos(null)', []],
          ['select plataforma.marcar_bytes_removidos(array_fill(gen_random_uuid(), array[1001]))', []],
        ] as const) {
          expect(await erroDe(comoPapel(c, 'macuxi_worker', sql, [...p])), sql).toMatchObject({ code: '22023' });
        }
        for (const papel of ['macuxi_app', 'macuxi_portal', 'macuxi_leitura']) {
          expect(await erroDe(comoPapel(c, papel, 'select * from plataforma.arquivos_descartados(10)')), papel).toMatchObject({ code: '42501' });
          expect(await erroDe(comoPapel(c, papel, "select plataforma.marcar_bytes_removidos('{}'::uuid[])")), papel).toMatchObject({ code: '42501' });
        }
        // o worker segue sem tabela: não lê plataforma.arquivo direto
        expect(await erroDe(comoPapel(c, 'macuxi_worker', 'select 1 from plataforma.arquivo limit 1')), 'worker arquivo').toMatchObject({ code: '42501' });
        // a fila usa o índice parcial
        await c.query('set local enable_seqscan = off');
        const plano = (await c.query("explain select id from plataforma.arquivo where descartado_em is not null and bytes_removidos_em is null and chave_armazenamento is not null order by descartado_em, id limit 200")).rows
          .map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN'])
          .join('\n');
        expect(plano).toContain('arquivo_descartado_ix');
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('worker: arquivo apagado pelo limpar_cadastros da 0100 (só deleted_at, restaurável) não entra em arquivos_descartados; com descartado_em entra', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c);
      await c.query('begin');
      try {
        if ((await c.query('select 1 from plataforma.tenant where id = $1', [T1])).rowCount === 0) await base(c);
        await c.query('update core.cliente_foto set deleted_at = now() where tenant_id = $1 and deleted_at is null', [T1]);
        // o zerar só leva o que veio do ERP (external_id); a foto e o arquivo dela vão em cascata
        await c.query("update core.cliente set external_id = 'ERP-0110' where id = $1", [C1]);
        await foto(c, 300, T1, C1, idFotoTipoFachada(T1), U1, false);
        await c.query(
          "insert into plataforma.arquivo (id, tenant_id, modulo, finalidade, entidade, entidade_id, enviado_por, chave_armazenamento) values ($1, $2, 'core', 'pdv', 'cliente_foto', $3, $4, $5)",
          [ARQ(300), T1, F(300), U1, `${T1}/core/2026-11/${ARQ(300)}.jpg`],
        );
        const naFila = async () =>
          (await comoPapel<{ id: string }>(c, 'macuxi_worker', 'select * from plataforma.arquivos_descartados(1000)')).rows.some((r) => r.id === ARQ(300));
        // zerar dados da empresa inteira (o mesmo UPDATE de deleted_at do worker do zerar)
        await c.query("select * from plataforma.limpar_cadastros($1, '20261130T120000Z-0110aaaa', null, false, false)", [T1]);
        const apagado = await c.query<{ apagado: boolean; descartado: boolean }>(
          'select deleted_at is not null as apagado, descartado_em is not null as descartado from plataforma.arquivo where id = $1',
          [ARQ(300)],
        );
        expect(apagado.rows).toEqual([{ apagado: true, descartado: false }]);
        expect(await naFila()).toBe(false);
        expect((await comoPapel<{ n: number }>(c, 'macuxi_worker', 'select plataforma.marcar_bytes_removidos($1::uuid[]) as n', [[ARQ(300)]])).rows[0]!.n).toBe(0);
        // descarte definitivo (descartarArquivos grava descartado_em): entra na fila
        await c.query('update plataforma.arquivo set descartado_em = now() where id = $1', [ARQ(300)]);
        expect(await naFila()).toBe(true);
      } finally {
        await c.query('rollback');
      }
    });
  });
});
