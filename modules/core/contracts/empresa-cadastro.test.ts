import { describe, expect, it } from 'vitest';
import { EmpresaCadastroGravarSchema } from './empresa-cadastro';

const completo = { razao_social: ' Distribuidora Alfa Ltda ', logradouro: null, numero: '10', complemento: null, bairro: null, municipio: 'Manaus', uf: 'AM', cep: null, telefone: null, email: 'contato@alfa.com.br', inscricao_estadual: null };

describe('Empresa › Dados cadastrais (ADR 0075, T-0214)', () => {
  it('ADR 0075: aceita os 11 campos editáveis e apara o texto', () => {
    expect(EmpresaCadastroGravarSchema.parse(completo).razao_social).toBe('Distribuidora Alfa Ltda');
  });
  it('ADR 0075: CNPJ, nome fantasia e logo não são editáveis aqui (campo fora do contrato é recusado)', () => {
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, cnpj: '33333333000191' }).success).toBe(false);
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, nome_fantasia: 'X' }).success).toBe(false);
  });
  it('ADR 0075: razão social obrigatória, com 2 a 200 caracteres', () => {
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, razao_social: ' ' }).success).toBe(false);
    expect(EmpresaCadastroGravarSchema.safeParse({ ...completo, razao_social: 'x'.repeat(201) }).success).toBe(false);
  });
});
