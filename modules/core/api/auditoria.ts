/** Auditoria do Core (RN-AUD-01): grava em `plataforma.auditoria` na transação já aberta. Sem dado pessoal além de ids. */
import type { ClienteBanco } from '@macuxi/platform-sdk';

export interface RegistroAuditoria {
  acao: string;
  entidade: string;
  entidadeId: string | null;
  antes: unknown;
  depois: unknown;
}

export async function auditar(
  db: ClienteBanco,
  ctx: { usuario: { id: string | null }; superAdmin?: { id: string } | null; requestId: string },
  r: RegistroAuditoria,
): Promise<void> {
  const usuarioId = ctx.superAdmin ? null : ctx.usuario.id;
  await db.query(
    `insert into plataforma.auditoria (tenant_id, usuario_id, modulo, acao, entidade, entidade_id, antes, depois, request_id)
     values (plataforma.tenant_atual(), $1, 'core', $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
    [usuarioId, r.acao, r.entidade, r.entidadeId, JSON.stringify(r.antes), JSON.stringify(r.depois), ctx.requestId],
  );
}
