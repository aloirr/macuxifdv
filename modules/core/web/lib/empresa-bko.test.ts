import type { ConsultaCnpjResposta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { completarCadastro } from './empresa-bko';

describe('ADR 0075: a Receita completa só o rascunho', () => {
  it('preserva o que já foi digitado e ignora CNPJ e nome fantasia', () => {
    const form = {
      razao_social: 'Razão digitada',
      logradouro: 'Rua digitada',
      numero: null,
      complemento: null,
      bairro: null,
      municipio: null,
      uf: null,
      cep: null,
      telefone: null,
      email: 'antes@example.test',
      inscricao_estadual: 'IE digitada',
    };
    const consulta: ConsultaCnpjResposta = {
      cnpj: '11222333000181',
      razao_social: 'Razão da consulta',
      nome_fantasia: 'Marca da consulta',
      endereco: { logradouro: 'Outra rua', numero: '45', complemento: null, bairro: 'Centro' },
      municipio: 'Manaus',
      uf: 'AM',
      cep: '69000000',
      telefone: null,
      email: 'outro@example.test',
      fonte: 'brasilapi',
      situacao_cadastral: 'ativa',
      cnae_principal: null,
    };
    const novo = completarCadastro(form, consulta);
    expect(novo).toEqual({
      ...form,
      numero: '45',
      bairro: 'Centro',
      municipio: 'Manaus',
      uf: 'AM',
      cep: '69000000',
    });
    expect(form.numero).toBeNull();
    expect(completarCadastro(novo, consulta)).toEqual(novo);
  });
});
