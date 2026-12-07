/**
 * Regras puras do Assistente IA no módulo Vendedor (BKO Web e App Android Macuxi Campo) —
 * ADR 0090, RF-IA-06..08, RN-IA-06..12, RN-VEN-15, RN-VEN-38/39, RN-VEN-42.
 *
 * Aplica 100% dos cortes obrigatórios do Parecer de Enxugamento (05/12/2026):
 * - Promotor nunca vê o botão nem acessa o fluxo (RN-IA-06 / Regra 7);
 * - Apenas os 3 atalhos rápidos expressamente autorizados;
 * - Aviso de internet exibido SOMENTE quando offline (zero banner quando online);
 * - Alertas exibidos exclusivamente na barra `Alertas:` (RN-VEN-42, nunca repetidos na linha do item);
 * - Prévia enxuta com exatamente 6 colunas: Código | Produto | Medida | Qtd | Preço | Subtotal.
 */
import {
  DEFINICOES_ATALHOS_IA,
  type DefinicaoAtalhoIa,
  type ItemAtualPedidoIa,
  type RascunhoOrcamentoIaResposta,
} from '@macuxi/platform-sdk';

/** Os 3 atalhos rápidos expressamente autorizados pelo dono do produto (RN-IA-12). */
export const ATALHOS_RAPIDOS_ORCAMENTO_IA: readonly DefinicaoAtalhoIa[] = DEFINICOES_ATALHOS_IA;

/** Colunas enxutas obrigatórias da prévia do rascunho IA (Parecer de enxugamento item 3). */
export const COLUNAS_PREVIA_ORCAMENTO_IA = Object.freeze([
  'Código',
  'Produto',
  'Medida',
  'Qtd',
  'Preço',
  'Subtotal',
] as const);

/** Texto curto exibido SOMENTE quando o aparelho está offline (RN-IA-11; Parecer item 4). */
export const AVISO_OFFLINE_ASSISTENTE_IA =
  'Sem conexão com a internet. O Assistente IA volta quando houver sinal; você pode montar o orçamento manualmente agora.';

/**
 * Regra 7 inegociável (`RN-PRO-01`): Promotor NUNCA vê o botão "Novo pedido"
 * em nenhuma tela (BKO Web, App Campo ou App Gestão).
 */
export function podeExibirNovoPedido(entrada: {
  perfil?: string | null;
  cargo?: string | null;
  podeCriar: boolean;
}): boolean {
  const cargo = (entrada.cargo ?? entrada.perfil ?? '').trim().toLowerCase();
  if (cargo === 'promotor') return false;
  return Boolean(entrada.podeCriar);
}

/**
 * Regra 7 inegociável (`RN-IA-06`): Promotor NUNCA vê o botão "Gerar orçamento com IA"
 * nem "Gerar sugestão com IA" em nenhuma tela (BKO Web, App Campo ou App Gestão),
 * independente de licença ou cota.
 */
export function podeExibirBotaoOrcamentoIa(entrada: {
  perfil?: string | null;
  cargo?: string | null;
  disponivel: boolean;
  podeCriar: boolean;
}): boolean {
  if (!podeExibirNovoPedido(entrada)) return false;
  return Boolean(entrada.disponivel);
}

/**
 * Parecer de enxugamento item 4 (`RN-IA-11`): retorna o aviso de internet SOMENTE quando offline.
 * Quando online, retorna `null` (zero banner de explicação).
 */
export function avisoOfflineAssistenteIa(offline: boolean): string | null {
  return offline ? AVISO_OFFLINE_ASSISTENTE_IA : null;
}

/** Rótulo objetivo da cota mensal (sem subtítulos de bastidores — Parecer itens 3 e 4). */
export function rotuloCotaMesIa(usado: number, limite: number, compacto = false): string {
  const u = Math.max(0, Math.trunc(usado));
  const l = Math.max(0, Math.trunc(limite));
  return compacto ? `${u} / ${l} no mês` : `Cota do mês: ${u} / ${l}`;
}

/**
 * Chave da linha no rascunho local (`product_id` para unidade base ou `product_id@UNIDADE` para Caixa Master),
 * seguindo o mesmo formato de `chaveDaLinha` em `app/lib/novo-pedido.ts` (RN-VEN-15, RN-VEN-38/39).
 */
export function chaveDaLinhaIa(productId: string, unidade: string | null | undefined, ehCaixaMaster: boolean): string {
  const u = unidade?.trim().toUpperCase() ?? '';
  return ehCaixaMaster && u ? `${productId}@${u}` : productId;
}

/**
 * Converte o rascunho retornado pela API para o mapa `lines` offline-first do App Campo
 * (`product_id` na unidade base ou `product_id@UNIDADE` para Caixa Master — RN-VEN-15, RN-VEN-38/39).
 */
export function converterRascunhoIaParaLinhasLocais(
  rascunho: Pick<RascunhoOrcamentoIaResposta, 'itens'>,
): Record<string, number> {
  const lines: Record<string, number> = {};
  for (const item of rascunho.itens) {
    const chave = chaveDaLinhaIa(item.product_id, item.unidade, item.fator_embalagem > 1);
    lines[chave] = (lines[chave] ?? 0) + item.quantidade;
  }
  return lines;
}

export interface ItemSugeridoParaMescla {
  product_id: string;
  unidade: string;
  quantidade: number;
  caixa_master_unidade?: string | null;
  caixa_master_quantidade?: number | null;
}

/**
 * Mescla os itens sugeridos por `POST /v1/vendedor/orcamentos/sugerir-itens-ia` no mapa `lines` atual:
 * - Preserva 100% intactos os itens que já estavam no carrinho;
 * - Nunca duplica SKU (`product_id` já presente em `linhasAtuais` com `qtd > 0` é ignorado);
 * - Insere cada novo item usando `chaveDaLinhaIa` (`product_id` para unidade base ou `${product_id}@${unidade}` para Caixa Master);
 * - Retorna `{ linhas, adicionados }`.
 */
export function mesclarItensSugeridosNoRascunho(
  linhasAtuais: Readonly<Record<string, number>>,
  itensSugeridos: readonly ItemSugeridoParaMescla[],
): { linhas: Record<string, number>; adicionados: number } {
  const linhas: Record<string, number> = { ...linhasAtuais };
  const presentes = new Set<string>();
  for (const [chave, qtd] of Object.entries(linhasAtuais)) {
    if (Number.isFinite(qtd) && qtd > 0) {
      const idx = chave.indexOf('@');
      const pid = idx < 0 ? chave : chave.slice(0, idx);
      presentes.add(pid);
    }
  }

  let adicionados = 0;
  for (const item of itensSugeridos) {
    if (!Number.isFinite(item.quantidade) || item.quantidade <= 0) continue;
    if (presentes.has(item.product_id)) continue;
    const unidadeNorm = item.unidade.trim().toUpperCase();
    const cmUnidade = item.caixa_master_unidade?.trim().toUpperCase() ?? null;
    const ehCaixaMaster = Boolean(
      cmUnidade &&
      item.caixa_master_quantidade != null &&
      item.caixa_master_quantidade > 1 &&
      unidadeNorm === cmUnidade,
    );
    const chave = chaveDaLinhaIa(item.product_id, unidadeNorm, ehCaixaMaster);
    linhas[chave] = item.quantidade;
    presentes.add(item.product_id);
    adicionados += 1;
  }

  return { linhas, adicionados };
}

/** Converte o mapa `lines` local para `itens_atuais` exigido por `POST /v1/vendedor/orcamentos/sugerir-itens-ia`. */
export function linhasLocaisParaItensAtuaisIa(
  linhasAtuais: Readonly<Record<string, number>>,
  unidadeBasePorProduto: (productId: string) => string | undefined,
): ItemAtualPedidoIa[] {
  const itens: ItemAtualPedidoIa[] = [];
  for (const [chave, qtd] of Object.entries(linhasAtuais)) {
    if (!Number.isFinite(qtd) || qtd <= 0) continue;
    const idx = chave.indexOf('@');
    const product_id = idx < 0 ? chave : chave.slice(0, idx);
    const unidadeChave = idx < 0 ? null : chave.slice(idx + 1).trim();
    const unidade = (unidadeChave || unidadeBasePorProduto(product_id) || 'UN').trim().toUpperCase().slice(0, 16);
    itens.push({ product_id, unidade, quantidade: qtd });
  }
  return itens;
}

/** Aviso curto após aplicar a sugestão de itens da IA na aba Itens (RN-IA-10). */
export function textoAvisoSugestaoIa(adicionados: number): string {
  const n = Math.max(0, Math.trunc(adicionados));
  if (n === 0) return 'Nenhum novo item sugerido para adicionar.';
  if (n === 1) return '1 item sugerido adicionado.';
  return `${n} itens sugeridos adicionados.`;
}
