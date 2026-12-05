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
 * Regra 7 inegociável (`RN-IA-06`): Promotor NUNCA vê o botão "Gerar orçamento com IA"
 * em nenhuma tela (BKO Web, App Campo ou App Gestão), independente de licença ou cota.
 */
export function podeExibirBotaoOrcamentoIa(entrada: {
  perfil?: string | null;
  cargo?: string | null;
  disponivel: boolean;
  podeCriar: boolean;
}): boolean {
  const cargo = (entrada.cargo ?? entrada.perfil ?? '').trim().toLowerCase();
  if (cargo === 'promotor') return false;
  return Boolean(entrada.disponivel && entrada.podeCriar);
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
 * Converte o rascunho retornado pela API para o mapa `lines` offline-first do App Campo
 * (`product_id` na unidade base ou `product_id@UNIDADE` para Caixa Master — RN-VEN-15, RN-VEN-38/39).
 */
export function converterRascunhoIaParaLinhasLocais(
  rascunho: Pick<RascunhoOrcamentoIaResposta, 'itens'>,
): Record<string, number> {
  const lines: Record<string, number> = {};
  for (const item of rascunho.itens) {
    const chave = item.fator_embalagem > 1 ? `${item.product_id}@${item.unidade}` : item.product_id;
    lines[chave] = (lines[chave] ?? 0) + item.quantidade;
  }
  return lines;
}
