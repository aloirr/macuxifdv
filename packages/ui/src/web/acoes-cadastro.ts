/**
 * Regras puras do menu de ações do BKO (T-0213; docs/design/componentes.md §5.7 e §5.7.1, manual da marca §4.3 e §4.5).
 *
 * - `linha` e `rodape`: o botão escrito "Ações ▾" (secundário: branco, texto `ink`, borda `field`, peso 500). Na linha,
 *   36 px; no rodapé fixo, 42 px, a altura do "+ Novo". Abaixo de 768 px, 44 px nos dois.
 * - Item 14 da T-0224 (decisão 13, 01/12/2026): na linha, "Ações ▾" sempre, mesmo com 1 ação só. O "⋯" (`icone`) saiu;
 *   quem ainda passa `icone` recebe a `linha` (alias, para os módulos migrarem).
 * - Rodapé: 1 ação escrita (F10). Na página, a regra P4b (`formaDoRodape`): até 3 ações e nenhuma ação por linha, os
 *   botões lado a lado; "Ações ▾" só com mais de 3 (ou com 2 e 3 quando as linhas da tabela têm "Ações ▾").
 */

import { classesDoBotao, CONTORNO_SECUNDARIO, FOCO_VISIVEL, TAMANHO_BOTAO_MD } from './ui';

export type VarianteDoMenu = 'linha' | 'rodape';

/** O que o `MenuAcoes` aceita: `icone` é o "⋯" que saiu (item 14) e vira `linha`. */
export type VarianteAceitaDoMenu = VarianteDoMenu | 'icone';

/** `icone` (e sem variante) vira `linha`: "Ações ▾" escrito, nunca o "⋯" (item 14 da T-0224). */
export function varianteDoMenu(variante?: VarianteAceitaDoMenu): VarianteDoMenu {
  return variante === 'rodape' ? 'rodape' : 'linha';
}

/** Texto escrito no botão do menu (a seta vem do ícone). */
export const ROTULO_ACOES = 'Ações';

export type FormaDoMenu = 'nada' | 'escrita' | 'menu';

/**
 * Como mostrar as ações: nenhuma, a única escrita ou o menu. Na linha, sempre o menu (decisão 13 do item 14: "Ações ▾"
 * mesmo com 1 ação); no rodapé, 1 ação escrita (F10) e 2 ou mais no menu.
 */
export function formaDoMenu(quantidade: number, variante: VarianteAceitaDoMenu = 'linha'): FormaDoMenu {
  if (quantidade <= 0) return 'nada';
  if (varianteDoMenu(variante) === 'linha' || quantidade >= 2) return 'menu';
  return 'escrita';
}

/** Regra P4b: até 3 ações de página ficam escritas, lado a lado, quando as linhas não têm ação. */
export const LIMITE_ACOES_LADO_A_LADO = 3;

export type FormaDoRodape = 'nada' | 'botoes' | 'menu';

/**
 * Regra P4b (dono do produto, 01/12/2026, "P4b sim"; vale ERP e FDV): página com até 3 ações de página e nenhuma ação por
 * linha → o rodapé mostra os botões lado a lado ("Exportar CSV" e "Atualizar"), sem "Ações ▾"; "Ações ▾" no rodapé só com
 * mais de 3. Quando as linhas têm "Ações ▾", vale o F10 de antes: 1 ação escrita, 2 ou mais no menu.
 */
export function formaDoRodape(quantidade: number, linhasComAcoes = false): FormaDoRodape {
  if (quantidade <= 0) return 'nada';
  if (quantidade > LIMITE_ACOES_LADO_A_LADO) return 'menu';
  if (!linhasComAcoes || quantidade === 1) return 'botoes';
  return 'menu';
}

/** Botão "Ações ▾": secundário, peso 500; a altura acompanha o lugar (linha 36 px, rodapé 42 px; 44 px abaixo de 768 px). */
export function classesDoBotaoAcoes(variante: VarianteDoMenu, aberto = false): string {
  const tamanho = variante === 'rodape' ? `${TAMANHO_BOTAO_MD} pr-3 pl-4` : 'h-9 rounded-[10px] pr-2.5 pl-3';
  return [
    `inline-flex shrink-0 items-center justify-center gap-1 ${CONTORNO_SECUNDARIO} text-[15px] font-medium whitespace-nowrap transition-colors max-md:h-11 hover:bg-neutral-soft`,
    tamanho,
    aberto ? 'bg-neutral-soft' : 'bg-surface',
    FOCO_VISIVEL,
  ].join(' ');
}

/**
 * A ação escrita no lugar do menu. Na linha: link Azul noite 600 (perigo em vermelho), 36 px de alvo (44 px abaixo de
 * 768 px). No rodapé: o botão secundário de 42 px (44 px abaixo de 768 px).
 */
export function classesDaAcaoEscrita(variante: VarianteDoMenu, perigo = false): string {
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
