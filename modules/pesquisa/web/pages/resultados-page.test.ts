import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';

(globalThis as { React?: typeof React }).React = React;

const mocks = vi.hoisted(() => ({
  podeExportar: true,
  questionario: {
    data: {
      versoes: [{ id: 'v1', numero: 1, status: 'publicada', titulo: 'Pesquisa de Campo', perguntas: [] }],
    },
    isFetching: false,
    refetch: vi.fn(async () => ({})),
  },
  resultado: {
    data: {
      tipo: 'versao' as const,
      resultado: {
        total_respostas: 12,
        respondentes_distintos: 10,
        taxa_resposta_pct: 80,
        respostas_suspeitas: 0,
        por_pergunta: [],
      },
    },
    isPending: false,
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  respostas: {
    data: { total: 0, itens: [] },
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  galeria: {
    data: { itens: [] },
    isError: false,
    isFetching: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  usePode: () => mocks.podeExportar,
}));

vi.mock('@macuxi/platform-sdk/web', () => ({
  errorMessage: (e: unknown) => String(e),
}));

vi.mock('../lib/filtros-url', () => ({
  lerFiltrosResultado: () => ({ id: 'q-1', de: '2026-12-01', ate: '2026-12-06', versao: 'v1', equipes: [] }),
  paraBusca: () => '?id=q-1',
}));

vi.mock('../lib/queries', () => ({
  baixarCsv: vi.fn(async () => undefined),
  urlDaFoto: vi.fn(async () => null),
  useFusoDoTenant: () => 'America/Manaus',
  useQuestionario: () => mocks.questionario,
  useResultado: () => mocks.resultado,
  useRespostas: () => mocks.respostas,
  useGaleria: () => mocks.galeria,
}));

import { ResultadosPage } from './resultados-page';

function render(): string {
  return renderToStaticMarkup(createElement(ToastProvider, null, createElement(ResultadosPage)));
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

describe('modulo-pesquisa: ResultadosPage com botão padrão Atualizar no RodapeFixo', () => {
  it('renderiza Atualizar dentro do RodapeFixo (com e sem permissão de exportar) e sem duplicação fora dele', () => {
    mocks.questionario.isFetching = false;
    mocks.resultado.isFetching = false;
    mocks.respostas.isFetching = false;
    mocks.galeria.isFetching = false;

    mocks.podeExportar = true;
    const htmlComExportar = render();
    const { antes, rodape, depois } = extrairRodape(htmlComExportar, 'resultado.rodape');
    expect(rodape).toContain('data-testid="resultado.exportar"');
    expect(rodape).toContain('data-testid="resultado.atualizar"');
    expect(rodape).toContain('>Atualizar<');
    expect(rodape.match(/Atualizar/g)).toHaveLength(1);
    expect(antes).not.toContain('Atualizar');
    expect(depois).not.toContain('Atualizar');

    mocks.podeExportar = false;
    const htmlSemExportar = render();
    const semExp = extrairRodape(htmlSemExportar, 'resultado.rodape');
    expect(semExp.rodape).not.toContain('data-testid="resultado.exportar"');
    expect(semExp.rodape).toContain('data-testid="resultado.atualizar"');
    expect(semExp.rodape).toContain('>Atualizar<');
    mocks.podeExportar = true;
  });

  it('exibe Atualizando… desabilitado durante fetch e dispara refetch real das 4 consultas ao clicar', () => {
    mocks.resultado.isFetching = true;
    const htmlBuscando = render();
    const { rodape } = extrairRodape(htmlBuscando, 'resultado.rodape');
    expect(rodape).toContain('data-testid="resultado.atualizar"');
    expect(rodape).toContain('disabled=""');
    expect(rodape).toContain('>Atualizando…<');

    mocks.resultado.isFetching = false;
    mocks.questionario.refetch.mockClear();
    mocks.resultado.refetch.mockClear();
    mocks.respostas.refetch.mockClear();
    mocks.galeria.refetch.mockClear();

    let botao: ReactElement<{ onClick?: () => void; disabled?: boolean }> | null = null;
    function Capturar() {
      const arvore = ResultadosPage();
      botao = encontrarBotao(arvore, 'resultado.atualizar');
      return null;
    }
    renderToStaticMarkup(createElement(ToastProvider, null, createElement(Capturar)));
    expect(botao).not.toBeNull();
    (botao as ReactElement<{ onClick?: () => void }> | null)?.props.onClick?.();
    expect(mocks.questionario.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.resultado.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.respostas.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.galeria.refetch).toHaveBeenCalledTimes(1);
  });
});
