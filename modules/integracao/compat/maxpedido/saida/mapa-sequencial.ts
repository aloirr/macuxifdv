/**
 * Mapeamento sequencial isolado por tenant (`BIGINT <-> UUID` — ADR 0092 §6.1, RN-INT-40):
 * - Nunca usa sequência global (evita vazamento de volume entre tenants);
 * - Incremento atômico em `integracao.compat_sequencia` + gravação idempotente em `compat_pedido_mapa` e `compat_cliente_mapa`.
 */
import type { ClienteBanco } from '@macuxi/platform-sdk';

async function proximoNumeroTenant(
  db: ClienteBanco,
  tenantId: string,
  tipo: 'pedido' | 'cliente',
): Promise<number> {
  const inicial = tipo === 'pedido' ? 100_000 : 5_000;
  await db.query(
    `insert into integracao.compat_sequencia (tenant_id, tipo, ultimo_numero)
     values ($1, $2, $3)
     on conflict (tenant_id, tipo) where deleted_at is null do nothing`,
    [tenantId, tipo, inicial],
  );
  const { rows } = await db.query<{ ultimo_numero: string | number }>(
    `update integracao.compat_sequencia
        set ultimo_numero = ultimo_numero + 1
      where tenant_id = $1 and tipo = $2 and deleted_at is null
      returning ultimo_numero`,
    [tenantId, tipo],
  );
  return Number(rows[0]!.ultimo_numero);
}

/** Garante (de forma idempotente) um `id_pedido` BIGINT único no tenant para `pedidoUuid`. */
export async function garantirIdPedidoCompat(
  db: ClienteBanco,
  tenantId: string,
  pedidoUuid: string,
): Promise<number> {
  const existente = await db.query<{ id_pedido: string | number }>(
    `select id_pedido from integracao.compat_pedido_mapa where tenant_id = $1 and pedido_uuid = $2 and deleted_at is null limit 1`,
    [tenantId, pedidoUuid],
  );
  if (existente.rows[0]) return Number(existente.rows[0].id_pedido);

  const novoNum = await proximoNumeroTenant(db, tenantId, 'pedido');
  const ins = await db.query<{ id_pedido: string | number }>(
    `insert into integracao.compat_pedido_mapa (tenant_id, id_pedido, pedido_uuid)
     values ($1, $2, $3)
     on conflict (tenant_id, pedido_uuid) do update set pedido_uuid = excluded.pedido_uuid
     returning id_pedido`,
    [tenantId, novoNum, pedidoUuid],
  );
  return Number(ins.rows[0]!.id_pedido);
}

/** Resolve `id_pedido` (numpedrca) -> `pedido_uuid` no tenant. */
export async function resolverPedidoUuidPorIdCompat(
  db: ClienteBanco,
  tenantId: string,
  idPedido: number,
): Promise<string | null> {
  const { rows } = await db.query<{ pedido_uuid: string }>(
    `select pedido_uuid from integracao.compat_pedido_mapa where tenant_id = $1 and id_pedido = $2 and deleted_at is null limit 1`,
    [tenantId, idPedido],
  );
  return rows[0]?.pedido_uuid ?? null;
}

/** Garante (de forma idempotente) um `id_cliente` BIGINT único no tenant para `preCadastroUuid`. */
export async function garantirIdClienteCompat(
  db: ClienteBanco,
  tenantId: string,
  preCadastroUuid: string,
): Promise<number> {
  const existente = await db.query<{ id_cliente: string | number }>(
    `select id_cliente from integracao.compat_cliente_mapa where tenant_id = $1 and pre_cadastro_uuid = $2 and deleted_at is null limit 1`,
    [tenantId, preCadastroUuid],
  );
  if (existente.rows[0]) return Number(existente.rows[0].id_cliente);

  const novoNum = await proximoNumeroTenant(db, tenantId, 'cliente');
  const ins = await db.query<{ id_cliente: string | number }>(
    `insert into integracao.compat_cliente_mapa (tenant_id, id_cliente, pre_cadastro_uuid)
     values ($1, $2, $3)
     on conflict (tenant_id, pre_cadastro_uuid) do update set pre_cadastro_uuid = excluded.pre_cadastro_uuid
     returning id_cliente`,
    [tenantId, novoNum, preCadastroUuid],
  );
  return Number(ins.rows[0]!.id_cliente);
}

/** Resolve `id_cliente` -> `pre_cadastro_uuid` no tenant. */
export async function resolverPreCadastroUuidPorIdCompat(
  db: ClienteBanco,
  tenantId: string,
  idCliente: number,
): Promise<string | null> {
  const { rows } = await db.query<{ pre_cadastro_uuid: string }>(
    `select pre_cadastro_uuid from integracao.compat_cliente_mapa where tenant_id = $1 and id_cliente = $2 and deleted_at is null limit 1`,
    [tenantId, idCliente],
  );
  return rows[0]?.pre_cadastro_uuid ?? null;
}
