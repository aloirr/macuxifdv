'use client';

/**
 * Tabela de dados do BKO (revisão do BKO, docs/design/telas/bko-revisao.md §P2). Substitui `TableScroll` + `<table>` à mão
 * nas listas: sem rolagem lateral (largura do quadro, texto longo com reticências e o texto inteiro no `title`), colunas por
 * prioridade (as de prioridade 2 e 3 somem no quadro estreito), um selo por linha na Situação e as ações num menu "⋯".
 * Clique na linha (ou Enter no nome) abre o item, quando a tela passa `aoAbrir`. Lista vazia mostra `vazio`.
 *
 * Cadastro (T-0213; componentes.md §5.7): com `acaoPrincipal` e/ou `acoesExtras`, a tabela passa a ter a largura pelo
 * conteúdo, o texto quebra por palavra (nunca no meio; `naoQuebra` para documento e telefone) e as ações ficam em duas
 * colunas: a principal ("Editar" ou "Ver"), sempre na mesma posição, e a extra (a ação escrita, com 1 só, ou "Ações ▾").
 * No quadro estreito (390 px) ficam a primeira coluna, com o `resumo` da linha embaixo do nome, e as ações.
 * Ordem (T-0223): a coluna com `ordenar` vira botão no título (`aria-sort`, Enter/Espaço); abre por Nome/Descrição (A→Z)
 * ou pela `ordemInicial` da tela (pedidos: data, a mais nova primeiro).
 */
import { useId, useState, type ReactNode } from 'react';
import { ROTULO_ACOES } from './acoes-cadastro';
import { AcaoEscrita, MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import {
  ariaSortDaColuna,
  classeDaColunaCadastro,
  classeDaPrioridade,
  CLASSE_RESUMO_DA_LINHA,
  LARGURA_COLUNA_ACOES,
  ordemInicialDaTabela,
  ordenarLinhas,
  proximaOrdem,
  type OrdemDaTabela,
  type PrioridadeDaColuna,
} from './tabela-dados';
import { CLASSE_MOLDURA_TABELA, CLASSE_ZEBRA_TABELA, cx, FOCO_VISIVEL, td, tdNum, th, thNum } from './ui';

export interface ColunaDaTabela<T> {
  id: string;
  titulo: string;
  celula: (linha: T) => ReactNode;
  /** Texto inteiro da célula (vai no `title` quando a reticência corta). */
  texto?: (linha: T) => string;
  /** 1 = sempre (padrão); 2 = quadro ≥ 672 px; 3 = quadro ≥ 1024 px. */
  prioridade?: PrioridadeDaColuna;
  /** Número, dinheiro, data: à direita e em algarismos de mesma largura. */
  numero?: boolean;
  /** Largura da coluna (`'28%'`, `'120px'`). Sem largura, divide o que sobra. */
  largura?: string;
  /** Chave de ordem (texto em pt-BR, número ou data ISO canônica): o título vira botão que ordena. Sem ela, a coluna não ordena. */
  ordenar?: (linha: T) => string | number | null | undefined;
  /** Cadastro: documento, telefone e código não quebram linha. */
  naoQuebra?: boolean;
}

export interface PropsTabelaDados<T> {
  colunas: ReadonlyArray<ColunaDaTabela<T>>;
  linhas: readonly T[];
  chave: (linha: T) => string;
  /** Nome da tabela para leitor de tela (legenda escondida), ex.: "Usuários". */
  rotulo: string;
  /** Ações da linha em menu (telas fora do padrão de cadastro). Padrão visual: botão explícito "Ações ▾" (T-0224). */
  acoes?: (linha: T) => readonly AcaoDoMenu[];
  /** Forma do menu de `acoes`: `'acoes'` (padrão, botão explícito "Ações ▾") ou `'icone'` (legado). */
  varianteAcoes?: 'acoes' | 'icone';
  /** Cadastro: a ação principal da linha ("Editar" ou "Ver"); `null` deixa a célula vazia e a extra no mesmo lugar. */
  acaoPrincipal?: (linha: T) => AcaoDoMenu | null;
  /** Cadastro: as outras ações; com `'linha'` (padrão), 1 aparece escrita e 2+ no "Ações ▾"; com `'acoes'`, sempre "Ações ▾". */
  acoesExtras?: (linha: T) => readonly AcaoDoMenu[];
  /** Forma do menu de `acoesExtras`: `'linha'` (padrão F10) ou `'acoes'` (sempre botão "Ações ▾", T-0224 item 14). */
  varianteAcoesExtras?: 'linha' | 'acoes';
  /** Aplica moldura externa (`border border-line`) quando a tabela está solta fora de `Panel`/`section` (padrão: `false`). */
  comMoldura?: boolean;
  /** Cadastro: o que aparece embaixo do nome no quadro estreito (ex.: "10 FD · R$ 27,90" e o selo da exceção). */
  resumo?: (linha: T) => ReactNode;
  aoAbrir?: (linha: T) => void;
  /** O que mostrar quando não há linha (use `EstadoVazio`). */
  vazio?: ReactNode;
  testId?: string;
  linhaTestId?: (linha: T) => string;
  /** Linha apagada (inativo, cancelado): texto em cinza. */
  esmaecida?: (linha: T) => boolean;
  /** Ordem ao abrir. Sem ela: Nome/Descrição A→Z (se ordenável). `null`: a ordem recebida (ex.: ranking). */
  ordemInicial?: OrdemDaTabela | null;
}

export function TabelaDados<T>({
  colunas,
  linhas,
  chave,
  rotulo,
  acoes,
  varianteAcoes = 'acoes',
  acaoPrincipal,
  acoesExtras,
  varianteAcoesExtras = 'linha',
  comMoldura = false,
  resumo,
  aoAbrir,
  vazio,
  testId,
  linhaTestId,
  esmaecida,
  ordemInicial,
}: PropsTabelaDados<T>) {
  const rotuloOrdemId = useId();
  const [ordem, setOrdem] = useState<OrdemDaTabela | null>(() => ordemInicialDaTabela(colunas, ordemInicial));
  if (linhas.length === 0 && vazio) return <>{vazio}</>;
  const ordenadas = ordenarLinhas(linhas, colunas, ordem);
  const cadastro = !!acaoPrincipal || !!acoesExtras;
  const temAcoes = !cadastro && !!acoes;
  const colunasDeAcao = cadastro ? (acaoPrincipal ? 1 : 0) + (acoesExtras ? 1 : 0) : 0;
  const ocultasOrdenaveis = cadastro ? colunas.slice(1).filter((c) => c.ordenar) : [];
  const maiorPrioridadeOculta: PrioridadeDaColuna = ocultasOrdenaveis.some((c) => c.prioridade === 3)
    ? 3
    : ocultasOrdenaveis.some((c) => c.prioridade === 2)
      ? 2
      : 1;
  const classeDaColuna = (c: ColunaDaTabela<T>, i: number, base: string) =>
    cadastro ? cx(base, classeDaColunaCadastro(i, c.prioridade, c.naoQuebra)) : cx(base, 'truncate', classeDaPrioridade(c.prioridade));
  function botaoDeOrdem(c: ColunaDaTabela<T>, classeAlternativa?: string) {
    const ativa = ordem?.coluna === c.id;
    const direcao = ativa ? (ordem.direcao === 'asc' ? 'crescente' : 'decrescente') : 'sem ordenação';
    return (
      <button
        type="button"
        onClick={() => setOrdem((atual) => proximaOrdem(atual, c.id))}
        data-testid={`${testId ?? 'tabela'}.ordenar.${c.id}${classeAlternativa ? '.estreito' : ''}`}
        className={
          classeAlternativa
            ? cx('inline-flex max-w-full items-center gap-1 rounded-[6px] font-semibold hover:text-ink', FOCO_VISIVEL, ativa ? 'text-ink' : 'text-ink-2', classeAlternativa)
            : cx('inline-flex max-w-full items-center gap-1 rounded-[6px] font-bold tracking-[0.04em] text-accent-ink uppercase hover:text-ink', FOCO_VISIVEL)
        }
        aria-label={classeAlternativa ? `${c.titulo}, ${direcao}` : undefined}
      >
        <span className={cadastro ? undefined : 'truncate'}>{c.titulo}</span>
        <span aria-hidden="true" className={!ativa && !classeAlternativa ? 'opacity-40' : undefined}>
          {setaDaOrdem(ordem, c.id)}
        </span>
      </button>
    );
  }
  return (
    <div className="@container/tabela w-full min-w-0">
      {ocultasOrdenaveis.length > 0 && (
        <div role="group" aria-labelledby={rotuloOrdemId} className={cx('flex flex-wrap items-center gap-x-2', classeOcultaOrdem(maiorPrioridadeOculta))}>
          <span id={rotuloOrdemId} className="text-[13px] font-semibold text-ink-2">
            Ordenar por
          </span>
          {ocultasOrdenaveis.map((c) => (
            <span key={c.id} className={classeOcultaOrdem(c.prioridade)}>
              {botaoDeOrdem(c, 'min-h-11 px-2')}
            </span>
          ))}
        </div>
      )}
      <div className={cx('overflow-x-auto', CLASSE_ZEBRA_TABELA, comMoldura && CLASSE_MOLDURA_TABELA)}>
        <table className={cx('w-full border-collapse text-[15px]', cadastro ? 'table-auto' : 'table-fixed')} data-testid={testId}>
          <caption className="sr-only">{rotulo}</caption>
          <thead>
            <tr>
              {colunas.map((c, i) => (
                <th
                  key={c.id}
                  scope="col"
                  aria-sort={c.ordenar ? ariaSortDaColuna(ordem, c.id) : undefined}
                  className={classeDaColuna(c, i, c.numero ? thNum : th)}
                  style={c.largura ? { width: c.largura } : undefined}
                >
                  {c.ordenar ? botaoDeOrdem(c) : c.titulo}
                </th>
              ))}
              {(temAcoes || colunasDeAcao > 0) && (
                <th
                  scope="col"
                  colSpan={colunasDeAcao > 1 ? colunasDeAcao : undefined}
                  className={cx(th, cadastro && 'w-[1%]')}
                  style={temAcoes ? { width: LARGURA_COLUNA_ACOES } : undefined}
                >
                  <span className="sr-only">{ROTULO_ACOES}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((l) => {
              const k = chave(l);
              const nomeDaLinha = rotuloDaLinha(colunas, l);
              const principal = acaoPrincipal?.(l) ?? null;
              const sub = cadastro ? resumo?.(l) : null;
              return (
                <tr
                  key={k}
                  data-testid={linhaTestId?.(l)}
                  onClick={aoAbrir ? () => aoAbrir(l) : undefined}
                  className={cx(aoAbrir && 'cursor-pointer', esmaecida?.(l) && 'text-ink-2')}
                >
                  {colunas.map((c, i) => (
                    <td key={c.id} className={classeDaColuna(c, i, c.numero ? tdNum : td)} title={cadastro ? undefined : c.texto?.(l)}>
                      {i === 0 && aoAbrir ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            aoAbrir(l);
                          }}
                          className={cx('block max-w-full text-left font-semibold text-ink hover:underline', FOCO_VISIVEL, !cadastro && 'truncate')}
                        >
                          {c.celula(l)}
                        </button>
                      ) : (
                        c.celula(l)
                      )}
                      {i === 0 && sub ? <div className={CLASSE_RESUMO_DA_LINHA}>{sub}</div> : null}
                    </td>
                  ))}
                  {temAcoes && (
                    <td className={cx(td, 'py-1 text-right whitespace-nowrap')} onClick={(e) => e.stopPropagation()}>
                      <MenuAcoes acoes={acoes(l)} variante={varianteAcoes} rotulo={`Ações de ${nomeDaLinha}`} testId={`${testId ?? 'tabela'}.acoes.${k}`} />
                    </td>
                  )}
                  {acaoPrincipal && (
                    <td className={cx(td, 'w-[1%] py-1 pr-0 whitespace-nowrap')} onClick={(e) => e.stopPropagation()}>
                      {principal && <AcaoEscrita acao={principal} variante="linha" nome={nomeDaLinha} testId={`${testId ?? 'tabela'}.${principal.id}.${k}`} />}
                    </td>
                  )}
                  {acoesExtras && (
                    <td className={cx(td, 'w-[1%] py-1 pl-1 whitespace-nowrap')} onClick={(e) => e.stopPropagation()}>
                      <MenuAcoes acoes={acoesExtras(l)} variante={varianteAcoesExtras} rotulo={`Ações de ${nomeDaLinha}`} nome={nomeDaLinha} testId={`${testId ?? 'tabela'}.acoes.${k}`} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Ações de <primeira coluna>": o leitor de tela diz de qual linha é o menu. */
function rotuloDaLinha<T>(colunas: ReadonlyArray<ColunaDaTabela<T>>, l: T): string {
  const c = colunas[0];
  return c?.texto?.(l) ?? 'linha';
}

/** ↑ crescente, ↓ decrescente, ↕ coluna ordenável fora de uso (só desenho: o leitor de tela lê o `aria-sort`). */
function setaDaOrdem(ordem: OrdemDaTabela | null, coluna: string): string {
  if (ordem?.coluna !== coluna) return '↕';
  return ordem.direcao === 'asc' ? '↑' : '↓';
}

function classeOcultaOrdem(prioridade?: PrioridadeDaColuna): string {
  if (prioridade === 3) return '@5xl/tabela:hidden';
  if (prioridade === 2) return '@2xl/tabela:hidden';
  return '@lg/tabela:hidden';
}
