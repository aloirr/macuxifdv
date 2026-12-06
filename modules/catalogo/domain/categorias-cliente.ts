/**
 * RN-CAT-24 (Benchmark Mercos — migração 0134): restrição e liberação de categorias por cliente.
 *
 * Regras puras (rodam na API, no BKO Web e no app offline):
 *  - Quando `restringir_categorias = false`: todas as categorias ativas e todos os produtos ficam liberados (retrocompatível).
 *  - Quando `restringir_categorias = true`: apenas as categorias explicitamente liberadas ao cliente e seus descendentes
 *    ativos na árvore `catalogo.catalogo_no` ficam permitidos; produtos sem vínculo com nenhuma categoria permitida ficam ocultos.
 *  - Se `restringir_categorias = true` e `categoriasLiberadasIds` estiver vazia, nenhuma categoria/produto é liberado.
 */

export interface NoCategoriaCliente {
  readonly id: string;
  readonly pai_id: string | null;
  readonly ativo?: boolean;
}

export interface VinculoProdutoCategoria {
  readonly produto_id: string;
  readonly no_id: string;
}

/**
 * Expande os IDs diretamente liberados para incluir todos os nós descendentes ativos na árvore do catálogo.
 * Protegida contra ciclos na relação `pai_id` e insensível a nós inativos.
 */
export function expandirCategoriasLiberadas(
  nos: readonly NoCategoriaCliente[],
  categoriasLiberadasIds: readonly string[],
): Set<string> {
  const ativosPorId = new Map<string, NoCategoriaCliente>();
  const filhosPorPai = new Map<string, string[]>();

  for (const no of nos) {
    if (no.ativo === false) continue;
    ativosPorId.set(no.id, no);
    if (no.pai_id) {
      const lista = filhosPorPai.get(no.pai_id);
      if (lista) lista.push(no.id);
      else filhosPorPai.set(no.pai_id, [no.id]);
    }
  }

  const permitidos = new Set<string>();
  const fila: string[] = [];

  for (const id of categoriasLiberadasIds) {
    if (ativosPorId.has(id) && !permitidos.has(id)) {
      permitidos.add(id);
      fila.push(id);
    }
  }

  while (fila.length > 0) {
    const atual = fila.shift()!;
    const filhos = filhosPorPai.get(atual);
    if (!filhos) continue;
    for (const filhoId of filhos) {
      if (!permitidos.has(filhoId)) {
        permitidos.add(filhoId);
        fila.push(filhoId);
      }
    }
  }

  return permitidos;
}

/**
 * Filtra os nós da árvore permitidos para o cliente:
 * - `restringirCategorias = false`: devolve todos os nós ativos;
 * - `restringirCategorias = true`: devolve apenas nós liberados diretamente ou descendentes destes.
 */
export function filtrarCategoriasPermitidasParaCliente<T extends NoCategoriaCliente>(
  nos: readonly T[],
  restringirCategorias: boolean,
  categoriasLiberadasIds: readonly string[],
): T[] {
  const ativos = nos.filter((n) => n.ativo !== false);
  if (!restringirCategorias) return ativos;
  const permitidos = expandirCategoriasLiberadas(ativos, categoriasLiberadasIds);
  return ativos.filter((n) => permitidos.has(n.id));
}

/**
 * Verifica se um produto (com seus nós da árvore) é permitido para o cliente.
 */
export function produtoPermitidoPorCategorias(
  produtoNosIds: readonly string[],
  categoriasPermitidas: ReadonlySet<string>,
  restringirCategorias: boolean,
): boolean {
  if (!restringirCategorias) return true;
  if (categoriasPermitidas.size === 0 || produtoNosIds.length === 0) return false;
  return produtoNosIds.some((noId) => categoriasPermitidas.has(noId));
}

/**
 * Filtra uma lista de produtos de acordo com as categorias liberadas do cliente (incluindo descendentes).
 */
export function filtrarProdutosPorCategoriasDoCliente<T extends { readonly id: string }>(
  produtos: readonly T[],
  vinculosProdutoNo: readonly VinculoProdutoCategoria[],
  nos: readonly NoCategoriaCliente[],
  restringirCategorias: boolean,
  categoriasLiberadasIds: readonly string[],
): T[] {
  if (!restringirCategorias) return [...produtos];
  const permitidos = expandirCategoriasLiberadas(nos, categoriasLiberadasIds);
  if (permitidos.size === 0) return [];

  const nosPorProduto = new Map<string, string[]>();
  for (const v of vinculosProdutoNo) {
    const lista = nosPorProduto.get(v.produto_id);
    if (lista) lista.push(v.no_id);
    else nosPorProduto.set(v.produto_id, [v.no_id]);
  }

  return produtos.filter((p) =>
    produtoPermitidoPorCategorias(nosPorProduto.get(p.id) ?? [], permitidos, true),
  );
}
