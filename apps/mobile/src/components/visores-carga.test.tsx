/** RD-0088 e T-0186. O arquivo resolvido ainda pode falhar no leitor nativo de Campo e Gestão. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

import { VisorDeFoto } from './visor-foto';
import { PaginasDoPdf } from './visor-pdf';

type Imagem = { onLoadStart: () => void; onLoad: () => void; onError: () => void; accessibilityLabel: string; testID: string };
type Documento = { onLoadComplete: (total: number, caminho: string) => void; onPageChanged: (pagina: number, total: number) => void; onError: () => void };
const sim = vi.hoisted(() => ({ estados: [] as unknown[], i: 0, imagem: null as Imagem | null, pdf: null as Documento | null }));

// Conserva o estado entre os eventos do leitor na mesma montagem em Node.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState<T,>(inicial: T) {
    const i = sim.i++;
    if (!(i in sim.estados)) sim.estados[i] = inicial;
    return [sim.estados[i], (valor: T) => { sim.estados[i] = valor; }];
  },
}));
vi.mock('@macuxi/ui/mobile', () => ({ colors: {}, fonte: {}, radius: {}, shadow: {}, TOUCH: 48, Icon: () => null }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('react-native', () => {
  const View = ({ testID, children, accessibilityLabel }: { testID?: string; children?: ReactNode; accessibilityLabel?: string }) =>
    createElement('div', { 'data-id': testID, 'aria-label': accessibilityLabel }, children);
  return {
    View, Pressable: View, Animated: { Value: class {}, View },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    StyleSheet: { create: <T,>(s: T) => s },
    Image: (props: Imagem) => { sim.imagem = props; return createElement(View, props); },
  };
});
vi.mock('react-native-pdf', () => ({ default: (props: Documento) => { sim.pdf = props; return null; } }));

const falha = vi.fn();
const uri = 'file:///temporario-exemplo';
function render(tipo: 'foto' | 'pdf') {
  sim.i = 0;
  return renderToStaticMarkup(tipo === 'foto'
    ? createElement(VisorDeFoto, { estado: { tipo: 'ok', uri }, aoFalharImagem: falha, aoFechar: vi.fn() })
    : createElement(PaginasDoPdf, { uri, aoFalhar: falha }));
}

beforeEach(() => {
  sim.estados = [];
  sim.imagem = sim.pdf = null;
  falha.mockClear();
});

it('só confirma a foto após onLoad e retira a confirmação ao recarregar ou falhar', () => {
  const inicial = render('foto');
  expect(inicial).not.toContain('visor-foto-carregada');
  sim.imagem!.onLoad();
  const pronta = render('foto');
  expect(pronta).toContain('visor-foto-carregada');
  expect(pronta).toContain('visor-foto-imagem');
  expect(pronta).toContain('aria-label="Foto"');
  expect(pronta).not.toContain(uri);
  sim.imagem!.onLoadStart();
  expect(render('foto')).toBe(inicial);
  sim.imagem!.onLoad();
  sim.imagem!.onError();
  expect(render('foto')).toBe(inicial);
  expect(falha).toHaveBeenCalledOnce();
});

it.each(['carga', 'página'])('exige os dois eventos do PDF, mesmo recebendo %s primeiro', (primeiro) => {
  const inicial = render('pdf');
  expect(inicial).not.toContain('visor-pdf-pagina-');
  const carga = () => sim.pdf!.onLoadComplete(2, uri);
  const pagina = () => sim.pdf!.onPageChanged(1, 2);
  const [um, dois] = primeiro === 'carga' ? [carga, pagina] : [pagina, carga];
  um();
  expect(render('pdf')).toBe(inicial);
  dois();
  expect(render('pdf')).toContain('visor-pdf-pagina-1');
  sim.pdf!.onPageChanged(2, 2);
  const segunda = render('pdf');
  expect(segunda).toContain('visor-pdf-pagina-2');
  expect(segunda).not.toMatch(/pagina-1|aria-label|temporario-exemplo/);
  sim.pdf!.onError();
  expect(render('pdf')).toBe(inicial);
  expect(falha).toHaveBeenCalledOnce();
});

it('descarta páginas impossíveis ou com total divergente, inclusive após uma página válida', () => {
  const inicial = render('pdf');
  sim.pdf!.onLoadComplete(1, uri);
  sim.pdf!.onPageChanged(1, 1);
  expect(render('pdf')).toContain('visor-pdf-pagina-1');
  for (const [pagina, total] of [[2, 1], [1, 2], [0, 1], [0.5, 1]]) {
    sim.pdf!.onPageChanged(pagina, total);
    expect(render('pdf')).toBe(inicial);
  }
});
