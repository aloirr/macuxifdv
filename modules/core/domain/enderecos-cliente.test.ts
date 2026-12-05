import { describe, expect, it } from 'vitest';
import {
  codigoIbgeCoerente,
  copiarEnderecoPrincipal,
  enderecosIguais,
  formularioDoEnderecoIbge,
  normalizarEnderecoParaBanco,
  payloadDoEnderecoIbge,
  resolverTresEnderecosDoCliente,
} from './enderecos-cliente';

const MANAUS = {
  codigo_uf: '13',
  uf: 'AM',
  codigo_municipio: '1302603',
  municipio: 'Manaus',
  bairro: 'Centro',
  cep: '69010-001',
  logradouro: 'Av. Eduardo Ribeiro',
  numero: '500',
  complemento: 'Sala 2',
};

describe('RN-CORE-97: 3 endereços do cliente com IBGE', () => {
  it('RN-CORE-97: copiarEnderecoPrincipal replica integralmente UF, códigos IBGE, município, bairro e logradouro', () => {
    const copia = copiarEnderecoPrincipal(MANAUS);
    expect(copia).toEqual(MANAUS);
    expect(copia).not.toBe(MANAUS);
    expect(enderecosIguais(MANAUS, copia)).toBe(true);
  });

  it('RN-CORE-97: valida coerência entre codigo_uf (2 dígitos) e codigo_municipio (7 dígitos)', () => {
    expect(codigoIbgeCoerente('13', '1302603')).toBe(true);
    expect(codigoIbgeCoerente('35', '1302603')).toBe(false);
    expect(codigoIbgeCoerente('1', '1302603')).toBe(false);
    expect(codigoIbgeCoerente('13', '13026')).toBe(false);
    expect(codigoIbgeCoerente('', '')).toBe(true);
  });

  it('RN-CORE-97: deriva codigo_uf dos 2 primeiros dígitos de codigo_municipio quando ausente', () => {
    const form = formularioDoEnderecoIbge({ codigo_municipio: '1302603', uf: 'am', cidade: 'Manaus', logradouro: 'Rua A' });
    expect(form.codigo_uf).toBe('13');
    expect(form.uf).toBe('AM');
    const persistivel = normalizarEnderecoParaBanco('principal', {
      codigo_municipio: '1302603',
      uf: 'am',
      municipio: 'Manaus',
      logradouro: 'Rua A',
      cep: '69010-001',
    });
    expect(persistivel).toMatchObject({
      tipo: 'principal',
      codigo_uf: '13',
      codigo_municipio: '1302603',
      uf: 'AM',
      cidade: 'Manaus',
      cep: '69010001',
      principal: true,
    });
  });

  it('RN-CORE-97: resolverTresEnderecosDoCliente replica o principal quando mesmo_que_principal = true em cobrança e entrega', () => {
    const tres = resolverTresEnderecosDoCliente({
      endereco_principal: payloadDoEnderecoIbge(MANAUS),
      endereco_cobranca: { mesmo_que_principal: true },
      endereco_entrega: {
        codigo_uf: '13',
        uf: 'AM',
        codigo_municipio: '1302603',
        municipio: 'Manaus',
        bairro: 'Distrito Industrial',
        cep: '69075-000',
        logradouro: 'Av. Buriti',
        numero: '1200',
      },
    });
    expect(tres.map((e) => e.tipo)).toEqual(['principal', 'cobranca', 'entrega']);
    expect(tres[0]!.principal).toBe(true);
    expect(tres[1]!.principal).toBe(false);
    expect(tres[1]!.logradouro).toBe('Av. Eduardo Ribeiro');
    expect(tres[1]!.codigo_municipio).toBe('1302603');
    expect(tres[2]!.bairro).toBe('Distrito Industrial');
    expect(tres[2]!.cep).toBe('69075000');
  });
});
