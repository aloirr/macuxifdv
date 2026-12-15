import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import { ModalNovoPedidoWeb, type PropsModalNovoPedidoWeb } from './modal-novo-pedido';
import { ModalOrcamentoIa, type PropsModalOrcamentoIa } from './modal-orcamento-ia';
import type { EstadoPagamentoWeb } from './seletor-cliente-pagamento-web';

(globalThis as { React?: typeof React }).React = React;

const mocks = vi.hoisted(() => ({
  estados: null as null | unknown[],
  indice: 0,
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

vi.mock('react', async (importar) => {
  const react = await importar<typeof import('react')>();
  return {
    ...react,
    useState<T>(inicial: T) {
      const estados = mocks.estados;
      if (!estados) return react.useState(inicial);
      const indice = mocks.indice++;
      if (!(indice in estados)) estados[indice] = inicial;
      return [estados[indice], (valor: T) => { estados[indice] = valor; }];
    },
  };
});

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
vi.mock('./modal-novo-pedido', async (importar) => ({
  ...await importar<typeof import('./modal-novo-pedido')>(), ModalNovoPedidoWeb: () => null,
}));
vi.mock('./modal-orcamento-ia', () => ({ ModalOrcamentoIa: () => null }));
vi.mock('./order-drawer', () => ({ OrderDrawer: () => null }));
vi.mock('./painel-repetir-fase2', () => ({ PainelRepetirFase2: () => null }));
vi.mock('./tabela-pedidos', () => ({ TabelaPedidos: () => null }));

import { OrdersPage } from './orders-page';

function renderizar(Tela: () => ReactElement | null = OrdersPage) {
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(ToastProvider, null, createElement(Tela))));
}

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
    const html = renderizar();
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
    const html = renderizar();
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
    const htmlBuscando = renderizar();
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
    renderizar(Capturar);
    expect(botao).not.toBeNull();
    (botao as ReactElement<{ onClick?: () => void }> | null)?.props.onClick?.();
    expect(mocks.lista.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.atualizarPedidos).toHaveBeenCalledTimes(1);
  });

  it('RN-IA-06: mantém a revisão na página e permite retomar e ajustar mesmo sem cota', () => {
    // O renderizador de servidor não monta o DOM. Conserve apenas o estado de OrdersPage entre cliques.
    const estados: unknown[] = [];
    function tela() {
      let arvore: ReactNode = null;
      renderizar(() => {
        mocks.indice = 0;
        mocks.estados = estados;
        try {
          arvore = OrdersPage();
        } finally {
          mocks.estados = null;
        }
        return null;
      });
      const filhos = (arvore as ReactElement<{ children: ReactNode[] }> | null)?.props.children ?? [];
      const modal = <T,>(tipo: unknown) => (filhos.find((el) => isValidElement(el) && el.type === tipo) as ReactElement<T> | undefined)?.props;
      return {
        botao: (id: string) => encontrarBotao(arvore, 'pedidos.' + id),
        assistente: modal<PropsModalOrcamentoIa>(ModalOrcamentoIa),
        revisao: modal<PropsModalNovoPedidoWeb>(ModalNovoPedidoWeb),
      };
    }
    const original = mocks.statusIa.data;
    const pagamento = { cliente: { id: 'c' }, forma: { id: 'f' }, prazo: { id: 'p' } } as EstadoPagamentoWeb;
    const rascunho: RascunhoOrcamentoIaResposta = {
      telemetria_id: '00000000-0000-4000-8000-000000000001',
      cliente: { id: 'c', codigo: '01', nome: 'Loja', filial_id: 'filial', tabela_preco_nome: 'Loja', bloqueado_so_orcamento: false },
      forma_pagamento_id: 'f', prazo_pagamento_id: 'p', forma_pagamento_nome: 'Boleto', prazo_pagamento_nome: '30 dias',
      frete_tipo: 'CIF', subtotal_tabela_cents: 2400, descontos_cents: 0,
      itens: [{ product_id: 'v', unidade: 'UN', sku: '01', nome: 'Vela', aplicacao: null, embalagem_rotulo: 'UN',
        fator_embalagem: 1, preco_unitario_cents: 1200, preco_embalagem_cents: 1200, quantidade: 2, quantidade_base: 2,
        estoque_disponivel_base: 8, estoque_suficiente: true, subtotal_cents: 2400, justificativa_curta: '' }],
      alertas: [], nao_encontrados: [], total_cents: 2400, cota_usuario: { usado_mes: 300, limite_mes: 300 },
    };
    try {
      tela().botao('gerar-ia')!.props.onClick!();
      const assistente = tela().assistente!;
      expect(assistente.aberto).toBe(true);
      mocks.statusIa.data = { disponivel: false, usado_mes: 300, limite_mes: 300 };
      assistente.onAbrirRevisao!(rascunho, pagamento);
      const primeira = tela().revisao!;
      expect(primeira).toMatchObject({ aberto: true, iaDisponivel: false });
      primeira.onFechar();
      expect(tela().botao('gerar-ia')).toBeNull();
      expect(tela().revisao?.aberto).toBe(false);
      tela().botao('retomar-ia')!.props.onClick!();
      expect(tela().revisao).toMatchObject({ aberto: true, itensIniciais: primeira.itensIniciais });
      tela().revisao!.onAjustar!();
      expect(tela().assistente).toMatchObject({ aberto: true, emRevisao: true, iaDisponivel: false });
      tela().assistente!.onFechar();
      expect(tela().revisao?.aberto).toBe(true);
      tela().revisao!.onDescartar!();
      expect(tela().botao('retomar-ia')).toBeNull();
      expect(tela().revisao).toBeUndefined();
    } finally {
      mocks.statusIa.data = original;
    }
  });
});
