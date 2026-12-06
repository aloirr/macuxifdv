import { readFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';

(globalThis as { React?: typeof React }).React = React;

vi.mock('@macuxi/platform-sdk/web', () => ({
  api: vi.fn(),
  downloadBlob: vi.fn(),
  errorMessage: (e: unknown) => String(e),
  useSession: () => ({ status: 'authenticated', user: { fuso: 'America/Manaus' } }),
}));

import { TradePage } from './trade-page';

function extrairRodape(html: string, testId: string): { antes: string; rodape: string; depois: string } {
  const marcador = `data-testid="${testId}"`;
  const idx = html.indexOf(marcador);
  expect(idx, `rodapé ${testId} presente`).toBeGreaterThan(-1);
  const inicioFooter = html.lastIndexOf('<footer', idx);
  const fimFooter = html.indexOf('</footer>', idx) + '</footer>'.length;
  return {
    antes: html.slice(0, inicioFooter),
    rodape: html.slice(inicioFooter, fimFooter),
    depois: html.slice(fimFooter),
  };
}

describe('modulo-promotor: TradePage com botão padrão Atualizar no RodapeFixo', () => {
  it('renderiza botão Atualizar exclusivamente dentro do RodapeFixo, desabilitado com Atualizando… enquanto carrega', () => {
    const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement(TradePage)));
    const { antes, rodape, depois } = extrairRodape(html, 'trade.rodape');
    expect(rodape).toContain('data-testid="trade.atualizar"');
    expect(rodape).toContain('disabled=""');
    expect(rodape).toContain('>Atualizando…<');
    expect(antes).not.toContain('Atualizar');
    expect(antes).not.toContain('Atualizando');
    expect(depois).not.toContain('Atualizar');
    expect(depois).not.toContain('Atualizando');
  });

  it('usa RodapeFixo (não RodapeCadastro) e aciona recarregarShare e recarregarRuptura mantendo filtros', () => {
    const fonte = readFileSync(new URL('./trade-page.tsx', import.meta.url), 'utf8');
    expect(fonte).toContain('<RodapeFixo testId="trade.rodape"');
    expect(fonte).not.toContain('<RodapeCadastro');
    expect(fonte).toContain("atualizando ? 'Atualizando…' : 'Atualizar'");
    expect(fonte).toContain('recarregarShare();');
    expect(fonte).toContain('recarregarRuptura();');
    expect(fonte.match(/Atualizar/g)?.length).toBeLessThanOrEqual(2);
  });
});
