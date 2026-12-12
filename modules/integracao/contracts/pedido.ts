/**
 * Devolução de pedido ao ERP e retorno do ERP (RF-INT-02/04, RN-INT-08).
 * Hub → Conector: `GET /integracao/v1/pedidos/pendentes` (só pedidos `aprovado`).
 * Conector → Hub: `POST /integracao/v1/pedidos/{pedido_uuid}/retorno`.
 */
import { z } from 'zod';
import {
  FatorDecimalSchema,
  QuantidadeDecimalSchema,
  QuantidadePositivaSchema,
  STATUS_RETORNO_ESTORNO_FATURAMENTO,
} from '@macuxi/platform-sdk';
import { CentavosNaoNegativos, DataHoraUtc, ExternalId, PercentualAjuste, Texto, TextoOpcional, Uuid, VERSAO_CONTRATO } from './base';

export const ESTADOS_PEDIDO_ERP = ['pendente', 'enviado', 'integrado', 'rejeitado_erp', 'faturado_parcial', 'faturado_total', 'cancelado'] as const;
export const EstadoPedidoErp = z.enum(ESTADOS_PEDIDO_ERP);
export type EstadoPedidoErp = z.infer<typeof EstadoPedidoErp>;

const PercentualOpcional = z.number().min(0).max(100).nullish();

export const ItemPedidoErp = z.object({
  sequencia: z.number().int().positive(),
  produto_external_id: ExternalId,
  /** SEMPRE na unidade base (ADR 0016): `quantidade = quantidade_venda x fator` quando a venda é por embalagem; até 4 casas (ADR 0076). */
  quantidade: QuantidadeDecimalSchema,
  preco_unitario_cents: CentavosNaoNegativos,
  desconto_cents: CentavosNaoNegativos.default(0),
  total_cents: CentavosNaoNegativos,
  // ---- ADR 0016 (opcionais; o Conector 1.2.x ignora): medida de venda, desconto/acréscimo
  /** Sigla da medida vendida (RN-CORE-19), ex.: CX. */
  unidade: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}$/).nullish(),
  /** Unidades base de uma unidade vendida (1 na medida da unidade); até 4 casas, nunca fracionário junto com a quantidade (ADR 0076). */
  fator: FatorDecimalSchema.nullish(),
  /** Quantidade na medida vendida. */
  quantidade_venda: QuantidadeDecimalSchema.nullish(),
  preco_tabela_cents: CentavosNaoNegativos.nullish(),
  preco_unitario_venda_cents: CentavosNaoNegativos.nullish(),
  desconto_pct: PercentualOpcional,
  acrescimo_pct: PercentualOpcional,
  acrescimo_cents: CentavosNaoNegativos.nullish(),
  /** T-0084 (RN-VEN-19; aditivo na v1): retrato da aplicação do produto no pedido (vendedor.pedido_item.aplicacao); nulo/ausente = sem aplicação. O Conector que não o mapeia ignora. */
  aplicacao: TextoOpcional(1000),
});
export type ItemPedidoErp = z.infer<typeof ItemPedidoErp>;

/** Transportadora do frete FOB (ADR 0016, emenda 1; formato do doc 06). Cadastrada leva o retrato do aceite; digitada exige nome e CNPJ. */
export const TransportadoraPedido = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('cadastrada'),
    id: Uuid,
    external_id: z.string().nullish(),
    nome: Texto(120),
    cnpj: z.string().trim().regex(/^\d{14}$/, 'CNPJ deve ter 14 dígitos').nullish(),
    telefone: TextoOpcional(30),
  }),
  z.object({
    tipo: z.literal('digitada'),
    nome: Texto(120),
    cnpj: z.string().trim().regex(/^\d{14}$/, 'CNPJ deve ter 14 dígitos'),
    telefone: TextoOpcional(30),
  }),
]);
export type TransportadoraPedido = z.infer<typeof TransportadoraPedido>;

/** CIF = a empresa paga (sem transportadora); FOB = o cliente paga, transportadora obrigatória. Sem valor de frete (RN-VEN-16). */
export const FreteErp = z.discriminatedUnion('modalidade', [
  z.object({ modalidade: z.literal('CIF') }),
  z.object({ modalidade: z.literal('FOB'), transportadora: TransportadoraPedido }),
]);
export type FreteErp = z.infer<typeof FreteErp>;

export const EnderecoEntregaErp = z.object({
  external_id: z.string().nullish(),
  logradouro: Texto(160),
  numero: TextoOpcional(20),
  complemento: TextoOpcional(80),
  bairro: TextoOpcional(80),
  cidade: Texto(80),
  uf: z.string().trim().length(2).toUpperCase(),
  cep: TextoOpcional(9),
  /** O endereço principal do cadastro do cliente; o ERP já o assume, então não exige Conector novo. */
  principal: z.boolean().nullish(),
  /**
   * T-0141 (RN-VEN-17, aditivo no v1): `editado` = o vendedor digitou o endereço só para este pedido (`external_id` nulo);
   * `erp` ou ausente = endereço do cadastro. Regra do SQL do Conector: `external_id` nulo = usar os campos de texto
   * (vale também no Conector 1.3.x, que ignora `origem`).
   */
  origem: z.enum(['erp', 'editado']).nullish(),
});
export type EnderecoEntregaErp = z.infer<typeof EnderecoEntregaErp>;

/**
 * T-0089 (RN-VEN-24, aditivo no v1): forma, prazo e prazo médio do pedido novo. Ausente/nulo nos pedidos antigos (o Conector 1.2.x ignora).
 * Os `*_external_id` são as chaves do ERP das linhas do próprio Vendedor (podem faltar quando a forma/prazo não veio do ERP).
 */
export const PagamentoErp = z.object({
  forma_codigo: Texto(20),
  forma_external_id: ExternalId.nullish(),
  prazo_codigo: Texto(20),
  prazo_external_id: ExternalId.nullish(),
  parcelas_dias: z.array(z.number().int().min(0).max(365)).min(1).max(24),
  prazo_medio_dias: z.number().int().min(0).max(365),
  /**
   * RN-INT-15 (aditivo no v1): % do prazo ("% Acres.Fin."), SÓ informação. Os preços do pedido já vão ajustados por ele; o ERP grava
   * as linhas como vêm e NÃO reaplica o percentual (risco de dupla aplicação).
   */
  percentual_ajuste: PercentualAjuste.nullish(),
});
export type PagamentoErp = z.infer<typeof PagamentoErp>;

/**
 * T-0149 (RN-CORE-39, ADR 0040; aditivo no v1): filial de onde sai a entrega (a do cliente no recebimento do pedido). `codigo` é o
 * da filial no Macuxi; `external_id` é a chave dela no ERP (nulo quando a filial não veio do ERP). `padrao: false` faz o Hub exigir
 * o Conector 1.4.0 (o 1.3.x gravaria o pedido na filial padrão do ERP sem avisar); o Conector que não a mapeia ignora o campo.
 */
export const FilialPedidoErp = z.object({
  codigo: Texto(20),
  external_id: z.string().nullish(),
  nome: TextoOpcional(80),
  padrao: z.boolean().nullish(),
});
export type FilialPedidoErp = z.infer<typeof FilialPedidoErp>;

/** Campos opcionais do pedido (ADR 0016), comuns ao que o Vendedor publica e ao que o Conector recebe. */
const CamposPedidoAmpliado = {
  desconto_pct: PercentualOpcional,
  acrescimo_pct: PercentualOpcional,
  acrescimo_total_cents: CentavosNaoNegativos.nullish(),
  frete: FreteErp.nullish(),
  endereco_entrega: EnderecoEntregaErp.nullish(),
  pagamento: PagamentoErp.nullish(),
  filial: FilialPedidoErp.nullish(),
};

/** Pedido aprovado entregue ao Conector; idempotente pelo `pedido_uuid` (RN-INT-08). */
export const PedidoParaErp = z.object({
  versao_contrato: z.literal(VERSAO_CONTRATO),
  pedido_uuid: Uuid,
  cliente_external_id: ExternalId,
  vendedor_external_id: ExternalId,
  /** Código da condição no ERP, já traduzido pelo mapeamento de-para. */
  condicao_pagamento_erp: TextoOpcional(60),
  criado_em: DataHoraUtc,
  aprovado_em: DataHoraUtc,
  observacao: TextoOpcional(500),
  itens: z.array(ItemPedidoErp).min(1, 'pedido sem itens'),
  desconto_total_cents: CentavosNaoNegativos.default(0),
  total_cents: CentavosNaoNegativos,
  /** Quantas vezes já foi entregue ao Conector (reenvio por timeout). */
  tentativa: z.number().int().positive().default(1),
  ...CamposPedidoAmpliado,
});
export type PedidoParaErp = z.infer<typeof PedidoParaErp>;

/**
 * T-0114 (exceção da RN-INT-08; aditivo na v1): cancelamento feito no Macuxi, entregue só ao Conector cadastrado com
 * `aceita_cancelamento`. O Conector executa o cancelamento no ERP e confirma com o retorno `cancelado` de sempre
 * (`POST /pedidos/{pedido_uuid}/retorno`); sem confirmação o Hub reentrega depois do timeout. Idempotente pelo `pedido_uuid`.
 */
export const CancelamentoParaErp = z.object({
  pedido_uuid: Uuid,
  /** Número do pedido no ERP, quando o Conector já o confirmou (`integrado`); nulo se o pedido ainda não foi gravado. */
  numero_erp: TextoOpcional(40),
  /** Motivo digitado no Macuxi (até 500). Sem dado pessoal além do que o vendedor escreveu. */
  motivo: z.string().max(500).nullish(),
  cancelado_em: DataHoraUtc,
  /** Quantas vezes já foi entregue ao Conector (reenvio por timeout). */
  tentativa: z.number().int().positive().default(1),
});
export type CancelamentoParaErp = z.infer<typeof CancelamentoParaErp>;

export const PedidosPendentes = z.object({
  pedidos: z.array(PedidoParaErp),
  /** T-0114 (aditivo): ausente para quem não aceita cancelamento e para Conector antigo, que ignora o campo. */
  cancelamentos: z.array(CancelamentoParaErp).optional(),
});
export type PedidosPendentes = z.infer<typeof PedidosPendentes>;

/** Estados que o ERP pode informar (`pendente` e `enviado` são do Hub). `cancelado` vem só do ERP; o Macuxi nunca escreve cancelamento no ERP (RN-INT-08). `motivo` é opcional nele. */
export const StatusRetornoErp = z.enum(['integrado', 'rejeitado_erp', 'faturado_parcial', 'faturado_total', 'cancelado']);
export type StatusRetornoErp = z.infer<typeof StatusRetornoErp>;

/**
 * Item faturado NESTA nota (RN-INT-08; pedido do engenheiro na T-0009/T-0011). A `sequencia` é a do `PedidoParaErp.itens`:
 * o Hub resolve o `produto_id` interno por ela (o Conector só conhece o `external_id` do produto no ERP). O que foi faturado
 * antes não se repete: o consumidor soma os retornos. `valor_cents` é o valor faturado do item (centavos inteiros).
 * `produto_external_id` e `valor_cents` são OBRIGATÓRIOS (decisão do Alexandre, T-0023): o item leva produto e valor em centavos.
 */
export const ItemFaturado = z.object({
  sequencia: z.number().int().positive(),
  /**
   * Obrigatório. É o "produto_id" da decisão do Alexandre, na chave do ERP (`external_id` do produto): o Hub resolve o
   * `produto_id` interno pela `sequencia` do pedido enviado e confere pelo `external_id`.
   */
  produto_external_id: ExternalId,
  quantidade: QuantidadePositivaSchema,
  /** Obrigatório: valor faturado do item nesta nota, em centavos inteiros. */
  valor_cents: CentavosNaoNegativos,
});
export type ItemFaturado = z.infer<typeof ItemFaturado>;

export const NotaRetorno = z.object({
  numero: Texto(40),
  serie: TextoOpcional(10),
  emitida_em: DataHoraUtc,
  total_cents: CentavosNaoNegativos,
  /** Chave de acesso da NF-e (44 posições, CNPJ numérico ou alfanumérico conforme NT 2025.001). Opcional e nula quando o ERP não a tem; campo novo compatível com `v1` (RN-INT-08, RN-INT-09). Sai no evento `integracao.pedido.retorno_erp@1`, dentro de `nota`. */
  chave_acesso: z.string().trim().regex(/^\d{6}[A-Z0-9]{12}\d{26}$/, 'Use 44 dígitos ou a chave de 44 posições com CNPJ alfanumérico.').nullish(),
});
export type NotaRetorno = z.infer<typeof NotaRetorno>;

/**
 * T-0114 (aditivo na v1): estado que SÓ existe no corpo do retorno do Conector, nunca como estado do pedido nem no evento
 * `integracao.pedido.retorno_erp@1`. Diz que o ERP recusou o cancelamento pedido pelo Hub (`motivo` obrigatório, texto do ERP sem
 * dado pessoal). Conector antigo não o envia e segue válido; o pedido continua como estava e o monitor do BKO alerta.
 */
export const STATUS_CANCELAMENTO_RECUSADO = 'cancelamento_recusado' as const;
/** Benchmark Mercos (0134, aditivo na v1): estorno reversível de uma NF específica cancelada no ERP. */
export { STATUS_RETORNO_ESTORNO_FATURAMENTO } from '@macuxi/platform-sdk';
export const StatusRetornoRecebido = z.enum([
  ...StatusRetornoErp.options,
  STATUS_CANCELAMENTO_RECUSADO,
  STATUS_RETORNO_ESTORNO_FATURAMENTO,
]);
export type StatusRetornoRecebido = z.infer<typeof StatusRetornoRecebido>;

/**
 * T-0242 (aditivo e retrocompatível na v1): estágio operacional detalhado do pedido no ERP, críticas estruturadas
 * (info/aviso/erro) e cortes de itens. Payloads antigos que enviam apenas `status` seguem 100% válidos.
 */
export const POSICOES_OPERACIONAIS_PEDIDO = [
  'pendente',
  'bloqueado_credito',
  'bloqueado_comercial',
  'liberado',
  'em_separacao',
  'faturado_parcial',
  'faturado',
  'cancelado',
] as const;
export const PosicaoOperacionalPedido = z.enum(POSICOES_OPERACIONAIS_PEDIDO);
export type PosicaoOperacionalPedido = z.infer<typeof PosicaoOperacionalPedido>;

export const SEVERIDADES_CRITICA_PEDIDO = ['info', 'aviso', 'erro'] as const;
export const SeveridadeCriticaPedido = z.enum(SEVERIDADES_CRITICA_PEDIDO);
export type SeveridadeCriticaPedido = z.infer<typeof SeveridadeCriticaPedido>;

export const CriticaRetornoPedido = z.object({
  codigo: Texto(60),
  severidade: SeveridadeCriticaPedido,
  mensagem: Texto(300),
  sequencia_item: z.number().int().positive().optional(),
  registrado_em: DataHoraUtc,
});
export type CriticaRetornoPedido = z.infer<typeof CriticaRetornoPedido>;

export const ItemCortadoRetornoPedido = z.object({
  sequencia: z.number().int().positive(),
  produto_external_id: ExternalId,
  quantidade_pedida: QuantidadePositivaSchema,
  quantidade_atendida: z.number().finite('quantidade_atendida deve ser um número finito').nonnegative('quantidade_atendida não pode ser negativa'),
  quantidade_cortada: QuantidadePositivaSchema,
  motivo: Texto(300),
});
export type ItemCortadoRetornoPedido = z.infer<typeof ItemCortadoRetornoPedido>;

const ItemEstornoNotaHub = z.object({
  sequencia: z.number().int().positive(),
  produto_external_id: ExternalId,
  quantidade: QuantidadePositivaSchema,
  valor_cents: CentavosNaoNegativos,
});

export const EstornoNotaHub = z.object({
  numero_nf: Texto(40),
  serie_nf: TextoOpcional(20),
  cancelada_em: DataHoraUtc.optional(),
  motivo: TextoOpcional(300),
  itens: z.array(ItemEstornoNotaHub).min(1).optional(),
});
export type EstornoNotaHub = z.infer<typeof EstornoNotaHub>;

const RetornoErpBase = z.object({
  versao_contrato: z.literal(VERSAO_CONTRATO),
  pedido_uuid: Uuid,
  status: StatusRetornoRecebido,
  numero_erp: TextoOpcional(40),
  motivo: TextoOpcional(300),
  nota: NotaRetorno.nullish(),
  /** Benchmark Mercos (0134, aditivo no v1): identificação da NF a estornar quando `status = faturamento_estornado`. */
  estorno_nota: EstornoNotaHub.nullish(),
  /** Itens faturados nesta nota; só em `faturado_parcial`/`faturado_total`. Campo novo opcional: continua `v1` (RN-INT-09). */
  itens_faturados: z.array(ItemFaturado).min(1, 'itens_faturados não pode ser uma lista vazia').nullish(),
  /** T-0242 (aditivo no v1): estágio operacional do pedido no ERP; ausente = não altera. */
  posicao_operacional: PosicaoOperacionalPedido.nullish(),
  /** T-0242 (aditivo no v1): críticas estruturadas do ERP (até 100 itens); ausente = não altera. */
  criticas: z.array(CriticaRetornoPedido).max(100, 'criticas aceita até 100 itens').nullish(),
  /** T-0242 (aditivo no v1): itens cortados total ou parcialmente no ERP (até 500 itens); ausente = não altera. */
  itens_cortados: z.array(ItemCortadoRetornoPedido).max(500, 'itens_cortados aceita até 500 itens').nullish(),
  ocorrido_em: DataHoraUtc,
});

export const RetornoErp = RetornoErpBase.superRefine((r, ctx) => {
  const falta = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if ((r.status === 'integrado' || r.status === 'faturado_parcial' || r.status === 'faturado_total') && !r.numero_erp) {
    falta('numero_erp', 'informe o número do pedido no ERP');
  }
  if (r.status === 'rejeitado_erp' && !r.motivo) falta('motivo', 'informe o motivo da rejeição');
  if (r.status === STATUS_CANCELAMENTO_RECUSADO && !r.motivo) falta('motivo', 'informe o motivo da recusa do cancelamento (texto do ERP)');
  if ((r.status === 'faturado_parcial' || r.status === 'faturado_total') && !r.nota) falta('nota', 'informe a nota fiscal do faturamento');
  if (r.status === STATUS_RETORNO_ESTORNO_FATURAMENTO && !r.estorno_nota && !r.nota?.numero) {
    falta('estorno_nota', 'informe estorno_nota (numero_nf) ou nota para estornar o faturamento');
  }
  if (r.itens_faturados && r.status !== 'faturado_parcial' && r.status !== 'faturado_total') {
    falta('itens_faturados', 'itens_faturados só vale em retorno faturado_parcial ou faturado_total');
  }
});
export type RetornoErp = z.infer<typeof RetornoErp>;

/** Retorno que muda o estado do pedido (todos menos `cancelamento_recusado` e `faturamento_estornado`): é o que `aplicarRetornoPedido` e o evento `retorno_erp@1` conhecem. */
export type RetornoDeStatus = Omit<RetornoErp, 'status'> & { status: StatusRetornoErp };
export type RetornoCancelamentoRecusado = Omit<RetornoErp, 'status'> & { status: typeof STATUS_CANCELAMENTO_RECUSADO };
export type RetornoEstornoFaturamento = Omit<RetornoErp, 'status'> & { status: typeof STATUS_RETORNO_ESTORNO_FATURAMENTO };
export const ehCancelamentoRecusado = (r: RetornoErp): r is RetornoCancelamentoRecusado => r.status === STATUS_CANCELAMENTO_RECUSADO;
export const ehEstornoFaturamento = (r: RetornoErp): r is RetornoEstornoFaturamento => r.status === STATUS_RETORNO_ESTORNO_FATURAMENTO;

/**
 * P-4 (T-0031): item de `itens_faturados` que não bate com o pedido enviado (sequência inexistente, produto divergente, acima
 * do saldo ou sequência repetida no próprio retorno: nesse caso TODAS as linhas da sequência são descartadas — decisão do gerente). O retorno é aceito sem ele e o Hub registra o erro no monitor.
 */
export const CODIGOS_ITEM_DESCARTADO = ['sequencia_inexistente', 'produto_divergente', 'quantidade_acima_do_saldo', 'sequencia_repetida'] as const;
export const ItemFaturadoDescartado = z.object({
  indice: z.number().int().nonnegative(),
  sequencia: z.number().int().positive(),
  produto_external_id: ExternalId,
  quantidade: QuantidadePositivaSchema,
  codigo: z.enum(CODIGOS_ITEM_DESCARTADO),
  codigos: z.array(z.enum(CODIGOS_ITEM_DESCARTADO)).min(1),
  campo: z.string().min(1),
  motivo: z.string().min(1),
});
export type ItemFaturadoDescartado = z.infer<typeof ItemFaturadoDescartado>;

/** Resposta do Hub ao retorno (idempotente: repetir o mesmo retorno não é erro). */
export const RetornoAceito = z.object({
  pedido_uuid: Uuid,
  status: EstadoPedidoErp,
  repetido: z.boolean(),
  /**
   * P-4 (T-0031): itens faturados que ficaram de fora deste retorno (o status valeu). Campo novo opcional (RN-INT-09): o
   * Conector 1.2.0 ignora; versões futuras podem registrar no log local. Ausente ou vazio = todos os itens valeram.
   */
  itens_descartados: z.array(ItemFaturadoDescartado).optional(),
});
export type RetornoAceito = z.infer<typeof RetornoAceito>;

/**
 * Pedido aprovado como o Hub o recebe do Vendedor para entrar na fila de exportação (RN-INT-08, T-0025). É o `PedidoParaErp`
 * antes do de-para: traz o código da condição de pagamento do Macuxi (`condicao_pagamento_codigo`), que o Hub traduz pelo
 * mapeamento (`tipo: condicao_pagamento`) em `condicao_pagamento_erp`. O Vendedor preenche os `*_external_id` (chaves do ERP)
 * porque o Hub não conhece os ids internos do Core. O evento que carrega este payload é pedido ao `modulo-vendedor`.
 */
export const PedidoAprovadoParaFila = z.object({
  pedido_uuid: Uuid,
  cliente_external_id: ExternalId,
  vendedor_external_id: ExternalId,
  condicao_pagamento_codigo: TextoOpcional(60),
  criado_em: DataHoraUtc,
  aprovado_em: DataHoraUtc,
  observacao: TextoOpcional(500),
  itens: z.array(ItemPedidoErp).min(1, 'pedido sem itens'),
  desconto_total_cents: CentavosNaoNegativos.default(0),
  total_cents: CentavosNaoNegativos,
  ...CamposPedidoAmpliado,
});
export type PedidoAprovadoParaFila = z.infer<typeof PedidoAprovadoParaFila>;

/**
 * T-0246 (aditivo na v1): contrato da rota `POST /integracao/v1/pedidos/simular-impostos` para cálculo
 * determinístico por fora (ICMS-ST, IPI e Desconto SUFRAMA ZFM), sempre em centavos inteiros e `bps`.
 */
export const SimularImpostosItemEntrada = z.object({
  sequencia: z.number().int('sequencia deve ser inteira').positive('sequencia deve ser maior que zero'),
  produto_external_id: ExternalId,
  quantidade: QuantidadePositivaSchema,
  preco_unitario_cents: CentavosNaoNegativos,
  desconto_cents: CentavosNaoNegativos.default(0),
  ncm: TextoOpcional(12),
  aliquota_icms_st_bps: z.number().int().min(0).max(100_000).nullish(),
  aliquota_ipi_bps: z.number().int().min(0).max(100_000).nullish(),
  desconto_suframa_bps: z.number().int().min(0).max(10_000).nullish(),
});
export type SimularImpostosItemEntrada = z.infer<typeof SimularImpostosItemEntrada>;

export const SimularImpostosEntrada = z.object({
  cliente_external_id: ExternalId,
  filial_external_id: ExternalId.nullish(),
  uf_destino: z.string().trim().length(2, 'uf_destino deve ter 2 letras').toUpperCase().nullish(),
  suframa_habilitado: z.boolean().default(false),
  itens: z.array(SimularImpostosItemEntrada).min(1, 'informe ao menos um item para simular').max(500, 'itens aceita até 500 linhas'),
});
export type SimularImpostosEntrada = z.infer<typeof SimularImpostosEntrada>;

export const SimularImpostosItemResposta = z.object({
  sequencia: z.number().int().positive(),
  produto_external_id: ExternalId,
  subtotal_cents: CentavosNaoNegativos,
  v_icms_st_cents: CentavosNaoNegativos,
  v_ipi_cents: CentavosNaoNegativos,
  v_desconto_suframa_cents: CentavosNaoNegativos,
  total_com_impostos_cents: CentavosNaoNegativos,
});
export type SimularImpostosItemResposta = z.infer<typeof SimularImpostosItemResposta>;

export const SimularImpostosResposta = z.object({
  origem: z.enum(['local', 'erp_simulacao']),
  subtotal_cents: CentavosNaoNegativos,
  v_icms_st_cents: CentavosNaoNegativos,
  v_ipi_cents: CentavosNaoNegativos,
  v_desconto_suframa_cents: CentavosNaoNegativos,
  total_com_impostos_cents: CentavosNaoNegativos,
  itens: z.array(SimularImpostosItemResposta),
});
export type SimularImpostosResposta = z.infer<typeof SimularImpostosResposta>;
