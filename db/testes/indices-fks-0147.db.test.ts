/**
 * 0147 (1D-07) — Garante índice prefixo (B-tree completo) para todas as FKs dos 9 schemas de domínio
 * (`catalogo`, `core`, `gestor`, `integracao`, `pesquisa`, `plataforma`, `promotor`, `treinamento`, `vendedor`).
 * Inclui validação estática (lock_timeout, nomes <= 63 chars, 55 índices) e PG16 real (0 FKs sem índice prefixo e up/down).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { retratoDoCatalogo } from './util';

const VERSAO = '0147';
const MIGRACAO = `${VERSAO}_indices_fks_auditoria`;
const SCHEMAS_DOMINIO = [
  'catalogo',
  'core',
  'gestor',
  'integracao',
  'pesquisa',
  'plataforma',
  'promotor',
  'treinamento',
  'vendedor',
] as const;

const migracoes = lerMigracoes();
const m147 = migracoes.find((m) => m.versao === VERSAO)!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');

describe('0147 índices das FKs da auditoria (estático)', () => {
  it('fica imediatamente após 0146, usa lock_timeout, cria 55 índices if not exists com nomes <= 63 chars', () => {
    const nomes = migracoes.map((m) => `${m.versao}_${m.nome}`);
    expect(nomes[nomes.indexOf('0146_sa_inativar_tenant_revogar_sessoes') + 1]).toBe(MIGRACAO);

    const up = semComentarios(m147.up);
    const down = semComentarios(m147.down);
    expect(up).toMatch(/set local lock_timeout\s*=\s*'5s'/i);
    expect(down).toMatch(/set local lock_timeout\s*=\s*'5s'/i);

    const criados = [...up.matchAll(/create index if not exists ([a-z0-9_]+) on ([a-z_]+\.[a-z0-9_]+)/gi)];
    const removidos = [...down.matchAll(/drop index if exists ([a-z_]+\.[a-z0-9_]+)/gi)];

    expect(criados).toHaveLength(55);
    expect(removidos).toHaveLength(55);

    const nomesCompletosUp = criados.map((m) => {
      const idx = m[1]!;
      const schema = m[2]!.split('.')[0]!;
      expect(idx.length, `${idx} excede 63 chars`).toBeLessThanOrEqual(63);
      return `${schema}.${idx}`;
    });
    const nomesCompletosDown = removidos.map((m) => m[1]!);

    expect(new Set(nomesCompletosUp).size).toBe(55);
    expect(new Set(nomesCompletosDown)).toEqual(new Set(nomesCompletosUp));
  });
});

describe.skipIf(semBanco())('0147 zero FKs sem índice prefixo nos 9 schemas (PG16 real)', () => {
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });

  afterAll(async () => {
    await admin?.end();
  });

  it('1D-07: todas as FKs em catalogo, core, gestor, integracao, pesquisa, plataforma, promotor, treinamento e vendedor possuem índice prefixo', async () => {
    const r = await admin.query<{ fk: string; cols: string[] }>(
      `select ns_src.nspname || '.' || cl_src.relname || '.' || con.conname as fk,
              array(
                select a.attname::text
                from unnest(con.conkey) with ordinality as k(attnum, ord)
                join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
                order by k.ord
              )::text[] as cols
         from pg_constraint con
         join pg_class cl_src on cl_src.oid = con.conrelid
         join pg_namespace ns_src on ns_src.oid = cl_src.relnamespace
        where con.contype = 'f'
          and ns_src.nspname = any($1::text[])
          and not exists (
            select 1
            from pg_index i
            where i.indrelid = con.conrelid
              and i.indisvalid
              and (i.indkey::smallint[])[0:array_length(con.conkey, 1) - 1] @> con.conkey
          )
        order by 1`,
      [[...SCHEMAS_DOMINIO]],
    );

    expect(r.rows).toEqual([]);
  });
});

describe.skipIf(semBanco())('0147 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;

  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });

  afterAll(async () => {
    await b?.apagar();
  });

  it('up cria os 55 índices sem erros e down restaura exatamente o catálogo da 0146', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0146' });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
      const depois = await retratoDoCatalogo(c);
      const adicionados = depois.filter((item) => !antes.includes(item));
      expect(adicionados.filter((item) => item.startsWith('idx '))).toHaveLength(55);
      expect(adicionados.filter((item) => item.startsWith('rel '))).toHaveLength(55);
      expect(depois.length).toBe(antes.length + 110);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([MIGRACAO]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
