/**
 * T-0246 — Simulação fiscal por fora (`ICMS-ST`, `IPI`, `Desconto SUFRAMA (ZFM)`) no Hub `/integracao/v1`.
 * Função pura 100% em aritmética inteira (centavos + basis points `bps`, onde `100 bps = 1,00%`),
 * usando `BigInt` + arredondamento meio-para-cima (`roundHalfUp`) para evitar qualquer erro de ponto flutuante.
 */

export interface ItemSimulacaoImpostoEntrada {
  sequencia: number;
  produto_external_id: string;
  quantidade: number;
  preco_unitario_cents: number;
  desconto_cents?: number;
  aliquota_icms_st_bps?: number | null;
  aliquota_ipi_bps?: number | null;
  desconto_suframa_bps?: number | null;
}

export interface SimulacaoImpostoEntrada {
  suframa_habilitado?: boolean;
  itens: readonly ItemSimulacaoImpostoEntrada[];
}

export interface ItemSimulacaoImpostoResultado {
  sequencia: number;
  produto_external_id: string;
  subtotal_cents: number;
  v_icms_st_cents: number;
  v_ipi_cents: number;
  v_desconto_suframa_cents: number;
  total_com_impostos_cents: number;
}

export interface SimulacaoImpostoResultado {
  origem: 'local' | 'erp_simulacao';
  subtotal_cents: number;
  v_icms_st_cents: number;
  v_ipi_cents: number;
  v_desconto_suframa_cents: number;
  total_com_impostos_cents: number;
  itens: ItemSimulacaoImpostoResultado[];
}

const ESCALA_QTD = 10_000n;
const ESCALA_BPS = 10_000n;

/** Arredondamento meio-para-cima inteiro para não-negativos: `(num + den/2) / den`. */
function divHalfUp(num: bigint, den: bigint): number {
  if (num <= 0n || den <= 0n) return 0;
  return Number((num + den / 2n) / den);
}

/** Aplica taxa em `bps` sobre um valor em centavos inteiros com arredondamento meio-para-cima. */
function aplicarBps(baseCents: number, bps: number | null | undefined): number {
  if (!bps || bps <= 0 || baseCents <= 0) return 0;
  return divHalfUp(BigInt(Math.trunc(baseCents)) * BigInt(Math.trunc(bps)), ESCALA_BPS);
}

/** Subtotal líquido de um item em centavos inteiros, suportando quantidade com até 4 casas decimais. */
function subtotalItemCents(quantidade: number, precoUnitarioCents: number, descontoCents: number): number {
  const qtdEscala4 = BigInt(Math.max(0, Math.round(quantidade * 10_000)));
  const bruto = divHalfUp(qtdEscala4 * BigInt(Math.max(0, Math.trunc(precoUnitarioCents))), ESCALA_QTD);
  return Math.max(0, bruto - Math.max(0, Math.trunc(descontoCents)));
}

/**
 * Simula impostos por fora (ICMS-ST, IPI e Desconto SUFRAMA ZFM) item a item e consolida o total do pedido.
 * Fórmula canônica: `total_com_impostos = subtotal + icms_st + ipi - desconto_suframa` (nunca negativo).
 */
export function simularImpostosPorForaHub(
  entrada: SimulacaoImpostoEntrada,
  origem: 'local' | 'erp_simulacao' = 'local',
): SimulacaoImpostoResultado {
  let subtotalPedido = 0;
  let totalSt = 0;
  let totalIpi = 0;
  let totalSuframa = 0;

  const itens: ItemSimulacaoImpostoResultado[] = entrada.itens.map((it) => {
    const subtotal = subtotalItemCents(it.quantidade, it.preco_unitario_cents, it.desconto_cents ?? 0);
    const st = aplicarBps(subtotal, it.aliquota_icms_st_bps);
    const ipi = aplicarBps(subtotal, it.aliquota_ipi_bps);
    const suframaBruto = entrada.suframa_habilitado ? aplicarBps(subtotal, it.desconto_suframa_bps) : 0;
    const suframa = Math.min(subtotal + st + ipi, suframaBruto);
    const total = Math.max(0, subtotal + st + ipi - suframa);

    subtotalPedido += subtotal;
    totalSt += st;
    totalIpi += ipi;
    totalSuframa += suframa;

    return {
      sequencia: it.sequencia,
      produto_external_id: it.produto_external_id,
      subtotal_cents: subtotal,
      v_icms_st_cents: st,
      v_ipi_cents: ipi,
      v_desconto_suframa_cents: suframa,
      total_com_impostos_cents: total,
    };
  });

  return {
    origem,
    subtotal_cents: subtotalPedido,
    v_icms_st_cents: totalSt,
    v_ipi_cents: totalIpi,
    v_desconto_suframa_cents: totalSuframa,
    total_com_impostos_cents: Math.max(0, subtotalPedido + totalSt + totalIpi - totalSuframa),
    itens,
  };
}
