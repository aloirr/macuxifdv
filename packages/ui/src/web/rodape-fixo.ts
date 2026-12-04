/**
 * Regras puras do rodapé fixo da página (T-0213; docs/design/componentes.md §5.7). O `RodapeFixo` generaliza as barras
 * fixas feitas à mão nas telas (Perfis, construtor de Questionários, edição de Trilhas): fundo branco, divisória `line` em
 * cima, botões à direita com a mesma altura (42 px; 44 px abaixo de 768 px), sem sombra, reserva da altura no fim do
 * conteúdo e, no modo `fixo`, alinhado ao menu lateral do BKO (240 px a partir de 768 px).
 * O aviso de salvo (`ToastProvider`) sobe a altura do rodapé fixo quando ele existe, para não cobrir o "+ Novo".
 */
import type { NoticeTone } from './ui';

export type PosicaoDoRodape = 'fixo' | 'colado';

/** Altura do rodapé: divisória 1 + respiro 12 + botão 42 (44 abaixo de 768 px) + respiro 12. */
export const ALTURA_RODAPE_FIXO = { largo: 67, estreito: 69 } as const;

/** Respiro entre o rodapé e o que fica acima dele (fim da lista, aviso de salvo). */
export const RESPIRO_ACIMA_DO_RODAPE = 16;

/** Texto do botão de criar do cadastro. */
export const ROTULO_NOVO = '+ Novo';

/** Nome da barra para o leitor de tela. */
export const ROTULO_RODAPE = 'Ações da página';

/** Classes da barra. `fixo`: presa ao pé da janela, depois do menu lateral; `colado`: `sticky` no pé do conteúdo. Botões sempre embaixo e juntos, alinhados à esquerda. */
export function classesDoRodapeFixo(posicao: PosicaoDoRodape = 'fixo'): string {
  const lugar = posicao === 'fixo' ? 'fixed inset-x-0 bottom-0 z-30 px-4 md:left-[240px] md:px-8' : 'sticky bottom-0 z-10';
  return `${lugar} flex flex-wrap items-center justify-start gap-x-3 gap-y-2 border-t border-line bg-surface py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]`;
}

/** Reserva no fim do conteúdo (só no modo `fixo`): a última linha da lista nunca fica atrás do rodapé (67/69 + 16). */
export const CLASSE_RESERVA_DO_RODAPE = 'h-[85px] shrink-0 md:h-[83px]';

/** Pilha dos avisos flutuantes: acima do rodapé fixo quando ele existe (67/69 + 16), senão a 16 px do pé. */
export function classesDaPilhaDeAvisos(temRodapeFixo: boolean): string {
  const pe = temRodapeFixo ? 'bottom-[85px] md:bottom-[83px]' : 'bottom-4';
  return `pointer-events-none fixed right-4 left-4 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:w-[420px] md:right-8 ${pe}`;
}

/** O aviso flutuante usa borda da cor do tom, sem sombra (componentes.md §5.7). */
export function bordaDoAviso(tom: NoticeTone): string {
  const cor: Record<NoticeTone, string> = { success: 'border-success', warning: 'border-warning', danger: 'border-danger', info: 'border-field', destaque: 'border-accent' };
  return `rounded-[10px] border ${cor[tom]}`;
}
