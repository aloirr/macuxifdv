/**
 * Regra pura da `ListaCadastro` (T-0213; docs/design/componentes.md §5.7): o vazio é só um título. Sem nenhum registro,
 * "Nenhuma transportadora cadastrada"; com busca ou filtro, o texto do filtro ("Nenhuma transportadora com esses filtros.").
 * O "+ Novo" fica só no rodapé fixo, nunca dentro do vazio.
 */
export function tituloDoVazio(filtrado: boolean, vazio: string, vazioComFiltro?: string): string {
  return filtrado && vazioComFiltro ? vazioComFiltro : vazio;
}
