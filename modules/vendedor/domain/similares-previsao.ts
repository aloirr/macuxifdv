/**
 * T-0245 + T-0244: funções puras de previsão de chegada no estoque, seleção/troca de produtos similares em estoque
 * e aplicação de itens repetidos vindos de Cliente 360 › Notas fiscais e itens.
 */
import { formatarQuantidade } from '@macuxi/comum/quantidade';

export interface DadosPrevisaoChegada {
  previsao_chegada_em?: string | null;
  oc_numero?: string | null;
  oc_quantidade_escala4?: number | null;
  unidade?: string | null;
}

export interface PrevisaoChegadaFormatada {
  titulo: string;
  subtitulo: string | null;
}

/** T-0245: formata a previsão de chegada ("Previsto: 12/12/2026" + "OC #918 · 400 UN"). Retorna `null` quando não há previsão. */
export function formatarPrevisaoChegada(d: DadosPrevisaoChegada | null | undefined): PrevisaoChegadaFormatada | null {
  if (!d) return null;
  const dataIso = d.previsao_chegada_em?.trim() || null;
  const oc = d.oc_numero?.trim() || null;
  const qtdEsc4 = typeof d.oc_quantidade_escala4 === 'number' && Number.isFinite(d.oc_quantidade_escala4) && d.oc_quantidade_escala4 > 0 ? d.oc_quantidade_escala4 : null;
  if (!dataIso && !oc && qtdEsc4 === null) return null;

  const dataBr = dataIso && /^\d{4}-\d{2}-\d{2}$/.test(dataIso) ? `${dataIso.slice(8, 10)}/${dataIso.slice(5, 7)}/${dataIso.slice(0, 4)}` : dataIso;
  const titulo = dataBr ? `Previsto: ${dataBr}` : 'Reposição programada';

  const partes: string[] = [];
  if (oc) partes.push(oc.toUpperCase().startsWith('OC') ? oc : `OC #${oc}`);
  if (qtdEsc4 !== null) {
    const qtdReal = qtdEsc4 / 10_000;
    const un = (d.unidade?.trim() || 'UN').toUpperCase();
    partes.push(`${formatarQuantidade(qtdReal, un, { semSigla: true })} ${un}`);
  }
  return { titulo, subtitulo: partes.length > 0 ? partes.join(' · ') : null };
}

export interface SimilarCandidato {
  produto_id: string;
  sku: string;
  nome: string;
  marca: string | null;
  unidade: string;
  caixa_master_unidade?: string | null;
  caixa_master_quantidade?: number | null;
  quantidade_base: number;
  preco_cents: number | null;
  ordem: number;
  motivo?: string | null;
}

/** T-0245: mantém apenas substitutos com saldo positivo (> 0), ordenados por prioridade (`ordem`) e maior saldo. */
export function ordenarSimilaresEmEstoque<T extends Pick<SimilarCandidato, 'quantidade_base' | 'ordem' | 'sku'>>(lista: readonly T[]): T[] {
  return lista
    .filter((s) => Number.isFinite(s.quantidade_base) && s.quantidade_base > 0)
    .sort((a, b) => (a.ordem !== b.ordem ? a.ordem - b.ordem : b.quantidade_base !== a.quantidade_base ? b.quantidade_base - a.quantidade_base : a.sku.localeCompare(b.sku)));
}

/**
 * T-0245: substitui a(s) linha(s) de um produto sem estoque pelo produto similar escolhido, preservando a quantidade
 * total da linha (ou atribuindo `quantidadePadrao` quando o produto original ainda não estava no carrinho).
 */
export function trocarProdutoPorSimilarNoRascunho(
  lines: Readonly<Record<string, number>>,
  produtoOrigemId: string,
  similarProdutoId: string,
  quantidadePadrao = 1,
): Record<string, number> {
  const proximas: Record<string, number> = {};
  let qtdTransferida = 0;
  for (const [k, q] of Object.entries(lines)) {
    const ehOrigem = k === produtoOrigemId || k.startsWith(`${produtoOrigemId}:`);
    if (ehOrigem) {
      qtdTransferida += q > 0 ? q : 0;
    } else if (q > 0) {
      proximas[k] = q;
    }
  }
  const qtdFinal = qtdTransferida > 0 ? qtdTransferida : Math.max(1, quantidadePadrao);
  proximas[similarProdutoId] = Number(((proximas[similarProdutoId] ?? 0) + qtdFinal).toFixed(4));
  return proximas;
}

export interface ItemRepeticaoEntrada {
  produto_id?: string | null;
  produto_codigo?: string | null;
  quantidade: number;
  unidade?: string | null;
}

export interface ProdutoCatalogoMinimo {
  id: string;
  erp_code: string;
  unit?: string | null;
}

/**
 * T-0244: aplica itens selecionados em Cliente 360 › Notas fiscais e itens no mapa de linhas do rascunho.
 * Casa por `produto_id` ou por `erp_code` (SKU), ignorando itens inexistentes ou com quantidade <= 0.
 */
export function aplicarItensRepetidosNoRascunho(
  linesAtuais: Readonly<Record<string, number>>,
  itensRepetidos: readonly ItemRepeticaoEntrada[],
  catalogo: readonly ProdutoCatalogoMinimo[],
): { lines: Record<string, number>; adicionados: number; ignorados: number } {
  const porId = new Map(catalogo.map((p) => [p.id, p]));
  const porSku = new Map(catalogo.map((p) => [p.erp_code.trim().toUpperCase(), p]));
  const lines: Record<string, number> = { ...linesAtuais };
  let adicionados = 0;
  let ignorados = 0;

  for (const it of itensRepetidos) {
    if (!Number.isFinite(it.quantidade) || it.quantidade <= 0) {
      ignorados += 1;
      continue;
    }
    const prod = (it.produto_id ? porId.get(it.produto_id) : undefined) ?? (it.produto_codigo ? porSku.get(it.produto_codigo.trim().toUpperCase()) : undefined);
    if (!prod) {
      ignorados += 1;
      continue;
    }
    const unBase = (prod.unit ?? 'UN').trim().toUpperCase();
    const unItem = (it.unidade ?? unBase).trim().toUpperCase();
    const chave = unItem && unItem !== unBase ? `${prod.id}:${unItem}` : prod.id;
    lines[chave] = Number(((lines[chave] ?? 0) + it.quantidade).toFixed(4));
    adicionados += 1;
  }

  return { lines, adicionados, ignorados };
}
