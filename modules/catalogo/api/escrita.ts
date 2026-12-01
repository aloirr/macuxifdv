/**
 * Ajudantes das rotas de escrita do catálogo (T-0205): gravar e descartar o retrato do tenant depois do commit, e o 404 do produto.
 * Um lugar só para `rotas.ts` e `galeria.ts`.
 */
import { ErroNaoEncontrado, type ClienteBanco, type ContextoBase, type TransacaoTenant } from '@macuxi/platform-sdk';
import type { RepositorioCatalogo } from './repositorio';

/** Gravação que muda o cadastro do retrato (T-0119): descarta o retrato do tenant também DEPOIS do commit. */
export function criarComTenantGravando(aposGravar?: (tenantId: string) => void) {
  return async <T>(ctx: ContextoBase, fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T> => {
    try {
      return await ctx.comTenant(fn);
    } finally {
      aposGravar?.(ctx.usuario.tenant_id);
    }
  };
}

export async function produtoOu404(repo: RepositorioCatalogo, id: string) {
  const produto = await repo.produto(id);
  if (!produto) throw new ErroNaoEncontrado('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado no catálogo.');
  return produto;
}
