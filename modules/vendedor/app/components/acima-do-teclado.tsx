/**
 * Teclado do novo pedido (T-0071, V1). O Android do Expo 57 é edge-to-edge e a janela não encolhe com o teclado: o
 * `KeyboardAvoidingView` com `padding` reserva o espaço do teclado. A rolagem leva o campo com foco
 * acima do rodapé visível, com 8 dp de folga. Regras em `lib/teclado.ts`.
 */
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StatusBar, TextInput, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { deslocamentoDoTeclado, rolagemParaCampo } from '../lib/teclado';

/** Mantém a área rolável e o rodapé fixo acima do teclado. */
export function AcimaDoTeclado({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={deslocamentoDoTeclado(Platform.OS, StatusBar.currentHeight)}>
      {children}
    </KeyboardAvoidingView>
  );
}

/**
 * Guarda o limite do teclado enquanto aberto. Uma mudança de foco ou de altura da área útil
 * exige nova medição mesmo sem outro evento do teclado. Um prazo curto cobre o caso sem mudança de layout.
 */
export function useCampoAcimaDoTeclado(ativo: boolean): {
  ref: RefObject<ScrollView | null>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onLayout: () => void;
  onFocus: () => void;
} {
  const ref = useRef<ScrollView | null>(null);
  const y = useRef(0);
  const tecladoTopo = useRef<number | null>(null);
  const versao = useRef(0);
  const prazo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    y.current = e.nativeEvent.contentOffset.y;
  }, []);
  const rolar = useCallback(() => {
    const limite = tecladoTopo.current;
    const leitura = ++versao.current;
    if (prazo.current) clearTimeout(prazo.current);
    prazo.current = null;
    if (limite === null) return;
    const campo = TextInput.State.currentlyFocusedInput?.();
    if (!campo) return;
    requestAnimationFrame(() => {
      if (leitura !== versao.current) return;
      const lista = ref.current;
      lista?.getNativeScrollRef()?.measureInWindow((_x, topoLista, _w, alturaLista) => {
        if (leitura !== versao.current || alturaLista <= 0 || ref.current !== lista) return;
        campo.measureInWindow((_cx, topo, _cw, altura) => {
          if (leitura !== versao.current || ref.current !== lista || campo !== TextInput.State.currentlyFocusedInput?.()) return;
          const dy = rolagemParaCampo({ campoTopo: topo, campoBaixo: topo + altura, tecladoTopo: limite, topoLista, alturaLista });
          const destino = Math.max(0, y.current + dy);
          if (destino !== y.current) lista.scrollTo({ y: destino, animated: true });
        });
      });
    });
  }, []);
  useEffect(() => {
    // Os eventos do teclado são globais. Só a folha da frente pode responder ao foco.
    if (!ativo) return;
    const encerrar = () => {
      versao.current++;
      tecladoTopo.current = null;
      if (prazo.current) clearTimeout(prazo.current);
      prazo.current = null;
    };
    const abrir = (topo: number) => {
      encerrar();
      if (!Number.isFinite(topo) || topo <= 0) return;
      tecladoTopo.current = topo;
      prazo.current = setTimeout(rolar, 250);
    };
    const mostrar = Keyboard.addListener('keyboardDidShow', (e) => abrir(e.endCoordinates.screenY));
    const esconder = Keyboard.addListener('keyboardDidHide', encerrar);
    const atual = Keyboard.metrics?.();
    if (atual) abrir(atual.screenY);
    return () => {
      mostrar.remove();
      esconder.remove();
      encerrar();
    };
  }, [ativo, rolar]);
  return { ref, onScroll, onLayout: rolar, onFocus: rolar };
}
