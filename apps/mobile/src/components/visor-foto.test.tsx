/**
 * RD-0088: visor de foto comum do shell, renderizado com `react-dom/server` e `react-native`/kit simulados:
 * - estados: carregando, foto (com o rótulo acessível) e sem sinal ("Sem internet");
 * - uma saída pelo X ou pelo rodapé em caso de erro;
 * - zoom pelos gestos reais do `PanResponder`: pinça (2 dedos), arraste limitado à área e toque duplo (aproxima / volta);
 * - T-0200 (simulação 03): uma foto só, sem contador nem setas; o ⋮ "Mais opções" só com `aoTrocar`; "Trocar foto" fecha o
 *   menu e chama `aoTrocar` (o `trocarFotoPdv` do Core, testado no Core);
 * - revisão do designer-ux (T-0200): o menu abre sob o topo medido (fonte grande), o "Fechar menu" é botão e o voltar do
 *   Android fecha só o menu.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Props = {
  children?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  hitSlop?: number;
  onLayout?: (e: unknown) => void;
  accessibilityRole?: string;
  accessibilityLiveRegion?: string;
  style?: unknown;
  onAccessibilityAction?: (e: unknown) => void;
};
type Config = Record<string, (e: unknown, gesto?: { dx: number; dy: number }) => unknown>;

const sim = vi.hoisted(() => ({
  config: null as Config | null,
  valores: [] as { atual: number }[],
  fechar: null as (() => void) | null,
  folgaFechar: 0,
  espacoTopo: null as { paddingHorizontal: number; paddingVertical: number; gap: number } | null,
  layout: null as ((e: unknown) => void) | null,
  toques: {} as Record<string, () => void>,
  layouts: {} as Record<string, (e: unknown) => void>,
  voltar: [] as (() => boolean)[],
  removidos: 0,
  acoes: {} as Record<string, (e: unknown) => void>,
  configs: [] as Config[],
}));

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const host = (tag: string) =>
    function Host({ children, testID, accessibilityLabel, onPress, hitSlop, onLayout, accessibilityRole, accessibilityLiveRegion, style, onAccessibilityAction }: Props) {
      if (testID === 'visor-foto-fechar' && onPress) {
        sim.fechar = onPress;
        sim.folgaFechar = hitSlop ?? 0;
      }
      if (testID === 'visor-foto-topo') sim.espacoTopo = style as typeof sim.espacoTopo;
      if (testID && onAccessibilityAction) sim.acoes[testID] = onAccessibilityAction;
      if (testID === 'visor-foto-area' && onLayout) sim.layout = onLayout;
      if (testID && onPress) sim.toques[testID] = onPress;
      if (testID && onLayout) sim.layouts[testID] = onLayout;
      const top = (Array.isArray(style) ? style : [style]).reduce<unknown>((t, e) => (e && typeof e === 'object' && 'top' in e ? (e as { top: unknown }).top : t), undefined);
      return createElement(
        tag,
        {
          ...(testID ? { 'data-testid': testID } : {}),
          ...(accessibilityLabel ? { 'aria-label': accessibilityLabel } : {}),
          ...(accessibilityLiveRegion ? { 'aria-live': accessibilityLiveRegion } : {}),
          ...(accessibilityRole ? { role: accessibilityRole } : {}),
          ...(typeof top === 'number' ? { 'data-top': top } : {}),
        },
        children,
      );
    };
  class Value {
    atual: number;
    constructor(v: number) {
      this.atual = v;
      sim.valores.push(this);
    }
    setValue(v: number) {
      this.atual = v;
    }
  }
  return {
    View: host('div'),
    ScrollView: host('section'),
    Text: host('span'),
    Pressable: host('button'),
    Image: ({
      testID,
      accessibilityLabel,
      source,
    }: {
      testID: string;
      accessibilityLabel: string;
      source: { uri: string };
    }) => createElement('img', { 'data-testid': testID, alt: accessibilityLabel, src: source.uri }),
    ActivityIndicator: ({ testID }: { testID: string }) =>
      createElement('progress', { 'data-testid': testID }),
    Animated: { Value, View: host('div') },
    PanResponder: {
      create: (c: Config) => {
        sim.config = c;
        sim.configs.push(c);
        return { panHandlers: {} };
      },
    },
    StyleSheet: { create: <T,>(s: T) => s },
    BackHandler: {
      addEventListener: (_nome: string, f: () => boolean) => {
        sim.voltar.push(f);
        return { remove: () => (sim.removidos += 1) };
      },
    },
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@macuxi/ui/mobile', async () => {
  const { createElement } = await import('react');
  return {
    colors: new Proxy({}, { get: () => '#000' }),
    fonte: new Proxy({}, { get: () => ({}) }),
    radius: new Proxy({}, { get: () => 0 }),
    shadow: new Proxy({}, { get: () => ({}) }),
    TOUCH: 48,
    BarraDeAcoes: ({ acoes }: { acoes: { testID: string; rotulo: string; aoAcionar: () => void }[] }) =>
      createElement('footer', null, acoes.map(({ testID, rotulo, aoAcionar }) => {
        sim.toques[testID] = aoAcionar;
        return createElement('button', { key: testID, 'data-testid': testID }, rotulo);
      })),
    Icon: ({ name, size }: { name: string; size: number }) => createElement('i', { 'data-icone': name, 'data-tamanho': size }),
  };
});

import { TEXTO_FOTO_INDISPONIVEL, TEXTO_SEM_SINAL_FOTO } from '@/lib/foto-pdv';
import type { EstadoVisor } from '@/lib/visor-foto';
import { TEXTO_PDF_INDISPONIVEL } from '@/lib/visor-pdf';
import { escutarVoltarDoMenu, MenuDoVisor, topoDoMenu, VisorDeFoto } from './visor-foto';

function render(estado: EstadoVisor, aoFechar = () => undefined): string {
  return renderToStaticMarkup(
    createElement(VisorDeFoto, {
      titulo: 'Atacadinho Cachoeirinha',
      subtitulo: 'Fachada · 08/11/2026',
      estado,
      aoFechar,
    }),
  );
}

/** Evento de toque do RN com os dedos na tela (`touches`) e o ponto do dedo que saiu (`pageX/pageY`). */
function ev(dedos: [number, number][], solto?: [number, number]): unknown {
  return {
    nativeEvent: {
      touches: dedos.map(([x, y]) => ({ pageX: x, pageY: y })),
      pageX: solto?.[0] ?? 0,
      pageY: solto?.[1] ?? 0,
    },
  };
}

/** escala, x e y aplicados (ordem de criação no componente: escala, tx, ty). */
function zoom(): { escala: number; x: number; y: number } {
  const [escala, x, y] = sim.valores.slice(-3);
  return { escala: escala!.atual, x: x!.atual, y: y!.atual };
}

beforeEach(() => {
  sim.config = null;
  sim.valores.length = 0;
  sim.fechar = null;
  sim.folgaFechar = 0;
  sim.espacoTopo = null;
  sim.layout = null;
  sim.toques = {};
  sim.layouts = {};
  sim.voltar = [];
  sim.removidos = 0;
  sim.acoes = {};
  sim.configs = [];
});

describe('VisorDeFoto — estados', () => {
  it.each(['foto', 'PDF'])('Fechar no visor de %s alcança 48 dp dentro do topo sem invadir o título', (tipo) => {
    const aoFechar = vi.fn();
    const html = renderToStaticMarkup(createElement(VisorDeFoto, {
      estado: { tipo: 'ok', uri: 'file:///exemplo' },
      aoFechar,
      ...(tipo === 'PDF' ? { conteudo: () => createElement('section') } : {}),
    }));
    expect(html).toContain('aria-label="Fechar" role="button"');
    expect(html).toContain('data-icone="close" data-tamanho="22"');
    expect(22 + 2 * sim.folgaFechar).toBe(48);
    const { paddingHorizontal, paddingVertical, gap } = sim.espacoTopo!;
    expect(Math.min(paddingHorizontal, paddingVertical, gap)).toBeGreaterThanOrEqual(sim.folgaFechar);
    sim.fechar?.();
    expect(aoFechar).toHaveBeenCalledOnce();
  });

  it('topo com fechar, título e subtítulo; carregando', () => {
    const html = render({ tipo: 'carregando' });
    expect(html).toContain('aria-label="Fechar"');
    expect(html).toContain('data-icone="close"');
    expect(html).toContain('Atacadinho Cachoeirinha');
    expect(html).toContain('Fachada · 08/11/2026');
    expect(html).toContain('data-testid="visor-foto-carregando"');
  });

  it('foto aberta com o rótulo acessível; fechar chama aoFechar', () => {
    const aoFechar = vi.fn();
    const html = render({ tipo: 'ok', uri: 'file:///fotos/a.jpg' }, aoFechar);
    expect(html).toContain('src="file:///fotos/a.jpg"');
    expect(html).toContain('alt="Foto"');
    expect(html).not.toContain('alt="Fachada');
    sim.fechar?.();
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it('sem sinal: a mensagem aprovada, sem imagem', () => {
    const html = render({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO });
    expect(html).toContain('Sem internet');
    expect(html).not.toContain('Volte e tente');
    expect(html).not.toContain('<img');
  });

  it.each([
    ['o PDF', TEXTO_PDF_INDISPONIVEL],
    ['a foto', TEXTO_FOTO_INDISPONIVEL],
  ])('identifica %s sem título e oferece um único retorno no rodapé', (alvo, mensagem) => {
    const aoFechar = vi.fn();
    const html = renderToStaticMarkup(createElement(VisorDeFoto, { estado: { tipo: 'erro', mensagem }, aoFechar }));
    expect(html).toContain(`aria-live="polite">Não foi possível abrir ${alvo}. Volte e tente de novo.</span>`);
    expect(html).toContain('<footer><button data-testid="visor-foto-fechar">Voltar</button></footer>');
    expect(html.match(/visor-foto-fechar/g)).toHaveLength(1);
    expect(html).not.toContain('data-icone="close"');
    sim.toques['visor-foto-fechar']!();
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it('T-0186: com `conteudo` (visor de PDF), as páginas no lugar da foto, com o mesmo topo', () => {
    const html = renderToStaticMarkup(
      createElement(VisorDeFoto, { titulo: 'NF 123', estado: { tipo: 'ok', uri: 'file:///cache/visor-pdf/a.pdf' }, aoFechar: () => undefined, conteudo: (uri: string) => createElement('section', { 'data-uri': uri }) }),
    );
    expect(html).toContain('data-uri="file:///cache/visor-pdf/a.pdf"');
    expect(html).toContain('NF 123');
    expect(html).not.toContain('<img');
  });
});

describe('VisorDeFoto — zoom', () => {
  function abrir(): Config {
    render({ tipo: 'ok', uri: 'file:///fotos/a.jpg' });
    sim.layout?.({ nativeEvent: { layout: { width: 400, height: 600 } } });
    return sim.config!;
  }

  it('pinça: dedos se afastando o dobro dobram a escala; soltar mantém', () => {
    const c = abrir();
    c.onPanResponderGrant!(
      ev([
        [100, 300],
        [200, 300],
      ]),
    );
    c.onPanResponderMove!(
      ev([
        [50, 300],
        [250, 300],
      ]),
    );
    expect(zoom()).toEqual({ escala: 2, x: 0, y: 0 });
    c.onPanResponderRelease!(ev([], [250, 300]));
    expect(zoom().escala).toBe(2);
  });

  it('arraste com a foto aproximada, limitado à borda; na foto inteira não arrasta', () => {
    const c = abrir();
    c.onPanResponderGrant!(ev([[200, 300]]));
    c.onPanResponderMove!(ev([[260, 340]]));
    expect(zoom()).toEqual({ escala: 1, x: 0, y: 0 });
    c.onPanResponderRelease!(ev([], [260, 340]));
    // pinça até 2x, depois arrasta muito para a direita: para em (2-1)*400/2 = 200
    c.onPanResponderGrant!(
      ev([
        [100, 300],
        [200, 300],
      ]),
    );
    c.onPanResponderMove!(
      ev([
        [50, 300],
        [250, 300],
      ]),
    );
    c.onPanResponderRelease!(ev([], [250, 300]));
    c.onPanResponderGrant!(ev([[200, 300]]));
    c.onPanResponderMove!(ev([[900, 330]]));
    expect(zoom()).toEqual({ escala: 2, x: 200, y: 30 });
  });

  it('toque duplo aproxima a foto inteira e o seguinte volta ao tamanho inteiro', () => {
    const c = abrir();
    const tocar = () => {
      c.onPanResponderGrant!(ev([[200, 300]]));
      c.onPanResponderRelease!(ev([], [200, 300]));
    };
    tocar();
    tocar();
    expect(zoom().escala).toBe(2.5);
    tocar();
    tocar();
    expect(zoom()).toEqual({ escala: 1, x: 0, y: 0 });
  });

  it('o visor não cede o gesto no meio da pinça', () => {
    expect(abrir().onPanResponderTerminationRequest!(ev([]))).toBe(false);
  });
});

describe('VisorDeFoto — uma foto só e o ⋮ "Trocar foto" (T-0200)', () => {
  const foto: EstadoVisor = { tipo: 'ok', uri: 'file:///fotos/a.jpg' };

  it('sem contador, sem setas e sem ⋮ quando o pedido não traz `trocar`', () => {
    const html = render(foto);
    expect(html).not.toMatch(/\d+ de \d+/);
    expect(html).not.toContain('Foto anterior');
    expect(html).not.toContain('Próxima foto');
    expect(html).not.toContain('Mais opções');
    expect(html).not.toContain('data-testid="visor-foto-mais"');
  });

  it('com `aoTrocar`: ⋮ "Mais opções" no topo, ainda sem contador nem setas; o menu só abre no toque', () => {
    const html = renderToStaticMarkup(
      createElement(VisorDeFoto, { titulo: 'Cliente Teste', subtitulo: 'Fachada · 26/11/2026 14:32', estado: foto, aoFechar: () => undefined, aoTrocar: () => undefined }),
    );
    expect(html).toContain('aria-label="Mais opções"');
    expect(html).toContain('data-icone="mais"');
    expect(html).toContain('Fachada · 26/11/2026 14:32');
    expect(html).not.toMatch(/\d+ de \d+/);
    expect(html).not.toContain('Trocar foto');
    expect(typeof sim.toques['visor-foto-mais']).toBe('function');
  });

  it('menu: "Trocar foto" fecha o menu e chama `aoTrocar`; tocar fora só fecha', () => {
    const aoFechar = vi.fn();
    const aoTrocar = vi.fn();
    const html = renderToStaticMarkup(createElement(MenuDoVisor, { topo: 64, aoFechar, aoTrocar }));
    expect(html).toContain('Trocar foto');
    expect(html).toContain('data-icone="camera"');
    sim.toques['visor-foto-menu-fora']!();
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(aoTrocar).not.toHaveBeenCalled();
    sim.toques['visor-foto-trocar']!();
    expect(aoFechar).toHaveBeenCalledTimes(2);
    expect(aoTrocar).toHaveBeenCalledTimes(1);
  });

  it('falha da troca: a mensagem aparece sob o topo e a foto continua', () => {
    const html = renderToStaticMarkup(
      createElement(VisorDeFoto, { titulo: 'Cliente Teste', estado: foto, aoFechar: () => undefined, aoTrocar: () => undefined, aviso: 'Não foi possível trocar a foto. Tente de novo.' }),
    );
    expect(html).toContain('data-testid="visor-foto-aviso"');
    expect(html).toContain('Não foi possível trocar a foto. Tente de novo.');
    expect(html).toContain('src="file:///fotos/a.jpg"');
  });

  it('o menu abre logo abaixo do topo medido (fonte grande cresce o topo); antes da medida, 64', () => {
    renderToStaticMarkup(createElement(VisorDeFoto, { titulo: 'Cliente Teste', estado: foto, aoFechar: () => undefined, aoTrocar: () => undefined }));
    expect(typeof sim.layouts['visor-foto-topo']).toBe('function');
    expect(topoDoMenu(0)).toBe(64);
    expect(topoDoMenu(97)).toBe(97);
    const html = renderToStaticMarkup(createElement(MenuDoVisor, { topo: 97, aoFechar: () => undefined, aoTrocar: () => undefined }));
    expect(html).toMatch(/data-testid="visor-foto-menu" data-top="97"/);
  });

  it('"Fechar menu" (toque fora) é botão para o leitor de tela', () => {
    const html = renderToStaticMarkup(createElement(MenuDoVisor, { topo: 64, aoFechar: () => undefined, aoTrocar: () => undefined }));
    expect(html).toMatch(/aria-label="Fechar menu" role="button"/);
  });

  it('voltar do Android com o menu aberto fecha só o menu e consome o voltar; desligar remove a escuta', () => {
    const aoFechar = vi.fn();
    const desligar = escutarVoltarDoMenu(aoFechar);
    expect(sim.voltar).toHaveLength(1);
    expect(sim.voltar[0]!()).toBe(true);
    expect(aoFechar).toHaveBeenCalledTimes(1);
    desligar();
    expect(sim.removidos).toBe(1);
  });
});

describe('VisorDeFoto — galeria (T-0205)', () => {
  function comGaleria(estado: EstadoVisor, indice = 1, total = 5) {
    const aoMudar = vi.fn();
    const html = renderToStaticMarkup(
      createElement(VisorDeFoto, { titulo: 'Travex', subtitulo: 'PAF.1434', estado, aoFechar: () => undefined, galeria: { indice, total, aoMudar } }),
    );
    return { html, aoMudar };
  }

  it('topo só com ✕ e "n de N" (sem título, subtítulo nem setas)', () => {
    const { html } = comGaleria({ tipo: 'ok', uri: 'file:///cache/b.foto' });
    expect(html).toContain('aria-label="Fechar"');
    expect(html).toMatch(/data-testid="visor-foto-contador" aria-live="polite" role="adjustable">2 de 5</);
    expect(html).not.toContain('Travex');
    expect(html).not.toContain('PAF.1434');
    expect(html).not.toContain('Foto anterior');
    expect(html).not.toContain('Próxima foto');
  });

  it('deslizar um dedo na foto inteira para a esquerda vai à próxima; para a direita, à anterior; a foto acompanha o dedo', () => {
    const { aoMudar } = comGaleria({ tipo: 'ok', uri: 'file:///cache/b.foto' });
    sim.layout?.({ nativeEvent: { layout: { width: 400, height: 600 } } });
    const c = sim.config!;
    c.onPanResponderGrant!(ev([[300, 300]]));
    c.onPanResponderMove!(ev([[150, 310]]));
    expect(zoom().x).toBe(-150);
    c.onPanResponderRelease!(ev([], [150, 310]));
    expect(aoMudar).toHaveBeenLastCalledWith(2);
    expect(zoom()).toEqual({ escala: 1, x: 0, y: 0 });
    c.onPanResponderGrant!(ev([[100, 300]]));
    c.onPanResponderMove!(ev([[250, 300]]));
    c.onPanResponderRelease!(ev([], [250, 300]));
    expect(aoMudar).toHaveBeenLastCalledWith(0);
    expect(aoMudar).toHaveBeenCalledTimes(2);
  });

  it('pinça e arraste com a foto aproximada não trocam a foto', () => {
    const { aoMudar } = comGaleria({ tipo: 'ok', uri: 'file:///cache/b.foto' });
    sim.layout?.({ nativeEvent: { layout: { width: 400, height: 600 } } });
    const c = sim.config!;
    c.onPanResponderGrant!(
      ev([
        [100, 300],
        [200, 300],
      ]),
    );
    c.onPanResponderMove!(
      ev([
        [50, 300],
        [250, 300],
      ]),
    );
    c.onPanResponderRelease!(ev([], [250, 300]));
    c.onPanResponderGrant!(ev([[300, 300]]));
    c.onPanResponderMove!(ev([[100, 300]]));
    c.onPanResponderRelease!(ev([], [100, 300]));
    expect(zoom().escala).toBe(2);
    expect(aoMudar).not.toHaveBeenCalled();
  });

  it('permite rolar a mensagem na vertical e trocar de foto na horizontal', () => {
    const { html, aoMudar } = comGaleria({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO }, 0, 3);
    expect(html).toContain('Sem internet');
    expect(html).toContain('1 de 3');
    sim.layouts['visor-foto-deslizavel']!({ nativeEvent: { layout: { width: 400, height: 600 } } });
    const c = sim.config!;
    expect(c.onStartShouldSetPanResponderCapture!(ev([], [300, 300]))).toBe(false);
    expect(c.onMoveShouldSetPanResponderCapture!({}, { dx: 10, dy: -50 })).toBe(false);
    expect(c.onMoveShouldSetPanResponderCapture!({}, { dx: -50, dy: 10 })).toBe(true);
    c.onPanResponderRelease!(ev([], [100, 300]));
    expect(aoMudar).toHaveBeenCalledWith(1);
  });

  it('leitor de tela: o contador é ajustável e para nas pontas', () => {
    const { aoMudar } = comGaleria({ tipo: 'ok', uri: 'file:///cache/e.foto' }, 4, 5);
    const acao = sim.acoes['visor-foto-contador']!;
    acao({ nativeEvent: { actionName: 'increment' } });
    expect(aoMudar).not.toHaveBeenCalled();
    acao({ nativeEvent: { actionName: 'decrement' } });
    expect(aoMudar).toHaveBeenCalledWith(3);
  });

  it('sem galeria, um dedo na foto inteira não move nem troca (como hoje)', () => {
    render({ tipo: 'ok', uri: 'file:///fotos/a.jpg' });
    const c = sim.config!;
    c.onPanResponderGrant!(ev([[300, 300]]));
    c.onPanResponderMove!(ev([[100, 300]]));
    c.onPanResponderRelease!(ev([], [100, 300]));
    expect(zoom()).toEqual({ escala: 1, x: 0, y: 0 });
    expect(render({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO })).not.toContain('visor-foto-deslizavel');
  });
});
