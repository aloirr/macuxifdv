'use client';

/**
 * Tabela de dados do BKO (revisão do BKO, docs/design/telas/bko-revisao.md §P2). Substitui `TableScroll` + `<table>` à mão
 * nas listas: sem rolagem lateral (largura do quadro, texto longo com reticências e o texto inteiro no `title`), colunas por
 * prioridade (as de prioridade 2 e 3 somem no quadro estreito), um selo por linha na Situação e as ações num menu "⋯".
 * Clique na linha (ou Enter no nome) abre o item, quando a tela passa `aoAbrir`. Lista vazia mostra `vazio`.
 * Ordem (T-0223): a coluna com `ordenar` vira botão no título (`aria-sort`, Enter/Espaço); abre por Nome/Descrição (A→Z)
 * ou pela `ordemInicial` da tela (pedidos: data, a mais nova primeiro).
 */
import { useState, type ReactNode } from 'react';
import { MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import {
  ariaSortDaColuna,
  classeDaPrioridade,
  LARGURA_COLUNA_ACOES,
  ordemInicialDaTabela,
  ordenarLinhas,
  proximaOrdem,
  type OrdemDaTabela,
  type PrioridadeDaColuna,
} from './tabela-dados';
import { cx, th, thNum, td, tdNum } from './ui';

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
  /** Chave de ordem (texto em pt-BR, número ou data ISO): o título vira botão que ordena. Sem ela, a coluna não ordena. */
  ordenar?: (linha: T) => string | number | null | undefined;
}

export interface PropsTabelaDados<T> {
  colunas: ReadonlyArray<ColunaDaTabela<T>>;
  linhas: readonly T[];
  chave: (linha: T) => string;
  /** Nome da tabela para leitor de tela (legenda escondida), ex.: "Usuários". */
  rotulo: string;
  acoes?: (linha: T) => readonly AcaoDoMenu[];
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

export function TabelaDados<T>({ colunas, linhas, chave, rotulo, acoes, aoAbrir, vazio, testId, linhaTestId, esmaecida, ordemInicial }: PropsTabelaDados<T>) {
  const [ordem, setOrdem] = useState<OrdemDaTabela | null>(() => ordemInicialDaTabela(colunas, ordemInicial));
  if (linhas.length === 0 && vazio) return <>{vazio}</>;
  const ordenadas = ordenarLinhas(linhas, colunas, ordem);
  const temAcoes = !!acoes;
  return (
    <div className="@container/tabela w-full min-w-0">
      <table className="w-full table-fixed border-collapse text-[15px]" data-testid={testId}>
        <caption className="sr-only">{rotulo}</caption>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th
                key={c.id}
                scope="col"
                aria-sort={c.ordenar ? ariaSortDaColuna(ordem, c.id) : undefined}
                className={cx(c.numero ? thNum : th, 'truncate', classeDaPrioridade(c.prioridade))}
                style={c.largura ? { width: c.largura } : undefined}
              >
                {c.ordenar ? (
                  <button
                    type="button"
                    onClick={() => setOrdem((atual) => proximaOrdem(atual, c.id))}
                    data-testid={`${testId ?? 'tabela'}.ordenar.${c.id}`}
                    className={cx(
                      'inline-flex max-w-full items-center gap-1 rounded-[6px] font-semibold hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                      ordem?.coluna === c.id ? 'text-ink' : 'text-ink-2',
                    )}
                  >
                    <span className="truncate">{c.titulo}</span>
                    <span aria-hidden="true" className={ordem?.coluna === c.id ? '' : 'opacity-40'}>
                      {setaDaOrdem(ordem, c.id)}
                    </span>
                  </button>
                ) : (
                  c.titulo
                )}
              </th>
            ))}
            {temAcoes && (
              <th scope="col" className={th} style={{ width: LARGURA_COLUNA_ACOES }}>
                <span className="sr-only">Ações</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {ordenadas.map((l) => {
            const k = chave(l);
            return (
              <tr
                key={k}
                data-testid={linhaTestId?.(l)}
                onClick={aoAbrir ? () => aoAbrir(l) : undefined}
                className={cx('transition-colors hover:bg-ground', aoAbrir && 'cursor-pointer', esmaecida?.(l) && 'text-ink-2')}
              >
                {colunas.map((c, i) => (
                  <td key={c.id} className={cx(c.numero ? tdNum : td, 'truncate', classeDaPrioridade(c.prioridade))} title={c.texto?.(l)}>
                    {i === 0 && aoAbrir ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          aoAbrir(l);
                        }}
                        className="block max-w-full truncate text-left font-semibold text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        {c.celula(l)}
                      </button>
                    ) : (
                      c.celula(l)
                    )}
                  </td>
                ))}
                {temAcoes && (
                  <td className={cx(td, 'py-1 text-right')} onClick={(e) => e.stopPropagation()}>
                    <MenuAcoes acoes={acoes(l)} rotulo={`Ações de ${rotuloDaLinha(colunas, l)}`} testId={`${testId ?? 'tabela'}.acoes.${k}`} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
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
