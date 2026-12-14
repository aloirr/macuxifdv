import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteOrderSheet } from './order-sheets';

type Controle = {
  testID: string; rotulo: string; nivel?: string; quebrarLinha?: boolean;
  desligado?: boolean; onPress: () => void;
};
const sim = vi.hoisted(() => ({ icone: '', botoes: new Map<string, Controle>() }));

vi.mock('react-native', () => {
  const bloco = ({ children }: { children: ReactNode }) => children;
  return {
    View: bloco, Text: bloco, TextInput: ({ testID }: { testID: string }) => testID,
    StyleSheet: { create: (s: object) => s },
  };
});
vi.mock('@macuxi/ui/mobile', () => {
  const botao = (p: Controle) => {
    sim.botoes.set(p.testID, p);
    return p.rotulo;
  };
  return {
    Botao: botao, BotaoFolha: botao, colors: {}, fonte: {}, radius: {}, type: {},
    Folha: ({ children, rodapeFixo }: { children: ReactNode; rodapeFixo: ReactNode }) => createElement(Fragment, null, children, rodapeFixo),
    Icon: ({ name }: { name: string }) => { sim.icone = name; return null; },
  };
});

describe('RN-VEN-31 e 48: confirmação no Campo e no Gestão', () => {
  beforeEach(() => {
    vi.stubGlobal('React', { createElement, Fragment });
    sim.botoes.clear();
    sim.icone = '';
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { ehOrcamento: false, queued: false, rascunhoSalvo: false, rotulo: 'Cancelar pedido' },
    { ehOrcamento: true, queued: false, rascunhoSalvo: false, rotulo: 'Cancelar orçamento' },
    { ehOrcamento: false, queued: true, rascunhoSalvo: false, rotulo: 'Cancelar pedido' },
    { ehOrcamento: false, queued: true, rascunhoSalvo: true, rotulo: 'Excluir' },
  ])('$rotulo com documento na fila = $queued', ({ ehOrcamento, queued, rascunhoSalvo, rotulo }) => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const tela = renderToStaticMarkup(createElement(DeleteOrderSheet, {
      visible: true, title: 'Exemplo', busy: false, error: null, queued, rascunhoSalvo, ehOrcamento, onClose, onConfirm,
    }));
    expect(tela.includes('delete-reason')).toBe(!queued);
    expect(sim.icone).toBe(rascunhoSalvo ? 'trash' : 'close');
    const confirmar = sim.botoes.get('delete-confirm')!;
    expect(confirmar).toMatchObject({ nivel: 'perigo', rotulo, quebrarLinha: true, desligado: false });
    sim.botoes.get('delete-cancel')!.onPress();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    confirmar.onPress();
    expect(onConfirm).toHaveBeenCalledWith('');
  });
});
