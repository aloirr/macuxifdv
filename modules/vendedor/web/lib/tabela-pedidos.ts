/**
 * Tabela de Pedidos do BKO em paridade com RN-PED-10 do ERP (T-0224 Item 9):
 * 18 colunas na ordem oficial:
 * Filial | Número | Data | Cód. cliente | Cliente | Cód. vendedor | Vendedor |
 * Vlr. tabela | Financ. % | Financ. R$ | Desc. % | Desc. R$ | Acrésc. % | Acrésc. R$ |
 * Total | Condição | Situação | Ações ▾
 * Funções puras sobre `Order`; o visual está em `components/orders/tabela-pedidos.tsx`.
 */
import { ROTULO_MOTIVO_APROVACAO, type DecisaoAprovador, type MotivoAprovacao, type Order } from '../../contracts';

/** 12 -> "12%"; 8,8 -> "8,8%" (usado em `motivoDoPedido`). */
const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export const SEM_VALOR = '—';

export function textoOuTraco(v: string | null | undefined): string {
  return v && v.trim() ? v.trim() : SEM_VALOR;
}

export interface ColunaPedido {
  id: string;
  titulo: string;
  /** 2ª linha do cabeçalho: unidade da coluna (não repetida na célula, padrão RN-PED-10 do ERP). */
  unidade?: '%' | 'R$';
  /** fixa na borda quando a tabela rola na horizontal (Filial, Número e Cliente à esquerda; Situação e Ações à direita). */
  fixa?: 'esquerda' | 'direita';
  numero?: boolean;
  /** largura em px */
  largura: number;
  /** prioridade baixa (opcional em larguras reduzidas). */
  baixa?: boolean;
}

/** T-0224 Item 9: as 18 colunas oficiais em paridade com RN-PED-10 do ERP. */
export const COLUNAS_DA_TABELA: readonly ColunaPedido[] = [
  { id: 'filial', titulo: 'Filial', fixa: 'esquerda', largura: 104 },
  { id: 'numero', titulo: 'Número', fixa: 'esquerda', largura: 84 },
  { id: 'data', titulo: 'Data', largura: 92 },
  { id: 'cod_cliente', titulo: 'Cód. cliente', largura: 96 },
  { id: 'cliente', titulo: 'Cliente', fixa: 'esquerda', largura: 168 },
  { id: 'cod_vendedor', titulo: 'Cód. vendedor', largura: 104 },
  { id: 'vendedor', titulo: 'Vendedor', largura: 124 },
  { id: 'valor_tabela', titulo: 'Vlr. tabela', unidade: 'R$', numero: true, largura: 104 },
  { id: 'financ_pct', titulo: 'Financ.', unidade: '%', numero: true, largura: 76 },
  { id: 'financ_valor', titulo: 'Financ.', unidade: 'R$', numero: true, largura: 88 },
  { id: 'desc_pct', titulo: 'Desc.', unidade: '%', numero: true, largura: 72 },
  { id: 'desc_valor', titulo: 'Desc.', unidade: 'R$', numero: true, largura: 88 },
  { id: 'acresc_pct', titulo: 'Acrésc.', unidade: '%', numero: true, largura: 76 },
  { id: 'acresc_valor', titulo: 'Acrésc.', unidade: 'R$', numero: true, largura: 88 },
  { id: 'total', titulo: 'Total', unidade: 'R$', numero: true, largura: 108 },
  { id: 'condicao', titulo: 'Condição', largura: 136 },
  { id: 'situacao', titulo: 'Situação', fixa: 'direita', largura: 152 },
  { id: 'acoes', titulo: 'Ações', fixa: 'direita', largura: 110 },
];

/**
 * T-0224 Item 9 + regra "Botão Ações em toda tabela com ação": toda linha tem ao menos "Ver detalhes" no menu "Ações ▾",
 * mantendo as 18 colunas consistentes em qualquer filtro.
 */
export function colunasVisiveis(_pedidos?: readonly Pick<Order, 'status' | 'pode_decidir'>[]): readonly ColunaPedido[] {
  return COLUNAS_DA_TABELA;
}

/** Formata centavos sem prefixo "R$" (a unidade vai no cabeçalho); zero/ausente vira "—" salvo quando `sempreMostrar`. */
export function formatarCentavosCelula(centavos: number | null | undefined, opcoes: { sinal?: boolean; sempreMostrar?: boolean } = {}): string {
  if (centavos == null || !Number.isFinite(centavos)) return SEM_VALOR;
  if (centavos === 0 && !opcoes.sempreMostrar) return SEM_VALOR;
  const abs = Math.abs(centavos) / 100;
  const texto = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (opcoes.sinal && centavos !== 0) return centavos > 0 ? `+${texto}` : `-${texto}`;
  return texto;
}

/** Formata percentual sem sufixo "%" (a unidade vai no cabeçalho); zero/ausente vira "—". */
export function formatarPctCelula(valor: number | null | undefined, opcoes: { sinal?: boolean } = {}): string {
  if (valor == null || !Number.isFinite(valor) || Math.abs(valor) < 0.005) return SEM_VALOR;
  const abs = Math.abs(valor);
  const texto = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (opcoes.sinal) return valor > 0 ? `+${texto}` : `-${texto}`;
  return texto;
}

export interface ValoresFinanceirosLinha {
  valorTabelaCents: number;
  financPct: number | null;
  financCents: number;
  descPct: number;
  descCents: number;
  acrescPct: number;
  acrescCents: number;
  totalCents: number;
}

/**
 * RN-PED-10 (paridade ERP): decompõe os 8 campos numéricos do pedido respeitando
 * `Vlr. tabela + Financ. R$ − Desc. R$ + Acrésc. R$ = Total`.
 */
export function valoresFinanceirosDoPedido(o: Pick<Order, 'subtotal_cents' | 'total_cents' | 'discount_pct' | 'discount_cents' | 'effective_discount_pct' | 'surcharge_pct' | 'order_discount_value_cents' | 'order_surcharge_value_cents' | 'prazo_percentual_ajuste' | 'financial_cents'>): ValoresFinanceirosLinha {
  const valorTabelaCents = o.subtotal_cents;
  const totalCents = o.total_cents;
  const financPct = o.prazo_percentual_ajuste != null && o.prazo_percentual_ajuste !== 0 ? o.prazo_percentual_ajuste : null;
  const financCents = o.financial_cents ?? (financPct !== null ? Math.round((valorTabelaCents * financPct) / 100) : 0);
  const baseAposFinanc = valorTabelaCents + financCents;
  const saldoLiquido = totalCents - baseAposFinanc;
  const descCents = o.order_discount_value_cents != null && o.order_discount_value_cents > 0
    ? o.order_discount_value_cents
    : saldoLiquido < 0
      ? Math.abs(saldoLiquido)
      : financCents === 0 && o.discount_cents > 0
        ? o.discount_cents
        : 0;
  const acrescCents = o.order_surcharge_value_cents != null && o.order_surcharge_value_cents > 0
    ? o.order_surcharge_value_cents
    : saldoLiquido > 0
      ? saldoLiquido
      : 0;
  const descPct = descCents > 0
    ? (o.discount_pct > 0
        ? o.discount_pct
        : o.effective_discount_pct != null && o.effective_discount_pct > 0
          ? o.effective_discount_pct
          : baseAposFinanc > 0
            ? Math.round((descCents / baseAposFinanc) * 10000) / 100
            : 0)
    : 0;
  const acrescPct = acrescCents > 0
    ? (o.surcharge_pct != null && o.surcharge_pct > 0
        ? o.surcharge_pct
        : o.effective_discount_pct != null && o.effective_discount_pct < 0
          ? Math.abs(o.effective_discount_pct)
          : baseAposFinanc > 0
            ? Math.round((acrescCents / baseAposFinanc) * 10000) / 100
            : 0)
    : 0;
  return { valorTabelaCents, financPct, financCents, descPct, descCents, acrescPct, acrescCents, totalCents };
}

/** Rótulo enxuto da condição de pagamento (forma + prazo ou legado `payment_terms`). */
export function condicaoDoPedido(o: Pick<Order, 'forma_pagamento_nome' | 'prazo_descricao' | 'payment_terms'>): string {
  const forma = o.forma_pagamento_nome?.trim() ?? '';
  const prazo = o.prazo_descricao?.trim() ?? '';
  if (forma && prazo) return `${forma} ${prazo}`;
  if (forma) return forma;
  if (prazo) return prazo;
  return textoOuTraco(o.payment_terms);
}

export interface AcaoDoPendente {
  id: 'aprovar' | 'rejeitar' | 'devolver';
  rotulo: string;
  /** decisão do contrato; a rota e o corpo vêm de `ROTA_DA_DECISAO` e `corpoDaDecisao` */
  decisao: DecisaoAprovador;
}

/**
 * Motivo curto da aprovação: "Crédito", "Desconto 12%"; vazio = traço.
 */
export function motivoDoPedido(o: Pick<Order, 'approval_reasons' | 'effective_discount_pct' | 'aprovacoes'>): string {
  const nome = (m: MotivoAprovacao) => (m === 'desconto' && o.effective_discount_pct && o.effective_discount_pct > 0 ? `Desconto ${pct(o.effective_discount_pct)}` : ROTULO_MOTIVO_APROVACAO[m]);
  const motivos = o.aprovacoes && o.aprovacoes.length > 0 ? o.aprovacoes.map((a) => a.motivo) : (o.approval_reasons ?? []);
  return motivos.length > 0 ? motivos.map(nome).join(', ') : SEM_VALOR;
}

/** P6 A (T-0184): "Rejeitar" encerra o pedido como `cancelled` (decisão `recusar`); "Devolver ao vendedor" leva a `rejected` (decisão `devolver`). */
export const ACOES_DO_PENDENTE: readonly AcaoDoPendente[] = [
  { id: 'aprovar', rotulo: 'Aprovar', decisao: 'aprovar' },
  { id: 'rejeitar', rotulo: 'Rejeitar', decisao: 'recusar' },
  { id: 'devolver', rotulo: 'Devolver ao vendedor', decisao: 'devolver' },
];

/** Ações de decisão da linha: só no pedido aguardando aprovação e só para quem decide o nível (`pode_decidir`, API). Demais = vazio. */
export function acoesDoPedido(o: Pick<Order, 'status' | 'pode_decidir'>): readonly AcaoDoPendente[] {
  return o.status !== 'pending_approval' || o.pode_decidir === false ? [] : ACOES_DO_PENDENTE;
}
