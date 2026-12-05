/**
 * RODAPE aprovado (simulação v2.2; paridade ERP↔FDV):
 * - padrão `'claro'` (login e páginas fora do shell sobre fundo Pérola);
 * - variante `'faixa'` Azul noite (`bg-accent`, `text-faixa-texto` #C9CED5, links brancos sublinhados com `max-sm:min-h-[44px]`,
 *   safe-area inferior, `© <ano>` sem repetir "Macuxi" quando `produto` já contém "Macuxi", e botão `Baixar app oficial` à direita).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CLASSE_BOTAO_RODAPE_FAIXA, RodapeLegal } from './rodape-legal';

describe('RodapeLegal web (RODAPE aprovado)', () => {
  it('padrão sem variante mantém desenho claro sobre fundo Pérola (retrocompatível com login e portal)', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        className: 'mt-auto w-full pt-6',
      }),
    );
    expect(html).toContain('data-testid="rodape-legal"');
    expect(html).toContain('data-variante="claro"');
    expect(html).not.toContain('bg-accent');
    expect(html).toContain('© 2026 Macuxi');
    expect(html).toContain('text-ink-2');
    expect(html).toContain('text-ink-3');
    expect(html).toContain('text-accent-ink underline underline-offset-2');
    expect(html).toContain('min-h-[44px]');
  });

  it('variante faixa Azul noite inclui safe-area inferior, evita repetir Macuxi com produto e usa links brancos', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        produto: 'Macuxi FDV',
        versao: '1.0.49',
        variante: 'faixa',
      }),
    );
    expect(html).toContain('data-variante="faixa"');
    expect(html).toContain('sticky bottom-0 z-30');
    expect(html).toContain('border-t border-white/10');
    expect(html).toContain('shadow-[0_-4px_14px_rgba(22,32,42,0.14)]');
    expect(html).toContain('bg-accent');
    expect(html).toContain('text-faixa-texto');
    expect(html).toContain('gap-1.5');
    expect(html).toContain('py-2');
    expect(html).toContain('pb-[max(0.5rem,env(safe-area-inset-bottom))]');
    expect(html).toContain('>© 2026</span>');
    expect(html).not.toContain('© 2026 Macuxi');
    expect(html).toContain('Macuxi FDV v1.0.49');
    expect(html).toMatch(/href="\/termos"[^>]*data-testid="rodape-legal-termos"/);
    expect(html).toMatch(/href="\/privacidade"[^>]*data-testid="rodape-legal-privacidade"/);
    expect(html).toContain('text-white underline underline-offset-2');
    expect(html).not.toContain('max-sm:min-h-[44px]');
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
        variante: 'faixa',
      }),
    );
    expect(interno).toContain('data-testid="rodape-legal-baixar-app"');
    expect(interno).toContain('>Baixar app oficial</a>');
    expect(interno).toContain('href="/baixar-app"');
    expect(interno).toContain(CLASSE_BOTAO_RODAPE_FAIXA);
    expect(interno).toContain('border-faixa-texto');
    expect(interno).toContain('h-9 w-full');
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
        variante: 'faixa',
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
        variante: 'faixa',
      }),
    );
    expect(comBotao).toContain('<button type="button" data-testid="rodape-legal-baixar-app"');
    expect(comBotao).toContain('>Baixar app oficial</button>');

    const comCustom = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        variante: 'faixa',
        acaoDireita: createElement('span', { 'data-testid': 'acao-extra' }, 'Extra'),
      }),
    );
    expect(comCustom).toContain('data-testid="acao-extra"');
    expect(comCustom).not.toContain('rodape-legal-baixar-app');
  });
});
