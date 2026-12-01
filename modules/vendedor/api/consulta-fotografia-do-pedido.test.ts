import type { ClienteBanco, ContextoConsulta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { FotografiaDoPedidoEntradaSchema, FotografiaDoPedidoSaidaSchema } from '../contracts';
import { consultaFotografiaDoPedido } from './consulta-fotografia-do-pedido';

const PEDIDO = '0f650000-0000-4000-8000-000000000001';
const U = (n: number) => `0f650000-0000-4000-8000-0000000000${n}`;
const consultar = (linhas: object[]) =>
  consultaFotografiaDoPedido.executar(FotografiaDoPedidoEntradaSchema.parse({ pedido_uuid: PEDIDO }), {
    db: { query: async () => ({ rows: linhas }) } as unknown as ClienteBanco,
    usuario: { id: U(10), perfil: 'admin', tenant_id: 't' },
  } as unknown as ContextoConsulta);

describe('RN-CORE-88: vendedor.fotografia_do_pedido@1', () => {
  it('RN-CORE-88: devolve o trio gravado no pedido', async () => {
    const s = FotografiaDoPedidoSaidaSchema.parse(await consultar([{ vendedor_id: U(11), supervisor_id: U(12), gerente_id: U(13) }]));
    expect(s).toEqual({ encontrado: true, vendedor_id: U(11), supervisor_id: U(12), gerente_id: U(13) });
  });
  it('RN-CORE-88: pedido sem fotografia devolve supervisor e gerente nulos', async () => {
    const s = FotografiaDoPedidoSaidaSchema.parse(await consultar([{ vendedor_id: U(11), supervisor_id: null, gerente_id: null }]));
    expect(s).toEqual({ encontrado: true, vendedor_id: U(11), supervisor_id: null, gerente_id: null });
  });
  it('RN-CORE-88: pedido não encontrado (inexistente ou de outro tenant, filtrado pela RLS) devolve encontrado=false e nulos', async () => {
    expect(FotografiaDoPedidoSaidaSchema.parse(await consultar([]))).toEqual({ encontrado: false, vendedor_id: null, supervisor_id: null, gerente_id: null });
  });
  it('RN-CORE-88: a entrada é estrita e exige UUID', () => {
    expect(FotografiaDoPedidoEntradaSchema.safeParse({ pedido_uuid: 'x' }).success).toBe(false);
    expect(FotografiaDoPedidoEntradaSchema.safeParse({ pedido_uuid: PEDIDO, extra: 1 }).success).toBe(false);
  });
});
