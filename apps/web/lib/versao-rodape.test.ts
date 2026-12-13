import { afterEach, describe, expect, it, vi } from 'vitest';
import { consultarVersaoViva, escolherVersaoRodape, limparCacheVersaoViva, normalizarVersaoRodape } from './versao-rodape';

describe('ACH-3B-11: versão no rodapé legal (versao-rodape.ts)', () => {
  const envOriginal = process.env.NEXT_PUBLIC_VERSAO;

  afterEach(() => {
    process.env.NEXT_PUBLIC_VERSAO = envOriginal;
    limparCacheVersaoViva();
    vi.restoreAllMocks();
  });

  it('normaliza versão semver removendo prefixo v opcional', () => {
    expect(normalizarVersaoRodape('v1.0.87')).toBe('1.0.87');
    expect(normalizarVersaoRodape('1.0.87')).toBe('1.0.87');
    expect(normalizarVersaoRodape('')).toBeNull();
    expect(normalizarVersaoRodape('dev')).toBeNull();
  });

  it('não rebaixa NEXT_PUBLIC_VERSAO válida para fallback 0.1.0 da API', () => {
    expect(escolherVersaoRodape('0.1.0', '1.0.87')).toBe('1.0.87');
    expect(escolherVersaoRodape('1.0.88', '1.0.87')).toBe('1.0.88');
    expect(escolherVersaoRodape(null, '1.0.87')).toBe('1.0.87');
    expect(escolherVersaoRodape('0.1.0', undefined)).toBe('0.1.0');
  });

  it('consultarVersaoViva preserva NEXT_PUBLIC_VERSAO quando /api-proxy/saude devolve 0.1.0', async () => {
    process.env.NEXT_PUBLIC_VERSAO = '1.0.87';
    vi.stubGlobal('window', {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ versao: '0.1.0' }),
      }),
    );

    const versao = await consultarVersaoViva();
    expect(versao).toBe('1.0.87');
  });
});
