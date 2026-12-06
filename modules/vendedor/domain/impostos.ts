/**
 * T-0246 (RN-VEN-49): simulação fiscal offline-first de impostos por fora (ICMS-ST, IPI e Desconto SUFRAMA / ZFM).
 * 100% função pura em centavos inteiros + pontos-base (`bps`, 0..10000 = 0%..100%), com arredondamento half-up em BigInt
 * (zero ponto flutuante em dinheiro). Funciona sem internet no App Campo e é revalidada na API (`POST /v1/vendedor/pedidos/simular-impostos`).
 */

export interface ItemSimulacaoImpostosLocal {
  sequencia?: number;
  produto_id?: string;
  produto_codigo?: string;
  quantidade?: number;
  /** Subtotal líquido da linha em centavos inteiros (>= 0). */
  subtotal_cents: number;
  /** Alíquota efetiva de ICMS-ST por fora em pontos-base (ex.: 803 = 8,03%). */
  aliquota_st_bps?: number;
  /** Alíquota de IPI em pontos-base (ex.: 300 = 3,00%). */
  aliquota_ipi_bps?: number;
  /** Desconto SUFRAMA (ZFM) em pontos-base (ex.: 700 = 7,00%). */
  desconto_suframa_bps?: number;
}

export interface EntradaSimulacaoImpostosLocal {
  itens: readonly ItemSimulacaoImpostosLocal[];
  /** Origem do cálculo: `'local'` (offline-first) ou `'erp_simulacao'`. */
  origem?: 'local' | 'erp_simulacao' | 'erp_retorno';
}

export interface ItemImpostosSimulado {
  sequencia: number;
  produto_id: string | null;
  produto_codigo: string | null;
  subtotal_cents: number;
  v_icms_st_cents: number;
  v_ipi_cents: number;
  v_desconto_suframa_cents: number;
  total_com_impostos_cents: number;
}

export interface ResultadoSimulacaoImpostos {
  origem: 'local' | 'erp_simulacao' | 'erp_retorno';
  subtotal_mercadorias_cents: number;
  v_icms_st_cents: number;
  v_ipi_cents: number;
  v_desconto_suframa_cents: number;
  total_impostos_por_fora_cents: number;
  total_com_impostos_cents: number;
  itens: ItemImpostosSimulado[];
}

const BPS_MAX = 10_000;

function aplicarBpsHalfUp(baseCents: number, bps: number): number {
  if (!Number.isFinite(baseCents) || baseCents <= 0 || !Number.isFinite(bps) || bps <= 0) return 0;
  const base = BigInt(Math.round(baseCents));
  const taxa = BigInt(Math.min(BPS_MAX, Math.max(0, Math.round(bps))));
  const numerador = base * taxa + 5_000n;
  return Number(numerador / 10_000n);
}

/**
 * RN-VEN-49 (T-0246): calcula ICMS-ST, IPI e Desconto SUFRAMA por linha em centavos inteiros.
 * `total_com_impostos_cents = max(0, subtotal + v_icms_st + v_ipi - v_desconto_suframa)`.
 */
export function simularImpostosPedidoLocal(entrada: EntradaSimulacaoImpostosLocal): ResultadoSimulacaoImpostos {
  let subtotalTotal = 0;
  let stTotal = 0;
  let ipiTotal = 0;
  let suframaTotal = 0;

  const itens: ItemImpostosSimulado[] = entrada.itens.map((it, idx) => {
    const subtotal = Math.max(0, Math.round(it.subtotal_cents));
    const vSt = aplicarBpsHalfUp(subtotal, it.aliquota_st_bps ?? 0);
    const vIpi = aplicarBpsHalfUp(subtotal, it.aliquota_ipi_bps ?? 0);
    const vSuframaBruto = aplicarBpsHalfUp(subtotal, it.desconto_suframa_bps ?? 0);
    const vSuframa = Math.min(subtotal + vSt + vIpi, vSuframaBruto);
    const totalLinha = Math.max(0, subtotal + vSt + vIpi - vSuframa);

    subtotalTotal += subtotal;
    stTotal += vSt;
    ipiTotal += vIpi;
    suframaTotal += vSuframa;

    return {
      sequencia: it.sequencia ?? idx + 1,
      produto_id: it.produto_id ?? null,
      produto_codigo: it.produto_codigo ?? null,
      subtotal_cents: subtotal,
      v_icms_st_cents: vSt,
      v_ipi_cents: vIpi,
      v_desconto_suframa_cents: vSuframa,
      total_com_impostos_cents: totalLinha,
    };
  });

  const totalPorFora = stTotal + ipiTotal - suframaTotal;
  return {
    origem: entrada.origem ?? 'local',
    subtotal_mercadorias_cents: subtotalTotal,
    v_icms_st_cents: stTotal,
    v_ipi_cents: ipiTotal,
    v_desconto_suframa_cents: suframaTotal,
    total_impostos_por_fora_cents: totalPorFora,
    total_com_impostos_cents: Math.max(0, subtotalTotal + totalPorFora),
    itens,
  };
}
