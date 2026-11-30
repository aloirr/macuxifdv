/**
 * Apuração de vendas a partir do histórico de status do pedido (RN-CORE-21, RN-VEN-30/31/32/35).
 * Derivada do CONJUNTO de transições, então independe da ordem de chegada dos eventos.
 */
import type { BaseApuracao, BaseDasVendas, StatusPedido } from '../contracts';
import { instanteMs } from './numeros';
import type { EntradaHistoricoPedido, EstadoProjecao, FatoFaturamento, PedidoFato } from './projecao';

/** Status que contam como venda em cada base de apuração (RN-CORE-21; `faturado` = parcial ou total). */
export const STATUS_QUE_CONTAM: Record<BaseApuracao, ReadonlySet<StatusPedido>> = {
  aprovado: new Set<StatusPedido>(['aprovado', 'integrado_erp', 'faturado_parcial', 'faturado_total']),
  faturado: new Set<StatusPedido>(['faturado_parcial', 'faturado_total']),
};

/**
 * Posição do status no ciclo do pedido (RN-CORE-21): recebido < em_aprovacao < aprovado < integrado_erp < faturado_*.
 * `rejeitado` e `cancelado` são terminais e vêm depois do que os antecede no mesmo instante.
 */
const ORDEM_DO_CICLO: Record<StatusPedido, number> = {
  rascunho: 0,
  na_fila: 1,
  recebido: 2,
  em_aprovacao: 3,
  aprovado: 4,
  rejeitado: 5,
  integrado_erp: 6,
  faturado_parcial: 7,
  faturado_total: 8,
  cancelado: 9,
};

/** Transições ordenadas por instante; no empate, pela ordem do ciclo de status e, por fim, por `evento_id` (ordem total e estável). */
export function historicoOrdenado(p: PedidoFato): EntradaHistoricoPedido[] {
  return Object.values(p.historico).sort(
    (a, b) => instanteMs(a.em) - instanteMs(b.em) || ORDEM_DO_CICLO[a.para] - ORDEM_DO_CICLO[b.para] || (a.evento_id < b.evento_id ? -1 : a.evento_id > b.evento_id ? 1 : 0),
  );
}

export function statusAtual(p: PedidoFato): StatusPedido | null {
  const h = historicoOrdenado(p);
  return h.length === 0 ? null : h[h.length - 1]!.para;
}

/**
 * O pedido conta na base? `desde` = instante em que entrou no trecho CONTÍNUO final de status que contam (editar
 * um aprovado o devolve à revalidação e a data passa a ser a da nova aprovação). Orçamento e pedido sem `criado` não contam.
 */
export function apuracaoDoPedido(p: PedidoFato, base: BaseApuracao): { conta: boolean; desde: string | null } {
  if (!p.criado || p.criado.tipo !== 'pedido') return { conta: false, desde: null };
  const contam = STATUS_QUE_CONTAM[base];
  const h = historicoOrdenado(p);
  let desde: string | null = null;
  for (let i = h.length - 1; i >= 0; i--) {
    if (!contam.has(h[i]!.para)) break;
    desde = h[i]!.em;
  }
  return desde === null ? { conta: false, desde: null } : { conta: true, desde };
}

export interface VendaApurada {
  pedido_id: string;
  vendedor_id: string;
  cliente_id: string;
  visita_id: string | null;
  total_cents: number;
  total_tabela_cents: number | null;
  /** Instante UTC da apuração: emissão (base aprovado) ou faturamento (base faturado) (o "dia" sai do fuso do tenant na consulta). */
  apurada_em: string;
}

/** Todas as vendas que contam na base, líquidas de cancelamento. */
export function vendasApuradas(estado: EstadoProjecao, base: BaseApuracao): VendaApurada[] {
  const out: VendaApurada[] = [];
  for (const [pedido_id, p] of Object.entries(estado.pedidos)) {
    const a = apuracaoDoPedido(p, base);
    if (!a.conta || !p.criado) continue;
    out.push({
      pedido_id,
      vendedor_id: p.criado.vendedor_id,
      cliente_id: p.criado.cliente_id,
      visita_id: p.criado.visita_id,
      total_cents: p.criado.total_cents,
      total_tabela_cents: p.criado.total_tabela_cents,
      // RN-CORE-21: base 'aprovado' conta na data de EMISSÃO no aparelho (`emitido_em`, como o Core; pedido antigo sem o campo cai no `criado_em`) (aprovar depois não muda o mês); base 'faturado' na data do faturamento
      apurada_em: base === 'aprovado' ? (p.criado.emitido_em ?? p.criado.criado_em) : a.desde!,
    });
  }
  return out.sort((a, b) => (a.pedido_id < b.pedido_id ? -1 : 1));
}

// ---------- base pelo tipo da meta (RN-CORE-21, T-0210) ----------
export type TipoMetaDeVenda = 'pedido' | 'faturamento';

/** RN-CORE-21: tipo da meta de venda da pessoa no mês (`AAAA-MM`); sem meta (ou meta antiga sem tipo) vale `pedido`. */
export function tipoDaMetaDeVenda(estado: Pick<EstadoProjecao, 'metas'>, usuarioId: string, mes: string): TipoMetaDeVenda {
  return estado.metas[`${usuarioId}|${mes}`]?.tipo === 'faturamento' ? 'faturamento' : 'pedido';
}

/** RN-CORE-21: meta de pedido = pedidos aprovados na emissão; meta de faturamento = notas na data do faturamento. */
export function baseDoTipoDaMeta(tipo: TipoMetaDeVenda): BaseApuracao {
  return tipo === 'faturamento' ? 'faturado' : 'aprovado';
}

/** RN-CORE-21: base mostrada numa lista, pelas pessoas listadas; sem ninguém = aprovado; mistura = `misto`. */
export function baseDaLista(estado: Pick<EstadoProjecao, 'metas'>, usuarioIds: readonly string[], mes: string): BaseDasVendas {
  const bases = new Set(usuarioIds.map((id) => baseDoTipoDaMeta(tipoDaMetaDeVenda(estado, id, mes))));
  if (bases.size > 1) return 'misto';
  return bases.has('faturado') ? 'faturado' : 'aprovado';
}

/**
 * RN-CORE-21: realizado de faturamento = Σ (valor da nota − cancelado − devolvido) das notas faturadas no período
 * (data do faturamento no fuso do tenant). O faturamento parcial soma só a nota recebida; nunca abaixo de zero.
 */
export function faturadoLiquido(fatos: readonly FatoFaturamento[], vendedorId: string, naJanela: (faturado_em: string) => boolean): { valor_cents: number; notas: number } {
  const meus = fatos.filter((f) => f.vendedor_id === vendedorId && naJanela(f.faturado_em));
  const valor = meus.reduce((s, f) => s + f.valor_cents - (f.cancelado_cents ?? 0) - (f.devolvido_cents ?? 0), 0);
  return { valor_cents: Math.max(0, valor), notas: meus.filter((f) => f.valor_cents > 0).length };
}
