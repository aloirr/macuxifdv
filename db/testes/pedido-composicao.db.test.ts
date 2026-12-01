/**
 * 0122 — composição do total na lista de pedidos do BKO (T-0224 item 9, desenho docs/desenho/T-0224.md D9.2 e D9.7).
 * Dicionário: docs/banco/vendedor.md ("0122"). O que o BANCO garante:
 * - vendedor.pedido com total_tabela_cheia_cents, desconto_total_cents e acrescimo_total_cents bigint nulos, sem default,
 *   e os pedidos existentes ficam nulos (sem backfill; a API deriva, D9.8);
 * - as 3 nulas juntas ou preenchidas juntas (pedido_composicao_junta), >= 0 (pedido_composicao_nao_negativa);
 * - preenchidas: total_tabela_cents − desconto_total_cents + acrescimo_total_cents = total_cents (pedido_composicao_fecha),
 *   que é o "Vlr. tabela + Financ. − Desc. + Acrésc. = Total" com Financ. = total_tabela_cents − total_tabela_cheia_cents;
 * - a tabela cheia pode ficar acima ou abaixo da ajustada (Financ. com sinal); RLS da tabela vale para as colunas novas;
 * - up acrescenta só as 3 colunas e os 3 CHECKs; down volta ao catálogo da anterior; down e up idempotentes.
 */
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pedido } from '../../modules/vendedor/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { emTransacao, erroNoSavepoint, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const VERSAO = '0122';
const NOME = `${VERSAO}_vendedor_pedido_composicao`;
const m122 = migracoes.find((m) => m.versao === VERSAO)!;
const ANTERIOR = migracoes[migracoes.indexOf(m122) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const { A, B } = DOIS_TENANTS;

const COLUNAS = ['total_tabela_cheia_cents', 'desconto_total_cents', 'acrescimo_total_cents'] as const;
const REGRAS = ['pedido_composicao_junta', 'pedido_composicao_nao_negativa', 'pedido_composicao_fecha'] as const;

describe('0122 composição do pedido (estático)', () => {
  it('nome e posição: 0122_vendedor_pedido_composicao logo depois da 0121', () => {
    expect(m122.nome).toBe('vendedor_pedido_composicao');
    expect(ANTERIOR).toBe('0121');
  });

  it('up aditivo: 3 colunas bigint sem default e os 3 CHECKs; sem backfill nem gatilho; down com if exists', () => {
    const up = semComentarios(m122.up).replace(/\s+/g, ' ');
    const down = semComentarios(m122.down);
    for (const c of COLUNAS) {
      expect(up).toContain(`alter table vendedor.pedido add column if not exists ${c} bigint;`);
      expect(down).toContain(`alter table vendedor.pedido drop column if exists ${c};`);
    }
    for (const r of REGRAS) expect(down).toContain(`alter table vendedor.pedido drop constraint if exists ${r};`);
    expect(up).toContain(
      'check (num_nulls(total_tabela_cheia_cents, desconto_total_cents, acrescimo_total_cents) in (0, 3));',
    );
    expect(up).toContain('check (total_tabela_cents - desconto_total_cents + acrescimo_total_cents = total_cents);');
    expect(up).not.toMatch(/\bdefault\b|not null|\bupdate\b|\bdelete\b|trigger|function|policy|\bgrant\b|\brevoke\b|create index|sa_/i);
  });

  it('Drizzle: as 3 colunas bigint nulas, sem default', () => {
    for (const coluna of COLUNAS) {
      const c = getTableConfig(pedido).columns.find((x) => x.name === coluna);
      expect([c?.getSQLType(), c?.notNull, c?.hasDefault], coluna).toEqual(['bigint', false, false]);
    }
  });
});

describe.skipIf(semBanco())('0122 composição do pedido (banco, papel de aplicação sobre a fixture)', () => {
  let app: pg.Client;
  beforeAll(async () => {
    app = new pg.Client({ connectionString: banco().urlApp });
    await app.connect();
  });
  afterAll(async () => {
    await app?.end();
  });
  const q = (sql: string, p: unknown[] = []) => app.query(sql, p);
  type Totais = { id: string; tabela: number; total: number };
  /** Um pedido de A com os totais (bigint chega como string no `pg`). */
  const umPedido = async (): Promise<Totais> => {
    const r = await q(
      `select id, total_tabela_cents::int as tabela, total_cents::int as total from vendedor.pedido
        where tenant_id = $1 and deleted_at is null order by id limit 1`,
      [A.tenantId],
    );
    return r.rows[0] as Totais;
  };
  /** Valores que fecham o total: desconto ou acréscimo pela diferença entre a tabela ajustada e o total. */
  const quefecha = (p: Totais, cheia: number) => ({
    cheia,
    desc: Math.max(0, p.tabela - p.total),
    acr: Math.max(0, p.total - p.tabela),
  });
  const gravar = (id: string, v: { cheia: number | null; desc: number | null; acr: number | null }) =>
    q('update vendedor.pedido set total_tabela_cheia_cents = $2, desconto_total_cents = $3, acrescimo_total_cents = $4 where id = $1', [
      id,
      v.cheia,
      v.desc,
      v.acr,
    ]);
  const ler = async (id: string) =>
    (
      await q(
        `select total_tabela_cheia_cents as cheia, desconto_total_cents as desc, acrescimo_total_cents as acr
           from vendedor.pedido where id = $1`,
        [id],
      )
    ).rows[0] as Record<'cheia' | 'desc' | 'acr', string | null>;

  it('pedidos existentes ficam com as 3 colunas nulas depois do up (sem backfill)', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const r = await q(
        `select count(*)::int as total,
                count(*) filter (where num_nulls(total_tabela_cheia_cents, desconto_total_cents, acrescimo_total_cents) <> 3)::int as preenchidos
           from vendedor.pedido`,
      );
      expect(r.rows[0]).toMatchObject({ preenchidos: 0 });
      expect((r.rows[0] as { total: number }).total).toBeGreaterThan(0);
    });
  });

  it('fecha: tabela cheia abaixo, igual ou acima da ajustada (Financ. com sinal) é aceita; volta a nulo também', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const p = await umPedido();
      for (const cheia of [Math.max(0, p.tabela - 200), p.tabela, p.tabela + 200]) {
        const v = quefecha(p, cheia);
        await gravar(p.id, v);
        expect(await ler(p.id)).toEqual({ cheia: String(v.cheia), desc: String(v.desc), acr: String(v.acr) });
      }
      // desconto e acréscimo juntos (itens com desconto e acréscimo do pedido) também fecham
      await gravar(p.id, { cheia: p.tabela, desc: 500 + Math.max(0, p.tabela - p.total), acr: 500 + Math.max(0, p.total - p.tabela) });
      await gravar(p.id, { cheia: null, desc: null, acr: null });
      expect(await ler(p.id)).toEqual({ cheia: null, desc: null, acr: null });
    });
  });

  it('não fecha: 1 centavo a mais ou a menos é recusado (23514, pedido_composicao_fecha)', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const p = await umPedido();
      const v = quefecha(p, p.tabela);
      for (const errado of [{ ...v, acr: v.acr + 1 }, { ...v, desc: v.desc + 1 }]) {
        const e = await erroNoSavepoint(
          app,
          'update vendedor.pedido set total_tabela_cheia_cents = $2, desconto_total_cents = $3, acrescimo_total_cents = $4 where id = $1',
          [p.id, errado.cheia, errado.desc, errado.acr],
        );
        expect(e?.code).toBe('23514');
        expect(e?.message).toContain('pedido_composicao_fecha');
      }
      // mudar o total_cents sem regravar a composição: livre com as 3 nulas, recusado com elas preenchidas
      const e = await erroNoSavepoint(app, 'update vendedor.pedido set total_cents = total_cents + 1 where id = $1', [p.id]);
      expect(e).toBeNull(); // ainda nulas: nada a fechar
      const p2 = await umPedido();
      await gravar(p2.id, quefecha(p2, p2.tabela));
      const e2 = await erroNoSavepoint(app, 'update vendedor.pedido set total_cents = total_cents + 1 where id = $1', [p.id]);
      expect(e2?.code).toBe('23514');
      expect(e2?.message).toContain('pedido_composicao_fecha');
    });
  });

  it('junta: uma ou duas preenchidas é recusado (23514, pedido_composicao_junta)', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const p = await umPedido();
      const v = quefecha(p, p.tabela);
      for (const parcial of [
        { cheia: v.cheia, desc: null, acr: null },
        { cheia: null, desc: v.desc, acr: v.acr },
        { cheia: v.cheia, desc: v.desc, acr: null },
      ]) {
        const e = await erroNoSavepoint(
          app,
          'update vendedor.pedido set total_tabela_cheia_cents = $2, desconto_total_cents = $3, acrescimo_total_cents = $4 where id = $1',
          [p.id, parcial.cheia, parcial.desc, parcial.acr],
        );
        expect(e?.code).toBe('23514');
        expect(e?.message).toContain('pedido_composicao_junta');
      }
    });
  });

  it('negativo recusado nas 3 (23514, pedido_composicao_nao_negativa), mesmo fechando o total', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const p = await umPedido();
      const v = quefecha(p, p.tabela);
      for (const negativo of [
        { cheia: -1, desc: v.desc, acr: v.acr },
        { cheia: v.cheia, desc: -1, acr: v.acr - v.desc - 1 },
        { cheia: v.cheia, desc: v.desc - v.acr - 1, acr: -1 },
      ]) {
        const e = await erroNoSavepoint(
          app,
          'update vendedor.pedido set total_tabela_cheia_cents = $2, desconto_total_cents = $3, acrescimo_total_cents = $4 where id = $1',
          [p.id, negativo.cheia, negativo.desc, negativo.acr],
        );
        expect(e?.code).toBe('23514');
        expect(e?.message).toContain('pedido_composicao_nao_negativa');
      }
    });
  });

  it('RLS da tabela vale para as colunas novas: B não vê nem grava a composição do pedido de A', async () => {
    await emTransacao(app, A.tenantId, async () => {
      const p = await umPedido();
      const v = quefecha(p, p.tabela);
      await gravar(p.id, v);
      await q("select set_config('app.tenant_id', $1, true)", [B.tenantId]);
      expect((await q('select total_tabela_cheia_cents from vendedor.pedido where id = $1', [p.id])).rowCount).toBe(0);
      expect((await gravar(p.id, { cheia: 1, desc: v.desc, acr: v.acr })).rowCount).toBe(0);
      await q("select set_config('app.tenant_id', $1, true)", [A.tenantId]);
      expect(await ler(p.id)).toMatchObject({ cheia: String(v.cheia) });
    });
  });
});

describe.skipIf(semBanco())('0122 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up acrescenta só as 3 colunas e os 3 CHECKs; down volta ao catálogo da anterior; down e up de novo são idempotentes', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: ANTERIOR });
      const antes = await retratoDoCatalogo(c);
      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([NOME]);
      const depois = await retratoDoCatalogo(c);
      for (const coluna of COLUNAS) expect(depois).toContain(`col vendedor.pedido.${coluna} bigint nn=false`);
      expect(depois.filter((l) => !antes.includes(l))).toHaveLength(6);
      await c.query(m122.up);
      expect(await retratoDoCatalogo(c)).toEqual(depois);
      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([NOME]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m122.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: VERSAO });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
