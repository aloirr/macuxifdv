/**
 * T-0223 ("Coloque em ordem alfabetica sempre", dono do produto, 30/11/2026): a comparação única do pt-BR, usada pelo menu do
 * BKO (`compararRotuloMenu` do platform-sdk), pelos seletores, pela tabela de dados e pelas listas de escolha (web e app).
 * Acento e maiúscula não mudam a ordem ("Água" junto de "agua"); números dentro do texto em ordem numérica ("7 dias" antes de
 * "30 dias"). Puras, sem React.
 */

const COLADOR_PT_BR = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Compara dois rótulos em pt-BR, sem diferenciar acento nem maiúscula (0 = empate). */
export function compararPtBr(a: string, b: string): number {
  return COLADOR_PT_BR.compare(a, b);
}

/** Cópia dos itens em ordem alfabética do rótulo; empate fica na ordem recebida (ordenação estável). */
export function ordenarPorRotulo<T>(itens: ReadonlyArray<T>, rotulo: (item: T) => string): T[] {
  return itens
    .map((item, i) => ({ item, i, r: rotulo(item) }))
    .sort((a, b) => compararPtBr(a.r, b.r) || a.i - b.i)
    .map((x) => x.item);
}

/** Direção da ordem de uma coluna. */
export type DirecaoDaOrdem = 'asc' | 'desc';

/** Converte o instante com fuso explícito numa chave UTC. Rótulos e datas civis não passam pelo fuso da máquina. */
function chaveDoInstante(valor: string): string | null {
  const iso = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(valor);
  if (!iso) return null;
  const [, minuto, segundo = '00', fracao = '', fuso] = iso;
  const instante = Date.parse(`${minuto}:${segundo}${fuso}`);
  if (!Number.isFinite(instante)) return null;
  // Date guarda só milissegundos. Conserve os dígitos recebidos para ordenar também microssegundos do banco.
  return `${new Date(instante).toISOString().split('.')[0]}.${fracao.replace(/0+$/, '')}`;
}

function compararTextoOuInstante(a: string, b: string): number {
  const chaveA = chaveDoInstante(a);
  const chaveB = chaveDoInstante(b);
  if (chaveA !== null && chaveB !== null) return chaveA < chaveB ? -1 : chaveA > chaveB ? 1 : 0;
  return compararPtBr(chaveA ?? a, chaveB ?? b);
}

/**
 * Compara dois valores de ordenação (texto, número ou vazio): texto pela `compararPtBr`, instante com fuso em ordem cronológica, número pelo valor; o vazio (null,
 * undefined, '') fica sempre no fim, nas duas direções.
 */
export function compararValores(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
  direcao: DirecaoDaOrdem = 'asc',
): number {
  const vazioA = a === null || a === undefined || a === '';
  const vazioB = b === null || b === undefined || b === '';
  if (vazioA || vazioB) return vazioA === vazioB ? 0 : vazioA ? 1 : -1;
  const base = typeof a === 'number' && typeof b === 'number' ? a - b : compararTextoOuInstante(String(a), String(b));
  return direcao === 'desc' ? -base : base;
}
