import type { ConsultaCnpjResposta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import {
  aplicarCepNoCadastro,
  completarCadastro,
  contarCamposAlteradosCadastro,
  textoCamposAlteradosCadastro,
  type FormEmpresaCadastro,
} from './empresa-bko';

const FORM_VAZIO: FormEmpresaCadastro = {
  razao_social: 'Empresa Teste Ltda',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  municipio: '',
  uf: '',
  cep: '69053000',
  telefone: '',
  email: '',
  inscricao_estadual: '',
};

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

describe('T-0236: CEP e contador de alterações em Empresa › Dados cadastrais (BKO)', () => {
  it('aplicarCepNoCadastro preenche Logradouro, Bairro, Município, UF e formata o CEP sem mutar o original', () => {
    const atualizado = aplicarCepNoCadastro(FORM_VAZIO, {
      logradouro: 'Avenida Constantino Nery',
      bairro: 'Chapada',
      cidade: 'Manaus',
      uf: 'am',
    });
    expect(atualizado).toEqual({
      ...FORM_VAZIO,
      cep: '69053-000',
      logradouro: 'Avenida Constantino Nery',
      bairro: 'Chapada',
      municipio: 'Manaus',
      uf: 'AM',
    });
    expect(FORM_VAZIO.logradouro).toBe('');
  });

  it('aplicarCepNoCadastro preserva logradouro e bairro quando o CEP único de cidade retorna vazios', () => {
    const comRua = { ...FORM_VAZIO, logradouro: 'Rua Principal', bairro: 'Centro' };
    const atualizado = aplicarCepNoCadastro(comRua, {
      logradouro: '',
      bairro: '',
      cidade: 'Iranduba',
      uf: 'AM',
    });
    expect(atualizado.logradouro).toBe('Rua Principal');
    expect(atualizado.bairro).toBe('Centro');
    expect(atualizado.municipio).toBe('Iranduba');
    expect(atualizado.uf).toBe('AM');
  });

  it('conta e formata campos alterados ignorando espaços nas pontas', () => {
    expect(contarCamposAlteradosCadastro(FORM_VAZIO, { ...FORM_VAZIO, razao_social: '  Empresa Teste Ltda  ' })).toBe(0);
    expect(textoCamposAlteradosCadastro(0)).toBe('');
    const um = { ...FORM_VAZIO, bairro: 'Centro' };
    expect(contarCamposAlteradosCadastro(um, FORM_VAZIO)).toBe(1);
    expect(textoCamposAlteradosCadastro(1)).toBe('1 campo alterado');
    const dois = { ...um, uf: 'AM' };
    expect(contarCamposAlteradosCadastro(dois, FORM_VAZIO)).toBe(2);
    expect(textoCamposAlteradosCadastro(2)).toBe('2 campos alterados');
  });
});
