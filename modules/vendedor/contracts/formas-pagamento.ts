/**
 * Formas de pagamento e prazos (T-0089, FDV-02; RN-VEN-24): consulta `vendedor.formas_pagamento@1` (só na API, para a ficha
 * do cliente do BKO do Core, De-para e conferência de unicidade no Hub, ADR 0019/0012) e a leitura do BKO de Parâmetros →
 * Formas de pagamento e prazos (só consulta: os dados vêm do ERP, ADR 0072).
 */
import { z } from 'zod';
import { definirConsulta } from '@macuxi/platform-sdk';
import { Id, IsoDateTime } from '@macuxi/core/contracts';
import { PercentualAjuste } from '@macuxi/integracao/contracts';

export const FormasPagamentoEntradaSchema = z.object({}).strict();
export type FormasPagamentoEntrada = z.infer<typeof FormasPagamentoEntradaSchema>;

export const FormaPagamentoConsultaSchema = z.object({
  id: z.string().uuid(),
  external_id: z.string().nullable(),
  codigo: z.string(),
  nome: z.string(),
  ativo: z.boolean(),
});
export type FormaPagamentoConsulta = z.infer<typeof FormaPagamentoConsultaSchema>;

export const FormasPagamentoSaidaSchema = z.object({
  formas: z.array(FormaPagamentoConsultaSchema),
});
export type FormasPagamentoSaida = z.infer<typeof FormasPagamentoSaidaSchema>;

export const CONSULTA_FORMAS_PAGAMENTO = definirConsulta({
  nome: 'vendedor.formas_pagamento@1',
  entrada: FormasPagamentoEntradaSchema,
  saida: FormasPagamentoSaidaSchema,
});

const Codigo = z.string().trim().min(1).max(20);

/** Forma de pagamento para o BKO. */
export const FormaPagamento = z.object({
  id: Id,
  codigo: Codigo,
  nome: z.string().trim().min(1).max(60),
  ativo: z.boolean(),
  ordem: z.number().int(),
  external_id: z.string().nullable(),
  updated_at: IsoDateTime,
});
export type FormaPagamento = z.infer<typeof FormaPagamento>;

export const PrazoPagamento = z.object({
  id: Id,
  forma_pagamento_id: Id,
  codigo: Codigo,
  descricao: z.string().min(1).max(60),
  parcelas_dias: z.array(z.number().int().min(0).max(365)).min(1).max(24),
  prazo_medio_dias: z.number().int().min(0).max(365),
  /** RN-VEN-46: "Desc./Acrésc. (%)" do ERP, somente leitura no BKO. Ausente = 0. */
  percentual_ajuste: PercentualAjuste.optional(),
  /** RN-VEN-48 (Benchmark Mercos, 0134): valor mínimo do pedido em centavos (base sem ST/IPI); ausente/0 = sem mínimo. */
  valor_minimo_cents: z.number().min(0).optional(),
  ativo: z.boolean(),
  ordem: z.number().int(),
  external_id: z.string().nullable(),
  updated_at: IsoDateTime,
});
export type PrazoPagamento = z.infer<typeof PrazoPagamento>;

export const FormasEPrazosResposta = z.object({ formas: z.array(FormaPagamento), prazos: z.array(PrazoPagamento) });
export type FormasEPrazosResposta = z.infer<typeof FormasEPrazosResposta>;
