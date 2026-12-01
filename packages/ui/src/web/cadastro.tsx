'use client';

/**
 * Peças da tela de cadastro do BKO (T-0213; regra no manual da marca §4.1 a §4.3; medidas em docs/design/componentes.md §5.7):
 * `RodapeFixo`, `RodapeCadastro`, `ListaCadastro` e `ConfirmarExclusao`.
 * Montam o que já existe no kit (`PageHeader`, `CampoBusca`, `FilterBar`, `TabelaDados`, `EstadoVazio`, `MenuAcoes`,
 * `ConfirmarPerigo`), sem copiar.
 */
import type { ReactNode } from 'react';
import { rotuloDaConfirmacao, tituloDaConfirmacao, type AcaoDeExclusao } from './confirmar-exclusao';
import { tituloDoVazio } from './lista-cadastro';
import { formaDoRodape, ROTULO_ACOES } from './acoes-cadastro';
import { AcaoEscrita, MenuAcoes, ordenarAcoes, type AcaoDoMenu } from './menu-acoes';
import { ConfirmarPerigo, useAvisoAcimaDoRodape } from './overlay';
import { CLASSE_RESERVA_DO_RODAPE, classesDoRodapeFixo, ROTULO_NOVO, ROTULO_RODAPE, type PosicaoDoRodape } from './rodape-fixo';
import { TabelaDados, temColunaDeAcoes, type PropsTabelaDados } from './tabela-dados-componente';
import { Button, CampoBusca, EstadoVazio, FilterBar, LoadingBlock, PageHeader } from './ui';

/* ---------- rodapé fixo ---------- */

export interface PropsRodapeFixo {
  /** Os botões, à direita, todos com a mesma altura (42 px; 44 px abaixo de 768 px). */
  children: ReactNode;
  /** À esquerda: estado curto ("3 alterações não salvas", "Alterações não salvas"). */
  inicio?: ReactNode;
  /** `fixo` (padrão): preso ao pé da janela, depois do menu lateral, com reserva no fim do conteúdo; `colado`: sticky. */
  posicao?: PosicaoDoRodape;
  rotulo?: string;
  testId?: string;
}

/**
 * Barra de botões presa ao pé da página (generaliza as barras feitas à mão em Perfis, no construtor de Questionários e na
 * edição de Trilhas). Fundo branco, divisória em cima, sem sombra. No modo `fixo`, deixa a reserva da altura no fim do
 * conteúdo (a última linha nunca fica atrás) e sobe o aviso de salvo do `ToastProvider` acima dela.
 */
export function RodapeFixo({ children, inicio, posicao = 'fixo', rotulo = ROTULO_RODAPE, testId = 'rodape-fixo' }: PropsRodapeFixo) {
  const fixo = posicao === 'fixo';
  useAvisoAcimaDoRodape(fixo);
  return (
    <>
      {fixo && <div aria-hidden="true" className={CLASSE_RESERVA_DO_RODAPE} />}
      <footer aria-label={rotulo} data-testid={testId} className={classesDoRodapeFixo(posicao)}>
        {inicio && <div className="mr-auto min-w-0 text-[13px] font-semibold">{inicio}</div>}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
      </footer>
    </>
  );
}

export interface PropsRodapeCadastro {
  /** Ações da página (Exportar CSV, Atualizar...), pela regra P4b (`formaDoRodape`): até 3 escritas, mais de 3 no "Ações ▾". */
  acoes?: readonly AcaoDoMenu[];
  /** "+ Novo" (Azul noite, o único principal da tela). Sem `novo`, só as ações (ex.: Catálogo, o produto nasce no ERP). */
  novo?: { aoClicar: () => void; rotulo?: string; desligado?: boolean; testId?: string };
  /**
   * As linhas da tabela da página têm "Ações ▾"? Aí 2 e 3 ações de página também vão no "Ações ▾" (P4b). A `ListaCadastro`
   * preenche sozinha; quem monta o rodapé à parte passa quando a tabela tem ação por linha.
   */
  linhasComAcoes?: boolean;
  testId?: string;
}

/**
 * O rodapé fixo da página: as ações e, à direita, o "+ Novo". Regra P4b (dono do produto, 01/12/2026): até 3 ações de página
 * e nenhuma ação por linha, os botões lado a lado; "Ações ▾" só com mais de 3 (ou com 2 e 3 quando as linhas têm ação).
 */
export function RodapeCadastro({ acoes = [], novo, linhasComAcoes = false, testId = 'cadastro.rodape' }: PropsRodapeCadastro) {
  const forma = formaDoRodape(acoes.length, linhasComAcoes);
  if (forma === 'nada' && !novo) return null;
  const sozinha = acoes.length === 1;
  return (
    <RodapeFixo testId={testId}>
      {forma === 'menu' && <MenuAcoes acoes={acoes} variante="rodape" rotulo={ROTULO_ACOES} testId={`${testId}.acoes`} />}
      {forma === 'botoes' &&
        ordenarAcoes(acoes).map((a) => <AcaoEscrita key={a.id} acao={a} variante="rodape" testId={sozinha ? `${testId}.acoes` : `${testId}.acoes.${a.id}`} />)}
      {novo && (
        <Button variant="primary" onClick={novo.aoClicar} disabled={novo.desligado} data-testid={novo.testId ?? `${testId}.novo`} className="max-md:h-11">
          {novo.rotulo ?? ROTULO_NOVO}
        </Button>
      )}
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
  /** A `TabelaDados` (colunas presas, `acaoPrincipal`, `acoes`). O `vazio` vem de `vazio`/`vazioComFiltro`. */
  tabela: Omit<PropsTabelaDados<T>, 'vazio'>;
  /** Título do vazio sem nenhum registro: "Nenhuma transportadora cadastrada". */
  vazio: string;
  /** Título do vazio com busca ou filtro: "Nenhuma transportadora com esses filtros.". */
  vazioComFiltro?: string;
  /** Há busca ou filtro ativo (escolhe o título do vazio). */
  filtrado?: boolean;
  carregando?: boolean;
  /** O rodapé fixo da página (ações e "+ Novo"); a P4b olha se a `tabela` tem ação por linha. */
  rodape?: PropsRodapeCadastro;
  testId?: string;
}

/** A lista do cadastro: cabeçalho sem botões (eles ficam no rodapé), busca e filtros, a tabela e o rodapé fixo. */
export function ListaCadastro<T>({ titulo, subtitulo, topo, busca, filtros, tabela, vazio, vazioComFiltro, filtrado = false, carregando = false, rodape, testId = 'cadastro' }: PropsListaCadastro<T>) {
  return (
    <div className="flex flex-col gap-5" data-testid={testId}>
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
        <TabelaDados<T> {...tabela} vazio={<EstadoVazio titulo={tituloDoVazio(filtrado, vazio, vazioComFiltro)} testId={`${testId}.vazio`} />} />
      )}
      {rodape && <RodapeCadastro linhasComAcoes={temColunaDeAcoes(tabela)} {...rodape} testId={`${testId}.rodape`} />}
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
