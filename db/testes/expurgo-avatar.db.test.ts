/**
 * 0121 — expurgo dos bytes da foto do perfil (T-0221, RN-CORE-97 e; LGPD). Dicionário: docs/banco/plataforma.md ("0121").
 * O que o BANCO garante:
 * - plataforma.arquivos_descartados e plataforma.marcar_bytes_removidos (0110) enxergam também a foto do perfil descartada
 *   (modulo 'core', finalidade 'avatar', entidade 'usuario_avatar'), além da foto do cliente; nada mais entra;
 * - a troca de foto do perfil (só deleted_at, sem descartado_em) fica fora da fila;
 * - mesma assinatura, SECURITY DEFINER, search_path e a ACL da 0110 (EXECUTE só ao macuxi_worker; sem grant novo);
 * - o down devolve as 2 funções da 0110 byte a byte (pg_get_functiondef e ACL) e o catálogo igual.
 * O número é provisório e o teste acha a migração pelo nome. Estático sempre; banco efêmero com o Postgres local.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { semBanco } from './estado';
import { comoPapel, erroDe, retratoDoCatalogo } from './util';

const NOME = 'plataforma_expurgo_avatar';
const migracoes = lerMigracoes();
const m = migracoes.find((x) => x.nome === NOME)!;
const anterior = migracoes[migracoes.indexOf(m) - 1]!.versao;
const m110 = migracoes.find((x) => x.nome === 'core_cliente_foto_tres')!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m.up);
const down = semComentarios(m.down);
const FUNCOES = ['plataforma.arquivos_descartados(integer)', 'plataforma.marcar_bytes_removidos(uuid[])'] as const;
const FILTRO_NOVO = "and a.modulo = 'core' and ((a.finalidade = 'pdv' and a.entidade = 'cliente_foto') or (a.finalidade = 'avatar' and a.entidade = 'usuario_avatar'))";
const FILTRO_0110 = "and a.modulo = 'core' and a.finalidade = 'pdv' and a.entidade = 'cliente_foto'";
const umaLinha = (s: string) => s.replace(/\s+/g, ' ');
/** O trecho de `create function ... $$;` de cada função, sem o "or replace" e com espaços normalizados. */
const corpoDe = (sql: string, nome: string) =>
  umaLinha(new RegExp(`create (?:or replace )?function ${nome.replace('.', '\\.')}\\([\\s\\S]*?\\n\\$\\$;`).exec(sql)?.[0] ?? '').replace('create or replace function', 'create function');

describe('0121 expurgo da foto do perfil (estático)', () => {
  it('nome com up e down; a migração existe uma vez só e vem depois da 0110', () => {
    expect(m).toBeDefined();
    expect(migracoes.filter((x) => x.nome === NOME)).toHaveLength(1);
    expect(m.down.length).toBeGreaterThan(0);
    expect(m.versao > m110.versao).toBe(true);
  });

  it('up: as 2 funções com o filtro novo, SECURITY DEFINER, search_path fixo, ACL da 0110 conferida; nada mais muda', () => {
    expect(umaLinha(up).split(FILTRO_NOVO)).toHaveLength(3);
    expect(up).not.toContain(FILTRO_0110);
    expect([...up.matchAll(/create or replace function ([a-z_.]+)\(/g)].map((x) => x[1])).toEqual(['plataforma.arquivos_descartados', 'plataforma.marcar_bytes_removidos']);
    expect([...up.matchAll(/security definer\s+set search_path = pg_catalog, plataforma, pg_temp/g)]).toHaveLength(2);
    // CREATE OR REPLACE mantém a ACL da 0110: nenhum grant ou revoke (a lista dos grants do worker no estatico.test.ts não muda)
    expect(up).not.toMatch(/\b(grant|revoke)\b/);
    expect(up).toContain("raise exception '0121: % sem EXECUTE para o macuxi_worker'");
    expect(up).not.toMatch(/\b(create|alter|drop) (table|index|policy|trigger)\b/);
    expect(up).not.toMatch(/sa_/);
    // a fila segue sendo o descarte definitivo, nunca o deleted_at sozinho
    expect(up).not.toMatch(/a\.deleted_at/);
  });

  it('down: devolve o corpo da 0110 das 2 funções, sem mexer na ACL', () => {
    const up110 = semComentarios(m110.up);
    for (const nome of ['plataforma.arquivos_descartados', 'plataforma.marcar_bytes_removidos']) {
      expect(corpoDe(down, nome), nome).not.toBe('');
      expect(corpoDe(down, nome), nome).toBe(corpoDe(up110, nome));
    }
    expect(down).not.toMatch(/\b(grant|revoke)\b/);
    expect(down).not.toMatch(/avatar/);
  });
});

describe.skipIf(semBanco())('0121 expurgo da foto do perfil (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T1 = 'cccccccc-0000-4000-8000-000000000121';
  const T2 = 'cccccccc-0000-4000-8000-000000000221';
  const U1 = 'cccccccc-0001-4000-8000-000000000121';
  const U2 = 'cccccccc-0001-4000-8000-000000000221';
  const ARQ = (n: number) => `cccccccc-002c-4000-8000-${String(n).padStart(12, '0')}`;
  const ENT = (n: number) => `cccccccc-000c-4000-8000-${String(n).padStart(12, '0')}`;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  const definicoes = async (c: pg.ClientBase) =>
    (
      await c.query<{ def: string; acl: string | null }>(
        'select pg_get_functiondef(f::regprocedure) as def, (select proacl::text from pg_proc where oid = f::regprocedure) as acl from unnest($1::text[]) f',
        [FUNCOES],
      )
    ).rows;

  /** Arquivos da fila: avatar descartado (T1 e T2), troca de avatar (só deleted_at), foto do cliente descartada e outros usos. */
  async function dados(c: pg.ClientBase): Promise<void> {
    for (const [t, cod] of [[T1, 'avatar121a'], [T2, 'avatar121b']] as const) await c.query('insert into plataforma.tenant (id, codigo, nome) values ($1, $2, $2)', [t, cod]);
    await c.query(
      "insert into core.usuario (id, tenant_id, nome, email, perfil) values ($1, $2, 'Usuária Teste', 'u1a121@exemplo.com.br', 'vendedor'), ($3, $4, 'Usuária Teste', 'u2a121@exemplo.com.br', 'vendedor')",
      [U1, T1, U2, T2],
    );
    const arquivo = (n: number, t: string, u: string, o: { modulo?: string; finalidade?: string; entidade?: string; chave?: boolean; descartado?: string | null; soDeleted?: string }) =>
      c.query(
        'insert into plataforma.arquivo (id, tenant_id, modulo, finalidade, entidade, entidade_id, enviado_por, chave_armazenamento, deleted_at, descartado_em) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10::timestamptz)',
        [ARQ(n), t, o.modulo ?? 'core', o.finalidade ?? 'avatar', o.entidade ?? 'usuario_avatar', ENT(n), u, o.chave === false ? null : `${t}/core/2026-11/${ARQ(n)}.jpg`, o.soDeleted ?? o.descartado ?? null, o.descartado ?? null],
      );
    // hora-fixa-ok: só ordenam os descartes entre si; nunca comparados ao now() do banco
    const dia = (d: number) => `2026-11-${d}T10:00:00Z`;
    await arquivo(1, T1, U1, { descartado: dia(20) }); // avatar do anonimizado: sai
    await arquivo(2, T2, U2, { descartado: dia(22) }); // avatar de outro tenant: sai (o worker varre todos)
    await arquivo(3, T1, U1, { descartado: dia(21), finalidade: 'pdv', entidade: 'cliente_foto' }); // foto do cliente: segue saindo
    await arquivo(4, T1, U1, { soDeleted: dia(19) }); // troca de avatar (só deleted_at): fica
    await arquivo(5, T1, U1, {}); // avatar vivo: fica
    await arquivo(6, T1, U1, { descartado: dia(18), chave: false }); // avatar sem bytes: fica
    await arquivo(7, T1, U1, { descartado: dia(18), modulo: 'promotor' }); // outro módulo: fica
    await arquivo(8, T1, U1, { descartado: dia(18), entidade: 'usuario' }); // finalidade avatar, outra entidade: fica
    await arquivo(9, T1, U1, { descartado: dia(18), finalidade: 'pdv' }); // entidade do avatar, outra finalidade: fica
  }

  const fila = async (c: pg.ClientBase) =>
    (await comoPapel<{ id: string; tenant_id: string; chave: string }>(c, 'macuxi_worker', 'select * from plataforma.arquivos_descartados(1000)')).rows.filter((r) =>
      [T1, T2].includes(r.tenant_id),
    );
  const marcar = (c: pg.ClientBase, ids: string[]) => comoPapel<{ n: number }>(c, 'macuxi_worker', 'select plataforma.marcar_bytes_removidos($1::uuid[]) as n', [ids]);
  const TODOS = Array.from({ length: 9 }, (_, i) => ARQ(i + 1));

  it('up: a foto do perfil descartada entra na fila e é marcada; o resto não; só o worker executa; down volta à 0110; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const catalogoAntes = await retratoDoCatalogo(c);
      const defAntes = await definicoes(c);
      expect((await migrarUp(c, { ate: m.versao })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      const catalogoDepois = await retratoDoCatalogo(c);
      const defDepois = await definicoes(c);
      expect(catalogoDepois).toEqual(catalogoAntes);
      expect(defDepois.map((d) => d.acl)).toEqual(defAntes.map((d) => d.acl));
      expect(defDepois.map((d) => d.def)).not.toEqual(defAntes.map((d) => d.def));

      await c.query('begin');
      try {
        await dados(c);
        expect(await fila(c)).toEqual([
          { id: ARQ(1), tenant_id: T1, chave: `${T1}/core/2026-11/${ARQ(1)}.jpg` },
          { id: ARQ(3), tenant_id: T1, chave: `${T1}/core/2026-11/${ARQ(3)}.jpg` },
          { id: ARQ(2), tenant_id: T2, chave: `${T2}/core/2026-11/${ARQ(2)}.jpg` },
        ]);
        expect((await marcar(c, TODOS)).rows[0]!.n).toBe(3);
        expect((await marcar(c, TODOS)).rows[0]!.n).toBe(0);
        expect(await fila(c)).toEqual([]);
        const marcados = await c.query<{ id: string }>('select id from plataforma.arquivo where bytes_removidos_em is not null and tenant_id in ($1, $2) order by id', [T1, T2]);
        expect(marcados.rows.map((r) => r.id)).toEqual([ARQ(1), ARQ(2), ARQ(3)]);
        for (const papel of ['macuxi_app', 'macuxi_portal', 'macuxi_leitura']) {
          expect(await erroDe(comoPapel(c, papel, 'select * from plataforma.arquivos_descartados(10)')), papel).toMatchObject({ code: '42501' });
          expect(await erroDe(comoPapel(c, papel, "select plataforma.marcar_bytes_removidos('{}'::uuid[])")), papel).toMatchObject({ code: '42501' });
        }
        expect(await erroDe(comoPapel(c, 'macuxi_worker', 'select * from plataforma.arquivos_descartados(0)')), 'limite').toMatchObject({ code: '22023' });
      } finally {
        await c.query('rollback');
      }

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      expect(await retratoDoCatalogo(c)).toEqual(catalogoAntes);
      expect(await definicoes(c)).toEqual(defAntes);
      // na 0110 a foto do perfil descartada não sai (só a do cliente)
      await c.query('begin');
      try {
        await dados(c);
        expect((await fila(c)).map((r) => r.id)).toEqual([ARQ(3)]);
        expect((await marcar(c, TODOS)).rows[0]!.n).toBe(1);
      } finally {
        await c.query('rollback');
      }
      await c.query(m.down);
      expect(await definicoes(c)).toEqual(defAntes);
      await migrarUp(c, { ate: m.versao });
      expect(await definicoes(c)).toEqual(defDepois);
      expect(await retratoDoCatalogo(c)).toEqual(catalogoDepois);
    });
  });
});
