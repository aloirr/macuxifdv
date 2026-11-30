/**
 * RN-CORE-88 (T-0214, ADR 0081, H3): o pedido guarda o vendedor, o supervisor e o gerente do momento em que o servidor o
 * recebe pela primeira vez. A regra de quem é supervisor/gerente é do Core (consulta `core.hierarquia_do_usuario@1`);
 * aqui só se monta a fotografia a partir da resposta. Sem resposta, ou de outro usuário, grava sem supervisor e gerente.
 */
export interface RespostaHierarquia {
  usuario_id: string;
  supervisor_id: string | null;
  gerente_id: string | null;
}

export interface FotografiaDoPedido {
  vendedor_id: string;
  supervisor_id: string | null;
  gerente_id: string | null;
}

export function fotografiaDoPedido(vendedorId: string, resposta: RespostaHierarquia | null): FotografiaDoPedido {
  if (!resposta || resposta.usuario_id !== vendedorId) return { vendedor_id: vendedorId, supervisor_id: null, gerente_id: null };
  return { vendedor_id: vendedorId, supervisor_id: resposta.supervisor_id, gerente_id: resposta.gerente_id };
}
