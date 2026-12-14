import { AccessibilityInfo, Keyboard, type ScrollView, type Text, type View } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acompanharResposta, focarPergunta } from './foco-pergunta';

const nativo = vi.hoisted(() => ({
  eventos: new Map<string, () => void>(),
  teclado: 474,
  campo: { getBoundingClientRect: vi.fn(() => ({ top: 445, bottom: 493 })) },
}));

vi.mock('react-native', () => ({
  Keyboard: {
    dismiss: vi.fn(),
    metrics: () => nativo.teclado ? { screenY: nativo.teclado } : undefined,
    addListener: (nome: string, acao: () => void) => {
      nativo.eventos.set(nome, acao);
      return { remove: () => nativo.eventos.delete(nome) };
    },
  },
  TextInput: { State: { currentlyFocusedInput: () => nativo.campo } },
  AccessibilityInfo: { sendAccessibilityEvent: vi.fn() },
}));

function tela() {
  const scrollTo = vi.fn();
  const measureLayout = vi.fn<View['measureLayout']>();
  const rolagem = { current: { scrollTo } as unknown as ScrollView };
  const formulario = { current: {} as View };
  const cartao = { current: { measureLayout } as unknown as View };
  const titulo = { current: {} as Text };
  return { rolagem, formulario, cartao, titulo, scrollTo, measureLayout };
}

describe('RF-PES-01: posição do primeiro cartão inválido', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('usa a altura medida a cada tentativa e transfere o foco acessível para o enunciado', () => {
    const t = tela();
    for (const y of [64, 418]) {
      focarPergunta(t.rolagem, t.formulario, t.cartao, t.titulo);
      expect(t.measureLayout).toHaveBeenLastCalledWith(t.formulario.current, expect.any(Function));
      const medir = t.measureLayout.mock.calls.at(-1)![1];
      medir(0, y, 320, 150);
      expect(t.scrollTo).toHaveBeenLastCalledWith({ y, animated: false });
      expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenLastCalledWith(t.titulo.current, 'focus');
    }
    expect(Keyboard.dismiss).toHaveBeenCalledTimes(2);
  });

  it('não move o foco sem pergunta inválida ou após o encerramento da tentativa', () => {
    const t = tela();
    focarPergunta(t.rolagem, t.formulario, { current: null }, t.titulo);
    expect(Keyboard.dismiss).not.toHaveBeenCalled();
    const encerrar = focarPergunta(t.rolagem, t.formulario, t.cartao, t.titulo);
    encerrar?.();
    t.measureLayout.mock.calls[0]![1](0, 60, 320, 150);
    expect(t.scrollTo).not.toHaveBeenCalled();
    expect(AccessibilityInfo.sendAccessibilityEvent).not.toHaveBeenCalled();
  });
});

describe('RF-PES-01: edição de uma resposta com teclado no Campo e no Gestão', () => {
  const quadros = new Map<number, () => void>();
  const executar = () => {
    for (const acao of quadros.values()) acao();
    quadros.clear();
  };
  function abrir() {
    const scrollTo = vi.fn();
    const area = {
      scrollTop: 418,
      contains: vi.fn(() => true),
      getBoundingClientRect: vi.fn(() => ({ top: 156, bottom: 753 })),
    };
    const rolagem = { current: { scrollTo, getNativeScrollRef: () => area } as unknown as ScrollView };
    const controle = acompanharResposta(rolagem);
    return { rolagem, area, scrollTo, revelar: controle.revelar, encerrar: controle.observar() };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    quadros.clear();
    nativo.eventos.clear();
    nativo.teclado = 474;
    nativo.campo.getBoundingClientRect.mockReturnValue({ top: 445, bottom: 493 });
    let proximo = 0;
    vi.stubGlobal('requestAnimationFrame', (acao: () => void) => {
      quadros.set(++proximo, acao);
      return proximo;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => quadros.delete(id));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('Frentes: revela os 19 dp cobertos e deixa 8 dp livres, sem fechar o teclado', () => {
    const t = abrir();
    nativo.eventos.get('keyboardDidShow')!();
    executar();
    expect(t.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 445, animated: false });
    expect(Keyboard.dismiss).not.toHaveBeenCalled();
  });

  it('mede a área final acima da barra de ações e acompanha a troca de campo sem outro evento', () => {
    const t = abrir();
    nativo.eventos.get('keyboardDidShow')!();
    t.area.getBoundingClientRect.mockReturnValue({ top: 156, bottom: 400 });
    t.revelar();
    executar();
    expect(t.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 519, animated: false });
    t.area.scrollTop = 519;
    nativo.campo.getBoundingClientRect.mockReturnValue({ top: 143, bottom: 191 });
    t.revelar();
    executar();
    expect(t.scrollTo).toHaveBeenLastCalledWith({ y: 498, animated: false });
    nativo.campo.getBoundingClientRect.mockReturnValue({ top: 200, bottom: 296 });
    t.revelar();
    executar();
    expect(t.scrollTo).toHaveBeenCalledTimes(2);
  });

  it('ignora o foco de outra tela e descarta o quadro após ocultar ou desmontar', () => {
    const t = abrir();
    t.area.contains.mockReturnValue(false);
    t.revelar();
    executar();
    t.area.contains.mockReturnValue(true);
    t.revelar();
    nativo.eventos.get('keyboardDidHide')!();
    executar();
    t.revelar();
    nativo.teclado = 0;
    executar();
    nativo.teclado = 474;
    t.revelar();
    t.encerrar();
    executar();
    expect(t.scrollTo).not.toHaveBeenCalled();
    expect(nativo.eventos.size).toBe(0);
  });
});
