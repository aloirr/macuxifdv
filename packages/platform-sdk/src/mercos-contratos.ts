/**
 * Contratos canônicos aditivos do Benchmark Mercos (migração 0134, ADRs 0089/0094/0095):
 *  - Item 1: `valor_minimo_cents` em prazos/condições de pagamento (base sem ST/IPI);
 *  - Item 2: consulta de hashes SHA-256 das fotos atuais de um produto (evita reenvio ao S3);
 *  - Item 3: restrição e liberação de categorias por cliente (`restringir_categorias` + `categorias_liberadas_ids`);
 *  - Item 4: estorno reversível de faturamento de NF específica no retorno do pedido.
 *
 * Puro TypeScript + Zod (zero `node:*`, zero `Buffer`): roda na API, no BKO Web e nos apps mobile.
 */
import { z } from 'zod';

/** Regex canônica de hash SHA-256 em hexadecimal minúsculo (64 caracteres). */
export const PADRAO_SHA256_HEX = /^[0-9a-f]{64}$/;

/** Schema reutilizável de SHA-256 hex (normaliza espaços e caixa para minúsculas). */
export const Sha256HexSchema = z
  .string()
  .trim()
  .transform((s) => s.toLowerCase())
  .refine((s) => PADRAO_SHA256_HEX.test(s), {
    message: 'sha256 deve ter exatamente 64 dígitos hexadecimais',
  });

/** Schema de centavos não negativos (inteiro >= 0). */
export const CentavosNaoNegativosSchema = z
  .number()
  .int('Valor em centavos deve ser inteiro')
  .min(0, 'Valor em centavos não pode ser negativo');

// ---------------------------------------------------------------------------------------------------------------------
// Item 1 — valor_minimo_cents em prazo/condição de pagamento
// ---------------------------------------------------------------------------------------------------------------------

/** Padrão quando o prazo não define pedido mínimo (0 = sem valor mínimo). */
export const VALOR_MINIMO_PRAZO_PADRAO_CENTS = 0 as const;

/** Campos aditivos de valor mínimo de pedido em prazos de pagamento (base sem ST/IPI). */
export const PrazoPagamentoValorMinimoSchema = z.object({
  valor_minimo_cents: CentavosNaoNegativosSchema.default(VALOR_MINIMO_PRAZO_PADRAO_CENTS),
});
export type PrazoPagamentoValorMinimo = z.infer<typeof PrazoPagamentoValorMinimoSchema>;

/** Resultado canônico da validação de elegibilidade de prazo por valor mínimo do pedido. */
export const ElegibilidadePrazoValorMinimoSchema = z.object({
  prazo_id: z.string().min(1),
  elegivel: z.boolean(),
  valor_base_pedido_cents: CentavosNaoNegativosSchema,
  valor_minimo_cents: CentavosNaoNegativosSchema,
  faltante_cents: CentavosNaoNegativosSchema,
});
export type ElegibilidadePrazoValorMinimo = z.infer<typeof ElegibilidadePrazoValorMinimoSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Item 2 — Consulta de hashes SHA-256 das fotos atuais por produto
// ---------------------------------------------------------------------------------------------------------------------

/** Metadados de uma foto ativa de produto para deduplicação antes de envio ao S3. */
export const FotoProdutoHashItemSchema = z.object({
  midia_id: z.string().uuid(),
  arquivo_id: z.string().uuid().nullable(),
  ordem: z.number().int().min(1),
  principal: z.boolean(),
  sha256: Sha256HexSchema.nullable(),
  atualizado_em: z.string().datetime({ offset: true }).optional(),
});
export type FotoProdutoHashItem = z.infer<typeof FotoProdutoHashItemSchema>;

/** Resposta canônica de consulta de hashes das fotos de um produto (`GET .../fotos-hash`). */
export const ConsultaFotosHashRespostaSchema = z.object({
  produto_id: z.string().uuid(),
  produto_external_id: z.string().trim().min(1).max(200).nullable().optional(),
  total_fotos: z.number().int().min(0),
  hashes: z.array(Sha256HexSchema),
  fotos: z.array(FotoProdutoHashItemSchema),
});
export type ConsultaFotosHashResposta = z.infer<typeof ConsultaFotosHashRespostaSchema>;

/** Payload aditivo de foto com hash SHA-256 opcional (para skip de upload no integrador). */
export const FotoProdutoComHashSchema = z.object({
  ordem: z.number().int().min(1).max(50).optional(),
  principal: z.boolean().optional(),
  sha256: Sha256HexSchema.nullable().optional(),
  url: z.string().url().max(2000).nullable().optional(),
});
export type FotoProdutoComHash = z.infer<typeof FotoProdutoComHashSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Item 3 — Restrição/Liberação de categorias por cliente
// ---------------------------------------------------------------------------------------------------------------------

/** Limite máximo de categorias liberadas enviadas em um único payload de cliente. */
export const MAX_CATEGORIAS_LIBERADAS_CLIENTE = 500 as const;

/** Campos aditivos de restrição/liberação de categorias no cadastro de cliente. */
export const ClienteCategoriasRestricaoSchema = z.object({
  restringir_categorias: z.boolean().default(false),
  /** Lista de IDs (UUID interno ou external_id no Hub) das categorias liberadas para o cliente. */
  categorias_liberadas_ids: z
    .array(z.string().trim().min(1).max(200))
    .max(MAX_CATEGORIAS_LIBERADAS_CLIENTE)
    .optional(),
});
export type ClienteCategoriasRestricao = z.infer<typeof ClienteCategoriasRestricaoSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Item 4 — Estorno reversível de faturamento de NF no retorno do pedido
// ---------------------------------------------------------------------------------------------------------------------

/** Item opcional detalhado no estorno de NF (quando não informado, estorna integralmente os itens gravados da NF). */
export const ItemEstornoFaturamentoSchema = z.object({
  sequencia: z.number().int().min(1),
  produto_external_id: z.string().trim().min(1).max(200).optional(),
  quantidade: z.number().positive(),
  valor_cents: CentavosNaoNegativosSchema.optional(),
});
export type ItemEstornoFaturamento = z.infer<typeof ItemEstornoFaturamentoSchema>;

/**
 * Payload aditivo de estorno/cancelamento de uma NF específica no retorno do pedido.
 * Identifica a NF por `(numero_nf, serie_nf)` para estornar exatamente suas quantidades sem afetar outras NFs ativas.
 */
export const EstornoFaturamentoNotaSchema = z.object({
  numero_nf: z.string().trim().min(1).max(60),
  serie_nf: z.string().trim().max(20).nullable().optional().default(''),
  cancelada_em: z.string().datetime({ offset: true }).optional(),
  motivo: z.string().trim().min(1).max(300).nullable().optional(),
  itens: z.array(ItemEstornoFaturamentoSchema).max(500).optional(),
});
export type EstornoFaturamentoNota = z.infer<typeof EstornoFaturamentoNotaSchema>;

/** Status aditivo de retorno do ERP para cancelamento/estorno reversível de NF específica. */
export const STATUS_RETORNO_ESTORNO_FATURAMENTO = 'faturamento_estornado' as const;
