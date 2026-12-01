/**
 * T-0220: as páginas `/termos` e `/privacidade` renderizadas com o texto de verdade de `docs/legal/` (`react-dom/server`):
 * título, vigência, índice lateral e recolhido, [PREENCHER] destacado, sem a citação de modelo, topo só com o logo e os links
 * só no rodapé ("L2 sim", 01/12/2026).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import Privacidade, { metadata as metaPrivacidade } from '@/app/privacidade/page';
import Termos, { metadata as metaTermos } from '@/app/termos/page';

const privacidade = renderToStaticMarkup(<Privacidade />);
const termos = renderToStaticMarkup(<Termos />);

/** Trecho do HTML entre a marca `data-testid` e o fim do elemento `tag` que a contém. */
function trecho(html: string, testId: string, tag: string): string {
  const i = html.indexOf(`data-testid="${testId}"`);
  expect(i, testId).toBeGreaterThan(-1);
  return html.slice(i, html.indexOf(`</${tag}>`, i));
}

describe('Política de privacidade', () => {
  it('título sem o sufixo do produto e a vigência abaixo dele', () => {
    expect(privacidade).toMatch(/<h1[^>]*>Política de Privacidade<\/h1><p data-testid="legal-vigencia"[^>]*><strong[^>]*>Versão 1\.0<\/strong>/);
    expect(privacidade).not.toContain('— Macuxi FDV');
  });
  it('índice lateral com os 15 itens, o 1º ativo, e o mesmo índice recolhido em "Nesta página"', () => {
    const lateral = trecho(privacidade, 'legal-indice', 'aside');
    expect(lateral.match(/<li[ >]/g)).toHaveLength(15);
    expect(lateral).toMatch(/<a href="#1-quem-somos" aria-current="location"[^>]*border-accent-light[^>]*>1\. Quem somos<\/a>/);
    expect(lateral).toContain('href="#15-contato"');
    const recolhido = trecho(privacidade, 'legal-indice-recolhido', 'details');
    expect(recolhido).not.toMatch(/<details[^>]* open/);
    expect(recolhido).toContain('<summary');
    expect(recolhido.match(/<li>/g)).toHaveLength(15);
    expect(privacidade).toMatch(/<h2 id="15-contato"/);
  });
  it('[PREENCHER] destacado (warning-soft) e sem a citação de modelo', () => {
    expect(privacidade).toMatch(/<mark data-testid="legal-preencher" class="[^"]*bg-warning-soft[^"]*text-warning[^"]*">\[PREENCHER: razão social\]<\/mark>/);
    expect(privacidade).not.toContain('Modelo de mercado');
    expect(privacidade).not.toMatch(/\*\*|<blockquote/);
  });
  it('tabela e sublista do markdown', () => {
    expect(privacidade).toContain('<th');
    expect(privacidade).toMatch(/<ul class="[^"]*list-\[circle\][^"]*"><li[^>]*>hospedagem/);
  });
  it('topo só com o logo; os dois links só no rodapé, com os nomes do kit', () => {
    const topo = privacidade.slice(privacidade.indexOf('<header'), privacidade.indexOf('</header>'));
    expect(topo).toMatch(/<img src="data:image\/svg\+xml[^"]*" alt="Macuxi Força de Vendas"/);
    expect(topo).not.toMatch(/<a |<nav/);
    const rodape = trecho(privacidade, 'rodape-legal', 'footer');
    expect(rodape).toMatch(/href="\/termos"[^>]*>Termos de uso</);
    expect(rodape).toMatch(/href="\/privacidade"[^>]*>Política de privacidade</);
    expect(privacidade.match(/href="\/termos"/g)).toHaveLength(1);
    expect(privacidade.match(/href="\/privacidade"/g)).toHaveLength(1);
  });
  it('título da aba', () => {
    expect(metaPrivacidade.title).toEqual({ absolute: 'Política de privacidade — Macuxi FDV' });
  });
});

describe('Termos de uso', () => {
  it('título, índice e topo sem links', () => {
    expect(termos).toMatch(/<h1[^>]*>Termos de uso<\/h1>/);
    expect(trecho(termos, 'legal-indice', 'aside')).toContain('>1. Partes e aceite</a>');
    expect(termos.slice(termos.indexOf('<header'), termos.indexOf('</header>'))).not.toMatch(/<a |<nav/);
    expect(termos.match(/href="\/termos"/g)).toHaveLength(1);
    expect(termos).not.toContain('Modelo de mercado');
    expect(termos).toContain('data-testid="legal-preencher"');
  });
  it('link interno do texto para a Política', () => {
    expect(termos).toMatch(/<a href="\/privacidade" class="[^"]*">Política de Privacidade<\/a>/);
  });
  it('título da aba', () => {
    expect(metaTermos.title).toEqual({ absolute: 'Termos de uso — Macuxi FDV' });
  });
});
