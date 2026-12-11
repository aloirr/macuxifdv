import { describe, expect, it } from 'vitest';
import { normalizarEmailConta } from './contas-portal';

describe('normalizarEmailConta (FDV — paridade 1:1 com ERP)', () => {
  it('rejeita null, vazio, placeholder @sem-email.invalid e formato inválido, normalizando válidos', () => {
    expect(normalizarEmailConta(null)).toBeNull();
    expect(normalizarEmailConta(undefined)).toBeNull();
    expect(normalizarEmailConta('')).toBeNull();
    expect(normalizarEmailConta('   ')).toBeNull();
    expect(normalizarEmailConta('vend-001@sem-email.invalid')).toBeNull();
    expect(normalizarEmailConta('sem-arroba')).toBeNull();
    expect(normalizarEmailConta('  Admin@Empresa.MacuxiFdv.com.br  ')).toBe('admin@empresa.macuxifdv.com.br');
  });
});
