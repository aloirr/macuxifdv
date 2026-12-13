import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';

import { completarApiUrl, defaultApiUrl } from './api-url';
import { avisoDeServidorNoLogin, erroDaVerificacao, lerPerfilBuild } from './endereco-do-build';

const PRODUCAO = 'https://api.macuxifdv.com.br/v1';
describe('perfil do build (EXPO_PUBLIC_PERFIL_BUILD)', () => {
  it('lê a flag do build; sem ela, usa o tipo de bundle', () => {
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'preview' }, true)).toBe('desenvolvimento');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: ' Producao ' }, true)).toBe('producao');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'desenvolvimento' }, false)).toBe('desenvolvimento');
    expect(lerPerfilBuild({}, true)).toBe('desenvolvimento');
    expect(lerPerfilBuild({}, false)).toBe('producao');
    expect(lerPerfilBuild({ EXPO_PUBLIC_PERFIL_BUILD: 'qualquer' }, false)).toBe('producao');
  });
});

describe('servidor fixo em todas as variantes e perfis', () => {
  it.each(['../state/plataforma.tsx', '../services/segundo-plano.ts'])('%s ignora configurações antigas sem apagar dados', (arquivo) => {
    const fonte = readFileSync(fileURLToPath(new URL(arquivo, import.meta.url)), 'utf8');
    expect(fonte).toContain('platformDefaultApiUrl()');
    expect(fonte).not.toMatch(/fv:settings|keys\.settings|apiOverride|settings\?\.apiUrl|setApiUrl/);
  });

  it('não exibe o endereço em caso de falha no teste ou no login', () => {
    const falha = erroDaVerificacao();
    const aviso = 'Servidor indisponível — tente mais tarde';
    expect(falha).toMatchObject({ status: 503, codigo: 'SERVIDOR_INDISPONIVEL', message: aviso });
    expect(avisoDeServidorNoLogin(falha)).toBe(aviso);
    expect(avisoDeServidorNoLogin(new ErroSemConexao('https://localhost/v1'))).toBe(aviso);
  });

  it('mantém o tratamento das credenciais com a tela do Core', () => {
    expect(avisoDeServidorNoLogin(new ErroHttp(401, 'CREDENCIAL_INVALIDA', 'Confira sua senha.'))).toBeNull();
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
    expect(env?.EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR).toBeUndefined();
    // o endereço do build já vem completo (o app não precisa completar nada)
    expect(completarApiUrl(url)).toBe(url);
    expect(defaultApiUrl({ envUrl: url, platform: 'android' })).toBe(url);
    // nenhum perfil com expo-dev-client: os de desenvolvimento e preview saíram do eas.json
    expect(eas.build[perfil]?.developmentClient).toBeUndefined();
  });
});
