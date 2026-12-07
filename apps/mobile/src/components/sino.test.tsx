/**
 * Modal do sino no Android: `navigationBarTranslucent` + `SafeAreaProvider` com `initialWindowMetrics` + `ScrollView`
 * com `maxHeight` segura e `paddingBottom >= 64` (piso de 48 dp da barra de 3 botões + 16 dp de folga), garantindo que
 * o balão de recados e tarefas nunca fique sobreposto pelos botões de navegação do celular.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sim = vi.hoisted(() => ({
  os: 'android' as 'android' | 'ios',
  insets: { top: 24, bottom: 0, left: 0, right: 0 },
  alturaJanela: 800,
  modalProps: null as null | Record<string, unknown>,
  safeAreaProps: null as null | Record<string, unknown>,
  scrollProps: null as null | Record<string, unknown>,
  fundoStyle: null as null | Record<string, unknown>,
  balaoStyle: null as null | Record<string, unknown>,
  initialMetrics: { frame: { x: 0, y: 0, width: 390, height: 800 }, insets: { top: 24, bottom: 48, left: 0, right: 0 } },
}));

function achatarEstilo(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(achatarEstilo));
  if (typeof style === 'object') return style as Record<string, unknown>;
  return {};
}

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return sim.os;
    },
  },
  StyleSheet: { create: <T,>(o: T) => o },
  useWindowDimensions: () => ({ width: 390, height: sim.alturaJanela, scale: 1, fontScale: 1 }),
  Modal: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => {
    sim.modalProps = props;
    return createElement('div', { 'data-testid': 'modal-sino' }, children);
  },
  Pressable: ({ children, testID, style }: { children?: ReactNode; testID?: string; style?: unknown }) => {
    const flat = achatarEstilo(style);
    if (testID === 'sino-fundo') sim.fundoStyle = flat;
    if (testID === 'sino-balao') sim.balaoStyle = flat;
    return createElement('div', { 'data-testid': testID }, children);
  },
  ScrollView: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => {
    sim.scrollProps = { ...props, style: achatarEstilo(props.style) };
    return createElement('div', { 'data-testid': String(props.testID ?? 'scroll') }, children);
  },
}));

vi.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: sim.initialMetrics,
  SafeAreaProvider: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => {
    sim.safeAreaProps = props;
    return createElement('div', { 'data-testid': 'safe-area-provider' }, children);
  },
  useSafeAreaInsets: () => sim.insets,
}));

vi.mock('expo-router', () => ({ router: { navigate: vi.fn() } }));
vi.mock('@macuxi/platform-sdk/react', () => ({ useVisaoShell: () => ({ pagina: () => ({}) }) }));
vi.mock('@/state/bloqueio-do-shell', () => ({ bloqueioDoShell: { tentarSair: (fn: () => void) => fn() } }));
vi.mock('@macuxi/ui/mobile', () => ({
  colors: { scrim: 'rgba(0,0,0,0.4)', surface: '#fff' },
  radius: { lg: 16 },
  shadow: { aviso: {} },
  SinoNotificacoes: ({ testID }: { testID?: string }) => createElement('button', { 'data-testid': testID }),
}));
vi.mock('@macuxi/core/app', () => ({
  useInicioCampo: () => ({ sino: { total: 2 } }),
  BalaoRecadosETarefas: () => createElement('section', { 'data-testid': 'balao-core' }, 'Recados'),
}));

const { Sino } = await import('./sino');

describe('Sino — proteção contra a barra de 3 botões do Android', () => {
  beforeEach(() => {
    sim.os = 'android';
    sim.insets = { top: 24, bottom: 0, left: 0, right: 0 };
    sim.alturaJanela = 800;
    sim.modalProps = null;
    sim.safeAreaProps = null;
    sim.scrollProps = null;
    sim.fundoStyle = null;
    sim.balaoStyle = null;
  });

  it('usa navigationBarTranslucent, SafeAreaProvider com initialWindowMetrics, ScrollView e respiro inferior >= 48 dp no Android', () => {
    const html = renderToStaticMarkup(createElement(Sino, { testID: 'sino' }));

    expect(html).toContain('data-testid="safe-area-provider"');
    expect(html).toContain('data-testid="sino-rolagem"');
    expect(html).toContain('data-testid="balao-core"');

    expect(sim.modalProps).toMatchObject({
      transparent: true,
      statusBarTranslucent: true,
      navigationBarTranslucent: true,
    });
    expect(sim.safeAreaProps?.initialMetrics).toBe(sim.initialMetrics);
    expect(sim.scrollProps).toMatchObject({
      bounces: false,
      showsVerticalScrollIndicator: false,
    });

    // Android com insets.bottom === 0: piso de 48 dp + 16 dp de folga = 64 dp
    expect(sim.fundoStyle?.paddingBottom).toBe(64);
    expect(Number(sim.fundoStyle?.paddingBottom)).toBeGreaterThanOrEqual(48);
    expect(sim.fundoStyle?.paddingTop).toBe(96);
    expect(sim.balaoStyle?.maxHeight).toBe(640);
    expect((sim.scrollProps?.style as Record<string, unknown>)?.maxHeight).toBe(640);
  });

  it('soma o inset real quando o Android reporta barra maior que 48 dp e respeita iOS', () => {
    sim.insets = { top: 32, bottom: 56, left: 0, right: 0 };
    renderToStaticMarkup(createElement(Sino, { testID: 'sino' }));
    expect(sim.fundoStyle?.paddingBottom).toBe(72);

    sim.os = 'ios';
    sim.insets = { top: 44, bottom: 34, left: 0, right: 0 };
    renderToStaticMarkup(createElement(Sino, { testID: 'sino' }));
    expect(sim.fundoStyle?.paddingBottom).toBe(50);
  });
});
