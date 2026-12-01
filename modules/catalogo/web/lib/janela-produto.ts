/**
 * Janela do produto e ações da lista do Catálogo no BKO (T-0213; manual da marca §4.3). Funções puras: quais abas a janela tem,
 * quais ações cada linha mostra e quando há alteração não salva. As regras de negócio (RN-CAT-04, RN-CAT-09, RN-CAT-11) são do
 * domain e a API revalida.
 */

/** As abas da janela grande do produto: a ficha (conteúdo), a aplicação com as etiquetas, a referência cruzada e o "oferece junto". */
export type AbaProduto = 'ficha' | 'aplicacao' | 'referencias' | 'oferece-junto';

const ROTULOS: Record<AbaProduto, string> = { ficha: 'Ficha', aplicacao: 'Aplicação', referencias: 'Referências', 'oferece-junto': 'Oferece junto' };

/**
 * RN-CAT-04: quem não tem `produto.enriquecer` só olha o cadastro do catálogo, sem a aba Ficha (conteúdo). O produto nasce no ERP:
 * a janela só edita o que é do FDV.
 */
export function abasDoProduto(comFicha: boolean): { id: AbaProduto; rotulo: string }[] {
  const ids: AbaProduto[] = comFicha ? ['ficha', 'aplicacao', 'referencias', 'oferece-junto'] : ['aplicacao', 'referencias', 'oferece-junto'];
  return ids.map((id) => ({ id, rotulo: ROTULOS[id] }));
}

export type AcaoDoProduto = 'editar' | 'ver' | 'destacar' | 'tirar-destaque';

/**
 * Ações da linha do Catálogo (T-0213, F4): "Editar" (quem tem `produto.enriquecer`) ou "Ver" na coluna principal; "Destacar" ou
 * "Tirar destaque" na extra, só para quem tem `destaque.gerenciar`. Produto não tem Duplicar, Inativar nem Excluir: nasce no ERP.
 */
export function acoesDoProduto(p: { is_campaign: boolean }, permissoes: { podeConteudo: boolean; podeDestaque: boolean }): { principal: AcaoDoProduto; extras: AcaoDoProduto[] } {
  return {
    principal: permissoes.podeConteudo ? 'editar' : 'ver',
    extras: permissoes.podeDestaque ? [p.is_campaign ? 'tirar-destaque' : 'destacar'] : [],
  };
}

export const ROTULO_DO_PRODUTO: Record<AcaoDoProduto, string> = { editar: 'Editar', ver: 'Ver', destacar: 'Destacar', 'tirar-destaque': 'Tirar destaque' };

/** Há alteração não salva em alguma seção da janela (ficha, cadastro do catálogo ou galeria de fotos). */
export function janelaProdutoAlterada(secoes: { ficha: boolean; cadastro: boolean; fotos?: boolean }): boolean {
  return secoes.ficha || secoes.cadastro || secoes.fotos === true;
}

/** Retrato do formulário na hora em que ele carrega; `formAlterado` compara com o que a pessoa tem agora. */
export function retratoDoForm(form: unknown): string {
  return JSON.stringify(form);
}
export function formAlterado(retratoInicial: string | null, atual: unknown): boolean {
  return retratoInicial !== null && retratoInicial !== retratoDoForm(atual);
}

export type AcaoDoSinonimo = 'editar' | 'excluir';

/** Sinônimos: Editar na coluna principal e Excluir (perigo) na extra; o grupo não tem movimento, a API apaga (DELETE). */
export function acoesDoSinonimo(): { principal: AcaoDoSinonimo; extras: AcaoDoSinonimo[] } {
  return { principal: 'editar', extras: ['excluir'] };
}
