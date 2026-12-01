/**
 * Composição do pedido na lista do BKO (RN-VEN-50): Vlr. tabela + Financ. − Desc. + Acrésc. = Total, em centavos
 * inteiros e sem frete (RN-VEN-16). Funções puras. O Financ. é a tabela ajustada pelo prazo (RN-VEN-43) menos a tabela
 * cheia, com o % do retrato do pedido (RN-VEN-45); Desc. e Acrésc. somam, por linha, o que o preço final ficou abaixo ou
 * acima da tabela ajustada (RN-VEN-02), mais o ajuste do pedido. Os % de Desc. e Acrésc. são sobre a tabela ajustada
 * (a base da RN-VEN-03 e da alçada, RN-VEN-10).
 */
import { totalDaLinhaCents } from '@macuxi/comum/quantidade';

import { percentualAjusteParaBp } from './preco-pedido';

export interface ComposicaoDoPedido {
  /** Vlr. tabela: tabela cheia, antes do % do prazo */
  tabela_cents: number;
  /** tabela ajustada pelo prazo − Vlr. tabela, com sinal */
  financeiro_cents: number;
  /** % do prazo do retrato do pedido (RN-VEN-45), com sinal; sem prazo = 0 */
  financeiro_pct: number;
  desconto_cents: number;
  desconto_pct: number;
  acrescimo_cents: number;
  acrescimo_pct: number;
}

export interface LinhaDaComposicao {
  /** tabela cheia da unidade vendida (com a faixa, RN-VEN-23), antes do % do prazo */
  preco_tabela_cheia_cents: number;
  /** tabela ajustada pelo prazo da unidade vendida (RN-VEN-43) */
  preco_tabela_cents: number;
  /** preço final da unidade vendida, depois do ajuste do item */
  preco_unitario_cents: number;
  quantidade: number;
}

/** `valor` sobre `base` em %, 2 casas, meia para cima, calculado dos centavos (RN-VEN-03/50). Base 0 = 0. */
export function pctSobreCents(valorCents: number, baseCents: number): number {
  if (!(baseCents > 0)) return 0;
  return Math.floor((2 * valorCents * 10_000 + baseCents) / (2 * baseCents)) / 100;
}

/** RN-VEN-43 ao contrário: a tabela cheia que, com o `bp` do prazo, deu a ajustada (meia para cima). bp 0 devolve a ajustada. */
export function tabelaCheiaDerivadaCents(ajustadaCents: number, bp: number): number {
  if (bp === 0) return ajustadaCents;
  const d = 10_000 + bp;
  return Math.floor((2 * ajustadaCents * 10_000 + d) / (2 * d));
}

function montar(tabela: number, tabelaAjustada: number, financeiroPct: number, desconto: number, acrescimo: number): ComposicaoDoPedido {
  return {
    tabela_cents: tabela,
    financeiro_cents: tabelaAjustada - tabela,
    financeiro_pct: financeiroPct,
    desconto_cents: desconto,
    desconto_pct: pctSobreCents(desconto, tabelaAjustada),
    acrescimo_cents: acrescimo,
    acrescimo_pct: pctSobreCents(acrescimo, tabelaAjustada),
  };
}

/** RN-VEN-50: a conta completa no recebimento, com a tabela cheia exata de cada linha. Fecha o Total por construção. */
export function composicaoDoPedido(
  linhas: readonly LinhaDaComposicao[],
  pedido: { desconto_valor_cents: number; acrescimo_valor_cents: number; prazo_percentual_ajuste: number | null | undefined },
): ComposicaoDoPedido {
  let cheia = 0;
  let ajustada = 0;
  let desc = pedido.desconto_valor_cents;
  let acre = pedido.acrescimo_valor_cents;
  for (const l of linhas) {
    const aj = totalDaLinhaCents(l.preco_tabela_cents, l.quantidade);
    const final = totalDaLinhaCents(l.preco_unitario_cents, l.quantidade);
    cheia += totalDaLinhaCents(l.preco_tabela_cheia_cents, l.quantidade);
    ajustada += aj;
    desc += Math.max(0, aj - final);
    acre += Math.max(0, final - aj);
  }
  return montar(cheia, ajustada, (percentualAjusteParaBp(pedido.prazo_percentual_ajuste) / 100) || 0, desc, acre);
}

export interface EntradaComposicaoDerivada {
  total_tabela_cents: number;
  total_tabela_cheia_cents: number | null | undefined;
  desconto_total_cents: number | null | undefined;
  acrescimo_total_cents: number | null | undefined;
  total_cents: number;
  desconto_valor_cents: number;
  acrescimo_valor_cents: number;
  prazo_percentual_ajuste: number | null | undefined;
}

/**
 * RN-VEN-50: a composição na listagem. Usa o gravado; sem ele (pedido anterior às colunas), deriva do próprio pedido: a
 * tabela cheia pela inversa do prazo e o desconto/acréscimo dos itens pelo líquido. O Total fecha sempre; Vlr. tabela e
 * Financ. podem diferir alguns centavos do real.
 */
export function composicaoDerivada(e: EntradaComposicaoDerivada): ComposicaoDoPedido {
  const pct = (percentualAjusteParaBp(e.prazo_percentual_ajuste) / 100) || 0;
  if (e.total_tabela_cheia_cents != null && e.desconto_total_cents != null && e.acrescimo_total_cents != null) {
    return montar(e.total_tabela_cheia_cents, e.total_tabela_cents, pct, e.desconto_total_cents, e.acrescimo_total_cents);
  }
  const cheia = tabelaCheiaDerivadaCents(e.total_tabela_cents, percentualAjusteParaBp(e.prazo_percentual_ajuste));
  const liquidoItens = e.total_cents + e.desconto_valor_cents - e.acrescimo_valor_cents - e.total_tabela_cents;
  return montar(cheia, e.total_tabela_cents, pct, Math.max(0, -liquidoItens) + e.desconto_valor_cents, Math.max(0, liquidoItens) + e.acrescimo_valor_cents);
}
