'use client';

/**
 * Tabelas de preço no BKO (T-0089): aba "Preço da UN" (só o preço da unidade base; não existe preço de caixa, RN-VEN-15) e aba
 * "Escalonada" (faixas por quantidade, RN-VEN-23). Filtros na URL, CSV, tabela sem rolagem lateral. Padrão de cadastro do BKO (T-0213):
 * a lista com "Editar" e "Ações ▾" (Duplicar, Excluir) na linha, "+ Novo" e as ações da página no rodapé fixo, e a faixa numa
 * janela média (`?editar=<id>`, `?novo=1`, `?novo=1&de=<id>`). Só analista e admin (`tabela_preco.gerenciar`); a proteção real é
 * na API. Faixa que veio do ERP é só leitura (só Duplicar).
 */
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import { formatBRL } from '@macuxi/comum';
import { ordenarPorRotulo } from '@macuxi/comum/ordem';
import { Abas, Button, CampoFormulario, CLASSE_CAMPO, ConfirmarExclusao, ErrorBlock, JanelaCadastro, ListaCadastro, LoadingBlock, nomeLegivel, Notice, PageHeader, RodapeCadastro, SelectField, SeloSituacao, textoDeSalvo, useToast, type AcaoDoMenu, type ColunaDaTabela } from '@macuxi/ui/web';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { ListaTabelasPreco, PaginaEscalonada, PaginaPrecosTabela, RespostaBusca, type FaixaCadastrada, type PrecoUnidadeLinha } from '../../contracts';
import { LimparFiltros, useBuscaComEspera } from '../lib/lista';
import { buscaDosFiltrosTabelas, centavosDoTexto, faixaDoForm, faixasParaCsv, filtrosTabelasLigados, FORM_FAIXA_VAZIO, formatarQtdEmbalagem, formDaFaixa, lerFiltrosTabelas, precosParaCsv, seloDaFaixa, textoDosCentavos, textoVigencia, type AbaTabelas, type FiltrosTabelas, type FormFaixa } from '../lib/tabelas-preco';
import { acoesDaFaixa, formAlterado, formDuplicado, janelaDaUrl, nomeDaFaixa, tituloDaJanela } from '../lib/tabelas-preco-cadastro';

const BASE = '/catalogo';
const POR_PAGINA = 200;

function useFiltros(): [FiltrosTabelas, (p: Partial<FiltrosTabelas>) => void] {
  const [f, setF] = useState<FiltrosTabelas>(() => lerFiltrosTabelas(typeof window === 'undefined' ? '' : window.location.search));
  useEffect(() => {
    const voltar = () => setF(lerFiltrosTabelas(window.location.search));
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const mudar = useCallback((p: Partial<FiltrosTabelas>) => {
    setF((atual) => {
      const novo = { ...atual, ...p };
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${buscaDosFiltrosTabelas(novo)}`);
      return novo;
    });
  }, []);
  return [f, mudar];
}

type Tabelas = ListaTabelasPreco['items'];
type Mudar = (p: Partial<FiltrosTabelas>) => void;

const ABAS = [
  ['precos', 'Preços por unidade'],
  ['escalonada', 'Escalonada'],
] as const;

/** As abas da página, com a contagem na ativa (revisão do BKO §P6); o título e as ações ficam na `ListaCadastro` e no rodapé fixo. */
function AbasDaPagina({ filtros, mudar, total }: { filtros: FiltrosTabelas; mudar: Mudar; total?: number }) {
  return (
    <Abas<AbaTabelas>
      idBase="tabelas-preco"
      rotulo="Seções das tabelas de preço"
      abas={ABAS.map(([id, rotulo]) => ({ id, rotulo, contador: id === filtros.aba ? total : undefined, testid: `tabelas-preco.aba.${id}` }))}
      valor={filtros.aba}
      onChange={(aba) => mudar({ aba, editar: '', novo: false, de: '' })}
      testid="tabelas-preco.abas"
    />
  );
}

export function TabelasPrecoPage() {
  const [filtros, mudar] = useFiltros();
  const tabelas = useQuery({
    queryKey: ['catalogo', 'tabelas-preco', filtros.filial],
    queryFn: async () => ListaTabelasPreco.parse(await api<unknown>(`${BASE}/tabelas-preco${filtros.filial ? `?filial=${encodeURIComponent(filtros.filial)}` : ''}`)),
  });
  // Ordem alfabética (T-0223) das tabelas feita uma vez aqui (define a primeira e os seletores das duas abas repetem com ordem="recebida").
  const dados = tabelas.data;
  const tabelasOrdenadas = useMemo(() => ordenarPorRotulo(dados?.items ?? [], (t) => t.nome), [dados]);
  const tabelaId = filtros.tabela || tabelasOrdenadas[0]?.id || '';
  return (
    <div className="flex w-full flex-col gap-5" data-testid="tabelas-preco.tela">
      {!tabelas.data && (
        <>
          <PageHeader title="Tabelas de preço" />
          <AbasDaPagina filtros={filtros} mudar={mudar} />
        </>
      )}
      {tabelas.isError && <ErrorBlock message={errorMessage(tabelas.error)} onRetry={() => void tabelas.refetch()} />}
      {tabelas.isPending && <LoadingBlock label="Carregando as tabelas de preço…" />}
      {tabelas.data && filtros.aba === 'precos' && <PrecosUnidade filtros={filtros} mudar={mudar} tabelas={tabelasOrdenadas} filiais={tabelas.data.filiais} filialId={tabelas.data.filial_id} tabelaId={tabelaId} />}
      {tabelas.data && filtros.aba === 'escalonada' && <Escalonada filtros={filtros} mudar={mudar} tabelas={tabelasOrdenadas} />}
    </div>
  );
}

/** A busca com espera (300 ms) no formato do `ListaCadastro`. */
function buscaDaLista(busca: ReturnType<typeof useBuscaComEspera>, testId: string) {
  return { rotulo: 'Buscar produto ou código', valor: busca.value, aoMudar: (v: string) => busca.onChange({ target: { value: v } } as ChangeEvent<HTMLInputElement>), testId };
}

function BotaoCarregarMais({ tem, carregando, aoClicar }: { tem: boolean; carregando: boolean; aoClicar: () => void }) {
  if (!tem) return null;
  return (
    <div className="flex justify-center">
      <Button size="sm" onClick={aoClicar} disabled={carregando} data-testid="tabelas-preco.carregar-mais">
        {carregando ? 'Carregando…' : 'Carregar mais'}
      </Button>
    </div>
  );
}

function PrecosUnidade({ filtros, mudar, tabelas, filiais, filialId, tabelaId }: { filtros: FiltrosTabelas; mudar: Mudar; tabelas: Tabelas; filiais: ListaTabelasPreco['filiais']; filialId: string; tabelaId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const busca = useBuscaComEspera(filtros.q, (q) => mudar({ q }));
  const lista = useInfiniteQuery({
    queryKey: ['catalogo', 'precos-tabela', tabelaId, filialId, filtros.q],
    enabled: tabelaId !== '',
    queryFn: async ({ pageParam }) => PaginaPrecosTabela.parse(await api<unknown>(`${BASE}/tabelas-preco/${tabelaId}/precos?limit=${POR_PAGINA}&offset=${pageParam}&filial=${encodeURIComponent(filialId)}${filtros.q ? `&q=${encodeURIComponent(filtros.q)}` : ''}`)),
    initialPageParam: 0,
    getNextPageParam: (u) => u.next_offset ?? undefined,
  });
  const [editando, setEditando] = useState<PrecoUnidadeLinha | null>(null);
  const [precoTexto, setPrecoTexto] = useState('');
  const [erroPreco, setErroPreco] = useState<string | null>(null);

  const invalidarPrecos = () => {
    void qc.invalidateQueries({ queryKey: ['catalogo', 'precos-tabela', tabelaId, filialId] });
    void qc.invalidateQueries({ queryKey: ['catalogo', 'tabelas-preco'] });
  };

  const salvarPreco = useMutation({
    mutationFn: (dados: { produto_id: string; unidade: string; preco_cents: number }) =>
      api(`${BASE}/tabelas-preco/${tabelaId}/precos`, {
        method: 'PUT',
        body: { produto_id: dados.produto_id, filial_id: filialId, unidade: dados.unidade, preco_cents: dados.preco_cents },
      }),
    onSuccess: () => {
      invalidarPrecos();
      setEditando(null);
      toast('success', 'Preço salvo com sucesso.');
    },
  });

  const removerPrecoProprio = useMutation({
    mutationFn: (linha: PrecoUnidadeLinha) =>
      api(
        `${BASE}/tabelas-preco/${tabelaId}/precos?produto_id=${encodeURIComponent(linha.produto_id)}&unidade=${encodeURIComponent(linha.unidade)}&filial=${encodeURIComponent(filialId)}`,
        { method: 'DELETE' },
      ),
    onSuccess: () => {
      invalidarPrecos();
      toast('success', 'Preço da Caixa Master voltou ao cálculo automático.');
    },
    onError: (err) => toast('danger', errorMessage(err)),
  });

  function abrirEdicao(linha: PrecoUnidadeLinha) {
    setEditando(linha);
    setPrecoTexto(textoDosCentavos(linha.preco_cents));
    setErroPreco(null);
    salvarPreco.reset();
  }

  function confirmarPreco() {
    if (!editando) return;
    const cents = centavosDoTexto(precoTexto);
    if (cents === null || cents < 1) {
      setErroPreco('Informe o preço em reais com até 2 casas (ex.: 42,50).');
      return;
    }
    setErroPreco(null);
    salvarPreco.mutate({ produto_id: editando.produto_id, unidade: editando.unidade, preco_cents: cents });
  }

  const itens = useMemo(() => lista.data?.pages.flatMap((p) => p.items) ?? [], [lista.data]);
  const total = lista.data?.pages[0]?.total ?? 0;
  const ligados = filtrosTabelasLigados(filtros);
  const semTabelas = tabelas.length === 0;
  // Tabela Padrão Modelo 1 única (desktop e mobile com rolagem horizontal limpa, cabeçalho Azul Noite via @macuxi/ui, <MenuAcoes> na última coluna)
  // Colunas aprovadas (05/12/2026): Código | Produto | Unidade | Qtd. na Emb. | Preço unitário | Ações
  const colunas: ColunaDaTabela<PrecoUnidadeLinha>[] = [
    { id: 'codigo', titulo: 'Código', prioridade: 1, naoQuebra: true, largura: '120px', celula: (p) => p.sku, texto: (p) => p.sku },
    { id: 'produto', titulo: 'Produto', prioridade: 1, celula: (p) => nomeLegivel(p.nome), texto: (p) => p.nome },
    { id: 'unidade', titulo: 'Unidade', prioridade: 1, naoQuebra: true, largura: '110px', celula: (p) => p.unidade, texto: (p) => p.unidade },
    { id: 'qtd_emb', titulo: 'Qtd. na Emb.', prioridade: 1, numero: true, largura: '120px', celula: (p) => formatarQtdEmbalagem(p.quantidade_embalagem) },
    { id: 'preco', titulo: 'Preço unitário', prioridade: 1, numero: true, largura: '150px', celula: (p) => formatBRL(p.preco_cents) },
  ];
  const acoesDaLinha = (p: PrecoUnidadeLinha): AcaoDoMenu[] => {
    const listaAcoes: AcaoDoMenu[] = [
      {
        id: 'definir-preco',
        rotulo: p.eh_caixa_master && !p.tem_preco_proprio ? 'Definir preço próprio' : 'Editar preço',
        aoEscolher: () => abrirEdicao(p),
        testId: `tabelas-preco.acao.preco.${p.produto_id}.${p.unidade}`,
      },
    ];
    if (p.eh_caixa_master && p.tem_preco_proprio) {
      listaAcoes.push({
        id: 'voltar-automatico',
        rotulo: 'Voltar ao cálculo automático',
        aoEscolher: () => removerPrecoProprio.mutate(p),
        testId: `tabelas-preco.acao.auto.${p.produto_id}.${p.unidade}`,
      });
    }
    return listaAcoes;
  };
  const acoesDaPagina: AcaoDoMenu[] = [
    { id: 'csv', rotulo: 'Exportar CSV', desligada: itens.length === 0, aoEscolher: () => downloadBlob(new Blob([precosParaCsv(itens)], { type: 'text/csv;charset=utf-8' }), 'precos-por-unidade.csv'), testId: 'tabelas-preco.csv' },
    { id: 'atualizar', rotulo: 'Atualizar', desligada: lista.isFetching || tabelaId === '', aoEscolher: () => void lista.refetch() },
  ];
  return (
    <>
      <div className="w-full overflow-x-auto">
        <ListaCadastro
          testId="tabelas-preco"
          titulo="Tabelas de preço"
          topo={
            <>
              <AbasDaPagina filtros={filtros} mudar={mudar} total={semTabelas ? undefined : total} />
              {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
            </>
          }
          busca={semTabelas ? undefined : buscaDaLista(busca, 'tabelas-preco.q')}
          filtros={
            semTabelas ? undefined : (
              <>
                <SelectField label="Tabela" ordem="recebida" value={tabelaId} onChange={(e) => mudar({ tabela: e.target.value })} data-testid="tabelas-preco.tabela">
                  {tabelas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nome}
                    </option>
                  ))}
                </SelectField>
                <SelectField label="Filial" value={filialId} onChange={(e) => mudar({ filial: e.target.value })} data-testid="tabelas-preco.filial">
                  {filiais.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                      {f.padrao ? ' (padrão)' : ''}
                    </option>
                  ))}
                </SelectField>
                <LimparFiltros ligado={ligados} onLimpar={() => mudar({ q: '' })} testId="tabelas-preco.limpar" />
              </>
            )
          }
          tabela={{
            rotulo: 'Preços por produto e unidade',
            testId: 'tabelas-preco.precos',
            linhas: semTabelas ? [] : itens,
            chave: (p) => `${p.produto_id}:${p.unidade}`,
            colunas,
            acoes: acoesDaLinha,
          }}
          vazio={semTabelas ? 'Nenhuma tabela de preço cadastrada.' : 'Nenhum preço nesta tabela.'}
          vazioComFiltro="Nenhum preço com esses filtros."
          filtrado={ligados}
          carregando={!semTabelas && lista.isPending && tabelaId !== ''}
        />
      </div>
      <BotaoCarregarMais tem={!!lista.hasNextPage} carregando={lista.isFetchingNextPage} aoClicar={() => void lista.fetchNextPage()} />
      <RodapeCadastro acoes={acoesDaPagina} testId="tabelas-preco.rodape" />
      <JanelaCadastro
        open={editando !== null}
        titulo={editando?.eh_caixa_master && !editando.tem_preco_proprio ? 'Definir preço próprio' : 'Editar preço'}
        subtitulo={editando ? `${editando.sku} · ${nomeLegivel(editando.nome)} (${editando.unidade})` : undefined}
        tamanho="media"
        salvando={salvarPreco.isPending}
        aoSalvar={confirmarPreco}
        onClose={() => setEditando(null)}
        testId="tabelas-preco.janela-preco"
      >
        <div className="grid grid-cols-12 gap-4">
          {erroPreco && <div className="col-span-12"><Notice tone="danger">{erroPreco}</Notice></div>}
          {salvarPreco.isError && <div className="col-span-12"><Notice tone="danger">{errorMessage(salvarPreco.error)}</Notice></div>}
          <div className="col-span-12 sm:col-span-4">
            <CampoFormulario rotulo="Unidade">
              <input className={CLASSE_CAMPO} value={editando?.unidade ?? ''} readOnly disabled />
            </CampoFormulario>
          </div>
          <div className="col-span-12 sm:col-span-4">
            <CampoFormulario rotulo="Qtd. na Emb.">
              <input className={CLASSE_CAMPO} value={editando ? formatarQtdEmbalagem(editando.quantidade_embalagem) : ''} readOnly disabled />
            </CampoFormulario>
          </div>
          <div className="col-span-12 sm:col-span-4">
            <CampoFormulario rotulo="Preço unitário (R$)">
              <input
                className={CLASSE_CAMPO}
                inputMode="decimal"
                placeholder="Ex.: 42,50"
                value={precoTexto}
                onChange={(e) => setPrecoTexto(e.target.value)}
                data-testid="tabelas-preco.preco-valor"
              />
            </CampoFormulario>
          </div>
        </div>
      </JanelaCadastro>
    </>
  );
}

function Escalonada({ filtros, mudar, tabelas }: { filtros: FiltrosTabelas; mudar: Mudar; tabelas: Tabelas }) {
  const qc = useQueryClient();
  const toast = useToast();
  const busca = useBuscaComEspera(filtros.q, (q) => mudar({ q }));
  const lista = useInfiniteQuery({
    queryKey: ['catalogo', 'escalonada', filtros.tabela, filtros.q, filtros.vigente],
    queryFn: async ({ pageParam }) => {
      const p = new URLSearchParams({ limit: String(POR_PAGINA), offset: String(pageParam) });
      if (filtros.tabela) p.set('tabela_preco_id', filtros.tabela);
      if (filtros.q) p.set('q', filtros.q);
      if (filtros.vigente) p.set('vigente', 'true');
      return PaginaEscalonada.parse(await api<unknown>(`${BASE}/escalonada?${p.toString()}`));
    },
    initialPageParam: 0,
    getNextPageParam: (u) => u.next_offset ?? undefined,
  });
  const itens = useMemo(() => lista.data?.pages.flatMap((p) => p.items) ?? [], [lista.data]);
  const total = lista.data?.pages[0]?.total ?? 0;
  const ligados = filtrosTabelasLigados(filtros);

  // A janela vem da URL (`?editar=<id>`, `?novo=1`, `?novo=1&de=<id>`); o formulário é preparado quando ela muda.
  const janela = janelaDaUrl(filtros, itens, !lista.isPending);
  const chaveDaJanela = janela.tipo === 'novo' ? 'novo' : janela.tipo === 'editar' || janela.tipo === 'duplicar' ? `${janela.tipo}:${janela.faixa.id}` : '';
  const [preparada, setPreparada] = useState('');
  const [form, setForm] = useState<FormFaixa>(FORM_FAIXA_VAZIO);
  const [inicial, setInicial] = useState<FormFaixa>(FORM_FAIXA_VAZIO);
  const [produtoRotulo, setProdutoRotulo] = useState('');
  const [id, setId] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);
  const [buscaProduto, setBuscaProduto] = useState('');
  const aberta = chaveDaJanela !== '' && preparada === chaveDaJanela;
  const fecharJanela = useCallback(() => mudar({ editar: '', novo: false, de: '' }), [mudar]);

  useEffect(() => {
    if (janela.tipo === 'aviso') {
      toast('warning', janela.texto);
      fecharJanela();
      return;
    }
    if (chaveDaJanela === '') {
      setPreparada('');
      return;
    }
    const faixa = janela.tipo === 'editar' || janela.tipo === 'duplicar' ? janela.faixa : null;
    const f = !faixa ? FORM_FAIXA_VAZIO : janela.tipo === 'duplicar' ? formDuplicado(faixa) : formDaFaixa(faixa);
    setForm(f);
    setInicial(f);
    setProdutoRotulo(faixa ? `${faixa.sku} · ${faixa.nome}` : '');
    setBuscaProduto('');
    setId(janela.tipo === 'editar' ? janela.faixa.id : crypto.randomUUID());
    setErro(null);
    salvar.reset();
    setPreparada(chaveDaJanela);
    // Só a troca de janela prepara o formulário; a lista que recarrega por baixo não apaga o que foi digitado.
  }, [chaveDaJanela, janela.tipo === 'aviso' ? janela.texto : '']);

  const achados = useQuery({
    queryKey: ['catalogo', 'escalonada-produto', buscaProduto],
    enabled: aberta && buscaProduto.trim().length >= 2,
    queryFn: async () => RespostaBusca.parse(await api<unknown>(`${BASE}/busca?q=${encodeURIComponent(buscaProduto.trim())}&mode=basica&limit=8`)).items,
  });
  const invalidar = () => void qc.invalidateQueries({ queryKey: ['catalogo', 'escalonada'] });
  const salvar = useMutation({
    mutationFn: (corpo: unknown) => api(`${BASE}/escalonada/${id}`, { method: 'PUT', body: corpo }),
    onSuccess: () => {
      invalidar();
      fecharJanela();
      toast('success', textoDeSalvo('Faixa', 'f'));
    },
  });
  const [aExcluir, setAExcluir] = useState<FaixaCadastrada | null>(null);
  const excluir = useMutation({
    mutationFn: (f: FaixaCadastrada) => api(`${BASE}/escalonada/${f.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidar();
      setAExcluir(null);
      toast('success', 'Faixa excluída');
    },
    onError: (e) => {
      setAExcluir(null);
      toast('danger', errorMessage(e));
    },
  });

  const colunas: ColunaDaTabela<FaixaCadastrada>[] = [
    { id: 'produto', titulo: 'Produto', celula: (f) => nomeLegivel(f.nome), texto: (f) => f.nome },
    { id: 'codigo', titulo: 'Código', prioridade: 2, largura: '100px', celula: (f) => f.sku, texto: (f) => f.sku },
    { id: 'qtd', titulo: 'Qtd. mínima', prioridade: 2, numero: true, largura: '100px', celula: (f) => `${f.quantidade_minima} ${f.medida ?? 'UN'}` },
    { id: 'preco', titulo: 'Preço da unidade', prioridade: 2, numero: true, largura: '120px', celula: (f) => formatBRL(f.preco_unidade_cents) },
    { id: 'tabela', titulo: 'Tabela', prioridade: 3, largura: '120px', celula: (f) => f.tabela_preco_nome ?? 'Todas', texto: (f) => f.tabela_preco_nome ?? 'Todas' },
    { id: 'vigencia', titulo: 'Vigência', prioridade: 3, largura: '160px', celula: (f) => textoVigencia(f.vigencia_inicio, f.vigencia_fim) },
    { id: 'situacao', titulo: 'Situação', prioridade: 2, largura: '150px', celula: (f) => <SeloSituacao selos={[seloDaFaixa(f)]} /> },
  ];
  const abrirNovo = () => mudar({ novo: true, editar: '', de: '' });
  const escolherAcao = (f: FaixaCadastrada, acao: 'duplicar' | 'excluir') => (acao === 'duplicar' ? mudar({ novo: true, de: f.id, editar: '' }) : setAExcluir(f));
  const produtoDaFaixa = form.produto_id !== '';
  const salvarFaixa = () => {
    const r = faixaDoForm(form);
    setErro(r.ok ? null : r.erro);
    if (r.ok) salvar.mutate(r.valor);
  };
  const erroTopo = erro ?? (salvar.isError ? errorMessage(salvar.error) : null);
  const acoesDaPagina: AcaoDoMenu[] = [
    { id: 'csv', rotulo: 'Exportar CSV', desligada: itens.length === 0, aoEscolher: () => downloadBlob(new Blob([faixasParaCsv(itens)], { type: 'text/csv;charset=utf-8' }), 'tabela-escalonada.csv'), testId: 'escalonada.csv' },
    { id: 'atualizar', rotulo: 'Atualizar', desligada: lista.isFetching, aoEscolher: () => void lista.refetch() },
  ];

  return (
    <>
      <ListaCadastro
        testId="escalonada"
        titulo="Tabelas de preço"
        topo={
          <>
            <AbasDaPagina filtros={filtros} mudar={mudar} total={total} />
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={buscaDaLista(busca, 'escalonada.filtro-q')}
        filtros={
          <>
            <SelectField label="Tabela" ordem="recebida" value={filtros.tabela} onChange={(e) => mudar({ tabela: e.target.value })} data-testid="escalonada.filtro-tabela">
              <option value="">Todas</option>
              {tabelas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </SelectField>
            <SelectField label="Vigência" value={filtros.vigente ? 'hoje' : ''} onChange={(e) => mudar({ vigente: e.target.value === 'hoje' })} data-testid="escalonada.filtro-vigente">
              <option value="">Todas</option>
              <option value="hoje">Vigentes hoje</option>
            </SelectField>
            <LimparFiltros ligado={ligados} onLimpar={() => mudar({ q: '', tabela: '', vigente: false })} testId="escalonada.limpar" />
          </>
        }
        tabela={{
          rotulo: 'Faixas de preço por quantidade',
          testId: 'escalonada.tabela-faixas',
          linhas: itens,
          chave: (f) => f.id,
          colunas,
          esmaecida: (f) => !f.ativo,
          resumo: (f) => (
            <span className="flex flex-wrap items-center gap-2">
              {f.quantidade_minima} {f.medida ?? 'UN'} · {formatBRL(f.preco_unidade_cents)}
              <SeloSituacao selos={[seloDaFaixa(f)]} />
            </span>
          ),
          acaoPrincipal: (f) => (acoesDaFaixa(f).principal ? { id: 'editar', rotulo: 'Editar', aoEscolher: () => mudar({ editar: f.id, novo: false, de: '' }), testId: `escalonada.editar.${f.id}` } : null),
          acoesExtras: (f) =>
            acoesDaFaixa(f).extras.map((a) => ({ id: a.id, rotulo: a.rotulo, perigo: a.perigo, aoEscolher: () => escolherAcao(f, a.id), testId: `escalonada.${a.id}.${f.id}` })),
        }}
        vazio="Nenhuma faixa cadastrada."
        vazioComFiltro="Nenhuma faixa com esses filtros."
        filtrado={ligados}
        carregando={lista.isPending}
      />
      <BotaoCarregarMais tem={!!lista.hasNextPage} carregando={lista.isFetchingNextPage} aoClicar={() => void lista.fetchNextPage()} />
      <RodapeCadastro acoes={acoesDaPagina} novo={{ aoClicar: abrirNovo, testId: 'escalonada.nova' }} testId="escalonada.rodape" />

      <JanelaCadastro
        testId="escalonada.janela"
        open={aberta}
        titulo={tituloDaJanela(janela.tipo === 'editar' || janela.tipo === 'duplicar' ? janela.tipo : 'novo')}
        tamanho="media"
        alterado={formAlterado(form, inicial)}
        salvando={salvar.isPending}
        aoSalvar={salvarFaixa}
        onClose={fecharJanela}
      >
        <div className="flex flex-col gap-4" data-testid="escalonada.form">
          {erroTopo && <Notice tone="danger">{erroTopo}</Notice>}
          <CampoFormulario rotulo="Produto">
            {produtoDaFaixa ? (
              <span className="flex min-h-[42px] items-center gap-2 text-[15px] font-normal text-ink" data-testid="escalonada.produto">
                {produtoRotulo}
                <Button size="sm" variant="link" onClick={() => setForm({ ...form, produto_id: '' })}>
                  Trocar
                </Button>
              </span>
            ) : (
              <>
                <input className={CLASSE_CAMPO} placeholder="Nome ou código (2+ letras)" value={buscaProduto} onChange={(e) => setBuscaProduto(e.target.value)} data-testid="escalonada.busca" />
                {achados.data && achados.data.length > 0 && (
                  <ul className="m-0 flex list-none flex-col rounded-[10px] border border-field bg-surface p-0 text-[13px] font-normal text-ink">
                    {achados.data.map((p) => (
                      <li key={p.id}>
                        <Button
                          size="sm"
                          variant="link"
                          onClick={() => {
                            setForm({ ...form, produto_id: p.id });
                            setProdutoRotulo(`${p.erp_code} · ${p.description}`);
                          }}>
                          {p.erp_code} · {p.description}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {achados.data && achados.data.length === 0 && <span className="text-[12px] font-normal text-ink-2">Nenhum produto achado.</span>}
              </>
            )}
          </CampoFormulario>
          <div className="grid grid-cols-2 gap-4">
            <CampoFormulario rotulo="Quantidade mínima">
              <input className={CLASSE_CAMPO} inputMode="numeric" value={form.quantidade_minima} onChange={(e) => setForm({ ...form, quantidade_minima: e.target.value })} data-testid="escalonada.quantidade" />
            </CampoFormulario>
            <CampoFormulario rotulo="Medida" opcional>
              <input className={CLASSE_CAMPO} placeholder="UN" value={form.medida} maxLength={4} onChange={(e) => setForm({ ...form, medida: e.target.value })} data-testid="escalonada.medida" />
            </CampoFormulario>
          </div>
          <CampoFormulario rotulo="Preço da unidade (R$)">
            <input className={CLASSE_CAMPO} inputMode="decimal" value={form.preco} onChange={(e) => setForm({ ...form, preco: e.target.value })} data-testid="escalonada.preco" />
          </CampoFormulario>
          <div className="grid grid-cols-2 gap-4">
            <CampoFormulario rotulo="Início">
              <input className={CLASSE_CAMPO} type="date" value={form.vigencia_inicio} onChange={(e) => setForm({ ...form, vigencia_inicio: e.target.value })} data-testid="escalonada.inicio" />
            </CampoFormulario>
            <CampoFormulario rotulo="Fim" opcional>
              <input className={CLASSE_CAMPO} type="date" value={form.vigencia_fim} onChange={(e) => setForm({ ...form, vigencia_fim: e.target.value })} data-testid="escalonada.fim" />
            </CampoFormulario>
          </div>
          <CampoFormulario rotulo="Tabela">
            <select className={CLASSE_CAMPO} value={form.tabela_preco_id} onChange={(e) => setForm({ ...form, tabela_preco_id: e.target.value })} data-testid="escalonada.tabela">
              <option value="">Todas as tabelas</option>
              {tabelas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </select>
          </CampoFormulario>
          <label className="inline-flex min-h-[42px] items-center gap-2 text-[15px] font-semibold">
            <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Ativa
          </label>
        </div>
      </JanelaCadastro>

      <ConfirmarExclusao
        testId="escalonada.excluir"
        open={aExcluir !== null}
        acao="Excluir"
        objeto="a faixa"
        nome={aExcluir ? nomeDaFaixa(aExcluir) : ''}
        executando={excluir.isPending}
        aoConfirmar={() => aExcluir && excluir.mutate(aExcluir)}
        onClose={() => setAExcluir(null)}
      />
    </>
  );
}
