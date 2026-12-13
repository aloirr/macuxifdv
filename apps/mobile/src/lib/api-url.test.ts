import { describe, expect, it } from 'vitest';

import { completarApiUrl, defaultApiUrl, hostFromHostUri, enderecoValido } from './api-url';

// Separado de helpers.test.ts da Fase M (bloco 'URL da API', sem alteração).
describe('URL da API', () => {
  it('padrão do build: EXPO_PUBLIC_API_URL completado com /v1', () => {
    expect(defaultApiUrl({ envUrl: '192.168.0.9:8000', platform: 'android' })).toBe('http://192.168.0.9:8000/v1');
    expect(defaultApiUrl({ envUrl: 'https://api.macuxi.com.br/', platform: 'android' })).toBe('https://api.macuxi.com.br/v1');
    expect(completarApiUrl('http://x:8000/v1/')).toBe('http://x:8000/v1');
  });
  it('no navegador usa o host da página; no Expo Go, o IP do Metro', () => {
    expect(defaultApiUrl({ platform: 'web', browserHost: 'localhost' })).toBe('http://localhost:8000/v1');
    expect(defaultApiUrl({ platform: 'ios', hostUri: '192.168.0.12:8081' })).toBe('http://192.168.0.12:8000/v1');
    expect(hostFromHostUri('exp://10.0.0.5:8081/--/x')).toBe('10.0.0.5');
    expect(defaultApiUrl({ platform: 'android', hostUri: null })).toBe('http://localhost:8000/v1');
  });
  it('porta do modo: 8100 na API real', () => {
    expect(defaultApiUrl({ platform: 'android', hostUri: '192.168.0.12:8081', porta: 8100 })).toBe('http://192.168.0.12:8100/v1');
  });
});

describe('formato do endereço de saúde', () => {
  it('aceita HTTP apenas no desenvolvimento local', () => {
    expect(enderecoValido('https://127.0.0.1:18443/v1', true)).toBe(true);
    expect(enderecoValido('http://localhost:8100/v1', true)).toBe(false);
    expect(enderecoValido('http://localhost:8100/v1', false)).toBe(true);
  });

  it.each(['', 'host', 'https://', 'https://a b', 'ftp://host'])('rejeita endereço inválido %s', (url) => {
    expect(enderecoValido(url, false)).toBe(false);
  });
});
