/**
 * T-0220: as páginas `/termos` e `/privacidade` renderizadas com o texto de verdade de `docs/legal/` (`react-dom/server`):
 * título, vigência, índice lateral e recolhido, [PREENCHER] destacado, sem a citação de modelo, topo e rodapé com os links.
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
  it('topo com o logo e "Privacidade" marcada; rodapé com os dois links', () => {
    expect(privacidade).toMatch(/<img src="data:image\/svg\+xml[^"]*" alt="Macuxi Força de Vendas"/);
    expect(privacidade).toMatch(/<a aria-current="page" class="[^"]*decoration-accent-light[^"]*" href="\/privacidade">Privacidade<\/a>/);
    expect(privacidade).toMatch(/<a class="[^"]*no-underline[^"]*" href="\/termos">Termos de uso<\/a>/);
    const rodape = trecho(privacidade, 'rodape-legal', 'footer');
    expect(rodape).toContain('href="/termos"');
    expect(rodape).toContain('href="/privacidade"');
  });
  it('título da aba', () => {
    expect(metaPrivacidade.title).toEqual({ absolute: 'Política de privacidade — Macuxi FDV' });
  });
});

describe('Termos de uso', () => {
  it('título, índice e "Termos de uso" marcado no topo', () => {
    expect(termos).toMatch(/<h1[^>]*>Termos de uso<\/h1>/);
    expect(trecho(termos, 'legal-indice', 'aside')).toContain('>1. Partes e aceite</a>');
    expect(termos).toMatch(/<a aria-current="page" class="[^"]*decoration-accent-light[^"]*" href="\/termos">Termos de uso<\/a>/);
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
