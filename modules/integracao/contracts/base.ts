/**
 * Primitivas do contrato canônico do Hub `/integracao/v1` (RN-INT-09).
 *
 * - dinheiro em centavos inteiros, sufixo `_cents` (igual ao Core);
 * - datas-hora ISO 8601 em UTC, sempre com `Z` (`2026-10-31T14:00:00Z`); datas civis `AAAA-MM-DD`;
 * - `external_id` obrigatório em todo registro (chave do registro no ERP);
 * - campo novo **opcional** é compatível; qualquer outra mudança vira `/v2` com ADR.
 * Os objetos NÃO são `strict`: campo desconhecido é ignorado (compatibilidade para frente).
 */
import { z } from 'zod';
import { EXTERNAL_ID_REST_MAX, PREFIXO_API_REST_CANONICO } from '@macuxi/platform-sdk';

export const VERSAO_CONTRATO = 'v1' as const;
/** ADR 0072: versões aceitas na ENTRADA (`POST /lotes`); a saída (pedidos/clientes pendentes) segue com `VERSAO_CONTRATO`. */
export const VERSOES_CONTRATO_ENTRADA = ['v1', 'v2'] as const;
export const API_PREFIX_INTEGRACAO = PREFIXO_API_REST_CANONICO;

/** Limite padrão de registros por lote (RN-INT-01); o tenant pode parametrizar. */
export const LIMITE_REGISTROS_LOTE = 5000;
/**
 * Tamanho máximo do `external_id` (aceita chaves compostas como `TAB01:SKU123:DEP2`). T-0027: 200 caracteres nos dois lados
 * (registro, cursor e linha inválida do Conector), igual à coluna `lote_linha_erro.external_id`. Subir o máximo é compatível
 * com `v1` (RN-INT-09): o que valia continua valendo.
 */
export const EXTERNAL_ID_MAX = EXTERNAL_ID_REST_MAX;
/** Paradas por rota (cabe no registro sem estourar o corpo do lote). */
export const PARADAS_MAX = 500;
/** Contatos por cliente. */
export const CONTATOS_MAX = 20;

export const ExternalId = z
  .string({ required_error: 'external_id é obrigatório' })
  .trim()
  .min(1, 'external_id é obrigatório')
  .max(EXTERNAL_ID_MAX, `external_id aceita até ${EXTERNAL_ID_MAX} caracteres`);
export type ExternalId = z.infer<typeof ExternalId>;

/** Centavos inteiros (nunca float). */
export const Centavos = z.number().int('valor em centavos deve ser inteiro');
export const CentavosNaoNegativos = Centavos.nonnegative('valor em centavos não pode ser negativo');

/** Instante ISO 8601 em UTC com `Z`. */
export const DataHoraUtc = z.string().datetime({ message: 'data-hora deve ser ISO 8601 em UTC (terminando em Z)' });
export type DataHoraUtc = z.infer<typeof DataHoraUtc>;

/** Data civil `AAAA-MM-DD` (existente no calendário). */
export const DataCivil = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'data deve estar no formato AAAA-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'data inexistente no calendário');

export const Texto = (max = 200) => z.string().trim().min(1, 'texto não pode ser vazio').max(max, `texto aceita até ${max} caracteres`);
export const TextoOpcional = (max = 200) => z.string().trim().max(max, `texto aceita até ${max} caracteres`).nullish();

/** Quantidade (unidades do ERP). Pode ser fracionária; o ERP define a precisão. */
export const Quantidade = z.number().finite('quantidade deve ser um número finito');

export const Uuid = z.string().uuid('UUID inválido');

/** Campos comuns a todo registro vindo do ERP (RN-INT-02, RN-INT-05, RN-INT-09). */
export const RegistroBase = z.object({
  external_id: ExternalId,
  /** Instante da última alteração no ERP; alimenta o cursor de delta (RN-INT-05). */
  alterado_em: DataHoraUtc,
  /** `false` inativa o registro no Macuxi (nunca apaga). Ausente = ativo. */
  ativo: z.boolean().default(true),
});

/**
 * RN-INT-15 (aditivo no v1, RN-INT-09): "% Acres.Fin." do ERP. Negativo = desconto (à vista = -1,71). De -99,99 a +99,99, 2 casas.
 * Ausente ou nulo = 0 (sem ajuste). Fonte única da faixa para o prazo (Hub -> Macuxi) e para o pagamento do pedido (Macuxi -> ERP).
 */
export const PercentualAjuste = z
  .number()
  .min(-99.99, 'percentual_ajuste deve ficar entre -99,99 e 99,99')
  .max(99.99, 'percentual_ajuste deve ficar entre -99,99 e 99,99')
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'percentual_ajuste aceita no máximo 2 casas decimais');

/** `GET /pedidos/pendentes` e `GET /clientes/pendentes`: itens por chamada (padrão e teto). */
export const LIMITE_PEDIDOS_POLL_PADRAO = 50;
export const LIMITE_PEDIDOS_POLL_MAX = 100;

/** ADR 0076: conta da quantidade em inteiro de 1/10.000 (sem float); o Conector 1.6.0 soma os itens faturados por aqui. */
export { quantidadeDaEscala, quantidadeEmEscala, somarQuantidades } from '@macuxi/comum/quantidade';
