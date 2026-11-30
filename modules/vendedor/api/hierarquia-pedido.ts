/**
 * RN-CORE-88 (T-0214, H3): lê a hierarquia do vendedor no momento em que o servidor recebe o pedido novo, pela consulta
 * `core.hierarquia_do_usuario@1` (ADR 0012). Nunca falha o pedido: consulta ainda não registrada, erro ou usuário inexistente
 * gravam sem fotografia (supervisor e gerente nulos).
 * Depende da etapa B do Core (registro da consulta e export em `@macuxi/core/contracts`); até lá o import é pelo arquivo do contrato.
 */
import type { TransacaoTenant } from '@macuxi/platform-sdk';
import { CONSULTA_HIERARQUIA_DO_USUARIO } from '../../core/contracts/hierarquia-superior';
import { fotografiaDoPedido, type FotografiaDoPedido } from '../domain/fotografia-pedido';

export async function fotografarHierarquia(tx: TransacaoTenant, vendedorId: string): Promise<FotografiaDoPedido> {
  try {
    const r = await tx.consultar(CONSULTA_HIERARQUIA_DO_USUARIO, { usuario_id: vendedorId });
    return fotografiaDoPedido(vendedorId, r);
  } catch {
    return fotografiaDoPedido(vendedorId, null);
  }
}
