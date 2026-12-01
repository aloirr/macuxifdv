/**
 * Consulta `vendedor.fotografia_do_pedido@1` na API (ADR 0081 D6a; RN-CORE-88; T-0214, H3). Só SQL em `vendedor.pedido`, na
 * transação de quem consulta (RLS do tenant: pedido de outro tenant não é encontrado). Lê as colunas da migração 0116.
 */
import { implementarConsulta } from '@macuxi/platform-sdk';
import { CONSULTA_FOTOGRAFIA_DO_PEDIDO } from '../contracts';

interface LinhaFotografia {
  vendedor_id: string;
  supervisor_id: string | null;
  gerente_id: string | null;
}

export const consultaFotografiaDoPedido = implementarConsulta(CONSULTA_FOTOGRAFIA_DO_PEDIDO, async (entrada, ctx) => {
  const r = await ctx.db.query<LinhaFotografia>(
    'select vendedor_id, supervisor_id, gerente_id from vendedor.pedido where id = $1 and deleted_at is null',
    [entrada.pedido_uuid],
  );
  const l = r.rows[0];
  if (!l) return { encontrado: false, vendedor_id: null, supervisor_id: null, gerente_id: null };
  return { encontrado: true, vendedor_id: l.vendedor_id, supervisor_id: l.supervisor_id, gerente_id: l.gerente_id };
});
