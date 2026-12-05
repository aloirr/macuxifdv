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

/**
 * Classes da barra de ações da página (paridade absoluta FDV = Macuxi ERP):
 * - Desktop (`> 640 px`): `sticky bottom-[var(--faixa-rodape-altura,44px)]`, fundo Pérola (`bg-ground`), divisória `border-line`,
 *   botões juntos alinhados à esquerda.
 * - Mobile (`≤ 640 px`): `static` no fim da página, empilhado em coluna (`flex-col items-stretch gap-2`), botões em largura cheia (`w-full`),
 *   zero corte lateral.
 */
export function classesDoRodapeFixo(posicao: PosicaoDoRodape = 'fixo'): string {
  const lugar =
    posicao === 'fixo'
      ? 'sticky max-sm:static bottom-[var(--faixa-rodape-altura,44px)] z-20 mt-auto -mx-4 px-4 md:-mx-8 md:px-8 max-sm:mx-0 max-sm:px-0'
      : 'sticky max-sm:static bottom-[var(--faixa-rodape-altura,44px)] z-10';
  return `${lugar} flex flex-wrap items-center justify-start gap-x-3 gap-y-2 border-t border-line bg-ground py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:flex-col max-sm:items-stretch max-sm:gap-2`;
}

/** Reserva no fim do conteúdo: mantida como constante para compatibilidade de testes/consumidores. */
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
