/**
 * Linhas do pull de CONTEÚDO e ESTOQUE do Catálogo (T-0052): `produto_atributo`, `sinonimo`, `deposito`, `estoque_saldo`
 * e `produto_conteudo`. Só pull (o servidor vence). Formato pedido ao banco-dados para a migração 0013 (tabelas no schema
 * `catalogo`) — até o provedor existir, o servidor responde 501 e o motor registra o aviso (ADR 0009 §7, D-2).
 * Colunas do banco em snake_case, instantes ISO UTC com microssegundos, `deleted_at` preenchido quando removida.
 */
import { z } from 'zod';
import { LIMITE_ARQUIVO_BYTES, LIMITES_ZIP_TETO } from '@macuxi/platform-sdk';
import { AplicacaoCadastro, REFERENCIAS_MAX_PRODUTO } from './busca';
import { FOTO_LOTE_ORDEM_MAX } from './fotos-lote';

const Base = {
  id: z.string().uuid(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
  external_id: z.string().nullable(),
};

/** Atributo técnico do produto (ERP ou BKO). Entra no índice FTS5 do aparelho (coluna `atributos`, peso 1). */
export const ProdutoAtributoSyncSchema = z.object({ ...Base, produto_id: z.string().uuid(), nome: z.string(), valor: z.string(), ordem: z.number().int().default(0) });
export type ProdutoAtributoSync = z.infer<typeof ProdutoAtributoSyncSchema>;

/** Grupo de sinônimos do tenant (RF-CAT-02): vale nos dois sentidos, inclusive na busca offline. */
export const SinonimoSyncSchema = z.object({ ...Base, termo: z.string(), sinonimos: z.array(z.string()), ativo: z.boolean() });
export type SinonimoSync = z.infer<typeof SinonimoSyncSchema>;

/** Depósito do ERP. Desde a T-0149 pertence a uma filial (`filial_id`, RN-CORE-39); o estoque da filial é a soma dos depósitos dela. */
export const DepositoSyncSchema = z.object({ ...Base, codigo: z.string(), nome: z.string(), ativo: z.boolean(), filial_id: z.string().uuid().optional() });
export type DepositoSync = z.infer<typeof DepositoSyncSchema>;

/** Saldo do ERP por produto e depósito (RN-CAT-07: `atualizado_em` = hora do saldo no ERP; reservas são do Vendedor; T-0245: previsão de chegada e OC). */
export const EstoqueSaldoSyncSchema = z.object({
  ...Base,
  produto_id: z.string().uuid(),
  deposito_id: z.string().uuid(),
  quantidade: z.number(),
  atualizado_em: z.string().nullable(),
  previsao_chegada_em: z.string().nullable().optional(),
  oc_numero: z.string().max(60).nullable().optional(),
  oc_quantidade_escala4: z.number().int().nonnegative().nullable().optional(),
});
export type EstoqueSaldoSync = z.infer<typeof EstoqueSaldoSyncSchema>;

/** T-0245 (0131): substitutos diretos do produto sem estoque, sincronizados para uso offline-first na montagem do pedido. */
export const ProdutoSimilarSyncSchema = z.object({
  ...Base,
  produto_id: z.string().uuid(),
  similar_produto_id: z.string().uuid(),
  ordem: z.number().int().min(0),
  motivo: z.string().max(120).nullable(),
  ativo: z.boolean(),
});
export type ProdutoSimilarSync = z.infer<typeof ProdutoSimilarSyncSchema>;

/** Maior lado da miniatura do produto no pull, em pixels (T-0097). */
export const LADO_MAX_MINIATURA_PX = 320;
/** Maior tamanho da miniatura baixada, em bytes (T-0097): acima disso o aparelho não baixa. */
export const BYTES_MAX_MINIATURA = 30 * 1024;

/**
 * Miniatura do produto (T-0097): referência à foto principal, baixada sob demanda pelo aparelho (nunca junto do pull).
 * `url` é relativa (`/v1/arquivos/<id>/miniatura`, autenticada) ou https externa. `versao` muda quando a foto muda (chave de cache).
 */
export const MiniaturaProdutoSchema = z.object({
  arquivo_id: z.string().uuid().nullable(),
  url: z.string().min(1).max(2000).refine((u) => u.startsWith('/v1/arquivos/') || u.startsWith('https://'), 'url deve ser /v1/arquivos/<id> ou https'),
  largura: z.number().int().positive().max(LADO_MAX_MINIATURA_PX),
  altura: z.number().int().positive().max(LADO_MAX_MINIATURA_PX),
  bytes_max: z.number().int().positive().max(BYTES_MAX_MINIATURA),
  versao: z.string().min(1).max(64),
});
export type MiniaturaProduto = z.infer<typeof MiniaturaProdutoSchema>;

/** RN-CAT-23: fotos por produto (o mesmo teto da ordem do lote, RN-CAT-14). */
export const FOTOS_PRODUTO_MAX = FOTO_LOTE_ORDEM_MAX;
/** Envio pelo BKO (galeria): o limite de upload da plataforma (`PUT /v1/arquivos/:id`), uma fonte só. */
export const BYTES_MAX_ENVIO_FOTO_PRODUTO = LIMITE_ARQUIVO_BYTES;
/** `bytes_max` do pull: o maior arquivo que a guarda pode ter para foto de produto, isto é, o teto da foto do lote por ZIP (RN-CAT-14), uma fonte só. O aparelho baixa a foto inteira até aqui. */
export const BYTES_MAX_FOTO_PRODUTO = LIMITES_ZIP_TETO.bytesEntradaMax;

/**
 * Uma foto da galeria no pull (T-0205, RN-CAT-23): só a referência; o aparelho baixa sob demanda.
 * `versao` muda só quando a FOTO muda (outra mídia), nunca ao reordenar: reordenar não baixa nada de novo.
 */
export const FotoGaleriaSyncSchema = z.object({
  midia_id: z.string().uuid(),
  ordem: z.number().int().min(1).max(FOTOS_PRODUTO_MAX),
  /** Miniatura 320 px (mesmo contrato da miniatura da principal; mesma regra de url). */
  miniatura: MiniaturaProdutoSchema,
  /** Foto inteira: `/v1/arquivos/<id>` (autenticada) ou https externa. */
  url: z.string().min(1).max(2000).refine((u) => u.startsWith('/v1/arquivos/') || u.startsWith('https://'), 'url deve ser /v1/arquivos/<id> ou https'),
  bytes_max: z.number().int().positive().max(BYTES_MAX_FOTO_PRODUTO),
  versao: z.string().min(1).max(64),
});
export type FotoGaleriaSync = z.infer<typeof FotoGaleriaSyncSchema>;

/** Conteúdo comercial da ficha (BKO, RF-CAT-07): texto, argumentos de venda, FAQ e destaque de campanha. */
export const ProdutoConteudoSyncSchema = z.object({
  ...Base,
  produto_id: z.string().uuid(),
  descricao: z.string().nullable(),
  argumentos: z.array(z.string()).default([]),
  faq: z.array(z.object({ pergunta: z.string(), resposta: z.string() })).default([]),
  campanha: z.boolean().default(false),
  /** RN-CAT-11: Aplicação (descrição 2); o provedor mapeia `aplicacoes → aplicacao`. Ausente = sem aplicação. */
  aplicacao: AplicacaoCadastro.nullable().optional(),
  /** Etiquetas curtas (posição, lado, "novo"): até 4 de até 20 caracteres (T-0085). */
  etiquetas: z.array(z.string().max(20)).max(4).optional(),
  /** Miniatura da foto principal (T-0097). Aditivo: ausente em APK/linha antiga; fora do teto vira null e não derruba a linha. */
  miniatura: MiniaturaProdutoSchema.nullish().catch(null),
  /** RN-CAT-23 (T-0205): galeria na ordem. Aditivo: ausente em servidor antigo. Foto inválida é descartada (a linha e as outras seguem); lista acima do teto vira null. */
  fotos: z
    .array(FotoGaleriaSyncSchema.nullable().catch(null))
    .max(FOTOS_PRODUTO_MAX)
    .transform((l) => l.filter((f): f is FotoGaleriaSync => f !== null))
    .nullish()
    .catch(null),
});
export type ProdutoConteudoSync = z.infer<typeof ProdutoConteudoSyncSchema>;

/**
 * Referência cruzada do produto (RN-CAT-09; T-0085 K4): até 32 por produto. `marca_id` é nulo ou o id em Marcas concorrentes
 * (`catalogo.marca_concorrente`). O `codigo_compacto` não vai ao aparelho: ele recalcula com `codigoCompacto`.
 */
export const ProdutoReferenciaSyncSchema = z.object({
  ...Base,
  produto_id: z.string().uuid(),
  marca_id: z.string().uuid().nullable(),
  codigo: z.string().min(1).max(30),
  ordem: z.number().int().min(1).max(REFERENCIAS_MAX_PRODUTO),
  /** Retrato do nome da marca (0034). Aditivo: ausente/nulo em APK antigo e em linha anterior à 0034 (a marca some só daquela referência). */
  marca_nome: z.string().nullish(),
});
export type ProdutoReferenciaSync = z.infer<typeof ProdutoReferenciaSyncSchema>;
