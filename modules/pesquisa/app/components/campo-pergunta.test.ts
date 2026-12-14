import { ALVO_TOQUE, colors, contraste, MINIMO_CONTRASTE } from '@macuxi/ui/mobile/puro';
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampoPergunta } from './campo-pergunta';

type Bloco = { children?: ReactNode };
type Estilo = { borderColor: string; backgroundColor?: string; minHeight: number };
type Opcao = Bloco & {
  testID: string;
  accessibilityRole: string;
  accessibilityState: { checked: boolean };
  onPress: () => void;
  style: (Estilo | false)[];
};
const opcoes = vi.hoisted(() => new Map<string, Opcao>());

vi.mock('react-native', () => {
  const bloco = (p: Bloco) => p.children;
  return { StyleSheet: { create: (s: object) => s }, Text: bloco, View: bloco };
});
vi.mock('@macuxi/ui/mobile', async () => ({
  ...await import('@macuxi/ui/mobile/puro'),
  type: {}, fonte: {},
  Cartao: (p: Bloco) => p.children,
  Icon: ({ name }: { name: string }) => name,
  Pressionavel: (p: Opcao) => {
    opcoes.set(p.testID, p);
    return p.children;
  },
}));

const pergunta = { id: '00000000-0000-4000-8000-000000000001', tipo: 'sim_nao', obrigatoria: false, enunciado: 'Tem o produto na gôndola?' } as const;
const resposta = (valor: boolean) => ({ pergunta_id: pergunta.id, tipo: pergunta.tipo, valor });
const responder = vi.fn();

function montar(valor?: boolean) {
  opcoes.clear();
  return renderToStaticMarkup(createElement(CampoPergunta, {
    pergunta, ordem: 1, item: valor === undefined ? undefined : resposta(valor),
    agora: () => new Date(0), onResponder: responder, onLimpar: vi.fn(),
  }));
}

describe('RF-PES-01 · resposta Sim e Não no formulário de Campo e Gestão', () => {
  beforeEach(() => {
    vi.stubGlobal('React', { createElement, Fragment });
    responder.mockClear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([undefined, true, false])('mantém borda visível, alvo e indicação da resposta %s', (valor) => {
    const texto = montar(valor);
    expect([...opcoes.keys()]).toEqual(['pesquisa.pergunta-1.sim', 'pesquisa.pergunta-1.nao']);
    for (const [id, opcao] of opcoes) {
      const marcada = valor === id.endsWith('.sim');
      expect(opcao.accessibilityRole).toBe('radio');
      expect(opcao.accessibilityState.checked).toBe(marcada);
      const estilo: Estilo = Object.assign({}, ...opcao.style);
      expect(estilo.minHeight).toBeGreaterThanOrEqual(ALVO_TOQUE);
      expect(contraste(estilo.borderColor, colors.surface)).toBeGreaterThanOrEqual(MINIMO_CONTRASTE.grafico);
      expect(estilo.borderColor).toBe(marcada ? colors.accent : colors.lineStrong);
    }
    // A seleção também é distinguível sem perceber a mudança de cor.
    expect(texto).toContain(valor === undefined ? 'SimNão' : valor ? 'checkSimNão' : 'SimcheckNão');
  });

  it('troca Sim por Não sem transformar a resposta negativa em ausência de resposta', () => {
    montar();
    opcoes.get('pesquisa.pergunta-1.sim')!.onPress();
    montar(true);
    opcoes.get('pesquisa.pergunta-1.nao')!.onPress();
    expect(responder.mock.calls).toEqual([[resposta(true)], [resposta(false)]]);
  });
});
