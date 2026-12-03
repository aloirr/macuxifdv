/**
 * Árvore do catálogo do tenant (RF-CAT-04): níveis e nomes vêm do ERP (ex.: Categoria › Família › Grupo › Subgrupo,
 * até 8 níveis). Funções puras: a API e o aparelho (offline) carregam as linhas e navegam com as mesmas regras.
 * Nó inativo, removido, sem pai vivo ou preso em ciclo não aparece (e leva os filhos junto): a tela nunca mostra caminho
 * quebrado. Dentro do pedido só entram os produtos da tabela de preço do cliente (RN-CAT-06).
 */
import type { ItemTabelaPreco } from '../contracts';
import { precoVisivel } from './preco';
import { compararPtBr } from '@macuxi/comum/ordem';

export interface NoCatalogo {
  id: string;
  pai_id: string | null;
  nivel: number;
  codigo: string;
  nome: string;
  ordem: number;
  ativo: boolean;
  deleted_at?: string | null | undefined;
}

export interface VinculoProdutoNo {
  produto_id: string;
  no_id: string;
  deleted_at?: string | null | undefined;
}

export interface Arvore {
  nos: ReadonlyMap<string, NoCatalogo>;
  /** Filhos vivos ordenados; a chave `null` é a raiz. */
  filhos: ReadonlyMap<string | null, readonly NoCatalogo[]>;
}

const porOrdem = (a: NoCatalogo, b: NoCatalogo) => a.ordem - b.ordem || compararPtBr(a.nome, b.nome);

export function montarArvore(linhas: readonly NoCatalogo[]): Arvore {
  const vivos = new Map(linhas.filter((n) => n.ativo && !n.deleted_at).map((n) => [n.id, n]));
  // só entra quem chega à raiz por pais vivos, sem repetir ninguém no caminho (ciclo)
  const alcanca = (n: NoCatalogo): boolean => {
    const visto = new Set<string>();
    let atual: NoCatalogo | undefined = n;
    while (atual) {
      if (visto.has(atual.id)) return false;
      visto.add(atual.id);
      if (atual.pai_id === null) return true;
      atual = vivos.get(atual.pai_id);
    }
    return false;
  };
  const nos = new Map([...vivos].filter(([, n]) => alcanca(n)));
  const filhos = new Map<string | null, NoCatalogo[]>();
  for (const n of nos.values()) filhos.set(n.pai_id, [...(filhos.get(n.pai_id) ?? []), n]);
  for (const l of filhos.values()) l.sort(porOrdem);
  return { nos, filhos };
}

export const filhosDe = (a: Arvore, paiId: string | null): readonly NoCatalogo[] => a.filhos.get(paiId) ?? [];

/** Da raiz até o nó (a trilha clicável); nó inexistente ou `null` = trilha vazia. */
export function trilhaDe(a: Arvore, noId: string | null): NoCatalogo[] {
  const trilha: NoCatalogo[] = [];
  let atual = noId === null ? undefined : a.nos.get(noId);
  while (atual) {
    trilha.unshift(atual);
    atual = atual.pai_id === null ? undefined : a.nos.get(atual.pai_id);
  }
  return trilha;
}

/** O nó e todos os níveis abaixo dele. */
export function descendentesDe(a: Arvore, noId: string): Set<string> {
  const ids = new Set<string>();
  if (!a.nos.has(noId)) return ids;
  const fila = [noId];
  while (fila.length > 0) {
    const id = fila.pop()!;
    ids.add(id);
    for (const f of filhosDe(a, id)) fila.push(f.id);
  }
  return ids;
}

/** Produtos do nó e de tudo abaixo dele; `null` = a árvore inteira. */
export function produtosDoNo(a: Arvore, vinculos: readonly VinculoProdutoNo[], noId: string | null): Set<string> {
  const nos = noId === null ? new Set(a.nos.keys()) : descendentesDe(a, noId);
  const produtos = new Set<string>();
  for (const v of vinculos) if (!v.deleted_at && nos.has(v.no_id)) produtos.add(v.produto_id);
  return produtos;
}

/** Quantos produtos há em cada filho de `paiId` (contando os níveis abaixo), só entre os `permitidos` quando informados. */
export function contarPorNo(a: Arvore, vinculos: readonly VinculoProdutoNo[], paiId: string | null, permitidos?: ReadonlySet<string>): Map<string, number> {
  const r = new Map<string, number>();
  for (const f of filhosDe(a, paiId)) {
    const ids = produtosDoNo(a, vinculos, f.id);
    r.set(f.id, permitidos ? [...ids].filter((p) => permitidos.has(p)).length : ids.size);
  }
  return r;
}

/**
 * RF-CAT-04 / RN-CAT-06: produtos com preço vigente na tabela do cliente. Cliente sem tabela = conjunto vazio; nunca
 * cai na tabela padrão nem em outra.
 */
export function produtosVendaveisNaTabela(itens: readonly ItemTabelaPreco[], tabelaId: string | null, agora: string): Set<string> {
  const r = new Set<string>();
  if (tabelaId === null) return r;
  const daTabela = itens.filter((i) => i.price_table_id === tabelaId);
  for (const id of new Set(daTabela.map((i) => i.product_id))) if (precoVisivel(id, daTabela, [], { agora, tabela_cliente_id: tabelaId }).sellable) r.add(id);
  return r;
}

/** T-0197 (R-20261125-215535): por que a lista do Catálogo aberto de dentro do pedido ficou vazia. */
export type CausaDoVazioNoPedido = 'sem_tabela' | 'tabela_sem_produto' | 'sem_catalogo';

export const TEXTOS_DO_VAZIO_NO_PEDIDO: Readonly<Record<CausaDoVazioNoPedido, string>> = {
  sem_tabela: 'Este cliente não tem tabela de preço',
  tabela_sem_produto: 'A tabela deste cliente não tem produto com preço',
  sem_catalogo: 'O catálogo ainda não está no aparelho',
};

/**
 * T-0197 / RN-CAT-06: dentro do pedido a lista só tem os produtos com preço vigente na tabela do cliente. Lista vazia culpa o
 * aparelho só quando o aparelho não tem produto nenhum; senão diz a causa do cliente (sem tabela, ou tabela sem produto com preço).
 */
export function causaDoVazioNoPedido(e: { produtosNoAparelho: number; clienteTemTabela: boolean }): CausaDoVazioNoPedido {
  if (e.produtosNoAparelho === 0) return 'sem_catalogo';
  return e.clienteTemTabela ? 'tabela_sem_produto' : 'sem_tabela';
}
