import { describe, expect, it } from 'vitest';
import { dadosDoErroDeLinha, dadosDoMapeamento } from './colunas-dados';

describe('RF-INT-04, RN-INT-08: dados próprios para colunas (sem " · ")', () => {
  it('RN-INT-08: o de-para separa o tipo e o código do ERP', () => {
    const d = dadosDoMapeamento({ tipo: 'deposito', codigo_erp: 'D-01' });
    expect(d.codigoErp).toBe('D-01');
    expect(d.tipo).not.toContain('·');
    expect(d.tipo.length).toBeGreaterThan(0);
  });

  it('RF-INT-04: o erro de linha separa external_id, campo e código, e marca o que o Conector informou', () => {
    expect(dadosDoErroDeLinha({ external_id: 'C1', campo: 'razao_social', codigo: 'campo_obrigatorio', origem: 'hub' })).toEqual({
      externalId: 'C1', campo: 'razao_social', codigo: 'campo_obrigatorio', informadoPeloConector: false,
    });
    expect(dadosDoErroDeLinha({ external_id: null, campo: null, codigo: 'registro_invalido', origem: 'conector' })).toEqual({
      externalId: '', campo: '', codigo: 'registro_invalido', informadoPeloConector: true,
    });
  });
});
