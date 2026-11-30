import { describe, expect, it } from 'vitest';
import * as contratos from './index';
import { MENSAGEM_CREDENCIAIS, MENSAGEM_EMPRESA_SUSPENSA, MENSAGEM_ESQUECI_SENHA, MENSAGEM_SESSAO } from './auth';
import { MENSAGEM_EMAIL_EM_OUTRA_EMPRESA } from './usuarios';

const PREFIXO_PROIBIDO = /^(Erro|Aviso|Atenção|Pronto|Sucesso)\./;

describe('RN-CORE-32: textos do login (ADR 0078, D4 e D6)', () => {
  it('RN-CORE-32: os textos novos são exatamente os decididos pelo dono do produto', () => {
    expect(MENSAGEM_CREDENCIAIS).toBe('E-mail ou senha inválidos.');
    expect(MENSAGEM_EMPRESA_SUSPENSA).toBe('Sua empresa está suspensa. Fale com o administrador da Macuxi.');
    expect(MENSAGEM_ESQUECI_SENHA).toBe('Se o e-mail estiver cadastrado, enviamos as instruções.');
    expect(MENSAGEM_EMAIL_EM_OUTRA_EMPRESA).toBe('Este e-mail já está em uso em outra empresa. Use outro e-mail.');
    expect(MENSAGEM_SESSAO).toBe('Sua sessão expirou. Entre de novo com o e-mail e a senha.');
  });

  it('RN-CORE-32 (D6): nenhuma MENSAGEM_* do Core começa por "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso."', () => {
    const mensagens = Object.entries(contratos).filter(([nome, v]) => nome.startsWith('MENSAGEM_') && typeof v === 'string') as Array<[string, string]>;
    expect(mensagens.length).toBeGreaterThan(5);
    for (const [nome, texto] of mensagens) expect(texto, nome).not.toMatch(PREFIXO_PROIBIDO);
  });

  it('RN-CORE-32: nenhuma mensagem do login ou do cadastro pede o código da empresa', () => {
    for (const texto of [MENSAGEM_CREDENCIAIS, MENSAGEM_SESSAO, MENSAGEM_ESQUECI_SENHA, MENSAGEM_EMPRESA_SUSPENSA, MENSAGEM_EMAIL_EM_OUTRA_EMPRESA]) {
      expect(texto.toLowerCase()).not.toContain('código da empresa');
    }
  });
});
