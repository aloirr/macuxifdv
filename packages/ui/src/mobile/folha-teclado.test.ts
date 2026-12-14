/** Folha real no Campo e Gestão. Controla separadamente o relógio, o quadro e cada resposta nativa. */
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FolhaPeriodo } from './filtro';
import { Folha } from './folha';

type Medida = (x: number, y: number, largura: number, altura: number) => void;
type Evento = (e: { endCoordinates: { screenY: number; height: number } }) => void;
const nativo = vi.hoisted(() => ({
  largura: 320,
  altura: 640,
  efeitos: [] as Array<() => void | (() => void)>,
  eventos: new Map<string, Evento>(),
  moldura: vi.fn<(responder: Medida) => void>(),
  campo: { measureInWindow: vi.fn<(responder: Medida) => void>() },
  scrollTo: vi.fn(),
}));
vi.mock('react', async (carregar) => ({
  ...await carregar<typeof import('react')>(),
  useEffect: (efeito: () => void | (() => void)) => nativo.efeitos.push(efeito),
}));
vi.mock('react-native', () => {
  type Props = { children?: ReactNode; ref?: { current: unknown }; pointerEvents?: string };
  const View = ({ children, ref, pointerEvents }: Props) => {
    if (ref) ref.current = { measureInWindow: pointerEvents === 'none' ? (f: Medida) => f(0, 0, nativo.largura, nativo.altura) : nativo.moldura };
    return children;
  };
  return {
    View, Modal: View, Pressable: View, Text: View,
    ScrollView: ({ ref, children }: Props) => {
      if (ref) ref.current = { scrollTo: nativo.scrollTo };
      return children;
    },
    Keyboard: { addListener: (nome: string, ouvir: Evento) => {
      nativo.eventos.set(nome, ouvir);
      return { remove: () => nativo.eventos.delete(nome) };
    } },
    TextInput: { State: { currentlyFocusedInput: () => nativo.campo } },
    Platform: { OS: 'android', select: (x: { android: unknown }) => x.android },
    StyleSheet: { create: (s: object) => s, absoluteFill: {} },
    Animated: { View, Value: class { interpolate() { return 0; } setValue() {} } },
  };
});
vi.mock('react-native-safe-area-context', async () => ({
  SafeAreaProvider: (await import('react')).Fragment, initialWindowMetrics: null,
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
}));
vi.mock('./icon', () => ({ Icon: () => null }));
vi.mock('./base', () => ({ Botao: () => null }));
vi.mock('./formulario', () => ({ Segmentado: () => null }));
vi.mock('./movimento-rn', () => ({ useReduzirMovimento: () => true, Pressionavel: ({ children }: { children?: ReactNode }) => children }));

const agendarQuadro = vi.fn<(executar: () => void) => void>();
const quadro = () => {
  expect(agendarQuadro).toHaveBeenCalledOnce();
  agendarQuadro.mock.calls[0]![0]();
};
let desmontar: () => void;
const evento = (nome: string, altura = 262) => nativo.eventos.get(nome)!({ endCoordinates: { screenY: nativo.altura - altura, height: altura } });
function montar(folha: ReactNode) {
  const html = renderToStaticMarkup(folha);
  const limpezas = nativo.efeitos.splice(0).map((efeito) => efeito());
  desmontar = () => limpezas.splice(0).forEach((limpar) => limpar?.());
  return html;
}
beforeEach(() => {
  nativo.largura = 320;
  nativo.altura = 640;
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', agendarQuadro);
});
afterEach(() => {
  desmontar();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('T-0090 · Busca de pedidos na folha Período', () => {
  function abrir(extra?: ReactNode) {
    return montar(createElement(FolhaPeriodo, {
      visivel: true, onFechar: vi.fn(), hoje: '2026-12-14',
      atalhos: [{ id: 'mes', rotulo: 'Este mês' }], atalhoAtivo: 'mes', escolha: null,
      onAtalho: vi.fn(), onEscolher: vi.fn(), onLimpar: vi.fn(), extra,
      textos: {
        titulo: 'Período', fechar: 'Fechar', escolher: 'Escolher dia, mês ou ano', voltar: 'Atalhos', limpar: 'Limpar',
        dia: 'Dia', mes: 'Mês', ano: 'Ano', mesAnterior: 'Mês anterior', proximoMes: 'Próximo mês', anoAnterior: 'Ano anterior', proximoAno: 'Próximo ano',
      },
    }));
  }

  it('não observa o teclado se a folha só oferece datas', () => {
    abrir();
    expect(nativo.eventos.size).toBe(0);
  });

  describe.each(['Campo', 'Gestão'])('%s', (app) => {
    // Mesmas medidas nos dois apps. Campo ampliado em tela estreita e proporções dos vídeos G20 e C11.
    // A rolagem deixa a borda inferior do campo 8 unidades acima do teclado.
    it.each([
      { largura: 320, altura: 640, teclado: 262, topo: 448, campo: 72, deslocamento: 150 },
      { largura: 360, altura: 780, teclado: 336, topo: 542, campo: 45, deslocamento: 151 },
      { largura: 540, altura: 864, teclado: 279, topo: 742, campo: 34, deslocamento: 199 },
    ])('revela a busca com altura de $campo em $largura × $altura', ({ largura, altura, teclado, topo, campo, deslocamento }) => {
      nativo.largura = largura;
      nativo.altura = altura;
      const html = abrir(createElement(
        Fragment, null,
        createElement('input', { id: 'orders-busca' }),
        app === 'Gestão' ? createElement('select', { id: 'orders-vendedor' }) : null,
      ));
      expect(html).toContain('orders-busca');
      expect(html.includes('orders-vendedor')).toBe(app === 'Gestão');
      expect(nativo.eventos.has('keyboardDidShow')).toBe(true);
      evento('keyboardDidShow', teclado);
      vi.advanceTimersByTime(120);
      quadro();
      const base = altura - teclado;
      nativo.moldura.mock.calls[0]![0](0, 126, largura, base - 126);
      nativo.campo.measureInWindow.mock.calls[0]![0](0, topo, largura, campo);
      expect(nativo.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: deslocamento, animated: true });
    });
  });
});

describe('Rolagem da Folha com o mesmo campo em foco', () => {
  beforeEach(() => {
    montar(createElement(Folha, { visivel: true, evitarTeclado: true, onFechar: vi.fn(), rotuloFechar: 'Fechar' }));
    evento('keyboardDidShow');
    vi.advanceTimersByTime(119);
  });

  it('cancela o prazo anterior se o teclado fechar antes dos 120 ms', () => {
    evento('keyboardDidHide', 0);
    vi.advanceTimersByTime(1);
    expect(agendarQuadro).not.toHaveBeenCalled();
  });

  it('rola os 18 dp encobertos mais 8 dp de folga quando a medição continua válida', () => {
    vi.advanceTimersByTime(1);
    quadro();
    nativo.moldura.mock.calls[0]![0](0, 126, 320, 228);
    nativo.campo.measureInWindow.mock.calls[0]![0](0, 324, 320, 48);
    expect(nativo.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 26, animated: true });
  });

  it('ignora o quadro se o teclado já fechou', () => {
    vi.advanceTimersByTime(1);
    evento('keyboardDidHide', 0);
    quadro();
    expect(nativo.moldura).not.toHaveBeenCalled();
  });

  it.each([0, 180])('descarta a moldura anterior quando o teclado passa para %i dp', (altura) => {
    vi.advanceTimersByTime(1);
    quadro();
    evento(altura ? 'keyboardDidShow' : 'keyboardDidHide', altura);
    nativo.moldura.mock.calls[0]![0](0, 126, 320, 228);
    expect(nativo.campo.measureInWindow).not.toHaveBeenCalled();
  });

  it.each(['fechar o teclado', 'mudar a altura', 'desmontar a folha'])('ignora a resposta tardia do campo após %s', (acao) => {
    vi.advanceTimersByTime(1);
    quadro();
    nativo.moldura.mock.calls[0]![0](0, 126, 320, 228);
    if (acao === 'fechar o teclado') evento('keyboardDidHide', 0);
    else if (acao === 'mudar a altura') evento('keyboardDidShow', 180);
    else desmontar();
    nativo.campo.measureInWindow.mock.calls[0]![0](0, 324, 320, 48);
    expect(nativo.scrollTo).not.toHaveBeenCalled();
  });
});
