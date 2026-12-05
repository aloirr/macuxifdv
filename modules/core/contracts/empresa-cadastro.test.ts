import { describe, expect, it } from 'vitest';
import { EmpresaCadastroGravarSchema, EmpresaDadosSchema } from './empresa-cadastro';

const completo = { razao_social: ' Distribuidora Alfa Ltda ', logradouro: null, numero: '10', complemento: null, bairro: null, municipio: 'Manaus', uf: 'AM', cep: null, telefone: null, email: 'contato@alfa.com.br', inscricao_estadual: null, porte: null };

describe('Empresa › Dados cadastrais (ADR 0075, T-0214, T-0237)', () => {
  it('ADR 0075 / T-0237: aceita os campos editáveis + porte opcional e normaliza pelo schema do contrato', () => {
    expect(EmpresaCadastroGravarSchema.parse(completo).razao_social).toBe('Distribuidora Alfa Ltda');
    expect(EmpresaCadastroGravarSchema.parse({ ...completo, porte: 'mei' }).porte).toBe('MEI');
    expect(EmpresaCadastroGravarSchema.parse({ ...completo, porte: '' }).porte).toBeNull();
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, porte: 'INVALIDO' }).success).toBe(false);
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, email: `${'a'.repeat(240)}@exemplo.com` }).success).toBe(true);
  });
  it('ADR 0075: CNPJ, nome fantasia e logo não são editáveis aqui (campo fora do contrato é recusado)', () => {
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, cnpj: '33333333000191' }).success).toBe(false);
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, nome_fantasia: 'X' }).success).toBe(false);
  });
  it('ADR 0075: razão social obrigatória, com 2 a 200 caracteres', () => {
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, razao_social: ' ' }).success).toBe(false);
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, razao_social: 'x'.repeat(201) }).success).toBe(false);
  });
  it('T-0226 / T-0237: EmpresaDadosSchema aceita porte e recusa chaves fora do contrato (.strict)', () => {
    const leitura = {
      tenant_id: '00000000-0000-4000-8000-000000000001',
      cnpj: null,
      razao_social: 'Empresa Alfa',
      nome_fantasia: null,
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      municipio: null,
      uf: null,
      cep: null,
      telefone: null,
      email: null,
      inscricao_estadual: null,
      porte: 'ME' as const,
      atualizado_em: null,
      codigo: 'ALFA',
      fuso: 'America/Manaus',
    };
    expect(EmpresaDadosSchema.safeParse(leitura).success).toBe(true);
    expect(
      EmpresaDadosSchema.safeParse({
        ...leitura,
        regime_tributario: 'simples',
        municipio_ibge: '1302603',
        cnae_principal: '4530703',
        cnae_principal_descricao: 'Comércio a varejo de peças e acessórios novos para veículos automotores',
        cnae_secundarios: '4530-7/01 — Comércio por atacado',
        situacao_cadastral: 'Ativa',
        situacao_cadastral_data: '2020-05-10',
        data_abertura: '2018-01-15',
        natureza_juridica: '206-2 - Sociedade Empresária Limitada',
        receita_consultada_em: '2026-12-05T14:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(EmpresaDadosSchema.safeParse({ ...leitura, extra: 'x' }).success).toBe(false);
    expect(
      EmpresaCadastroGravarSchema.parse({
        ...completo,
        regime_tributario: 'simples',
        municipio_ibge: '1302603',
        cnae_principal: '4530-7/03',
        situacao_cadastral_data: '10/05/2020',
        data_abertura: '15/01/2018',
      }),
    ).toMatchObject({
      regime_tributario: 'simples',
      municipio_ibge: '1302603',
      cnae_principal: '4530703',
      situacao_cadastral_data: '2020-05-10',
      data_abertura: '2018-01-15',
    });
  });
});
