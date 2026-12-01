import { describe, expect, it } from 'vitest';
import * as apiDoCore from './index';

describe('RN-CORE-75: leitores de CEP expostos na API do Core (T-0213)', () => {
  it('RN-CORE-75: `cepDaBrasilApi` e `cepDoViaCep` saem de `modules/core/api` e normalizam um corpo fictício', () => {
    expect(typeof apiDoCore.cepDaBrasilApi).toBe('function');
    expect(typeof apiDoCore.cepDoViaCep).toBe('function');
    expect(apiDoCore.cepDaBrasilApi({ state: 'am', city: 'Cidade Exemplo', neighborhood: 'Centro', street: 'Rua Exemplo' })).toEqual({
      logradouro: 'Rua Exemplo',
      bairro: 'Centro',
      cidade: 'Cidade Exemplo',
      uf: 'AM',
    });
    expect(apiDoCore.cepDoViaCep({ logradouro: 'Rua Exemplo', bairro: 'Centro', localidade: 'Cidade Exemplo', uf: 'AM' })).toEqual({
      logradouro: 'Rua Exemplo',
      bairro: 'Centro',
      cidade: 'Cidade Exemplo',
      uf: 'AM',
    });
    expect(apiDoCore.cepDoViaCep({ erro: true })).toBeNull();
  });
});
