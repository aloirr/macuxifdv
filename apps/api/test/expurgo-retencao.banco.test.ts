/**
 * Expurgo da outbox (`0011`) e retenção da integração (`0124`) × Postgres real usando o papel `macuxi_worker`.
 * Prova a correção do achado `1D-07`: `macuxi_worker` executa `expurgarOutbox` e `expurgarRetencaoIntegracao`,
 * remove eventos publicados vencidos e chaves `idempotencia_api` expiradas sem tocar em eventos pendentes.
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  expurgarOutbox,
  expurgarRetencaoIntegracao,
  SQL_EXISTE_EXPURGO_INTEGRACAO,
  SQL_EXISTE_EXPURGO_OUTBOX,
} from '../src/expurgo-retencao';

const A = DOIS_TENANTS.A;

describe.skipIf(semBanco())('expurgo de outbox e retenção de integração × Postgres (1D-07)', () => {
  let admin: pg.Client;
  let poolWorker: pg.Pool;
  let temOutbox = false;
  let temIntegracao = false;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    const urlWorker = banco().urlWorker;
    if (!urlWorker) throw new Error('banco de teste sem urlWorker (MACUXI_PG_WORKER_SENHA)');
    poolWorker = new pg.Pool({ connectionString: urlWorker, max: 2 });
    temOutbox = Boolean((await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_OUTBOX)).rows[0]?.ok);
    temIntegracao = Boolean((await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_INTEGRACAO)).rows[0]?.ok);
  });

  afterAll(async () => {
    await admin?.end();
    await poolWorker?.end();
  });

  it('1D-07: macuxi_worker expurga evento publicado vencido sem remover pendente nem recente', async (ctx) => {
    if (!temOutbox) ctx.skip();
    const evVencido = randomUUID();
    const evPendente = randomUUID();
    const evRecente = randomUUID();
    const agora = new Date();
    const vencidoEm = new Date(agora.getTime() - 45 * 24 * 60 * 60_000).toISOString();
    const recenteEm = new Date(agora.getTime() - 2 * 24 * 60 * 60_000).toISOString();
    try {
      await admin.query(
        `insert into plataforma.evento (id, tenant_id, modulo, nome, agregado_id, ocorrido_em, publicado_em, payload)
         values ($1, $4, 'integracao', 'integracao.lote.concluido@1', $1, $5::timestamptz, $5::timestamptz, '{}'::jsonb),
                ($2, $4, 'integracao', 'integracao.lote.concluido@1', $2, $5::timestamptz, null, '{}'::jsonb),
                ($3, $4, 'integracao', 'integracao.lote.concluido@1', $3, $6::timestamptz, $6::timestamptz, '{}'::jsonb)`,
        [evVencido, evPendente, evRecente, A.tenantId, vencidoEm, recenteEm],
      );

      const resumo = await expurgarOutbox(poolWorker, agora);
      expect(resumo.evento).toBeGreaterThanOrEqual(1);

      const { rows } = await admin.query<{ id: string }>(
        'select id from plataforma.evento where id = any($1::uuid[])',
        [[evVencido, evPendente, evRecente]],
      );
      const vivos = new Set(rows.map((r) => r.id));
      expect(vivos.has(evVencido)).toBe(false);
      expect(vivos.has(evPendente)).toBe(true);
      expect(vivos.has(evRecente)).toBe(true);
    } finally {
      await admin.query('delete from plataforma.evento where id = any($1::uuid[])', [[evVencido, evPendente, evRecente]]);
    }
  });

  it('1D-07: macuxi_worker expurga idempotencia_api vencida mantendo chaves ainda vigentes', async (ctx) => {
    if (!temIntegracao) ctx.skip();
    const conectorRes = await admin.query<{ id: string }>(
      'select id from integracao.conector where tenant_id = $1 limit 1',
      [A.tenantId],
    );
    const conectorId = conectorRes.rows[0]?.id;
    if (!conectorId) throw new Error('fixture do tenant A sem conector em integracao.conector');
    const chaveVencida = `exp-v-${randomUUID()}`;
    const chaveVigente = `exp-a-${randomUUID()}`;
    const agora = new Date();
    const expiraPassado = new Date(agora.getTime() - 2 * 60 * 60_000).toISOString();
    const expiraFuturo = new Date(agora.getTime() + 12 * 60 * 60_000).toISOString();
    try {
      await admin.query(
        `insert into integracao.idempotencia_api (tenant_id, conector_id, metodo, caminho, chave, hash_corpo, status_http, resposta_json, expira_em)
         values ($1, $2, 'POST', '/v1/pedidos', $3, $5, 201, '{}'::jsonb, $7::timestamptz),
                ($1, $2, 'POST', '/v1/pedidos', $4, $6, 201, '{}'::jsonb, $8::timestamptz)`,
        [
          A.tenantId,
          conectorId,
          chaveVencida,
          chaveVigente,
          'a'.repeat(64),
          'b'.repeat(64),
          expiraPassado,
          expiraFuturo,
        ],
      );

      const resumo = await expurgarRetencaoIntegracao(poolWorker, agora);
      expect(resumo.totais.idempotencia_api ?? 0).toBeGreaterThanOrEqual(1);

      const { rows } = await admin.query<{ chave: string }>(
        'select chave from integracao.idempotencia_api where tenant_id = $1 and chave = any($2::text[])',
        [A.tenantId, [chaveVencida, chaveVigente]],
      );
      const vivas = new Set(rows.map((r) => r.chave));
      expect(vivas.has(chaveVencida)).toBe(false);
      expect(vivas.has(chaveVigente)).toBe(true);
    } finally {
      await admin.query('delete from integracao.idempotencia_api where tenant_id = $1 and chave = any($2::text[])', [
        A.tenantId,
        [chaveVencida, chaveVigente],
      ]);
    }
  });
});
