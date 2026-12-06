/**
 * Linhas do banco → respostas REST (`Order`, `OrderDetail`; T-0029 §3.3). Funções puras: o texto de pendência, o
 * `pode_decidir` e o histórico saem daqui, iguais para a lista, o detalhe e o PDF.
 */
import { quantidadeDoBanco } from '@macuxi/comum/quantidade';
import type { AprovacaoDoPedido, AprovacaoMotivo, ClienteDoPedido, FaturamentoDoPedido, Order, OrderDetail, OrderItem } from '../contracts';
import { camposFaturamento, dadosFiscaisDaFilial, maiorNivel, nomeDaFilialDoPedido, politicaDosParametros, quemDecide, situacaoDevolucao, textoPendencia, type NivelAprovacao } from '../domain';
import type { OrderStatus } from '../domain/order';
import { rotuloMedida } from '../domain/preco-pedido';

export interface LinhaPedido {
  id: string;
  numero: string | null;
  vendedor_id: string;
  /** quem digitou; `null` = o próprio vendedor (RN-VEN-10, T-0187 P4 A) */
  autor_id?: string | null;
  vendedor_nome: string | null;
  /** T-0224 Item 9: código do vendedor resolvido via core.cadastro_resumo@1 (`external_id`). */
  vendedor_codigo?: string | null;
  cliente_id: string;
  cliente_nome: string | null;
  cliente_resumo: ClienteDoPedido | null;
  tabela_preco_id: string | null;
  condicao_pagamento: string | null;
  condicao_pagamento_descricao: string | null;
  status: OrderStatus;
  desconto_pct: number;
  total_tabela_cents: number;
  total_cents: number;
  nivel_aprovacao: NivelAprovacao | null;
  motivos_aprovacao: string[] | null;
  motivo_rejeicao: string | null;
  /** observação do pedido (lista do BKO) */
  observacao?: string | null;
  numero_erp: string | null;
  criado_no_aparelho_em: string | null;
  recebido_em: string | null;
  created_at: string;
  updated_at: string;
  itens: number;
  unidades: number;
  // T-0054: resumo do retorno do ERP (só com a migração do faturamento)
  faturado_cents?: number | null;
  devolvido_cents?: number | null;
  notas_faturamento?: number | null;
  ultima_nota_numero?: string | null;
  // T-0061 (0013): acréscimo, desconto efetivo, frete e endereço de entrega
  acrescimo_pct?: number | null;
  desconto_efetivo_pct?: number | null;
  frete_modalidade?: 'CIF' | 'FOB' | null;
  transportadora_nome?: string | null;
  transportadora_documento?: string | null;
  transportadora_telefone?: string | null;
  transportadora_digitada?: boolean | null;
  endereco_entrega?: Record<string, unknown> | null;
  // T-0071 (0020): ajuste do pedido em R$ e modo digitado
  desconto_valor_cents?: number | null;
  acrescimo_valor_cents?: number | null;
  ajuste_em?: 'pct' | 'valor' | null;
  // T-0089 (0037): retrato da forma e do prazo (juntos ou nenhum)
  forma_pagamento_id?: string | null;
  forma_pagamento_nome?: string | null;
  prazo_pagamento_id?: string | null;
  prazo_descricao?: string | null;
  prazo_parcelas_dias?: number[] | null;
  prazo_medio_dias?: number | null;
  /** RN-VEN-45: o % do prazo gravado (coluna `prazo_percentual_ajuste`). */
  prazo_percentual_ajuste?: number | null;
  // T-0149 (0056): retrato da filial do pedido (nulo nos pedidos anteriores)
  filial_id?: string | null;
  filial?: Record<string, unknown> | null;
  // T-0242 (0129): estágio operacional, críticas estruturadas e itens cortados pelo ERP
  posicao_operacional?: Order['posicao_operacional'];
  criticas_erp?: Order['criticas_erp'];
  itens_cortados_erp?: Order['itens_cortados_erp'];
  // T-0246 (0112 + 0131): impostos por fora (ICMS-ST, IPI, SUFRAMA) e origem
  v_icms_st_cents?: number | null;
  v_ipi_cents?: number | null;
  v_desconto_suframa_cents?: number | null;
  impostos_origem?: Order['impostos_origem'];
}

/** T-0054: nota de faturamento e de devolução do pedido (detalhe). */
export interface LinhaNotaFaturamento {
  nota_numero: string | null;
  nota_serie: string | null;
  nota_chave_acesso?: string | null;
  faturado_em: string;
  parcial: boolean;
  nota_total_cents: number | null;
  unidades: number;
}
export interface LinhaNotaDevolucao {
  nota_numero: string;
  nota_serie: string | null;
  emitida_em: string;
  total_cents: number;
}

export interface LinhaItem {
  id: string;
  produto_id: string;
  produto_sku: string | null;
  produto_nome: string | null;
  quantidade: number;
  preco_tabela_cents: number;
  desconto_pct: number;
  total_cents: number;
  quantidade_faturada?: number | null;
  quantidade_base?: number | null;
  // T-0061: medida vendida e acréscimo do item
  unidade?: string | null;
  fator?: number | null;
  acrescimo_pct?: number | null;
  // T-0071 (0020): R$ por unidade da medida vendida e modo digitado
  desconto_unitario_cents?: number | null;
  acrescimo_unitario_cents?: number | null;
  ajuste_em?: 'pct' | 'valor' | null;
  /** T-0084 (0033): retrato da aplicação no momento do pedido */
  aplicacao?: string | null;
  /** T-0159 (0060): retrato da marca do produto */
  marca?: string | null;
  /** T-0246 (0112 + 0131): impostos por fora por item */
  v_icms_st_cents?: number | null;
  v_ipi_cents?: number | null;
  v_desconto_suframa_cents?: number | null;
}

export interface LinhaEvento {
  para: string;
  autor_nome: string | null;
  motivo: string | null;
  acima_do_nivel: boolean;
  ocorrido_em: string;
}

export const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));
/** ADR 0076: quantidade/fator lidos do banco (`numeric` chega como texto) → number com até 4 casas; `RangeError` se vier outra coisa. */
export const qtd = (v: unknown): number => quantidadeDoBanco(v as string | number);

/** RN-VEN-03/10: a alçada olha o desconto efetivo; pedido antigo (sem a coluna) usa o desconto do pedido. */
function descontoParaAlcada(l: LinhaPedido): number {
  return l.desconto_efetivo_pct === undefined || l.desconto_efetivo_pct === null ? num(l.desconto_pct) : num(l.desconto_efetivo_pct);
}

/** CIF/FOB e transportadora do retrato do pedido (RN-VEN-16); pedido antigo sem frete = sem bloco. */
export function freteDoPedido(l: LinhaPedido): Order['freight'] {
  if (!l.frete_modalidade) return null;
  return {
    modality: l.frete_modalidade,
    carrier_name: l.frete_modalidade === 'FOB' ? (l.transportadora_nome ?? null) : null,
    carrier_document: l.frete_modalidade === 'FOB' ? (l.transportadora_documento ?? null) : null,
    carrier_phone: l.frete_modalidade === 'FOB' ? (l.transportadora_telefone ?? null) : null,
    carrier_typed: l.frete_modalidade === 'FOB' && l.transportadora_digitada === true,
  };
}

export function enderecoDoPedido(l: LinhaPedido): Order['delivery_address'] {
  const e = l.endereco_entrega;
  if (!e || typeof e !== 'object') return null;
  const t = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  return {
    id: t(e.id),
    external_id: t(e.external_id),
    tipo: t(e.tipo) ?? undefined,
    descricao: t(e.descricao),
    logradouro: String(e.logradouro ?? ''),
    numero: t(e.numero),
    complemento: t(e.complemento),
    bairro: t(e.bairro),
    cidade: String(e.cidade ?? ''),
    uf: String(e.uf ?? ''),
    cep: t(e.cep),
    principal: e.principal === true,
    origem: e.origem === 'editado' ? 'editado' : 'erp',
  };
}

export function paraOrder(l: LinhaPedido, parametros: Readonly<Record<string, unknown>>, perfil = '', aprovacoes?: readonly AprovacaoMotivo[]): Order {
  const politica = politicaDosParametros({ ...parametros });
  // T-0184: com uma aprovação por motivo, o texto, o nível e o "pode decidir" do pedido vêm das pendentes (as decididas saem da conta)
  const pendentes = (aprovacoes ?? []).filter((a) => a.estado === 'pendente');
  const aguardando = l.status === 'pending_approval' && pendentes.length > 0;
  const nivelPendente = aguardando ? maiorNivel(pendentes.map((a) => a.nivel)) : l.nivel_aprovacao;
  const total = num(l.total_cents);
  const tabela = num(l.total_tabela_cents);
  return {
    id: l.id,
    number: l.numero ?? '',
    idempotency_key: l.id,
    seller_id: l.vendedor_id,
    seller_name: l.vendedor_nome ?? '',
    ...(l.vendedor_codigo ? { seller_code: l.vendedor_codigo } : {}),
    customer_id: l.cliente_id,
    customer_name: l.cliente_nome ?? '',
    branch_id: l.filial_id ?? null,
    branch_name: nomeDaFilialDoPedido(l.filial) || null,
    ...(dadosFiscaisDaFilial(l.filial) ? { filial: dadosFiscaisDaFilial(l.filial) } : {}),
    price_table_id: l.tabela_preco_id,
    discount_pct: num(l.desconto_pct),
    subtotal_cents: tabela,
    discount_cents: Math.max(0, tabela - total),
    total_cents: total,
    payment_terms: l.condicao_pagamento_descricao ?? l.condicao_pagamento ?? '',
    status: l.status,
    pending_reason: aguardando ? pendentes.map((a) => a.texto_pendencia).join(' · ') : l.status === 'pending_approval' && l.nivel_aprovacao ? textoPendencia(l.nivel_aprovacao, descontoParaAlcada(l), politica.seller_pct) : '',
    rejection_reason: l.status === 'rejected' ? (l.motivo_rejeicao ?? '') : '',
    erp_order_code: l.numero_erp ?? '',
    created_offline_at: l.criado_no_aparelho_em,
    received_at: l.recebido_em ?? l.created_at,
    updated_at: l.updated_at,
    items_count: num(l.itens),
    units: l.unidades == null ? 0 : qtd(l.unidades),
    nivel_aprovacao: l.status === 'pending_approval' ? nivelPendente : null,
    pode_decidir: aguardando ? pendentes.some((a) => quemDecide(perfil, a.nivel).pode) : l.status === 'pending_approval' && l.nivel_aprovacao ? quemDecide(perfil, l.nivel_aprovacao).pode : false,
    ...(l.cliente_resumo?.codigo_erp ? { customer_code: l.cliente_resumo.codigo_erp } : {}),
    ...(l.cliente_resumo?.uf ? { customer_uf: l.cliente_resumo.uf } : {}),
    ...(l.cliente_resumo?.cidade ? { customer_city: l.cliente_resumo.cidade } : {}),
    ...(l.observacao ? { order_note: l.observacao } : {}),
    ...(aguardando ? { approval_reasons: pendentes.map((a) => a.motivo) } : l.status === 'pending_approval' && l.motivos_aprovacao?.length ? { approval_reasons: l.motivos_aprovacao as Order['approval_reasons'] } : {}),
    ...(aprovacoes && aprovacoes.length > 0 ? { aprovacoes: [...aprovacoes] } : {}),
    ...camposFaturamento(l),
    ...(l.acrescimo_pct !== undefined && l.acrescimo_pct !== null ? { surcharge_pct: num(l.acrescimo_pct) } : {}),
    ...(l.desconto_efetivo_pct !== undefined && l.desconto_efetivo_pct !== null ? { effective_discount_pct: num(l.desconto_efetivo_pct) } : {}),
    ...(l.frete_modalidade ? { freight: freteDoPedido(l) } : {}),
    ...(l.endereco_entrega ? { delivery_address: enderecoDoPedido(l) } : {}),
    ...(l.forma_pagamento_id
      ? {
          forma_pagamento_id: l.forma_pagamento_id,
          forma_pagamento_nome: l.forma_pagamento_nome ?? null,
          prazo_pagamento_id: l.prazo_pagamento_id ?? null,
          prazo_descricao: l.prazo_descricao ?? null,
          prazo_parcelas_dias: l.prazo_parcelas_dias ?? null,
          prazo_medio_dias: l.prazo_medio_dias ?? null,
        }
      : {}),
    // RN-VEN-45: o % gravado só vai com prazo e só quando a coluna tem valor (ausente = servidor anterior ou sem retrato)
    ...(l.prazo_pagamento_id && l.prazo_percentual_ajuste != null
      ? {
          prazo_percentual_ajuste: num(l.prazo_percentual_ajuste),
          financial_cents: Math.round((tabela * num(l.prazo_percentual_ajuste)) / 100),
        }
      : {}),
    ...(l.ajuste_em ? { order_adjust_mode: l.ajuste_em, order_discount_value_cents: num(l.desconto_valor_cents ?? 0), order_surcharge_value_cents: num(l.acrescimo_valor_cents ?? 0) } : {}),
    ...(l.posicao_operacional != null ? { posicao_operacional: l.posicao_operacional } : {}),
    ...(l.criticas_erp != null ? { criticas_erp: l.criticas_erp } : {}),
    ...(l.itens_cortados_erp != null ? { itens_cortados_erp: l.itens_cortados_erp } : {}),
    ...(l.v_icms_st_cents != null ? { v_icms_st_cents: num(l.v_icms_st_cents) } : {}),
    ...(l.v_ipi_cents != null ? { v_ipi_cents: num(l.v_ipi_cents) } : {}),
    ...(l.v_desconto_suframa_cents != null ? { v_desconto_suframa_cents: num(l.v_desconto_suframa_cents) } : {}),
    ...(l.impostos_origem != null ? { impostos_origem: l.impostos_origem } : {}),
  };
}

export function paraFaturamento(l: LinhaPedido, notas: LinhaNotaFaturamento[], devolucoes: LinhaNotaDevolucao[]): FaturamentoDoPedido {
  const faturado = num(l.faturado_cents ?? 0);
  const devolvido = num(l.devolvido_cents ?? 0);
  return {
    faturado_cents: faturado,
    devolvido_cents: devolvido,
    devolucao: situacaoDevolucao(faturado, devolvido),
    notas: notas.map((n) => ({
      numero: n.nota_numero,
      serie: n.nota_serie,
      faturado_em: n.faturado_em,
      parcial: n.parcial,
      total_cents: n.nota_total_cents === null ? null : num(n.nota_total_cents),
      unidades: qtd(n.unidades),
      chave_acesso: n.nota_chave_acesso ?? null,
    })),
    devolucoes: devolucoes.map((d) => ({ numero: d.nota_numero, serie: d.nota_serie, emitida_em: d.emitida_em, total_cents: num(d.total_cents) })),
  };
}

export function aprovacaoDoPedido(l: LinhaPedido, perfil: string, parametros: Readonly<Record<string, unknown>>, aprovacoes?: readonly AprovacaoMotivo[]): AprovacaoDoPedido | null {
  if (!l.nivel_aprovacao) return null;
  const pendentes = (aprovacoes ?? []).filter((a) => a.estado === 'pendente');
  const nivel = pendentes.length > 0 ? (maiorNivel(pendentes.map((a) => a.nivel)) ?? l.nivel_aprovacao) : l.nivel_aprovacao;
  const decidiveis = pendentes.filter((a) => quemDecide(perfil, a.nivel).pode);
  const q = quemDecide(perfil, nivel);
  return {
    nivel,
    motivos: (pendentes.length > 0 ? pendentes.map((a) => a.motivo) : (l.motivos_aprovacao ?? [])) as AprovacaoDoPedido['motivos'],
    desconto_efetivo_pct: Math.max(0, descontoParaAlcada(l)),
    limite_vendedor_pct: politicaDosParametros({ ...parametros }).seller_pct,
    pode_decidir: l.status === 'pending_approval' && (pendentes.length > 0 ? decidiveis.length > 0 : q.pode),
    acima_do_nivel: pendentes.length > 0 ? decidiveis.some((a) => quemDecide(perfil, a.nivel).acima_do_nivel) : q.acima_do_nivel,
  };
}

export function paraItem(i: LinhaItem): OrderItem {
  return {
    id: i.id,
    product_id: i.produto_id,
    erp_code: i.produto_sku ?? '',
    description: i.produto_nome ?? '',
    quantity: qtd(i.quantidade),
    // preço de TABELA por unidade (o PDF e a tela calculam o líquido pelo total do item)
    unit_price_cents: num(i.preco_tabela_cents),
    discount_pct: num(i.desconto_pct),
    total_cents: num(i.total_cents),
    ...(i.quantidade_faturada === undefined || i.quantidade_faturada === null ? {} : { quantity_invoiced: qtd(i.quantidade_faturada) }),
    ...(i.quantidade_base === undefined || i.quantidade_base === null ? {} : { quantity_base: qtd(i.quantidade_base), base_quantity: qtd(i.quantidade_base) }),
    ...(i.unidade ? { unit: i.unidade, factor: qtd(i.fator ?? 1), unit_label: rotuloMedida(i.unidade, qtd(i.fator ?? 1)) } : {}),
    ...(i.acrescimo_pct !== undefined && i.acrescimo_pct !== null && num(i.acrescimo_pct) > 0 ? { surcharge_pct: num(i.acrescimo_pct) } : {}),
    ...(i.ajuste_em ? { adjust_mode: i.ajuste_em, unit_discount_cents: num(i.desconto_unitario_cents ?? 0), unit_surcharge_cents: num(i.acrescimo_unitario_cents ?? 0) } : {}),
    ...(i.aplicacao ? { application: i.aplicacao } : {}),
    ...(i.marca ? { brand: i.marca } : {}),
    ...(i.v_icms_st_cents != null ? { v_icms_st_cents: num(i.v_icms_st_cents) } : {}),
    ...(i.v_ipi_cents != null ? { v_ipi_cents: num(i.v_ipi_cents) } : {}),
    ...(i.v_desconto_suframa_cents != null ? { v_desconto_suframa_cents: num(i.v_desconto_suframa_cents) } : {}),
  };
}

export function paraHistorico(eventos: LinhaEvento[]): OrderDetail['history'] {
  return eventos.map((e) => ({
    at: e.ocorrido_em,
    status: e.para,
    by: e.autor_nome ?? '',
    note: [e.motivo ?? '', e.acima_do_nivel ? 'Decidido pelo gerente no nível do supervisor.' : ''].filter(Boolean).join(' '),
  }));
}

export function paraDetalhe(
  l: LinhaPedido,
  itens: LinhaItem[],
  eventos: LinhaEvento[],
  perfil: string,
  parametros: Readonly<Record<string, unknown>>,
  faturamento?: { notas: LinhaNotaFaturamento[]; devolucoes: LinhaNotaDevolucao[] },
  aprovacoes?: readonly AprovacaoMotivo[],
): OrderDetail {
  return {
    ...paraOrder(l, parametros, perfil, aprovacoes),
    items: itens.map(paraItem),
    history: paraHistorico(eventos),
    cliente: l.cliente_resumo,
    aprovacao: aprovacaoDoPedido(l, perfil, parametros, aprovacoes),
    ...(faturamento ? { faturamento: paraFaturamento(l, faturamento.notas, faturamento.devolucoes) } : {}),
  };
}
