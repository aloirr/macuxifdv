/**
 * Schema `integracao` na nuvem em Drizzle (dono: banco-dados) — espelho TIPADO das tabelas criadas por
 * db/migrations/0010_integracao.up.sql (T-0032), para uso INTERNO do módulo Integração (modules/integracao/api). Nenhum outro
 * módulo importa este arquivo (fronteira: só contracts). Dicionário: docs/banco/integracao.md.
 *
 * A fonte da verdade é o SQL versionado (FKs compostas, índices parciais, CHECKs, RLS, grants e as funções
 * `integracao.autenticar_chave` / `integracao.expurgar_retencao`). Nenhuma FK para outro schema. Tudo fora do sync.
 * Listas fechadas = contratos da Integração (ENTIDADES, ESTADOS_LOTE, CODIGOS_ERRO_LINHA, TIPOS_CONECTOR, ...); os CHECKs do
 * SQL são comparados com elas em db/testes/estatico.test.ts.
 * Escritas-guarda que a API usa (o banco testa em db/testes/t0032.test.ts):
 *  - upsert MONOTÔNICO do registro: `on conflict (tenant_id, entidade, external_id) do update ... where
 *    excluded.alterado_em >= registro_atual.alterado_em` (RN-INT-06);
 *  - cursor monotônico: `on conflict (tenant_id, conector_id, entidade) do update ... where (cursor_alterado_em,
 *    cursor_external_id) < (excluded.cursor_alterado_em, excluded.cursor_external_id)` (collation "C");
 *  - decisão da pendência: `update ... where id = $1 and estado = 'aguardando' returning` + insert em inativacao_auditoria
 *    (append-only) na mesma transação;
 *  - poll de pedidos: `for update skip locked`; retorno: `select ... for update` na linha da fila.
 * bigint lido como number; no `pg` cru o int8 e o numeric chegam como string (converta no repositório).
 */
import { ESCOPO_LEGADO_CONECTOR, MODOS_INTEGRACAO_EMPRESA, RECURSOS_ALINHADOS_ADR_0027 } from '@macuxi/platform-sdk';
import { sql } from 'drizzle-orm';
import { bigint, boolean, customType, date, inet, integer, jsonb, numeric, pgSchema, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import {
  CODIGOS_ERRO_LINHA,
  ENTIDADES,
  ESTADOS_LOTE,
  ESTADOS_LOTE_BKO,
  ESTADOS_PEDIDO_ERP,
  ESTADOS_PENDENCIA_INATIVACAO,
  ModoCarga,
  StatusRetornoErp,
  TIPOS_CONECTOR,
  TIPOS_MAPEAMENTO,
} from '../contracts';

export const integracao = pgSchema('integracao');

/**
 * Códigos de item faturado descartado aceitos pelo banco: CODIGOS_ITEM_DESCARTADO + `sequencia_repetida` (decisão do gerente
 * R-20261101-160012: sequência repetida em itens_faturados vira descarte; o contrato ganha o código na onda 2 da T-0032).
 */
export const CODIGOS_ITEM_DESCARTADO_BANCO = ['sequencia_inexistente', 'produto_divergente', 'quantidade_acima_do_saldo', 'sequencia_repetida'] as const;
/**
 * Entidades aceitas pelos CHECKs do banco (aditivo no v1): as 8 originais da 0010; a 0013 (desenho T-0061 §6) somou
 * catalogo_no, produto_unidade, cliente_endereco e transportadora (ENTIDADES_0013, 12); a 0037 (T-0089,
 * R-20261106-203005) somou forma_pagamento, prazo_pagamento e tabela_escalonada (ENTIDADES_0037, 15) e a 0056 (T-0149) somou
 * filial (ENTIDADES_BANCO, 16). O padrão de
 * conector.entidades continua as 8 ORIGINAIS. ENTIDADES (contrato) ⊆ ENTIDADES_BANCO; db/testes/estatico.test.ts confere.
 */
export const ENTIDADES_ORIGINAIS = ['vendedor', 'cliente', 'produto', 'preco', 'estoque', 'titulo', 'nota', 'rota'] as const;
export const ENTIDADES_0013 = [...ENTIDADES_ORIGINAIS, 'catalogo_no', 'produto_unidade', 'cliente_endereco', 'transportadora'] as const;
export const ENTIDADES_0037 = [...ENTIDADES_0013, 'forma_pagamento', 'prazo_pagamento', 'tabela_escalonada'] as const;
/** 0056 (T-0149, R-20261110-074414): + `filial` (16). */
export const ENTIDADES_BANCO = [...ENTIDADES_0037, 'filial'] as const;
/** `lote.status` no banco = ESTADOS_LOTE_BKO do contrato (os 5 da 0010 + `cancelado` da 0087; T-0173, RN-INT-15). */
export const ESTADOS_LOTE_BANCO = ESTADOS_LOTE_BKO;
/** Retenção do pedido na fila (montarPedidoParaErp / decidirEntradaNaFila em domain/pedido-fila.ts). */
export const RETENCOES_PEDIDO_ERP = ['mapeamento_ausente', 'mapeamento_ambiguo', 'sequencia_repetida'] as const;
/** 0096 (v1.0.27, RF-CORE-10): os valores do CHECK cliente_fila_erp_estado_valido. */
export const ESTADOS_CLIENTE_ERP_BANCO = ['pendente', 'enviado', 'vinculado', 'rejeitado'] as const;
export const PERFIS_DECISAO_INATIVACAO = ['admin', 'analista'] as const;
export const SITUACOES_SESSAO_CARGA = ['aberta', 'completa', 'expirada'] as const;
export const MOTIVOS_RECONCILIACAO = ['contagem_divergente', 'soma_divergente', 'soma_ausente'] as const;
export const ESCOPO_CHAVE_PADRAO = ESCOPO_LEGADO_CONECTOR;

/** Campos comuns obrigatórios (CLAUDE.md regra 5). */
const comuns = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  tenant_id: uuid('tenant_id').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deleted_at: timestamp('deleted_at', { withTimezone: true }),
  external_id: text('external_id'),
});
const quando = (nome: string) => timestamp(nome, { withTimezone: true });
const quandoMs = (nome: string) => timestamp(nome, { withTimezone: true, precision: 3 });
/** 0043 + 0048 ('recusado'): os valores do CHECK pedido_fila_erp_cancelamento_estado_valido (= EstadoCancelamento do domain da Integração). */
export const ESTADOS_CANCELAMENTO_BANCO = ['pendente', 'enviado', 'confirmado', 'recusado'] as const;
const entidade = () => text('entidade', { enum: ENTIDADES }).notNull();

/**
 * Conector (RN-INT-10/13). `identificador` = X-Macuxi-Conector-Id (único entre os vivos do tenant); `entidades` = as que ele
 * alimenta (P-6; padrão as 8, sem repetição). P-7: no máximo um ativo com `recebe_pedidos` por tenant (índice único parcial).
 * A regra "uma entidade por Conector ativo" fica na API (pg_advisory_xact_lock por tenant). Sem DELETE (desativar = ativo false).
 */
export const conector = integracao.table('conector', {
  ...comuns(),
  identificador: text('identificador').notNull(),
  nome: text('nome').notNull(),
  tipo: text('tipo', { enum: TIPOS_CONECTOR }).notNull().default('conector'),
  ativo: boolean('ativo').notNull().default(true),
  recebe_pedidos: boolean('recebe_pedidos').notNull().default(true),
  /** Padrão do SQL = as 8 ORIGINAIS (Conector antigo não recebe entidade que não conhece); o admin liga as demais. */
  entidades: text('entidades', { enum: ENTIDADES }).array().notNull().default([...ENTIDADES_ORIGINAIS]),
  /** IP ou CIDR (inet); vazio = qualquer IP com chave válida. Até 20. */
  ips_permitidos: inet('ips_permitidos').array().notNull().default([]),
  versao_conector: text('versao_conector'),
  versao_contrato: text('versao_contrato'),
  ultimo_sinal_em: quando('ultimo_sinal_em'),
  parado_por_versao: boolean('parado_por_versao').notNull().default(false),
  sinal_resumo: jsonb('sinal_resumo').$type<Record<string, unknown>>(),
  deriva_relogio_s: integer('deriva_relogio_s'),
  /** 0043 (T-0114): o Conector executa no ERP o cancelamento feito no Macuxi; padrão false (o ERP é quem avisa). */
  aceita_cancelamento: boolean('aceita_cancelamento').notNull().default(false),
});

/** bytea do Postgres (Buffer no node-postgres). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/**
 * Chave de API (RN-INT-10): só o HMAC-SHA256(pepper, chave) em hex (64), único GLOBAL. Rotação = linha nova; no máximo 1
 * `atual` e 1 `anterior` não revogadas por Conector. Autenticação SEM tenant: `select * from integracao.autenticar_chave($1)`.
 * Sem DELETE (revogar = revogada_em). `created_at` = criada_em do domain.
 */
export const credencial = integracao.table('credencial', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  prefixo: text('prefixo').notNull(),
  hash_chave: text('hash_chave').notNull(),
  versao_pepper: smallint('versao_pepper').notNull().default(1),
  escopo: text('escopo').notNull().default(ESCOPO_CHAVE_PADRAO),
  papel: text('papel', { enum: ['atual', 'anterior'] }).notNull().default('atual'),
  expira_em: quando('expira_em'),
  anterior_valida_ate: quando('anterior_valida_ate'),
  revogada_em: quando('revogada_em'),
  revogada_por: uuid('revogada_por'),
  motivo_revogacao: text('motivo_revogacao'),
  ultimo_uso_em: quando('ultimo_uso_em'),
  /** Cópia da chave (0114, ADR 0080, RN-INT-23): AES-256-GCM com a tag no fim; as três nulas ou as três preenchidas; revogada = nulas. */
  chave_cifrada: bytea('chave_cifrada'),
  chave_nonce: bytea('chave_nonce'),
  versao_cifra: smallint('versao_cifra'),
  /** 0123 (T-0227, ADR 0089, RN-INT-26/27): escopos granulares <recurso>:<acao> (default legado integracao.v1) e nome opcional. */
  escopos: text('escopos').array().notNull().default([ESCOPO_CHAVE_PADRAO]),
  nome: text('nome'),
});

/** Linha devolvida por `integracao.autenticar_chave(hash)` (no máximo 1; nunca traz o hash nem a chave cifrada). */
export interface CredencialAutenticada {
  credencial_id: string;
  tenant_id: string;
  conector_id: string;
  prefixo: string;
  escopo: string;
  papel: 'atual' | 'anterior';
  versao_pepper: number;
  criada_em: Date;
  expira_em: Date | null;
  anterior_valida_ate: Date | null;
  revogada_em: Date | null;
  ultimo_uso_em: Date | null;
  conector_identificador: string;
  conector_tipo: (typeof TIPOS_CONECTOR)[number];
  conector_ativo: boolean;
  /** `inet[]` chega do `pg` como array de texto (`['10.0.0.0/8', '200.1.2.3']`; IP sem máscara volta sem `/32`). */
  ips_permitidos: string[];
  recebe_pedidos: boolean;
  /** `text[]` chega do `pg` cru como array de string. */
  entidades: (typeof ENTIDADES)[number][];
  /** 0124 (T-0227, ADR 0089, RN-INT-26): escopos granulares `<recurso>:<acao>` ou legado `'integracao.v1'`. */
  escopos: string[];
  /** 0124 (T-0227, ADR 0089, RN-INT-27): rótulo opcional da credencial. */
  nome: string | null;
}

/** Política de versão do Conector por tenant (RN-INT-11); uma viva por tenant. Semver nos dois campos. */
export const politicaVersao = integracao.table('politica_versao', {
  ...comuns(),
  versao_minima: text('versao_minima').notNull(),
  versao_recomendada: text('versao_recomendada').notNull(),
  mensagem: text('mensagem'),
  pacote: jsonb('pacote').$type<Record<string, unknown>>(),
});

/**
 * Sessão de carga completa (RN-INT-06). `id` gerado no Hub; `sessao_uuid` = UUID do Conector (único por Conector).
 * `linhas_sem_identificacao` e `invalidas_omitidas` somados por parte (> 0 = a sessão não inativa nada).
 */
export const sessaoCarga = integracao.table('sessao_carga', {
  ...comuns(),
  sessao_uuid: uuid('sessao_uuid').notNull(),
  conector_id: uuid('conector_id').notNull(),
  entidade: entidade(),
  iniciada_em: quando('iniciada_em').notNull().defaultNow(),
  ultima_parte: integer('ultima_parte'),
  fechada_em: quando('fechada_em'),
  situacao: text('situacao', { enum: SITUACOES_SESSAO_CARGA }).notNull().default('aberta'),
  inativadas: integer('inativadas').notNull().default(0),
  linhas_sem_identificacao: integer('linhas_sem_identificacao').notNull().default(0),
  invalidas_omitidas: integer('invalidas_omitidas').notNull().default(0),
});

/**
 * Ids do ERP recebidos na sessão e NÃO aplicados (`idsDaSessaoNoLote(...).invalidos`): nunca inativados. `external_id`
 * (comum, aqui obrigatório, 1..200) = a chave do ERP. Único por (tenant, sessão, external_id): use `on conflict do nothing`.
 */
export const sessaoCargaRecebido = integracao.table('sessao_carga_recebido', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenant_id: uuid('tenant_id').notNull(),
  sessao_id: uuid('sessao_id').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deleted_at: timestamp('deleted_at', { withTimezone: true }),
  external_id: text('external_id').notNull(),
});

/**
 * Lote (RN-INT-01/12). Único por (tenant, conector_id, chave_idempotencia); um `processando` por Conector+entidade.
 * `sessao_id` obrigatório no modo completo e proibido no delta. `aplicado_ate_indice` = checkpoint (null = nada aplicado).
 */
export const lote = integracao.table('lote', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  entidade: entidade(),
  modo: text('modo', { enum: ModoCarga.options }).notNull(),
  versao_contrato: text('versao_contrato').notNull(),
  sessao_id: uuid('sessao_id'),
  sessao_parte: integer('sessao_parte'),
  sessao_ultimo: boolean('sessao_ultimo'),
  chave_idempotencia: text('chave_idempotencia').notNull(),
  hash_conteudo: text('hash_conteudo').notNull(),
  status: text('status', { enum: ESTADOS_LOTE }).notNull().default('recebido'),
  recebidas: integer('recebidas').notNull(),
  duplicadas_no_lote: integer('duplicadas_no_lote').notNull().default(0),
  com_erro: integer('com_erro').notNull().default(0),
  novas: integer('novas').notNull().default(0),
  atualizadas: integer('atualizadas').notNull().default(0),
  inalteradas: integer('inalteradas').notNull().default(0),
  obsoletas: integer('obsoletas').notNull().default(0),
  inativadas: integer('inativadas').notNull().default(0),
  invalidas_omitidas: integer('invalidas_omitidas').notNull().default(0),
  aplicado_ate_indice: integer('aplicado_ate_indice'),
  cursor_declarado: jsonb('cursor_declarado'),
  cursor_resultante: jsonb('cursor_resultante'),
  versao_conector: text('versao_conector'),
  bytes: integer('bytes').notNull().default(0),
  avisos: jsonb('avisos'),
  tentativas: integer('tentativas').notNull().default(0),
  ultimo_erro: text('ultimo_erro'),
  recebido_em: quando('recebido_em').notNull().defaultNow(),
  iniciado_em: quando('iniciado_em'),
  concluido_em: quando('concluido_em'),
});

/** Corpo do lote até ser aplicado (1:1, cascata com o lote; TOAST lz4, até 8 MiB). Anulado pelo expurgo. */
export const loteStaging = integracao.table('lote_staging', {
  ...comuns(),
  lote_id: uuid('lote_id').notNull(),
  corpo: jsonb('corpo').$type<{ registros: unknown[]; linhas_invalidas?: unknown[] | null }>(),
});

/**
 * Linha com erro do lote (RN-INT-03). `external_id` (comum) = chave do ERP da linha (nulo = ilegível; 1..200).
 * Único por (tenant, lote, origem, indice). `payload` só na origem hub (expurgo 30 dias).
 */
export const loteLinhaErro = integracao.table('lote_linha_erro', {
  ...comuns(),
  lote_id: uuid('lote_id').notNull(),
  indice: integer('indice').notNull(),
  origem: text('origem', { enum: ['hub', 'conector'] }).notNull(),
  codigo: text('codigo', { enum: CODIGOS_ERRO_LINHA }).notNull(),
  campo: text('campo'),
  mensagem: text('mensagem').notNull(),
  reprocessavel: boolean('reprocessavel').notNull().default(false),
  payload: jsonb('payload'),
  resolvido_em: quando('resolvido_em'),
  resolvido_no_lote_id: uuid('resolvido_no_lote_id'),
});

/**
 * Espelho do último registro aceito (RN-INT-06). Chave = (tenant, entidade, external_id) — `external_id` (comum) aqui é
 * obrigatório (1..200). `deleted_at` = inativado (hash nulo). Ativo = `ativo and deleted_at is null`. Upsert MONOTÔNICO.
 */
export const registroAtual = integracao.table('registro_atual', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenant_id: uuid('tenant_id').notNull(),
  entidade: entidade(),
  conector_id: uuid('conector_id').notNull(),
  hash: text('hash'),
  payload: jsonb('payload'),
  valor_controle: bigint('valor_controle', { mode: 'number' }),
  alterado_em: quandoMs('alterado_em').notNull(),
  ativo: boolean('ativo').notNull().default(true),
  lote_id: uuid('lote_id'),
  sessao_id: uuid('sessao_id'),
  visto_em: quando('visto_em').notNull().defaultNow(),
  aplicado_em: quando('aplicado_em').notNull().defaultNow(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deleted_at: timestamp('deleted_at', { withTimezone: true }),
  external_id: text('external_id').notNull(),
});

/**
 * Trava de inativação em massa (RN-INT-06, P-3): uma por sessão; uma `aguardando` por Conector+entidade. Confirmada ou
 * recusada exige decidida_em, decidida_por e decidida_por_perfil (admin|analista); aguardando não tem nenhum dos três.
 */
export const pendenciaInativacao = integracao.table('pendencia_inativacao', {
  ...comuns(),
  sessao_id: uuid('sessao_id').notNull(),
  entidade: entidade(),
  conector_id: uuid('conector_id').notNull(),
  lote_id: uuid('lote_id').notNull(),
  estado: text('estado', { enum: ESTADOS_PENDENCIA_INATIVACAO }).notNull().default('aguardando'),
  candidatos: integer('candidatos').notNull(),
  total_ativos: integer('total_ativos').notNull(),
  percentual: numeric('percentual', { precision: 5, scale: 2 }).notNull(),
  limite_pct: numeric('limite_pct', { precision: 5, scale: 2 }).notNull(),
  /** Até 50 external_id (chaves do ERP). */
  amostra: jsonb('amostra').$type<string[]>().notNull().default([]),
  expira_em: quando('expira_em').notNull(),
  decidida_em: quando('decidida_em'),
  decidida_por: uuid('decidida_por'),
  decidida_por_perfil: text('decidida_por_perfil', { enum: PERFIS_DECISAO_INATIVACAO }),
  motivo_decisao: text('motivo_decisao'),
});

/**
 * Auditoria APPEND-ONLY das decisões de inativação (P-3): o macuxi_app só tem select e insert. `inativadas` = quantos foram
 * de fato inativados ao confirmar (nulo na recusa). Sem gatilho de updated_at.
 */
export const inativacaoAuditoria = integracao.table('inativacao_auditoria', {
  ...comuns(),
  pendencia_id: uuid('pendencia_id').notNull(),
  sessao_id: uuid('sessao_id').notNull(),
  lote_id: uuid('lote_id').notNull(),
  entidade: entidade(),
  conector_id: uuid('conector_id').notNull(),
  acao: text('acao', { enum: ['confirmar', 'recusar'] }).notNull(),
  decidida_por: uuid('decidida_por').notNull(),
  perfil: text('perfil', { enum: PERFIS_DECISAO_INATIVACAO }).notNull(),
  decidida_em: quando('decidida_em').notNull(),
  quantidade: integer('quantidade').notNull(),
  total_ativos: integer('total_ativos').notNull(),
  percentual: numeric('percentual', { precision: 5, scale: 2 }).notNull(),
  motivo: text('motivo'),
  inativadas: integer('inativadas'),
});

/** Cursor do delta por (Conector, entidade); `cursor_external_id` em collation "C"; escrita monotônica. */
export const cursorEntidade = integracao.table('cursor_entidade', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  entidade: entidade(),
  cursor_alterado_em: quandoMs('cursor_alterado_em'),
  cursor_external_id: text('cursor_external_id'),
  atualizado_em: quando('atualizado_em').notNull().defaultNow(),
});

/** Reconciliação do dia (RN-INT-07): única por (tenant, Conector, entidade, data_referencia); reenviar substitui. */
export const reconciliacao = integracao.table('reconciliacao', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  entidade: entidade(),
  data_referencia: date('data_referencia').notNull(),
  contagem_erp: bigint('contagem_erp', { mode: 'number' }).notNull(),
  soma_erp: bigint('soma_erp', { mode: 'number' }),
  contagem_macuxi: bigint('contagem_macuxi', { mode: 'number' }).notNull().default(0),
  soma_macuxi: bigint('soma_macuxi', { mode: 'number' }),
  diferenca_contagem: bigint('diferenca_contagem', { mode: 'number' }).notNull().default(0),
  diferenca_soma: bigint('diferenca_soma', { mode: 'number' }),
  diferenca_pct: numeric('diferenca_pct', { precision: 12, scale: 2 }),
  divergente: boolean('divergente').notNull().default(false),
  motivos: text('motivos', { enum: MOTIVOS_RECONCILIACAO }).array().notNull().default([]),
  situacao: text('situacao', { enum: ['comparada', 'pendente'] }).notNull().default('comparada'),
  evento_publicado: boolean('evento_publicado').notNull().default(false),
  calculada_em: quando('calculada_em').notNull().defaultNow(),
});

/** De-para ERP x Macuxi. Único por (tipo, codigo_erp) entre os vivos; condicao_pagamento: um ativo por codigo_macuxi. */
export const mapeamento = integracao.table('mapeamento', {
  ...comuns(),
  tipo: text('tipo', { enum: TIPOS_MAPEAMENTO }).notNull(),
  codigo_erp: text('codigo_erp').notNull(),
  codigo_macuxi: text('codigo_macuxi').notNull(),
  descricao: text('descricao'),
  ativo: boolean('ativo').notNull().default(true),
});

/**
 * Fila de pedidos para o ERP (RN-INT-08): única por (tenant, pedido_uuid) — TOTAL, a linha removida (deleted_at) continua
 * garantindo a idempotência. Retido = retencao_codigo preenchido e payload nulo.
 */
export const pedidoFilaErp = integracao.table('pedido_fila_erp', {
  ...comuns(),
  pedido_uuid: uuid('pedido_uuid').notNull(),
  estado: text('estado', { enum: ESTADOS_PEDIDO_ERP }).notNull().default('pendente'),
  payload: jsonb('payload'),
  payload_origem: jsonb('payload_origem').notNull(),
  retencao_codigo: text('retencao_codigo', { enum: RETENCOES_PEDIDO_ERP }),
  retencao_mensagem: text('retencao_mensagem'),
  /** Conector que retirou o pedido (poll). */
  conector_id: uuid('conector_id'),
  enviado_em: quando('enviado_em'),
  tentativas: integer('tentativas').notNull().default(0),
  numero_erp: text('numero_erp'),
  motivo: text('motivo'),
  nota_numero: text('nota_numero'),
  nota_serie: text('nota_serie'),
  nota_emitida_em: quando('nota_emitida_em'),
  nota_total_cents: bigint('nota_total_cents', { mode: 'number' }),
  notas_aplicadas: jsonb('notas_aplicadas').$type<{ numero: string | null; serie: string | null }[]>().notNull().default([]),
  itens_faturados_acumulados: jsonb('itens_faturados_acumulados').$type<Record<string, { quantidade: number; valor_cents: number }>>().notNull().default({}),
  ultimo_retorno_em: quando('ultimo_retorno_em'),
  aprovado_em: quando('aprovado_em').notNull(),
  /** 0013 (ADR 0016): versão mínima do Conector para levar este pedido (semver 1.3.0); nulo = qualquer versão. */
  exige_conector: text('exige_conector'),
  /**
   * 0043 (T-0114, RN-INT-08/RN-VEN-31): cancelamento do pedido já entregue ao Conector com `aceita_cancelamento`.
   * Estado nulo <=> solicitado_em nulo; 'enviado' => enviado_em preenchido (CHECK pedido_fila_erp_cancelamento_coerente).
   * Poll: pedido_fila_erp_cancelamento_ix (tenant_id, cancelamento_solicitado_em, pedido_uuid) where pendente/enviado e vivo.
   */
  cancelamento_estado: text('cancelamento_estado', { enum: ESTADOS_CANCELAMENTO_BANCO }),
  /** 1..500, sem só espaços. */
  cancelamento_motivo: text('cancelamento_motivo'),
  cancelamento_solicitado_em: quando('cancelamento_solicitado_em'),
  cancelamento_enviado_em: quando('cancelamento_enviado_em'),
  cancelamento_tentativas: integer('cancelamento_tentativas').notNull().default(0),
  /**
   * 0048 (T-0114): o ERP recusou o cancelamento (retorno `cancelamento_recusado`). 'recusado' => os dois preenchidos; andam juntos;
   * preenchidos só em 'recusado' ou 'confirmado' (o `cancelado` posterior guarda a recusa). CHECK pedido_fila_erp_cancelamento_coerente.
   * Monitor: pedido_fila_erp_cancelamento_recusado_ix (tenant_id, cancelamento_recusado_em desc) where 'recusado' e vivo.
   */
  cancelamento_recusado_em: quando('cancelamento_recusado_em'),
  /** 1..300, sem só espaços; texto do ERP mascarado pelo Conector, nunca em log. */
  cancelamento_recusa_motivo: text('cancelamento_recusa_motivo'),
  /** 0129 (T-0242): estágio operacional do pedido no ERP, críticas estruturadas e itens cortados (100% aditivo). */
  posicao_operacional: text('posicao_operacional', { enum: ['pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'] }),
  criticas: jsonb('criticas').$type<Array<{ codigo: string; severidade: 'info' | 'aviso' | 'erro'; mensagem: string; sequencia_item?: number; registrado_em: string }>>(),
  itens_cortados: jsonb('itens_cortados').$type<Array<{ sequencia: number; produto_external_id: string; quantidade_pedida: number; quantidade_atendida: number; quantidade_cortada: number; motivo: string }>>(),
});

/**
 * 0096 (v1.0.27, RF-CORE-10) e 0097 (v1.0.28, RN-INT-22): pré-cadastro de cliente esperando o ERP, no padrão da pedido_fila_erp.
 * Entra pelo evento do Core (o Hub não lê core.cliente); payload = cadastro canônico. Único (tenant_id, cliente_uuid).
 * 'enviado' => enviado_em. recebido_em (era aprovado_em até a 0097) = quando o Core recebeu o pré-cadastro.
 * Poll: `where estado = 'pendente' or (estado = 'enviado' and enviado_em < $vencido) order by recebido_em limit N
 * for update skip locked` (índice parcial cliente_fila_erp_poll_ix). Sem DELETE (remoção por deleted_at).
 */
export const clienteFilaErp = integracao.table('cliente_fila_erp', {
  ...comuns(),
  cliente_uuid: uuid('cliente_uuid').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  recebido_em: quando('recebido_em').notNull(),
  estado: text('estado', { enum: ESTADOS_CLIENTE_ERP_BANCO }).notNull().default('pendente'),
  enviado_em: quando('enviado_em'),
  tentativas: integer('tentativas').notNull().default(0),
  /** Conector que retirou o cadastro (poll). */
  conector_id: uuid('conector_id'),
  /** Motivo da rejeição do ERP (mascarado pelo Conector, nunca em log). */
  motivo: text('motivo'),
  /** 0098 (v1.0.30, ADR 0069, RN-INT-22): revisão do pré-cadastro na linha (>= 1); a revisão nova reabre a mesma linha. */
  revisao: integer('revisao').notNull().default(1),
  /** 0098: sha256 hex do canônico da revisão; nulo nas linhas de antes da 0098. Sem SELECT do macuxi_leitura; nunca em log. */
  hash: text('hash'),
  /** 0098: erros por campo da rejeição ([{campo, codigo, mensagem}], até 50), só com estado 'rejeitado'. Sem macuxi_leitura; nunca em log. */
  erros: jsonb('erros').$type<{ campo: string; codigo: string; mensagem: string }[]>(),
});

/** Trilha de retorno aceito e não repetido; único (tenant, pedido, status, nota_numero, nota_serie) com nulos iguais. Só insert. */
export const pedidoRetorno = integracao.table('pedido_retorno', {
  ...comuns(),
  pedido_uuid: uuid('pedido_uuid').notNull(),
  status: text('status', { enum: StatusRetornoErp.options }).notNull(),
  numero_erp: text('numero_erp'),
  motivo: text('motivo'),
  nota_numero: text('nota_numero'),
  nota_serie: text('nota_serie'),
  nota_emitida_em: quando('nota_emitida_em'),
  nota_total_cents: bigint('nota_total_cents', { mode: 'number' }),
  itens_faturados: jsonb('itens_faturados'),
  /** 0129 (T-0242): estágio operacional, críticas estruturadas e itens cortados registrados no retorno. */
  posicao_operacional: text('posicao_operacional', { enum: ['pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'] }),
  criticas: jsonb('criticas').$type<Array<{ codigo: string; severidade: 'info' | 'aviso' | 'erro'; mensagem: string; sequencia_item?: number; registrado_em: string }>>(),
  itens_cortados: jsonb('itens_cortados').$type<Array<{ sequencia: number; produto_external_id: string; quantidade_pedida: number; quantidade_atendida: number; quantidade_cortada: number; motivo: string }>>(),
  ocorrido_em: quando('ocorrido_em').notNull(),
  conector_id: uuid('conector_id').notNull(),
});

/**
 * Item faturado descartado de um retorno aceito (P-4): um por item de `erros_monitor`, na transação do retorno.
 * `pedido_retorno_id` = trilha gravada junto (nulo se o retorno é repetido). Códigos = CODIGOS_ITEM_DESCARTADO_BANCO.
 */
export const pedidoRetornoErro = integracao.table('pedido_retorno_erro', {
  ...comuns(),
  pedido_uuid: uuid('pedido_uuid').notNull(),
  pedido_retorno_id: uuid('pedido_retorno_id'),
  status: text('status', { enum: StatusRetornoErp.options }).notNull(),
  numero_erp: text('numero_erp'),
  nota_numero: text('nota_numero'),
  nota_serie: text('nota_serie'),
  ocorrido_em: quando('ocorrido_em').notNull(),
  indice: integer('indice').notNull(),
  sequencia: integer('sequencia').notNull(),
  produto_external_id: text('produto_external_id').notNull(),
  /** 0104 (ADR 0076): numeric(14,4) > 0, fracionária; mode 'number' (o `pg` entrega numeric como string). */
  quantidade: numeric('quantidade', { precision: 14, scale: 4, mode: 'number' }).notNull(),
  codigo: text('codigo', { enum: CODIGOS_ITEM_DESCARTADO_BANCO }).notNull(),
  codigos: text('codigos', { enum: CODIGOS_ITEM_DESCARTADO_BANCO }).array().notNull(),
  campo: text('campo').notNull(),
  motivo: text('motivo').notNull(),
  conector_id: uuid('conector_id').notNull(),
  resolvido_em: quando('resolvido_em'),
});


// ---------------------------------------------------------------------------------------------
// 0094 — integração por ERP (F2). Regras e colunas: docs/banco/integracao.md ("0094"). Listas abaixo = CHECKs do SQL
// (db/testes/integracao-busca-erp.db.test.ts compara).
// ---------------------------------------------------------------------------------------------
/** ERPs com adaptador de busca na API (F4a). */
export const ERPS_BUSCA_API = ['protheus', 'sap_b1', 'sankhya', 'senior'] as const;
/** ERPs do passo 1 do assistente. */
export const ERPS_IMPLANTACAO = ['protheus', 'winthor', 'sap_b1', 'sankhya', 'senior', 'outro'] as const;
/** Meio escolhido no passo 2 do assistente. */
export const MEIOS_IMPLANTACAO = ['conector', 'api_busca', 'api_envia'] as const;
export const ORIGENS_COLETA = ['agendada', 'buscar_agora', 'recarregar'] as const;
export const ESTADOS_COLETA = ['solicitada', 'executando', 'concluida', 'falhou'] as const;
/** Classes de falha da coleta; só no estado `falhou`. */
export const CLASSES_FALHA_COLETA = ['credencial_recusada', 'transitoria', 'formato_mudou'] as const;
/** Marcos do painel dos 30 dias: a coluna é `marco_<nome>_em` em `integracao.implantacao`. */
export const MARCOS_IMPLANTACAO = ['primeira_completa', 'primeiro_pedido', 'primeiro_faturamento', 'reconciliacao', 'sem_alerta'] as const;

/** Configuração NÃO secreta da busca na API do ERP; uma viva por Conector. */
export const conectorApi = integracao.table('conector_api', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  erp: text('erp', { enum: ERPS_BUSCA_API }).notNull(),
  url_base: text('url_base').notNull(),
  usuario_erp: text('usuario_erp'),
  parametros: jsonb('parametros').$type<Record<string, string | number | boolean>>().notNull().default({}),
  frequencias: jsonb('frequencias').$type<Partial<Record<(typeof ENTIDADES)[number], number>>>().notNull().default({}),
  coletas_paradas_em: quando('coletas_paradas_em'),
});

/** Segredo do ERP cifrado; uma viva por Conector, só o macuxi_app lê. Ao apagar (deleted_at), grave cifrado/iv/tag nulos. */
export const credencialErp = integracao.table('credencial_erp', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  cifrado: bytea('cifrado'),
  iv: bytea('iv'),
  tag: bytea('tag'),
  chave_versao: smallint('chave_versao').notNull(),
  atualizada_em: quando('atualizada_em').notNull().defaultNow(),
  atualizada_por: uuid('atualizada_por'),
});

/** Assistente e marcos do painel dos 30 dias (MARCOS_IMPLANTACAO); uma viva por tenant. Marco nulo = não cumprido. */
export const implantacao = integracao.table('implantacao', {
  ...comuns(),
  passo: smallint('passo').notNull().default(1),
  erp: text('erp', { enum: ERPS_IMPLANTACAO }),
  meio: text('meio', { enum: MEIOS_IMPLANTACAO }),
  conector_id: uuid('conector_id'),
  iniciada_em: quando('iniciada_em').notNull().defaultNow(),
  marco_primeira_completa_em: quando('marco_primeira_completa_em'),
  marco_primeiro_pedido_em: quando('marco_primeiro_pedido_em'),
  marco_primeiro_faturamento_em: quando('marco_primeiro_faturamento_em'),
  marco_reconciliacao_em: quando('marco_reconciliacao_em'),
  marco_sem_alerta_em: quando('marco_sem_alerta_em'),
  concluida_em: quando('concluida_em'),
});

/** Retrato diário do painel; um vivo por (tenant, implantacao, dia). */
export const implantacaoDia = integracao.table('implantacao_dia', {
  ...comuns(),
  implantacao_id: uuid('implantacao_id').notNull(),
  dia: date('dia').notNull(),
  minutos_fora_do_ar: smallint('minutos_fora_do_ar').notNull().default(0),
  lotes_concluidos: integer('lotes_concluidos').notNull().default(0),
  lotes_com_erro: integer('lotes_com_erro').notNull().default(0),
  divergencias: integer('divergencias').notNull().default(0),
  alertas: integer('alertas').notNull().default(0),
  pedidos_integrados: integer('pedidos_integrados').notNull().default(0),
  pedidos_rejeitados: integer('pedidos_rejeitados').notNull().default(0),
  pedidos_presos: integer('pedidos_presos').notNull().default(0),
  pedidos_retidos: integer('pedidos_retidos').notNull().default(0),
  mediana_pedido_s: integer('mediana_pedido_s'),
  por_entidade: jsonb('por_entidade').$type<Record<string, Record<string, number>>>().notNull().default({}),
});

/** Cada coleta (Conector, entidade) do trabalho `coletar_erp`; `erro_codigo` nunca traz a resposta do ERP. */
export const coletaExecucao = integracao.table('coleta_execucao', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  entidade: entidade(),
  modo: text('modo', { enum: ModoCarga.options }).notNull(),
  origem: text('origem', { enum: ORIGENS_COLETA }).notNull(),
  estado: text('estado', { enum: ESTADOS_COLETA }).notNull().default('solicitada'),
  falha_classe: text('falha_classe', { enum: CLASSES_FALHA_COLETA }),
  http_status: smallint('http_status'),
  erro_codigo: text('erro_codigo'),
  tentativas: smallint('tentativas').notNull().default(0),
  paginas: integer('paginas').notNull().default(0),
  linhas: integer('linhas').notNull().default(0),
  lotes: integer('lotes').notNull().default(0),
  solicitada_em: quando('solicitada_em').notNull().defaultNow(),
  iniciada_em: quando('iniciada_em'),
  concluida_em: quando('concluida_em'),
  proxima_tentativa_em: quando('proxima_tentativa_em'),
  trabalho_id: uuid('trabalho_id'),
});

// ---------------------------------------------------------------------------------------------
// 0123 / 0124 — T-0227 (ADR 0089, RN-INT-24 a RN-INT-33): API REST própria do FDV e modo
// consumidor nativo do Macuxi ERP. Fonte única de modos e recursos ADR 0027 vem de @macuxi/platform-sdk.
// ---------------------------------------------------------------------------------------------
export { MODOS_INTEGRACAO_EMPRESA };
export const METODOS_IDEMPOTENCIA_API = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;
/** Os 14 recursos alinhados 1:1 com a ADR 0027 (fonte única em @macuxi/platform-sdk). */
export const RECURSOS_ERP_REST = RECURSOS_ALINHADOS_ADR_0027;
export const ESTADOS_WEBHOOK_RECEBIDO = ['recebido', 'processando', 'concluido', 'falhou'] as const;

/** Trava de exclusividade de modo de integração por empresa (RN-INT-24, RN-INT-33); ausência de linha = hub_proprio. */
export const empresaModo = integracao.table('empresa_modo', {
  ...comuns(),
  modo: text('modo', { enum: MODOS_INTEGRACAO_EMPRESA }).notNull().default('hub_proprio'),
  alterado_por_usuario_id: uuid('alterado_por_usuario_id'),
  alterado_em: quando('alterado_em').notNull().defaultNow(),
  motivo: text('motivo'),
  virada_iniciada_em: quando('virada_iniciada_em'),
  virada_concluida_em: quando('virada_concluida_em'),
  ultima_reconciliacao_em: quando('ultima_reconciliacao_em'),
  reconciliacao_ok: boolean('reconciliacao_ok').notNull().default(false),
});

/** Retenção de 24 h para Idempotency-Key das rotas REST unitárias do FDV (RN-INT-25). */
export const idempotenciaApi = integracao.table('idempotencia_api', {
  ...comuns(),
  conector_id: uuid('conector_id').notNull(),
  chave: text('chave').notNull(),
  metodo: text('metodo', { enum: METODOS_IDEMPOTENCIA_API }).notNull(),
  caminho: text('caminho').notNull(),
  hash_corpo: text('hash_corpo').notNull(),
  status_http: smallint('status_http').notNull(),
  resposta_json: jsonb('resposta_json'),
  expira_em: quando('expira_em').notNull().default(sql`now() + interval '24 hours'`),
});

/** Configuração e segredos cifrados (AES-256-GCM + HKDF) do modo consumidor Macuxi ERP (RN-INT-28, RN-INT-32); sem macuxi_leitura. */
export const conexaoErpRest = integracao.table('conexao_erp_rest', {
  ...comuns(),
  url_base: text('url_base').notNull(),
  conector_id: text('conector_id').notNull(),
  chave_api_prefixo: text('chave_api_prefixo').notNull(),
  chave_api_cifrada: bytea('chave_api_cifrada'),
  chave_api_iv: bytea('chave_api_iv'),
  chave_api_tag: bytea('chave_api_tag'),
  chave_versao: smallint('chave_versao'),
  webhook_segredo_prefixo: text('webhook_segredo_prefixo'),
  webhook_segredo_cifrado: bytea('webhook_segredo_cifrado'),
  webhook_segredo_iv: bytea('webhook_segredo_iv'),
  webhook_segredo_tag: bytea('webhook_segredo_tag'),
  webhook_segredo_anterior_cifrado: bytea('webhook_segredo_anterior_cifrado'),
  webhook_segredo_anterior_iv: bytea('webhook_segredo_anterior_iv'),
  webhook_segredo_anterior_tag: bytea('webhook_segredo_anterior_tag'),
  webhook_segredo_anterior_expira_em: quando('webhook_segredo_anterior_expira_em'),
  webhook_chave_versao: smallint('webhook_chave_versao'),
  cadencia_delta_min: smallint('cadencia_delta_min').notNull().default(15),
  webhook_ativo: boolean('webhook_ativo').notNull().default(false),
  ultimo_sincronismo_em: quando('ultimo_sincronismo_em'),
  ultimo_status: text('ultimo_status'),
  ultimo_teste_em: quando('ultimo_teste_em'),
  ultimo_teste_ok: boolean('ultimo_teste_ok'),
  pausado_em: quando('pausado_em'),
  motivo_pausa: text('motivo_pausa'),
  ativo: boolean('ativo').notNull().default(true),
});

/** Linha devolvida por `integracao.autenticar_webhook_erp(p_tenant_codigo)` (0124, ADR 0089 §3.3.2, RN-INT-30; nunca traz `chave_api_*`). */
export interface WebhookErpAutenticacao {
  tenant_id: string;
  conexao_id: string;
  modo: 'em_virada_validacao' | 'consumidor_erp_rest';
  pausado_em: Date | null;
  webhook_segredo_cifrado: Buffer;
  webhook_segredo_iv: Buffer;
  webhook_segredo_tag: Buffer;
  webhook_segredo_anterior_cifrado: Buffer | null;
  webhook_segredo_anterior_iv: Buffer | null;
  webhook_segredo_anterior_tag: Buffer | null;
  webhook_segredo_anterior_expira_em: Date | null;
  webhook_chave_versao: number;
}

/** Cursor delta por (tenant_id, recurso) para os 14 recursos da ADR 0027 (RN-INT-32). */
export const erpCursor = integracao.table('erp_cursor', {
  ...comuns(),
  conexao_id: uuid('conexao_id'),
  recurso: text('recurso', { enum: RECURSOS_ERP_REST }).notNull(),
  cursor_opaco: text('cursor_opaco'),
  servidor_em: quandoMs('servidor_em'),
  ultimo_sucesso_em: quando('ultimo_sucesso_em'),
  ultimo_erro_codigo: text('ultimo_erro_codigo'),
  tentativas_falha: smallint('tentativas_falha').notNull().default(0),
  proxima_tentativa_em: quando('proxima_tentativa_em'),
});

/** Idempotência por (tenant_id, webhook_id) e fila de webhooks recebidos do Macuxi ERP (RN-INT-30). */
export const webhookRecebido = integracao.table('webhook_recebido', {
  ...comuns(),
  conexao_id: uuid('conexao_id'),
  webhook_id: text('webhook_id').notNull(),
  evento_nome: text('evento_nome').notNull(),
  timestamp_s: bigint('timestamp_s', { mode: 'number' }),
  status: text('status', { enum: ESTADOS_WEBHOOK_RECEBIDO }).notNull().default('recebido'),
  payload: jsonb('payload'),
  tentativas: smallint('tentativas').notNull().default(0),
  recebido_em: quando('recebido_em').notNull().defaultNow(),
  processado_em: quando('processado_em'),
  erro: text('erro'),
});

// ---------------------------------------------------------------------------------------------
// 0130 — Frente F (ADR 0092, RN-INT-34 a RN-INT-41): Modo 3 — Compatibilidade Plug-and-Play maxPedido
// ---------------------------------------------------------------------------------------------
export const MODOS_TRATAMENTO_COMPAT = ['ativo', 'passivo'] as const;
export const DIRECOES_COMPAT = ['entrada', 'saida_retorno'] as const;
export const TIPOS_SEQUENCIA_COMPAT = ['pedido', 'cliente'] as const;
export const TIPOS_ORIGEM_COMPAT_STAGING = [
  'supervisor',
  'gerente',
  'marca',
  'embalagem',
  'produto_filial',
  'agregado',
  'similar',
  'praca',
  'regiao',
  'tabela_preco',
  'tabela_preco_cliente',
  'desconto',
  'promocao',
  'plano_cliente',
  'cobranca_cliente',
  'cobranca_plano',
  'cliente_base',
  'cliente_endereco',
  'cliente_vendedor',
  'cliente_credito',
  'contato',
  'cidade_ibge',
] as const;

/** Credencial Argon2id exclusiva do Modo 3 (RN-INT-36); SEM macuxi_leitura (TABELAS_SEM_LEITURA). */
export const compatCredencial = integracao.table('compat_credencial', {
  ...comuns(),
  login: text('login').notNull(),
  senha_hash: text('senha_hash'),
  versao_senha: integer('versao_senha').notNull().default(1),
  versao_pepper: smallint('versao_pepper').notNull().default(1),
  ativo: boolean('ativo').notNull().default(true),
  ultimo_login_em: quando('ultimo_login_em'),
  revogada_em: quando('revogada_em'),
});

/** Telemetria sem PII dos endpoints do Modo 3 para o Monitor de Compatibilidade (RN-INT-39). */
export const compatEndpointMetrica = integracao.table('compat_endpoint_metrica', {
  ...comuns(),
  endpoint: text('endpoint').notNull(),
  modo_tratamento: text('modo_tratamento', { enum: MODOS_TRATAMENTO_COMPAT }).notNull(),
  direcao: text('direcao', { enum: DIRECOES_COMPAT }).notNull().default('entrada'),
  ultima_chamada_em: quando('ultima_chamada_em').notNull().defaultNow(),
  total_chamadas: bigint('total_chamadas', { mode: 'number' }).notNull().default(0),
  total_registros: bigint('total_registros', { mode: 'number' }).notNull().default(0),
  ultimo_lote_registros: integer('ultimo_lote_registros').notNull().default(0),
  ultimo_status_http: smallint('ultimo_status_http').notNull().default(200),
});

/** Contador monotônico isolado por (tenant_id, tipo) para IDs inteiros de saída (RN-INT-40). */
export const compatSequencia = integracao.table('compat_sequencia', {
  ...comuns(),
  tipo: text('tipo', { enum: TIPOS_SEQUENCIA_COMPAT }).notNull(),
  ultimo_numero: bigint('ultimo_numero', { mode: 'number' }).notNull().default(100000),
});

/** Mapa BIGINT <-> UUID de pedidos por tenant para StatusPedidos / StatusCriticas (RN-INT-40). */
export const compatPedidoMapa = integracao.table('compat_pedido_mapa', {
  ...comuns(),
  id_pedido: bigint('id_pedido', { mode: 'number' }).notNull(),
  pedido_uuid: uuid('pedido_uuid').notNull(),
});

/** Mapa BIGINT <-> UUID de pré-cadastros de clientes por tenant para StatusClientes (RN-INT-40). */
export const compatClienteMapa = integracao.table('compat_cliente_mapa', {
  ...comuns(),
  id_cliente: bigint('id_cliente', { mode: 'number' }).notNull(),
  pre_cadastro_uuid: uuid('pre_cadastro_uuid').notNull(),
});

/** Staging isolado de resolução do Modo 3 (preço, IBGE, Caixa Master, hierarquia, pagamentos); SEM macuxi_leitura. */
export const compatStaging = integracao.table('compat_staging', {
  ...comuns(),
  tipo_origem: text('tipo_origem', { enum: TIPOS_ORIGEM_COMPAT_STAGING }).notNull(),
  chave_origem: text('chave_origem').notNull(),
  chave_pai: text('chave_pai'),
  dados: jsonb('dados').$type<Record<string, unknown>>().notNull(),
  hash_dados: text('hash_dados').notNull(),
  ativo: boolean('ativo').notNull().default(true),
});

/** Linha devolvida por `integracao.autenticar_compat_login(p_login)` (0130, ADR 0092, RN-INT-36). */
export interface CompatLoginAutenticacao {
  credencial_id: string;
  tenant_id: string;
  tenant_codigo: string;
  tenant_fuso: string;
  login: string;
  senha_hash: string;
  versao_senha: number;
  versao_pepper: number;
}

/** Item faturado vinculado a uma NF específica em `integracao.pedido_faturamento_nota.itens_json` (0134). */
export interface ItemFaturamentoNotaHub {
  sequencia: number;
  produto_external_id: string;
  quantidade: number;
  valor_cents: number;
}

/**
 * 0134 (Benchmark Mercos): notas fiscais faturadas por pedido no Hub de Integração, com `itens_json` por NF
 * para suportar estorno reversível quando uma NF específica é cancelada no ERP (recalculando o acumulado restante).
 * Fora do sync; RLS ativo e forçado.
 */
export const pedidoFaturamentoNota = integracao.table('pedido_faturamento_nota', {
  ...comuns(),
  pedido_uuid: uuid('pedido_uuid').notNull(),
  numero_nf: text('numero_nf').notNull(),
  serie_nf: text('serie_nf').notNull().default(''),
  emitida_em: quando('emitida_em'),
  total_cents: bigint('total_cents', { mode: 'number' }),
  itens_json: jsonb('itens_json').$type<ItemFaturamentoNotaHub[]>().notNull().default([]),
  faturada_em: quando('faturada_em').notNull(),
  cancelada_em: quando('cancelada_em'),
  cancelamento_motivo: text('cancelamento_motivo'),
});
