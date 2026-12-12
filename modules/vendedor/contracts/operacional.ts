import { IsoDateTime } from '@macuxi/core/contracts';
import { z } from 'zod';

/** Retrato do pedido compartilhado pelo detalhe REST e pela linha de sincronização. */
export const camposDoRetornoOperacional = {
  // --- T-0242 (aditivo): estágio operacional, críticas estruturadas e cortes devolvidos pelo ERP ---
  posicao_operacional: z
    .enum(['pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'])
    .nullable()
    .optional(),
  criticas_erp: z
    .array(
      z.object({
        codigo: z.string(),
        severidade: z.enum(['info', 'aviso', 'erro']),
        mensagem: z.string(),
        sequencia_item: z.number().int().positive().optional(),
        registrado_em: IsoDateTime,
      }),
    )
    .nullable()
    .optional(),
  itens_cortados_erp: z
    .array(
      z.object({
        sequencia: z.number().int().positive(),
        produto_external_id: z.string(),
        quantidade_pedida: z.number().finite().positive(),
        quantidade_atendida: z.number().finite().nonnegative(),
        quantidade_cortada: z.number().finite().positive(),
        motivo: z.string(),
      }),
    )
    .nullable()
    .optional(),
};
