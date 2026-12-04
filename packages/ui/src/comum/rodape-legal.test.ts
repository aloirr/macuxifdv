/**
 * T-0204 (v1.0.44): rodapé legal (docs/design/v1044-entrada-sem-empresa.md §2). Links de Termos e Privacidade opcionais:
 * sem endereço, não aparecem (nem o separador deles).
 */
import { describe, expect, it } from 'vitest';

import { anoDoRodapeLegal, partesDoRodapeLegal, RODAPE_LEGAL, textoDoRodapeLegal } from './rodape-legal';

describe('partesDoRodapeLegal', () => {
  it('com os dois endereços: a linha completa, na ordem da tela', () => {
    const partes = partesDoRodapeLegal({ ano: 2026, termosUrl: 'https://exemplo.com.br/termos', privacidadeUrl: 'https://exemplo.com.br/privacidade' });
    expect(textoDoRodapeLegal(partes)).toBe('© 2026 Macuxi · Termos de uso · Política de privacidade');
    expect(partes.map((p) => p.tipo)).toEqual(['marca', 'separador', 'link', 'separador', 'link']);
    expect(partes.filter((p) => p.tipo === 'link').map((p) => (p.tipo === 'link' ? p.url : ''))).toEqual([
      'https://exemplo.com.br/termos',
      'https://exemplo.com.br/privacidade',
    ]);
  });

  it('sem endereço: só "© <ano> Macuxi", sem separador solto', () => {
    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2027 }))).toBe('© 2027 Macuxi');
    expect(partesDoRodapeLegal({ ano: 2027, termosUrl: '  ', privacidadeUrl: null })).toHaveLength(1);
  });

  it('um endereço só: aparece só o link dele, com um separador', () => {
    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2026, privacidadeUrl: 'https://exemplo.com.br/p' }))).toBe('© 2026 Macuxi · Política de privacidade');
    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2026, termosUrl: 'https://exemplo.com.br/t' }))).toBe('© 2026 Macuxi · Termos de uso');
  });

  it('o ano sai do relógio quando não vem na prop', () => {
    expect(anoDoRodapeLegal(new Date(2031, 5, 1))).toBe(2031);
  });

  it('sem `ano`, usa o relógio do aparelho', () => {
    // hora-fixa-ok: o padrão é justamente o relógio real; o teste compara com ele
    expect(partesDoRodapeLegal()[0]?.texto).toBe(`© ${new Date().getFullYear()} Macuxi`);
  });

  it('texto 12/16 e alvo do link com pelo menos 44', () => {
    expect(RODAPE_LEGAL).toEqual({ fonte: 12, linha: 16, alvoMinimo: 44 });
  });

  it('produto e versão opcionais ao final, sem repetir "Macuxi" quando o produto já contém a marca', () => {
    const completo = partesDoRodapeLegal({
      ano: 2026,
      termosUrl: '/termos',
      privacidadeUrl: '/privacidade',
      produto: 'Macuxi FDV',
      versao: '1.0.49',
    });
    expect(textoDoRodapeLegal(completo)).toBe('© 2026 · Termos de uso · Política de privacidade · Macuxi FDV v1.0.49');
    expect(completo.map((p) => p.tipo)).toEqual(['marca', 'separador', 'link', 'separador', 'link', 'separador', 'produto']);

    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2026, produto: 'Macuxi FDV', versao: 'v1.0.49' }))).toBe('© 2026 · Macuxi FDV v1.0.49');
    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2026, produto: 'Macuxi FDV', versao: '  ' }))).toBe('© 2026 · Macuxi FDV');
    expect(textoDoRodapeLegal(partesDoRodapeLegal({ ano: 2026, produto: 'Campo', versao: '1.0.49' }))).toBe('© 2026 Macuxi · Campo v1.0.49');
  });
});
