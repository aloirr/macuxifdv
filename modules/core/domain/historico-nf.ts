/**
 * Histórico de NF do Cliente 360 v2 (T-0186; RN-CORE-40; decisões P3, P4, P8, P14 e P17 de 19/11/2026). Funções puras, as mesmas
 * na API e no aparelho. `hoje` é a data civil no fuso do tenant.
 * - O status da NF sai das parcelas (títulos) e das devoluções: enquanto houver saldo, "Em aberto" (ou "Em atraso") prevalece (P3).
 * - "Em atraso" é só o fato: a tela não mostra a data de vencimento (R-20261119-0530).
 * - Limite, Saldo disponível e Prazo médio são o cartão do Resumo (sem "Em aberto" nem "Crédito disponível").
 */
import type { StatusNf } from '../contracts/cliente360-v2';
import { creditoDisponivel, type PedidoDoCliente } from '../../vendedor/contracts';
import { situacaoTitulo, type TituloLike } from './cliente360';

export type TomStatusNf = 'danger' | 'warning' | 'success' | 'neutral' | 'accent';

/** P8/P17: o aparelho guarda 90 dias de linhas; além disso só se consulta o servidor. */
export const JANELA_APARELHO_DIAS = 90;

const ROTULOS: Record<StatusNf, string> = {
  em_atraso: 'Em atraso',
  em_aberto: 'Em aberto',
  pago: 'Pago',
  devolvido: 'Devolvido',
  devolvido_parcial: 'Devolvido parcial',
};
const TONS: Record<StatusNf, TomStatusNf> = { em_atraso: 'danger', em_aberto: 'warning', pago: 'success', devolvido: 'neutral', devolvido_parcial: 'accent' };

/** Texto do chip de status, sem data. */
export const rotuloStatusNf = (s: StatusNf): string => ROTULOS[s];
export const tomStatusNf = (s: StatusNf): TomStatusNf => TONS[s];

/** Parcela aberta, com saldo e vencida (vence hoje ainda não está vencida). */
const parcelaVencida = (p: TituloLike, hoje: string) => p.saldo_cents > 0 && situacaoTitulo(p, hoje).situacao === 'vencido';

/** R-20261119-0530: a NF está em atraso se alguma parcela aberta, com saldo, venceu. Só o fato, sem a data. */
export const nfEmAtraso = (parcelas: readonly TituloLike[], hoje: string): boolean => parcelas.some((p) => parcelaVencida(p, hoje));

/**
 * RN-CORE-40 / P3: enquanto houver saldo em parcela aberta, o status é "Em atraso" (alguma vencida) ou "Em aberto". Sem saldo:
 * devolvido ≥ valor da nota = "Devolvido"; devolvido > 0 = "Devolvido parcial"; senão "Pago" (nota sem parcela no ERP = à vista, paga).
 */
export function statusDaNf(nota: { valor_cents: number; devolvido_cents: number }, parcelas: readonly TituloLike[], hoje: string): StatusNf {
  const comSaldo = parcelas.filter((p) => p.situacao === 'aberto' && p.saldo_cents > 0);
  if (comSaldo.length > 0) return nfEmAtraso(comSaldo, hoje) ? 'em_atraso' : 'em_aberto';
  if (nota.devolvido_cents > 0) return nota.devolvido_cents >= nota.valor_cents ? 'devolvido' : 'devolvido_parcial';
  return 'pago';
}

export interface StatusDaParcela {
  rotulo: string;
  tom: 'danger' | 'warning' | 'success' | 'neutral';
}

/** Parcela da NF: "Em atraso" (mesmo destaque da linha da nota), "Em aberto", "Paga" ou "Cancelada". Sem data de atraso. */
export function statusDaParcela(p: Pick<TituloLike, 'situacao'> & { em_atraso: boolean }): StatusDaParcela {
  if (p.situacao === 'liquidado') return { rotulo: 'Paga', tom: 'success' };
  if (p.situacao === 'cancelado') return { rotulo: 'Cancelada', tom: 'neutral' };
  return p.em_atraso ? { rotulo: 'Em atraso', tom: 'danger' } : { rotulo: 'Em aberto', tom: 'warning' };
}

/** P4: valor devolvido da NF = soma das devoluções vivas (não canceladas) cuja NF original é esta, por número E série (série ausente = vazia, como nas parcelas). */
export function devolvidoDaNota(
  numeroNf: string,
  serieNf: string | null,
  devolucoes: ReadonlyArray<{ nf_original: string | null; nf_original_serie: string | null; total_cents: number; cancelada: boolean }>,
): number {
  return devolucoes.filter((d) => !d.cancelada && d.nf_original === numeroNf && (d.nf_original_serie ?? '') === (serieNf ?? '')).reduce((s, d) => s + d.total_cents, 0);
}

export interface FinanceiroDoResumo {
  limite_cents: number;
  saldo_aberto_cents: number;
  credito_disponivel_erp_cents: number | null;
  bloqueado?: boolean;
  motivo_bloqueio?: string | null;
}

export interface CartaoCreditoResumo {
  limite_cents: number;
  saldo_disponivel_cents: number;
  prazo_medio_dias: number | null;
  bloqueado: boolean;
  motivo_bloqueio: string | null;
}

/** Spec §3.2 (conta do crédito: `creditoDisponivel` do Vendedor, RN-VEN-12): o cartão do Resumo só tem Limite, Saldo disponível e Prazo médio; o motivo entra só com o cliente bloqueado. Sem linha financeira = `null`. */
export function limiteEDisponivelDoResumo(f: FinanceiroDoResumo | null | undefined, pedidosAprovados: readonly PedidoDoCliente[], prazoMedioDias: number | null): CartaoCreditoResumo | null {
  if (!f) return null;
  const bloqueado = f.bloqueado ?? false;
  return {
    limite_cents: f.limite_cents,
    saldo_disponivel_cents: creditoDisponivel({ financeiro: f, pedidos: pedidosAprovados }).disponivel_cents,
    prazo_medio_dias: prazoMedioDias,
    bloqueado,
    motivo_bloqueio: bloqueado ? (f.motivo_bloqueio ?? null) : null,
  };
}

const MS_DIA = 86_400_000;
const somarDias = (data: string, dias: number): string => new Date(Date.parse(`${data}T00:00:00Z`) + dias * MS_DIA).toISOString().slice(0, 10);

export type PeriodoNf = '30d' | '90d' | '180d' | '12m' | 'todas';

/** P8 / T-0244: início do período do filtro, contado de `hoje` (`180d` = 180 dias, `12m` = mesmo dia do ano anterior, `todas` = desde 2000-01-01). */
export function inicioDoPeriodoNf(p: PeriodoNf, hoje: string): string {
  if (p === 'todas') return '2000-01-01';
  if (p === '12m') {
    const ano = Number(hoje.slice(0, 4)) - 1;
    const mmdd = hoje.slice(5);
    // 29/02 sem ano bissexto anterior: último dia do mês.
    const ok = mmdd !== '02-29' || (ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0));
    return ok ? `${ano}-${mmdd}` : `${ano}-02-28`;
  }
  if (p === '180d') return somarDias(hoje, -180);
  return somarDias(hoje, -(p === '30d' ? 30 : JANELA_APARELHO_DIAS));
}

/** P17: o início pedido cai além da janela do aparelho = só online. */
export const periodoPrecisaDoServidor = (de: string, hoje: string): boolean => de < somarDias(hoje, -JANELA_APARELHO_DIAS);

export interface ItemNfResumo {
  produto_codigo: string;
  produto_nome: string;
  produto_id?: string | null;
  produto_external_id?: string | null;
  unidade?: string | null;
  fator?: number | null;
  quantidade?: number;
  preco_unitario_cents?: number;
  total_cents?: number;
}

export interface LinhaHistoricoNf {
  data: string;
  numero_nf: string;
  valor_cents: number;
  forma_pagamento: string | null;
  status: StatusNf;
  /** T-0244 (aditivo): itens da NF quando carregados para busca ou repetição. */
  itens?: readonly ItemNfResumo[];
}

export interface FiltroHistoricoNf {
  de?: string;
  ate?: string;
  /** Vazio ou ausente = todos. */
  status?: readonly StatusNf[];
  forma_pagamento?: readonly string[];
  /** P14: parte do número da NF. */
  numero_nf?: string;
  /** T-0244: busca livre por número da NF, código ou nome do produto. */
  busca?: string;
}

const casaBuscaNota = (l: LinhaHistoricoNf, termo: string): boolean => {
  const q = termo.toLowerCase();
  if (l.numero_nf.toLowerCase().includes(q)) return true;
  if (!l.itens?.length) return false;
  return l.itens.some((i) => i.produto_codigo.toLowerCase().includes(q) || i.produto_nome.toLowerCase().includes(q));
};

/** P14 / T-0244: filtra as linhas e as devolve da mais recente para a mais antiga. */
export function filtrarNotas<T extends LinhaHistoricoNf>(linhas: readonly T[], f: FiltroHistoricoNf): T[] {
  const buscaNum = f.numero_nf?.trim();
  const buscaLivre = f.busca?.trim();
  return linhas
    .filter(
      (l) =>
        (!f.de || l.data >= f.de) &&
        (!f.ate || l.data <= f.ate) &&
        (!f.status?.length || f.status.includes(l.status)) &&
        (!f.forma_pagamento?.length || (l.forma_pagamento !== null && f.forma_pagamento.includes(l.forma_pagamento))) &&
        (!buscaNum || l.numero_nf.includes(buscaNum)) &&
        (!buscaLivre || casaBuscaNota(l, buscaLivre)),
    )
    .sort((a, b) => (a.data === b.data ? b.numero_nf.localeCompare(a.numero_nf) : b.data.localeCompare(a.data)));
}

export interface ItemRepeticaoPedido {
  produto_id: string | null;
  produto_codigo: string;
  produto_nome: string;
  unidade: string;
  fator: number;
  quantidade: number;
  preco_unitario_cents: number;
}

/**
 * T-0244 / RN-CORE-40: consolida itens selecionados de uma ou mais NF-es para repetir em um novo pedido.
 * Mescla o mesmo produto + unidade somando quantidades e preserva o último preço pago em centavos inteiros.
 */
export function prepararItensRepeticaoNf(itens: readonly ItemNfResumo[]): ItemRepeticaoPedido[] {
  const mapa = new Map<string, ItemRepeticaoPedido>();
  for (const it of itens) {
    const qtd = Number(it.quantidade ?? 0);
    if (!Number.isFinite(qtd) || qtd <= 0) continue;
    const unidade = (it.unidade ?? 'UN').trim().toUpperCase() || 'UN';
    const fator = typeof it.fator === 'number' && Number.isFinite(it.fator) && it.fator > 0 ? it.fator : 1;
    const codigo = it.produto_codigo.trim();
    const chave = `${it.produto_id ?? codigo.toUpperCase()}::${unidade}`;
    const precoUnit =
      typeof it.preco_unitario_cents === 'number' && Number.isInteger(it.preco_unitario_cents) && it.preco_unitario_cents >= 0
        ? it.preco_unitario_cents
        : typeof it.total_cents === 'number' && it.total_cents >= 0
          ? Math.round(it.total_cents / qtd)
          : 0;
    const atual = mapa.get(chave);
    if (atual) {
      atual.quantidade = Number((atual.quantidade + qtd).toFixed(4));
      if (precoUnit > 0) atual.preco_unitario_cents = precoUnit;
    } else {
      mapa.set(chave, {
        produto_id: it.produto_id ?? null,
        produto_codigo: codigo,
        produto_nome: it.produto_nome.trim(),
        unidade,
        fator,
        quantidade: Number(qtd.toFixed(4)),
        preco_unitario_cents: precoUnit,
      });
    }
  }
  return [...mapa.values()];
}
