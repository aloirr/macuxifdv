import { describe, expect, it } from 'vitest';
import { camposIniciaisDoLogin, entrarComSenha, validarLogin } from './login';
import { MENSAGEM_SENHA_ESPACO_NAS_PONTAS } from '../../contracts';

const U = '0b000000-0000-4000-8000-000000000001';
const resposta = {
  access_token: 'a.b.c',
  token_type: 'Bearer',
  expires_in: 900,
  refresh_token: `${U}.segredo-segredo-segredo`,
  usuario: { id: U, nome: 'Vera', nome_curto: null, email: 'v@x.com', perfil: 'vendedor' },
  tenant: { id: U, codigo: 'AM4821', nome: 'Alfa', fuso: 'America/Manaus' },
};

describe('RF-CORE-01: login do app', () => {
  it('RF-CORE-01: valida e-mail e senha com mensagem em português e a ação seguinte', () => {
    expect(validarLogin({ email: '', senha: '' })).toEqual({ email: 'Informe o seu e-mail.', senha: 'Informe a sua senha.' });
    expect(validarLogin({ email: 'sem-arroba', senha: 'x' }).email).toContain('e-mail');
    expect(validarLogin({ email: 'v@x.com', senha: 'x' })).toEqual({});
    expect(validarLogin({ email: ' v@x.com ', senha: 'x' })).toEqual({});
  });
  it('RN-CORE-32: senha com espaço no começo ou no fim é avisada no login', () => {
    expect(validarLogin({ email: 'v@x.com', senha: ' Ab1#cDef' }).senha).toBe(MENSAGEM_SENHA_ESPACO_NAS_PONTAS);
    expect(validarLogin({ email: 'v@x.com', senha: 'Ab1#cDef ' }).senha).toBe(MENSAGEM_SENHA_ESPACO_NAS_PONTAS);
    expect(validarLogin({ email: 'v@x.com', senha: 'Ab1# cDef' }).senha).toBeUndefined();
  });

  it('RF-CORE-01: entrarComSenha envia o contrato (só e-mail e senha, sem a empresa; aparelho) e valida a resposta', async () => {
    let enviado: unknown;
    const r = await entrarComSenha(
      async (c, corpo) => {
        expect(c).toBe('/auth/login');
        enviado = corpo;
        return resposta;
      },
      { email: ' v@x.com ', senha: 'segredo' },
      { id: U, nome: 'Moto G' },
    );
    expect(enviado).toEqual({ email: 'v@x.com', senha: 'segredo', dispositivo_id: U, dispositivo_nome: 'Moto G' });
    expect(r.tenant.fuso).toBe('America/Manaus');
    await expect(entrarComSenha(async () => ({ ...resposta, token_type: 'Basic' }), { email: 'v@x.com', senha: 'x' })).rejects.toThrow();
  });

});

describe('RF-CORE-01: TelaLogin reabre com o e-mail (T-0094)', () => {
  it('RF-CORE-01: o e-mail devolvido pelo shell vem preenchido; a senha começa vazia', () => {
    expect(camposIniciaisDoLogin('v@x.com')).toEqual({ email: 'v@x.com', senha: '' });
  });
  it('RF-CORE-01: sem emailInicial, os campos abrem vazios', () => {
    expect(camposIniciaisDoLogin(undefined)).toEqual({ email: '', senha: '' });
  });
});
