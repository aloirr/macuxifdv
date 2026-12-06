/**
 * T-0247 (RN-VEN-50): regras comerciais por filial e gatilho de Frete CIF grátis.
 * Função pura em centavos inteiros: usada na montagem e no detalhe do pedido (BKO Web + App Campo).
 * Regra visual (MENOS É MAIS / zero badge verde): devolve texto limpo ("Frete CIF grátis atingido" ou "Faltam R$ X para Frete CIF grátis").
 */
import { formatBRL } from '@macuxi/comum';

export interface EntradaGatilhoCifFilial {
  /** Valor atual/atendido do pedido em centavos inteiros. */
  valorPedidoCents: number;
  /** Mínimo para Frete CIF grátis da filial (centavos inteiros); nulo/0 = sem gatilho CIF. */
  minimoCifCents?: number | null;
  /** Mínimo de faturamento da filial (centavos inteiros); nulo/0 = sem mínimo. */
  minimoFaturamentoCents?: number | null;
  /** Modalidade padrão configurada na filial (`'cif' | 'fob' | null`). */
  modalidadePadrao?: 'cif' | 'fob' | null;
}

export interface ResultadoGatilhoCifFilial {
  /** `true` quando a filial tem mínimo CIF configurado (> 0). */
  configurado: boolean;
  /** `true` quando o valor do pedido atingiu ou superou `minimoCifCents`. */
  atingido: boolean;
  /** Quanto falta (em centavos) para atingir o Frete CIF grátis (0 quando atingido ou não configurado). */
  faltaCents: number;
  /** Progresso de 0 a 100 (inteiro) para barra de progresso. */
  progressoPct: number;
  /** `true` quando `minimoFaturamentoCents > 0` e `valorPedidoCents < minimoFaturamentoCents`. */
  abaixoMinimoFaturamento: boolean;
  /** Quanto falta para atingir o mínimo de faturamento da filial. */
  faltaFaturamentoCents: number;
  /** Texto limpo de status CIF (sem badge verde). */
  textoStatus: string | null;
  modalidadePadrao: 'CIF' | 'FOB' | null;
}

/**
 * RN-VEN-50 (T-0247): avalia o gatilho de Frete CIF grátis e o mínimo de faturamento da filial.
 */
export function avaliarGatilhoCifFilial(e: EntradaGatilhoCifFilial): ResultadoGatilhoCifFilial {
  const valor = Math.max(0, Math.round(e.valorPedidoCents));
  const minCif = typeof e.minimoCifCents === 'number' && Number.isFinite(e.minimoCifCents) && e.minimoCifCents > 0 ? Math.round(e.minimoCifCents) : 0;
  const minFat =
    typeof e.minimoFaturamentoCents === 'number' && Number.isFinite(e.minimoFaturamentoCents) && e.minimoFaturamentoCents > 0
      ? Math.round(e.minimoFaturamentoCents)
      : 0;
  const modalidadePadrao = e.modalidadePadrao === 'cif' ? 'CIF' : e.modalidadePadrao === 'fob' ? 'FOB' : null;

  const configurado = minCif > 0;
  const atingido = configurado && valor >= minCif;
  const faltaCents = configurado ? Math.max(0, minCif - valor) : 0;
  const progressoPct = configurado ? Math.min(100, Math.round((valor * 100) / minCif)) : 0;
  const faltaFaturamentoCents = minFat > 0 ? Math.max(0, minFat - valor) : 0;
  const abaixoMinimoFaturamento = minFat > 0 && faltaFaturamentoCents > 0;
  const textoStatus = !configurado
    ? null
    : atingido
      ? 'Frete CIF grátis atingido'
      : `Faltam ${formatBRL(faltaCents)} para Frete CIF grátis`;

  return {
    configurado,
    atingido,
    faltaCents,
    progressoPct,
    abaixoMinimoFaturamento,
    faltaFaturamentoCents,
    textoStatus,
    modalidadePadrao,
  };
}
