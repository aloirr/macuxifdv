'use client';

/**
 * Lista de questionários no BKO (RF-PES-01/05/06; T-0213, padrão de cadastro do BKO): filtros na URL (situação, busca),
 * "Editar" leva ao construtor (o questionário é documento com versão: sem janela), "Ações ▾" com Ver resultados, Duplicar,
 * Inativar/Reativar/Excluir e "+ Novo" no rodapé fixo (analista/admin). Supervisor e gerente veem a lista e os resultados
 * (escopo da equipe).
 */
import { usePode } from '@macuxi/platform-sdk/react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import {
  Button,
  ConfirmarExclusao,
  ErrorBlock,
  formatDateTime,
  ListaCadastro,
  PageHeader,
  rotuloComContagem,
  SelectField,
  SeloSituacao,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
  type Selo,
} from '@macuxi/ui/web';
import { useCallback, useEffect, useState } from 'react';
import type { QuestionarioResumo } from '../../contracts';
import { lerFiltrosLista, paraBusca, type FiltrosLista } from '../lib/filtros-url';
import { useAcoesDaLista, useCriarQuestionario, useFusoDoTenant, useQuestionarios } from '../lib/queries';

/** Selo só na exceção (T-0213): publicada/vigente fica sem selo. */
const SITUACAO: Partial<Record<QuestionarioResumo['situacao'], Selo>> = {
  rascunho: { texto: 'Rascunho', tom: 'pending' },
  arquivado: { texto: 'Inativo', tom: 'neutral' },
};

/** Um selo só (§P5): o rascunho aberto de uma pesquisa publicada pede ação e vem antes dos demais. */
function selosDe(q: QuestionarioResumo): Array<Selo | undefined> {
  return [q.tem_rascunho && q.situacao === 'publicada' ? { texto: 'Rascunho aberto', tom: 'pending' } : undefined, SITUACAO[q.situacao]];
}

const rotuloModo = (q: QuestionarioResumo) => (q.modo === 'checkout_obrigatoria' ? 'Obrigatória no checkout' : 'Avulsa');
const rotuloRespostas = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'resposta' : 'respostas'}`;

function useFiltros(): [FiltrosLista, (p: Partial<FiltrosLista>) => void] {
  const [f, setF] = useState<FiltrosLista>(() => lerFiltrosLista(typeof window === 'undefined' ? '' : window.location.search));
  useEffect(() => {
    const voltar = () => setF(lerFiltrosLista(window.location.search));
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const mudar = useCallback((p: Partial<FiltrosLista>) => {
    setF((atual) => {
      const novo = { ...atual, ...p };
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${paraBusca({ situacao: novo.situacao, q: novo.q })}`);
      return novo;
    });
  }, []);
  return [f, mudar];
}

export function QuestionariosPage() {
  const [f, mudar] = useFiltros();
  const lista = useQuestionarios(f);
  const fuso = useFusoDoTenant();
  const podeCriar = usePode('questionario.criar');
  const podeEditar = usePode('questionario.editar');
  const podeArquivar = usePode('questionario.arquivar');
  const podeResultados = usePode('resultado.ver');
  const criar = useCriarQuestionario();
  const acoes = useAcoesDaLista();
  const avisar = useToast();
  const [confirma, setConfirma] = useState<{ acao: 'Excluir' | 'Inativar'; q: QuestionarioResumo } | null>(null);

  const comFiltro = Boolean(f.situacao || f.q);
  const itens = lista.data?.itens ?? [];

  const abrir = (q: QuestionarioResumo) => window.location.assign(`/pesquisa?id=${q.id}`);
  const aoFalhar = (e: unknown) => avisar('danger', errorMessage(e));

  /** "+ Novo" cria o rascunho com um título provisório e leva ao construtor, onde o título se edita. */
  const novo = () => criar.mutate({ id: crypto.randomUUID(), titulo: 'Novo questionário' }, { onSuccess: (d) => window.location.assign(`/pesquisa?id=${d.questionario.id}`), onError: aoFalhar });
  const duplicar = (q: QuestionarioResumo) => acoes.duplicar.mutate(q.id, { onSuccess: (id) => window.location.assign(`/pesquisa?id=${id}`), onError: aoFalhar });
  const reativar = (q: QuestionarioResumo) => acoes.reativar.mutate(q.id, { onSuccess: () => avisar('success', 'Questionário reativado.'), onError: aoFalhar });

  const confirmar = () => {
    if (!confirma) return;
    const { acao, q } = confirma;
    const fim = { onSuccess: () => avisar('success', acao === 'Excluir' ? 'Questionário excluído.' : 'Questionário inativado.'), onError: aoFalhar, onSettled: () => setConfirma(null) };
    if (acao === 'Excluir') acoes.excluir.mutate(q.id, fim);
    else acoes.inativar.mutate(q.id, fim);
  };

  const acaoPrincipal = (q: QuestionarioResumo): AcaoDoMenu | null =>
    q.situacao === 'arquivado' ? null : { id: 'editar', rotulo: podeEditar ? 'Editar' : 'Ver', aoEscolher: () => abrir(q), testId: `pesquisa.editar-${q.id}` };

  /** Rascunho: Duplicar · Excluir. Publicado: Ver resultados, Duplicar · Inativar. Inativo: Ver resultados, Duplicar, Reativar. */
  const acoesExtras = (q: QuestionarioResumo): AcaoDoMenu[] => {
    const l: AcaoDoMenu[] = [];
    if (podeResultados && q.versao_vigente !== null) l.push({ id: 'resultados', rotulo: 'Ver resultados', aoEscolher: () => window.location.assign(`/pesquisa-resultados?id=${q.id}`), testId: `pesquisa.resultados-${q.id}` });
    if (podeCriar) l.push({ id: 'duplicar', rotulo: 'Duplicar', desligada: acoes.duplicar.isPending, aoEscolher: () => duplicar(q), testId: `pesquisa.duplicar-${q.id}` });
    if (podeArquivar && q.situacao === 'arquivado') l.push({ id: 'reativar', rotulo: 'Reativar', aoEscolher: () => reativar(q), testId: `pesquisa.reativar-${q.id}` });
    if (podeArquivar && q.situacao === 'publicada') l.push({ id: 'inativar', rotulo: 'Inativar', perigo: true, aoEscolher: () => setConfirma({ acao: 'Inativar', q }), testId: `pesquisa.inativar-${q.id}` });
    if (podeEditar && q.situacao === 'rascunho') l.push({ id: 'excluir', rotulo: 'Excluir', perigo: true, aoEscolher: () => setConfirma({ acao: 'Excluir', q }), testId: `pesquisa.excluir-${q.id}` });
    return l;
  };

  const colunas: ColunaDaTabela<QuestionarioResumo>[] = [
    { id: 'titulo', titulo: 'Título', celula: (q) => q.titulo, texto: (q) => q.titulo },
    { id: 'situacao', titulo: 'Situação', prioridade: 2, largura: '164px', celula: (q) => <SeloSituacao selos={selosDe(q)} /> },
    { id: 'modo', titulo: 'Modo', prioridade: 2, largura: '200px', celula: rotuloModo, texto: rotuloModo },
    { id: 'versao', titulo: 'Versão', prioridade: 3, numero: true, largura: '84px', celula: (q) => q.versao_vigente ?? '—' },
    { id: 'respostas', titulo: 'Respostas', prioridade: 2, numero: true, largura: '104px', celula: (q) => q.respostas.toLocaleString('pt-BR') },
    { id: 'atualizado', titulo: 'Atualizado', prioridade: 3, numero: true, largura: '150px', celula: (q) => formatDateTime(q.atualizado_em, fuso) },
  ];

  if (lista.isError && !lista.data) {
    return (
      <div className="flex w-full max-w-[1180px] flex-col gap-5" data-testid="pesquisa.lista">
        <PageHeader title="Pesquisas" />
        <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1180px]">
      <ListaCadastro<QuestionarioResumo>
        testId="pesquisa.lista"
        titulo={rotuloComContagem('Pesquisas', itens.length)}
        busca={{ rotulo: 'Buscar título', valor: f.q ?? '', aoMudar: (v) => mudar({ q: v || undefined }), testId: 'pesquisa.filtro-busca' }}
        filtros={
          <>
            <SelectField label="Situação" value={f.situacao ?? ''} onChange={(e) => mudar({ situacao: (e.target.value || undefined) as FiltrosLista['situacao'] })} data-testid="pesquisa.filtro-situacao">
              <option value="">Todas</option>
              <option value="publicada">Publicadas</option>
              <option value="rascunho">Rascunhos</option>
              <option value="arquivado">Inativas</option>
            </SelectField>
            {comFiltro ? (
              <Button size="sm" onClick={() => mudar({ situacao: undefined, q: undefined })} data-testid="pesquisa.limpar-filtros">
                Limpar filtros
              </Button>
            ) : null}
          </>
        }
        carregando={lista.isPending}
        filtrado={comFiltro}
        vazio="Nenhum questionário cadastrado"
        vazioComFiltro="Nenhum questionário com esses filtros."
        tabela={{
          rotulo: 'Questionários',
          colunas,
          linhas: itens,
          chave: (q) => q.id,
          aoAbrir: abrir,
          testId: 'pesquisa.tabela',
          linhaTestId: (q) => `pesquisa.linha-${q.id}`,
          esmaecida: (q) => q.situacao === 'arquivado',
          acaoPrincipal,
          acoesExtras,
          resumo: (q) => (
            <>
              <SeloSituacao selos={selosDe(q)} /> <span>{rotuloRespostas(q.respostas)}</span>
            </>
          ),
        }}
        rodape={podeCriar ? { novo: { aoClicar: novo, desligado: criar.isPending, testId: 'pesquisa.novo' } } : undefined}
      />
      <ConfirmarExclusao
        open={confirma !== null}
        acao={confirma?.acao ?? 'Inativar'}
        objeto="o questionário"
        nome={confirma?.q.titulo ?? ''}
        aoConfirmar={confirmar}
        onClose={() => setConfirma(null)}
        executando={acoes.excluir.isPending || acoes.inativar.isPending}
        testId="pesquisa.confirmar"
      />
    </div>
  );
}
