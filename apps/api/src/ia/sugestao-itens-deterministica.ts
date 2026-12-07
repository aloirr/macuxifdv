/**
 * Motor 100% determinístico de sugestão inteligente de itens (`RN-VEN-22`, `RN-IA-13`, `RN-VEN-15`, `RN-CORE-18`).
 *
 * Função pura (zero I/O, zero acesso a banco, zero aritmética do LLM):
 * - Calcula `piso_minimo_cents`, `referencia_ticket_cents`, `piso_estrito_acima_minimo_cents` e `alvo_comercial_cents`;
 * - Nunca duplica nenhum SKU já presente no carrinho atual nem repete SKU na saída;
 * - Respeita preço oficial da tabela do cliente, Caixa Master (`RN-VEN-15`) e estoque disponível na filial;
 * - Garante que, havendo estoque/catálogo e sem teto bloqueante inferior ao piso, o total projetado supere estritamente
 *   `piso_minimo_cents` em direção a `piso_estrito_acima_minimo_cents` e `alvo_comercial_cents` (`RN-VEN-22`);
 * - Quando falta estoque/catálogo ou há bloqueio de crédito, devolve o máximo disponível com alerta claro em `alertas`.
 */
import type {
  FonteMixSugestaoIa,
  ItemAtualPedidoIa,
  ItemSugeridoIa,
  ResumoSugestaoItensIa,
} from '@macuxi/platform-sdk';
import type { CandidatoMixSugestaoIa, ProdutoCatalogoIa } from './ferramentas';

export interface ItemEscolhaIaSugestao {
  readonly product_id: string;
  readonly unidade?: string;
  readonly quantidade?: number;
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
const MAX_RODADAS_INCREMENTO = 200;

function formatarReais(cents: number): string {
  const valor = (Math.max(0, cents) / 100).toFixed(2).replace('.', ',');
  return `R$ ${valor}`;
}

function normalizarUnidade(unidade: string | null | undefined, fallback: string): string {
  const limpa = (unidade ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return limpa || fallback.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'UN';
}

function aplicarAjustePrazo(precoCents: number, percentualAjustePrazo: number): number {
  const base = Math.max(0, Math.round(precoCents));
  if (!Number.isFinite(percentualAjustePrazo) || percentualAjustePrazo === 0) return base;
  return Math.max(0, Math.round(base * (1 + percentualAjustePrazo / 100)));
}

function temCaixaMasterValida(prod: Pick<ProdutoCatalogoIa, 'caixa_master_unidade' | 'caixa_master_fator'>): boolean {
  return Boolean(prod.caixa_master_unidade?.trim()) && Boolean(prod.caixa_master_fator && prod.caixa_master_fator > 1);
}

function precoBaseAjustado(prod: ProdutoCatalogoIa, percentualAjustePrazo: number): number {
  return aplicarAjustePrazo(prod.preco_unitario_cents, percentualAjustePrazo);
}

function precoCaixaMasterAjustado(prod: ProdutoCatalogoIa, percentualAjustePrazo: number): number {
  const fator = Math.max(1, Math.round(prod.caixa_master_fator ?? 1));
  const bruto =
    prod.preco_caixa_master_cents != null && prod.preco_caixa_master_cents > 0
      ? Math.round(prod.preco_caixa_master_cents)
      : Math.round(prod.preco_unitario_cents) * fator;
  return aplicarAjustePrazo(bruto, percentualAjustePrazo);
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
  let subtotal = 0;
  for (const item of itensAtuais) {
    const prod = produtosPorId.get(item.product_id);
    if (!prod) continue;
    const qtd = Number(item.quantidade);
    if (!Number.isFinite(qtd) || qtd <= 0) continue;
    const unidadePedida = normalizarUnidade(item.unidade, prod.unidade_base);
    const cmUnidade = prod.caixa_master_unidade ? normalizarUnidade(prod.caixa_master_unidade, '') : '';
    const usaCaixaMaster = temCaixaMasterValida(prod) && cmUnidade !== '' && unidadePedida === cmUnidade;
    const precoUnit = usaCaixaMaster
      ? precoCaixaMasterAjustado(prod, percentualAjustePrazo)
      : precoBaseAjustado(prod, percentualAjustePrazo);
    subtotal += Math.round(precoUnit * qtd);
  }
  return Math.max(0, subtotal);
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
  unidade: string;
  usaCaixaMaster: boolean;
  fator: number;
  quantidade: number;
  precoUnitarioCents: number;
  justificativaCurta: string;
}

function estoqueMaximoNaUnidade(prod: ProdutoCatalogoIa, fator: number): number {
  if (prod.estoque_disponivel_base === null) return Number.POSITIVE_INFINITY;
  if (prod.estoque_disponivel_base <= 0) return 0;
  return Math.floor(prod.estoque_disponivel_base / Math.max(1, fator));
}

function criarItemSelecionado(
  cand: CandidatoMixSugestaoIa,
  op: {
    unidadeDesejada?: string;
    quantidadeDesejada?: number;
    justificativaCurta?: string;
    percentualAjustePrazo: number;
    orcamentoRestanteBloqueante: number | null;
  },
): ItemSelecionadoInterno | null {
  const unidadeBase = normalizarUnidade(cand.unidade_base, 'UN');
  const cmUnidade = temCaixaMasterValida(cand) ? normalizarUnidade(cand.caixa_master_unidade, '') : null;
  const cmFator = cmUnidade ? Math.max(2, Math.round(cand.caixa_master_fator!)) : 1;

  const unidadePedida = op.unidadeDesejada ? normalizarUnidade(op.unidadeDesejada, unidadeBase) : unidadeBase;
  let usaCaixaMaster = Boolean(cmUnidade && unidadePedida === cmUnidade);
  let fator = usaCaixaMaster ? cmFator : 1;
  let precoUnit = usaCaixaMaster
    ? precoCaixaMasterAjustado(cand, op.percentualAjustePrazo)
    : precoBaseAjustado(cand, op.percentualAjustePrazo);

  if (precoUnit <= 0) return null;

  let maxEstoque = estoqueMaximoNaUnidade(cand, fator);
  // Se pediu Caixa Master mas não há estoque para 1 caixa inteira, faz fallback para unidade base
  if (usaCaixaMaster && maxEstoque < 1) {
    usaCaixaMaster = false;
    fator = 1;
    precoUnit = precoBaseAjustado(cand, op.percentualAjustePrazo);
    if (precoUnit <= 0) return null;
    maxEstoque = estoqueMaximoNaUnidade(cand, 1);
  }
  if (maxEstoque < 1) return null;

  let qtd = Math.max(1, Math.round(op.quantidadeDesejada ?? Math.max(1, cand.quantidade_media_sugerida || 1)));
  if (Number.isFinite(maxEstoque)) qtd = Math.min(qtd, maxEstoque);

  if (op.orcamentoRestanteBloqueante !== null) {
    const maxPorCredito = Math.floor(op.orcamentoRestanteBloqueante / precoUnit);
    if (maxPorCredito < 1) {
      // Se Caixa Master não coube no crédito bloqueante, tenta unidade base
      if (usaCaixaMaster) {
        const precoBase = precoBaseAjustado(cand, op.percentualAjustePrazo);
        const maxEstBase = estoqueMaximoNaUnidade(cand, 1);
        const maxCredBase = precoBase > 0 ? Math.floor(op.orcamentoRestanteBloqueante / precoBase) : 0;
        const qtdBase = Math.min(qtd, maxEstBase, maxCredBase);
        if (qtdBase < 1) return null;
        return {
          candidato: cand,
          unidade: unidadeBase,
          usaCaixaMaster: false,
          fator: 1,
          quantidade: qtdBase,
          precoUnitarioCents: precoBase,
          justificativaCurta: (op.justificativaCurta?.trim() || cand.motivo_anonimo).slice(0, 160),
        };
      }
      return null;
    }
    qtd = Math.min(qtd, maxPorCredito);
  }

  return {
    candidato: cand,
    unidade: usaCaixaMaster ? cmUnidade! : unidadeBase,
    usaCaixaMaster,
    fator,
    quantidade: qtd,
    precoUnitarioCents: precoUnit,
    justificativaCurta: (op.justificativaCurta?.trim() || cand.motivo_anonimo).slice(0, 160),
  };
}

/**
 * Monta e garante deterministicamente a sugestão de itens (`RN-VEN-22`, `RN-IA-13`).
 */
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
    if (cand.estoque_disponivel_base !== null && cand.estoque_disponivel_base <= 0) continue;
    candidatosPorId.set(cand.product_id, cand);
    candidatosOrdenados.push(cand);
  }

  const selecionados: ItemSelecionadoInterno[] = [];
  const selecionadosIds = new Set<string>();
  const subtotalSugeridoAtual = () => selecionados.reduce((acc, it) => acc + Math.round(it.precoUnitarioCents * it.quantidade), 0);
  const totalProjetadoAtual = () => subtotalCarrinho + subtotalSugeridoAtual();
  const orcamentoRestante = (): number | null => {
    if (tetoCreditoBloqueante === null) return null;
    return Math.max(0, tetoCreditoBloqueante - totalProjetadoAtual());
  };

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
      justificativaCurta: escolha.justificativa_curta,
      percentualAjustePrazo: percentualAjuste,
      orcamentoRestanteBloqueante: orcamentoRestante(),
    });
    if (!item) continue;
    selecionados.push(item);
    selecionadosIds.add(cand.product_id);
  }

  // 2) Se ainda não há itens sugeridos (LLM não retornou ou carrinho já estava acima do alvo), inclui itens de maior giro
  if (selecionados.length === 0) {
    const limiteInicial = Math.min(maxItens, MAX_ITENS_SUGESTAO_SEM_GAP);
    for (const cand of candidatosOrdenados) {
      if (selecionados.length >= limiteInicial) break;
      if (selecionadosIds.has(cand.product_id)) continue;
      const gap = Math.max(0, metaEfetiva - totalProjetadoAtual());
      const precoCm = temCaixaMasterValida(cand) ? precoCaixaMasterAjustado(cand, percentualAjuste) : 0;
      const prefereCm =
        temCaixaMasterValida(cand) &&
        estoqueMaximoNaUnidade(cand, Math.round(cand.caixa_master_fator!)) >= 1 &&
        precoCm > 0 &&
        gap >= precoCm;
      const item = criarItemSelecionado(cand, {
        unidadeDesejada: prefereCm ? cand.caixa_master_unidade! : cand.unidade_base,
        quantidadeDesejada: prefereCm ? 1 : Math.max(1, Math.round(cand.quantidade_media_sugerida || 1)),
        percentualAjustePrazo: percentualAjuste,
        orcamentoRestanteBloqueante: orcamentoRestante(),
      });
      if (!item) continue;
      selecionados.push(item);
      selecionadosIds.add(cand.product_id);
      if (metaEfetiva > 0 && totalProjetadoAtual() >= metaEfetiva) break;
    }
  }

  // 3) Complemento determinístico obrigatório até superar piso_estrito_acima_minimo_cents em direção ao alvo_comercial_cents (RN-VEN-22 / RN-IA-13)
  // 3a) Primeiro adiciona novos candidatos de maior giro ainda não incluídos
  for (const cand of candidatosOrdenados) {
    if (totalProjetadoAtual() >= metaEfetiva) break;
    if (selecionados.length >= maxItens) break;
    if (selecionadosIds.has(cand.product_id)) continue;

    const gap = metaEfetiva - totalProjetadoAtual();
    const cmValida = temCaixaMasterValida(cand);
    const cmFator = cmValida ? Math.max(2, Math.round(cand.caixa_master_fator!)) : 1;
    const precoCm = cmValida ? precoCaixaMasterAjustado(cand, percentualAjuste) : 0;
    const estCm = cmValida ? estoqueMaximoNaUnidade(cand, cmFator) : 0;
    const prefereCm = cmValida && estCm >= 1 && precoCm > 0 && gap >= precoCm;

    const item = criarItemSelecionado(cand, {
      unidadeDesejada: prefereCm ? cand.caixa_master_unidade! : cand.unidade_base,
      quantidadeDesejada: prefereCm ? 1 : Math.max(1, Math.round(cand.quantidade_media_sugerida || 1)),
      percentualAjustePrazo: percentualAjuste,
      orcamentoRestanteBloqueante: orcamentoRestante(),
    });
    if (!item) continue;
    selecionados.push(item);
    selecionadosIds.add(cand.product_id);
  }

  // 3b) Se ainda abaixo da meta efetiva (ex.: poucos SKUs ou piso alto), promove para Caixa Master ou incrementa quantidade nos selecionados
  for (let rodada = 0; rodada < MAX_RODADAS_INCREMENTO && totalProjetadoAtual() < metaEfetiva; rodada++) {
    let progrediu = false;
    for (const item of selecionados) {
      if (totalProjetadoAtual() >= metaEfetiva) break;
      const gap = metaEfetiva - totalProjetadoAtual();
      const restanteCred = orcamentoRestante();

      // Tenta promover unidade base -> Caixa Master quando o produto tem Caixa Master com estoque e o salto ajuda a fechar o gap
      if (!item.usaCaixaMaster && temCaixaMasterValida(item.candidato)) {
        const cmUnidade = normalizarUnidade(item.candidato.caixa_master_unidade, '');
        const cmFator = Math.max(2, Math.round(item.candidato.caixa_master_fator!));
        const precoCm = precoCaixaMasterAjustado(item.candidato, percentualAjuste);
        const estCm = estoqueMaximoNaUnidade(item.candidato, cmFator);
        const subtotalAtualItem = Math.round(item.precoUnitarioCents * item.quantidade);
        const qtdCmNecessaria = Math.max(1, Math.ceil((subtotalAtualItem + 1) / Math.max(1, precoCm)));
        const delta = Math.round(precoCm * qtdCmNecessaria) - subtotalAtualItem;
        if (
          estCm >= qtdCmNecessaria &&
          delta > 0 &&
          (restanteCred === null || delta <= restanteCred) &&
          (gap >= delta || (metas.piso_minimo_cents > 0 && totalProjetadoAtual() <= metas.piso_minimo_cents))
        ) {
          item.unidade = cmUnidade;
          item.usaCaixaMaster = true;
          item.fator = cmFator;
          item.precoUnitarioCents = precoCm;
          item.quantidade = qtdCmNecessaria;
          progrediu = true;
          continue;
        }
      }

      const maxEst = estoqueMaximoNaUnidade(item.candidato, item.fator);
      if (item.quantidade + 1 <= maxEst && (restanteCred === null || item.precoUnitarioCents <= restanteCred)) {
        item.quantidade += 1;
        progrediu = true;
      }
    }
    if (!progrediu) break;
  }

  const itensFinais: ItemSugeridoIa[] = selecionados.map((it) => {
    const subtotalCents = Math.round(it.precoUnitarioCents * it.quantidade);
    const cmValida = temCaixaMasterValida(it.candidato);
    return {
      product_id: it.candidato.product_id,
      sku: it.candidato.sku,
      nome: it.candidato.nome,
      unidade: it.unidade,
      quantidade: it.quantidade,
      preco_unitario_cents: it.precoUnitarioCents,
      subtotal_cents: subtotalCents,
      caixa_master_unidade: cmValida ? normalizarUnidade(it.candidato.caixa_master_unidade, '') : null,
      caixa_master_quantidade: cmValida ? Math.max(1, Math.round(it.candidato.caixa_master_fator!)) : null,
      estoque_disponivel_base: it.candidato.estoque_disponivel_base,
      justificativa_curta: it.justificativaCurta,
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
        `Estoque ou catálogo disponível na filial insuficiente para superar o valor mínimo exigido (${formatarReais(metas.piso_minimo_cents)}); exibindo o máximo disponível.`,
      );
    }
  } else if (
    metas.piso_minimo_cents > 0 &&
    totalProjetadoCents < metas.piso_estrito_acima_minimo_cents &&
    !(tetoCreditoBloqueante !== null && tetoCreditoBloqueante < metas.piso_estrito_acima_minimo_cents)
  ) {
    alertas.push(
      `Sugestão superou o mínimo (${formatarReais(metas.piso_minimo_cents)}), mas o estoque/catálogo disponível na filial limitou o alcance ao alvo comercial (${formatarReais(metas.alvo_comercial_cents)}).`,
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
    alertas.push('Não há itens complementares disponíveis em estoque na filial para este cliente.');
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
