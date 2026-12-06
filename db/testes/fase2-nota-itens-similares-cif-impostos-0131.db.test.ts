/**
 * 0131 — Fase 2 (T-0244, T-0245, T-0246, T-0247):
 *  - T-0244: `core.nota_fiscal_item` com Regra 5 + RLS isolado entre tenants, unicidade por (nota, sequencia);
 *  - T-0245: `catalogo.produto_similar` com Regra 5 + RLS + sync_ix + CHECK `produto_id <> similar_produto_id`,
 *    e colunas de previsão de chegada em `catalogo.estoque_saldo` (`previsao_chegada_em`, `oc_numero`, `oc_quantidade_escala4`);
 *  - T-0246: `v_desconto_suframa_cents` e `impostos_origem` em `vendedor.pedido` e `v_desconto_suframa_cents` em `vendedor.pedido_item`;
 *  - T-0247: `minimo_cif_cents`, `minimo_faturamento_cents` e `modalidade_frete_padrao` em `core.filial`;
 *  - up/down em banco efêmero volta exatamente ao catálogo da 0130 e reaplica sem erro.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { estoqueSaldo, produtoSimilar } from '../../modules/catalogo/db/nuvem';
import { filial, notaFiscalItem } from '../../modules/core/db/nuvem';
import { pedido, pedidoItem } from '../../modules/vendedor/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m131 = migracoes.find((m) => m.versao === '0131')!;
const ANTERIOR = migracoes[migracoes.indexOf(m131) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m131.up);
const down = semComentarios(m131.down);
const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;

describe('0131 Fase 2 nota_itens, similares, previsão, SUFRAMA e CIF filial (estático)', () => {
  it('DDL idempotente, RLS forçado, CHECKs e espelhos Drizzle em core, catalogo e vendedor', () => {
    expect(m131.nome).toBe('fase2_nota_itens_similares_cif_impostos');
    expect(up).toContain('create table core.nota_fiscal_item');
    expect(up).toContain('create table catalogo.produto_similar');
    expect(up).toContain('add column if not exists previsao_chegada_em date');
    expect(up).toContain('add column if not exists oc_numero text');
    expect(up).toContain('add column if not exists oc_quantidade_escala4 bigint');
    expect(up).toContain('add column if not exists v_desconto_suframa_cents bigint');
    expect(up).toContain('add column if not exists impostos_origem text');
    expect(up).toContain('add column if not exists minimo_cif_cents bigint');
    expect(up).toContain('add column if not exists minimo_faturamento_cents bigint');
    expect(up).toContain('add column if not exists modalidade_frete_padrao text');

    expect(Object.keys(notaFiscalItem)).toEqual(expect.arrayContaining(['nota_id', 'cliente_id', 'sequencia', 'produto_codigo', 'produto_nome', 'quantidade', 'preco_unitario_cents', 'total_cents']));
    expect(Object.keys(produtoSimilar)).toEqual(expect.arrayContaining(['produto_id', 'similar_produto_id', 'ordem', 'motivo', 'ativo']));
    expect(Object.keys(estoqueSaldo)).toEqual(expect.arrayContaining(['previsao_chegada_em', 'oc_numero', 'oc_quantidade_escala4']));
    expect(Object.keys(filial)).toEqual(expect.arrayContaining(['minimo_cif_cents', 'minimo_faturamento_cents', 'modalidade_frete_padrao']));
    expect(Object.keys(pedido)).toEqual(expect.arrayContaining(['v_desconto_suframa_cents', 'impostos_origem']));
    expect(Object.keys(pedidoItem)).toEqual(expect.arrayContaining(['v_desconto_suframa_cents']));

    expect(down).toContain('drop table if exists core.nota_fiscal_item');
    expect(down).toContain('drop table if exists catalogo.produto_similar');
    expect(down).toContain('drop column if exists minimo_cif_cents');
    expect(down).toContain('drop column if exists v_desconto_suframa_cents');
  });
});

describe.skipIf(semBanco())('0131 Fase 2 (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const app = <T extends pg.QueryResultRow = Record<string, unknown>>(tenantId: string, sql: string, params: unknown[] = []) =>
    comoPapel<T>(admin, 'macuxi_app', sql, params, tenantId).then((r) => r.rows);

  it('T-0244: core.nota_fiscal_item respeita RLS por tenant e CHECKs', async () => {
    await emTransacao(admin, null, async () => {
      const itensA = await app<{ produto_codigo: string }>(A.tenantId, 'select produto_codigo from core.nota_fiscal_item where deleted_at is null');
      const itensB = await app<{ produto_codigo: string }>(B.tenantId, 'select produto_codigo from core.nota_fiscal_item where deleted_at is null');
      expect(itensA.map((r) => r.produto_codigo)).toContain('SKU-A1');
      expect(itensA.map((r) => r.produto_codigo)).not.toContain('SKU-B1');
      expect(itensB.map((r) => r.produto_codigo)).toContain('SKU-B1');
      expect(itensB.map((r) => r.produto_codigo)).not.toContain('SKU-A1');

      const errNeg = await erroDe(
        app(A.tenantId, 'update core.nota_fiscal_item set total_cents = -10 where produto_codigo = $1', ['SKU-A1']),
      );
      expect(errNeg?.code).toBe('23514');
    });
  });

  it('T-0245: catalogo.produto_similar isola tenants e bloqueia auto-similaridade; estoque_saldo aceita previsão de chegada', async () => {
    await emTransacao(admin, null, async () => {
      const simA = await app<{ produto_id: string }>(A.tenantId, 'select produto_id from catalogo.produto_similar where deleted_at is null');
      const simB = await app<{ produto_id: string }>(B.tenantId, 'select produto_id from catalogo.produto_similar where deleted_at is null');
      expect(simA.length).toBeGreaterThan(0);
      expect(simB.length).toBeGreaterThan(0);
      expect(simA.every((r) => r.produto_id !== simB[0]!.produto_id)).toBe(true);

      const errAuto = await erroDe(
        app(
          A.tenantId,
          `insert into catalogo.produto_similar (tenant_id, produto_id, similar_produto_id) values ($1, $2, $2)`,
          [A.tenantId, A.produtos.p1],
        ),
      );
      expect(errAuto?.code).toBe('23514');

      const est = await app<{ previsao_chegada_em: string; oc_numero: string; oc_quantidade_escala4: string }>(
        A.tenantId,
        `update catalogo.estoque_saldo
            set previsao_chegada_em = '2026-12-12', oc_numero = 'OC-918', oc_quantidade_escala4 = 4000000
          where produto_id = $1
          returning to_char(previsao_chegada_em, 'YYYY-MM-DD') as previsao_chegada_em, oc_numero, oc_quantidade_escala4`,
        [A.produtos.p1],
      );
      expect(est[0]).toEqual({ previsao_chegada_em: '2026-12-12', oc_numero: 'OC-918', oc_quantidade_escala4: '4000000' });

      const errOcNeg = await erroDe(
        app(A.tenantId, 'update catalogo.estoque_saldo set oc_quantidade_escala4 = -1 where produto_id = $1', [A.produtos.p1]),
      );
      expect(errOcNeg?.code).toBe('23514');
    });
  });

  it('T-0246 & T-0247: SUFRAMA em vendedor.pedido e regras CIF em core.filial aceitam valores válidos e recusam inválidos', async () => {
    await emTransacao(admin, null, async () => {
      const p = await app<{ v_desconto_suframa_cents: string; impostos_origem: string }>(
        A.tenantId,
        `update vendedor.pedido set v_desconto_suframa_cents = 27104, impostos_origem = 'local' where id = $1
         returning v_desconto_suframa_cents, impostos_origem`,
        [A.pedidos.p1],
      );
      expect(p).toEqual([{ v_desconto_suframa_cents: '27104', impostos_origem: 'local' }]);

      const errOrigem = await erroDe(
        app(A.tenantId, `update vendedor.pedido set impostos_origem = 'desconhecida' where id = $1`, [A.pedidos.p1]),
      );
      expect(errOrigem?.code).toBe('23514');

      const f = await app<{ minimo_cif_cents: string; minimo_faturamento_cents: string; modalidade_frete_padrao: string }>(
        A.tenantId,
        `update core.filial set minimo_cif_cents = 250000, minimo_faturamento_cents = 50000, modalidade_frete_padrao = 'cif'
          where padrao = true
         returning minimo_cif_cents, minimo_faturamento_cents, modalidade_frete_padrao`,
      );
      expect(f).toEqual([{ minimo_cif_cents: '250000', minimo_faturamento_cents: '50000', modalidade_frete_padrao: 'cif' }]);

      const errMod = await erroDe(
        app(A.tenantId, `update core.filial set modalidade_frete_padrao = 'gratis' where padrao = true`),
      );
      expect(errMod?.code).toBe('23514');
    });
  });

  it('up/down em banco efêmero volta exatamente ao catálogo da 0130 e reaplica sem erro', async () => {
    const efemero: BancoDeTeste = await criarBancoDeTeste({ migrar: false });
    try {
      await comAdmin(efemero.nome, async (c) => {
        await migrarUp(c, { ate: ANTERIOR });
        const antes = await retratoDoCatalogo(c);
        await migrarUp(c, { ate: '0131' });
        const com131 = await retratoDoCatalogo(c);
        await migrarDown(c, { passos: 1 });
        expect(await retratoDoCatalogo(c)).toEqual(antes);
        await migrarUp(c, { ate: '0131' });
        expect(await retratoDoCatalogo(c)).toEqual(com131);
      });
    } finally {
      await efemero.apagar();
    }
  }, 60_000);
});
