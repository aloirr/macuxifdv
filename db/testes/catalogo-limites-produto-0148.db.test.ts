import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { semBanco } from './estado';
import { retratoDoCatalogo } from './util';

const MIGRACAO = '0148_catalogo_limites_produto';
const TENANT = 'cccccccc-0000-4000-8000-000000000148';
const PRODUTO = 'cccccccc-0148-4000-8000-000000000001';

describe.skipIf(semBanco())('0148 — aplicação e referências do produto (RN-CAT-11 e RN-CAT-09)', () => {
  let b: BancoDeTeste;
  beforeEach(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterEach(async () => {
    await b?.apagar();
  });

  it('devolve ao delta apenas as referências vivas sem marca, uma única vez em cada empresa', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0147' });
      await c.query(`
        insert into plataforma.tenant (id, codigo, nome)
          values ('${TENANT}', 'catalogo148', 'Catálogo A'), (gen_random_uuid(), 'outra148', 'Catálogo B');
        insert into catalogo.marca_concorrente (tenant_id, nome) values ('${TENANT}', 'Marca A');
        insert into catalogo.produto_referencia (tenant_id, produto_id, codigo, codigo_compacto, ordem, marca_id, deleted_at)
          select t.id, '${PRODUTO}', t.codigo || n, t.codigo || n, n,
                 case when n = 3 then m.id end, case when n = 2 then now() end
            from plataforma.tenant t left join catalogo.marca_concorrente m on m.tenant_id = t.id
            cross join generate_series(1, 3) n
           where t.id = '${TENANT}' or (t.codigo = 'outra148' and n = 1);
        create temporary table anteriores as select * from catalogo.produto_referencia;`);
      const cursor = (await c.query<{ instante: string }>('select max(updated_at)::text as instante from anteriores')).rows[0]!.instante;
      const delta = async (desde: string) => (await c.query<{ codigo: string; instante: string }>(
        `select codigo, updated_at::text as instante from catalogo.produto_referencia
          where updated_at > $1::timestamptz order by codigo`, [desde],
      )).rows;
      await migrarUp(c, { ate: '0148' });
      const novas = await delta(cursor);
      expect(novas.map((r) => r.codigo)).toEqual(['catalogo1481', 'outra1481']);
      expect((await c.query(`select 1 from anteriores a full join catalogo.produto_referencia r using (id)
        where (to_jsonb(a) - 'updated_at') is distinct from (to_jsonb(r) - 'updated_at')
           or ((a.deleted_at is not null or a.marca_id is not null) and a.updated_at <> r.updated_at)`)).rowCount).toBe(0);
      expect((await migrarUp(c, { ate: '0148' })).aplicadas).toEqual([]);
      await c.query('begin');
      await c.query(lerMigracoes().find((m) => m.versao === '0148')!.up);
      await c.query('commit');
      expect(await delta(novas[0]!.instante)).toEqual([]);
      expect(await delta(cursor)).toEqual(novas);
    });
  });

  it('preserva dados antigos no ciclo up/down/up e recusa a reversão com dados incompatíveis, inclusive excluídos', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0147' });
      const antes = await retratoDoCatalogo(c);
      await c.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 'catalogo148', 'Catálogo de teste')", [TENANT]);
      await c.query("insert into catalogo.produto_conteudo (tenant_id, produto_id, aplicacoes) values ($1, $2, repeat('á', 2000))", [TENANT, PRODUTO]);
      const referencias = (de: number, ate: number) =>
        c.query(`insert into catalogo.produto_referencia (tenant_id, produto_id, codigo, codigo_compacto, ordem)
                 select $1, $2, 'R-' || n, 'r' || n, n from generate_series($3::int, $4::int) n`, [TENANT, PRODUTO, de, ate]);
      await referencias(1, 3);
      const marcas = await c.query<{ id: string }>(
        "insert into catalogo.marca_concorrente (tenant_id, nome) values ($1, 'Marca X'), ($1, 'Marca Y') returning id", [TENANT],
      );
      await c.query('update catalogo.produto_referencia set marca_id = $1 where produto_id = $2', [marcas.rows[0]!.id, PRODUTO]);
      const mesmoCodigoOutraMarca = () => c.query(
        "update catalogo.produto_referencia set marca_id = $1, codigo = 'r 1', codigo_compacto = 'r1' where produto_id = $2 and ordem = 2",
        [marcas.rows[1]!.id, PRODUTO],
      );
      // Reproduz o bloqueio anterior com posições válidas até mesmo na 0147.
      await expect(mesmoCodigoOutraMarca()).rejects.toMatchObject({ code: '23505', constraint: 'produto_referencia_produto_codigo_uk' });
      const dados = async () => (await c.query(`
        select (select md5(row_to_json(p)::text) from catalogo.produto_conteudo p where p.produto_id = $1) as conteudo,
               md5(json_agg(r order by r.ordem)::text) as referencias, count(*)::int as total
          from catalogo.produto_referencia r where r.produto_id = $1`, [PRODUTO])).rows[0];
      const originais = await dados();
      expect(originais.total).toBe(3);
      expect((await migrarUp(c, { ate: '0148' })).aplicadas).toEqual([MIGRACAO]);
      expect(await dados()).toEqual(originais);
      const depois = await retratoDoCatalogo(c);
      const alterados = depois.filter((item) => !antes.includes(item));
      expect(alterados).toHaveLength(3);
      expect(alterados).toContainEqual(expect.stringContaining('(tenant_id, produto_id, marca_id, codigo_compacto) NULLS NOT DISTINCT'));
      expect((await migrarDown(c)).aplicadas).toEqual([MIGRACAO]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      expect(await dados()).toEqual(originais);
      await migrarUp(c, { ate: '0148' });

      const recusaSemPerda = async (motivo: RegExp) => {
        const gravados = await dados();
        await expect(migrarDown(c)).rejects.toThrow(motivo);
        expect(await dados()).toEqual(gravados);
        expect(await retratoDoCatalogo(c)).toEqual(depois);
        expect((await migrarUp(c, { ate: '0148' })).aplicadas).toEqual([]);
      };
      expect((await mesmoCodigoOutraMarca()).rowCount).toBe(1);
      await recusaSemPerda(/Reversão da 0148 bloqueada.*mesmo código compacto/);
      // A chave anterior ignorava linhas excluídas e também deve preservá-las.
      await c.query('update catalogo.produto_referencia set deleted_at = now() where produto_id = $1 and ordem = 2', [PRODUTO]);
      const comExcluida = await dados();
      expect((await migrarDown(c)).aplicadas).toEqual([MIGRACAO]);
      expect(await dados()).toEqual(comExcluida);
      await migrarUp(c, { ate: '0148' });
      await c.query("update catalogo.produto_referencia set deleted_at = null, codigo = 'R-2', codigo_compacto = 'r2' where produto_id = $1 and ordem = 2", [PRODUTO]);

      await c.query("update catalogo.produto_conteudo set aplicacoes = repeat('á', 20000) where produto_id = $1", [PRODUTO]);
      await recusaSemPerda(/Reversão da 0148 bloqueada.*2\.000 caracteres/);

      // Isola a segunda restrição. A primeira já teria passado quando a reversão falha.
      await c.query("update catalogo.produto_conteudo set aplicacoes = repeat('á', 2000) where produto_id = $1", [PRODUTO]);
      expect((await referencias(4, 32)).rowCount).toBe(29);
      expect((await dados()).total).toBe(32);
      await recusaSemPerda(/Reversão da 0148 bloqueada.*ordem acima de 3/);
      await c.query('update catalogo.produto_referencia set deleted_at = now() where produto_id = $1 and ordem > 3', [PRODUTO]);
      await recusaSemPerda(/Reversão da 0148 bloqueada.*ordem acima de 3/);
    });
  });
});
