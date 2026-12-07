import { describe, expect, it } from 'vitest';
import {
  CONSULTA_FORMAS_PAGAMENTO,
  FormaPagamentoConsultaSchema,
  FormasPagamentoEntradaSchema,
  FormasPagamentoSaidaSchema,
  type FormaPagamentoConsulta,
  type FormasPagamentoEntrada,
  type FormasPagamentoSaida,
} from './index';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';

describe('FDV-02 / RN-VEN-24: contrato CONSULTA_FORMAS_PAGAMENTO', () => {
  it('exporta vendedor.formas_pagamento@1 a partir de contracts/index.ts com entrada estrita e saída contendo id, external_id, codigo, nome e ativo', () => {
    expect(CONSULTA_FORMAS_PAGAMENTO.nome).toBe('vendedor.formas_pagamento@1');
    expect(CONSULTA_FORMAS_PAGAMENTO.modulo).toBe('vendedor');

    const entrada: FormasPagamentoEntrada = FormasPagamentoEntradaSchema.parse({});
    expect(entrada).toEqual({});
    expect(FormasPagamentoEntradaSchema.safeParse({ extra: 1 }).success).toBe(false);

    const itemManual: FormaPagamentoConsulta = FormaPagamentoConsultaSchema.parse({
      id: ID_1,
      external_id: null,
      codigo: 'BOLETO',
      nome: 'Boleto bancário',
      ativo: true,
    });
    const itemErp: FormaPagamentoConsulta = FormaPagamentoConsultaSchema.parse({
      id: ID_2,
      external_id: 'FP-PIX',
      codigo: 'PIX',
      nome: 'Pix',
      ativo: false,
    });

    const saida: FormasPagamentoSaida = FormasPagamentoSaidaSchema.parse({
      formas: [itemManual, itemErp],
    });
    expect(saida.formas).toEqual([
      { id: ID_1, external_id: null, codigo: 'BOLETO', nome: 'Boleto bancário', ativo: true },
      { id: ID_2, external_id: 'FP-PIX', codigo: 'PIX', nome: 'Pix', ativo: false },
    ]);
  });

  it('rejeita item sem id UUID válido ou sem external_id explícito (string ou null)', () => {
    expect(
      FormasPagamentoSaidaSchema.safeParse({
        formas: [{ id: 'nao-uuid', external_id: null, codigo: 'BOLETO', nome: 'Boleto', ativo: true }],
      }).success,
    ).toBe(false);
    expect(
      FormasPagamentoSaidaSchema.safeParse({
        formas: [{ id: ID_1, codigo: 'BOLETO', nome: 'Boleto', ativo: true }],
      }).success,
    ).toBe(false);
  });
});
