'use client';

/**
 * Tabela de dados do BKO. Regra: `docs/design/componentes.md` §5.7.1 (T-0224; antes, bko-revisao.md §P2 e T-0213):
 * colunas presas, rolagem lateral (`RolagemDaTabela`) e a coluna "Ações" em toda tabela com ação.
 */
import type { ReactNode } from 'react';
import { codigoNaColuna, TITULOS_DOS_CODIGOS, type CodigosDoCliente } from '../comum/codigos-cliente';
import { AcaoEscrita, MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import { RolagemDaTabela } from './rolagem-da-tabela';
import {
  classeDaPrioridade,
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
  /** As outras ações da linha, no "Ações ▾" (perigo por último), depois da principal. */
  acoes?: (linha: T) => readonly AcaoDoMenu[];
  /**
   * A ação principal da linha ("Editar"): com outras ações, escrita a partir de 768 px e 1º item do "Ações ▾"; sozinha,
   * escrita em toda largura, sem menu. `null`: sem principal nessa linha.
   */
  acaoPrincipal?: (linha: T) => AcaoDoMenu | null;
  /** @deprecated Use `acoes` (T-0224); o nome da T-0213 continua até a migração das telas. */
  acoesExtras?: (linha: T) => readonly AcaoDoMenu[];
  /** @deprecated Decisão 1 do item 4 da T-0224: o resumo embaixo do nome saiu; cada dado vai na sua coluna. Ignorado. */
  resumo?: (linha: T) => ReactNode;
  /** Clique na linha (atalho). Sem `acaoPrincipal`, o kit cria a principal `rotuloAoAbrir` ("Abrir"), que vale pelo teclado. */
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

/**
 * As ações de uma linha: a principal e o menu. Sem `acaoPrincipal`, o `aoAbrir` vira a principal "Abrir" (o teclado e o
 * leitor de tela chegam nela; WCAG 2.1.1). Com outras ações, a principal fica escrita a partir de 768 px e é também o 1º
 * item do menu (a 390 px só o "Ações ▾" aparece). Sem outras ações, só o "Ações ▾" com ela como item único (decisão 13),
 * sem a forma escrita ao lado. `testId`: o da principal quando a ação não traz um (`<testId da tabela>.<id>.<chave>`); com
 * outras ações, a cópia no menu leva `.menu` no fim.
 */
export function acoesDaLinha<T>(props: PropsDasAcoes<T>, linha: T, testId?: (id: string) => string): { principal: AcaoDoMenu | null; menu: AcaoDoMenu[] } {
  const { acoes, acaoPrincipal, acoesExtras, aoAbrir, rotuloAoAbrir } = props;
  const extras = [...((acoes ?? acoesExtras)?.(linha) ?? [])];
  let principal = acaoPrincipal?.(linha) ?? null;
  if (!principal && aoAbrir) principal = { id: 'abrir', rotulo: rotuloAoAbrir ?? ROTULO_ABRIR, aoEscolher: () => aoAbrir(linha) };
  if (!principal) return { principal: null, menu: extras };
  const id = principal.testId ?? testId?.(principal.id);
  principal = { ...principal, testId: id };
  if (extras.length === 0) return { principal: null, menu: [principal] };
  // a cópia no menu leva outro test id: a escrita e o item do menu ficam na tela ao mesmo tempo
  return { principal, menu: [{ ...principal, testId: id ? `${id}.menu` : undefined }, ...extras] };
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
    const linha = titulo ? tituloQueQuebra(comum) : cx(comum, textoQuebra(c.numero, c.naoQuebra) ? 'whitespace-normal' : 'whitespace-nowrap');
    return cx(linha, classesDaPresaEsquerda(presas[i], !titulo));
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
            <th scope="col" data-coluna="acoes" className={cx(th, 'align-bottom', semRolagem ? 'w-[108px] md:w-[180px]' : classesDaColunaAcoes(acoesPresas, false))}>
              {TITULO_COLUNA_ACOES}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => {
          const k = chave(l);
          const nome = rotuloDaLinha(colunas[identifica], l);
          const { principal, menu } = comAcoes ? acoesDaLinha(props, l, (id) => `${base}.${id}.${k}`) : { principal: null, menu: [] };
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
                      <span className={menu.length > 0 ? 'hidden md:inline-flex' : 'inline-flex'}>
                        <AcaoEscrita acao={principal} variante="linha" nome={nome} />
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
  return (
    <RolagemDaTabela sombraNaBorda={!comAcoes ? 'sempre' : acoesPresas === 'largo' ? 'estreito' : 'nunca'} medida={`${linhas.length}x${colunas.length}`}>
      {tabela}
    </RolagemDaTabela>
  );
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
