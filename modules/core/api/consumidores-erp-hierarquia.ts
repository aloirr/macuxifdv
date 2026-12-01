/**
 * Hierarquia do vendedor vinda do ERP (T-0214, ADR 0081 §5.5; RN-CORE-83, RN-CORE-84, RN-CORE-85). Chamada pelo consumidor de
 * `integracao.vendedor.atualizado@1` depois de gravar o vendedor. A decisão é do domain (`decidirHierarquiaDoErp`); aqui só se lê o
 * estado do tenant, se grava `core.usuario.superior_id` e se publica `core.usuario.hierarquia_alterada@1` (origem `erp`).
 * Os avisos vão para o log por linha (só o código do ERP, nunca nome nem e-mail). A carga nunca liga nem desliga o acesso de quem já existe.
 */
import type { ContextoConsumo } from '@macuxi/platform-sdk';
import { decidirHierarquiaDoErp, type PedidoHierarquiaErp } from '../domain';
import { lerPessoas, publicarHierarquiaAlterada } from './hierarquia-superior';

export async function aplicarHierarquiaDoErp(ctx: ContextoConsumo, usuarioId: string, externalId: string, registro: object): Promise<void> {
  const pedido = registro as PedidoHierarquiaErp;
  if (pedido.supervisor_external_id === undefined && pedido.gerente_external_id === undefined) return;
  const pessoas = await lerPessoas(ctx.db);
  const eu = pessoas.find((p) => p.id === usuarioId);
  if (!eu) return;
  const codigos = await ctx.db.query<{ id: string; external_id: string }>('select id, external_id from core.usuario where external_id is not null and deleted_at is null');
  const decisao = decidirHierarquiaDoErp(pedido, { id: eu.id, acessa_sistema: eu.acessa_sistema, superior_id: eu.superior_id }, pessoas, new Map(codigos.rows.map((l) => [l.external_id, l.id])));
  for (const aviso of [...decisao.avisos, ...decisao.log]) ctx.log.warn({ external_id: externalId, aviso }, 'hierarquia do vendedor do ERP: vínculo não alterado');
  if (decisao.superior_do_vendedor === undefined && !decisao.superior_do_supervisor) return;
  if (decisao.superior_do_vendedor !== undefined && decisao.superior_do_vendedor !== eu.superior_id)
    await ctx.db.query('update core.usuario set superior_id = $2 where id = $1', [eu.id, decisao.superior_do_vendedor]);
  if (decisao.superior_do_supervisor) await ctx.db.query('update core.usuario set superior_id = $2 where id = $1 and superior_id is null', [decisao.superior_do_supervisor.id, decisao.superior_do_supervisor.superior_id]);
  await publicarHierarquiaAlterada(ctx, pessoas, await lerPessoas(ctx.db), 'erp', new Date());
}
