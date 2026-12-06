/**
 * 0129 — Fase 1 (T-0240 + T-0242):
 *  - T-0240: `core.cliente_financeiro.credito_devolucao_cents` (NCC separado, bigint NOT NULL DEFAULT 0, CHECK >= 0);
 *  - T-0242: `posicao_operacional`, `criticas` / `criticas_erp` e `itens_cortados` / `itens_cortados_erp` em
 *    `integracao.pedido_fila_erp`, `integracao.pedido_retorno` e `vendedor.pedido`;
 *  - up/down em banco efêmero volta exatamente ao catálogo anterior e é idempotente.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteFinanceiro } from '../../modules/core/db/nuvem';
import { pedidoFilaErp, pedidoRetorno } from '../../modules/integracao/db/nuvem';
import { pedido } from '../../modules/vendedor/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m129 = migracoes.find((m) => m.versao === '0129')!;
const ANTERIOR = migracoes[migracoes.indexOf(m129) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m129.up);
const down = semComentarios(m129.down);
const A = DOIS_TENANTS.A;

const POSICOES = [
  'pendente',
  'bloqueado_credito',
  'bloqueado_comercial',
  'liberado',
  'em_separacao',
  'faturado_parcial',
  'faturado',
  'cancelado',
] as const;

describe('0129 crédito NCC e retorno operacional (estático)', () => {
  it('colunas idempotentes, CHECKs e espelhos Drizzle em core, integracao e vendedor', () => {
    expect(m129.nome).toBe('fase1_credito_ncc_e_retorno_operacional');
    expect(up).toContain('add column if not exists credito_devolucao_cents bigint not null default 0');
    expect(up).toContain('cliente_financeiro_credito_devolucao_nao_negativo');
    expect(up).toContain('pedido_fila_erp_posicao_operacional_valida');
    expect(up).toContain('pedido_retorno_posicao_operacional_valida');
    expect(up).toContain('pedido_posicao_operacional_valida');
    expect(Object.keys(clienteFinanceiro)).toContain('credito_devolucao_cents');
    expect(Object.keys(pedidoFilaErp)).toEqual(expect.arrayContaining(['posicao_operacional', 'criticas', 'itens_cortados']));
    expect(Object.keys(pedidoRetorno)).toEqual(expect.arrayContaining(['posicao_operacional', 'criticas', 'itens_cortados']));
    expect(Object.keys(pedido)).toEqual(expect.arrayContaining(['posicao_operacional', 'criticas_erp', 'itens_cortados_erp']));
    expect(down).toContain('drop column if exists credito_devolucao_cents');
    expect(down).toContain('drop column if exists posicao_operacional');
    expect(down).toContain('drop column if exists criticas_erp');
    expect(down).toContain('drop column if exists itens_cortados_erp');
  });
});

describe.skipIf(semBanco())('0129 crédito NCC e retorno operacional (banco, fixture dois-tenants)', () => {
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

  it('core.cliente_financeiro: credito_devolucao_cents default 0, aceita >= 0 e recusa negativo (23514)', async () => {
    await emTransacao(admin, null, async () => {
      const r = await app<{ credito_devolucao_cents: string }>(
        A.tenantId,
        `update core.cliente_financeiro set credito_devolucao_cents = 15000 where cliente_id = $1 returning credito_devolucao_cents`,
        [A.clientes.c1],
      );
      expect(r).toEqual([{ credito_devolucao_cents: '15000' }]);

      const err = await erroDe(
        app(A.tenantId, 'update core.cliente_financeiro set credito_devolucao_cents = -1 where cliente_id = $1', [A.clientes.c1]),
      );
      expect(err?.code).toBe('23514');
    });
  });

  it('vendedor.pedido: aceita as 8 posicoes operacionais + arrays jsonb e recusa valores inválidos (23514)', async () => {
    await emTransacao(admin, null, async () => {
      const criticas = [{ codigo: 'CRED_01', severidade: 'aviso', mensagem: 'Análise pendente', registrado_em: '2026-12-06T00:00:00Z' }];
      const cortes = [{ sequencia: 1, produto_external_id: 'P-1', quantidade_pedida: 10, quantidade_atendida: 6, quantidade_cortada: 4, motivo: 'Falta de estoque' }];
      for (const pos of POSICOES) {
        const res = await app<{ posicao_operacional: string }>(
          A.tenantId,
          `update vendedor.pedido set posicao_operacional = $2, criticas_erp = $3::jsonb, itens_cortados_erp = $4::jsonb
            where id = $1 returning posicao_operacional`,
          [A.pedidos.p1, pos, JSON.stringify(criticas), JSON.stringify(cortes)],
        );
        expect(res[0]?.posicao_operacional).toBe(pos);
      }

      const errPos = await erroDe(
        app(A.tenantId, "update vendedor.pedido set posicao_operacional = 'invalida' where id = $1", [A.pedidos.p1]),
      );
      expect(errPos?.code).toBe('23514');

      const errCrit = await erroDe(
        app(A.tenantId, `update vendedor.pedido set criticas_erp = '{"a":1}'::jsonb where id = $1`, [A.pedidos.p1]),
      );
      expect(errCrit?.code).toBe('23514');

      const errCorte = await erroDe(
        app(A.tenantId, `update vendedor.pedido set itens_cortados_erp = '{"a":1}'::jsonb where id = $1`, [A.pedidos.p1]),
      );
      expect(errCorte?.code).toBe('23514');
    });
  });

  it('up/down em banco efêmero volta exatamente ao catálogo da 0128 e reaplica sem erro', async () => {
    const efemero: BancoDeTeste = await criarBancoDeTeste({ migrar: false });
    try {
      await comAdmin(efemero.nome, async (c) => {
        await migrarUp(c, { ate: ANTERIOR });
        const antes = await retratoDoCatalogo(c);
        await migrarUp(c, { ate: '0129' });
        const com129 = await retratoDoCatalogo(c);
        await migrarDown(c, { passos: 1 });
        expect(await retratoDoCatalogo(c)).toEqual(antes);
        await migrarUp(c, { ate: '0129' });
        expect(await retratoDoCatalogo(c)).toEqual(com129);
      });
    } finally {
      await efemero.apagar();
    }
  }, 60_000);
});
