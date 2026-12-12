/**
 * Retorno do ERP no pedido do Vendedor (T-0053 status + T-0054 faturamento e devolução; desenho T-0011): status pelo
 * `integracao.pedido.retorno_erp@1`, itens faturados por sequência, `vendedor.pedido.faturado@1` e devolução pela nota do
 * ERP (`integracao.nota.atualizado@1`, tipo `devolucao`). Funções puras: o consumidor ÚNICO (api/retorno-erp.ts) só lê,
 * decide aqui e grava. Estrutural de propósito: nada é importado do módulo de integração (os nomes do ERP vêm como texto).
 *
 *   aprovado ─enviado─► enviado ao ERP ─integrado─► integrado ─faturado_parcial─► faturado parcial ─faturado_total─► faturado
 *        └──────────── rejeitado_erp ──► rejeitado            cancelado (só do ERP) ◄── aprovado em diante
 *
 * Regras:
 *  - RN-VEN-30 / RN-INT-08 (`planejarRetornoErp`, T-0053; decisão do Alexandre R-20261031-100601, opção b): a ordem dos
 *    eventos não é garantida (ADR 0007): o pedido só ANDA para a frente; retorno repetido ou atrasado é ignorado.
 *  - RN-TRE-08: o faturado publica os itens DESTE retorno (sequência → produto do próprio pedido, limitado ao saldo);
 *    parcial sem itens não publica; total sem itens fatura o saldo.
 *  - RN-VEN-37 (proposta ao gerente, T-0054): devolução não muda o status; soma das notas de devolução do pedido ÷
 *    faturado = situação "parcial"/"total"; nota cancelada/inativada sai da soma; sem estorno no Treinamento.
 */
import { formatBRL } from '@macuxi/comum';
import type { PedidoFaturadoEvento } from '../contracts/eventos';
import type { OrderStatus } from './order';
import { quantidadeDoPdf } from './pdf-pedido';
import { somarQuantidades, subtrairQuantidades } from '@macuxi/comum/quantidade';

/** T-0242: estágios operacionais do pedido no ERP (estrutural, sem importar do módulo de integração). */
export const POSICOES_OPERACIONAIS_PEDIDO_VENDEDOR = [
  'pendente',
  'bloqueado_credito',
  'bloqueado_comercial',
  'liberado',
  'em_separacao',
  'faturado_parcial',
  'faturado',
  'cancelado',
] as const;
export type PosicaoOperacionalPedidoVendedor = (typeof POSICOES_OPERACIONAIS_PEDIDO_VENDEDOR)[number];

export interface CriticaErpPedido {
  codigo: string;
  severidade: 'info' | 'aviso' | 'erro';
  mensagem: string;
  sequencia_item?: number;
  registrado_em: string;
}

export interface ItemCortadoErpPedido {
  sequencia: number;
  produto_external_id: string;
  quantidade_pedida: number;
  quantidade_atendida: number;
  quantidade_cortada: number;
  motivo: string;
}

/** Retrato compartilhado entre o REST e a cópia local. Um registro legado pode ter conservado a etapa anterior. */
export function camposOperacionais(p: EstadoOperacionalPedido & { status: OrderStatus }) {
  const posicao = p.status === 'cancelled' ? 'cancelado' : p.posicao_operacional;
  return {
    ...(posicao != null ? { posicao_operacional: posicao } : {}),
    ...(p.criticas_erp != null ? { criticas_erp: [...p.criticas_erp] } : {}),
    ...(p.itens_cortados_erp != null ? { itens_cortados_erp: [...p.itens_cortados_erp] } : {}),
  };
}

export interface EstadoOperacionalPedido {
  posicao_operacional?: PosicaoOperacionalPedidoVendedor | null;
  criticas_erp?: ReadonlyArray<CriticaErpPedido> | null;
  itens_cortados_erp?: ReadonlyArray<ItemCortadoErpPedido> | null;
}

/** Retorno do ERP como o Vendedor precisa (subconjunto de `integracao.pedido.retorno_erp@1`). */
export interface RetornoErpEntrada {
  status: string;
  numero_erp: string | null;
  motivo: string | null;
  ocorrido_em: string;
  itens_faturados?: ReadonlyArray<{ sequencia: number; quantidade: number }> | null;
  /** T-0242 (opcionais, 100% aditivos): estágio operacional, críticas estruturadas e cortes. */
  posicao_operacional?: PosicaoOperacionalPedidoVendedor | null;
  criticas?: ReadonlyArray<CriticaErpPedido> | null;
  itens_cortados?: ReadonlyArray<ItemCortadoErpPedido> | null;
}

export type MotivoIgnorar = 'status_do_hub' | 'status_desconhecido' | 'pedido_nao_enviado' | 'repetido_ou_atrasado';

export type PlanoRetornoErp =
  | { acao: 'ignorar'; motivo: MotivoIgnorar }
  | {
      acao: 'aplicar';
      de: OrderStatus;
      para: OrderStatus;
      /** `false` na 2ª nota parcial ou na evolução operacional no mesmo status: grava sem mudar o status. */
      muda_status: boolean;
      numero_erp: string | null;
      texto_historico: string;
      motivo_rejeicao: string | null;
      motivo_cancelamento: string | null;
      /** publica `vendedor.pedido.faturado@1` */
      faturar: boolean;
      /** T-0242: `true` quando o retorno traz dados operacionais a gravar nas colunas de `vendedor.pedido`. */
      atualiza_operacional?: boolean;
      /** T-0242: `true` quando `posicao_operacional` mudou e deve registrar marco na linha do tempo. */
      registra_historico_operacional?: boolean;
      posicao_operacional?: PosicaoOperacionalPedidoVendedor | null;
      criticas_erp?: CriticaErpPedido[] | null;
      itens_cortados_erp?: ItemCortadoErpPedido[] | null;
    };

/** Posição na esteira do ERP; fora dela = o pedido nunca foi para a fila (RN-INT-08: só `aprovado` entra). */
const ESTEIRA: Partial<Record<OrderStatus, number>> = { approved: 0, sent_to_erp: 1, integrated: 2, invoiced_partial: 3, invoiced: 4 };

const texto = (s: string | null | undefined) => (s ?? '').trim();

const ROTULO_POSICAO: Record<PosicaoOperacionalPedidoVendedor, string> = {
  pendente: 'Pendente no ERP',
  bloqueado_credito: 'Bloqueado por crédito no ERP',
  bloqueado_comercial: 'Bloqueado comercialmente no ERP',
  liberado: 'Liberado no ERP',
  em_separacao: 'Em separação no ERP',
  faturado_parcial: 'Faturado parcialmente no ERP',
  faturado: 'Faturado no ERP',
  cancelado: 'Cancelado no ERP',
};

function canonico(v: unknown): string {
  if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  const obj = v as Record<string, unknown>;
  const chaves = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${chaves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(',')}}`;
}

/**
 * Plano do retorno do ERP (puro). `atual` = status gravado do pedido; nada aqui lê banco nem relógio.
 * `opAtual` = retrato operacional atual (T-0242), opcional; sem campos operacionais o pedido mantém a etapa anterior, exceto no cancelamento.
 */
export function planejarRetornoErp(atual: OrderStatus, r: RetornoErpEntrada, opAtual?: EstadoOperacionalPedido, notaJaGravada = false): PlanoRetornoErp {
  const pos = ESTEIRA[atual];
  const numero = texto(r.numero_erp) || null;
  const motivoErp = texto(r.motivo);
  const posAtual = opAtual?.posicao_operacional ?? (atual === 'cancelled' ? 'cancelado' : null);
  // RN-INT-08: o evento de cancelamento pode chegar sem posição ou com a última etapa de atendimento.
  const cancelou = r.status === 'cancelado';
  const veioOperacional =
    cancelou || r.posicao_operacional !== undefined || r.criticas !== undefined || r.itens_cortados !== undefined;
  const critAtual = opAtual?.criticas_erp ?? null;
  const cortesAtual = opAtual?.itens_cortados_erp ?? null;
  const posNova = cancelou ? 'cancelado' : r.posicao_operacional !== undefined ? r.posicao_operacional : posAtual;
  const critNovas = r.criticas !== undefined ? (r.criticas === null ? null : [...r.criticas]) : critAtual === null ? null : [...critAtual];
  const cortesNovos =
    r.itens_cortados !== undefined ? (r.itens_cortados === null ? null : [...r.itens_cortados]) : cortesAtual === null ? null : [...cortesAtual];
  const mudouPosicao = veioOperacional && posNova !== posAtual;
  const mudouOperacional =
    veioOperacional &&
    (mudouPosicao || canonico(critNovas) !== canonico(critAtual) || canonico(cortesNovos) !== canonico(cortesAtual));
  const extraOp = veioOperacional
    ? {
        atualiza_operacional: true,
        registra_historico_operacional: mudouPosicao && posNova !== null,
        posicao_operacional: posNova,
        criticas_erp: critNovas,
        itens_cortados_erp: cortesNovos,
      }
    : {};

  const aplicar = (para: OrderStatus, historico: string, extra: Partial<Extract<PlanoRetornoErp, { acao: 'aplicar' }>> = {}): PlanoRetornoErp => ({
    acao: 'aplicar',
    de: atual,
    para,
    muda_status: para !== atual,
    numero_erp: numero,
    texto_historico: historico,
    motivo_rejeicao: null,
    motivo_cancelamento: null,
    faturar: false,
    ...extraOp,
    ...extra,
  });
  const avanca = (alvo: number, statusMesmo: OrderStatus) => {
    if (pos === undefined) return { acao: 'ignorar', motivo: 'pedido_nao_enviado' } as const;
    if (pos === alvo && atual === statusMesmo && mudouOperacional) {
      const hist = posNova ? ROTULO_POSICAO[posNova] : 'Retorno operacional atualizado pelo ERP';
      return aplicar(atual, hist, { muda_status: false, faturar: false });
    }
    return pos >= alvo ? ({ acao: 'ignorar', motivo: 'repetido_ou_atrasado' } as const) : null;
  };
  const comNumero = (base: string) => (numero ? `${base} (nº ${numero})` : base);

  switch (r.status) {
    case 'pendente':
      return { acao: 'ignorar', motivo: 'status_do_hub' };
    case 'enviado':
      return avanca(1, 'sent_to_erp') ?? aplicar('sent_to_erp', 'Entregue ao ERP');
    case 'integrado':
      return avanca(2, 'integrated') ?? aplicar('integrated', comNumero('Integrado ao ERP'));
    case 'faturado_parcial':
      if (atual === 'invoiced_partial' && !notaJaGravada) return aplicar('invoiced_partial', comNumero('Nova nota parcial do ERP'), { faturar: true });
      return avanca(3, 'invoiced_partial') ?? aplicar('invoiced_partial', comNumero('Faturado parcialmente no ERP'), { faturar: !notaJaGravada });
    case 'faturado_total':
      return avanca(4, 'invoiced') ?? aplicar('invoiced', comNumero('Faturado no ERP'), { faturar: !notaJaGravada });
    case 'rejeitado_erp': {
      if (atual === 'rejected') {
        if (mudouOperacional) {
          return aplicar('rejected', posNova ? ROTULO_POSICAO[posNova] : 'Retorno operacional atualizado pelo ERP', { muda_status: false });
        }
        return { acao: 'ignorar', motivo: 'repetido_ou_atrasado' };
      }
      const b = avanca(2, 'integrated');
      if (b) return b;
      const motivo = `Recusado pelo ERP: ${motivoErp || 'sem motivo informado'}`;
      return aplicar('rejected', motivo, { motivo_rejeicao: motivo });
    }
    case 'cancelado': {
      if (atual === 'cancelled') {
        if (mudouOperacional) {
          return aplicar('cancelled', posNova ? ROTULO_POSICAO[posNova] : 'Retorno operacional atualizado pelo ERP', { muda_status: false });
        }
        return { acao: 'ignorar', motivo: 'repetido_ou_atrasado' };
      }
      if (pos === undefined && atual !== 'rejected') return { acao: 'ignorar', motivo: 'pedido_nao_enviado' };
      const motivo = motivoErp ? `Cancelado no ERP: ${motivoErp}` : 'Cancelado no ERP';
      return aplicar('cancelled', motivo, { motivo_cancelamento: motivo });
    }
    default:
      return { acao: 'ignorar', motivo: 'status_desconhecido' };
  }
}


// ---------------------------------------------------------------------------------------------------- itens faturados
export interface ItemDoPedidoParaFaturar {
  sequencia: number;
  product_id: string;
  quantity: number;
}
export interface ItemDoRetorno {
  sequencia: number;
  quantidade: number;
  valor_cents?: number | null;
}
export interface QuantidadeFaturada {
  sequencia: number;
  quantidade: number;
}
export interface ItemFaturadoNoPedido {
  sequencia: number;
  product_id: string;
  quantity: number;
  valor_cents: number | null;
}
export interface DivergenciaFaturamento {
  sequencia: number;
  codigo: 'sequencia_inexistente' | 'acima_do_saldo';
  informada: number;
  aceita: number;
}

function somaPorSequencia(l: readonly QuantidadeFaturada[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const x of l) m.set(x.sequencia, somarQuantidades(m.get(x.sequencia) ?? 0, x.quantidade));
  return m;
}

/**
 * RN-INT-08 / RN-TRE-08 (desenho T-0011 §2.2): itens deste faturamento no pedido.
 *  - com itens no retorno (parcial ou total): sequência → produto do pedido; a mesma sequência soma; limita ao saldo
 *    (pedido − já faturado); sequência que não existe fica de fora. Divergências voltam para o log (sem dado pessoal);
 *  - `faturado_total` sem itens: o saldo de cada sequência;
 *  - `faturado_parcial` sem itens: nada (o total seguinte cobre o saldo).
 * `jaFaturados = null` = acumulado DESCONHECIDO (sem a tabela do faturamento, antes da migração; o consumidor só passa
 * `null` quando já houve parcial): os itens do retorno são limitados à quantidade do pedido e o total sem itens não
 * fatura nada (nunca conta em dobro). Sem parcial antes, o acumulado é vazio (`[]`) e o total sem itens = o pedido inteiro.
 */
export function itensDoFaturamento(
  status: string,
  itensRetorno: readonly ItemDoRetorno[] | null | undefined,
  itensPedido: readonly ItemDoPedidoParaFaturar[],
  jaFaturados: readonly QuantidadeFaturada[] | null,
): { itens: ItemFaturadoNoPedido[]; divergencias: DivergenciaFaturamento[] } {
  const ja = somaPorSequencia(jaFaturados ?? []);
  const porSeq = new Map(itensPedido.map((i) => [i.sequencia, i]));
  const saldo = (seq: number) => Math.max(0, subtrairQuantidades(porSeq.get(seq)?.quantity ?? 0, ja.get(seq) ?? 0));

  if (!itensRetorno || itensRetorno.length === 0) {
    if (status !== 'faturado_total' || jaFaturados === null) return { itens: [], divergencias: [] };
    const itens = [...itensPedido]
      .sort((a, b) => a.sequencia - b.sequencia)
      .map((i) => ({ sequencia: i.sequencia, product_id: i.product_id, quantity: saldo(i.sequencia), valor_cents: null }))
      .filter((i) => i.quantity > 0);
    return { itens, divergencias: [] };
  }

  const pedidos = new Map<number, { quantidade: number; valor: number | null }>();
  for (const r of itensRetorno) {
    const atual = pedidos.get(r.sequencia);
    const valor = r.valor_cents ?? null;
    if (!atual) pedidos.set(r.sequencia, { quantidade: r.quantidade, valor });
    else pedidos.set(r.sequencia, { quantidade: somarQuantidades(atual.quantidade, r.quantidade), valor: atual.valor === null || valor === null ? null : atual.valor + valor });
  }
  const itens: ItemFaturadoNoPedido[] = [];
  const divergencias: DivergenciaFaturamento[] = [];
  for (const [sequencia, r] of pedidos) {
    const doPedido = porSeq.get(sequencia);
    if (!doPedido) {
      divergencias.push({ sequencia, codigo: 'sequencia_inexistente', informada: r.quantidade, aceita: 0 });
      continue;
    }
    const aceita = Math.min(r.quantidade, saldo(sequencia));
    if (aceita < r.quantidade) divergencias.push({ sequencia, codigo: 'acima_do_saldo', informada: r.quantidade, aceita });
    if (aceita > 0) itens.push({ sequencia, product_id: doPedido.product_id, quantity: aceita, valor_cents: r.valor });
  }
  itens.sort((a, b) => a.sequencia - b.sequencia);
  return { itens, divergencias };
}

/** RN-TRE-08: `vendedor.pedido.faturado@1` com os itens deste faturamento somados por produto; sem itens = `null`. */
export function eventoFaturadoDosItens(
  pedido: { id: string; vendedor_id: string },
  faturadoEm: string,
  parcial: boolean,
  itens: readonly ItemFaturadoNoPedido[],
): PedidoFaturadoEvento | null {
  const soma = new Map<string, number>();
  for (const i of itens) if (i.quantity > 0) soma.set(i.product_id, somarQuantidades(soma.get(i.product_id) ?? 0, i.quantity));
  if (soma.size === 0) return null;
  return {
    pedido_id: pedido.id,
    vendedor_id: pedido.vendedor_id,
    faturado_em: faturadoEm,
    parcial,
    itens: [...soma].map(([produto_id, quantidade]) => ({ produto_id, quantidade })),
  };
}

// ---------------------------------------------------------------------------------------------------- devolução
export interface NotaDoErp {
  tipo: string;
  pedido_uuid?: string | null;
  numero: string;
  serie?: string | null;
  emitida_em: string;
  total_cents: number;
  cancelada?: boolean;
}
export interface EventoNota {
  acao: string;
  external_id: string;
  registro?: NotaDoErp;
}
export type DecisaoDevolucao =
  | { tipo: 'gravar'; pedido_id: string; external_id: string; numero: string; serie: string | null; emitida_em: string; total_cents: number }
  | { tipo: 'remover'; external_id: string };

/**
 * RN-VEN-37 (proposta): nota de devolução do ERP com o UUID do pedido do Macuxi → gravar (upsert pelo `external_id` da
 * nota). Inativada, cancelada, sem pedido do Macuxi ou que deixou de ser devolução → remover (some da soma; idempotente).
 */
export function decidirNotaDevolucao(e: EventoNota): DecisaoDevolucao {
  const r = e.registro;
  if (e.acao === 'inativado' || !r || r.tipo !== 'devolucao' || r.cancelada || !r.pedido_uuid) return { tipo: 'remover', external_id: e.external_id };
  return {
    tipo: 'gravar',
    pedido_id: r.pedido_uuid,
    external_id: e.external_id,
    numero: r.numero,
    serie: r.serie ?? null,
    emitida_em: r.emitida_em,
    total_cents: Math.abs(Math.trunc(r.total_cents)),
  };
}

// ---------------------------------------------------------------------------------------------------- resumo para as telas
export interface FaturamentoRegistrado {
  nota_numero: string | null;
  nota_total_cents: number | null;
  faturado_em: string;
  itens: ReadonlyArray<{ sequencia: number; quantidade: number; valor_cents: number | null }>;
}
export interface ResumoFaturamento {
  itens: Array<{ sequencia: number; quantidade: number; faturada: number; saldo: number }>;
  faturado_cents: number;
  devolvido_cents: number;
  devolucao: SituacaoDevolucao;
  notas: number;
  ultima_nota: string | null;
  ultimo_faturamento_em: string | null;
}
export type SituacaoDevolucao = 'nenhuma' | 'parcial' | 'total';

export function situacaoDevolucao(faturadoCents: number, devolvidoCents: number): SituacaoDevolucao {
  if (devolvidoCents <= 0) return 'nenhuma';
  return faturadoCents > 0 && devolvidoCents >= faturadoCents ? 'total' : 'parcial';
}

/**
 * RF-VEN-05 / RN-VEN-37: quanto de cada item já foi faturado, o valor faturado (valor do item no retorno; sem valor, a
 * proporção do total do item no pedido; nota sem itens, o total da nota) e a situação da devolução.
 */
export function resumoFaturamento(
  itensPedido: ReadonlyArray<{ sequencia: number; quantity: number; total_cents: number }>,
  faturamentos: readonly FaturamentoRegistrado[],
  devolucoes: ReadonlyArray<{ total_cents: number }>,
): ResumoFaturamento {
  const porSeq = new Map(itensPedido.map((i) => [i.sequencia, i]));
  const faturada = new Map<number, number>();
  let faturado = 0;
  for (const f of faturamentos) {
    if (f.itens.length === 0) {
      faturado += Math.max(0, f.nota_total_cents ?? 0);
      continue;
    }
    for (const i of f.itens) {
      faturada.set(i.sequencia, somarQuantidades(faturada.get(i.sequencia) ?? 0, i.quantidade));
      const p = porSeq.get(i.sequencia);
      faturado += i.valor_cents ?? (p && p.quantity > 0 ? Math.round((p.total_cents * i.quantidade) / p.quantity) : 0);
    }
  }
  const devolvido = devolucoes.reduce((s, d) => s + Math.max(0, d.total_cents), 0);
  const ordenados = [...faturamentos].sort((a, b) => a.faturado_em.localeCompare(b.faturado_em));
  const ultimo = ordenados[ordenados.length - 1] ?? null;
  return {
    itens: [...itensPedido]
      .sort((a, b) => a.sequencia - b.sequencia)
      .map((i) => {
        const f = Math.min(i.quantity, faturada.get(i.sequencia) ?? 0);
        return { sequencia: i.sequencia, quantidade: i.quantity, faturada: f, saldo: subtrairQuantidades(i.quantity, f) };
      }),
    faturado_cents: faturado,
    devolvido_cents: devolvido,
    devolucao: situacaoDevolucao(faturado, devolvido),
    notas: faturamentos.length,
    ultima_nota: ultimo?.nota_numero ?? null,
    ultimo_faturamento_em: ultimo?.faturado_em ?? null,
  };
}

/** RF-VEN-05: linhas curtas da situação de faturamento e devolução (app e BKO; em reais, nunca em %). */
export function textoSituacaoFaturamento(r: { faturado_cents: number; devolvido_cents: number; ultima_nota: string | null; notas: number }): string[] {
  const linhas: string[] = [];
  if (r.notas > 0 || r.faturado_cents > 0) {
    const valor = formatBRL(r.faturado_cents);
    if (r.notas > 1) linhas.push(`Faturado ${valor} em ${r.notas} notas${r.ultima_nota ? ` (última NF ${r.ultima_nota})` : ''}`);
    else linhas.push(`Faturado ${valor}${r.ultima_nota ? ` (NF ${r.ultima_nota})` : ''}`);
  }
  const dev = situacaoDevolucao(r.faturado_cents, r.devolvido_cents);
  if (dev !== 'nenhuma') linhas.push(`Devolvido ${formatBRL(r.devolvido_cents)} (${dev})`);
  return linhas;
}

/** Campos de faturamento do pedido para as telas (lista e detalhe), a partir das colunas de resumo do pedido. */
export interface CamposFaturamento {
  faturado_cents: number;
  devolvido_cents: number;
  devolucao: SituacaoDevolucao;
  ultima_nota: string | null;
  situacao_faturamento: string[];
}

/** Chave de acesso da NF-e: 44 caracteres; na tela vai em grupos de 4. */
export function chaveAcessoAgrupada(chave: string | null | undefined): string | null {
  const c = chaveAcessoParaCopiar(chave);
  return c?.match(/.{4}/g)?.join(' ') ?? null;
}

/** Chave para a área de transferência, sem espaços. A parte do CNPJ aceita letras pela NT 2025.001. */
export function chaveAcessoParaCopiar(chave: string | null | undefined): string | null {
  const c = (chave ?? '').replace(/\s/g, '');
  return /^\d{6}[A-Z0-9]{12}\d{26}$/.test(c) ? c : null;
}

/** Textos do botão de copiar a chave (app e BKO); "Copiar de novo" só na nota cuja cópia falhou (BKO). */
export const ROTULO_COPIAR_CHAVE = 'Copiar';
export const AVISO_CHAVE_COPIADA = 'Chave copiada';
export const rotuloCopiarChave = ({ falhou, copiada }: { falhou: boolean; copiada: boolean }): string =>
  falhou ? 'Copiar de novo' : copiada ? AVISO_CHAVE_COPIADA : ROTULO_COPIAR_CHAVE;

/** Rótulo de acessibilidade do botão que copia a chave (app e BKO). */
export const rotuloAcessivelCopiarChave = (numeroNota: string | null | undefined): string => `Copiar chave da NF ${numeroNota ?? '—'}`;

/**
 * RF-VEN-05: o mesmo resumo na API (lista/detalhe) e no app (pull offline). Sem a coluna `faturado_cents` (antes da
 * migração ou linha antiga do aparelho) devolve `{}`: a tela não mostra nada.
 */
export function camposFaturamento(l: {
  faturado_cents?: number | string | null;
  devolvido_cents?: number | string | null;
  notas_faturamento?: number | string | null;
  ultima_nota_numero?: string | null;
}): Partial<CamposFaturamento> {
  if (l.faturado_cents === undefined || l.faturado_cents === null) return {};
  const faturado = Number(l.faturado_cents);
  const devolvido = Number(l.devolvido_cents ?? 0);
  const notas = Number(l.notas_faturamento ?? 0);
  const ultima = l.ultima_nota_numero ?? null;
  return {
    faturado_cents: faturado,
    devolvido_cents: devolvido,
    devolucao: situacaoDevolucao(faturado, devolvido),
    ultima_nota: ultima,
    situacao_faturamento: textoSituacaoFaturamento({ faturado_cents: faturado, devolvido_cents: devolvido, ultima_nota: ultima, notas }),
  };
}

/** RF-VEN-05: "Faturado 6 de 10" no item; `null` = sem retorno de faturamento (não mostra). */
export function textoItemFaturado(quantidade: number, faturada: number | null | undefined): string | null {
  if (faturada === undefined || faturada === null) return null;
  if (faturada <= 0) return 'Não faturado';
  if (faturada >= quantidade) return 'Faturado';
  const n = (q: number): string => quantidadeDoPdf({ quantity: q, unit_label: undefined });
  return `Faturado ${n(faturada)} de ${n(quantidade)}`;
}
