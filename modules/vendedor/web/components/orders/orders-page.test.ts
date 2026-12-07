import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';

(globalThis as { React?: typeof React }).React = React;

const mocks = vi.hoisted(() => ({
  perfil: 'vendedor',
  atualizarPedidos: vi.fn(),
  lista: {
    data: { pages: [{ itens: [], total_filtro: { quantidade: 0 } }] },
    isPending: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
    fetchNextPage: vi.fn(async () => ({})),
  },
  statusIa: {
    data: { disponivel: true, usado_mes: 2, limite_mes: 300 },
    refetch: vi.fn(async () => ({})),
  },
}));

vi.mock('@macuxi/platform-sdk/web', () => ({
  downloadBlob: vi.fn(),
  errorMessage: (e: unknown) => String(e),
}));

vi.mock('../../lib/queries', () => ({
  gerarOrcamentoIa: vi.fn(),
  marcarConversaoIa: vi.fn(),
  sugerirItensIa: vi.fn(),
  usePedidos: () => mocks.lista,
  useSessaoDoBko: () => ({ perfil: mocks.perfil, fuso: 'America/Manaus' }),
  useStatusIa: () => mocks.statusIa,
}));

vi.mock('../../lib/use-filtros', () => ({
  useFiltrosNaUrl: () => [{ status: 'pending_approval', seller_id: '', branch_id: '', from: '', to: '', q: '' }, vi.fn()] as const,
}));

vi.mock('./cards-pedidos-erp', () => ({ CardsPedidosErp: () => null }));
vi.mock('./decisoes-alcada', () => ({ DecisoesAlcada: () => null }));
vi.mock('./decisao', () => ({
  AvisoDeDecisao: () => null,
  useAtualizarPedidos: () => mocks.atualizarPedidos,
}));
vi.mock('./modal-novo-pedido', () => ({ ModalNovoPedidoWeb: () => null }));
vi.mock('./modal-orcamento-ia', () => ({ ModalOrcamentoIa: () => null }));
vi.mock('./order-drawer', () => ({ OrderDrawer: () => null }));
vi.mock('./painel-repetir-fase2', () => ({ PainelRepetirFase2: () => null }));
vi.mock('./tabela-pedidos', () => ({ TabelaPedidos: () => null }));

import { OrdersPage } from './orders-page';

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

describe('modulo-vendedor: OrdersPage com botão padrão Atualizar no RodapeFixo', () => {
  it('renderiza Novo pedido, Gerar orçamento com IA (estrelas brilhando), Atualizar e Exportar CSV juntos no RodapeFixo', () => {
    mocks.perfil = 'vendedor';
    mocks.lista.isFetching = false;
    const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement(OrdersPage)));
    const { antes, rodape, depois } = extrairRodape(html, 'pedidos.rodape');
    expect(rodape).toContain('data-testid="pedidos.novo-pedido"');
    expect(rodape).toContain('>Novo pedido<');
    expect(rodape).toContain('data-testid="pedidos.gerar-ia"');
    expect(rodape).toContain('data-icone="ia-estrelas"');
    expect(rodape).toContain('Gerar orçamento com IA');
    expect(rodape).toContain('data-testid="pedidos.exportar-csv"');
    expect(rodape).toContain('data-testid="pedidos.atualizar"');
    expect(rodape).toContain('>Atualizar<');
    expect(rodape.match(/Atualizar/g)).toHaveLength(1);
    expect(antes).not.toContain('Atualizar');
    expect(depois).not.toContain('Atualizar');
  });

  it('RN-PRO-01 / Regra 7: oculta Novo pedido e Gerar orçamento com IA para perfil promotor', () => {
    mocks.perfil = 'promotor';
    mocks.lista.isFetching = false;
    const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement(OrdersPage)));
    const { rodape } = extrairRodape(html, 'pedidos.rodape');
    expect(rodape).not.toContain('data-testid="pedidos.novo-pedido"');
    expect(rodape).not.toContain('data-testid="pedidos.gerar-ia"');
    expect(rodape).toContain('data-testid="pedidos.atualizar"');
    expect(rodape).toContain('data-testid="pedidos.exportar-csv"');
    mocks.perfil = 'vendedor';
  });

  it('exibe Atualizando… desabilitado durante fetch e dispara refetch + invalidação ao clicar', () => {
    mocks.perfil = 'vendedor';
    mocks.lista.isFetching = true;
    const htmlBuscando = renderToStaticMarkup(createElement(ToastProvider, null, createElement(OrdersPage)));
    const { rodape } = extrairRodape(htmlBuscando, 'pedidos.rodape');
    expect(rodape).toContain('data-testid="pedidos.atualizar"');
    expect(rodape).toContain('disabled=""');
    expect(rodape).toContain('>Atualizando…<');

    mocks.lista.isFetching = false;
    mocks.lista.refetch.mockClear();
    mocks.atualizarPedidos.mockClear();

    let botao: ReactElement<{ onClick?: () => void; disabled?: boolean }> | null = null;
    function Capturar() {
      const arvore = OrdersPage();
      botao = encontrarBotao(arvore, 'pedidos.atualizar');
      return null;
    }
    renderToStaticMarkup(createElement(ToastProvider, null, createElement(Capturar)));
    expect(botao).not.toBeNull();
    (botao as ReactElement<{ onClick?: () => void }> | null)?.props.onClick?.();
    expect(mocks.lista.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.atualizarPedidos).toHaveBeenCalledTimes(1);
  });
});
