import { readFileSync } from 'node:fs';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';

const mocks = vi.hoisted(() => ({
  monitor: {
    data: {
      conectores: [],
      lotes_recentes: [],
      reconciliacoes_pendentes: [],
      fila_pedidos_erp: { pendentes: 0, entregues: 0, confirmados: 0, falhas: 0 },
    },
    isPending: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
}));

vi.mock('../lib/cliente', () => ({
  useClienteDoBko: () => ({ escopo: 'bko-teste', ativo: true, chamar: vi.fn() }),
  ClienteIntegracaoProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../lib/queries', () => ({
  useSessaoDoBko: () => ({ perfil: 'admin', fuso: 'America/Manaus' }),
  useMonitor: () => mocks.monitor,
}));

vi.mock('./monitor-painel', () => ({
  MonitorPainel: () => createElement('div', { 'data-testid': 'monitor-painel-stub' }),
}));

import { MonitorPage } from './monitor-page';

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

function encontrarBotao(node: ReactNode, testId: string): ReactElement<{ onClick?: () => void; disabled?: boolean }> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const achado = encontrarBotao(item, testId);
      if (achado) return achado;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = node.props as { 'data-testid'?: string; children?: ReactNode; onClick?: () => void; disabled?: boolean };
  if (props['data-testid'] === testId) return node as ReactElement<{ onClick?: () => void; disabled?: boolean }>;
  return encontrarBotao(props.children, testId);
}

describe('monitor-page: botão padrão Atualizar no RodapeFixo', () => {
  const fonte = readFileSync(new URL('./monitor-page.tsx', import.meta.url), 'utf8');

  it('consolida o botão Atualizar exclusivamente dentro do RodapeFixo (sem botão solto no PageHeader) e sem "Sem resposta"', () => {
    expect(fonte).toContain('<RodapeFixo testId="integracao.monitor.rodape"');
    expect(fonte).not.toMatch(/actions=/);
    expect(fonte).not.toMatch(/Sem resposta/);

    mocks.monitor.isFetching = false;
    const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement(MonitorPage)));
    const { antes, rodape, depois } = extrairRodape(html, 'integracao.monitor.rodape');
    expect(rodape).toContain('data-testid="integracao.monitor.atualizar"');
    expect(rodape).toContain('>Atualizar<');
    expect(rodape.match(/Atualizar/g)).toHaveLength(1);
    expect(antes).not.toContain('Atualizar');
    expect(depois).not.toContain('Atualizar');
  });

  it('exibe Atualizando… desabilitado durante o fetch e aciona refetch real ao clicar', () => {
    mocks.monitor.isFetching = true;
    const htmlBuscando = renderToStaticMarkup(createElement(ToastProvider, null, createElement(MonitorPage)));
    const { rodape } = extrairRodape(htmlBuscando, 'integracao.monitor.rodape');
    expect(rodape).toContain('data-testid="integracao.monitor.atualizar"');
    expect(rodape).toContain('disabled=""');
    expect(rodape).toContain('>Atualizando…<');

    mocks.monitor.isFetching = false;
    mocks.monitor.refetch.mockClear();
    const arvore = MonitorPage();
    const botao = encontrarBotao(arvore, 'integracao.monitor.atualizar');
    expect(botao).not.toBeNull();
    botao?.props.onClick?.();
    expect(mocks.monitor.refetch).toHaveBeenCalledTimes(1);
  });
});

describe('monitor-page: um só ClienteIntegracaoProvider no BKO (engenheiro-apps v1.0.31)', () => {
  const pagina = readFileSync(new URL('./monitor-page.tsx', import.meta.url), 'utf8');
  const painel = readFileSync(new URL('./monitor-painel.tsx', import.meta.url), 'utf8');

  it('RF-INT-04: a página passa o cliente ao `useMonitor` e ao painel; só o painel monta o provider', () => {
    expect(pagina).not.toMatch(/ClienteIntegracaoProvider/);
    expect(pagina).toMatch(/useMonitor\(cliente\)/);
    expect(pagina).toMatch(/<MonitorPainel cliente=\{cliente\}/);
    expect(painel.match(/<ClienteIntegracaoProvider/g)).toHaveLength(1);
  });
});
