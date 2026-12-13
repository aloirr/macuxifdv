/**
 * T-0038 — endereço fixo do build, entrada sem o campo Servidor (T-0209), endereço salvo
 * por versão antiga ignorado e "Servidor indisponível — tente mais tarde" quando o `/v1/saude` falha.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';

import { completarApiUrl, defaultApiUrl } from './api-url';
import {
  avisoDeServidorNoLogin,
  CODIGO_SERVIDOR_INDISPONIVEL,
  enderecoEmUso,
  enderecoSalvoValido,
  erroDaVerificacao,
  lerPerfilBuild,
  MENSAGEM_SERVIDOR_INDISPONIVEL,
  mensagemServidorFalhou,
  servidorEditavel,
  servidorEditavelNoLogin,
} from './endereco-do-build';
import { CODIGO_SERVIDOR_INVALIDO, erroDoTesteServidor } from './servidor';

const PRODUCAO = 'https://api.macuxifdv.com.br/v1';
const ANTIGO = 'https://andrew-directions-multimedia-interests.trycloudflare.com/v1';

describe('perfil do build (EXPO_PUBLIC_PERFIL_BUILD)', () => {
  it('lê a flag do build; sem ela, o bundle de desenvolvimento edita e o de release fica fixo', () => {
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'preview' }, true)).toBe('desenvolvimento');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: ' Producao ' }, true)).toBe('producao');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'desenvolvimento' }, false)).toBe('desenvolvimento');
    expect(lerPerfilBuild({}, true)).toBe('desenvolvimento');
    expect(lerPerfilBuild({}, false)).toBe('producao');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'qualquer' }, false)).toBe('producao');
  });
});

describe('campo Servidor (Perfil e Login — T-0209 e 1A-01)', () => {
  it('producao: endereço fixo, sem campo Servidor nem no Perfil nem no Login (mesmo com flag)', () => {
    expect(servidorEditavel('producao')).toBe(false);
    expect(servidorEditavel('producao', { EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR: '1' })).toBe(false);
    expect(servidorEditavelNoLogin('producao')).toBe(false);
    expect(servidorEditavelNoLogin('producao', { EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR: '1' })).toBe(false);
  });
  it('desenvolvimento: editável no Perfil; no Login apenas se EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR=1', () => {
    expect(servidorEditavel('desenvolvimento')).toBe(true);
    expect(servidorEditavelNoLogin('desenvolvimento')).toBe(false);
    expect(servidorEditavelNoLogin('desenvolvimento', { EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR: '1' })).toBe(true);
  });
  it('homologacao (1A-01): editável tanto no Perfil quanto no Login para testes em ambiente isolado', () => {
    expect(servidorEditavel('homologacao')).toBe(true);
    expect(servidorEditavelNoLogin('homologacao')).toBe(true);
  });
});

describe('endereço salvo por versão antiga do app', () => {
  it('producao: ignorado; vale sempre o endereço do build', () => {
    expect(enderecoSalvoValido('producao', ANTIGO)).toBeNull();
    expect(enderecoEmUso('producao', ANTIGO, PRODUCAO)).toBe(PRODUCAO);
  });
  it('desenvolvimento: o endereço salvo vale (vazio volta ao do build)', () => {
    expect(enderecoEmUso('desenvolvimento', 'http://192.168.0.10:8100/v1', PRODUCAO)).toBe('http://192.168.0.10:8100/v1');
    expect(enderecoEmUso('desenvolvimento', '  ', PRODUCAO)).toBe(PRODUCAO);
    expect(enderecoEmUso('desenvolvimento', null, PRODUCAO)).toBe(PRODUCAO);
  });
});

describe('servidor fora do ar: "Servidor indisponível — tente mais tarde"', () => {
  const semResposta = erroDoTesteServidor({ ok: false, testado: `${PRODUCAO}/saude`, motivo: 'sem_resposta', mensagem: `Não foi possível falar com ${PRODUCAO}/saude. Confira o endereço; ele termina em /v1.` });
  const naoMacuxi = erroDoTesteServidor({ ok: false, testado: `${PRODUCAO}/saude`, motivo: 'erro_do_servidor', status: 502, mensagem: 'Este endereço não é um servidor Macuxi' });

  it('build de endereço fixo: qualquer falha da verificação vira SERVIDOR_INDISPONIVEL, sem endereço nem dica de /v1', () => {
    for (const original of [semResposta, naoMacuxi]) {
      const e = erroDaVerificacao('producao', original);
      expect(e).toBeInstanceOf(ErroHttp);
      expect((e as ErroHttp).codigo).toBe(CODIGO_SERVIDOR_INDISPONIVEL);
      expect((e as ErroHttp).message).toBe(MENSAGEM_SERVIDOR_INDISPONIVEL);
      expect((e as ErroHttp).message).not.toMatch(/endereço|\/v1|https?:/i);
      expect(avisoDeServidorNoLogin('producao', e)).toBe('Servidor indisponível — tente mais tarde');
    }
    expect(mensagemServidorFalhou('producao')).toBe(MENSAGEM_SERVIDOR_INDISPONIVEL);
    // sem conexão no meio do login (depois da verificação) também não pede endereço
    expect(avisoDeServidorNoLogin('producao', new ErroSemConexao())).toBe(MENSAGEM_SERVIDOR_INDISPONIVEL);
  });

  it('erro de credencial continua com a tela do Core', () => {
    expect(avisoDeServidorNoLogin('producao', new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'x'))).toBeNull();
  });

  it('desenvolvimento: mantém a mensagem detalhada (ajuda a acertar o endereço da rede local)', () => {
    expect(erroDaVerificacao('desenvolvimento', naoMacuxi)).toBe(naoMacuxi);
    expect((naoMacuxi as ErroHttp).codigo).toBe(CODIGO_SERVIDOR_INVALIDO);
    expect(avisoDeServidorNoLogin('desenvolvimento', semResposta)).toBeNull();
    expect(mensagemServidorFalhou('desenvolvimento')).toBeNull();
  });
});

describe('perfis do build (apps/mobile/eas.json)', () => {
  const HOMOLOG = 'https://api-homolog.macuxifdv.com.br/v1';
  const eas = JSON.parse(readFileSync(fileURLToPath(new URL('../../eas.json', import.meta.url)), 'utf8')) as {
    build: Record<string, { env?: Record<string, string>; developmentClient?: boolean }>;
  };
  const esperado: Record<string, [string, string, string]> = {
    'campo-producao': ['campo', PRODUCAO, 'producao'],
    'gestao-producao': ['gestao', PRODUCAO, 'producao'],
    'campo-homologacao': ['campo', HOMOLOG, 'homologacao'],
    'gestao-homologacao': ['gestao', HOMOLOG, 'homologacao'],
  };
  it.each(Object.entries(esperado))('%s: variante, endereço da API e perfil do build', (perfil, [variante, url, flag]) => {
    const env = eas.build[perfil]?.env;
    expect(env?.APP_VARIANT).toBe(variante);
    expect(env?.EXPO_PUBLIC_API_URL).toBe(url);
    expect(env?.EXPO_PUBLIC_PERFIL_BUILD).toBe(flag);
    if (flag === 'homologacao') {
      expect(env?.EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR).toBe('1');
    } else {
      expect(env?.EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR).toBeUndefined();
    }
    // o endereço do build já vem completo (o app não precisa completar nada)
    expect(completarApiUrl(url)).toBe(url);
    expect(defaultApiUrl({ envUrl: url, platform: 'android' })).toBe(url);
    // nenhum perfil com expo-dev-client: os de desenvolvimento e preview saíram do eas.json
    expect(eas.build[perfil]?.developmentClient).toBeUndefined();
  });

  it('homologacao (1A-01): permite alterar servidor no Login e Perfil e respeita override salvo (vazio volta ao padrão)', () => {
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'homologacao' }, false)).toBe('homologacao');
    expect(servidorEditavel('homologacao')).toBe(true);
    expect(servidorEditavelNoLogin('homologacao')).toBe(true);
    expect(enderecoSalvoValido('homologacao', 'http://10.0.2.2:8100/v1')).toBe('http://10.0.2.2:8100/v1');
    expect(enderecoEmUso('homologacao', 'http://10.0.2.2:8100/v1', HOMOLOG)).toBe('http://10.0.2.2:8100/v1');
    expect(enderecoEmUso('homologacao', '   ', HOMOLOG)).toBe(HOMOLOG);
    expect(enderecoEmUso('homologacao', null, HOMOLOG)).toBe(HOMOLOG);
  });
});
