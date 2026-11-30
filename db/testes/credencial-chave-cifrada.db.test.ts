/**
 * 0114 — chave de API guardada criptografada para a cópia no portal (T-0212, v1.0.44; ADR 0080, RN-INT-23). Dicionário:
 * docs/banco/integracao.md ("0114"). O que o BANCO garante:
 * - integracao.credencial ganha chave_cifrada bytea, chave_nonce bytea e versao_cifra smallint, nulas, iguais no Drizzle;
 * - credencial_cifra_tudo_ou_nada: as três nulas (linha antiga, ou gerada sem o segredo no servidor) ou as três preenchidas;
 * - credencial_cifra_formato: nonce de 12 bytes, versão >= 1, cifra de 17 a 1024 bytes (tag de 16 no fim);
 * - gatilho credencial_apagar_cifra: revogada (revogada_em) ou apagada (deleted_at) = as três nulas, no insert e no update;
 *   a troca para 'anterior' não apaga;
 * - RLS: um tenant não lê nem grava a cifra do outro; sem contexto, 0 linhas; autenticar_chave não devolve a cifra;
 * - papéis: macuxi_leitura sem SELECT em chave_cifrada e chave_nonce (42501), só versao_cifra; worker e portal sem SELECT;
 * - up/down: o down volta ao catálogo da migração anterior; idempotente; up de novo igual.
 */
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { credencial } from '../../modules/integracao/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'integracao_credencial_chave_cifrada')!;
/** A migração logo antes (sem fixar o número: a renumeração na ordem de merge não mexe aqui). */
const anterior = migracoes[migracoes.indexOf(mig) - 1]!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const COLUNAS = ['chave_cifrada', 'chave_nonce', 'versao_cifra'] as const;
const CIFRA = Buffer.alloc(56, 7); // 40 bytes da chave + 16 da tag
const NONCE = Buffer.alloc(12, 3);
const HEX = (c: string) => c.repeat(64);

describe('0114 chave de API cifrada (estático)', () => {
  it('nome: integracao_credencial_chave_cifrada, número 0114', () => {
    expect(mig.versao).toBe('0114');
  });

  it('up: 3 colunas nulas, 2 CHECKs, gatilho e o SELECT só de versao_cifra ao macuxi_leitura; sem backfill nem default', () => {
    const up = semComentarios(mig.up);
    expect(up).toContain('add column if not exists chave_cifrada bytea;');
    expect(up).toContain('add column if not exists chave_nonce bytea;');
    expect(up).toContain('add column if not exists versao_cifra smallint;');
    expect(up).toContain('add constraint credencial_cifra_tudo_ou_nada');
    expect(up).toContain('add constraint credencial_cifra_formato');
    expect(up).toContain('create trigger credencial_apagar_cifra before insert or update on integracao.credencial');
    const grants = [...up.matchAll(/\bgrant\b[^;]*;/g)].map((g) => g[0]);
    expect(grants).toEqual(['grant select (versao_cifra) on integracao.credencial to macuxi_leitura;']);
    expect(up).not.toMatch(/\b(insert into|delete from|default|set not null|bytea not null|smallint not null|security definer|policy|pgcrypto|create extension)\b/);
    expect(up).not.toMatch(/update integracao/);
  });

  it('down: tira gatilho, função, CHECKs e colunas', () => {
    const down = semComentarios(mig.down);
    for (const t of [
      'drop trigger if exists credencial_apagar_cifra on integracao.credencial;',
      'drop function if exists integracao.credencial_apagar_cifra();',
      'drop constraint if exists credencial_cifra_formato;',
      'drop constraint if exists credencial_cifra_tudo_ou_nada;',
      ...COLUNAS.map((c) => `drop column if exists ${c};`),
    ]) expect(down).toContain(t);
  });

  it('Drizzle: bytea, bytea e smallint, nulas', () => {
    const cols = getTableConfig(credencial).columns;
    expect(COLUNAS.map((n) => { const c = cols.find((x) => x.name === n); return [c?.getSQLType(), c?.notNull]; })).toEqual([
      ['bytea', false], ['bytea', false], ['smallint', false],
    ]);
  });
});

describe.skipIf(semBanco())('0114 chave de API cifrada (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });
  const IA = A.integracao;
  const app = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, p: unknown[] = [], tenant: string = A.tenantId) =>
    comoPapel<T>(admin, 'macuxi_app', sql, p, tenant);
  const cifra = async (id: string) =>
    (await admin.query('select chave_cifrada, chave_nonce, versao_cifra from integracao.credencial where id = $1', [id])).rows[0];
  const gravarCifra = (id: string, c: Buffer | null, n: Buffer | null, v: number | null) =>
    erroNoSavepoint(admin, 'update integracao.credencial set chave_cifrada = $2, chave_nonce = $3, versao_cifra = $4 where id = $1', [id, c, n, v]);

  it('fixture: as credenciais antigas ficam com as três nulas', async () => {
    const r = await admin.query<{ n: number }>('select count(*)::int as n from integracao.credencial where chave_cifrada is not null or chave_nonce is not null or versao_cifra is not null');
    expect(r.rows[0]!.n).toBe(0);
  });

  it('macuxi_app grava sem cifra (sem o segredo no servidor) e com as três; lê a própria', async () => {
    await emTransacao(admin, null, async () => {
      const sem = await app(
        `insert into integracao.credencial (tenant_id, conector_id, prefixo, hash_chave, papel) values ($1, $2, 'semcif01', $3, 'anterior') returning chave_cifrada, chave_nonce, versao_cifra`,
        [A.tenantId, IA.conector, HEX('a')],
      );
      expect(sem.rows).toEqual([{ chave_cifrada: null, chave_nonce: null, versao_cifra: null }]);
      const com = await app('update integracao.credencial set chave_cifrada = $2, chave_nonce = $3, versao_cifra = 2 where id = $1', [IA.credencial, CIFRA, NONCE]);
      expect(com.rowCount).toBe(1);
      const lida = await app<{ chave_cifrada: Buffer; chave_nonce: Buffer; versao_cifra: number }>(
        'select chave_cifrada, chave_nonce, versao_cifra from integracao.credencial where id = $1', [IA.credencial],
      );
      expect(lida.rows[0]).toEqual({ chave_cifrada: CIFRA, chave_nonce: NONCE, versao_cifra: 2 });
    });
  });

  it('CHECKs: só uma ou duas das três = tudo_ou_nada; nonce ≠ 12, versão 0 e cifra curta ou longa = formato (23514)', async () => {
    await emTransacao(admin, null, async () => {
      for (const [c, n, v] of [[CIFRA, null, null], [null, NONCE, null], [null, null, 1], [CIFRA, NONCE, null], [null, NONCE, 1]] as const) {
        const e = await gravarCifra(IA.credencial, c, n, v);
        expect(e?.code).toBe('23514');
        expect(e?.message).toContain('credencial_cifra_tudo_ou_nada');
      }
      for (const [c, n, v] of [
        [CIFRA, Buffer.alloc(11), 1], [CIFRA, Buffer.alloc(13), 1], [CIFRA, NONCE, 0], [CIFRA, NONCE, -1],
        [Buffer.alloc(16), NONCE, 1], [Buffer.alloc(1025), NONCE, 1],
      ] as const) {
        const e = await gravarCifra(IA.credencial, c, n, v);
        expect(e?.code).toBe('23514');
        expect(e?.message).toContain('credencial_cifra_formato');
      }
      expect(await gravarCifra(IA.credencial, Buffer.alloc(17), NONCE, 1)).toBeNull();
      expect(await gravarCifra(IA.credencial, Buffer.alloc(1024), NONCE, 32767)).toBeNull();
      expect(await gravarCifra(IA.credencial, null, null, null)).toBeNull();
    });
  });

  it('gatilho: revogar ou apagar zera as três; revogada não volta a ter cifra; inserida revogada nasce sem; anterior mantém', async () => {
    await emTransacao(admin, null, async () => {
      const vazia = { chave_cifrada: null, chave_nonce: null, versao_cifra: null };
      // virar 'anterior' (rotação) não apaga
      expect(await gravarCifra(IA.credencial, CIFRA, NONCE, 1)).toBeNull();
      await app("update integracao.credencial set papel = 'anterior', anterior_valida_ate = now() + interval '1 day' where id = $1", [IA.credencial]);
      expect(await cifra(IA.credencial)).toEqual({ chave_cifrada: CIFRA, chave_nonce: NONCE, versao_cifra: 1 });
      // revogar (como a API: macuxi_app)
      await app("update integracao.credencial set revogada_em = now(), motivo_revogacao = 'Chave trocada' where id = $1", [IA.credencial]);
      expect(await cifra(IA.credencial)).toEqual(vazia);
      // revogada não ganha cifra de novo
      expect(await gravarCifra(IA.credencial, CIFRA, NONCE, 1)).toBeNull();
      expect(await cifra(IA.credencial)).toEqual(vazia);
      // insert já revogado nasce sem cifra
      const ins = await app(
        `insert into integracao.credencial (tenant_id, conector_id, prefixo, hash_chave, papel, revogada_em, chave_cifrada, chave_nonce, versao_cifra)
         values ($1, $2, 'revog001', $3, 'atual', now(), $4, $5, 1) returning chave_cifrada, chave_nonce, versao_cifra`,
        [A.tenantId, IA.conector, HEX('b'), CIFRA, NONCE],
      );
      expect(ins.rows).toEqual([vazia]);
      // apagada (deleted_at) também
      const nova = await app<{ id: string }>(
        `insert into integracao.credencial (tenant_id, conector_id, prefixo, hash_chave, papel, chave_cifrada, chave_nonce, versao_cifra)
         values ($1, $2, 'nova0001', $3, 'atual', $4, $5, 1) returning id`,
        [A.tenantId, IA.conector, HEX('c'), CIFRA, NONCE],
      );
      const id = nova.rows[0]!.id;
      expect(await cifra(id)).toEqual({ chave_cifrada: CIFRA, chave_nonce: NONCE, versao_cifra: 1 });
      await app('update integracao.credencial set deleted_at = now() where id = $1', [id]);
      expect(await cifra(id)).toEqual(vazia);
    });
  });

  it('RLS: B não lê nem grava a cifra de A; sem contexto, 0 linhas; insert de B no tenant A = 42501', async () => {
    await emTransacao(admin, null, async () => {
      expect(await gravarCifra(IA.credencial, CIFRA, NONCE, 1)).toBeNull();
      const deB = await app('select chave_cifrada from integracao.credencial where id = $1', [IA.credencial], B.tenantId);
      expect(deB.rowCount).toBe(0);
      const todasDeB = await app<{ tenant_id: string }>('select tenant_id from integracao.credencial where chave_cifrada is not null', [], B.tenantId);
      expect(todasDeB.rows).toEqual([]);
      const upd = await app('update integracao.credencial set chave_cifrada = $2, chave_nonce = $3, versao_cifra = 9 where id = $1', [IA.credencial, Buffer.alloc(20), NONCE], B.tenantId);
      expect(upd.rowCount).toBe(0);
      expect(await cifra(IA.credencial)).toEqual({ chave_cifrada: CIFRA, chave_nonce: NONCE, versao_cifra: 1 });
      const semCtx = await app('select chave_cifrada from integracao.credencial', [], '');
      expect(semCtx.rowCount).toBe(0);
      const e = await erroDe(app(
        `insert into integracao.credencial (tenant_id, conector_id, prefixo, hash_chave, papel, chave_cifrada, chave_nonce, versao_cifra)
         values ($1, $2, 'intru001', $3, 'anterior', $4, $5, 1)`,
        [A.tenantId, IA.conector, HEX('d'), CIFRA, NONCE], B.tenantId,
      ));
      expect(e?.code).toBe('42501');
    });
  });

  it('autenticar_chave não devolve a cifra', async () => {
    await emTransacao(admin, null, async () => {
      expect(await gravarCifra(IA.credencial, CIFRA, NONCE, 1)).toBeNull();
      const r = await app('select * from integracao.autenticar_chave($1)', [IA.chave.hash], '');
      expect(r.rowCount).toBe(1);
      for (const c of COLUNAS) expect(Object.keys(r.rows[0]!)).not.toContain(c);
    });
  });

  it('papéis: macuxi_leitura sem chave_cifrada e chave_nonce (42501), com versao_cifra só do tenant; worker e portal sem SELECT', async () => {
    await emTransacao(admin, null, async () => {
      expect(await gravarCifra(IA.credencial, CIFRA, NONCE, 1)).toBeNull();
      for (const c of ['chave_cifrada', 'chave_nonce']) {
        const e = await erroDe(comoPapel(admin, 'macuxi_leitura', `select ${c} from integracao.credencial`, [], A.tenantId));
        expect(e?.code, c).toBe('42501');
      }
      const lA = await comoPapel(admin, 'macuxi_leitura', 'select versao_cifra from integracao.credencial where id = $1', [IA.credencial], A.tenantId);
      expect(lA.rows).toEqual([{ versao_cifra: 1 }]);
      const lB = await comoPapel(admin, 'macuxi_leitura', 'select versao_cifra from integracao.credencial where id = $1', [IA.credencial], B.tenantId);
      expect(lB.rowCount).toBe(0);
    });
    const r = await admin.query<{ papel: string; coluna: string; pode: boolean }>(
      `select p as papel, c as coluna, has_column_privilege(p, 'integracao.credencial', c, 'SELECT') as pode
         from unnest(array['macuxi_leitura', 'macuxi_worker', 'macuxi_portal']) p, unnest(array['chave_cifrada', 'chave_nonce']) c
        where exists (select 1 from pg_roles where rolname = p)`,
    );
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.filter((x) => x.pode)).toEqual([]);
  });
});

describe.skipIf(semBanco())('0114 chave de API cifrada (up/down, banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  const ESTADO = `
    select (select count(*)::int from information_schema.columns
             where table_schema = 'integracao' and table_name = 'credencial' and is_nullable = 'YES'
               and ((column_name in ('chave_cifrada', 'chave_nonce') and data_type = 'bytea') or (column_name = 'versao_cifra' and data_type = 'smallint'))) as colunas,
           (select count(*)::int from pg_constraint where conrelid = 'integracao.credencial'::regclass
             and conname in ('credencial_cifra_tudo_ou_nada', 'credencial_cifra_formato')) as checagens,
           (select count(*)::int from pg_trigger where tgrelid = 'integracao.credencial'::regclass and tgname = 'credencial_apagar_cifra') as gatilho,
           (select coalesce(string_agg(attname || '=' || attacl::text, ';' order by attnum), '') from pg_attribute
             where attrelid = 'integracao.credencial'::regclass and attnum > 0 and not attisdropped and attacl is not null) as acl_colunas`;

  it('up cria colunas, CHECKs e gatilho; down volta à anterior; down de novo não falha; up de novo igual', async () => {
    await comAdmin(b.nome, async (c: pg.Client) => {
      await migrarUp(c, { ate: anterior.versao });
      const antes = await retratoDoCatalogo(c);
      const estadoAntes = (await c.query(ESTADO)).rows[0];
      expect(estadoAntes).toMatchObject({ colunas: 0, checagens: 0, gatilho: 0 });

      expect((await migrarUp(c, { ate: mig.versao })).aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
      const estadoDepois = (await c.query(ESTADO)).rows[0];
      expect(estadoDepois).toMatchObject({ colunas: 3, checagens: 2, gatilho: 1 });
      expect(estadoDepois.acl_colunas).toContain('versao_cifra=');
      expect(estadoDepois.acl_colunas).not.toMatch(/chave_cifrada=|chave_nonce=/);
      const depois = await retratoDoCatalogo(c);
      await c.query(mig.up); // idempotente
      expect(await retratoDoCatalogo(c)).toEqual(depois);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
      expect((await c.query(ESTADO)).rows[0]).toEqual(estadoAntes);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(mig.down); // idempotente
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: mig.versao });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
