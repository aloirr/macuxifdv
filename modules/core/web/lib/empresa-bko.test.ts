import type { ConsultaCnpjResposta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import {
  alternarIsentoInscricaoEstadual,
  aplicarCepNoCadastro,
  completarCadastro,
  contarCamposAlteradosCadastro,
  contarCamposPreenchidosReceita,
  ERRO_NUMERO_EMPRESA,
  formatarUltimaConsultaReceita,
  paraFormEmpresaCadastro,
  validarFormularioEmpresaDados,
  validarNumeroEmpresaCadastro,
  type FormEmpresaCadastro,
} from './empresa-bko';

const FORM_VAZIO: FormEmpresaCadastro = {
  razao_social: 'Empresa Teste Ltda',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  municipio: '',
  municipio_ibge: '',
  uf: '',
  cep: '69053000',
  telefone: '',
  email: '',
  inscricao_estadual: '',
  porte: '',
  regime_tributario: '',
  cnae_principal: '',
  cnae_principal_descricao: '',
  cnae_secundarios: '',
  situacao_cadastral: '',
  situacao_cadastral_data: '',
  data_abertura: '',
  natureza_juridica: '',
  receita_consultada_em: '',
};

describe('ADR 0075: a Receita completa só o rascunho', () => {
  it('preserva o que já foi digitado, preenche porte e campos da Receita quando vazios e ignora CNPJ e nome fantasia', () => {
    const form = {
      razao_social: 'Razão digitada',
      logradouro: 'Rua digitada',
      numero: null,
      complemento: null,
      bairro: null,
      municipio: null,
      municipio_ibge: null,
      uf: null,
      cep: null,
      telefone: null,
      email: 'antes@example.test',
      inscricao_estadual: 'IE digitada',
      porte: null,
      regime_tributario: null,
      cnae_principal: null,
      cnae_principal_descricao: null,
      cnae_secundarios: null,
      situacao_cadastral: null,
      situacao_cadastral_data: null,
      data_abertura: null,
      natureza_juridica: null,
      receita_consultada_em: null,
    };
    const consulta: ConsultaCnpjResposta = {
      cnpj: '11222333000181',
      razao_social: 'Razão da consulta',
      nome_fantasia: 'Marca da consulta',
      endereco: { logradouro: 'Outra rua', numero: '45', complemento: null, bairro: 'Centro' },
      municipio: 'Manaus',
      municipio_ibge: '1302603',
      uf: 'AM',
      cep: '69000000',
      telefone: null,
      email: 'outro@example.test',
      fonte: 'brasilapi',
      situacao_cadastral: 'ativa',
      situacao_cadastral_data: '2020-05-10',
      data_abertura: '2018-01-15',
      natureza_juridica: '206-2 - Sociedade Empresária Limitada',
      cnae_principal: { codigo: '4530703', descricao: 'Comércio a varejo de peças' },
      cnae_secundarios: [{ codigo: '4530701', descricao: 'Comércio por atacado' }],
      porte: 'EPP',
      regime_tributario: 'simples',
    };
    const consultadoEm = '2026-12-05T14:00:00.000Z';
    const novo = completarCadastro(form, consulta, consultadoEm);
    expect(novo).toEqual({
      ...form,
      numero: '45',
      bairro: 'Centro',
      municipio: 'Manaus',
      municipio_ibge: '1302603',
      uf: 'AM',
      cep: '69000-000',
      porte: 'EPP',
      regime_tributario: 'simples',
      cnae_principal: '4530-7/03',
      cnae_principal_descricao: 'Comércio a varejo de peças',
      cnae_secundarios: '4530-7/01 — Comércio por atacado',
      situacao_cadastral: 'Ativa',
      situacao_cadastral_data: '2020-05-10',
      data_abertura: '2018-01-15',
      natureza_juridica: '206-2 - Sociedade Empresária Limitada',
      receita_consultada_em: consultadoEm,
    });
    expect(form.numero).toBeNull();
    expect(completarCadastro(novo, consulta, consultadoEm)).toEqual(novo);

    const formAntes = paraFormEmpresaCadastro({ razao_social: 'Razão digitada', cep: '69053000', porte: 'MEI' });
    expect(formAntes.cep).toBe('69053-000');
    expect(formAntes.regime_tributario).toBe('mei');
    const formDepois = { ...formAntes, numero: '45', bairro: 'Centro', cnae_principal_descricao: 'Ignorado na contagem' };
    expect(contarCamposPreenchidosReceita(formAntes, formDepois)).toBe(2);
  });
});

describe('T-0237: alternância do checkbox Isento da Inscrição estadual', () => {
  it('marca ISENTO preservando valor numérico anterior e restaura ao desmarcar', () => {
    const marcado = alternarIsentoInscricaoEstadual('041234567', '', true);
    expect(marcado).toEqual({ inscricao_estadual: 'ISENTO', ultimoNumerico: '041234567' });
    const desmarcado = alternarIsentoInscricaoEstadual(marcado.inscricao_estadual, marcado.ultimoNumerico, false);
    expect(desmarcado).toEqual({ inscricao_estadual: '041234567', ultimoNumerico: '041234567' });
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

  it('conta campos alterados ignorando espaços nas pontas e formata última consulta sem texto repetido', () => {
    expect(contarCamposAlteradosCadastro(FORM_VAZIO, { ...FORM_VAZIO, razao_social: '  Empresa Teste Ltda  ' })).toBe(0);
    expect(contarCamposAlteradosCadastro({ ...FORM_VAZIO, bairro: 'Centro', porte: 'ME' }, FORM_VAZIO)).toBe(2);
    expect(formatarUltimaConsultaReceita('', 'America/Manaus')).toBe('');
    const fmt = formatarUltimaConsultaReceita('2026-12-05T14:30:00.000Z', 'America/Manaus');
    expect(fmt).toBe('05/12/2026 10:30');
    expect(fmt).not.toContain('Consultada');
    expect(formatarUltimaConsultaReceita('2026-12-05T14:30:00.000Z', 'Fuso/Invalido')).toBe('05/12/2026 10:30');
  });
});

describe('Número obrigatório em Empresa › Dados cadastrais (BKO)', () => {
  it('validarNumeroEmpresaCadastro rejeita vazio/espaços e aceita número válido ou S/N', () => {
    expect(validarNumeroEmpresaCadastro('')).toBe(ERRO_NUMERO_EMPRESA);
    expect(validarNumeroEmpresaCadastro('   ')).toBe(ERRO_NUMERO_EMPRESA);
    expect(validarNumeroEmpresaCadastro(null)).toBe(ERRO_NUMERO_EMPRESA);
    expect(validarNumeroEmpresaCadastro('290')).toBeUndefined();
    expect(validarNumeroEmpresaCadastro('S/N')).toBeUndefined();
  });

  it('validarFormularioEmpresaDados bloqueia envio sem Número (isolado e com outros erros), aplica limite de 20 caracteres do esquema e trava MEI', () => {
    const apenasSemNumero = validarFormularioEmpresaDados({ ...FORM_VAZIO, numero: '' }, false);
    expect(apenasSemNumero.ok).toBe(false);
    if (apenasSemNumero.ok) return;
    expect(apenasSemNumero.erros).toEqual({ numero: ERRO_NUMERO_EMPRESA });

    const multiErro = validarFormularioEmpresaDados({ ...FORM_VAZIO, numero: '   ', email: 'invalido' }, false);
    expect(multiErro.ok).toBe(false);
    if (multiErro.ok) return;
    expect(multiErro.erros.numero).toBe(ERRO_NUMERO_EMPRESA);
    expect(multiErro.erros.email).toBeTruthy();

    const longo = validarFormularioEmpresaDados({ ...FORM_VAZIO, numero: '1'.repeat(21) }, false);
    expect(longo.ok).toBe(false);
    if (longo.ok) return;
    expect(longo.erros.numero).toBe('Use até 20 caracteres.');

    const validoMei = validarFormularioEmpresaDados({ ...FORM_VAZIO, numero: 'S/N', regime_tributario: 'normal' }, true);
    expect(validoMei.ok).toBe(true);
    if (!validoMei.ok) return;
    expect(validoMei.dados.numero).toBe('S/N');
    expect(validoMei.dados.regime_tributario).toBe('mei');
  });
});
