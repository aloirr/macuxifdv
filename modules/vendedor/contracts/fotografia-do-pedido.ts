/**
 * Consulta que o Vendedor oferece ao Core (ADR 0012, ADR 0081 D6a; RN-CORE-88; T-0214, H3): `vendedor.fotografia_do_pedido@1`.
 * Dado o pedido, devolve o trio gravado quando ele nasceu (vendedor, supervisor e gerente), para a nota do ERP copiar o do pedido.
 * Pedido inexistente (ou de outro tenant) = `encontrado: false`; pedido sem fotografia (anterior à migração 0116) = nulos. Nunca erro.
 */
import { z } from 'zod';
import { definirConsulta } from '@macuxi/platform-sdk';

export const FotografiaDoPedidoEntradaSchema = z.object({ pedido_uuid: z.string().uuid() }).strict();
export type FotografiaDoPedidoEntrada = z.infer<typeof FotografiaDoPedidoEntradaSchema>;

export const FotografiaDoPedidoSaidaSchema = z
  .object({
    encontrado: z.boolean(),
    vendedor_id: z.string().uuid().nullable(),
    supervisor_id: z.string().uuid().nullable(),
    gerente_id: z.string().uuid().nullable(),
  })
  .strict();
export type FotografiaDoPedidoSaida = z.infer<typeof FotografiaDoPedidoSaidaSchema>;

export const CONSULTA_FOTOGRAFIA_DO_PEDIDO = definirConsulta({
  nome: 'vendedor.fotografia_do_pedido@1',
  entrada: FotografiaDoPedidoEntradaSchema,
  saida: FotografiaDoPedidoSaidaSchema,
});
