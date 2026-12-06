/**
 * Schema `vendedor` na nuvem em Drizzle (dono: banco-dados) — espelho TIPADO das tabelas criadas por
 * db/migrations/0007_vendedor_pedido.up.sql, 0009_vendedor_pedido_completo.up.sql (T-0029) e 0013_catalogo_vendedor_prevenda
 * (orçamento, frete CIF/FOB, transportadora, endereço de entrega, unidade/fator, acréscimo e faturamento), 0018 (medida do item),
 * 0020_pedido_ajuste_valor_produto_relacao (ajuste em R$ no pedido e no item, T-0071), 0033_catalogo_aplicacao_referencia
 * (retrato da aplicação no item, T-0084) e 0037_forma_prazo_escalonada (forma_pagamento, prazo_pagamento e o pagamento do
 * pedido, T-0089), 0050_vendedor_pedido_devolucao (devolução do pedido, RN-VEN-37), 0056_core_filial (retrato da filial
 * no pedido, T-0149), 0061_vendedor_reserva_filial (filial derivada no item, RN-VEN-20) e 0088_vendedor_pedido_aprovacao
 * (aprovação por motivo e ciclo do pedido, T-0184), para uso INTERNO do
 * módulo Vendedor (modules/vendedor/api). Nenhum outro módulo importa este arquivo (fronteira: só contracts).
 *
 * A fonte da verdade é o SQL versionado (FKs, índices, CHECKs, RLS e grants ficam lá). Sem FK para outros schemas:
 * cliente_id, vendedor_id, autor_id, produto_id, visita_id, rota_parada_id, tabela_preco_id e decidido_por_id são
 * validados pela API (fronteira de schema; consultas da ADR 0012).
 * Listas fechadas = código do Vendedor: status = ORDER_STATUSES (RN-VEN-30), níveis = NIVEIS_APROVACAO e motivos =
 * MOTIVOS_APROVACAO (domain/aprovacao.ts); os CHECKs do SQL são comparados com elas em db/testes/estatico.test.ts.
 * Dinheiro em centavos: bigint lido como number; no `pg` cru o int8 chega como string (converta no provedor).
 * Número legível: `select vendedor.proximo_numero_pedido()` na transação do receber (contador por tenant, sem buraco).
 */
import { bigint, boolean, date, integer, jsonb, numeric, pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { MOTIVOS_APROVACAO, NIVEIS_APROVACAO } from '../domain/aprovacao';
import type { RetratoFilial } from '../domain/filial-pedido';
import { ORDER_STATUSES } from '../domain/order';

export const vendedor = pgSchema('vendedor');

/** Campos comuns obrigatórios (CLAUDE.md regra 5). */
const comuns = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  tenant_id: uuid('tenant_id').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deleted_at: timestamp('deleted_at', { withTimezone: true }),
  external_id: text('external_id'),
});

/** Tipo do registro (0013, RF-VEN-03): pedido ou orçamento (pré-venda). */
export const TIPOS_PEDIDO = ['pedido', 'orcamento'] as const;
/** Modalidade do frete (0013, RN-VEN-16, R-20261102-105040): CIF = a empresa paga; FOB = o cliente paga (transportadora obrigatória). */
export const MODALIDADES_FRETE = ['CIF', 'FOB'] as const;
/** Modo digitado do ajuste (0020, RN-VEN-02, T-0071): % ou R$ (item: por unidade vendida; pedido: sobre o total dos itens). */
export const MODOS_AJUSTE = ['pct', 'valor'] as const;

/** Origem do retrato (0055, T-0141 C): 'erp' = escolhido de core.cliente_endereco; 'editado' = digitado só no pedido. */
export const ORIGENS_ENDERECO_ENTREGA = ['erp', 'editado'] as const;

/**
 * Retrato do endereço de entrega no aceite (0013, RN-VEN-17; vem de core.cliente_endereco ou, desde a 0055, digitado só no
 * pedido). `origem` ausente = 'erp' (linhas anteriores à T-0141). Editado: id, external_id e a coluna endereco_entrega_id
 * nulos, principal false, UF com 2 letras maiúsculas e CEP com 8 dígitos (CHECKs da 0055; contrato em
 * modules/vendedor/contracts/frete.ts).
 */
export interface EnderecoEntregaPedido {
  id?: string | null;
  external_id?: string | null;
  tipo?: string;
  principal?: boolean;
  origem?: (typeof ORIGENS_ENDERECO_ENTREGA)[number];
  logradouro: string;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string;
  uf: string;
  cep: string | null;
  descricao: string | null;
}

/** Retrato do cliente no aceite do pedido (D-6, T-0029 §3.3): é o que lista, detalhe e PDF mostram. */
export interface ClienteResumoPedido {
  razao_social: string;
  nome_fantasia: string | null;
  documento: string | null;
  endereco: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_erp: string | null;
}

/**
 * Pedido (id = UUID do aparelho). vendedor_id = dono (RN-CORE-21: pedido em nome conta para o vendedor);
 * autor_id = quem digitou (RN-VEN-35). Pull por (tenant_id, vendedor_id, updated_at, id).
 * CHECKs: pending_approval => nivel_aprovacao; rejected => motivo_rejeicao com 3+ caracteres (RN-GES-08);
 * hash_envio = sha256 em hex minúsculo (64); numero único por tenant.
 */
export const pedido = vendedor.table('pedido', {
  ...comuns(),
  cliente_id: uuid('cliente_id').notNull(),
  vendedor_id: uuid('vendedor_id').notNull(),
  autor_id: uuid('autor_id').notNull(),
  status: text('status', { enum: ORDER_STATUSES }).notNull().default('draft'),
  // --- 0116 (T-0214, ADR 0081, RN-CORE-88): fotografia da hierarquia do vendedor, gravada na 1ª recepção e nunca mais mudada ---
  /** Supervisor do vendedor no momento (retrato sem FK: core.usuario é de outro schema). Fora do pull e do push do app. */
  supervisor_id: uuid('supervisor_id'),
  /** Gerente herdado do vendedor no momento (retrato sem FK). Fora do pull e do push do app. */
  gerente_id: uuid('gerente_id'),
  /** Legado (texto livre); a condição do pedido é condicao_pagamento_id + condicao_pagamento_descricao. */
  condicao_pagamento: text('condicao_pagamento'),
  /** 0 a 100, duas casas (numeric chega como string no `pg`). */
  desconto_pct: numeric('desconto_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  total_tabela_cents: bigint('total_tabela_cents', { mode: 'number' }).notNull().default(0),
  total_cents: bigint('total_cents', { mode: 'number' }).notNull().default(0),
  observacao: text('observacao'),
  visita_id: uuid('visita_id'),
  rota_parada_id: uuid('rota_parada_id'),
  criado_no_aparelho_em: timestamp('criado_no_aparelho_em', { withTimezone: true }),
  recebido_em: timestamp('recebido_em', { withTimezone: true }),
  numero_erp: text('numero_erp'),
  motivo_cancelamento: text('motivo_cancelamento'),
  // --- 0009 (T-0029 §10) ---
  /** Legível, único por tenant, gerado só no servidor (vendedor.proximo_numero_pedido()); nulo nos pedidos antigos. */
  numero: text('numero'),
  /** sha256 hex do payload canônico do push (RN-VEN-33: reenvio igual = aceito sem efeito). Fora do pull. */
  hash_envio: text('hash_envio'),
  /** Retrato do cliente (fora do pull). */
  cliente_resumo: jsonb('cliente_resumo').$type<ClienteResumoPedido>(),
  cliente_nome: text('cliente_nome'),
  vendedor_nome: text('vendedor_nome'),
  tabela_preco_id: uuid('tabela_preco_id'),
  /** FK para condicao_pagamento (mesmo schema). */
  condicao_pagamento_id: uuid('condicao_pagamento_id'),
  condicao_pagamento_descricao: text('condicao_pagamento_descricao'),
  nivel_aprovacao: text('nivel_aprovacao', { enum: NIVEIS_APROVACAO }),
  motivos_aprovacao: text('motivos_aprovacao', { enum: MOTIVOS_APROVACAO }).array().notNull().default([]),
  aprovacao_automatica: boolean('aprovacao_automatica').notNull().default(false),
  decidido_por_id: uuid('decidido_por_id'),
  decidido_em: timestamp('decidido_em', { withTimezone: true }),
  motivo_rejeicao: text('motivo_rejeicao'),
  // --- 0013: orçamento (RF-VEN-03, RN-VEN-13/32) ---
  /** 'orcamento' nunca vai a aprovação nem ao ERP: status só draft | queued | received | cancelled. */
  tipo: text('tipo', { enum: TIPOS_PEDIDO }).notNull().default('pedido'),
  /** Último dia válido do orçamento (data civil no fuso do tenant). Só em orçamento. */
  orcamento_validade: date('orcamento_validade'),
  /** No PEDIDO gerado pela conversão: o id do orçamento de origem (FK no schema; um orçamento vira no máximo um pedido). */
  orcamento_id: uuid('orcamento_id'),
  /** No ORÇAMENTO: quando foi convertido em pedido. */
  convertido_em: timestamp('convertido_em', { withTimezone: true }),
  // --- 0013: preço (RN-VEN-02/03) ---
  /** Acréscimo do pedido, 0 a 100; excludente com desconto_pct (CHECK). */
  acrescimo_pct: numeric('acrescimo_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  /** 1 − total dos itens ÷ total pela tabela, em %, SEM o frete; negativo = acréscimo. Calculado pela API. */
  desconto_efetivo_pct: numeric('desconto_efetivo_pct', { precision: 6, scale: 2 }),
  // --- 0013: frete (RN-VEN-16, R-20261102-105040). Sem valor de frete no pedido; total_cents não muda ---
  /** CIF sem transportadora; FOB exige transportadora_id OU digitada (CHECKs). Nulo só em pedido antigo. */
  frete_modalidade: text('frete_modalidade', { enum: MODALIDADES_FRETE }),
  /** Transportadora cadastrada (FK no schema); nula quando CIF ou digitada. */
  transportadora_id: uuid('transportadora_id'),
  /** true = dados digitados pelo vendedor (nome e CNPJ obrigatórios; telefone opcional), gravados só no pedido. */
  transportadora_digitada: boolean('transportadora_digitada').notNull().default(false),
  /** Retrato da cadastrada no aceite, ou o digitado. documento = CNPJ (14 dígitos). */
  transportadora_nome: text('transportadora_nome'),
  transportadora_documento: text('transportadora_documento'),
  transportadora_telefone: text('transportadora_telefone'),
  // --- 0013: endereço de entrega (RN-VEN-17) ---
  /** id de core.cliente_endereco (sem FK: fronteira). */
  endereco_entrega_id: uuid('endereco_entrega_id'),
  endereco_entrega: jsonb('endereco_entrega').$type<EnderecoEntregaPedido>(),
  // --- 0013: marcos do ERP (RN-INT-08) ---
  enviado_erp_em: timestamp('enviado_erp_em', { withTimezone: true }),
  integrado_em: timestamp('integrado_em', { withTimezone: true }),
  faturado_em: timestamp('faturado_em', { withTimezone: true }),
  total_faturado_cents: bigint('total_faturado_cents', { mode: 'number' }).notNull().default(0),
  // --- 0020 (T-0071, RN-VEN-02): ajuste do PEDIDO em R$, sobre o total dos itens ---
  /** R$ do desconto do pedido (digitado ou derivado do %); >= 0, excludente com acrescimo_valor_cents. 0 em pedido antigo. */
  desconto_valor_cents: bigint('desconto_valor_cents', { mode: 'number' }).notNull().default(0),
  /** R$ do acréscimo do pedido; >= 0. Sentido coerente com o %: desconto em R$ exige acrescimo_pct = 0 e vice-versa (CHECK). */
  acrescimo_valor_cents: bigint('acrescimo_valor_cents', { mode: 'number' }).notNull().default(0),
  /** O que o vendedor digitou no ajuste do pedido (Editar/Duplicar reabrem no mesmo modo). */
  ajuste_em: text('ajuste_em', { enum: MODOS_AJUSTE }).notNull().default('pct'),
  // --- 0037 (T-0089, RN-VEN-24/25): forma, prazo e o RETRATO do pagamento no aceite. Os 8 vêm juntos ou nenhum (CHECK
  // pedido_pagamento_completo); nulos no pedido antigo e no do APK antigo (que segue com condicao_pagamento_id). ---
  /** FK composta para forma_pagamento (mesmo schema). */
  forma_pagamento_id: uuid('forma_pagamento_id'),
  /** FK composta para prazo_pagamento (mesmo schema). Que o prazo é da forma é a API que garante (validarPagamento). */
  prazo_pagamento_id: uuid('prazo_pagamento_id'),
  forma_pagamento_codigo: text('forma_pagamento_codigo'),
  forma_pagamento_nome: text('forma_pagamento_nome'),
  /** Código do prazo: também vai no condicao_pagamento_codigo do vendedor.pedido.aprovado@1 (de-para do Hub, §4.3). */
  prazo_codigo: text('prazo_codigo'),
  prazo_descricao: text('prazo_descricao'),
  /** Parcelas em dias (vendedor.parcelas_validas: 1..24 itens, 0..365, sem decrescer). */
  prazo_parcelas_dias: integer('prazo_parcelas_dias').array(),
  /** Prazo médio do prazo no aceite (entre a menor e a maior parcela). */
  prazo_medio_dias: integer('prazo_medio_dias'),
  /**
   * 0082 (RN-VEN-45): RETRATO do % do prazo no pedido, −99,99 a +99,99 (numeric chega como string no `pg`). Nulo no pedido
   * antigo e no do APK anterior à v1.0.14 (= sem ajuste); fora do pedido_pagamento_completo; só com prazo (CHECK).
   */
  prazo_percentual_ajuste: numeric('prazo_percentual_ajuste', { precision: 5, scale: 2 }),
  // --- 0056 (T-0149, RN-CORE-39, ADR 0040): filial do cliente no recebimento (o pedido não escolhe filial) ---
  /** id de core.filial (sem FK: fronteira). Nulo nos pedidos anteriores à 0056. Os dois juntos ou nenhum (pedido_filial_coerente). */
  filial_id: uuid('filial_id'),
  /** Retrato da filial: filial->>'id' = filial_id (CHECK). */
  filial: jsonb('filial').$type<RetratoFilial>(),
  /** 0088 (T-0184): ciclo atual das aprovações (pedidoAprovacao.ciclo), >= 1; cresce a cada reenvio depois de uma devolução. */
  aprovacao_ciclo: integer('aprovacao_ciclo').notNull().default(1),  // --- 0112 (T-0208, ADR 0077 D5): impostos do ERP; o FDV só guarda e mostra (decisão 63 A), nunca soma os itens ---
  /** Total do ICMS-ST do ERP, >= 0 (CHECK). NULL = "não informado" (nunca zero); 0 = o ERP calculou e deu zero. */
  v_icms_st_cents: bigint('v_icms_st_cents', { mode: 'number' }),
  /** Total do IPI do ERP, >= 0 (CHECK); mesma regra do v_icms_st_cents. */
  v_ipi_cents: bigint('v_ipi_cents', { mode: 'number' }),
  // --- 0129 (T-0242): estágio operacional, críticas estruturadas e cortes devolvidos pelo ERP (100% aditivo) ---
  posicao_operacional: text('posicao_operacional', { enum: ['pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'] }),
  criticas_erp: jsonb('criticas_erp').$type<Array<{ codigo: string; severidade: 'info' | 'aviso' | 'erro'; mensagem: string; sequencia_item?: number; registrado_em: string }>>(),
  itens_cortados_erp: jsonb('itens_cortados_erp').$type<Array<{ sequencia: number; produto_external_id: string; quantidade_pedida: number; quantidade_atendida: number; quantidade_cortada: number; motivo: string }>>(),
  // --- 0131 (T-0246): desconto SUFRAMA (ZFM) e origem da simulação fiscal (100% aditivo) ---
  v_desconto_suframa_cents: bigint('v_desconto_suframa_cents', { mode: 'number' }),
  impostos_origem: text('impostos_origem', { enum: ['local', 'erp_simulacao', 'erp_retorno'] }),
});

/**
 * Aprovação por motivo (0088, T-0184 §2): uma linha por (pedido, ciclo, motivo), única por tenant. Só o servidor usa (fora
 * do sync; o app recebe as do ciclo atual no detalhe do pedido). motivo e estado: CHECKs pedido_aprovacao_motivo_valido
 * (MOTIVOS_APROVACAO com inadimplencia) e pedido_aprovacao_estado_valido; decidida_em nula se, e só se, pendente.
 * decidida_por = usuário do Core (sem FK: fronteira). Sem delete pelo app.
 */
export const pedidoAprovacao = vendedor.table('pedido_aprovacao', {
  ...comuns(),
  /** FK composta para pedido (mesmo schema). */
  pedido_id: uuid('pedido_id').notNull(),
  ciclo: integer('ciclo').notNull().default(1),
  motivo: text('motivo').notNull(),
  nivel: text('nivel', { enum: NIVEIS_APROVACAO }).notNull(),
  estado: text('estado').notNull().default('pendente'),
  texto_pendencia: text('texto_pendencia').notNull().default(''),
  decidida_por: uuid('decidida_por'),
  decidida_em: timestamp('decidida_em', { withTimezone: true }),
  /** Até 500 caracteres. */
  texto_decisao: text('texto_decisao'),
});

/**
 * Item do pedido; sequencia única por pedido (desenho T-0011 §3). quantidade > 0. 0104 (ADR 0076): quantidades numeric(14,4)
 * e fator numeric(9,4), fracionários; mode 'number' (o `pg` entrega numeric como string e o Drizzle converte).
 */
export const pedidoItem = vendedor.table('pedido_item', {
  ...comuns(),
  pedido_id: uuid('pedido_id').notNull(),
  sequencia: integer('sequencia').notNull(),
  produto_id: uuid('produto_id').notNull(),
  quantidade: numeric('quantidade', { precision: 14, scale: 4, mode: 'number' }).notNull(),
  preco_tabela_cents: bigint('preco_tabela_cents', { mode: 'number' }).notNull(),
  preco_unitario_cents: bigint('preco_unitario_cents', { mode: 'number' }).notNull(),
  desconto_pct: numeric('desconto_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  total_cents: bigint('total_cents', { mode: 'number' }).notNull(),
  // retrato do produto no aceite (D-6)
  produto_sku: text('produto_sku'),
  produto_nome: text('produto_nome'),
  unidade: text('unidade'),
  // --- 0013 (RN-VEN-15, RN-VEN-02, RN-VEN-11, RN-INT-08) ---
  /** Unidades base na unidade vendida (UN = 1, "CX c/ 12" = 12). */
  fator: numeric('fator', { precision: 9, scale: 4, mode: 'number' }).notNull().default(1),
  /** round(quantidade x fator, 4), preenchida pelo GATILHO: nunca grave (o valor enviado é sobrescrito). */
  quantidade_base: numeric('quantidade_base', { precision: 14, scale: 4, mode: 'number' }).notNull().default(0),
  /** Acréscimo do item, 0 a 100; excludente com desconto_pct (CHECK). */
  acrescimo_pct: numeric('acrescimo_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  /** Retrato do preço mínimo do item na unidade vendida (RN-VEN-11). */
  preco_minimo_cents: bigint('preco_minimo_cents', { mode: 'number' }),
  /** Soma faturada pelo ERP, na mesma unidade do item; 0 a quantidade. */
  quantidade_faturada: numeric('quantidade_faturada', { precision: 14, scale: 4, mode: 'number' }).notNull().default(0),
  // --- 0018 (RN-VEN-15, T-0063; espelho na T-0070): retrato da medida vendida, DERIVADO pelo gatilho pedido_item_medida
  // a partir de unidade/fator/quantidade, que SEMPRE sobrescreve — SOMENTE LEITURA, nunca grave. Sem FK para core.medida
  // (fronteira entre schemas); a API do Vendedor valida a sigla contra o Core. O $defaultFn só tira as duas NOT NULL do
  // insert tipado (o banco não tem default; o valor enviado é sobrescrito pelo gatilho antes do CHECK).
  /** Sigla da medida vendida (vendedor.medida_do_item(unidade): ^[A-Z]{1,4}$ ou nula para unidade histórica fora do formato). */
  medida: text('medida'),
  /** Unidades por embalagem (= fator; 1 na unidade). */
  quantidade_embalagem: numeric('quantidade_embalagem', { precision: 14, scale: 4, mode: 'number' }).notNull().$defaultFn(() => 1),
  /** Total em unidades (= round(quantidade x fator, 4) = quantidade_base). */
  quantidade_unidades: numeric('quantidade_unidades', { precision: 14, scale: 4, mode: 'number' }).notNull().$defaultFn(() => 0),
  // --- 0020 (T-0071, RN-VEN-02/15): ajuste do ITEM em R$ por unidade da MEDIDA VENDIDA (1 FD, 1 CX, 1 UN) ---
  /**
   * R$ de desconto por unidade vendida, SEMPRE gravado (digitado, ou tabela − final no modo %); 0 a preco_tabela_cents.
   * Com R$ gravado: preco_unitario_cents = preco_tabela_cents − desconto_unitario_cents + acrescimo_unitario_cents (CHECK).
   */
  desconto_unitario_cents: bigint('desconto_unitario_cents', { mode: 'number' }).notNull().default(0),
  /** R$ de acréscimo por unidade vendida; excludente com o desconto em R$ e coerente com o % (CHECKs). */
  acrescimo_unitario_cents: bigint('acrescimo_unitario_cents', { mode: 'number' }).notNull().default(0),
  /** O que o vendedor digitou no ajuste do item. */
  ajuste_em: text('ajuste_em', { enum: MODOS_AJUSTE }).notNull().default('pct'),
  // --- 0033 (T-0084, RN-VEN-19) ---
  /**
   * Retrato da aplicação do produto no momento do pedido (o que o cliente viu no orçamento), cortado pela API em
   * aplicacao_max_orcamento (padrão 300, até 1.000); CHECK <= 1.000. Nulo = desmarcado, produto sem aplicação ou item
   * anterior à 0033. A API nunca troca pelo cadastro atual.
   */
  aplicacao: text('aplicacao'),
  // --- 0060 (T-0159, coluna "Marca" do PDF) ---
  /** Retrato da marca do produto (core.produto.marca) no recebimento, 1..100 (a API corta); nunca editado; nulo = sem marca ou item anterior à 0060. */
  marca: text('marca'),
  // --- 0061 (T-0149, RN-VEN-20 por filial) ---
  /**
   * = pedido.filial_id do pedido do item, DERIVADA pelos gatilhos pedido_item_filial e pedido_filial_nos_itens: SOMENTE LEITURA,
   * nunca grave (o valor enviado é sobrescrito). Nulo = pedido sem filial. Índice pedido_item_reserva_filial_ix para a soma
   * das reservas por (tenant, produto, filial).
   */
  filial_id: uuid('filial_id'),
  // --- 0112 (T-0208, ADR 0077 D5): impostos do ERP no item; NULL = "não informado", 0 = calculado e zero ---
  /** ICMS-ST do item vindo do ERP, >= 0 (CHECK). */
  v_icms_st_cents: bigint('v_icms_st_cents', { mode: 'number' }),
  /** IPI do item vindo do ERP, >= 0 (CHECK). */
  v_ipi_cents: bigint('v_ipi_cents', { mode: 'number' }),
  /** 0131 (T-0246): desconto SUFRAMA (ZFM) do item, >= 0 (CHECK). */
  v_desconto_suframa_cents: bigint('v_desconto_suframa_cents', { mode: 'number' }),
});

/**
 * Linha do tempo do pedido (RF-VEN-05): uma linha por transição. A aplicação só lê e insere (sem UPDATE/DELETE).
 * de/para = ORDER_STATUSES; nivel = NIVEIS_APROVACAO; acima_do_nivel = gerente decidiu o nível do supervisor (RN-GES-04).
 */
export const pedidoEvento = vendedor.table('pedido_evento', {
  ...comuns(),
  pedido_id: uuid('pedido_id').notNull(),
  de: text('de', { enum: ORDER_STATUSES }),
  para: text('para', { enum: ORDER_STATUSES }).notNull(),
  autor_id: uuid('autor_id'),
  autor_nome: text('autor_nome'),
  autor_perfil: text('autor_perfil'),
  motivo: text('motivo'),
  nivel: text('nivel', { enum: NIVEIS_APROVACAO }),
  acima_do_nivel: boolean('acima_do_nivel').notNull().default(false),
  ocorrido_em: timestamp('ocorrido_em', { withTimezone: true }).notNull().defaultNow(),
});

/** Condição de pagamento do tenant (LEGADO desde a 0037: só leitura, para o APK antigo); código único vivo; no máximo uma `padrao` viva (e ativa). */
export const condicaoPagamento = vendedor.table('condicao_pagamento', {
  ...comuns(),
  codigo: text('codigo').notNull(),
  descricao: text('descricao').notNull(),
  ativo: boolean('ativo').notNull().default(true),
  padrao: boolean('padrao').notNull().default(false),
});

/** Condições permitidas ao cliente (RN-VEN-14); par (cliente, condição) único vivo. Sem linha = só a padrão. */
export const clienteCondicao = vendedor.table('cliente_condicao', {
  ...comuns(),
  cliente_id: uuid('cliente_id').notNull(),
  condicao_pagamento_id: uuid('condicao_pagamento_id').notNull(),
});

/**
 * Forma de pagamento do tenant (0037, T-0089, RN-VEN-24): Pix, Dinheiro, Cartão, Boleto... codigo 1..20 único vivo no
 * tenant; nome 1..60. Todo tenant nasce com a forma "À vista" (codigo AVISTA, external_id nulo; gatilho
 * tenant_semear_pagamento e backfill da 0037). Pull escopo tenant.
 */
export const formaPagamento = vendedor.table('forma_pagamento', {
  ...comuns(),
  codigo: text('codigo').notNull(),
  nome: text('nome').notNull(),
  ativo: boolean('ativo').notNull().default(true),
  ordem: integer('ordem').notNull().default(0),
});

/**
 * Prazo da forma (0037, T-0089, RN-VEN-24/25). forma_pagamento_id = FK composta; codigo 1..20 único vivo NO TENANT (não só
 * na forma); descricao 1..60 ("28/56 dias", "À vista"); parcelas_dias = 1..24 itens de 0..365, sem decrescer ([0] = à vista);
 * prazo_medio_dias GRAVADO pela API/consumidor com o prazoMedioDias do domain (o banco não recalcula; só confere que fica
 * entre a menor e a maior parcela). Pull escopo tenant.
 */
export const prazoPagamento = vendedor.table('prazo_pagamento', {
  ...comuns(),
  forma_pagamento_id: uuid('forma_pagamento_id').notNull(),
  codigo: text('codigo').notNull(),
  descricao: text('descricao').notNull(),
  parcelas_dias: integer('parcelas_dias').array().notNull(),
  prazo_medio_dias: integer('prazo_medio_dias').notNull(),
  ativo: boolean('ativo').notNull().default(true),
  ordem: integer('ordem').notNull().default(0),
  /**
   * 0082 (RN-VEN-43/46, RN-INT-15): % do prazo vindo do ERP ("% Acres.Fin."), −99,99 a +99,99, negativo = desconto; ajusta a
   * tabela de cada produto. Somente leitura no BKO; prazo criado no BKO = 0 (numeric chega como string no `pg`).
   */
  percentual_ajuste: numeric('percentual_ajuste', { precision: 5, scale: 2 }).notNull().default('0'),
  /** 0134 (Benchmark Mercos): valor mínimo do pedido em centavos (base sem ST/IPI) para liberar o prazo; 0 = sem mínimo. */
  valor_minimo_cents: bigint('valor_minimo_cents', { mode: 'number' }).notNull().default(0),
});

/** Contador do número legível (uma linha por tenant; use a função vendedor.proximo_numero_pedido()). Fora do sync. */
export const numeracaoPedido = vendedor.table('numeracao_pedido', {
  ...comuns(),
  ultimo: bigint('ultimo', { mode: 'number' }).notNull().default(0),
});

/**
 * Transportadora (0013, RF-VEN-13): cadastro do BKO (admin, analista, assistente) ou vinda do ERP. documento = CNPJ
 * (14 dígitos), único vivo por tenant quando informado. Pull escopo tenant.
 */
export const transportadora = vendedor.table('transportadora', {
  ...comuns(),
  nome: text('nome').notNull(),
  documento: text('documento'),
  inscricao_estadual: text('inscricao_estadual'),
  telefone: text('telefone'),
  ativo: boolean('ativo').notNull().default(true),
});

/** Item faturado num retorno do ERP (0013), dentro de `pedido_faturamento.itens`. quantidade na unidade do item. */
export interface ItemFaturamentoPedido {
  sequencia: number;
  produto_id: string;
  quantidade: number;
  total_cents: number;
}

/**
 * Faturamento do pedido (0013, RN-INT-08): uma linha por retorno faturado aceito (integracao.pedido.retorno_erp@1).
 * Idempotente por (tenant_id, evento_id). itens = o faturado NESTE retorno (some em pedido_item.quantidade_faturada e em
 * pedido.total_faturado_cents na mesma transação). Desde a 0134 suporta estorno reversível por NF (cancelada_em).
 * Pull com o escopo do pedido.
 */
export const pedidoFaturamento = vendedor.table('pedido_faturamento', {
  ...comuns(),
  pedido_id: uuid('pedido_id').notNull(),
  evento_id: uuid('evento_id').notNull(),
  parcial: boolean('parcial').notNull(),
  numero_erp: text('numero_erp'),
  nota_numero: text('nota_numero'),
  nota_serie: text('nota_serie'),
  nota_emitida_em: timestamp('nota_emitida_em', { withTimezone: true }),
  nota_total_cents: bigint('nota_total_cents', { mode: 'number' }),
  /** 0101 (v1.0.34): chave de acesso da NF-e do ERP; 44 dígitos ou nula (`pedido_faturamento_chave_acesso_formato`). */
  nota_chave_acesso: text('nota_chave_acesso'),
  itens: jsonb('itens').$type<ItemFaturamentoPedido[]>().notNull().default([]),
  faturado_em: timestamp('faturado_em', { withTimezone: true }).notNull(),
  /** 0134 (Benchmark Mercos): data/hora do estorno/cancelamento da NF no ERP (nulo = NF ativa). */
  cancelada_em: timestamp('cancelada_em', { withTimezone: true }),
  /** 0134 (Benchmark Mercos): evento de integração que estornou esta NF (nulo = NF ativa). */
  cancelamento_evento_id: uuid('cancelamento_evento_id'),
  /** 0134 (Benchmark Mercos): motivo do cancelamento/estorno da NF (1..300 chars; nulo = NF ativa ou sem motivo). */
  cancelamento_motivo: text('cancelamento_motivo'),
});

/**
 * Devolução do pedido (0050, RN-VEN-37): uma linha viva por nota de devolução do ERP (integracao.nota.atualizado@1, tipo
 * devolucao com pedido_uuid). Upsert pelo external_id (a nota; único por tenant entre as linhas vivas); nota cancelada,
 * inativada ou sem pedido = soft delete (update deleted_at). O devolvido do pedido é a SOMA das linhas vivas (sem coluna de
 * resumo em pedido). Só o servidor usa (fora do sync). external_id aqui é NOT NULL (a chave da nota), ao contrário de comuns().
 */
export const pedidoDevolucao = vendedor.table('pedido_devolucao', {
  ...comuns(),
  external_id: text('external_id').notNull(),
  pedido_id: uuid('pedido_id').notNull(),
  nota_numero: text('nota_numero').notNull(),
  nota_serie: text('nota_serie'),
  emitida_em: timestamp('emitida_em', { withTimezone: true }).notNull(),
  total_cents: bigint('total_cents', { mode: 'number' }).notNull(),
});
