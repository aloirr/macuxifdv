/**
 * Regras puras do menu de ações do cadastro do BKO (T-0213; docs/design/componentes.md §5.7, manual da marca §4.3, F10).
 *
 * - `icone`: o menu "⋯" de antes (telas fora do padrão de cadastro; nada muda para quem já usa).
 * - `linha` e `rodape`: o botão escrito "Ações ▾" (secundário: branco, texto `ink`, borda `field`, peso 500). Na linha,
 *   36 px; no rodapé fixo, 42 px, a altura do "+ Novo". Abaixo de 768 px, 44 px nos dois.
 * - Com 1 ação só, a ação aparece escrita no lugar do menu (decisão 8, F10): link na linha, botão secundário no rodapé;
 *   a de perigo em vermelho (o diálogo fica com a tela). "Ações ▾" só com 2 ações ou mais.
 */

import { classesDoBotao, CONTORNO_SECUNDARIO, FOCO_VISIVEL, TAMANHO_BOTAO_MD } from './ui';

export type VarianteDoMenu = 'icone' | 'linha' | 'rodape' | 'acoes';

/** Texto escrito no botão do menu (a seta vem do ícone). */
export const ROTULO_ACOES = 'Ações';

export type FormaDoMenu = 'nada' | 'escrita' | 'menu';

/**
 * Como mostrar as ações (T-0233):
 * - Em linhas de tabela (`'linha'`, `'acoes'` e `'icone'`): sempre abre o menu `Ações ▾` mesmo com 1 ação;
 * - No rodapé da página (`'rodape'`): 1 ação escrita (botão secundário), 2 ou mais no menu `Ações ▾`.
 */
export function formaDoMenu(quantidade: number, variante: VarianteDoMenu = 'icone'): FormaDoMenu {
  if (quantidade <= 0) return 'nada';
  if (variante !== 'rodape' || quantidade >= 2) return 'menu';
  return 'escrita';
}

/** Botão "Ações ▾": secundário, peso 500; compacto nas linhas (h-7 px-2.5 text-[12px], T-0235) e 42 px no rodapé; 44 px abaixo de 768 px. */
export function classesDoBotaoAcoes(variante: Exclude<VarianteDoMenu, 'icone'>, aberto = false): string {
  const tamanho = variante === 'rodape' ? `${TAMANHO_BOTAO_MD} pr-3 pl-4 text-[15px]` : 'h-7 rounded-lg px-2.5 text-[12px]';
  return [
    `inline-flex shrink-0 items-center justify-center gap-1 ${CONTORNO_SECUNDARIO} font-medium whitespace-nowrap transition-colors max-md:h-11 hover:bg-neutral-soft`,
    tamanho,
    aberto ? 'bg-neutral-soft' : 'bg-surface',
    FOCO_VISIVEL,
  ].join(' ');
}

/**
 * A ação escrita no lugar do menu. Na linha: link Azul noite 600 (perigo em vermelho), 36 px de alvo (44 px abaixo de
 * 768 px). No rodapé: o botão secundário de 42 px (44 px abaixo de 768 px).
 */
export function classesDaAcaoEscrita(variante: Exclude<VarianteDoMenu, 'icone'>, perigo = false): string {
  const cor = perigo ? 'text-danger' : variante === 'linha' ? 'text-accent-ink' : 'text-ink';
  if (variante === 'linha')
    return `inline-flex min-h-9 items-center rounded-md px-2 text-[15px] font-semibold whitespace-nowrap ${cor} underline-offset-2 hover:underline max-md:min-h-11 disabled:cursor-not-allowed disabled:text-texto-apoio disabled:no-underline ${FOCO_VISIVEL}`;
  // O secundário do kit (`classesDoBotao`), com 44 px abaixo de 768 px; o de perigo troca só a cor do texto.
  const botao = classesDoBotao('secondary').replace(/(^|\s)text-ink(?=\s|$)/, `$1${cor}`);
  return `${botao} shrink-0 whitespace-nowrap max-md:h-11`;
}

/**
 * Item do menu aberto: `ink` em 500, 40 px (44 px abaixo de 768 px); hover e foco em Névoa com anel Azul noite de 2 px;
 * perigo em vermelho com hover `danger-soft`, depois de um traço `line` quando há item comum antes.
 */
export function classesDoItemDoMenu(perigo: boolean, separado: boolean): string {
  return [
    'flex h-10 items-center px-3.5 text-left text-[15px] font-medium whitespace-nowrap max-md:h-11 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-disabled disabled:hover:bg-transparent',
    perigo ? 'text-danger hover:bg-danger-soft focus-visible:bg-danger-soft' : 'text-ink hover:bg-neutral-soft focus-visible:bg-neutral-soft',
    separado ? 'mt-1 border-t border-line' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
