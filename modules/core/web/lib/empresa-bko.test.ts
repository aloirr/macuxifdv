import type { ConsultaCnpjResposta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import {
  alternarIsentoInscricaoEstadual,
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
  porte: '',
};

describe('ADR 0075: a Receita completa só o rascunho', () => {
  it('preserva o que já foi digitado, preenche porte quando vazio e ignora CNPJ e nome fantasia', () => {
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
      porte: null,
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
      porte: 'EPP',
    };
    const novo = completarCadastro(form, consulta);
    expect(novo).toEqual({
      ...form,
      numero: '45',
      bairro: 'Centro',
      municipio: 'Manaus',
      uf: 'AM',
      cep: '69000000',
      porte: 'EPP',
    });
    expect(form.numero).toBeNull();
    expect(completarCadastro(novo, consulta)).toEqual(novo);
  });
});

describe('T-0237: alternância do checkbox Isento da Inscrição estadual', () => {
  it('marca ISENTO preservando valor numérico anterior e restaura ao desmarcar', () => {
    const marcado = alternarIsentoInscricaoEstadual('041234567', '', true);
    expect(marcado).toEqual({ inscricao_estadual: 'ISENTO', ultimoNumerico: '041234567' });
    const desmarcado = alternarIsentoInscricaoEstadual(marcado.inscricao_estadual, marcado.ultimoNumerico, false);
    expect(desmarcado).toEqual({ inscricao_estadual: '041234567', ultimoNumerico: '041234567' });
    // quando já carregou como ISENTO sem valor numérico anterior, desmarcar limpa para vazio
    expect(alternarIsentoInscricaoEstadual('ISENTO', '', false)).toEqual({ inscricao_estadual: '', ultimoNumerico: '' });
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
    const dois = { ...um, porte: 'ME' };
    expect(contarCamposAlteradosCadastro(dois, FORM_VAZIO)).toBe(2);
    expect(textoCamposAlteradosCadastro(2)).toBe('2 campos alterados');
  });
});
