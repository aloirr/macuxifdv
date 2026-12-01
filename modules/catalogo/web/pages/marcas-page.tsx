'use client';

/**
 * Marcas concorrentes no BKO (T-0113, RN-CAT-13, ADR 0034; padrão de cadastro T-0213): a lista única de marcas do tenant, usada na
 * referência cruzada do produto e no Trade, com ou sem o Promotor. Lista com busca e filtro na URL, "Editar" e "Ações ▾" na linha,
 * "+ Novo" no rodapé fixo; o formulário abre numa janela média pela URL (`?editar=<id>`, `?novo=1`, `?novo=1&de=<id>` para
 * Duplicar). Só analista e admin gravam (`marca.gerenciar`); a proteção real é na API. Marca não se apaga: só inativa e reativa.
 */
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import { CampoFormulario, CLASSE_CAMPO, ConfirmarExclusao, ErrorBlock, JanelaCadastro, ListaCadastro, Notice, PageHeader, rotuloComContagem, SelectField, SeloSituacao, textoDeSalvo, useToast, type AcaoDoMenu, type ColunaDaTabela } from '@macuxi/ui/web';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { MarcaListaSaidaSchema, type MarcaListaSaida } from '../../contracts';
import { mensagemInativarMarca, validarNomeMarca } from '../../domain/marcas-cadastro';
import { buscaComJanela, chaveDaJanela, JANELA_FECHADA, lerJanelaDaUrl, type JanelaUrl } from '../lib/janela-url';
import { LimparFiltros, useBuscaComEspera } from '../lib/lista';
import { acoesDaMarca, buscaDosFiltrosMarcas, FILTROS_MARCAS_PADRAO, filtrosMarcasLigados, FORM_MARCA_VAZIO, formDaMarca, formMarcaAlterado, lerFiltrosMarcas, marcasParaCsv, rascunhoDeDuplicarMarca, type FiltrosMarcas, type FormMarca } from '../lib/marcas';
import { useJanelaUrl } from '../lib/use-janela-url';

const BASE = '/catalogo';
const novoId = () => globalThis.crypto.randomUUID();

type Marca = MarcaListaSaida['marcas'][number];

function useFiltros(): [FiltrosMarcas, (p: Partial<FiltrosMarcas>) => void] {
  const [f, setF] = useState<FiltrosMarcas>(() => lerFiltrosMarcas(typeof window === 'undefined' ? '' : window.location.search));
  useEffect(() => {
    const voltar = () => setF(lerFiltrosMarcas(window.location.search));
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const mudar = useCallback((p: Partial<FiltrosMarcas>) => {
    setF((atual) => {
      const novo = { ...atual, ...p };
      // a janela aberta (?editar=, ?novo=) continua na URL quando a busca ou o filtro mudam
      const busca = buscaComJanela(buscaDosFiltrosMarcas(novo), lerJanelaDaUrl(window.location.search));
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${busca}`);
      return novo;
    });
  }, []);
  return [f, mudar];
}

const COLUNAS: ColunaDaTabela<Marca>[] = [
  {
    id: 'nome',
    titulo: 'Marca',
    celula: (m) => (
      <span className="flex min-w-0 items-center gap-2">
        <span>{m.nome}</span>
        {!m.ativo && <SeloSituacao selos={[{ tom: 'neutral', texto: 'Inativa' }]} />}
      </span>
    ),
    texto: (m) => m.nome,
  },
  { id: 'referencias', titulo: 'Referências', numero: true, largura: '130px', celula: (m) => m.referencias },
  { id: 'external', titulo: 'Código no ERP', prioridade: 2, largura: '180px', celula: (m) => m.external_id ?? '—', texto: (m) => m.external_id ?? '' },
];

export function MarcasPage() {
  const [filtros, mudar] = useFiltros();
  const [janela, irParaJanela] = useJanelaUrl();
  const qc = useQueryClient();
  const toast = useToast();
  const podeGerenciar = usePode('marca.gerenciar');
  const [aInativar, setAInativar] = useState<Marca | null>(null);
  const busca = useBuscaComEspera(filtros.q, (q) => mudar({ q }));
  const lista = useQuery({
    queryKey: ['catalogo', 'marcas', filtros.situacao, filtros.q],
    queryFn: async () => {
      const p = new URLSearchParams({ situacao: filtros.situacao });
      if (filtros.q.trim()) p.set('busca', filtros.q.trim());
      return MarcaListaSaidaSchema.parse(await api<unknown>(`${BASE}/marcas?${p.toString()}`)).marcas;
    },
  });
  const itens = lista.data ?? [];
  const idDaJanela = janela.tipo === 'editar' ? janela.id : janela.tipo === 'novo' ? janela.de : null;
  const achadaNaLista = idDaJanela === null || itens.some((m) => m.id === idDaJanela);
  // A marca de ?editar= ou ?novo=1&de= pode estar fora do filtro da lista (inativa, outra busca): busca a lista inteira.
  const completa = useQuery({
    queryKey: ['catalogo', 'marcas', 'todas', 'janela'],
    enabled: idDaJanela !== null && lista.isSuccess && !achadaNaLista,
    queryFn: async () => MarcaListaSaidaSchema.parse(await api<unknown>(`${BASE}/marcas?situacao=todas`)).marcas,
  });
  const origem = idDaJanela === null ? null : (itens.find((m) => m.id === idDaJanela) ?? completa.data?.find((m) => m.id === idDaJanela) ?? null);
  const origemResolvida = idDaJanela === null || origem !== null || (lista.isSuccess && !achadaNaLista && completa.isFetched);

  const depois = () => {
    void qc.invalidateQueries({ queryKey: ['catalogo', 'marcas'] });
    void qc.invalidateQueries({ queryKey: ['catalogo', 'marcas-concorrentes'] });
  };
  const situacao = useMutation({
    mutationFn: async (m: { id: string; ativo: boolean }) => api(`${BASE}/marcas/${m.id}`, { method: 'PUT', body: { ativo: m.ativo } }),
    onSuccess: (_r, v) => {
      setAInativar(null);
      depois();
      toast('success', v.ativo ? 'Marca reativada' : 'Marca inativada');
    },
    onError: (e) => {
      setAInativar(null);
      toast('danger', errorMessage(e));
    },
  });

  // Marca de ?editar= que não existe mais: fecha a janela e diz a ação seguinte.
  useEffect(() => {
    if (janela.tipo !== 'editar' || !origemResolvida || origem !== null) return;
    irParaJanela(JANELA_FECHADA);
    toast('danger', 'Não achei essa marca. Escolha outra na lista.');
  }, [janela, origemResolvida, origem, irParaJanela, toast]);

  const ligados = filtrosMarcasLigados(filtros);
  const marcaDaLinha = (m: Marca, qual: 'editar' | 'duplicar' | 'inativar' | 'reativar'): AcaoDoMenu => {
    switch (qual) {
      case 'editar':
        return { id: 'editar', rotulo: 'Editar', aoEscolher: () => irParaJanela({ tipo: 'editar', id: m.id }), testId: `marcas.editar.${m.id}` };
      case 'duplicar':
        return { id: 'duplicar', rotulo: 'Duplicar', aoEscolher: () => irParaJanela({ tipo: 'novo', de: m.id }), testId: `marcas.duplicar.${m.id}` };
      case 'inativar':
        return { id: 'inativar', rotulo: 'Inativar', perigo: true, aoEscolher: () => setAInativar(m), testId: `marcas.inativar.${m.id}` };
      case 'reativar':
        return { id: 'reativar', rotulo: 'Reativar', desligada: situacao.isPending, aoEscolher: () => situacao.mutate({ id: m.id, ativo: true }), testId: `marcas.reativar.${m.id}` };
    }
  };
  const acaoPrincipal = (m: Marca): AcaoDoMenu | null => {
    const a = acoesDaMarca(m, podeGerenciar).principal;
    return a ? marcaDaLinha(m, a) : null;
  };
  const acoesExtras = (m: Marca): AcaoDoMenu[] => acoesDaMarca(m, podeGerenciar).extras.map((a) => marcaDaLinha(m, a));

  const titulo = rotuloComContagem('Marcas concorrentes', itens.length);
  const avisoInativar = aInativar ? mensagemInativarMarca(aInativar.referencias) : null;

  return (
    <div className="flex w-full max-w-[1062px] flex-col gap-5" data-testid="marcas.tela">
      {lista.isError ? (
        <>
          <PageHeader title="Marcas concorrentes" />
          <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />
        </>
      ) : (
        <ListaCadastro<Marca>
          testId="marcas"
          titulo={titulo}
          busca={{ rotulo: 'Buscar marca', valor: busca.value, aoMudar: busca.aoMudar, testId: 'marcas.filtro-q' }}
          filtros={
            <>
              <SelectField label="Situação" value={filtros.situacao} onChange={(e) => mudar({ situacao: e.target.value as FiltrosMarcas['situacao'] })} data-testid="marcas.filtro-situacao">
                <option value="ativas">Ativas</option>
                <option value="inativas">Inativas</option>
                <option value="todas">Todas</option>
              </SelectField>
              <LimparFiltros ligado={ligados} onLimpar={() => mudar(FILTROS_MARCAS_PADRAO)} testId="marcas.limpar" />
            </>
          }
          carregando={lista.isPending}
          filtrado={ligados}
          vazio="Nenhuma marca cadastrada"
          vazioComFiltro="Nenhuma marca com esses filtros."
          tabela={{
            rotulo: 'Marcas concorrentes',
            testId: 'marcas.tabela',
            colunas: COLUNAS,
            linhas: itens,
            chave: (m) => m.id,
            acaoPrincipal,
            acoesExtras,
            resumo: (m) => `${m.referencias} ${m.referencias === 1 ? 'referência' : 'referências'}`,
            esmaecida: (m) => !m.ativo,
            aoAbrir: podeGerenciar ? (m) => irParaJanela({ tipo: 'editar', id: m.id }) : undefined,
          }}
          rodape={{
            acoes: [
              { id: 'csv', rotulo: 'Exportar CSV', desligada: itens.length === 0, aoEscolher: () => downloadBlob(new Blob([marcasParaCsv(itens)], { type: 'text/csv;charset=utf-8' }), 'marcas-concorrentes.csv'), testId: 'marcas.csv' },
              { id: 'atualizar', rotulo: 'Atualizar', desligada: lista.isFetching, aoEscolher: () => void lista.refetch(), testId: 'marcas.atualizar' },
            ],
            novo: podeGerenciar ? { aoClicar: () => irParaJanela({ tipo: 'novo', de: null }), testId: 'marcas.nova' } : undefined,
          }}
        />
      )}

      {janela.tipo !== 'fechada' && podeGerenciar && origemResolvida && (
        <JanelaMarca key={chaveDaJanela(janela)} janela={janela} origem={origem} fechar={() => irParaJanela(JANELA_FECHADA)} depois={depois} />
      )}

      <ConfirmarExclusao
        open={aInativar !== null}
        acao="Inativar"
        objeto="a marca"
        nome={aInativar?.nome ?? ''}
        motivo={avisoInativar}
        executando={situacao.isPending}
        aoConfirmar={() => aInativar && situacao.mutate({ id: aInativar.id, ativo: false })}
        onClose={() => setAInativar(null)}
        testId="marcas.inativar"
      />
    </div>
  );
}

/** A janela média de Marca: nova, editar ou Duplicar (RN-CAT-13: nome de 1 a 120, único no tenant; a API revalida). */
function JanelaMarca({ janela, origem, fechar, depois }: { janela: Exclude<JanelaUrl, { tipo: 'fechada' }>; origem: Marca | null; fechar: () => void; depois: () => void }) {
  const toast = useToast();
  const inicial: FormMarca = janela.tipo === 'editar' ? (origem ? formDaMarca(origem) : FORM_MARCA_VAZIO) : origem ? rascunhoDeDuplicarMarca(origem) : FORM_MARCA_VAZIO;
  const [form, setForm] = useState<FormMarca>(inicial);
  const [tentou, setTentou] = useState(false);
  const salvar = useMutation({
    mutationFn: async (m: FormMarca) => {
      const external_id = m.external_id.trim() === '' ? null : m.external_id.trim();
      if (m.id === null) return api(`${BASE}/marcas`, { method: 'POST', body: { id: novoId(), nome: m.nome.trim(), ...(external_id ? { external_id } : {}) } });
      return api(`${BASE}/marcas/${m.id}`, { method: 'PUT', body: { nome: m.nome.trim(), external_id } });
    },
    onSuccess: () => {
      depois();
      toast('success', textoDeSalvo('Marca', 'f'));
      fechar();
    },
  });
  const erroNome = tentou ? (() => { const v = validarNomeMarca(form.nome); return v.ok ? undefined : v.erro.mensagem; })() : undefined;
  const confirmarSalvar = () => {
    setTentou(true);
    if (validarNomeMarca(form.nome).ok) salvar.mutate(form);
  };
  return (
    <JanelaCadastro
      open
      tamanho="media"
      titulo={form.id ? 'Editar marca' : 'Nova marca'}
      aoSalvar={confirmarSalvar}
      onClose={fechar}
      alterado={formMarcaAlterado(inicial, form)}
      salvando={salvar.isPending}
      testId="marcas"
    >
      <div className="flex flex-col gap-4">
        {salvar.isError && <Notice tone="danger">{errorMessage(salvar.error)}</Notice>}
        <CampoFormulario rotulo="Nome" erro={erroNome}>
          <input className={CLASSE_CAMPO} value={form.nome} maxLength={120} aria-invalid={erroNome ? true : undefined} onChange={(e) => setForm({ ...form, nome: e.target.value })} data-testid="marcas.nome" />
        </CampoFormulario>
        <CampoFormulario rotulo="Código no ERP" opcional>
          <input className={CLASSE_CAMPO} value={form.external_id} maxLength={200} onChange={(e) => setForm({ ...form, external_id: e.target.value })} data-testid="marcas.external-id" />
        </CampoFormulario>
      </div>
    </JanelaCadastro>
  );
}
