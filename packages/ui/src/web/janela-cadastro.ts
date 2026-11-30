/**
 * Regras puras da janela de cadastro do BKO (T-0213; manual da marca §4.2 e §4.3; técnica em docs/design/componentes.md §5.7).
 * O componente `JanelaCadastro` fica em `overlay.tsx`, ao lado do `Dialog` e do `Drawer`, porque usa os hooks de lá.
 */
import type { CaixaDoFoco, LarguraDoDialog } from './overlay';

/** `media` = 640 px (uma coluna, pares curtos lado a lado); `grande` = 960 px (abas ou lista dentro, campos em 2 colunas). */
export type TamanhoDaJanela = 'media' | 'grande';

export function larguraDaJanela(tamanho: TamanhoDaJanela): LarguraDoDialog {
  return tamanho === 'grande' ? 'janela-grande' : 'janela-media';
}

export const TEXTOS_JANELA = {
  salvar: 'Salvar',
  salvando: 'Salvando…',
  cancelar: 'Cancelar',
  fechar: 'Fechar',
  descartarTitulo: 'Descartar as alterações?',
  descartar: 'Descartar',
} as const;

/** X, Esc e Cancelar: sem alteração, fecham; com alteração, pedem "Descartar as alterações?". */
export function acaoAoFechar(alterado: boolean): 'fechar' | 'confirmar' {
  return alterado ? 'confirmar' : 'fechar';
}

/** Campo habilitado que recebe o foco inicial (a janela, a gaveta e o `Dialog`, que soma os botões). */
export const CAMPO_HABILITADO = ':is(textarea, input:not([type="hidden"]), select):not([disabled])';

/** Ordem de procura do foco ao abrir (janela e gaveta): campo da aba ativa, campo do corpo, X. */
export const SELETORES_DO_FOCO_DA_JANELA = [
  `[data-corpo] [role="tabpanel"]:not([hidden]) ${CAMPO_HABILITADO}`,
  `[data-corpo] ${CAMPO_HABILITADO}`,
  '[data-fechar]',
] as const;

/** Quem recebe o foco quando a janela abre: o primeiro campo da aba ativa; sem campo, o X; sem nada, a própria janela. */
export function focoInicialDaJanela<T extends CaixaDoFoco>(caixa: T): T {
  for (const s of SELETORES_DO_FOCO_DA_JANELA) {
    const achado = caixa.querySelector(s);
    if (achado) return achado as T;
  }
  return caixa;
}

/** Aviso depois de salvar: "Transportadora salva", "Cliente salvo". */
export function textoDeSalvo(registro: string, genero: 'm' | 'f'): string {
  return `${registro} ${genero === 'f' ? 'salva' : 'salvo'}`;
}
