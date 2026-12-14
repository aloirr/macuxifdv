/**
 * Teclado do novo pedido (T-0071, V1). O Android do Expo 57 é edge-to-edge: a janela não encolhe com o teclado, então o
 * `KeyboardAvoidingView` (padding) precisa do deslocamento da faixa da barra de status que o shell reserva, e a rolagem
 * precisa levar o campo com foco para cima do teclado. Funções puras; a tela só liga os eventos do teclado.
 */

import { rolagemAteCampo } from '@macuxi/ui/mobile/puro';

/** `keyboardVerticalOffset`: a barra de status no Android (o shell a reserva em cima); no iOS o shell já zera o inset. */
export function deslocamentoDoTeclado(os: string, alturaDaBarraDeStatus: number | null | undefined): number {
  return os === 'android' ? (alturaDaBarraDeStatus ?? 0) : 0;
}

/** A borda das ações pode estar acima do teclado. O foco também pode voltar ao início da lista. */
export function rolagemParaCampo(e: { campoTopo: number; campoBaixo: number; tecladoTopo: number; topoLista: number; alturaLista: number }): number {
  const areaBaixo = Math.min(e.tecladoTopo, e.topoLista + e.alturaLista);
  if (areaBaixo <= e.topoLista) return 0;
  return rolagemAteCampo({ campoTopo: e.campoTopo, campoBaixo: e.campoBaixo, areaTopo: e.topoLista, areaBaixo });
}
