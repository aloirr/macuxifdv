/**
 * 0134 — Benchmark Mercos (Itens 1 a 4):
 *  - Item 1: `vendedor.prazo_pagamento.valor_minimo_cents` (BIGINT NOT NULL DEFAULT 0, CHECK >= 0);
 *  - Item 2: índice `catalogo.produto_midia_fotos_hash_ix` em `(tenant_id, produto_id, ordem)` para consulta de hashes das fotos;
 *  - Item 3: `core.cliente.restringir_categorias` (DEFAULT FALSE) e `catalogo.cliente_categoria_liberada` (Regra 5 + RLS + sync_ix + unicidade viva);
 *  - Item 4: colunas de cancelamento/estorno em `vendedor.pedido_faturamento` + `GRANT UPDATE` + `integracao.pedido_faturamento_nota` (Regra 5 + RLS + unicidade ativa);
 *  - up/down em banco efêmero volta exatamente ao catálogo da 0133 e reaplica sem erro.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteCategoriaLiberada } from '../../modules/catalogo/db/nuvem';
import { cliente } from '../../modules/core/db/nuvem';
import { pedidoFaturamentoNota } from '../../modules/integracao/db/nuvem';
import { pedidoFaturamento, prazoPagamento } from '../../modules/vendedor/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m134 = migracoes.find((m) => m.versao === '0134')!;
const ANTERIOR = migracoes[migracoes.indexOf(m134) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m134.up);
const down = semComentarios(m134.down);
const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;

describe('0134 Benchmark Mercos: prazo valor mínimo, fotos por hash, categorias liberadas e estorno NF (estático)', () => {
  it('DDL idempotente, RLS forçado, CHECKs e espelhos Drizzle em core, catalogo, vendedor e integracao', () => {
    expect(m134.nome).toBe('benchmark_mercos_prazo_fotos_categorias_estorno');
    expect(up).toContain('alter table vendedor.prazo_pagamento add column if not exists valor_minimo_cents bigint not null default 0;');
    expect(up).toContain('create index if not exists produto_midia_fotos_hash_ix on catalogo.produto_midia');
    expect(up).toContain('alter table core.cliente add column if not exists restringir_categorias boolean not null default false;');
    expect(up).toContain('create table catalogo.cliente_categoria_liberada');
    expect(up).toContain('alter table vendedor.pedido_faturamento add column if not exists cancelada_em timestamptz;');
    expect(up).toContain('create table integracao.pedido_faturamento_nota');

    expect(Object.keys(prazoPagamento)).toEqual(expect.arrayContaining(['valor_minimo_cents']));
    expect(Object.keys(cliente)).toEqual(expect.arrayContaining(['restringir_categorias']));
    expect(Object.keys(clienteCategoriaLiberada)).toEqual(expect.arrayContaining(['cliente_id', 'categoria_id']));
    expect(Object.keys(pedidoFaturamento)).toEqual(expect.arrayContaining(['cancelada_em', 'cancelamento_evento_id', 'cancelamento_motivo']));
    expect(Object.keys(pedidoFaturamentoNota)).toEqual(expect.arrayContaining(['pedido_uuid', 'numero_nf', 'serie_nf', 'itens_json', 'faturada_em', 'cancelada_em', 'cancelamento_motivo']));

    expect(down).toContain('drop table if exists integracao.pedido_faturamento_nota');
    expect(down).toContain('drop table if exists catalogo.cliente_categoria_liberada');
    expect(down).toContain('drop column if exists restringir_categorias');
    expect(down).toContain('drop column if exists valor_minimo_cents');
  });
});

describe.skipIf(semBanco())('0134 Benchmark Mercos (banco, fixture dois-tenants)', () => {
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

  it('Item 1: vendedor.prazo_pagamento.valor_minimo_cents aceita >= 0 e bloqueia negativo', async () => {
    await emTransacao(admin, null, async () => {
      const prazoA = await app<{ id: string; valor_minimo_cents: string }>(
        A.tenantId,
        'select id, valor_minimo_cents from vendedor.prazo_pagamento where deleted_at is null limit 1',
      );
      expect(prazoA.length).toBeGreaterThan(0);
      expect(prazoA[0]!.valor_minimo_cents).toBe('0');

      const atualizado = await app<{ valor_minimo_cents: string }>(
        A.tenantId,
        'update vendedor.prazo_pagamento set valor_minimo_cents = 150000 where id = $1 returning valor_minimo_cents',
        [prazoA[0]!.id],
      );
      expect(atualizado[0]!.valor_minimo_cents).toBe('150000');

      const errNeg = await erroDe(
        app(A.tenantId, 'update vendedor.prazo_pagamento set valor_minimo_cents = -1 where id = $1', [prazoA[0]!.id]),
      );
      expect(errNeg?.code).toBe('23514');
    });
  });

  it('Item 3: core.cliente.restringir_categorias (default false) e catalogo.cliente_categoria_liberada com RLS e unicidade', async () => {
    await emTransacao(admin, null, async () => {
      const cliA = await app<{ restringir_categorias: boolean }>(
        A.tenantId,
        'select restringir_categorias from core.cliente where id = $1',
        [A.clientes.c1],
      );
      expect(cliA[0]!.restringir_categorias).toBe(false);

      await app(A.tenantId, 'update core.cliente set restringir_categorias = true where id = $1', [A.clientes.c1]);
      const noA = await app<{ id: string }>(
        A.tenantId,
        `insert into catalogo.catalogo_no (tenant_id, nivel, codigo, nome) values ($1, 1, 'CAT-MERCOS-A', 'Linha A') returning id`,
        [A.tenantId],
      );
      const catId = noA[0]!.id;

      await app(
        A.tenantId,
        `insert into catalogo.cliente_categoria_liberada (tenant_id, cliente_id, categoria_id) values ($1, $2, $3)`,
        [A.tenantId, A.clientes.c1, catId],
      );

      // Duplicata viva bloqueada
      const errDup = await erroDe(
        app(
          A.tenantId,
          `insert into catalogo.cliente_categoria_liberada (tenant_id, cliente_id, categoria_id) values ($1, $2, $3)`,
          [A.tenantId, A.clientes.c1, catId],
        ),
      );
      expect(errDup?.code).toBe('23505');

      // Isolamento RLS: tenant B não enxerga registro do tenant A
      const visivelB = await app(B.tenantId, 'select id from catalogo.cliente_categoria_liberada where categoria_id = $1', [catId]);
      expect(visivelB).toEqual([]);
    });
  });

  it('Item 4: estorno reversível em vendedor.pedido_faturamento e integracao.pedido_faturamento_nota com RLS e unicidade', async () => {
    await emTransacao(admin, null, async () => {
      const pedidoA = await app<{ id: string }>(
        A.tenantId,
        'select id from vendedor.pedido where deleted_at is null limit 1',
      );
      const pedidoId = pedidoA[0]!.id;

      const nota = await app<{ id: string; numero_nf: string }>(
        A.tenantId,
        `insert into integracao.pedido_faturamento_nota
          (tenant_id, pedido_uuid, numero_nf, serie_nf, total_cents, itens_json, faturada_em)
         values ($1, $2, 'NF-9001', '1', 50000, $3::jsonb, now())
         returning id, numero_nf`,
        [A.tenantId, pedidoId, JSON.stringify([{ sequencia: 1, produto_external_id: 'SKU-1', quantidade: 5, valor_cents: 50000 }])],
      );
      expect(nota[0]!.numero_nf).toBe('NF-9001');

      // Duplicata ativa bloqueada
      const errDup = await erroDe(
        app(
          A.tenantId,
          `insert into integracao.pedido_faturamento_nota
            (tenant_id, pedido_uuid, numero_nf, serie_nf, total_cents, itens_json, faturada_em)
           values ($1, $2, 'NF-9001', '1', 50000, '[]'::jsonb, now())`,
          [A.tenantId, pedidoId],
        ),
      );
      expect(errDup?.code).toBe('23505');

      // Isolamento RLS: tenant B não enxerga nota do tenant A
      const visivelB = await app(B.tenantId, 'select id from integracao.pedido_faturamento_nota where pedido_uuid = $1', [pedidoId]);
      expect(visivelB).toEqual([]);

      // Cancelar a nota permite estorno e respeita CHECK de coerência
      const cancelada = await app<{ cancelada_em: Date | null; cancelamento_motivo: string | null }>(
        A.tenantId,
        `update integracao.pedido_faturamento_nota
            set cancelada_em = now(), cancelamento_motivo = 'NF cancelada na SEFAZ'
          where id = $1
          returning cancelada_em, cancelamento_motivo`,
        [nota[0]!.id],
      );
      expect(cancelada[0]!.cancelada_em).not.toBeNull();
      expect(cancelada[0]!.cancelamento_motivo).toBe('NF cancelada na SEFAZ');

      // Coerência em vendedor.pedido_faturamento: cancelamento_motivo sem cancelada_em falha CHECK
      const errCoerencia = await erroDe(
        app(
          A.tenantId,
          `insert into vendedor.pedido_faturamento
            (tenant_id, pedido_id, evento_id, parcial, nota_numero, nota_serie, nota_total_cents, itens, faturado_em, cancelamento_motivo)
           values ($1, $2, gen_random_uuid(), true, 'NF-9002', '1', 10000, '[]'::jsonb, now(), 'Sem data')`,
          [A.tenantId, pedidoId],
        ),
      );
      expect(errCoerencia?.code).toBe('23514');
    });
  });

  it(`up para ${ANTERIOR}, aplica 0134, desfaz volta ao catálogo exato de ${ANTERIOR} e reaplica sem erro`, async () => {
    const efemero: BancoDeTeste = await criarBancoDeTeste({ migrar: false });
    try {
      await comAdmin(efemero.nome, async (c) => {
        await migrarUp(c, { ate: ANTERIOR });
        const antes = await retratoDoCatalogo(c);
        await migrarUp(c, { ate: '0134' });
        const com134 = await retratoDoCatalogo(c);
        await migrarDown(c, { passos: 1 });
        expect(await retratoDoCatalogo(c)).toEqual(antes);
        await migrarUp(c, { ate: '0134' });
        expect(await retratoDoCatalogo(c)).toEqual(com134);
      });
    } finally {
      await efemero.apagar();
    }
  }, 60_000);
});
