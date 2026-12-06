import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';

(globalThis as { React?: typeof React }).React = React;

const mocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams('data=2026-12-06&indicador=vendas&periodo=mes&status=aberto'),
  visao: {
    data: {
      data: '2026-12-06',
      resumo: {
        em_visita: 2,
        em_rota: 1,
        sem_checkin: 0,
        vendas_cents: 150000,
        pedidos: 4,
        cobertura_pct: 80,
        visitas_planejadas_realizadas: 8,
        visitas_planejadas: 10,
        atingimento_pct: 75,
        meta_cents: 200000,
        a_faturar_cents: 50000,
        faturado_cents: 100000,
      },
      equipes: [],
      gestores: [],
      membros: [],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  ranking: {
    data: {
      indicador: 'vendas' as const,
      periodo: 'mes' as const,
      inicio: '2026-12-01',
      fim: '2026-12-06',
      linhas: [],
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  fila: {
    data: { resumo: { total: 0, criticos: 0, hoje: 0 }, itens: [] },
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  alertas: {
    data: { itens: [] },
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  trajeto: {
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => mocks.searchParams,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/gestor',
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  usePode: () => true,
}));

vi.mock('@macuxi/platform-sdk/web', () => ({
  downloadBlob: vi.fn(),
  errorMessage: (e: unknown) => String(e),
  useSession: () => ({ status: 'authenticated', user: { id: 'u-1', perfil: 'supervisor', fuso: 'America/Manaus' } }),
}));

vi.mock('../lib/queries', () => ({
  useVisaoEquipe: () => mocks.visao,
  useRanking: () => mocks.ranking,
  useFila: () => mocks.fila,
  useAlertas: () => mocks.alertas,
  useDispensarAlerta: () => ({ isPending: false, mutate: vi.fn() }),
  useFusoDoTenant: () => 'America/Manaus',
  useTrajeto: () => mocks.trajeto,
}));

import { AlertasPage } from './alertas-page';
import { AprovacoesPage } from './aprovacoes-page';
import { PainelEquipePage } from './painel-page';
import { RankingPage } from './ranking-page';
import { TrajetoDoDiaPage } from './trajeto-do-dia';

function render(node: ReactElement): string {
  return renderToStaticMarkup(createElement(ToastProvider, null, node));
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

describe('modulo-gestor: botão padrão Atualizar no RodapeFixo (sem duplicação e com Atualizando…)', () => {
  const cenarios = [
    {
      nome: 'PainelEquipePage',
      componente: () => createElement(PainelEquipePage),
      rodapeId: 'gestor.painel.rodape',
      botaoId: 'gestor.painel.atualizar',
      estado: () => mocks.visao,
    },
    {
      nome: 'RankingPage',
      componente: () => createElement(RankingPage),
      rodapeId: 'gestor.ranking.rodape',
      botaoId: 'gestor.ranking.atualizar',
      estado: () => mocks.ranking,
    },
    {
      nome: 'AprovacoesPage',
      componente: () => createElement(AprovacoesPage),
      rodapeId: 'gestor.aprovacoes.rodape',
      botaoId: 'gestor.aprovacoes.atualizar',
      estado: () => mocks.fila,
    },
    {
      nome: 'AlertasPage',
      componente: () => createElement(AlertasPage),
      rodapeId: 'gestor.alertas.rodape',
      botaoId: 'gestor.alertas.atualizar',
      estado: () => mocks.alertas,
    },
    {
      nome: 'TrajetoDoDiaPage',
      componente: () => createElement(TrajetoDoDiaPage),
      rodapeId: 'gestor.trajeto.rodape',
      botaoId: 'gestor.trajeto.atualizar',
      estado: () => mocks.visao,
    },
  ] as const;

  for (const c of cenarios) {
    it(`${c.nome}: renderiza Atualizar apenas dentro do RodapeFixo e exibe Atualizando… desabilitado durante fetch`, () => {
      const st = c.estado();
      st.isFetching = false;
      st.refetch.mockClear();

      const htmlNormal = render(c.componente());
      const { antes, rodape, depois } = extrairRodape(htmlNormal, c.rodapeId);
      expect(rodape).toContain(`data-testid="${c.botaoId}"`);
      expect(rodape).toContain('>Atualizar<');
      expect(rodape.match(/Atualizar/g)).toHaveLength(1);
      expect(antes).not.toContain('Atualizar');
      expect(depois).not.toContain('Atualizar');

      st.isFetching = true;
      const htmlBuscando = render(c.componente());
      const { rodape: rodapeBuscando } = extrairRodape(htmlBuscando, c.rodapeId);
      expect(rodapeBuscando).toContain(`data-testid="${c.botaoId}"`);
      expect(rodapeBuscando).toContain('disabled=""');
      expect(rodapeBuscando).toContain('>Atualizando…<');
      st.isFetching = false;
    });
  }

  it('AprovacoesPage: clique no botão Atualizar aciona refetch real da fila', () => {
    mocks.fila.isFetching = false;
    mocks.fila.refetch.mockClear();
    let botao: ReactElement<{ onClick?: () => void; disabled?: boolean }> | null = null;
    function Capturar() {
      const arvore = AprovacoesPage();
      botao = encontrarBotao(arvore, 'gestor.aprovacoes.atualizar');
      return null;
    }
    renderToStaticMarkup(createElement(ToastProvider, null, createElement(Capturar)));
    expect(botao).not.toBeNull();
    (botao as ReactElement<{ onClick?: () => void }> | null)?.props.onClick?.();
    expect(mocks.fila.refetch).toHaveBeenCalledTimes(1);
  });
});
