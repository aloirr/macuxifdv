import { ehColunaDeNome, ordemInicialDaTabela, type ColunaOrdenavel, type OrdemDaTabela } from './tabela-dados';

/**
 * Regra pura da `ListaCadastro` (T-0213; docs/design/componentes.md §5.7): o vazio é só um título. Sem nenhum registro,
 * "Nenhuma transportadora cadastrada"; com busca ou filtro, o texto do filtro ("Nenhuma transportadora com esses filtros.").
 * O "+ Novo" fica só no rodapé fixo, nunca dentro do vazio.
 */
export function tituloDoVazio(filtrado: boolean, vazio: string, vazioComFiltro?: string): string {
  return filtrado && vazioComFiltro ? vazioComFiltro : vazio;
}

/** Coluna da lista do cadastro: a ordenável, com o texto inteiro da célula (`texto`), que serve de chave quando falta `ordenar`. */
type ColunaDoCadastro<T> = ColunaOrdenavel<T> & { texto?: (linha: T) => string };

/**
 * T-0223 ("ordem alfabética sempre"): a lista do cadastro abre pela coluna Nome/Descrição, em ordem alfabética, e o título
 * dela troca a ordem (A→Z, Z→A). Quando a tela não deu `ordenar` a essa coluna, a chave é o `texto` dela. Sem coluna
 * Nome/Descrição, vale a primeira. As outras colunas só ordenam com `ordenar` da tela (número e data não são texto).
 */
export function colunasDaListaCadastro<T, C extends ColunaDoCadastro<T>>(colunas: ReadonlyArray<C>): C[] {
  const alvo = colunas.findIndex((c) => ehColunaDeNome(c.titulo));
  const i = alvo >= 0 ? alvo : 0;
  return colunas.map((c, j) => (j === i && !c.ordenar && c.texto ? { ...c, ordenar: c.texto } : c));
}

/** Ordem ao abrir a lista: a da tela, se veio (`null` = recebida); senão Nome/Descrição A→Z; sem ela, a primeira coluna A→Z. */
export function ordemInicialDaListaCadastro<T>(colunas: ReadonlyArray<ColunaOrdenavel<T>>, ordemInicial?: OrdemDaTabela | null): OrdemDaTabela | null {
  const ordem = ordemInicialDaTabela(colunas, ordemInicial);
  if (ordem || ordemInicial !== undefined) return ordem;
  const primeira = colunas[0];
  return primeira?.ordenar ? { coluna: primeira.id, direcao: 'asc' } : null;
}
