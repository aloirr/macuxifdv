'use client';

/**
 * Peças da tela de cadastro do BKO (T-0213; regra no manual da marca §4.1 a §4.3; medidas em docs/design/componentes.md §5.7):
 * `RodapeFixo`, `RodapeCadastro`, `ListaCadastro` e `ConfirmarExclusao`.
 * Montam o que já existe no kit (`PageHeader`, `CampoBusca`, `FilterBar`, `TabelaDados`, `EstadoVazio`, `MenuAcoes`,
 * `ConfirmarPerigo`), sem copiar.
 */
import type { ReactNode } from 'react';
import { rotuloDaConfirmacao, tituloDaConfirmacao, type AcaoDeExclusao } from './confirmar-exclusao';
import { colunasDaListaCadastro, ordemInicialDaListaCadastro, tituloDoVazio } from './lista-cadastro';
import { ROTULO_ACOES } from './acoes-cadastro';
import { MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import { ConfirmarPerigo, useAvisoAcimaDoRodape } from './overlay';
import { classesDoRodapeFixo, ROTULO_NOVO, ROTULO_RODAPE, type PosicaoDoRodape } from './rodape-fixo';
import { TabelaDados, type ColunaDaTabela, type PropsTabelaDados } from './tabela-dados-componente';
import { Button, CampoBusca, EstadoVazio, FilterBar, LoadingBlock, PageHeader } from './ui';

/* ---------- rodapé fixo ---------- */

export interface PropsRodapeFixo {
  /** Os botões, à direita, todos com a mesma altura (42 px; 44 px abaixo de 768 px). */
  children: ReactNode;
  /** À esquerda: estado curto ("3 alterações não salvas", "Alterações não salvas"). */
  inicio?: ReactNode;
  /** `fixo` (padrão): preso ao pé da área útil (`sticky bottom-0`), sempre acima do rodapé institucional; `colado`: sticky. */
  posicao?: PosicaoDoRodape;
  rotulo?: string;
  testId?: string;
}

/**
 * Barra de botões presa ao pé da página (generaliza as barras feitas à mão em Perfis, no construtor de Questionários e na
 * edição de Trilhas). Fundo branco, divisória em cima, sem sombra. Botões sempre embaixo e juntos, alinhados à esquerda.
 * No modo `fixo`, fica `sticky bottom-0` dentro da área útil (acima do rodapé institucional azul escuro) e sobe o aviso de salvo do `ToastProvider` acima dela.
 */
export function RodapeFixo({ children, inicio, posicao = 'fixo', rotulo = ROTULO_RODAPE, testId = 'rodape-fixo' }: PropsRodapeFixo) {
  const fixo = posicao === 'fixo';
  const ref = useAvisoAcimaDoRodape(fixo);
  return (
    <footer ref={ref} aria-label={rotulo} data-testid={testId} className={classesDoRodapeFixo(posicao)}>
      <div className="flex min-w-0 flex-wrap items-center justify-start gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch max-sm:[&>a]:min-h-[44px] max-sm:[&>a]:w-full max-sm:[&>button]:min-h-[44px] max-sm:[&>button]:w-full">
        {children}
      </div>
      {inicio && <div className="ml-auto min-w-0 text-[13px] font-normal text-ink-2 max-sm:ml-0 max-sm:w-full">{inicio}</div>}
    </footer>
  );
}

export interface PropsRodapeCadastro {
  /** Ações da página (Exportar CSV, Atualizar...): 1 escrita, 2 ou mais no "Ações ▾". */
  acoes?: readonly AcaoDoMenu[];
  /** "+ Novo" (Azul noite, o único principal da tela, à esquerda). Sem `novo`, só as ações (ex.: Catálogo, o produto nasce no ERP). */
  novo?: { aoClicar: () => void; rotulo?: string; desligado?: boolean; testId?: string };
  testId?: string;
}

/** O rodapé fixo da lista de cadastro: "+ Novo" alinhado à esquerda e "Ações ▾" (ou a ação escrita) logo ao lado. */
export function RodapeCadastro({ acoes = [], novo, testId = 'cadastro.rodape' }: PropsRodapeCadastro) {
  if (acoes.length === 0 && !novo) return null;
  return (
    <RodapeFixo testId={testId}>
      {novo && (
        <Button variant="primary" onClick={novo.aoClicar} disabled={novo.desligado} data-testid={novo.testId ?? `${testId}.novo`} className="max-md:h-11">
          {novo.rotulo ?? ROTULO_NOVO}
        </Button>
      )}
      <MenuAcoes acoes={acoes} variante="rodape" rotulo={ROTULO_ACOES} testId={`${testId}.acoes`} />
    </RodapeFixo>
  );
}

/* ---------- lista ---------- */

export interface PropsListaCadastro<T> {
  titulo: ReactNode;
  /** Linha de identificação ou de estado, nunca frase de explicação. */
  subtitulo?: ReactNode;
  /** Entre o cabeçalho e os filtros: abas da página, `Notice` de erro. */
  topo?: ReactNode;
  busca?: { rotulo: string; valor: string; aoMudar: (valor: string) => void; testId?: string };
  /** Outros filtros, depois da busca (`SelectField`, `TextField`). */
  filtros?: ReactNode;
  /** A `TabelaDados` (cadastro: `acaoPrincipal`, `acoesExtras`, `resumo`). O `vazio` vem de `vazio`/`vazioComFiltro`. */
  tabela: Omit<PropsTabelaDados<T>, 'vazio'>;
  /** Título do vazio sem nenhum registro: "Nenhuma transportadora cadastrada". */
  vazio: string;
  /** Título do vazio com busca ou filtro: "Nenhuma transportadora com esses filtros.". */
  vazioComFiltro?: string;
  /** Há busca ou filtro ativo (escolhe o título do vazio). */
  filtrado?: boolean;
  carregando?: boolean;
  /** O rodapé fixo da página (ações e "+ Novo"). */
  rodape?: PropsRodapeCadastro;
  testId?: string;
}

/** A lista do cadastro: cabeçalho sem botões (eles ficam no rodapé), busca e filtros, a tabela e o rodapé fixo. */
export function ListaCadastro<T>({ titulo, subtitulo, topo, busca, filtros, tabela, vazio, vazioComFiltro, filtrado = false, carregando = false, rodape, testId = 'cadastro' }: PropsListaCadastro<T>) {
  // T-0223: abre pela coluna Nome/Descrição (A→Z) e o título dela troca a ordem.
  const colunas = colunasDaListaCadastro<T, ColunaDaTabela<T>>(tabela.colunas);
  return (
    <div className="flex min-w-0 max-w-full flex-1 flex-col gap-5" data-testid={testId}>
      <PageHeader title={titulo} subtitle={subtitulo} />
      {topo}
      {(busca || filtros) && (
        <FilterBar>
          {busca && <CampoBusca rotulo={busca.rotulo} value={busca.valor} onChange={(e) => busca.aoMudar(e.target.value)} data-testid={busca.testId ?? `${testId}.busca`} />}
          {filtros}
        </FilterBar>
      )}
      {carregando ? (
        <LoadingBlock />
      ) : (
        <TabelaDados<T>
          {...tabela}
          colunas={colunas}
          ordemInicial={ordemInicialDaListaCadastro(colunas, tabela.ordemInicial)}
          vazio={<EstadoVazio titulo={tituloDoVazio(filtrado, vazio, vazioComFiltro)} testId={`${testId}.vazio`} />}
        />
      )}
      {rodape && <RodapeCadastro {...rodape} testId={`${testId}.rodape`} />}
    </div>
  );
}

/* ---------- confirmar exclusão ---------- */

export interface PropsConfirmarExclusao {
  open: boolean;
  acao: AcaoDeExclusao;
  /** Com o artigo: "a transportadora", "o usuário". */
  objeto: string;
  nome: string;
  /** Só quando a pessoa pediu Excluir e o sistema troca por Inativar (o registro tem movimento). */
  motivo?: ReactNode;
  aoConfirmar: () => void;
  onClose: () => void;
  executando?: boolean;
  testId?: string;
}

/** Excluir e Inativar: o `ConfirmarPerigo` com o título "Inativar a transportadora Rodoviária Norte Cargas?". */
export function ConfirmarExclusao({ open, acao, objeto, nome, motivo, aoConfirmar, onClose, executando = false, testId = 'confirmar-exclusao' }: PropsConfirmarExclusao) {
  return (
    <ConfirmarPerigo
      open={open}
      titulo={tituloDaConfirmacao(acao, objeto, nome)}
      rotulo={rotuloDaConfirmacao(acao, executando)}
      aoConfirmar={aoConfirmar}
      onClose={onClose}
      executando={executando}
      testIds={{ confirmar: `${testId}.confirmar`, cancelar: `${testId}.cancelar` }}
    >
      {motivo ? <p className="m-0 pb-1">{motivo}</p> : null}
    </ConfirmarPerigo>
  );
}
