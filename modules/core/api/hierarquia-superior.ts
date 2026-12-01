/**
 * Leitura e eventos da hierarquia por superior imediato (T-0214, ADR 0081; RN-CORE-83, 84, 85, 88, 89). A regra é do domain
 * (`hierarquia-superior.ts`); aqui só se lê o estado do tenant (dentro de `comTenant`, RLS) e se publica
 * `core.usuario.hierarquia_alterada@1`. Consulta entre módulos `core.hierarquia_do_usuario@1` (Vendedor, na transação do pedido novo).
 */
import { escopoDoPerfil, implementarConsulta, type ClienteBanco, type TransacaoTenant, type UsuarioAutenticado } from '@macuxi/platform-sdk';
import { CONSULTA_HIERARQUIA_DO_USUARIO, EVENTO_USUARIO_HIERARQUIA_ALTERADA } from '../contracts';
import { fotografiaDaHierarquia, gerenteHerdado, type PessoaHierarquia, type Solicitante } from '../domain';

/** Todos os usuários vivos do tenant com cargo (`core.v_usuario_hierarquia`), superior gravado e situação. */
export async function lerPessoas(db: ClienteBanco): Promise<PessoaHierarquia[]> {
  const r = await db.query<PessoaHierarquia>(
    `select u.id, h.cargo, u.superior_id, u.ativo, u.acessa_sistema
       from core.usuario u join core.v_usuario_hierarquia h on h.usuario_id = u.id
      where u.deleted_at is null`,
  );
  return r.rows;
}

/** Quem opera, para a RN-CORE-89 e a RN-CORE-90: todo cargo administrativo e os perfis de escopo do tenant (admin, analista, assistente; RN-CORE-04) enxergam o tenant. */
export function solicitanteDe(usuario: Pick<UsuarioAutenticado, 'id' | 'perfil'>, pessoas: readonly PessoaHierarquia[]): Solicitante {
  const cargo = pessoas.find((p) => p.id === usuario.id)?.cargo ?? 'administrativo';
  return { id: usuario.id, cargo, admin: escopoDoPerfil(usuario.perfil) === 'tenant' || cargo === 'administrativo' };
}

type Foto = { superior_id: string | null; gerente_id: string | null };
const fotoDe = (pessoas: readonly PessoaHierarquia[]): Map<string, Foto> =>
  new Map(pessoas.map((p) => [p.id, { superior_id: p.superior_id, gerente_id: gerenteHerdado(p.id, pessoas) }]));

/**
 * Publica `core.usuario.hierarquia_alterada@1` para cada usuário cujo superior ou gerente herdado mudou entre `antes` e `depois`
 * (inclui os subordinados afetados). O agregado é o `usuario_id` (uuid).
 */
export async function publicarHierarquiaAlterada(
  tx: Pick<TransacaoTenant, 'publicar'>,
  antes: readonly PessoaHierarquia[],
  depois: readonly PessoaHierarquia[],
  origem: 'bko' | 'erp' | 'csv',
  agora: Date,
): Promise<number> {
  const a = fotoDe(antes);
  const d = fotoDe(depois);
  let n = 0;
  for (const [id, novo] of d) {
    const velho = a.get(id) ?? { superior_id: null, gerente_id: null };
    if (a.has(id) && velho.superior_id === novo.superior_id && velho.gerente_id === novo.gerente_id) continue;
    if (!a.has(id) && novo.superior_id === null && novo.gerente_id === null) continue;
    await tx.publicar(
      EVENTO_USUARIO_HIERARQUIA_ALTERADA,
      { usuario_id: id, superior_id: novo.superior_id, gerente_id: novo.gerente_id, superior_anterior_id: velho.superior_id, gerente_anterior_id: velho.gerente_id, origem, alterado_em: agora.toISOString() },
      id, // uuid do usuário: `plataforma.evento.agregado_id` é uuid; a idempotência vem do evento_id
    );
    n++;
  }
  return n;
}

/** RN-CORE-88: a fotografia do usuário no estado atual. */
export const fotografiaDoUsuario = (usuarioId: string, pessoas: readonly PessoaHierarquia[]) => fotografiaDaHierarquia(usuarioId, pessoas);

/** `core.hierarquia_do_usuario@1`: usuário inexistente = tudo nulo (o pedido grava sem fotografia, nunca falha por isso). */
export const consultaHierarquiaDoUsuario = implementarConsulta(CONSULTA_HIERARQUIA_DO_USUARIO, async (entrada, ctx) => {
  const pessoas = await lerPessoas(ctx.db);
  const eu = pessoas.find((p) => p.id === entrada.usuario_id);
  if (!eu) return { usuario_id: entrada.usuario_id, cargo: null, superior_id: null, supervisor_id: null, gerente_id: null };
  const foto = fotografiaDaHierarquia(eu.id, pessoas);
  return { usuario_id: eu.id, cargo: eu.cargo, superior_id: eu.superior_id, supervisor_id: foto.supervisor_id, gerente_id: foto.gerente_id };
});
