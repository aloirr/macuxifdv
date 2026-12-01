'use client';

/**
 * Tabela de dados do BKO (revisão do BKO, bko-revisao.md §P2; cadastro da T-0213, componentes.md §5.7; T-0224 itens 4 e 14,
 * componentes.md §5.7.1, aprovados pelo dono do produto em 01/12/2026).
 *
 * - Item 4: cada dado na sua coluna; todas as colunas aparecem em qualquer largura e a tabela rola de lado quando não cabe
 *   (`RolagemDaTabela`). A coluna que identifica a linha fica presa à esquerda (`fixa`; sem marca, a 1ª). O texto quebra
 *   por palavra (máx. 150 px abaixo de 768 px); número, documento, telefone e código (`naoQuebra`) não quebram. Sem resumo
 *   embaixo do nome (decisão 1); a `prioridade` só vale na tabela `semRolagem` (gaveta e diálogo estreitos).
 * - Item 14: toda tabela com ação tem a última coluna "Ações" (título visível), presa à direita (decisão 14; com
 *   `acoesPresas="largo"`, só a partir de 768 px, Pedidos, decisão 16). Na célula, "Ações ▾" em toda linha com ação, mesmo
 *   com 1 só (decisão 13); a partir de 768 px, a principal ("Editar", "Abrir") escrita ao lado (decisão 2). O menu traz
 *   todas: a principal primeiro, as outras e o perigo por último. Clique na linha (`aoAbrir`) fica como atalho; sem outra
 *   ação, o kit põe "Abrir" no menu.
 */
import type { ReactNode } from 'react';
import { codigoNaColuna, TITULOS_DOS_CODIGOS, type CodigosDoCliente } from '../comum/codigos-cliente';
import { AcaoEscrita, MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import { RolagemDaTabela } from './rolagem-da-tabela';
import {
  classeDaPrioridade,
  classesDaCelula,
  classesDaColunaAcoes,
  classesDaPresaEsquerda,
  CLASSE_TEXTO_QUE_QUEBRA,
  colunasPresas,
  indiceDaIdentificacao,
  ROTULO_ABRIR,
  textoQuebra,
  TITULO_COLUNA_ACOES,
  variavelDaPresa,
  type AcoesPresas,
  type FixaDaColuna,
  type PrioridadeDaColuna,
} from './tabela-dados';
import { cx, th, thNum, td, tdNum } from './ui';

export interface ColunaDaTabela<T> {
  id: string;
  titulo: string;
  celula: (linha: T) => ReactNode;
  /** Texto inteiro da célula: o nome da linha para o leitor de tela e, na tabela `semRolagem`, o `title` da reticência. */
  texto?: (linha: T) => string;
  /**
   * Presa à esquerda ao rolar de lado: `esquerda` (sempre; a coluna que identifica a linha: Nome, Produto, Empresa) ou
   * `esquerda-larga` (só a partir de 768 px; o Código, que a 390 px passa por baixo do nome). Sem nenhuma marcada, a 1ª
   * coluna fica presa.
   */
  fixa?: FixaDaColuna;
  /** Só na tabela `semRolagem`: 1 = sempre (padrão); 2 = quadro ≥ 672 px; 3 = quadro ≥ 1024 px. Nas listas, não esconde. */
  prioridade?: PrioridadeDaColuna;
  /** Número, dinheiro, data: à direita, em algarismos de mesma largura e sem quebra. */
  numero?: boolean;
  /** Largura da coluna (`'28%'`, `'120px'`). Sem largura, pelo conteúdo. */
  largura?: string;
  /** Documento, telefone e código não quebram linha. */
  naoQuebra?: boolean;
}

export interface PropsTabelaDados<T> {
  colunas: ReadonlyArray<ColunaDaTabela<T>>;
  linhas: readonly T[];
  chave: (linha: T) => string;
  /** Nome da tabela para leitor de tela (legenda escondida), ex.: "Usuários". */
  rotulo: string;
  /** As ações da linha no "Ações ▾" (perigo por último). Com `acaoPrincipal`, vêm depois dela. */
  acoes?: (linha: T) => readonly AcaoDoMenu[];
  /** A ação principal da linha ("Editar", "Abrir"): escrita a partir de 768 px e 1º item do "Ações ▾". `null`: só o menu. */
  acaoPrincipal?: (linha: T) => AcaoDoMenu | null;
  /** O mesmo que `acoes` (nome da T-0213). Com os dois, vale `acoesExtras`. */
  acoesExtras?: (linha: T) => readonly AcaoDoMenu[];
  /** @deprecated Decisão 1 do item 4 da T-0224: o resumo embaixo do nome saiu; cada dado vai na sua coluna. Ignorado. */
  resumo?: (linha: T) => ReactNode;
  /** Clique na linha (atalho). Sem `acoes` nem `acaoPrincipal`, o kit põe a ação `rotuloAoAbrir` ("Abrir") no "Ações ▾". */
  aoAbrir?: (linha: T) => void;
  /** Rótulo da ação criada a partir do `aoAbrir` (padrão "Abrir"; ex.: "Ver só este cliente"). */
  rotuloAoAbrir?: string;
  /** Coluna "Ações" presa à direita: `sempre` (padrão) ou só a partir de 768 px (`largo`; Pedidos, decisão 16). */
  acoesPresas?: AcoesPresas;
  /** Gaveta e diálogo estreitos: sem rolagem lateral, texto com reticências e `prioridade` escondendo colunas (como antes). */
  semRolagem?: boolean;
  /** O que mostrar quando não há linha (use `EstadoVazio`). */
  vazio?: ReactNode;
  testId?: string;
  linhaTestId?: (linha: T) => string;
  /** Linha apagada (inativo, cancelado): texto em cinza. */
  esmaecida?: (linha: T) => boolean;
}

type PropsDasAcoes<T> = Pick<PropsTabelaDados<T>, 'acoes' | 'acaoPrincipal' | 'acoesExtras' | 'aoAbrir' | 'rotuloAoAbrir'>;

/** A tabela tem a coluna "Ações"? Toda tabela com ação, inclusive a que só abria pelo clique na linha (item 14). */
export function temColunaDeAcoes<T>(props: PropsDasAcoes<T>): boolean {
  return !!(props.acoes || props.acaoPrincipal || props.acoesExtras || props.aoAbrir);
}

/** As ações de uma linha: a principal (escrita a partir de 768 px) e o menu com todas, a principal primeiro. */
export function acoesDaLinha<T>(props: PropsDasAcoes<T>, linha: T): { principal: AcaoDoMenu | null; menu: AcaoDoMenu[] } {
  const { acoes, acaoPrincipal, acoesExtras, aoAbrir, rotuloAoAbrir } = props;
  const extras = [...((acoesExtras ?? acoes)?.(linha) ?? [])];
  let principal = acaoPrincipal?.(linha) ?? null;
  if (!acaoPrincipal && !acoesExtras && !acoes && aoAbrir) principal = { id: 'abrir', rotulo: rotuloAoAbrir ?? ROTULO_ABRIR, aoEscolher: () => aoAbrir(linha) };
  if (!principal) return { principal: null, menu: extras };
  // a cópia no menu leva outro test id: a escrita e o item do menu ficam na tela ao mesmo tempo
  const noMenu: AcaoDoMenu = { ...principal, testId: principal.testId ? `${principal.testId}.menu` : undefined };
  return { principal, menu: [noMenu, ...extras] };
}

/** Título da coluna que rola: quebra por palavra (até 2 linhas nos títulos curtos do BKO), alinhado embaixo. */
const tituloQueQuebra = (base: string) => base.replace('whitespace-nowrap', 'whitespace-normal align-bottom');

export function TabelaDados<T>(props: PropsTabelaDados<T>) {
  const { colunas, linhas, chave, rotulo, aoAbrir, vazio, testId, linhaTestId, esmaecida, acoesPresas = 'sempre', semRolagem = false } = props;
  if (linhas.length === 0 && vazio) return <>{vazio}</>;
  const comAcoes = temColunaDeAcoes(props);
  const presas = semRolagem ? colunas.map(() => undefined) : colunasPresas(colunas);
  const identifica = indiceDaIdentificacao(colunas);
  const base = testId ?? 'tabela';

  const classeDaColuna = (c: ColunaDaTabela<T>, i: number, titulo: boolean) => {
    const comum = titulo ? (c.numero ? thNum : th) : c.numero ? tdNum : td;
    if (semRolagem) return cx(comum, 'truncate', classeDaPrioridade(c.prioridade));
    return cx(titulo ? tituloQueQuebra(comum) : cx(comum, classesDaCelula(c.numero, c.naoQuebra)), classesDaPresaEsquerda(presas[i], !titulo));
  };
  const estiloDaColuna = (c: ColunaDaTabela<T>, i: number, titulo: boolean) => {
    const left = presas[i] ? `var(${variavelDaPresa(i)}, 0px)` : undefined;
    const width = titulo ? c.largura : undefined;
    return left || width ? { left, width } : undefined;
  };

  const tabela = (
    <table className={cx('w-full border-separate border-spacing-0 bg-surface text-[15px]', semRolagem ? 'table-fixed' : 'table-auto')} data-testid={testId}>
      <caption className="sr-only">{rotulo}</caption>
      <thead>
        <tr>
          {colunas.map((c, i) => (
            <th key={c.id} scope="col" data-presa={presas[i] ? i : undefined} className={classeDaColuna(c, i, true)} style={estiloDaColuna(c, i, true)}>
              {c.titulo}
            </th>
          ))}
          {comAcoes && (
            <th scope="col" data-coluna="acoes" className={cx(th, semRolagem ? 'w-[108px] md:w-[180px]' : classesDaColunaAcoes(acoesPresas, false))}>
              {TITULO_COLUNA_ACOES}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => {
          const k = chave(l);
          const nome = rotuloDaLinha(colunas[identifica], l);
          const { principal, menu } = comAcoes ? acoesDaLinha(props, l) : { principal: null, menu: [] };
          return (
            <tr
              key={k}
              data-testid={linhaTestId?.(l)}
              onClick={aoAbrir ? () => aoAbrir(l) : undefined}
              className={cx('group/linha transition-colors hover:bg-ground', aoAbrir && 'cursor-pointer', esmaecida?.(l) && 'text-ink-2')}
            >
              {colunas.map((c, i) => (
                <td key={c.id} data-presa={presas[i] ? i : undefined} className={classeDaColuna(c, i, false)} style={estiloDaColuna(c, i, false)} title={semRolagem ? c.texto?.(l) : undefined}>
                  {!semRolagem && textoQuebra(c.numero, c.naoQuebra) ? <div className={CLASSE_TEXTO_QUE_QUEBRA}>{c.celula(l)}</div> : c.celula(l)}
                </td>
              ))}
              {comAcoes && (
                <td data-coluna="acoes" className={cx(td, 'py-1', semRolagem ? 'text-right' : classesDaColunaAcoes(acoesPresas, true))} onClick={(e) => e.stopPropagation()}>
                  <div className={cx('flex items-center gap-1', semRolagem ? 'justify-end' : 'justify-start')}>
                    {principal && (
                      <span className="hidden md:inline-flex">
                        <AcaoEscrita acao={principal} variante="linha" nome={nome} testId={`${base}.${principal.id}.${k}`} />
                      </span>
                    )}
                    {menu.length > 0 && <MenuAcoes acoes={menu} variante="linha" rotulo={`Ações de ${nome}`} nome={nome} testId={`${base}.acoes.${k}`} />}
                  </div>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  if (semRolagem) return <div className="@container/tabela w-full min-w-0">{tabela}</div>;
  return <RolagemDaTabela sombraNaBorda={!comAcoes ? 'sempre' : acoesPresas === 'largo' ? 'estreito' : 'nunca'}>{tabela}</RolagemDaTabela>;
}

/** Nome da linha para o leitor de tela ("Ações de <nome>"): o texto da coluna que identifica a linha. */
function rotuloDaLinha<T>(coluna: ColunaDaTabela<T> | undefined, l: T): string {
  if (!coluna) return 'linha';
  const t = coluna.texto?.(l);
  if (t) return t;
  const v = coluna.celula(l);
  return typeof v === 'string' || typeof v === 'number' ? String(v) : 'linha';
}

/**
 * Os códigos do cliente em tabela (T-0224, item 4): duas colunas, Cód. ERP | Cód. FDV, em mono e sem quebra; o código que
 * falta vira "—". Fora de tabela (cartão, cabeçalho), continua `textoDosCodigos` ("ERP C5007 · FDV 00012").
 */
export function colunasDosCodigos<T>(codigos: (linha: T) => CodigosDoCliente | null | undefined, opcoes: { fixa?: FixaDaColuna } = {}): ColunaDaTabela<T>[] {
  return (['erp', 'fdv'] as const).map((sigla) => ({
    id: `codigo-${sigla}`,
    titulo: TITULOS_DOS_CODIGOS[sigla],
    naoQuebra: true,
    fixa: sigla === 'erp' ? opcoes.fixa : undefined,
    texto: (l: T) => codigoNaColuna(codigos(l), sigla),
    celula: (l: T) => <span className="font-mono">{codigoNaColuna(codigos(l), sigla)}</span>,
  }));
}
