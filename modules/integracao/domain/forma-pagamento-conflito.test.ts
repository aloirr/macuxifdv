import { describe, expect, it } from 'vitest';
import { recusarFormasPagamentoEmConflito } from './forma-pagamento-conflito';

const linha = (indice: number, external_id: string, registro: Record<string, unknown>) => ({
  indice,
  external_id,
  registro,
});

describe('FDV-02 / RN-VEN-24 / RN-INT-04: recusarFormasPagamentoEmConflito (Monitor de Integração)', () => {
  it('não interfere em outras entidades além de forma_pagamento', () => {
    const ls = [linha(0, 'P-1', { codigo: 'A' }), linha(1, 'P-2', { codigo: 'A' })];
    expect(recusarFormasPagamentoEmConflito('prazo_pagamento', ls, [])).toEqual({ aceitas: ls, erros: [] });
  });

  it('FDV-02 / RN-VEN-24: duas formas ativas com mesmo código normalizado no mesmo lote recusam a segunda com regra_invalida reprocessável', () => {
    const r = recusarFormasPagamentoEmConflito(
      'forma_pagamento',
      [
        linha(0, 'FP-PIX-1', { codigo: 'pix', nome: 'Pix Principal' }),
        linha(1, 'FP-PIX-2', { codigo: ' PIX ', nome: 'Pix Duplicado' }),
      ],
      [],
    );
    expect(r.aceitas.map((l) => l.external_id)).toEqual(['FP-PIX-1']);
    expect(r.erros).toEqual([
      expect.objectContaining({
        indice: 1,
        external_id: 'FP-PIX-2',
        codigo: 'regra_invalida',
        campo: 'codigo',
        reprocessavel: true,
      }),
    ]);
    expect(r.erros[0]!.mensagem).toContain('PIX');
    expect(r.erros[0]!.mensagem).toContain('FP-PIX-1');
  });

  it('FDV-02 / RN-VEN-24: forma com código já ocupado por outra forma viva no Hub sob outro external_id é recusada', () => {
    const hub = [{ external_id: 'FP-BOL-ANTIGA', codigo: 'BOLETO' }];
    const r = recusarFormasPagamentoEmConflito(
      'forma_pagamento',
      [
        linha(0, 'FP-BOL-NOVA', { codigo: ' boleto ', nome: 'Boleto Conflito' }),
        linha(1, 'FP-DIN', { codigo: 'DINHEIRO', nome: 'Dinheiro' }),
      ],
      hub,
    );
    expect(r.aceitas.map((l) => l.external_id)).toEqual(['FP-DIN']);
    expect(r.erros).toEqual([
      expect.objectContaining({
        indice: 0,
        external_id: 'FP-BOL-NOVA',
        codigo: 'regra_invalida',
        campo: 'codigo',
        reprocessavel: true,
      }),
    ]);
    expect(r.erros[0]!.mensagem).toContain('BOLETO');
    expect(r.erros[0]!.mensagem).toContain('FP-BOL-ANTIGA');
  });

  it('FDV-02 / RN-VEN-24: atualização idempotente do mesmo external_id e linha inativa passam normalmente', () => {
    const hub = [{ external_id: 'FP-BOL', codigo: 'BOLETO' }];
    const r = recusarFormasPagamentoEmConflito(
      'forma_pagamento',
      [
        linha(0, 'FP-BOL', { codigo: ' boleto ', nome: 'Boleto Atualizado' }),
        linha(1, 'FP-OUTRA', { codigo: 'BOLETO', nome: 'Inativa', ativo: false }),
      ],
      hub,
    );
    expect(r.erros).toEqual([]);
    expect(r.aceitas).toHaveLength(2);
  });

  it('FDV-02 / RN-VEN-24: atualizar forma existente para código já ocupado por outro external_id no Hub é recusado', () => {
    const hub = [
      { external_id: 'FP-BOL', codigo: 'BOLETO' },
      { external_id: 'FP-PIX', codigo: 'PIX' },
    ];
    const r = recusarFormasPagamentoEmConflito(
      'forma_pagamento',
      [linha(0, 'FP-PIX', { codigo: 'BOLETO', nome: 'Troca Conflitante' })],
      hub,
    );
    expect(r.aceitas).toEqual([]);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatchObject({
      external_id: 'FP-PIX',
      codigo: 'regra_invalida',
      campo: 'codigo',
      reprocessavel: true,
    });
    expect(r.erros[0]!.mensagem).toContain('FP-BOL');
  });

  it('FDV-02 / RN-VEN-24: quando uma forma existente libera seu código no mesmo lote, outra pode assumi-lo', () => {
    const hub = [{ external_id: 'FP-1', codigo: 'PIX' }];
    const r = recusarFormasPagamentoEmConflito(
      'forma_pagamento',
      [
        linha(0, 'FP-1', { codigo: 'PIX_OLD', nome: 'Pix Antigo' }),
        linha(1, 'FP-2', { codigo: 'pix', nome: 'Pix Novo' }),
      ],
      hub,
    );
    expect(r.erros).toEqual([]);
    expect(r.aceitas.map((l) => l.external_id)).toEqual(['FP-1', 'FP-2']);
  });
});
