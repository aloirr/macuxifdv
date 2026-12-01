/**
 * Regras puras da tabela de dados do BKO. Regra: `docs/design/componentes.md` §5.7.1 (T-0224; antes, bko-revisao.md §P2 e T-0213).
 * Navegação do menu pelo teclado: setas para baixo/cima, Home e End (reaproveita `indiceDaTecla` das abas).
 */
import { indiceDaTecla } from './abas';

export type PrioridadeDaColuna = 1 | 2 | 3;

/** Só na tabela `semRolagem`: 1 = sempre; 2 = quadro ≥ 672 px; 3 = quadro ≥ 1024 px. Classes escritas por inteiro (Tailwind). */
export function classeDaPrioridade(prioridade: PrioridadeDaColuna = 1): string {
  if (prioridade === 2) return 'hidden @2xl/tabela:table-cell';
  if (prioridade === 3) return 'hidden @5xl/tabela:table-cell';
  return '';
}

/** `esquerda`: presa sempre (a coluna que identifica a linha); `esquerda-larga`: presa só a partir de 768 px (o Código). */
export type FixaDaColuna = 'esquerda' | 'esquerda-larga';

/** Onde a coluna "Ações" fica presa à direita: `sempre` (padrão) ou só a partir de 768 px (`largo`; Pedidos, decisão 16). */
export type AcoesPresas = 'sempre' | 'largo';

/** Texto do título da última coluna (visível, item 14). */
export const TITULO_COLUNA_ACOES = 'Ações';

/** Rótulo da ação que o kit cria quando a tela só passa `aoAbrir` (a linha abria só pelo clique). */
export const ROTULO_ABRIR = 'Abrir';

/**
 * Texto que quebra por palavra. Abaixo de 768 px, do tamanho do conteúdo até 150 px (item 4). A partir de 768 px,
 * até 360 px: a coluna encolhe e quebra por palavra antes de a tabela rolar de lado.
 */
export const CLASSE_TEXTO_QUE_QUEBRA = 'w-max max-w-[150px] whitespace-normal break-words md:w-auto md:max-w-[360px]';

/**
 * Sombras da rolagem (MC-2404): token `--sombra-rolagem` do shell, com o mesmo valor (grafite a 25%) para a falta dele.
 * Classes escritas por inteiro para o Tailwind achar.
 */
export const SOMBRA_DA_PRESA_ESQUERDA = 'data-[borda=sim]:shadow-[8px_0_8px_-8px_var(--sombra-rolagem,rgb(22_32_42/0.25))]';
export const SOMBRA_DA_PRESA_DIREITA = 'group-data-[mais-direita=sim]/rolagem:shadow-[-8px_0_8px_-8px_var(--sombra-rolagem,rgb(22_32_42/0.25))]';
/** O mesmo, só a partir de 768 px (coluna "Ações" com `acoesPresas="largo"`). */
const SOMBRA_DA_PRESA_DIREITA_LARGA = 'md:group-data-[mais-direita=sim]/rolagem:shadow-[-8px_0_8px_-8px_var(--sombra-rolagem,rgb(22_32_42/0.25))]';
/** Esmaecido de 12 px à esquerda da coluna "Ações" presa (fundo `surface` cheio nos 4 px junto dela). */
const ESMAECIDO = "before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:hidden before:w-3 before:bg-linear-to-l before:from-surface before:from-[4px] before:to-transparent before:content-['']";

/**
 * Como cada coluna fica presa, na ordem: a marcada pela tela; sem nenhuma marcada, a 1ª fica presa (ela identifica a linha).
 * Presas não precisam ser vizinhas (Pedidos: Filial, Número e Cliente; ao rolar, Data e Cód. cliente passam por baixo).
 */
export function colunasPresas(colunas: ReadonlyArray<{ id: string; fixa?: FixaDaColuna }>): Array<FixaDaColuna | undefined> {
  const marcadas = colunas.some((c) => c.fixa);
  return colunas.map((c, i) => (marcadas ? c.fixa : i === 0 ? 'esquerda' : undefined));
}

/** Índice da coluna que dá nome à linha ("Ações de <nome>"): a 1ª presa sempre; sem ela, a 1ª coluna. */
export function indiceDaIdentificacao(colunas: ReadonlyArray<{ id: string; fixa?: FixaDaColuna }>): number {
  const i = colunasPresas(colunas).indexOf('esquerda');
  return i < 0 ? 0 : i;
}

/** Variável CSS com a distância da coluna presa à borda esquerda (medida pelo `RolagemDaTabela`). */
export function variavelDaPresa(indice: number): string {
  return `--presa-${indice}`;
}

/**
 * Classes da célula (título e corpo) da coluna presa à esquerda: `sticky`, fundo do quadro (o que rola passa por baixo; na
 * linha sob o mouse, o mesmo `ground` da linha) e a sombra quando o `RolagemDaTabela` marca a célula como a borda da área
 * presa (`data-borda="sim"`: a tabela foi rolada e há coluna passando por baixo dela).
 */
export function classesDaPresaEsquerda(fixa: FixaDaColuna | undefined, corpo: boolean): string {
  if (!fixa) return '';
  const lugar = fixa === 'esquerda' ? 'sticky z-[2]' : 'md:sticky md:z-[2]';
  const fundo = corpo ? 'bg-surface group-hover/linha:bg-ground' : 'bg-surface';
  return [lugar, fundo, SOMBRA_DA_PRESA_ESQUERDA].join(' ');
}

/**
 * Classes da célula da coluna "Ações" presa à direita: `sticky right-0`, fundo do quadro, e, quando há coluna escondida à
 * direita, a sombra na borda e o esmaecido de 12 px no fundo da tabela (token `surface`), sem letra cortada na borda.
 */
export function classesDaColunaAcoes(presas: AcoesPresas = 'sempre', corpo = true): string {
  const fundo = corpo ? 'bg-surface group-hover/linha:bg-ground' : 'bg-surface';
  const lugar =
    presas === 'sempre'
      ? `sticky right-0 z-[2] ${SOMBRA_DA_PRESA_DIREITA} ${ESMAECIDO} group-data-[mais-direita=sim]/rolagem:before:block`
      : `md:sticky md:right-0 md:z-[2] ${SOMBRA_DA_PRESA_DIREITA_LARGA} ${ESMAECIDO} md:group-data-[mais-direita=sim]/rolagem:before:block`;
  return `${lugar} ${fundo} w-[1%] whitespace-nowrap`;
}

/**
 * O texto da célula fica num bloco que quebra por palavra (`CLASSE_TEXTO_QUE_QUEBRA`)? Número e `naoQuebra` (documento,
 * telefone, código), não: ficam em uma linha.
 */
export function textoQuebra(numero = false, naoQuebra = false): boolean {
  return !numero && !naoQuebra;
}

const PARTICULAS = new Set(['da', 'das', 'de', 'do', 'dos', 'e', 'di', 'du', 'del']);

/**
 * Nome que veio TODO em maiúsculas do ERP ("JOSÉ CARLOS DA SILVA") vira nome próprio ("José Carlos da Silva"): caixa-alta
 * pesa na tabela e ocupa mais largura. Nome com alguma minúscula fica como está (a pessoa escreveu assim). Siglas curtas
 * sem vogal (LTDA, ME, EPP, S/A) ficam em maiúsculas.
 */
export function nomeLegivel(nome: string): string {
  const t = nome.trim();
  if (!t || t !== t.toLocaleUpperCase('pt-BR') || t === t.toLocaleLowerCase('pt-BR')) return nome;
  return t
    .split(/\s+/)
    .map((p, i) => {
      const min = p.toLocaleLowerCase('pt-BR');
      if (i > 0 && PARTICULAS.has(min)) return min;
      if (/^(LTDA|ME|EPP|EIRELI|S\/A|SA|S\.A\.)$/.test(p) || !/[AEIOUÁÉÍÓÚÂÊÔÃÕÀ]/.test(p)) return p;
      return min.replace(/(^|[-'’])(\p{L})/gu, (_m, sep: string, l: string) => sep + l.toLocaleUpperCase('pt-BR'));
    })
    .join(' ');
}

/** Tecla no menu "Ações ▾": seta para baixo/cima anda (com volta nas pontas), Home e End vão às pontas; pula itens desligados. */
const TECLA_DO_MENU: Readonly<Record<string, string>> = { ArrowDown: 'ArrowRight', ArrowUp: 'ArrowLeft', Home: 'Home', End: 'End' };

export function indiceNoMenu(tecla: string, atual: number, desligadas: ReadonlyArray<boolean>): number | null {
  const equivalente = TECLA_DO_MENU[tecla];
  return equivalente ? indiceDaTecla(equivalente, atual, desligadas) : null;
}

export interface PosicaoDoMenu {
  top?: number;
  bottom?: number;
  right: number;
}

/**
 * Onde abrir o menu "Ações ▾" (posição `fixed`, para nenhum quadro cortar): alinhado à direita do botão, abaixo dele; se não
 * cabe embaixo e cabe em cima, abre para cima.
 */
export function posicaoDoMenu(botao: { top: number; bottom: number; right: number }, janela: { largura: number; altura: number }, alturaDoMenu: number): PosicaoDoMenu {
  const right = Math.max(8, janela.largura - botao.right);
  const cabeEmbaixo = botao.bottom + 4 + alturaDoMenu <= janela.altura - 8;
  const cabeEmCima = botao.top - 4 - alturaDoMenu >= 8;
  if (!cabeEmbaixo && cabeEmCima) return { bottom: janela.altura - botao.top + 4, right };
  return { top: botao.bottom + 4, right };
}

export interface Retangulo {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * O botão do menu ainda aparece na área visível (a janela, cortada pelo quadro que rola)? Enquanto aparece, o menu aberto
 * acompanha o botão na rolagem; quando sai inteiro, o menu fecha.
 */
export function botaoNaArea(botao: Retangulo, area: Retangulo): boolean {
  return botao.bottom > area.top && botao.top < area.bottom && botao.right > area.left && botao.left < area.right;
}

/** A parte comum de dois retângulos (a janela e o quadro que rola). */
export function intersecao(a: Retangulo, b: Retangulo): Retangulo {
  return { top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom), left: Math.max(a.left, b.left), right: Math.min(a.right, b.right) };
}

/** Estado do quadro que rola de lado: já rolou (`rolada`) e ainda há coluna escondida à direita (`maisDireita`). */
export function estadoDaRolagem(r: { scrollLeft: number; scrollWidth: number; clientWidth: number }): { rolada: boolean; maisDireita: boolean } {
  const rola = r.scrollWidth > r.clientWidth + 1;
  return { rolada: rola && r.scrollLeft > 0, maisDireita: rola && r.scrollLeft + r.clientWidth < r.scrollWidth - 1 };
}

/** Uma coluna presa à esquerda, medida sem rolagem: onde ela começa na tabela e onde fica presa (`--presa-<i>`). */
export interface PresaMedida {
  indice: number;
  inicio: number;
  lugar: number;
}

/**
 * A presa na borda da área presa (a que leva a sombra): a mais à direita que já encostou no lugar dela. Só com a tabela
 * rolada; `undefined` sem rolagem. Conta com `scrollLeft` e as medidas, sem ler o DOM a cada rolagem.
 */
export function bordaDaAreaPresa(presas: readonly PresaMedida[], scrollLeft: number): number | undefined {
  if (scrollLeft <= 0) return undefined;
  let borda: number | undefined;
  for (const p of presas) if (scrollLeft >= p.inicio - p.lugar - 0.5) borda = p.indice;
  return borda;
}
