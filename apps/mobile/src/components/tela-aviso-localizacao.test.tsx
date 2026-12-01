/**
 * T-0221, critério 8 (RN-CORE-13): tela do aviso em destaque da localização, renderizada com `react-dom/server` e
 * `react-native`/kit simulados (como `tela-permissoes.test.tsx`). Faixa com o título, o texto da ficha §4.2 por variante, o
 * link da Política de privacidade e os botões "Continuar" e "Agora não", que respondem `true` e `false`.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { TEXTOS_AVISO_LOCALIZACAO, URL_POLITICA_PRIVACIDADE } from '@/lib/aviso-localizacao';

type Props = { children?: ReactNode; testID?: string };
const host = (tag: string) =>
  function Host({ children, testID }: Props) {
    return createElement(tag, testID ? { 'data-testid': testID } : {}, children);
  };

const abertos: string[] = [];
const botoes: Record<string, () => void> = {};

vi.mock('react-native', () => ({
  View: host('div'),
  Text: host('span'),
  ScrollView: host('main'),
  StyleSheet: { create: <T,>(s: T) => s, absoluteFill: {}, hairlineWidth: 1 },
  AccessibilityInfo: { announceForAccessibility: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }), exitApp: () => undefined },
  Linking: {
    openURL: (u: string) => {
      abertos.push(u);
      return Promise.resolve();
    },
  },
}));
vi.mock('expo-status-bar', () => ({ StatusBar: ({ style }: { style: string }) => createElement('meta', { 'data-barra': style }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@macuxi/ui/mobile', () => ({
  colors: new Proxy({}, { get: () => '#000' }),
  fonte: new Proxy({}, { get: () => ({}) }),
  CABECALHO: { respiroCorpo: 16 },
  estiloBarraDeStatus: (comCabecalho: boolean) => (comCabecalho ? 'light' : 'dark'),
  CabecalhoTela: ({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) =>
    createElement('header', { 'data-testid': 'cabecalho-tela' }, createElement('h1', null, titulo), subtitulo ? createElement('p', null, subtitulo) : null),
  Card: host('section'),
  LinkTexto: ({ rotulo, testID, onPress }: { rotulo: string; testID: string; onPress: () => void }) => {
    botoes[testID] = onPress;
    return createElement('a', { 'data-testid': testID }, rotulo);
  },
  Button: ({ label, testID, variant, onPress }: { label: string; testID: string; variant: string; onPress: () => void }) => {
    botoes[testID] = onPress;
    return createElement('button', { 'data-testid': testID, 'data-variante': variant }, label);
  },
}));

async function render(variante: 'campo' | 'gestao', onResponder: (c: boolean) => void = () => undefined): Promise<string> {
  const { TelaAvisoLocalizacao } = await import('./tela-aviso-localizacao');
  return renderToStaticMarkup(createElement(TelaAvisoLocalizacao, { variante, onResponder }));
}

describe('TelaAvisoLocalizacao (RN-CORE-13, ficha §4.2)', () => {
  it('Campo: faixa "Localização" sem subtítulo, texto, quem vê, passo seguinte, link e os 2 botões', async () => {
    const html = await render('campo');
    expect(html).toContain('<header data-testid="cabecalho-tela"><h1>Localização</h1></header>');
    expect(html).toContain('data-barra="light"');
    // os literais ficam no teste da lib (RD-4015); aqui, que a tela mostra os textos da variante, na ordem do cartão
    const t = TEXTOS_AVISO_LOCALIZACAO.campo;
    expect(html).toContain(t.texto);
    expect(html).toContain(t.quemVe);
    expect(html).toContain(t.passoSeguinte.replace(/"/g, '&quot;'));
    expect(html).toContain(`<a data-testid="aviso-localizacao-privacidade">${t.link}</a>`);
    // o link fica dentro do cartão, logo depois do "Quem vê" (revisão de UX L1)
    const cartao = html.slice(html.indexOf('<section'), html.indexOf('</section>'));
    expect(cartao.indexOf(t.quemVe)).toBeLessThan(cartao.indexOf('aviso-localizacao-privacidade'));
    expect(cartao.indexOf('aviso-localizacao-privacidade')).toBeLessThan(cartao.indexOf('aviso-localizacao-passo'));
    expect(html).toContain('<button data-testid="aviso-localizacao-continuar" data-variante="accent">Continuar</button>');
    expect(html).toContain('<button data-testid="aviso-localizacao-agora-nao" data-variante="ghost">Agora não</button>');
    // "Continuar" vem antes de "Agora não" (o principal primeiro)
    expect(html.indexOf('Continuar')).toBeLessThan(html.indexOf('Agora não'));
  });

  it('Gestão (supervisor): texto do trajeto, sem check-in, e "Quem vê: o seu gerente"', async () => {
    const html = await render('gestao');
    expect(html).toContain(TEXTOS_AVISO_LOCALIZACAO.gestao.texto);
    expect(html).not.toContain('check-in');
    expect(html).toContain(TEXTOS_AVISO_LOCALIZACAO.gestao.quemVe);
  });

  it('"Continuar" responde true, "Agora não" responde false e o link abre a Política de privacidade', async () => {
    const respostas: boolean[] = [];
    await render('campo', (c) => respostas.push(c));
    botoes['aviso-localizacao-continuar']!();
    botoes['aviso-localizacao-agora-nao']!();
    botoes['aviso-localizacao-privacidade']!();
    expect(respostas).toEqual([true, false]);
    expect(abertos).toEqual([URL_POLITICA_PRIVACIDADE]);
  });
});
