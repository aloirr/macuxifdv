import { rolagemAteCampo } from '@macuxi/ui/mobile/puro';
import type { RefObject } from 'react';
import { AccessibilityInfo, Keyboard, TextInput, type ScrollView, type Text, type View } from 'react-native';

/** RF-PES-01. A lista pode terminar antes do teclado quando a barra de ações está fixa. */
export function acompanharResposta(rolagem: RefObject<ScrollView | null>) {
  let quadro: number | null = null;
  const cancelar = () => {
    if (quadro !== null) cancelAnimationFrame(quadro);
    quadro = null;
  };
  const revelar = () => {
    cancelar();
    // O foco, o teclado e a mudança de altura podem chegar juntos. Meça só a disposição final.
    quadro = requestAnimationFrame(() => {
      quadro = null;
      const teclado = Keyboard.metrics();
      if (!teclado) return;
      const lista = rolagem.current;
      const area = lista?.getNativeScrollRef();
      const campo = TextInput.State.currentlyFocusedInput();
      if (!lista || !area || !campo || !area.contains(campo)) return;
      const janela = area.getBoundingClientRect();
      const entrada = campo.getBoundingClientRect();
      const areaBaixo = Math.min(janela.bottom, teclado.screenY);
      if (areaBaixo <= janela.top || entrada.bottom <= entrada.top) return;
      const dy = rolagemAteCampo({
        campoTopo: entrada.top, campoBaixo: entrada.bottom, areaTopo: janela.top, areaBaixo,
      });
      const atual = area.scrollTop;
      const y = Math.max(0, atual + dy);
      if (Number.isFinite(y) && y !== atual) lista.scrollTo({ y, animated: false });
    });
  };
  const observar = () => {
    const abrir = Keyboard.addListener('keyboardDidShow', revelar);
    const fechar = Keyboard.addListener('keyboardDidHide', cancelar);
    return () => {
      abrir.remove();
      fechar.remove();
      cancelar();
    };
  };
  return { revelar, observar };
}

/** A origem é o primeiro bloco do Screen. A medida local preserva a margem abaixo do cabeçalho. */
export function focarPergunta(
  rolagem: RefObject<ScrollView | null>,
  formulario: RefObject<View | null>,
  primeiroCartao: RefObject<View | null>,
  primeiroTitulo: RefObject<Text | null>,
) {
  const cartao = primeiroCartao.current;
  const origem = formulario.current;
  if (!cartao || !origem) return;
  Keyboard.dismiss();
  let ativo = true;
  cartao.measureLayout(origem, (_, y) => {
    if (!ativo || primeiroCartao.current !== cartao || !rolagem.current) return;
    rolagem.current.scrollTo({ y, animated: false });
    if (primeiroTitulo.current) AccessibilityInfo.sendAccessibilityEvent(primeiroTitulo.current, 'focus');
  });
  return () => { ativo = false; };
}
