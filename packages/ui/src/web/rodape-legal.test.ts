/**
 * Paridade absoluta FDV = Macuxi ERP no RodapeLegal:
 * - padrão `'claro'` (login e páginas fora do shell sobre fundo Pérola);
 * - variante `'faixa'` Azul noite (`bg-accent`, `text-faixa-texto` #C9CED5, links brancos sublinhados primeiro,
 *   seguido por `© <ano> · Macuxi FDV v<versão>`, alinhado à esquerda no mobile em 2 linhas compactas e em 1 linha
 *   no desktop, SEM o botão `Baixar app oficial`).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RodapeLegal } from './rodape-legal';

describe('RodapeLegal web (paridade absoluta FDV = Macuxi ERP)', () => {
  it('padrão sem variante mantém desenho claro sobre fundo Pérola (retrocompatível com login)', () => {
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

  it('variante faixa Azul noite segue 100% o ERP: links primeiro, alinhado à esquerda, 2 linhas compactas no mobile, 44px no desktop e sem botão Baixar app oficial', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        produto: 'Macuxi FDV',
        versao: '1.0.55',
        variante: 'faixa',
      }),
    );
    expect(html).toContain('role="contentinfo"');
    expect(html).toContain('data-variante="faixa"');
    expect(html).toContain('sticky bottom-0 z-30');
    expect(html).toContain('min-h-[44px]');
    expect(html).toContain('items-start');
    expect(html).toContain('bg-accent');
    expect(html).toContain('text-faixa-texto');
    expect(html).toContain('text-[13px]');
    expect(html).toContain('pb-[max(0.75rem,env(safe-area-inset-bottom))]');
    expect(html).toContain('>© 2026</span>');
    expect(html).not.toContain('© 2026 Macuxi');
    expect(html).toContain('Macuxi FDV v1.0.55');
    expect(html).toMatch(/href="\/termos"[^>]*data-testid="rodape-legal-termos"/);
    expect(html).toMatch(/href="\/privacidade"[^>]*data-testid="rodape-legal-privacidade"/);
    expect(html.indexOf('rodape-legal-termos')).toBeLessThan(html.indexOf('© 2026'));
    expect(html.indexOf('rodape-legal-privacidade')).toBeLessThan(html.indexOf('© 2026'));
    expect(html).not.toContain('rodape-legal-baixar-app');
    expect(html).not.toContain('Baixar app oficial');
  });

  it('ignora props legadas baixarAppHref/onBaixarApp na faixa Azul noite para manter paridade com o ERP', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        termosUrl: '/termos',
        privacidadeUrl: '/privacidade',
        produto: 'Macuxi FDV',
        versao: '1.0.55',
        baixarAppHref: '/baixar-app',
        onBaixarApp: vi.fn(),
        variante: 'faixa',
      }),
    );
    expect(html).not.toContain('rodape-legal-baixar-app');
    expect(html).not.toContain('Baixar app oficial');
  });

  it('aceita acaoDireita customizada quando informada explicitamente', () => {
    const comCustom = renderToStaticMarkup(
      createElement(RodapeLegal, {
        ano: 2026,
        variante: 'faixa',
        acaoDireita: createElement('span', { 'data-testid': 'acao-extra' }, 'Extra'),
      }),
    );
    expect(comCustom).toContain('data-testid="acao-extra"');
    expect(comCustom).toContain('sm:justify-between');
  });
});
