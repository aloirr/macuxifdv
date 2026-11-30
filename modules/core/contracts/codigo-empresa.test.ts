import { describe, expect, it } from 'vitest';
import { CODIGO_EMPRESA_REGEX, CODIGO_EMPRESA_TAMANHO, normalizarCodigoEmpresa, CODIGOS_AUTH, EsqueciSenhaRequestSchema, LoginSenhaRequestSchema, TrocarSenhaRequestSchema } from './auth';
import { validarEsqueci, validarLogin, validarLoginNovo } from './ciclo-senha';

describe('RN-CORE-32: o login não pede a empresa (ADR 0078, D4)', () => {
  it('RN-CORE-32: o login, a troca e o "Esqueci a senha" valem só com o e-mail e a senha', () => {
    expect(LoginSenhaRequestSchema.safeParse({ email: 'a@b.com', senha: 'x' }).success).toBe(true);
    expect(TrocarSenhaRequestSchema.safeParse({ email: 'a@b.com', senha_atual: 'x', senha_nova: 'Nova-senha-123' }).success).toBe(true);
    expect(EsqueciSenhaRequestSchema.safeParse({ email: 'a@b.com' }).success).toBe(true);
  });

  it('RN-CORE-32: o campo legado codigo_empresa é aceito e ignorado, sem validar o formato (APK até a v1.0.43)', () => {
    for (const c of ['AM4821', 'alfa', 'a b', '', 'x']) {
      expect(LoginSenhaRequestSchema.safeParse({ codigo_empresa: c, email: 'a@b.com', senha: 'x' }).success, c).toBe(true);
      expect(EsqueciSenhaRequestSchema.safeParse({ codigo_empresa: c, email: 'a@b.com' }).success, c).toBe(true);
      expect(TrocarSenhaRequestSchema.safeParse({ codigo_empresa: c, email: 'a@b.com', senha_atual: 'x', senha_nova: 'Nova-senha-123' }).success, c).toBe(true);
    }
    expect(LoginSenhaRequestSchema.safeParse({ codigo_empresa: 'x'.repeat(41), email: 'a@b.com', senha: 'x' }).success).toBe(false);
  });

  it('RN-CORE-32: o e-mail chega normalizado (minúsculas, sem espaços nas pontas) e o .strict() recusa campo desconhecido', () => {
    expect(LoginSenhaRequestSchema.parse({ email: '  Ana@Exemplo.COM.br ', senha: 'x' }).email).toBe('ana@exemplo.com.br');
    expect(EsqueciSenhaRequestSchema.parse({ email: ' ANA@b.com ' }).email).toBe('ana@b.com');
    expect(LoginSenhaRequestSchema.safeParse({ email: 'a@b.com', senha: 'x', outro: 1 }).success).toBe(false);
  });

  it('RN-CORE-32: a validação do login e do "Esqueci a senha" olha só o e-mail e a senha', () => {
    expect(validarLogin({ email: 'a@b.com', senha: 'x' })).toEqual({});
    expect(validarLogin({ codigo_empresa: 'qualquer', email: 'a@b.com', senha: 'x' })).toEqual({});
    expect(validarLoginNovo({ email: '', senha: '' })).toEqual({ email: 'Informe o seu e-mail.', senha: 'Informe a sua senha.' });
    expect(validarEsqueci({ email: 'a@b.com' })).toEqual({});
    expect(validarEsqueci({ email: '' }).email).toBeDefined();
  });

  it('RN-CORE-32: senha com espaço nas pontas é recusada no login', () => {
    expect(validarLogin({ email: 'a@b.com', senha: ' x' }).senha).toBeDefined();
    expect(validarLoginNovo({ email: 'a@b.com', senha: 'x ' }).senha).toBeDefined();
  });

  it('RN-CORE-32: o formato do código da licença segue para o portal criar a empresa', () => {
    expect(CODIGO_EMPRESA_TAMANHO).toBe(6);
    expect(CODIGO_EMPRESA_REGEX.test('AM4821')).toBe(true);
    expect(normalizarCodigoEmpresa('aM2808 ')).toBe('AM2808');
  });

  it('RN-CORE-32: EMPRESA_SUSPENSA é código próprio do login', () => {
    expect(CODIGOS_AUTH.empresaSuspensa).toBe('EMPRESA_SUSPENSA');
  });
});
