/**
 * T-0242: Retorno operacional de pedido (`posicao_operacional`, `criticas`, `itens_cortados`) × Postgres real com RLS.
 * Garante 100% de retrocompatibilidade com payloads legados e persistência + evolução operacional idempotente.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RetornoErp } from '../contracts';
import { EVENTO_PEDIDO_RETORNO_ERP } from './eventos';
import { executarRetornoPedidoTx } from './motor-retornos';

const A = DOIS_TENANTS.A;

describe.skipIf(semBanco())('T-0242 — executarRetornoPedidoTx × Postgres (legado e operacional)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  let conectorId: string;
  const pedidosCriados: string[] = [];

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();

    const { rows } = await admin.query<{ id: string }>(
      `insert into integracao.conector (tenant_id, identificador, nome, ativo, entidades, recebe_pedidos)
       values ($1, $2, 'Conector Teste T-0242', false, array['cliente']::text[], false)
       returning id`,
      [A.tenantId, `con-t0242-${randomUUID().slice(0, 8)}`],
    );
    conectorId = rows[0]!.id;
  });

  afterAll(async () => {
    if (pedidosCriados.length > 0) {
      await admin.query('delete from integracao.pedido_retorno where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [
        A.tenantId,
        pedidosCriados,
      ]);
      await admin.query('delete from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [
        A.tenantId,
        pedidosCriados,
      ]);
    }
    if (conectorId) {
      await admin.query('delete from integracao.conector where id = $1', [conectorId]);
    }
    await admin?.end();
    await pool?.end();
  });

  async function semearPedidoNaFila(pedidoUuid: string) {
    pedidosCriados.push(pedidoUuid);
    const payload = {
      pedido_uuid: pedidoUuid,
      numero: 'PED-T0242',
      cliente_external_id: 'CLI-1',
      itens: [
        { sequencia: 1, produto_external_id: 'SKU-1', quantidade: 10, unidade: 'UN', preco_unitario_cents: 1000 },
        { sequencia: 2, produto_external_id: 'SKU-2', quantidade: 5, unidade: 'UN', preco_unitario_cents: 2000 },
      ],
    };
    await admin.query(
      `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, estado, payload, payload_origem, enviado_em, tentativas, aprovado_em)
       values ($1, $2, 'enviado', $3::jsonb, $3::jsonb, $4::timestamptz, 1, $4::timestamptz)`,
      [A.tenantId, pedidoUuid, JSON.stringify(payload), '2026-12-06T09:50:00.000Z'],
    );
  }

  it('aceita retorno legado sem campos operacionais e mantém colunas operacionais nulas', async () => {
    const pedidoUuid = randomUUID();
    await semearPedidoNaFila(pedidoUuid);
    const publicados: Array<{ tipo: string; payload: unknown }> = [];

    const retorno = RetornoErp.parse({
      versao_contrato: 'v1',
      pedido_uuid: pedidoUuid,
      status: 'integrado',
      numero_erp: 'ERP-LEG-01',
      ocorrido_em: '2026-12-06T10:00:00.000Z',
    });

    const res = await comTenant(pool, A.tenantId, (db) =>
      executarRetornoPedidoTx(
        db,
        {
          publicar: async (tipo: string, payload: unknown) => {
            publicados.push({ tipo, payload });
          },
        } as never,
        { tenantId: A.tenantId, conectorId, retorno },
      ),
    );

    expect(res).toMatchObject({ ok: true, repetido: false, estadoAtual: 'integrado' });
    expect(publicados).toHaveLength(1);
    expect(publicados[0]!.tipo).toBe(EVENTO_PEDIDO_RETORNO_ERP);
    expect(publicados[0]!.payload).not.toHaveProperty('posicao_operacional');
    expect(publicados[0]!.payload).not.toHaveProperty('criticas');
    expect(publicados[0]!.payload).not.toHaveProperty('itens_cortados');

    const { rows: fila } = await admin.query(
      `select estado, numero_erp, posicao_operacional, criticas, itens_cortados
         from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2`,
      [A.tenantId, pedidoUuid],
    );
    expect(fila[0]).toEqual({
      estado: 'integrado',
      numero_erp: 'ERP-LEG-01',
      posicao_operacional: null,
      criticas: null,
      itens_cortados: null,
    });
  });

  it('persiste e evolui posicao_operacional, criticas e itens_cortados com idempotência no mesmo status', async () => {
    const pedidoUuid = randomUUID();
    await semearPedidoNaFila(pedidoUuid);
    const publicados: Array<{ tipo: string; payload: Record<string, unknown> }> = [];
    const txFake = {
      publicar: async (tipo: string, payload: Record<string, unknown>) => {
        publicados.push({ tipo, payload });
      },
    } as never;

    const r1 = RetornoErp.parse({
      versao_contrato: 'v1',
      pedido_uuid: pedidoUuid,
      status: 'integrado',
      numero_erp: 'ERP-OP-01',
      ocorrido_em: '2026-12-06T10:05:00.000Z',
      posicao_operacional: 'bloqueado_credito',
      criticas: [
        {
          codigo: 'CRED_LIMITE',
          severidade: 'aviso',
          mensagem: 'Cliente acima do limite comercial',
          registrado_em: '2026-12-06T10:04:00.000Z',
        },
      ],
    });

    const res1 = await comTenant(pool, A.tenantId, (db) =>
      executarRetornoPedidoTx(db, txFake, { tenantId: A.tenantId, conectorId, retorno: r1 }),
    );
    expect(res1).toMatchObject({ ok: true, repetido: false, estadoAtual: 'integrado' });

    // Reenvio idêntico deve ser idempotente (repetido = true)
    const resDup = await comTenant(pool, A.tenantId, (db) =>
      executarRetornoPedidoTx(db, txFake, { tenantId: A.tenantId, conectorId, retorno: r1 }),
    );
    expect(resDup).toMatchObject({ ok: true, repetido: true, estadoAtual: 'integrado' });
    expect(publicados).toHaveLength(1);

    // Evolução operacional no mesmo status (integrado -> integrado: em_separacao + corte)
    const r2 = RetornoErp.parse({
      versao_contrato: 'v1',
      pedido_uuid: pedidoUuid,
      status: 'integrado',
      numero_erp: 'ERP-OP-01',
      ocorrido_em: '2026-12-06T11:00:00.000Z',
      posicao_operacional: 'em_separacao',
      criticas: [],
      itens_cortados: [
        {
          sequencia: 2,
          produto_external_id: 'SKU-2',
          quantidade_pedida: 5,
          quantidade_atendida: 2,
          quantidade_cortada: 3,
          motivo: 'Saldo insuficiente no CD Manaus',
        },
      ],
    });

    const res2 = await comTenant(pool, A.tenantId, (db) =>
      executarRetornoPedidoTx(db, txFake, { tenantId: A.tenantId, conectorId, retorno: r2 }),
    );
    expect(res2).toMatchObject({ ok: true, repetido: false, estadoAtual: 'integrado' });
    expect(publicados).toHaveLength(2);
    expect(publicados[1]!.payload.posicao_operacional).toBe('em_separacao');
    expect(publicados[1]!.payload.itens_cortados).toHaveLength(1);

    const { rows: fila } = await admin.query(
      `select estado, posicao_operacional, criticas, itens_cortados
         from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2`,
      [A.tenantId, pedidoUuid],
    );
    expect(fila[0]).toMatchObject({
      estado: 'integrado',
      posicao_operacional: 'em_separacao',
      criticas: [],
      itens_cortados: [
        {
          sequencia: 2,
          produto_external_id: 'SKU-2',
          quantidade_pedida: 5,
          quantidade_atendida: 2,
          quantidade_cortada: 3,
          motivo: 'Saldo insuficiente no CD Manaus',
        },
      ],
    });

    const { rows: trilha } = await admin.query(
      `select status, posicao_operacional, criticas
         from integracao.pedido_retorno where tenant_id = $1 and pedido_uuid = $2`,
      [A.tenantId, pedidoUuid],
    );
    expect(trilha).toHaveLength(1);
    expect(trilha[0]!.posicao_operacional).toBe('bloqueado_credito');
    expect(trilha[0]!.criticas).toHaveLength(1);
  });
});
