import { ApiRequestError } from '@macuxi/platform-sdk/web';
import { describe, expect, it } from 'vitest';
import { codigoDoErro, CODIGOS_AUTH, MENSAGEM_BLOQUEADO_ADMIN, MENSAGEM_CREDENCIAIS, MENSAGEM_EMPRESA_SUSPENSA, mensagemBloqueioPorTentativas, mensagemMuitasTentativas, tomDoErroDoLogin, validarLogin as validarCampos } from '@macuxi/core/contracts';
import { CHAVE_LEGADA_CODIGO_EMPRESA, esquecerCodigoDaEmpresa, mensagemDoLogin } from './login';

describe('T-0209 (ADR 0078 D3): empresa suspensa, só com a senha certa', () => {
  it('a frase aprovada, em atenção (não em perigo)', () => {
    const e = new ApiRequestError(403, CODIGOS_AUTH.empresaSuspensa, MENSAGEM_EMPRESA_SUSPENSA);
    expect(mensagemDoLogin(e)).toBe(MENSAGEM_EMPRESA_SUSPENSA);
    expect(tomDoErroDoLogin(codigoDoErro(e))).toBe('warning');
    // a API sem frase (ou com JSON) não deixa a tela sem texto
    expect(mensagemDoLogin(new ApiRequestError(403, CODIGOS_AUTH.empresaSuspensa, '{"x":1}'))).toBe(MENSAGEM_EMPRESA_SUSPENSA);
  });
});

describe('T-0209 (ADR 0078 D4): a chave antiga do código da empresa sai sem derrubar a sessão', () => {
  it('apaga só a chave do código; o resto do navegador fica', () => {
    const dados = new Map([
      [CHAVE_LEGADA_CODIGO_EMPRESA, 'AM4821'],
      ['macuxi.sessao', '{"usuario":{"id":"u1"}}'],
    ]);
    esquecerCodigoDaEmpresa({ removeItem: (k: string) => void dados.delete(k) });
    expect([...dados.keys()]).toEqual(['macuxi.sessao']);
  });
  it('navegador sem storage (ou que recusa) não lança', () => {
    expect(() => esquecerCodigoDaEmpresa(null)).not.toThrow();
    expect(() =>
      esquecerCodigoDaEmpresa({
        removeItem: () => {
          throw new Error('bloqueado');
        },
      }),
    ).not.toThrow();
  });
});

describe('login do BKO (T-0003 F2)', () => {
  it('T-0209 (ADR 0078): valida só o e-mail e a senha, com a ação seguinte', () => {
    expect(validarCampos({ email: '', senha: '' })).toEqual({ email: 'Informe o seu e-mail.', senha: 'Informe a sua senha.' });
    expect(validarCampos({ email: 'a@b.com', senha: 'x' })).toEqual({});
    expect(validarCampos({ email: 'ab.com', senha: 'x' })).toEqual({ email: expect.any(String) });
  });

  it('mensagens por código da API e sem rede; nunca revela qual dado está errado', () => {
    expect(mensagemDoLogin(new ApiRequestError(401, 'CREDENCIAIS_INVALIDAS', 'x'))).toBe(MENSAGEM_CREDENCIAIS);
    expect(MENSAGEM_CREDENCIAIS).toBe('E-mail ou senha inválidos.');
    expect(tomDoErroDoLogin(codigoDoErro(new ApiRequestError(401, 'CREDENCIAIS_INVALIDAS', 'x')))).toBe('danger');
    expect(mensagemDoLogin(new ApiRequestError(503, 'AUTENTICACAO_INDISPONIVEL', 'x'))).toMatch(/indisponível/);
    expect(mensagemDoLogin(new ApiRequestError(0, 'network', 'x'))).toMatch(/Sem conexão/);
    expect(mensagemDoLogin(new Error('qualquer'))).toMatch(/Não foi possível entrar/);
  });

  it('RN-CORE-01 (T-0185): 423 por tentativas dá os minutos que faltam; 423 do administrador manda falar com ele; 429 dá a espera real', () => {
    expect(mensagemDoLogin(new ApiRequestError(423, 'USUARIO_BLOQUEADO', 'x', { minutos_restantes: 12 }))).toBe(mensagemBloqueioPorTentativas(12));
    expect(mensagemDoLogin(new ApiRequestError(423, 'USUARIO_BLOQUEADO', 'x', { minutos_restantes: 1 }))).toBe('Muitas tentativas. Tente de novo em 1 minuto.');
    expect(mensagemDoLogin(new ApiRequestError(423, 'USUARIO_BLOQUEADO', 'x'))).toBe(MENSAGEM_BLOQUEADO_ADMIN);
    expect(mensagemDoLogin(new ApiRequestError(423, 'USUARIO_BLOQUEADO', 'x', {}))).toBe(MENSAGEM_BLOQUEADO_ADMIN);
    expect(mensagemDoLogin(new ApiRequestError(429, 'MUITAS_TENTATIVAS', 'x', { retry_after_s: 170 }))).toBe(mensagemMuitasTentativas(170));
    expect(mensagemDoLogin(new ApiRequestError(429, 'MUITAS_TENTATIVAS', 'x', { retry_after_s: 170 }))).toBe('Muitas tentativas. Tente de novo em 3 minutos.');
    expect(mensagemDoLogin(new ApiRequestError(429, 'MUITAS_TENTATIVAS', 'x'))).toBe(mensagemMuitasTentativas(undefined));
  });
});
