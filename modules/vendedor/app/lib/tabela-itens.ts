/**
 * Identificação, faturamento e larguras da tabela do Resumo e do detalhe. O Código tem largura pelo conteúdo (o maior código das linhas
 * ou o cabeçalho "Código"), presa entre um mínimo e um máximo; as colunas numéricas dividem o resto por peso.
 * Monoespaçada 12: cerca de 7,3 dp por caractere.
 */
import type { ProdutoSync } from '@macuxi/core/contracts';
import { textoItemFaturado } from '../../domain/retorno-erp';
import type { LinhaDeItemEmTabela } from './detalhe-pedido';

export type ReferenciaDoItem = { product_id?: string; erp_code: string; description: string; brand?: string | null };
type ProdutoDaTela = Pick<ProdutoSync, 'id' | 'sku' | 'nome' | 'marca' | 'deleted_at'>;

/** RF-VEN-05: completa a identificação só na tela. O retrato do pedido e o PDF continuam intactos. */
export function identificarItensDaTela<T extends ReferenciaDoItem>(itens: readonly T[], produtos: readonly ProdutoDaTela[]): readonly T[] {
  const faltantes = new Set<string>();
  for (const item of itens) {
    if (item.product_id && (!item.erp_code.trim() || !item.description.trim())) faltantes.add(item.product_id);
  }
  if (!faltantes.size) return itens;
  const cadastro = new Map<string, ProdutoDaTela>();
  for (const produto of produtos) {
    if (!produto.deleted_at && faltantes.has(produto.id)) cadastro.set(produto.id, produto);
    if (cadastro.size === faltantes.size) break;
  }
  return itens.map((item) => {
    const produto = item.product_id ? cadastro.get(item.product_id) : undefined;
    if (!produto || (item.erp_code.trim() && item.description.trim())) return item;
    return {
      ...item,
      erp_code: item.erp_code.trim() || produto.sku.trim(),
      description: item.description.trim() || produto.nome.trim(),
      brand: item.brand?.trim() || (item.description.trim() ? null : produto.marca),
    };
  });
}

/** Na ausência do código, use a descrição ou a posição na tabela. Nenhum UUID é apresentado como SKU. */
export function identificacaoDaLinha(item: Pick<LinhaDeItemEmTabela, 'codigo' | 'nomeComMarca'>, indice: number) {
  const codigo = item.codigo.trim();
  const nome = item.nomeComMarca.trim();
  return { valor: codigo || nome || `Item ${indice + 1}`, id: codigo || `item-${indice + 1}`, balao: codigo && nome && nome !== codigo ? nome : null };
}

/** A situação comum considera o pedido inteiro, inclusive as linhas além das oito visíveis. */
export function faturamentoDosItens(itens: readonly { quantity: number; quantity_base?: number; quantity_invoiced?: number }[], temCorteOuNota: boolean) {
  const agrupar = !temCorteOuNota && itens.length > 1 && itens.every((item) => item.quantity_invoiced === 0);
  if (agrupar) {
    const primeiro = itens[0]!;
    return { comum: textoItemFaturado(primeiro.quantity_base ?? primeiro.quantity, primeiro.quantity_invoiced), porItem: itens.map(() => null) };
  }
  return { comum: null, porItem: itens.map((item) => textoItemFaturado(item.quantity_base ?? item.quantity, item.quantity_invoiced)) };
}

export const DP_POR_CARACTERE_DO_CODIGO = 7.3;
export const CODIGO_MIN_DP = 48;
export const CODIGO_MAX_DP = 96;
const CABECALHO_CODIGO = 'Código';

export function larguraDoCodigo(codigos: ReadonlyArray<string>): number {
  const maior = codigos.reduce((m, c) => Math.max(m, c.length), CABECALHO_CODIGO.length);
  return Math.min(CODIGO_MAX_DP, Math.max(CODIGO_MIN_DP, Math.ceil(maior * DP_POR_CARACTERE_DO_CODIGO)));
}

/** Abaixo de 276 dp para margens e colunas numéricas, agrupe os pares em duas linhas. */
export function medidasDosItens(largura: number, escala: number, codigo: number, editavel: boolean, maiorValor = 0) {
  const fator = Math.max(1, escala);
  const larguraCodigo = Math.ceil(codigo * fator);
  const restantes = largura - larguraCodigo - (editavel ? 32 : 0);
  // Margens, bordas e intervalos da tabela compacta + espaço para três números em fonte tabular.
  const minimoCompacto = 58 + 3 * Math.max(52, maiorValor * 9) * fator;
  const empilhada = restantes < minimoCompacto;
  return { larguraCodigo, compacta: restantes < 276 * fator || empilhada, empilhada };
}
