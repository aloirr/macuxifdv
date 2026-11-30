import { describe, expect, it } from 'vitest';
import { normalizarEmail } from './usuarios';
import { decidirAposSenhaCerta, decidirEntradaPorEmail } from './entrada-por-email';

describe('RN-CORE-32: a empresa vem do e-mail (ADR 0078, D1/D3)', () => {
  it('RN-CORE-32: o e-mail é comparado sem maiúsculas e sem espaços nas pontas', () => {
    expect(normalizarEmail('  Ana@Exemplo.COM.br ')).toBe('ana@exemplo.com.br');
  });

  it('RN-CORE-32: sem empresa para o e-mail ou empresa encerrada: confere contra hash nulo e responde 401', () => {
    expect(decidirEntradaPorEmail(null)).toBe('credenciais_sem_usuario');
    expect(decidirEntradaPorEmail({ status: 'encerrado' })).toBe('credenciais_sem_usuario');
  });

  it('RN-CORE-32: empresa ativa ou suspensa segue para a conferência da senha dentro do tenant', () => {
    expect(decidirEntradaPorEmail({ status: 'ativo' })).toBe('conferir_no_tenant');
    expect(decidirEntradaPorEmail({ status: 'suspenso' })).toBe('conferir_no_tenant');
  });

  it('RN-CORE-32: status desconhecido é tratado como e-mail inexistente (nunca abre sessão)', () => {
    expect(decidirEntradaPorEmail({ status: 'qualquer' })).toBe('credenciais_sem_usuario');
  });

  it('RN-CORE-32: senha errada continua 401 mesmo com a empresa suspensa (ninguém descobre a suspensão)', () => {
    expect(decidirAposSenhaCerta('suspenso', false)).toBe('credenciais');
    expect(decidirAposSenhaCerta('ativo', false)).toBe('credenciais');
  });

  it('RN-CORE-32: senha certa com a empresa suspensa: 403 EMPRESA_SUSPENSA, antes do bloqueio do usuário', () => {
    expect(decidirAposSenhaCerta('suspenso', true)).toBe('empresa_suspensa');
  });

  it('RN-CORE-32: senha certa com a empresa ativa segue a ordem de hoje', () => {
    expect(decidirAposSenhaCerta('ativo', true)).toBe('seguir');
  });
});
