/**
 * T-0223 ("Coloque em ordem alfabetica sempre", dono do produto, 30/11/2026): a comparação única do pt-BR do kit, usada pelos
 * seletores (web e app), pela tabela de dados e pelas listas de escolha. Acento e maiúscula não mudam a ordem ("Água" junto de
 * "agua"); números dentro do texto em ordem numérica ("7 dias" antes de "30 dias"). Empate mantém a ordem recebida.
 * Pura, sem React: roda em Node (Vitest), no BKO e no app.
 * As opções do `compararRotuloMenu` do platform-sdk mais `numeric` (o kit não depende do SDK); levar as duas para um só lugar,
 * em `@macuxi/comum`, foi pedido ao engenheiro-software (T-0223).
 */

const COLADOR_PT_BR = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Compara dois rótulos em pt-BR, sem diferenciar acento nem maiúscula (0 = empate). */
export function compararPtBr(a: string, b: string): number {
  return COLADOR_PT_BR.compare(a, b);
}

/** Ordem das opções de um seletor: `alfabetica` (padrão) ou `recebida`, quando a ordem tem sentido (dias da semana, níveis, períodos). */
export type OrdemDasOpcoes = 'alfabetica' | 'recebida';

/** Cópia dos itens em ordem alfabética do rótulo; empate fica na ordem recebida (ordenação estável). */
export function ordenarPorRotulo<T>(itens: ReadonlyArray<T>, rotulo: (item: T) => string): T[] {
  return itens
    .map((item, i) => ({ item, i, r: rotulo(item) }))
    .sort((a, b) => compararPtBr(a.r, b.r) || a.i - b.i)
    .map((x) => x.item);
}

/** As opções na ordem pedida: `alfabetica` ordena pelo `rotulo`, `recebida` devolve uma cópia na ordem do módulo. */
export function opcoesNaOrdem<T extends { rotulo: string }>(opcoes: ReadonlyArray<T>, ordem: OrdemDasOpcoes = 'alfabetica'): T[] {
  return ordem === 'recebida' ? [...opcoes] : ordenarPorRotulo(opcoes, (o) => o.rotulo);
}

/** Direção da ordem de uma coluna. */
export type DirecaoDaOrdem = 'asc' | 'desc';

/**
 * Compara dois valores de ordenação (texto, número ou vazio): texto pela `compararPtBr`, número pelo valor; o vazio (null,
 * undefined, '') fica sempre no fim, nas duas direções.
 */
export function compararValores(a: string | number | null | undefined, b: string | number | null | undefined, direcao: DirecaoDaOrdem = 'asc'): number {
  const vazioA = a === null || a === undefined || a === '';
  const vazioB = b === null || b === undefined || b === '';
  if (vazioA || vazioB) return vazioA === vazioB ? 0 : vazioA ? 1 : -1;
  const base = typeof a === 'number' && typeof b === 'number' ? a - b : compararPtBr(String(a), String(b));
  return direcao === 'desc' ? -base : base;
}
