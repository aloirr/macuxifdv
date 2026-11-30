/**
 * T-0223 ("Coloque em ordem alfabetica sempre", dono do produto, 30/11/2026): a ordem das opções dos seletores (web e app),
 * da tabela de dados e das listas de escolha do kit. A comparação do pt-BR é a única, de `@macuxi/comum/ordem`; aqui fica só a
 * escolha entre a ordem alfabética e a recebida. Pura, sem React.
 */

import { ordenarPorRotulo } from '@macuxi/comum/ordem';

export { compararPtBr, ordenarPorRotulo, compararValores, type DirecaoDaOrdem } from '@macuxi/comum/ordem';

/** Ordem das opções de um seletor: `alfabetica` (padrão) ou `recebida`, quando a ordem tem sentido (dias da semana, níveis, períodos). */
export type OrdemDasOpcoes = 'alfabetica' | 'recebida';

/** As opções na ordem pedida: `alfabetica` ordena pelo `rotulo`, `recebida` devolve uma cópia na ordem do módulo. */
export function opcoesNaOrdem<T extends { rotulo: string }>(opcoes: ReadonlyArray<T>, ordem: OrdemDasOpcoes = 'alfabetica'): T[] {
  return ordem === 'recebida' ? [...opcoes] : ordenarPorRotulo(opcoes, (o) => o.rotulo);
}
