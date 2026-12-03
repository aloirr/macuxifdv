/**
 * RODAPE aprovado (simulação v2.2; paridade ERP↔FDV): rodapé Azul noite (`bg-accent`, texto `text-faixa-texto` #C9CED5,
 * links brancos sublinhados com `max-sm:min-h-[44px]`, produto/versão e botão `Baixar app oficial` à direita em
 * `h-[34px]` desktop / `h-[44px]` largura total mobile e contorno `border-faixa-texto`), além da variante `'claro'`
 * para telas fora do shell (login sobre fundo Pérola).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CLASSE_BOTAO_RODAPE_FAIXA, RodapeLegal } from './rodape-legal';

describe('RodapeLegal web (RODAPE aprovado)', () => {
  it('padrão faixa Azul noite com produto, versão e links brancos sublinhados com alvo mobile 44 px', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        produto: 'Macuxi FDV',
        versao: '1.0.49',
      }),
    );
    expect(html).toContain('data-testid="rodape-legal"');
    expect(html).toContain('data-variante="faixa"');
    expect(html).toContain('bg-accent');
    expect(html).toContain('text-faixa-texto');
    expect(html).toContain('© 2026 Macuxi');
    expect(html).toContain('Macuxi FDV v1.0.49');
    expect(html).toMatch(/href="\/termos"[^>]*data-testid="rodape-legal-termos"/);
    expect(html).toMatch(/href="\/privacidade"[^>]*data-testid="rodape-legal-privacidade"/);
    expect(html).toContain('text-white underline underline-offset-2');
    expect(html).toContain('max-sm:min-h-[44px]');
    expect(html).not.toContain('rodape-legal-baixar-app');
  });

  it('renderiza botão "Baixar app oficial" à direita com baixarAppHref (link interno ou externo)', () => {
    const interno = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        produto: 'Macuxi FDV',
        versao: '1.0.49',
        baixarAppHref: '/baixar-app',
      }),
    );
    expect(interno).toContain('data-testid="rodape-legal-baixar-app"');
    expect(interno).toContain('>Baixar app oficial</a>');
    expect(interno).toContain('href="/baixar-app"');
    expect(interno).toContain(CLASSE_BOTAO_RODAPE_FAIXA);
    expect(interno).toContain('border-faixa-texto');
    expect(interno).toContain('h-[44px] w-full');
    expect(interno).toContain('sm:h-[34px] sm:w-auto');
    expect(interno).toContain('hover:bg-white/10');
    expect(interno).toContain('sm:justify-between');
    expect(interno.indexOf('data-testid="rodape-legal-baixar-app"')).toBeGreaterThan(interno.indexOf('Macuxi FDV v1.0.49'));
    // link interno não abre nova aba
    expect(interno.slice(interno.indexOf('data-testid="rodape-legal-baixar-app"'))).not.toContain('target="_blank"');

    const externo = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        baixarAppHref: 'https://macuxifdv.com.br/app',
      }),
    );
    expect(externo).toContain('target="_blank"');
    expect(externo).toContain('rel="noopener noreferrer"');
  });

  it('aceita onBaixarApp como <button> e acaoDireita customizada', () => {
    const onBaixarApp = vi.fn();
    const comBotao = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        produto: 'Macuxi FDV',
        onBaixarApp,
      }),
    );
    expect(comBotao).toContain('<button type="button" data-testid="rodape-legal-baixar-app"');
    expect(comBotao).toContain('>Baixar app oficial</button>');

    const comCustom = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        acaoDireita: createElement('span', { 'data-testid': 'acao-extra' }, 'Extra'),
      }),
    );
    expect(comCustom).toContain('data-testid="acao-extra"');
    expect(comCustom).not.toContain('rodape-legal-baixar-app');
  });

  it('variante claro mantém o desenho discreto sobre fundo Pérola para telas fora do shell', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        variante: 'claro',
        className: 'mt-auto w-full pt-6',
      }),
    );
    expect(html).toContain('data-variante="claro"');
    expect(html).not.toContain('bg-accent');
    expect(html).toContain('text-ink-2');
    expect(html).toContain('text-ink-3');
    expect(html).toContain('text-accent-ink underline underline-offset-2');
    expect(html).toContain('min-h-[44px]');
  });
});
