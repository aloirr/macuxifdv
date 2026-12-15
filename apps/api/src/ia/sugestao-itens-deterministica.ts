/**
 * Motor 100% determinístico de sugestão inteligente de itens (`RN-VEN-22`, `RN-IA-13`, `RN-VEN-15`, `RN-CORE-18`).
 *
 * Função pura (zero I/O, zero acesso a banco, zero aritmética do LLM):
 * - Calcula `piso_minimo_cents`, `referencia_ticket_cents`, `piso_estrito_acima_minimo_cents` e `alvo_comercial_cents`;
 * - Nunca duplica nenhum SKU já presente no carrinho atual nem repete SKU na saída;
 * - Respeita preço oficial da tabela do cliente, Caixa Master (`RN-VEN-15`) e estoque disponível na filial;
 * - Busca superar o mínimo e atingir o alvo comercial (`RN-VEN-22`). Se o primeiro mix não superar o mínimo,
 *   compara cada SKU isolado e combinações limitadas, sem supor uma causa para a diferença.
 */
import type {
  FonteMixSugestaoIa,
  ItemAtualPedidoIa,
  ItemSugeridoIa,
  ResumoSugestaoItensIa,
} from '@macuxi/platform-sdk';
import {
  ESCALA_QUANTIDADE, quantidadeDaEscala, quantidadeEmEscala, quantidadeValida,
  somarQuantidades, totalDaLinhaCents, truncarCasas, unidadeFracionaria,
} from '@macuxi/comum/quantidade';
import { precoOrcamentoIa } from '@macuxi/vendedor/api';
import type { CandidatoMixSugestaoIa, ProdutoCatalogoIa } from './ferramentas';

export interface ItemEscolhaIaSugestao {
  readonly product_id: string;
  readonly unidade?: string;
  readonly quantidade?: number;
  /** Mantida para compatibilidade de entrada. Só o motivo do servidor aparece na resposta. */
  readonly justificativa_curta?: string;
}

export interface EntradaSugestaoItensDeterministica {
  readonly subtotal_carrinho_atual_cents: number;
  readonly product_ids_no_carrinho: ReadonlySet<string> | readonly string[];
  readonly pedido_minimo_cents_tenant: number;
  readonly valor_minimo_prazo_cents: number;
  readonly ticket_medio_historico_cliente_cents: number;
  readonly ticket_medio_perfil_regiao_cents: number;
  readonly credito_disponivel_cents: number | null;
  /** `true` somente quando a política de crédito do tenant for bloqueante (ex.: `credito_excedido_acao === 'orcamento'`). */
  readonly politica_credito_bloqueante: boolean;
  /** Percentual de ajuste do prazo de pagamento (-99.99 a +99.99); padrão 0 (`RN-VEN-43`). */
  readonly percentual_ajuste_prazo?: number;
  /** Fonte primária da cascata de mix (`historico_cliente` | `perfil_bairro_cidade` | `perfil_cidade` | `perfil_uf_filial` | `catalogo_filial`). */
  readonly fonte_mix: FonteMixSugestaoIa;
  /** Escolhas opcionais propostas pelo LLM (revalidadas 100% contra os candidatos oficiais). */
  readonly escolhas_llm?: readonly ItemEscolhaIaSugestao[];
  /** Pool ordenado de candidatos oficiais (histórico do cliente → perfil/região → catálogo da filial). */
  readonly candidatos: readonly CandidatoMixSugestaoIa[];
  /** Limite máximo de SKUs distintos sugeridos (padrão 8, faixa 1..12). */
  readonly max_itens?: number;
}

export interface ResultadoSugestaoItensDeterministica {
  readonly itens: ItemSugeridoIa[];
  readonly resumo: ResumoSugestaoItensIa;
  readonly alertas: string[];
}

export interface MetasComerciaisSugestao {
  readonly piso_minimo_cents: number;
  readonly referencia_ticket_cents: number;
  readonly piso_estrito_acima_minimo_cents: number;
  readonly alvo_comercial_cents: number;
  readonly limitado_por_credito_bloqueante: boolean;
}

const MAX_ITENS_PADRAO = 8;
const MAX_ITENS_SUGESTAO_SEM_GAP = 4;
const MAX_QUANTIDADE = 1_000_000;
const MAX_COMBINACOES_PARCIAIS = 24;
const MAX_QUANTIDADES_INTERMEDIARIAS = 8;

function formatarReais(cents: number): string {
  const valor = (Math.max(0, cents) / 100).toFixed(2).replace('.', ',');
  return `R$ ${valor}`;
}

function normalizarUnidade(unidade: string | null | undefined, fallback: string): string {
  const limpa = (unidade ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return limpa || fallback.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'UN';
}

function temCaixaMasterValida(prod: Pick<ProdutoCatalogoIa, 'caixa_master_unidade' | 'caixa_master_fator'>): boolean {
  return Boolean(prod.caixa_master_unidade?.trim()) &&
    Number.isSafeInteger(prod.caixa_master_fator) && (prod.caixa_master_fator ?? 0) > 1;
}

function precoCaixaMasterAjustado(prod: ProdutoCatalogoIa, percentualAjustePrazo: number): number {
  return precoOrcamentoIa(prod, prod.caixa_master_unidade ?? '', 1, percentualAjustePrazo)?.precoEmbalagemCents ?? 0;
}

/**
 * Calcula deterministicamente o subtotal em centavos dos itens já presentes no carrinho atual,
 * usando a tabela de preço do cliente, Caixa Master (`RN-VEN-15`) e ajuste do prazo (`RN-VEN-43`).
 */
export function calcularSubtotalCarrinhoAtualCents(
  itensAtuais: readonly ItemAtualPedidoIa[],
  produtosPorId: ReadonlyMap<string, ProdutoCatalogoIa>,
  percentualAjustePrazo = 0,
): number {
  const grupos = new Map<string, ItemAtualPedidoIa>();
  for (const item of itensAtuais) {
    const unidade = item.unidade.trim().toUpperCase();
    const chave = item.product_id + '@' + unidade;
    if (!quantidadeValida(item.quantidade) || item.quantidade <= 0 || item.quantidade > MAX_QUANTIDADE) return NaN;
    const quantidade = somarQuantidades(grupos.get(chave)?.quantidade ?? 0, item.quantidade);
    if (quantidade > MAX_QUANTIDADE) return NaN;
    grupos.set(chave, { product_id: item.product_id, quantidade, unidade });
  }
  let subtotal = 0;
  for (const item of grupos.values()) {
    const prod = produtosPorId.get(item.product_id);
    const calculo = prod && precoOrcamentoIa(prod, item.unidade, item.quantidade, percentualAjustePrazo);
    if (!calculo || !Number.isSafeInteger(subtotal + calculo.subtotalCents)) return NaN;
    subtotal += calculo.subtotalCents;
  }
  return subtotal;
}

/**
 * Calcula as metas comerciais oficiais de `RN-VEN-22` e `RN-IA-13` (função pura).
 */
export function calcularMetasComerciaisSugestao(entrada: {
  pedido_minimo_cents_tenant: number;
  valor_minimo_prazo_cents: number;
  ticket_medio_historico_cliente_cents: number;
  ticket_medio_perfil_regiao_cents: number;
  credito_disponivel_cents: number | null;
  politica_credito_bloqueante: boolean;
}): MetasComerciaisSugestao {
  const pedidoMinimo = Math.max(0, Math.round(entrada.pedido_minimo_cents_tenant || 0));
  const valorMinimoPrazo = Math.max(0, Math.round(entrada.valor_minimo_prazo_cents || 0));
  const pisoMinimo = Math.max(pedidoMinimo, valorMinimoPrazo);

  const ticketHist = Math.max(0, Math.round(entrada.ticket_medio_historico_cliente_cents || 0));
  const ticketRegiao = Math.max(0, Math.round(entrada.ticket_medio_perfil_regiao_cents || 0));
  const referenciaTicket = ticketHist > 0 ? ticketHist : ticketRegiao;

  const pisoEstritoAcimaMinimo = pisoMinimo > 0 ? Math.round(pisoMinimo * 1.25) : 0;
  const alvoBruto = Math.max(referenciaTicket, pisoEstritoAcimaMinimo);

  let alvoComercial = alvoBruto;
  let limitadoPorCreditoBloqueante = false;
  if (entrada.politica_credito_bloqueante && entrada.credito_disponivel_cents !== null) {
    const tetoCredito = Math.max(0, Math.round(entrada.credito_disponivel_cents));
    if (alvoBruto > tetoCredito) {
      alvoComercial = tetoCredito;
      limitadoPorCreditoBloqueante = true;
    }
  }

  return {
    piso_minimo_cents: pisoMinimo,
    referencia_ticket_cents: referenciaTicket,
    piso_estrito_acima_minimo_cents: pisoEstritoAcimaMinimo,
    alvo_comercial_cents: alvoComercial,
    limitado_por_credito_bloqueante: limitadoPorCreditoBloqueante,
  };
}

interface ItemSelecionadoInterno {
  readonly candidato: CandidatoMixSugestaoIa;
  readonly unidade: string;
  readonly fator: number;
  readonly quantidade: number;
  readonly precoUnitarioCents: number;
  readonly subtotalCents: number;
  readonly faixas: NonNullable<ItemSugeridoIa['faixas_de_preco']>;
}

function estoqueMaximoNaUnidade(prod: ProdutoCatalogoIa, fator: number): number {
  const saldo = prod.saldo_interno ?? prod.estoque_disponivel_base;
  if (!saldo || saldo <= 0) return 0;
  const limiteBase = Math.floor(Number.MAX_SAFE_INTEGER / ESCALA_QUANTIDADE);
  return Math.min(MAX_QUANTIDADE, Math.floor(Math.min(saldo, limiteBase) / fator));
}

/** No alvo ou acima, prefere o menor excedente. Abaixo, conserva o maior subtotal viável. */
function aproximaDoAlvo(novo: number, atual: number, alvo: number): boolean {
  return atual < alvo ? novo > atual : novo >= alvo && novo < atual;
}

function precificarFaixas(
  candidato: CandidatoMixSugestaoIa,
  unidade: string,
  fator: number,
  percentualAjustePrazo: number,
): ItemSelecionadoInterno['faixas'] {
  const inicios = new Set([1]);
  const medida = fator === 1 ? null : unidade;
  for (const faixa of candidato.faixas ?? []) {
    if (faixa.medida === medida && faixa.quantidade_minima > 1 && faixa.quantidade_minima <= MAX_QUANTIDADE) {
      inicios.add(Math.ceil(faixa.quantidade_minima));
    }
  }
  const faixas: ItemSelecionadoInterno['faixas'] = [];
  for (const minimo of [...inicios].sort((a, b) => a - b)) {
    const preco = precoOrcamentoIa(candidato, unidade, minimo, percentualAjustePrazo);
    // Omitir uma faixa inválida estenderia o preço anterior a quantidades não autorizadas.
    if (!preco || preco.fator !== fator) return [];
    faixas.push({ quantidade_minima: minimo, preco_cents: preco.precoEmbalagemCents });
  }
  return faixas;
}

/**
 * RN-VEN-23: o subtotal só cresce dentro da mesma faixa. Na fronteira pode cair,
 * inclusive voltando a caber no crédito. Avalia um ponto por intervalo, sem percorrer o saldo.
 */
function ofertaNaMedida(
  candidato: CandidatoMixSugestaoIa,
  caixa: boolean,
  objetivo: { quantidade: number } | { alvoCents: number },
  tetoCents: number,
  percentualAjustePrazo: number,
  anterior?: ItemSelecionadoInterno,
): ItemSelecionadoInterno | null {
  if (tetoCents <= 0 || (caixa && !temCaixaMasterValida(candidato))) return null;
  const unidade = normalizarUnidade(caixa ? candidato.caixa_master_unidade : candidato.unidade_base, 'UN');
  const fator = caixa ? candidato.caixa_master_fator! : 1;
  const estoque = estoqueMaximoNaUnidade(candidato, fator);
  if (estoque < 1) return null;

  // A busca e a resposta compartilham os preços da medida, já com o prazo (RN-VEN-43).
  const faixas = anterior?.fator === fator
    ? anterior.faixas
    : precificarFaixas(candidato, unidade, fator, percentualAjustePrazo);
  let melhor: ItemSelecionadoInterno | null = null;
  for (const [i, faixa] of faixas.entries()) {
    const { quantidade_minima: minimo, preco_cents: unitario } = faixa;
    const fim = (faixas[i + 1]?.quantidade_minima ?? MAX_QUANTIDADE + 1) - 1;
    const maximo = Math.min(fim, estoque, Math.floor(tetoCents / unitario));
    if (maximo < minimo) continue;

    const desejada = 'quantidade' in objetivo ? objetivo.quantidade : Math.ceil(objetivo.alvoCents / unitario);
    const quantidade = Math.min(maximo, Math.max(minimo, desejada));
    const subtotalCents = quantidade * unitario;
    if (!Number.isSafeInteger(subtotalCents) || subtotalCents > tetoCents) continue;
    if (melhor) {
      if ('quantidade' in objetivo) {
        // Na seleção inicial, prefere a quantidade pedida ou a maior que caiba até ela.
        // Se nenhuma couber, a primeira faixa posterior viável é a mais próxima.
        if (quantidade > desejada) continue;
      } else if (!aproximaDoAlvo(subtotalCents, melhor.subtotalCents, objetivo.alvoCents)) continue;
    }
    melhor = { candidato, unidade, fator, quantidade, precoUnitarioCents: unitario, subtotalCents, faixas };
  }
  return melhor;
}

function criarItemSelecionado(
  cand: CandidatoMixSugestaoIa,
  op: {
    unidadeDesejada?: string;
    quantidadeDesejada?: number;
    percentualAjustePrazo: number;
    orcamentoRestanteBloqueante: number;
  },
): ItemSelecionadoInterno | null {
  const medida = normalizarUnidade(op.unidadeDesejada, cand.unidade_base);
  const caixa = temCaixaMasterValida(cand) && medida === normalizarUnidade(cand.caixa_master_unidade, '');
  const quantidade = Math.max(1, Math.round(op.quantidadeDesejada ?? (cand.quantidade_media_sugerida || 1)));
  const oferecer = (cm: boolean) =>
    ofertaNaMedida(cand, cm, { quantidade }, op.orcamentoRestanteBloqueante, op.percentualAjustePrazo);
  return oferecer(caixa) ?? oferecer(!caixa);
}

interface FaixaFracionada {
  inicio: number;
  fim: number;
  precoCents: number;
}

/** RN-VEN-02: só a unidade base fracionável. Preço oficial uma vez por intervalo, incluindo o trecho abaixo de 1. */
function precificarFracoes(candidato: CandidatoMixSugestaoIa, prazo: number): FaixaFracionada[] {
  const unidade = candidato.unidade_base.trim().toUpperCase();
  const saldo = candidato.saldo_interno ?? candidato.estoque_disponivel_base;
  if (!unidadeFracionaria(unidade) || !saldo || saldo <= 0 || !Number.isFinite(saldo)) return [];
  const estoque = quantidadeEmEscala(truncarCasas(Math.min(saldo, MAX_QUANTIDADE)));
  const inicios = new Set([1]); // 0,0001 da unidade, inclusive antes de uma eventual faixa em 1.
  for (const faixa of candidato.faixas ?? []) {
    const q = faixa.quantidade_minima;
    if (faixa.medida === null && q > 0 && q <= saldo && quantidadeValida(q)) inicios.add(quantidadeEmEscala(q));
  }
  const limites = [...inicios].sort((a, b) => a - b);
  const faixas: FaixaFracionada[] = [];
  for (const [i, inicio] of limites.entries()) {
    const fim = Math.min(estoque, (limites[i + 1] ?? estoque + 1) - 1);
    if (inicio > fim) continue;
    const referencia = Math.min(fim, Math.max(inicio, ESCALA_QUANTIDADE));
    const preco = precoOrcamentoIa(candidato, unidade, quantidadeDaEscala(referencia), prazo);
    if (preco) faixas.push({ inicio, fim, precoCents: preco.precoEmbalagemCents });
  }
  // Em empate de subtotal, procure primeiro a faixa que entrega mais quantidade.
  return faixas.reverse();
}

function ofertaFracionada(
  candidato: CandidatoMixSugestaoIa, faixa: FaixaFracionada, alvo: number, teto: number,
): ItemSelecionadoInterno | null {
  const escala = BigInt(ESCALA_QUANTIDADE);
  const valor = BigInt(faixa.precoCents);
  // Meio centavo arredonda para cima. O último passo abaixo dele ainda cabe no crédito.
  const maximo = Math.min(faixa.fim, Number((BigInt(teto) * escala + escala / 2n - 1n) / valor));
  if (maximo < faixa.inicio) return null;
  const objetivo = Math.min(teto, Math.max(faixa.precoCents, alvo));
  const desejada = Number((BigInt(objetivo) * escala + valor - 1n) / valor);
  const quantidade = quantidadeDaEscala(Math.min(maximo, Math.max(faixa.inicio, desejada)));
  if (Number.isInteger(quantidade)) return null;
  const subtotalCents = totalDaLinhaCents(faixa.precoCents, quantidade);
  if (subtotalCents <= 0 || subtotalCents > teto) return null;
  return {
    candidato, unidade: candidato.unidade_base.trim().toUpperCase(), fator: 1, quantidade, faixas: [],
    precoUnitarioCents: faixa.precoCents, subtotalCents,
  };
}

/** A combinação vazia testa todos os SKUs isoladamente. As demais tentam completar o valor já reservado. */
function reverMixAbaixoDoPiso(
  inicial: ItemSelecionadoInterno[], candidatos: readonly CandidatoMixSugestaoIa[],
  op: { piso: number; alvo: number; teto: number; prazo: number; maxItens: number },
): ItemSelecionadoInterno[] {
  type Mix = { itens: ItemSelecionadoInterno[]; subtotal: number };
  let melhor: Mix = { itens: inicial, subtotal: inicial.reduce((s, i) => s + i.subtotalCents, 0) };
  const vazio: Mix = { itens: [], subtotal: 0 };
  let parciais = [vazio];
  for (const modo of ['direta', 'inversa', 'fracionada']) {
    if (melhor.subtotal > op.piso || melhor.subtotal === op.alvo) break;
    // A última linha de cada combinação pode ajustar livremente a quantidade até a meta.
    if (modo === 'inversa') parciais = [vazio];
    for (const candidato of modo === 'inversa' ? [...candidatos].reverse() : candidatos) {
      if (modo === 'fracionada' && !unidadeFracionaria(candidato.unidade_base)) continue;
      const proximas = new Map(parciais.map((p) => [p.subtotal, p]));
      const comparar = (base: Mix, item: ItemSelecionadoInterno | null) => {
        if (!item || item.subtotalCents > op.teto - base.subtotal) return;
        const subtotal = base.subtotal + item.subtotalCents;
        const mix = { itens: [...base.itens, item], subtotal };
        if (aproximaDoAlvo(subtotal, melhor.subtotal, op.alvo)) melhor = mix;
        const outra = proximas.get(subtotal);
        if (subtotal < op.alvo && mix.itens.length < op.maxItens && (!outra || outra.itens.length > mix.itens.length)) {
          proximas.set(subtotal, mix);
        }
      };
      if (modo === 'fracionada') {
        const faixas = precificarFracoes(candidato, op.prazo);
        for (const base of parciais) {
          if (base.itens.some((item) => item.candidato === candidato)) continue;
          for (const faixa of faixas) {
            comparar(base, ofertaFracionada(candidato, faixa, op.alvo - base.subtotal, op.teto - base.subtotal));
          }
        }
      } else {
        for (const caixa of [true, false]) {
          const menor = ofertaNaMedida(candidato, caixa, { quantidade: 1 }, op.teto, op.prazo);
          if (!menor) continue;
          const alternativas = [menor];
          const limite = Math.min(MAX_QUANTIDADES_INTERMEDIARIAS, estoqueMaximoNaUnidade(candidato, menor.fator));
          for (let q = 2; q <= limite; q++) {
            const item = ofertaNaMedida(candidato, caixa, { quantidade: q }, op.teto, op.prazo, menor);
            if (item?.quantidade === q) alternativas.push(item);
          }
          for (const base of parciais) {
            for (const item of alternativas) comparar(base, item);
            comparar(base, ofertaNaMedida(candidato, caixa, { alvoCents: op.alvo - base.subtotal },
              op.teto - base.subtotal, op.prazo, menor));
          }
        }
      }
      if (melhor.subtotal === op.alvo) return melhor.itens;
      // Custo limitado por SKU, independentemente da quantidade em estoque e do teto em centavos.
      proximas.delete(0);
      parciais = [vazio, ...[...proximas.values()].sort((a, b) => b.subtotal - a.subtotal).slice(0, MAX_COMBINACOES_PARCIAIS)];
    }
  }
  return melhor.itens;
}

/** Monta a sugestão de itens (`RN-VEN-22`, `RN-IA-13`). */
export function montarSugestaoItensDeterministica(
  entrada: EntradaSugestaoItensDeterministica,
): ResultadoSugestaoItensDeterministica {
  const subtotalCarrinho = Math.max(0, Math.round(entrada.subtotal_carrinho_atual_cents || 0));
  const percentualAjuste = Number.isFinite(entrada.percentual_ajuste_prazo) ? (entrada.percentual_ajuste_prazo ?? 0) : 0;
  const maxItens = Math.min(12, Math.max(1, Math.trunc(entrada.max_itens ?? MAX_ITENS_PADRAO)));

  const metas = calcularMetasComerciaisSugestao({
    pedido_minimo_cents_tenant: entrada.pedido_minimo_cents_tenant,
    valor_minimo_prazo_cents: entrada.valor_minimo_prazo_cents,
    ticket_medio_historico_cliente_cents: entrada.ticket_medio_historico_cliente_cents,
    ticket_medio_perfil_regiao_cents: entrada.ticket_medio_perfil_regiao_cents,
    credito_disponivel_cents: entrada.credito_disponivel_cents,
    politica_credito_bloqueante: entrada.politica_credito_bloqueante,
  });

  const tetoCreditoBloqueante: number | null =
    entrada.politica_credito_bloqueante && entrada.credito_disponivel_cents !== null
      ? Math.max(0, Math.round(entrada.credito_disponivel_cents))
      : null;

  const excluidos = new Set<string>(entrada.product_ids_no_carrinho);
  const candidatosOrdenados: CandidatoMixSugestaoIa[] = [];
  const candidatosPorId = new Map<string, CandidatoMixSugestaoIa>();

  for (const cand of entrada.candidatos) {
    if (excluidos.has(cand.product_id) || candidatosPorId.has(cand.product_id)) continue;
    if (cand.preco_unitario_cents <= 0) continue;
    const saldo = cand.saldo_interno ?? cand.estoque_disponivel_base;
    if (!saldo || saldo <= 0 || !Number.isFinite(saldo) || (saldo < 1 && !unidadeFracionaria(cand.unidade_base))) continue;
    candidatosPorId.set(cand.product_id, cand);
    candidatosOrdenados.push(cand);
  }

  let selecionados: ItemSelecionadoInterno[] = [];
  const selecionadosIds = new Set<string>();
  const subtotalSugeridoAtual = () => selecionados.reduce((acc, it) => acc + it.subtotalCents, 0);
  const totalProjetadoAtual = () => subtotalCarrinho + subtotalSugeridoAtual();
  const tetoSeguro = Math.min(Number.MAX_SAFE_INTEGER, tetoCreditoBloqueante ?? Number.MAX_SAFE_INTEGER);
  const orcamentoRestante = () => Math.max(0, tetoSeguro - totalProjetadoAtual());

  // Meta efetiva: se há piso mínimo, superar estritamente piso_minimo_cents visando piso_estrito_acima_minimo_cents e alvo_comercial_cents
  const metaMinimaEstrita = metas.piso_minimo_cents > 0 ? Math.max(metas.piso_estrito_acima_minimo_cents, metas.piso_minimo_cents + 1) : 0;
  const metaAlvoBruta = Math.max(metas.alvo_comercial_cents, metaMinimaEstrita);
  const metaEfetiva = tetoCreditoBloqueante !== null ? Math.min(metaAlvoBruta, tetoCreditoBloqueante) : metaAlvoBruta;

  // 1) Aplica primeiro as escolhas válidas vindas do LLM (sempre revalidadas contra candidatos oficiais)
  for (const escolha of entrada.escolhas_llm ?? []) {
    if (selecionados.length >= maxItens) break;
    if (excluidos.has(escolha.product_id) || selecionadosIds.has(escolha.product_id)) continue;
    const cand = candidatosPorId.get(escolha.product_id);
    if (!cand) continue;
    const item = criarItemSelecionado(cand, {
      unidadeDesejada: escolha.unidade,
      quantidadeDesejada: escolha.quantidade,
      percentualAjustePrazo: percentualAjuste,
      orcamentoRestanteBloqueante: orcamentoRestante(),
    });
    if (!item) continue;
    selecionados.push(item);
    selecionadosIds.add(cand.product_id);
  }

  // 2) Completa o mix em ordem de giro. Sem meta nem escolhas, oferece até quatro SKUs.
  const semMetaNemEscolhas = metaEfetiva === 0 && selecionados.length === 0;
  const limite = semMetaNemEscolhas ? Math.min(maxItens, MAX_ITENS_SUGESTAO_SEM_GAP) : maxItens;
  for (const cand of candidatosOrdenados) {
    if (selecionados.length >= limite) break;
    const gap = metaEfetiva - totalProjetadoAtual();
    if (!semMetaNemEscolhas && gap <= 0 && selecionados.length > 0) break;
    if (selecionadosIds.has(cand.product_id)) continue;
    const precoCm = temCaixaMasterValida(cand) ? precoCaixaMasterAjustado(cand, percentualAjuste) : 0;
    const prefereCm = precoCm > 0 && gap >= precoCm && estoqueMaximoNaUnidade(cand, cand.caixa_master_fator!) >= 1;
    const item = criarItemSelecionado(cand, {
      unidadeDesejada: prefereCm ? cand.caixa_master_unidade! : cand.unidade_base,
      quantidadeDesejada: prefereCm ? 1 : undefined,
      percentualAjustePrazo: percentualAjuste,
      orcamentoRestanteBloqueante: orcamentoRestante(),
    });
    if (!item) continue;
    selecionados.push(item);
    selecionadosIds.add(cand.product_id);
  }

  // 3) Calcula o que falta para cada SKU sem consumir o crédito já reservado aos demais.
  for (const [i, item] of selecionados.entries()) {
    const total = totalProjetadoAtual();
    if (total >= metaEfetiva) break;
    const outros = total - item.subtotalCents;
    const alvoCents = metaEfetiva - outros;
    const tetoCents = tetoSeguro - outros;
    let melhor = item;
    for (const caixa of [true, false]) {
      const oferta = ofertaNaMedida(item.candidato, caixa, { alvoCents }, tetoCents, percentualAjuste, item);
      if (!oferta || !aproximaDoAlvo(oferta.subtotalCents, melhor.subtotalCents, alvoCents)) continue;
      melhor = oferta;
      // Preserva a caixa selecionada quando ela alcança o alvo. Ao promovê-la, evita um excedente maior.
      if (melhor.subtotalCents === alvoCents || (item.fator > 1 && melhor.subtotalCents >= alvoCents)) break;
    }
    selecionados[i] = melhor;
  }

  // 4) Um SKU de maior giro pode consumir o crédito de outro que atingiria a meta sozinho.
  const tetoAdicional = tetoSeguro - subtotalCarrinho;
  if (tetoAdicional > 0 && (totalProjetadoAtual() <= metas.piso_minimo_cents || !selecionados.length)) {
    selecionados = reverMixAbaixoDoPiso(selecionados, candidatosOrdenados, {
      piso: Math.max(0, metas.piso_minimo_cents - subtotalCarrinho),
      alvo: Math.min(tetoAdicional, Math.max(1, metaEfetiva - subtotalCarrinho)),
      teto: tetoAdicional, prazo: percentualAjuste, maxItens,
    });
  }

  const itensFinais: ItemSugeridoIa[] = selecionados.map((it) => {
    const cmValida = temCaixaMasterValida(it.candidato);
    return {
      // O contrato de edição por faixa exige mínimos inteiros. A fração permanece em leitura.
      ...(it.faixas.length ? { faixas_de_preco: it.faixas } : {}),
      product_id: it.candidato.product_id,
      sku: it.candidato.sku,
      nome: it.candidato.nome,
      unidade: it.unidade,
      quantidade: it.quantidade,
      preco_unitario_cents: it.precoUnitarioCents,
      subtotal_cents: it.subtotalCents,
      caixa_master_unidade: cmValida ? normalizarUnidade(it.candidato.caixa_master_unidade, '') : null,
      caixa_master_quantidade: cmValida ? it.candidato.caixa_master_fator : null,
      estoque_disponivel_base: it.candidato.estoque_disponivel_base,
      justificativa_curta: it.candidato.motivo_anonimo.trim().slice(0, 160),
    };
  });

  const subtotalSugeridoCents = itensFinais.reduce((acc, it) => acc + it.subtotal_cents, 0);
  const totalProjetadoCents = subtotalCarrinho + subtotalSugeridoCents;

  // Alertas padronizados e transparentes
  const alertas: string[] = [];
  if (tetoCreditoBloqueante !== null && subtotalCarrinho >= tetoCreditoBloqueante) {
    alertas.push(
      `O carrinho atual já atinge o limite de crédito disponível bloqueante do cliente (${formatarReais(tetoCreditoBloqueante)}).`,
    );
  } else if (metas.piso_minimo_cents > 0 && totalProjetadoCents <= metas.piso_minimo_cents) {
    if (tetoCreditoBloqueante !== null && tetoCreditoBloqueante <= metas.piso_minimo_cents) {
      alertas.push(
        `Crédito disponível bloqueante (${formatarReais(tetoCreditoBloqueante)}) impede superar o valor mínimo exigido (${formatarReais(metas.piso_minimo_cents)}).`,
      );
    } else {
      alertas.push(
        `O total projetado de ${formatarReais(totalProjetadoCents)} não superou o mínimo de ${formatarReais(metas.piso_minimo_cents)}. Confira os itens.`,
      );
    }
  } else if (
    metas.piso_minimo_cents > 0 &&
    totalProjetadoCents < metas.piso_estrito_acima_minimo_cents &&
    !(tetoCreditoBloqueante !== null && tetoCreditoBloqueante < metas.piso_estrito_acima_minimo_cents)
  ) {
    alertas.push(
      `A sugestão superou o mínimo de ${formatarReais(metas.piso_minimo_cents)} e ficou abaixo da meta de ${formatarReais(metas.alvo_comercial_cents)}.`,
    );
  }

  if (
    !entrada.politica_credito_bloqueante &&
    entrada.credito_disponivel_cents !== null &&
    totalProjetadoCents > entrada.credito_disponivel_cents
  ) {
    alertas.push(
      `Total projetado (${formatarReais(totalProjetadoCents)}) acima do crédito disponível do cliente (${formatarReais(Math.max(0, entrada.credito_disponivel_cents))}).`,
    );
  }

  if (itensFinais.length === 0 && alertas.length === 0) {
    alertas.push('Nenhum item complementar foi sugerido para este pedido.');
  }

  // Determina a fonte_mix efetiva refletida nos itens sugeridos
  let fonteMixEfetiva: FonteMixSugestaoIa = entrada.fonte_mix;
  if (selecionados.length > 0) {
    const temHistorico = selecionados.some((s) => s.candidato.origem_candidato === 'historico_cliente');
    const temRegiao = selecionados.some((s) => s.candidato.origem_candidato === 'perfil_regiao');
    if (temHistorico) {
      fonteMixEfetiva = 'historico_cliente';
    } else if (temRegiao && entrada.fonte_mix !== 'historico_cliente') {
      fonteMixEfetiva = entrada.fonte_mix;
    } else if (!temHistorico && !temRegiao) {
      fonteMixEfetiva = 'catalogo_filial';
    }
  }

  return {
    itens: itensFinais,
    resumo: {
      subtotal_carrinho_atual_cents: subtotalCarrinho,
      subtotal_sugerido_cents: subtotalSugeridoCents,
      total_projetado_cents: totalProjetadoCents,
      piso_minimo_cents: metas.piso_minimo_cents,
      piso_estrito_acima_minimo_cents: metas.piso_estrito_acima_minimo_cents,
      alvo_comercial_cents: metas.alvo_comercial_cents,
      fonte_mix: fonteMixEfetiva,
    },
    alertas,
  };
}
