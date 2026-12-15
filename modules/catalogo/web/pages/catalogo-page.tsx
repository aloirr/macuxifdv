'use client';

/**
 * Catálogo no BKO (RF-CAT-07, T-0052; padrão de cadastro T-0213): produtos (busca, hierarquia, destaque e a janela do produto),
 * sinônimos do tenant e termos buscados sem resultado. Filtros na URL, CSV da tabela e permissões refletidas na tela (RN-CAT-04:
 * conteúdo, sinônimos, destaques e termos só analista e admin) — a proteção real é na API. A lista tem "Editar" e as ações extras
 * na linha e o rodapé fixo com as ações da página; o produto nasce no ERP, então não há "+ Novo" nos Produtos. O produto abre numa
 * janela grande com abas (Ficha, Aplicação, Referências, Oferece junto) pela URL `?editar=<id>`; o grupo de sinônimos, numa janela
 * média (`?editar=<id>`, `?novo=1`).
 */
import { useParametros, usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import { Abas, Button, CampoBusca, CampoFormulario, CLASSE_CAMPO, CLASSE_CAMPO_BASE, ConfirmarExclusao, DEFAULT_TZ, ErrorBlock, EstadoVazio, FilterBar, formatDateTime, JanelaCadastro, ListaCadastro, LoadingBlock, nomeLegivel, Notice, PageHeader, PainelAba, RodapeCadastro, rotuloComContagem, SelectField, SeloSituacao, TabelaDados, textoDeSalvo, useToast, type AcaoDoMenu, type ColunaDaTabela } from '@macuxi/ui/web';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { FichaProduto, ListaMarcasConcorrentes, RespostaHierarquia, ListaSinonimos, ListaTermosSemResultado, PaginaVitrine, type ItemVitrine, type Sinonimo } from '../../contracts';
import { SecaoFotos, type SecaoDeFotos } from './galeria-produto';
import { useAcoesExportacao, useDadosExportacao } from '../exportacao/exportacao-catalogo';
import { linhasEstoquePorFilial } from '../lib/estoque-filial';
import { caminhoDoProduto, escopoDoNivel } from '../exportacao/layout';
import { chaveDeTermo } from '../../domain/texto';
import { LIMITES_CADASTRO_CATALOGO } from '../../domain/cadastro-catalogo';
import { validarNomeMarca } from '../../domain/marcas-cadastro';
import { parametrosDoTenant } from '../../domain/parametros';
import { buscaComJanela, chaveDaJanela, JANELA_FECHADA, lerJanelaDaUrl } from '../lib/janela-url';
import { abasDoProduto, acoesDoProduto, acoesDoSinonimo, formAlterado, janelaProdutoAlterada, retratoDoForm, ROTULO_DO_PRODUTO, type AbaProduto, type AcaoDoProduto } from '../lib/janela-produto';
import { LimparFiltros, useBuscaComEspera } from '../lib/lista';
import { useJanelaUrl } from '../lib/use-janela-url';
import { acaoTecladoOfereceJunto, adicionarOfereceJunto, atualizarReferencia, anuncioOfereceJunto, combinarMarcasConcorrentes, listaOfereceJunto, moverOfereceJunto, removerOfereceJunto, selecionarMarcaEmReferencia, sugestoesOfereceJunto, buscaDosFiltros, cadastroCatalogoDoForm, conteudoDoForm, contadorAplicacao, formCadastroDaFicha, formDaFicha, formDoSinonimo, lerFiltrosBko, mapaIdsPorCodigo, nomesDoOfereceJunto, produtosParaCsv, sinonimoDoForm, type AbaBko, type FiltrosBko, type FormCadastroCatalogo, type FormConteudo, type FormSinonimo } from '../lib/formularios';

const POR_PAGINA = 100;
const CATALOGO_AMPLIADO = { catalogo_ampliado: 1 } as const;
const BASE = '/catalogo';
const CAMPO_TEXTO = `${CLASSE_CAMPO_BASE} w-full p-2.5 aria-[invalid=true]:border-danger`;
const ID_ABAS_PRODUTO = 'catalogo-produto';
const novoId = () => globalThis.crypto.randomUUID();

function useFiltros(): [FiltrosBko, (p: Partial<FiltrosBko>) => void] {
  const [f, setF] = useState<FiltrosBko>(() => lerFiltrosBko(typeof window === 'undefined' ? '' : window.location.search));
  useEffect(() => {
    const voltar = () => setF(lerFiltrosBko(window.location.search));
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const mudar = useCallback((p: Partial<FiltrosBko>) => {
    setF((atual) => {
      const novo = { ...atual, ...p };
      // a janela aberta (?editar=, ?novo=) continua na URL quando a busca muda; trocar de aba fecha a janela
      const janela = novo.aba === atual.aba ? lerJanelaDaUrl(window.location.search) : JANELA_FECHADA;
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${buscaComJanela(buscaDosFiltros(novo), janela)}`);
      return novo;
    });
  }, []);
  return [f, mudar];
}

type Mudar = (p: Partial<FiltrosBko>) => void;
type AbaDaPagina = { id: AbaBko; rotulo: string };

/** As abas da página (o rótulo da aba aberta leva a contagem, §P6). */
function AbasDaPagina({ aba, abas, mudar, total, haMais }: { aba: AbaBko; abas: AbaDaPagina[]; mudar: Mudar; total?: number; haMais?: boolean }) {
  return (
    <Abas
      idBase="catalogo-secao"
      rotulo="Seções do catálogo"
      testid="catalogo.abas"
      valor={aba}
      onChange={(id) => mudar({ aba: id })}
      abas={abas.map((a) => ({ id: a.id, rotulo: a.id === aba && total !== undefined ? rotuloComContagem(a.rotulo, total, haMais) : a.rotulo, testid: `catalogo.aba.${a.id}` }))}
    />
  );
}

/** Lista que não carregou: título, abas e o erro com "Tentar de novo" (sem tabela vazia embaixo, que diria que não há registro). */
function ListaComErro({ abas, mensagem, aoTentar }: { abas: ReactNode; mensagem: string; aoTentar: () => void }) {
  return (
    <>
      <PageHeader title="Catálogo" />
      {abas}
      <ErrorBlock message={mensagem} onRetry={aoTentar} />
    </>
  );
}

export function CatalogoPage() {
  const [filtros, mudar] = useFiltros();
  const podeConteudo = usePode('produto.enriquecer');
  const podeSinonimos = usePode('sinonimo.gerenciar');
  const podeTermos = usePode('busca.ver_sem_resultado');
  const todas: { id: AbaBko; rotulo: string; visivel: boolean }[] = [
    { id: 'produtos', rotulo: 'Produtos', visivel: true },
    { id: 'sinonimos', rotulo: 'Sinônimos', visivel: podeSinonimos },
    { id: 'sem-resultado', rotulo: 'Buscas sem resultado', visivel: podeTermos },
  ];
  const abas = todas.filter((a) => a.visivel);
  const aba = abas.find((a) => a.id === filtros.aba)?.id ?? 'produtos';

  return (
    <div className="flex w-full flex-col gap-5" data-testid="catalogo.tela">
      {aba === 'produtos' && <Produtos filtros={filtros} mudar={mudar} podeConteudo={podeConteudo} abas={abas} />}
      {aba === 'sinonimos' && <Sinonimos mudar={mudar} abas={abas} />}
      {aba === 'sem-resultado' && <SemResultado mudar={mudar} abas={abas} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
/** Trilha da hierarquia: "Catálogo › Sistema › Grupo"; o lugar atual e o nível pulado (item único) não são clicáveis. */
function TrilhaHierarquia({ h, abrir }: { h: RespostaHierarquia; abrir: (no: string) => void }) {
  if (h.trilha.length === 0) return null;
  return (
    <nav aria-label="Caminho no catálogo" className="flex flex-wrap items-center gap-1 text-[13px]" data-testid="catalogo.trilha">
      {h.raiz_tocavel ? (
        <Button size="sm" variant="link" onClick={() => abrir('')} data-testid="catalogo.trilha.inicio">
          Catálogo
        </Button>
      ) : (
        <span className="text-ink-2">Catálogo</span>
      )}
      {h.trilha.map((n, i) => {
        const atual = i === h.trilha.length - 1;
        return (
          <span key={n.id} className="inline-flex items-center gap-1">
            <span aria-hidden="true">›</span>
            {n.tocavel ? (
              <Button size="sm" variant="link" onClick={() => abrir(n.id)} data-testid={`catalogo.trilha.${n.codigo}`}>
                {n.nome}
              </Button>
            ) : (
              <span aria-current={atual ? 'page' : undefined} className={atual ? 'font-semibold text-ink' : 'text-ink-2'}>
                {n.nome}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/** Página inicial do Catálogo no BKO (RF-CAT-09): o nível atual com a contagem de produtos ativos; clicar desce um nível. */
function HierarquiaNiveis({ hierarquia, abrir }: { hierarquia: RespostaHierarquia; abrir: (no: string) => void }) {
  if (hierarquia.tipo !== 'niveis') return null;
  const colunas: ColunaDaTabela<(typeof hierarquia.niveis)[number]>[] = [
    { id: 'nome', titulo: hierarquia.rotulo_plural, celula: (n) => n.nome, texto: (n) => n.nome },
    { id: 'total', titulo: 'Produtos ativos', numero: true, largura: '150px', celula: (n) => n.total.toLocaleString('pt-BR') },
  ];
  return (
    <div className="flex flex-col gap-2" data-testid="catalogo.hierarquia">
      <TrilhaHierarquia h={hierarquia} abrir={abrir} />
      <TabelaDados
        rotulo={hierarquia.rotulo_plural}
        testId="catalogo.hierarquia.tabela"
        linhas={hierarquia.niveis}
        chave={(n) => n.id}
        colunas={colunas}
        aoAbrir={(n) => abrir(n.id)}
        acaoPrincipal={(n) => ({ id: 'abrir', rotulo: 'Abrir', aoEscolher: () => abrir(n.id) })}
        linhaTestId={(n) => `catalogo.nivel.${n.codigo}`}
        vazio={<EstadoVazio testId="catalogo.hierarquia.vazio" titulo="Nenhum produto no catálogo." />}
      />
    </div>
  );
}

function Produtos({ filtros, mudar, podeConteudo, abas }: { filtros: FiltrosBko; mudar: Mudar; podeConteudo: boolean; abas: AbaDaPagina[] }) {
  const autenticado = useSession().status === 'authenticated';
  const podeDestaque = usePode('destaque.gerenciar');
  const qc = useQueryClient();
  const toast = useToast();
  const [janela, irParaJanela] = useJanelaUrl();
  const busca = useBuscaComEspera(filtros.q, (q) => mudar({ q }));
  // RF-CAT-09: a página abre pela hierarquia (mesma regra do app); a tabela de produtos aparece ao chegar neles, sem hierarquia ou na busca
  const hier = useQuery({
    queryKey: ['catalogo', 'hierarquia', filtros.no],
    queryFn: async ({ signal }) => RespostaHierarquia.parse(await api<unknown>(`${BASE}/hierarquia`, { query: filtros.no ? { no: filtros.no } : {}, signal })),
    enabled: autenticado,
  });
  const h = hier.data;
  const mostrarTabela = filtros.q !== '' || (h !== undefined && h.tipo === 'produtos');
  const noDaLista = h?.tipo === 'produtos' ? h.no : null;
  const lista = useInfiniteQuery({
    queryKey: ['catalogo', 'produtos', noDaLista],
    queryFn: async ({ pageParam, signal }) => PaginaVitrine.parse(await api<unknown>(`${BASE}/produtos`, { query: { limit: POR_PAGINA, offset: pageParam, ...(noDaLista ? { no: noDaLista } : {}) }, signal })),
    initialPageParam: 0,
    getNextPageParam: (u) => u.next_offset ?? undefined,
    enabled: autenticado && mostrarTabela,
  });
  const destaque = useMutation({
    mutationFn: (v: { id: string; is_campaign: boolean }) => api(`${BASE}/produtos/${v.id}/destaque`, { method: 'PUT', body: { is_campaign: v.is_campaign } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['catalogo', 'produtos'] }),
    onError: (e) => toast('danger', errorMessage(e)),
  });
  // a exportação segue o nível aberto (nos produtos e nos níveis); a busca ganha a coluna "Caminho" (só para quem pode exportar, que já lê o cadastro)
  const { dados: cadastro } = useDadosExportacao();
  const escopo = useMemo(() => escopoDoNivel(h), [h]);
  const exportacao = useAcoesExportacao(filtros.q === '' ? escopo : {});
  const caminhos = useMemo(() => new Map((cadastro.data?.produtos ?? []).map((p) => [p.id, caminhoDoProduto(p.hierarquia)])), [cadastro.data]);
  const mostrarCaminho = filtros.q !== '' && caminhos.size > 0;
  const todos = useMemo(() => lista.data?.pages.flatMap((p) => p.items) ?? [], [lista.data]);
  const visiveis = useMemo(() => {
    const k = chaveDeTermo(filtros.q);
    if (!k) return todos;
    return todos.filter((i) => chaveDeTermo(`${i.erp_code} ${i.description} ${i.brand} ${i.line} ${i.ean ?? ''}`).includes(k));
  }, [todos, filtros.q]);

  const total = mostrarTabela ? (lista.data ? visiveis.length : undefined) : h?.tipo === 'niveis' ? h.total_produtos : undefined;
  const haMais = mostrarTabela && !!lista.hasNextPage;
  const colunas: ColunaDaTabela<ItemVitrine>[] = [
    { id: 'produto', titulo: 'Produto', celula: (i) => (
        <span className="flex min-w-0 items-center gap-2">
          <span>{nomeLegivel(i.description)}</span>
          {i.is_campaign && (
            <span className="shrink-0">
              <SeloSituacao selos={[{ tom: 'pending', texto: 'Destaque' }]} />
            </span>
          )}
        </span>
      ), texto: (i) => i.description },
    { id: 'codigo', titulo: 'Código', prioridade: 2, largura: '120px', naoQuebra: true, celula: (i) => <span className="font-mono">{i.erp_code}</span>, texto: (i) => i.erp_code },
    { id: 'marca', titulo: 'Marca', prioridade: 2, celula: (i) => i.brand || '—', texto: (i) => i.brand },
    { id: 'categoria', titulo: 'Categoria', prioridade: 3, celula: (i) => i.line || '—', texto: (i) => i.line },
    ...(mostrarCaminho ? [{ id: 'caminho', titulo: 'Caminho', prioridade: 3 as const, celula: (i: ItemVitrine) => <span data-testid={`catalogo.caminho.${i.erp_code}`}>{caminhos.get(i.id) ?? '—'}</span>, texto: (i: ItemVitrine) => caminhos.get(i.id) ?? '' }] : []),
  ];
  const abrirProduto = (i: ItemVitrine) => irParaJanela({ tipo: 'editar', id: i.id });
  const acaoDoProduto = (i: ItemVitrine, qual: AcaoDoProduto): AcaoDoMenu => {
    if (qual === 'destacar' || qual === 'tirar-destaque')
      return { id: qual, rotulo: ROTULO_DO_PRODUTO[qual], desligada: destaque.isPending, aoEscolher: () => destaque.mutate({ id: i.id, is_campaign: qual === 'destacar' }), testId: `catalogo.destaque.${i.erp_code}` };
    return { id: qual, rotulo: ROTULO_DO_PRODUTO[qual], aoEscolher: () => abrirProduto(i), testId: `catalogo.editar.${i.erp_code}` };
  };
  const permissoes = { podeConteudo, podeDestaque };
  const acaoPrincipal = (i: ItemVitrine): AcaoDoMenu => acaoDoProduto(i, acoesDoProduto(i, permissoes).principal);
  const acoesExtras = (i: ItemVitrine): AcaoDoMenu[] => acoesDoProduto(i, permissoes).extras.map((a) => acaoDoProduto(i, a));
  const acoesPagina: AcaoDoMenu[] = [
    ...(mostrarTabela ? [{ id: 'csv', rotulo: 'Exportar CSV', desligada: visiveis.length === 0, aoEscolher: () => downloadBlob(new Blob([produtosParaCsv(visiveis)], { type: 'text/csv;charset=utf-8' }), 'catalogo-produtos.csv'), testId: 'catalogo.csv' }] : []),
    ...exportacao.acoes,
    { id: 'atualizar', rotulo: 'Atualizar', desligada: hier.isFetching || lista.isFetching, aoEscolher: () => void qc.invalidateQueries({ queryKey: ['catalogo'] }), testId: 'catalogo.atualizar' },
  ];

  return (
    <>
      <PageHeader title="Catálogo" />
      <AbasDaPagina aba="produtos" abas={abas} mudar={mudar} total={total} haMais={haMais} />
      <FilterBar>
        <CampoBusca rotulo="Buscar produto, código ou EAN" value={busca.value} onChange={busca.onChange} onKeyDown={busca.onKeyDown} data-testid="catalogo.busca" />
        <LimparFiltros ligado={filtros.q !== ''} onLimpar={() => mudar({ q: '' })} testId="catalogo.limpar" />
      </FilterBar>
      {hier.isError && filtros.q === '' && <ErrorBlock message={errorMessage(hier.error)} onRetry={() => void hier.refetch()} />}
      {!mostrarTabela && (
        <>
          {hier.isPending && <LoadingBlock label="Carregando o catálogo…" />}
          {h && <HierarquiaNiveis hierarquia={h} abrir={(no) => mudar({ no })} />}
        </>
      )}
      {mostrarTabela && h && h.tipo === 'produtos' && filtros.q === '' && <TrilhaHierarquia h={h} abrir={(no) => mudar({ no })} />}
      {mostrarTabela && lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
      {mostrarTabela && lista.isPending && <LoadingBlock label="Carregando os produtos…" />}
      {mostrarTabela && lista.data && (
        <TabelaDados
          rotulo="Produtos"
          testId="catalogo.tabela"
          linhas={visiveis}
          chave={(i) => i.id}
          colunas={colunas}
          aoAbrir={abrirProduto}
          acaoPrincipal={acaoPrincipal}
          acoesExtras={acoesExtras}
          resumo={(i) => <span className="font-mono">{i.erp_code}</span>}
          linhaTestId={(i) => `catalogo.linha.${i.erp_code}`}
          vazio={<EstadoVazio testId="catalogo.vazio" titulo={filtros.q !== '' ? 'Nenhum produto com esses filtros.' : 'Nenhum produto neste nível.'} />}
        />
      )}
      {mostrarTabela && lista.hasNextPage && (
        <div className="flex justify-center">
          <Button size="sm" onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage}>
            {lista.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
          </Button>
        </div>
      )}
      {janela.tipo === 'editar' && <JanelaProduto key={chaveDaJanela(janela)} id={janela.id} todos={todos} podeConteudo={podeConteudo} fechar={() => irParaJanela(JANELA_FECHADA)} />}
      {/* O produto nasce no ERP: sem "+ Novo"; o rodapé só leva as ações da página */}
      <RodapeCadastro acoes={acoesPagina} testId="catalogo.rodape" />
    </>
  );
}

function useFichaProduto(id: string) {
  return useQuery({
    queryKey: ['catalogo', 'ficha', id],
    queryFn: async () => FichaProduto.parse(await api<unknown>(`${BASE}/produtos/${id}`, { query: CATALOGO_AMPLIADO })),
  });
}

/**
 * Janela grande do produto: abas Ficha (conteúdo), Aplicação (com etiquetas), Referências e Oferece junto. Conteúdo da ficha e
 * cadastro do catálogo gravam juntos: um Salvar e um Cancelar só. O produto vem da ficha (`GET produtos/:id`), então a janela abre
 * também por `?editar=<id>` direto, sem a lista carregada. Sem `produto.enriquecer`, a janela é só leitura do cadastro (RN-CAT-04).
 */
export function JanelaProduto({ id, todos, podeConteudo, fechar }: { id: string; todos: readonly ItemVitrine[]; podeConteudo: boolean; fechar: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const ficha = useFichaProduto(id);
  const item = ficha.data?.product;
  const conteudo = useRef<SecaoEditor>(null);
  const cadastro = useRef<SecaoEditor>(null);
  const fotos = useRef<SecaoDeFotos>(null);
  const [salvando, setSalvando] = useState(false);
  const [aba, setAba] = useState<AbaProduto>(podeConteudo ? 'ficha' : 'aplicacao');
  const [sujo, setSujo] = useState({ ficha: false, cadastro: false, fotos: false });
  const salvarTudo = async () => {
    const secoes = [conteudo.current, cadastro.current, fotos.current].filter((s): s is SecaoEditor => s !== null);
    const validas = secoes.map((s) => s.validar());
    if (validas.some((v) => !v)) return;
    setSalvando(true);
    const resultados = await Promise.all(secoes.map((s) => s.enviar()));
    setSalvando(false);
    if (resultados.every(Boolean)) {
      void qc.invalidateQueries({ queryKey: ['catalogo'] });
      toast('success', textoDeSalvo('Produto', 'm'));
      fechar();
    }
  };
  const aoAlterarFicha = useCallback((v: boolean) => setSujo((s) => (s.ficha === v ? s : { ...s, ficha: v })), []);
  const aoAlterarCadastro = useCallback((v: boolean) => setSujo((s) => (s.cadastro === v ? s : { ...s, cadastro: v })), []);
  const aoAlterarFotos = useCallback((v: boolean) => setSujo((s) => (s.fotos === v ? s : { ...s, fotos: v })), []);
  const primeiraAba = abasDoProduto(podeConteudo)[0]?.id;
  const codigo = item ? <span className="font-mono">{item.erp_code}</span> : null;
  return (
    <JanelaCadastro<AbaProduto>
      open
      tamanho="grande"
      titulo={item && !podeConteudo ? nomeLegivel(item.description) : 'Editar produto'}
      subtitulo={item ? podeConteudo ? <>{codigo} · {nomeLegivel(item.description)}</> : codigo : undefined}
      abas={{ itens: abasDoProduto(podeConteudo), valor: aba, onChange: setAba, rotulo: 'Partes do cadastro do produto', idBase: ID_ABAS_PRODUTO }}
      aoSalvar={() => void salvarTudo()}
      onClose={fechar}
      alterado={janelaProdutoAlterada(sujo)}
      salvando={salvando}
      salvarDesligado={!item}
      somenteLeitura={!podeConteudo}
      testId="catalogo"
    >
      {ficha.isError && <ErrorBlock message={errorMessage(ficha.error)} onRetry={() => void ficha.refetch()} />}
      {!item && !ficha.isError && <LoadingBlock label="Carregando o produto…" />}
      {item && (
        <>
          {/* RN-CAT-23: a galeria é a 1ª seção da janela (na 1ª aba de cada perfil); fica montada para guardar o que a pessoa mexeu ao trocar de aba */}
          <div hidden={aba !== primeiraAba} className="mb-4">
            <SecaoFotos ref={fotos} key={`f${item.id}`} produtoId={item.id} podeEditar={podeConteudo} aoAlterar={aoAlterarFotos} />
          </div>
          {podeConteudo && <EditorConteudo ref={conteudo} key={`c${item.id}`} item={item} aba={aba} aoAlterar={aoAlterarFicha} />}
          <EditorCadastroCatalogo ref={cadastro} key={`k${item.id}`} item={item} aba={aba} produtos={todos} abrirReferencias={() => setAba('referencias')} somenteLeitura={!podeConteudo} aoAlterar={aoAlterarCadastro} />
        </>
      )}
    </JanelaCadastro>
  );
}

/** Cada seção da janela valida e grava só o que é dela; a janela fecha quando as duas gravam. */
interface SecaoEditor {
  validar: () => boolean;
  enviar: () => Promise<boolean>;
}

/** Avisa a janela quando o formulário difere do que carregou (fechar pede "Descartar as alterações?"). */
function useAvisoDeAlteracao(form: unknown, aoAlterar: (alterado: boolean) => void) {
  const base = useRef<string | null>(null);
  useEffect(() => {
    if (form === null) return;
    if (base.current === null) base.current = retratoDoForm(form);
    aoAlterar(formAlterado(base.current, form));
  }, [form, aoAlterar]);
}


/** RN-CORE-39: o estoque do produto por filial (uma linha por filial que o usuário vê); sem direito a estoque, nada aparece. */
function EstoquePorFilial({ estoque }: { estoque: ItemVitrine['availability'] }) {
  const linhas = linhasEstoquePorFilial(estoque);
  if (!estoque) return null;
  return (
    <div className="flex flex-col gap-1 text-[13px] md:col-span-2" data-testid="catalogo.estoque-filiais">
      <span className="text-[13px] font-semibold">Estoque por filial</span>
      {linhas.length === 0 ? <span className="text-ink-2">Sem saldo nas filiais que você vê.</span> : linhas.map((l) => <span key={l.id}>{l.texto}</span>)}
    </div>
  );
}

function EditorConteudo({ item, aba, aoAlterar, ref }: { item: ItemVitrine; aba: AbaProduto; aoAlterar: (alterado: boolean) => void; ref: Ref<SecaoEditor> }) {
  const ficha = useFichaProduto(item.id);
  const [form, setForm] = useState<FormConteudo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (ficha.data && form === null) setForm(formDaFicha(ficha.data));
  }, [ficha.data, form]);
  const salvar = useMutation({ mutationFn: (corpo: unknown) => api(`${BASE}/produtos/${item.id}/conteudo`, { method: 'PUT', body: corpo }) });
  useImperativeHandle(ref, () => ({
    validar: () => {
      if (!form) return false;
      const r = conteudoDoForm(form);
      setErro(r.ok ? null : r.erro);
      return r.ok;
    },
    enviar: async () => {
      if (!form) return false;
      const r = conteudoDoForm(form);
      if (!r.ok) return false;
      try {
        await salvar.mutateAsync(r.valor);
        return true;
      } catch {
        return false;
      }
    },
  }));
  useAvisoDeAlteracao(form, aoAlterar);
  const campo = (k: keyof FormConteudo, rotulo: string, linhas: number, placeholder?: string) => (
    <CampoFormulario rotulo={rotulo} opcional>
      <textarea rows={linhas} className={CAMPO_TEXTO} placeholder={placeholder} value={form?.[k] ?? ''} onChange={(e) => form && setForm({ ...form, [k]: e.target.value })} data-testid={`catalogo.conteudo.${k}`} />
    </CampoFormulario>
  );
  return (
    <>
      {form && (erro || salvar.isError) && <Notice tone="danger">{erro ?? errorMessage(salvar.error)}</Notice>}
      <PainelAba idBase={ID_ABAS_PRODUTO} id="ficha" ativo={aba === 'ficha'} testid="catalogo.editor">
        {form && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <EstoquePorFilial estoque={ficha.data?.product.availability ?? null} />
            {campo('descricao', 'Descrição', 3)}
            {campo('argumentos', 'Argumentos de venda (um por linha, até 10)', 3)}
            {campo('atributos', 'Ficha técnica (Nome: valor, um por linha)', 4, 'Volume: 2 L')}
            {campo('faq', 'Perguntas frequentes', 4, 'P: pergunta\nR: resposta')}
          </div>
        )}
      </PainelAba>
    </>
  );
}

/**
 * Seções Catálogo da janela do produto (T-0085 K9; abas T-0213): Aplicação e etiquetas (RN-CAT-11), Referências (RN-CAT-09) e
 * Oferece junto. Só quem tem `produto.enriquecer` (analista e admin) edita; os demais veem só leitura (B6 de UX); a proteção real é
 * na API, que audita cada alteração. Os painéis ficam todos montados (só a aba ativa aparece), então nada se perde ao trocar de aba.
 */
function EditorCadastroCatalogo({ item, aba, produtos, abrirReferencias, somenteLeitura = false, aoAlterar, ref }: { item: ItemVitrine; aba: AbaProduto; produtos: readonly ItemVitrine[]; abrirReferencias: () => void; somenteLeitura?: boolean; aoAlterar: (alterado: boolean) => void; ref: Ref<SecaoEditor> }) {
  const qc = useQueryClient();
  const toast = useToast();
  const podeGerenciarMarca = usePode('marca.gerenciar');
  const ficha = useFichaProduto(item.id);
  const marcas = useQuery({
    queryKey: ['catalogo', 'marcas-concorrentes'],
    queryFn: async () => ListaMarcasConcorrentes.parse(await api<unknown>(`${BASE}/marcas-concorrentes`)).items,
    // A lista do seletor exige produto.enriquecer. A ficha já traz o nome para leitura.
    enabled: !somenteLeitura,
  });
  const [form, setForm] = useState<FormCadastroCatalogo | null>(null);
  const referenciasIniciais = useRef<FormCadastroCatalogo['referencias'] | null>(null);
  const [indiceErro, setIndiceErro] = useState<number | undefined>(undefined);
  const codigoInvalido = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (aba === 'referencias' && indiceErro !== undefined) codigoInvalido.current?.focus();
  }, [aba, indiceErro]);
  const [erro, setErro] = useState<string | null>(null);
  const [buscaOferece, setBuscaOferece] = useState('');
  const [erroOferece, setErroOferece] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState('');
  // FDV-UI-07: criação rápida de marca concorrente dentro da própria aba Referências, preservando 100% do estado das abas
  const [criandoMarca, setCriandoMarca] = useState(false);
  const [novaMarca, setNovaMarca] = useState({ nome: '', external_id: '' });
  const [tentouMarca, setTentouMarca] = useState(false);
  const [marcasCriadas, setMarcasCriadas] = useState<{ id: string; nome: string }[]>([]);
  const salvandoMarcaRef = useRef(false);
  const listaMarcas = useMemo(() => combinarMarcasConcorrentes(marcas.data, marcasCriadas), [marcas.data, marcasCriadas]);
  useAvisoDeAlteracao(form, aoAlterar);
  const sugestoes = useMemo(() => sugestoesOfereceJunto(produtos, buscaOferece, listaOfereceJunto(form?.ofereceJunto ?? ''), item.erp_code), [produtos, buscaOferece, form?.ofereceJunto, item.erp_code]);
  useEffect(() => {
    if (ficha.data && form === null) {
      const inicial = formCadastroDaFicha(ficha.data);
      referenciasIniciais.current = inicial.referencias;
      setForm(inicial);
    }
  }, [ficha.data, form]);
  const idsPorCodigo = useMemo(() => mapaIdsPorCodigo(produtos, ficha.data?.catalogo?.oferece_junto), [produtos, ficha.data]);
  const salvar = useMutation({ mutationFn: (corpo: unknown) => api(`${BASE}/produtos/${item.id}/cadastro-catalogo`, { method: 'PUT', query: CATALOGO_AMPLIADO, body: corpo }) });
  const criarMarca = useMutation({
    mutationFn: async (entrada: { id: string; nome: string; external_id: string | null }) => {
      await api(`${BASE}/marcas`, {
        method: 'POST',
        body: { id: entrada.id, nome: entrada.nome, ...(entrada.external_id ? { external_id: entrada.external_id } : {}) },
      });
      return { id: entrada.id, nome: entrada.nome };
    },
    onSuccess: (criada) => {
      setMarcasCriadas((prev) => combinarMarcasConcorrentes(prev, [criada]));
      qc.setQueryData<{ id: string; nome: string }[]>(['catalogo', 'marcas-concorrentes'], (atual) => combinarMarcasConcorrentes(atual, [criada]));
      void qc.invalidateQueries({ queryKey: ['catalogo', 'marcas-concorrentes'] });
      void qc.invalidateQueries({ queryKey: ['catalogo', 'marcas'] });
      setForm((atual) => (atual ? { ...atual, referencias: selecionarMarcaEmReferencia(atual.referencias, criada.id, referenciasIniciais.current ?? []) } : atual));
      setCriandoMarca(false);
      setNovaMarca({ nome: '', external_id: '' });
      setTentouMarca(false);
      toast('success', textoDeSalvo('Marca', 'f'));
    },
    onSettled: () => {
      salvandoMarcaRef.current = false;
    },
  });
  const erroNomeMarca = tentouMarca
    ? (() => {
        const v = validarNomeMarca(novaMarca.nome);
        return v.ok ? undefined : v.erro.mensagem;
      })()
    : undefined;
  const abrirCriacaoMarca = () => {
    criarMarca.reset();
    setNovaMarca({ nome: '', external_id: '' });
    setTentouMarca(false);
    setCriandoMarca(true);
  };
  const cancelarCriacaoMarca = () => {
    if (criarMarca.isPending) return;
    criarMarca.reset();
    setNovaMarca({ nome: '', external_id: '' });
    setTentouMarca(false);
    setCriandoMarca(false);
  };
  const confirmarCriacaoMarca = () => {
    if (criarMarca.isPending || salvandoMarcaRef.current) return;
    setTentouMarca(true);
    const validacao = validarNomeMarca(novaMarca.nome);
    if (!validacao.ok) return;
    salvandoMarcaRef.current = true;
    const external_id = novaMarca.external_id.trim() === '' ? null : novaMarca.external_id.trim();
    criarMarca.mutate({ id: novoId(), nome: validacao.nome, external_id });
  };
  const parametros = useParametros('catalogo');
  const limite = parametrosDoTenant(parametros).aplicacao_max_cadastro;
  const contador = contadorAplicacao(Array.from(form?.aplicacao.trim() ?? '').length, limite);
  const marcasIndisponiveis = marcas.isError || marcas.isPending;
  const semOpcoesDeMarca = !marcasIndisponiveis && marcas.data !== undefined && listaMarcas.length === 0;
  const converter = (f: FormCadastroCatalogo) => {
    // Sem mudança nas linhas, o servidor preserva inclusive referências ocultas. Uma falha durante a edição não descarta o que foi digitado.
    const semReferencias = f.referencias === referenciasIniciais.current;
    if (!semReferencias && marcasIndisponiveis) {
      const mensagem = marcas.isError ? 'Na aba Referências, use “Tentar de novo” e salve após carregar a lista.' : 'Aguarde a lista de marcas e tente salvar de novo.';
      return { ok: false, erro: mensagem, indiceReferencia: undefined } as const;
    }
    return cadastroCatalogoDoForm(item.id, f, { idsPorCodigo, aplicacaoMax: limite, semReferencias });
  };
  const editarReferencia = (indice: number, campo: 'marca_id' | 'codigo', valor: string) => {
    if (marcasIndisponiveis) return;
    if (indiceErro === indice) {
      setErro(null);
      setIndiceErro(undefined);
    }
    setForm((atual) => atual && { ...atual, referencias: atualizarReferencia(atual.referencias, indice, { [campo]: valor }) });
  };
  useImperativeHandle(ref, () => ({
    validar: () => {
      if (somenteLeitura) return true;
      if (!form) return false;
      const r = converter(form);
      if (!r.ok && r.indiceReferencia !== undefined) {
        abrirReferencias();
        codigoInvalido.current?.focus();
      }
      setIndiceErro(r.ok ? undefined : r.indiceReferencia);
      setErro(r.ok ? null : r.erro);
      return r.ok;
    },
    enviar: async () => {
      if (somenteLeitura) return true;
      if (!form) return false;
      const r = converter(form);
      if (!r.ok) return false;
      try {
        await salvar.mutateAsync(r.valor);
        return true;
      } catch {
        return false;
      }
    },
  }));
  return (
    <>
      {!somenteLeitura && form && indiceErro === undefined && (erro || salvar.isError) && <Notice tone="danger">{erro ?? errorMessage(salvar.error)}</Notice>}
      {form && (
        <>
          <PainelAba idBase={ID_ABAS_PRODUTO} id="aplicacao" ativo={aba === 'aplicacao'} testid="catalogo.cadastro">
            {somenteLeitura ? (
              <dl className="m-0 grid grid-cols-1 gap-4 rounded-lg border border-line bg-neutral-soft p-3.5 text-[13px]">
                <div className="min-w-0">
                  <dt className="text-[12px] font-semibold text-ink-2">Aplicação</dt>
                  <dd className="m-0 mt-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink" data-testid="catalogo.cadastro.aplicacao">
                    {form.aplicacao.trim() || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-ink-2">Etiquetas</dt>
                  <dd className="m-0 mt-1 text-ink" data-testid="catalogo.cadastro.etiquetas">
                    {form.etiquetas.trim() || '—'}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                <CampoFormulario rotulo="Aplicação" opcional>
                  <textarea rows={4} className={CAMPO_TEXTO} placeholder="Hatch 1.0/1.4 de 2010 a 2014" value={form.aplicacao} onChange={(e) => setForm({ ...form, aplicacao: e.target.value })} data-testid="catalogo.cadastro.aplicacao" />
                  <span className={`self-end font-normal ${contador.excede ? 'text-danger' : 'text-ink-2'}`} data-testid="catalogo.cadastro.contador">
                    {contador.texto}
                  </span>
                </CampoFormulario>
                <CampoFormulario rotulo={`Etiquetas (até ${LIMITES_CADASTRO_CATALOGO.etiquetas}, separadas por vírgula)`} opcional>
                  <input className={CLASSE_CAMPO} placeholder="Dianteira, Novo" value={form.etiquetas} onChange={(e) => setForm({ ...form, etiquetas: e.target.value })} data-testid="catalogo.cadastro.etiquetas" />
                </CampoFormulario>
              </div>
            )}
          </PainelAba>
          <PainelAba idBase={ID_ABAS_PRODUTO} id="referencias" ativo={aba === 'referencias'}>
            {somenteLeitura ? (
              <dl className="m-0 grid grid-cols-1 gap-3 rounded-lg border border-line bg-neutral-soft p-3.5 text-[13px] sm:grid-cols-2" data-testid="catalogo.cadastro.referencias">
                {ficha.data?.catalogo?.referencias.length ? (
                  ficha.data.catalogo.referencias.map((r, i) => (
                    <div key={i} className="min-w-0 [overflow-wrap:anywhere]">
                      <dt className={r.marca_nome ? 'text-[12px] font-semibold text-ink-2' : 'sr-only'}>{r.marca_nome || 'Referência sem marca'}</dt>
                      <dd className="m-0 mt-0.5 font-mono tabular-nums text-ink" data-testid={`catalogo.cadastro.codigo.${i}`}>
                        {r.codigo}
                      </dd>
                    </div>
                  ))
                ) : (
                  <div className="sm:col-span-2">
                    <dt className="text-[12px] font-semibold text-ink-2">Referência cruzada</dt>
                    <dd className="m-0 mt-0.5 text-ink-2">Nenhuma referência cadastrada.</dd>
                  </div>
                )}
              </dl>
            ) : criandoMarca ? (
              <section className="flex flex-col gap-4 rounded-lg border border-line bg-neutral-soft p-4" aria-label="Nova marca concorrente" data-testid="catalogo.marca-rapida">
                <h3 className="m-0 text-[14px] font-semibold text-ink">Nova marca concorrente</h3>
                {criarMarca.isError && <Notice tone="danger">{errorMessage(criarMarca.error)}</Notice>}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <CampoFormulario rotulo="Nome" erro={erroNomeMarca}>
                    <input
                      className={CLASSE_CAMPO}
                      value={novaMarca.nome}
                      maxLength={120}
                      aria-invalid={erroNomeMarca ? true : undefined}
                      onChange={(e) => setNovaMarca((m) => ({ ...m, nome: e.target.value }))}
                      data-testid="catalogo.marca-rapida.nome"
                    />
                  </CampoFormulario>
                  <CampoFormulario rotulo="Código no ERP" opcional>
                    <input
                      className={CLASSE_CAMPO}
                      value={novaMarca.external_id}
                      maxLength={200}
                      onChange={(e) => setNovaMarca((m) => ({ ...m, external_id: e.target.value }))}
                      data-testid="catalogo.marca-rapida.external-id"
                    />
                  </CampoFormulario>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" data-testid="catalogo.marca-rapida.acoes">
                  <Button variant="primary" size="sm" disabled={criarMarca.isPending} onClick={confirmarCriacaoMarca} data-testid="catalogo.marca-rapida.salvar">
                    {criarMarca.isPending ? 'Salvando…' : 'Salvar marca'}
                  </Button>
                  <Button variant="secondary" size="sm" disabled={criarMarca.isPending} onClick={cancelarCriacaoMarca} data-testid="catalogo.marca-rapida.cancelar">
                    Cancelar
                  </Button>
                </div>
              </section>
            ) : (
              <fieldset className="flex flex-col gap-3" aria-label="Referência cruzada" data-testid="catalogo.cadastro.referencias">
                <legend className="text-[13px] font-semibold text-ink">Até {LIMITES_CADASTRO_CATALOGO.referencias} referências</legend>
                {marcas.isPending && <LoadingBlock label="Carregando as marcas concorrentes…" />}
                {marcas.isError && <ErrorBlock message="A lista de marcas concorrentes não carregou." onRetry={() => void marcas.refetch()} />}
                {semOpcoesDeMarca && (
                  <p className="m-0 text-[13px] text-ink-2" data-testid="catalogo.sem-marcas">
                    Nenhuma marca concorrente cadastrada. Você pode informar só o código.
                  </p>
                )}
                {form.referencias.map((r, i) => (
                  <div key={i} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {(!semOpcoesDeMarca || r.marca_id) && (
                      <CampoFormulario rotulo={`Marca ${i + 1}`} opcional>
                        <select className={CLASSE_CAMPO} value={r.marca_id} disabled={marcasIndisponiveis || listaMarcas.length === 0} onChange={(e) => editarReferencia(i, 'marca_id', e.target.value)} data-testid={`catalogo.cadastro.marca.${i}`}>
                          <option value="">Sem marca</option>
                          {r.marca_id && !listaMarcas.some((m) => m.id === r.marca_id) && (
                            <option value={r.marca_id} disabled>{ficha.data?.catalogo?.referencias[i]?.marca_nome ?? 'Marca indisponível'}</option>
                          )}
                          {listaMarcas.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.nome}
                            </option>
                          ))}
                        </select>
                      </CampoFormulario>
                    )}
                    <CampoFormulario rotulo={`Código ${i + 1}`} className="sm:only:col-span-2" opcional={!r.marca_id && !r.codigo.trim()} erro={indiceErro === i ? erro ?? undefined : undefined}>
                      <input
                        className={`${CLASSE_CAMPO} font-mono tabular-nums`}
                        maxLength={LIMITES_CADASTRO_CATALOGO.codigo}
                        value={r.codigo}
                        disabled={marcasIndisponiveis}
                        ref={indiceErro === i ? codigoInvalido : undefined}
                        aria-invalid={indiceErro === i || undefined}
                        onChange={(e) => editarReferencia(i, 'codigo', e.target.value)}
                        data-testid={`catalogo.cadastro.codigo.${i}`}
                      />
                    </CampoFormulario>
                  </div>
                ))}
                {form.referencias.length === LIMITES_CADASTRO_CATALOGO.referencias && form.referencias.every((r) => r.codigo.trim()) ? (
                  <p className="m-0 text-[13px] text-ink-2" role="status">Limite de {LIMITES_CADASTRO_CATALOGO.referencias} referências atingido.</p>
                ) : podeGerenciarMarca && (
                  <div className="flex flex-wrap items-center gap-2 pt-1" data-testid="catalogo.referencias.acoes">
                    <Button variant="secondary" size="sm" disabled={marcasIndisponiveis} onClick={abrirCriacaoMarca} data-testid="catalogo.cadastrar-marca">
                      {listaMarcas.length === 0 ? 'Cadastrar marcas concorrentes' : 'Nova marca concorrente'}
                    </Button>
                  </div>
                )}
              </fieldset>
            )}
          </PainelAba>
          <PainelAba idBase={ID_ABAS_PRODUTO} id="oferece-junto" ativo={aba === 'oferece-junto'}>
          <fieldset className="flex flex-col gap-2" aria-label="Oferece junto" data-testid="catalogo.cadastro.oferece-junto">
            <legend className="text-[13px] font-semibold text-ink">Até {LIMITES_CADASTRO_CATALOGO.ofereceJunto} produtos</legend>
            <ol className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Produtos que o vendedor oferece junto" data-testid="catalogo.cadastro.oferece-junto-nomes">
              {nomesDoOfereceJunto(form.ofereceJunto, produtos, ficha.data?.catalogo?.oferece_junto).map((n, i, todos) => {
                const rotulo = n.rotulo ?? `${n.codigo} · produto não achado`;
                const mover = (delta: number) => {
                  setForm({ ...form, ofereceJunto: moverOfereceJunto(form.ofereceJunto, i, delta) });
                  setAnuncio(anuncioOfereceJunto('moveu', rotulo, i + delta + 1, todos.length));
                };
                const remover = () => {
                  setForm({ ...form, ofereceJunto: removerOfereceJunto(form.ofereceJunto, i) });
                  setAnuncio(anuncioOfereceJunto('removeu', rotulo, 0, todos.length - 1));
                };
                const botao = 'h-[38px] min-w-[38px] rounded-[10px] border border-field bg-surface px-2 text-[13px] text-ink disabled:opacity-40';
                return (
                  <li
                    key={`${i}:${n.codigo}`}
                    className={`flex items-center gap-2 rounded-[10px] border border-line px-2 py-1 ${n.rotulo ? 'text-ink' : 'text-danger'}`}
                    tabIndex={somenteLeitura ? undefined : 0}
                    aria-label={`${i + 1} de ${todos.length}: ${rotulo}.${somenteLeitura ? '' : ' Alt com seta para cima ou para baixo muda a ordem; Delete remove.'}`}
                    data-testid={`catalogo.cadastro.oferece-junto.item.${i}`}
                    onKeyDown={(e) => {
                      if (somenteLeitura) return;
                      const acao = acaoTecladoOfereceJunto(e, i, todos.length);
                      if (!acao) return;
                      e.preventDefault();
                      if (acao.tipo === 'remover') remover();
                      else mover(acao.para - i);
                    }}
                  >
                    <span className="w-5 text-ink-2">{i + 1}.</span>
                    <span className="flex-1">{rotulo}</span>
                    {!somenteLeitura && (
                      <>
                        <button type="button" className={botao} disabled={i === 0} onClick={() => mover(-1)} aria-label={`Subir ${n.codigo}`} data-testid={`catalogo.cadastro.oferece-junto.subir.${i}`}>
                          ↑
                        </button>
                        <button type="button" className={botao} disabled={i === todos.length - 1} onClick={() => mover(1)} aria-label={`Descer ${n.codigo}`} data-testid={`catalogo.cadastro.oferece-junto.descer.${i}`}>
                          ↓
                        </button>
                        <button type="button" className={botao} onClick={remover} aria-label={`Tirar ${n.codigo}`} data-testid={`catalogo.cadastro.oferece-junto.tirar.${i}`}>
                          Tirar
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
            {listaOfereceJunto(form.ofereceJunto).length === 0 && <span className="font-normal text-ink-2">Nenhum produto na lista.</span>}
            <p className="sr-only" role="status" aria-live="polite" data-testid="catalogo.cadastro.oferece-junto.anuncio">
              {anuncio}
            </p>
            {!somenteLeitura && (
              <div className="flex flex-col gap-1">
                <CampoFormulario rotulo="Adicionar produto (código ou nome)">
                  <input
                    className={CLASSE_CAMPO}
                    value={buscaOferece}
                    onChange={(e) => {
                      setBuscaOferece(e.target.value);
                      setErroOferece(null);
                    }}
                    data-testid="catalogo.cadastro.oferece-junto.busca"
                  />
                </CampoFormulario>
                {sugestoes.length > 0 && (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Produtos encontrados">
                    {sugestoes.map((p) => (
                      <li key={p.erp_code}>
                        <button
                          type="button"
                          className="h-[38px] w-full rounded-[10px] border border-line bg-surface px-3 text-left text-[13px] text-ink"
                          onClick={() => {
                            const r = adicionarOfereceJunto(form.ofereceJunto, p.erp_code, LIMITES_CADASTRO_CATALOGO.ofereceJunto);
                            setErroOferece(r.erro);
                            if (!r.erro) {
                              setForm({ ...form, ofereceJunto: r.texto });
                              setBuscaOferece('');
                              setAnuncio(`${p.erp_code} adicionado. ${listaOfereceJunto(r.texto).length} produtos na lista.`);
                            }
                          }}
                          data-testid={`catalogo.cadastro.oferece-junto.adicionar.${p.erp_code}`}
                        >
                          {p.erp_code} · {p.description}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {buscaOferece.trim() !== '' && sugestoes.length === 0 && <span className="font-normal text-ink-2">Nenhum produto achado.</span>}
                {erroOferece && (
                  <span className="font-normal text-danger" role="alert">
                    {erroOferece}
                  </span>
                )}
              </div>
            )}
          </fieldset>
          </PainelAba>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
const FORM_VAZIO: FormSinonimo = { termo: '', sinonimos: '', ativo: true };

/** Grupos de sinônimos da busca (RN-CAT-04: só analista e admin). Janela média pela URL: `?editar=<id>` e `?novo=1`. */
function Sinonimos({ mudar, abas }: { mudar: Mudar; abas: AbaDaPagina[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [janela, irParaJanela] = useJanelaUrl();
  const lista = useQuery({ queryKey: ['catalogo', 'sinonimos'], queryFn: async () => ListaSinonimos.parse(await api<unknown>(`${BASE}/sinonimos`)).items });
  const [aExcluir, setAExcluir] = useState<Sinonimo | null>(null);
  const invalidar = () => void qc.invalidateQueries({ queryKey: ['catalogo'] });
  const excluir = useMutation({
    mutationFn: (s: Sinonimo) => api(`${BASE}/sinonimos/${s.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidar();
      setAExcluir(null);
      toast('success', 'Grupo excluído');
    },
    onError: (e) => {
      setAExcluir(null);
      toast('danger', errorMessage(e));
    },
  });
  const itens = lista.data ?? [];
  const editando = janela.tipo === 'editar' ? (itens.find((s) => s.id === janela.id) ?? null) : null;
  // Grupo de ?editar= que não existe mais: fecha a janela e diz a ação seguinte.
  useEffect(() => {
    if (janela.tipo !== 'editar' || !lista.isSuccess || editando) return;
    irParaJanela(JANELA_FECHADA);
    toast('danger', 'Não achei esse grupo. Escolha outro na lista.');
  }, [janela, lista.isSuccess, editando, irParaJanela, toast]);
  const colunas: ColunaDaTabela<Sinonimo>[] = [
    {
      id: 'termo',
      titulo: 'Termo',
      celula: (s) => (
        <span className="flex min-w-0 items-center gap-2">
          <span>{s.term}</span>
          {!s.active && <SeloSituacao selos={[{ tom: 'neutral', texto: 'Inativo' }]} />}
        </span>
      ),
      texto: (s) => s.term,
    },
    { id: 'sinonimos', titulo: 'Sinônimos', celula: (s) => s.synonyms.join(', '), texto: (s) => s.synonyms.join(', ') },
  ];
  const acoes = acoesDoSinonimo();
  const acaoDoGrupo = (s: Sinonimo, qual: 'editar' | 'excluir'): AcaoDoMenu =>
    qual === 'editar'
      ? { id: 'editar', rotulo: 'Editar', aoEscolher: () => irParaJanela({ tipo: 'editar', id: s.id }), testId: `sinonimos.editar.${s.id}` }
      : { id: 'excluir', rotulo: 'Excluir', perigo: true, aoEscolher: () => setAExcluir(s), testId: `sinonimos.excluir.${s.id}` };
  const abasNode = <AbasDaPagina aba="sinonimos" abas={abas} mudar={mudar} total={lista.data ? itens.length : undefined} />;

  return (
    <>
      {lista.isError ? (
        <ListaComErro abas={abasNode} mensagem={errorMessage(lista.error)} aoTentar={() => void lista.refetch()} />
      ) : (
        <ListaCadastro<Sinonimo>
          testId="sinonimos"
          titulo="Catálogo"
          topo={abasNode}
          carregando={lista.isPending}
          vazio="Nenhum sinônimo cadastrado"
          tabela={{
            rotulo: 'Sinônimos da busca',
            testId: 'sinonimos.tabela',
            colunas,
            linhas: itens,
            chave: (s) => s.id,
            acaoPrincipal: (s) => acaoDoGrupo(s, acoes.principal),
            acoesExtras: (s) => acoes.extras.map((a) => acaoDoGrupo(s, a)),
            resumo: (s) => s.synonyms.join(', '),
            esmaecida: (s) => !s.active,
            aoAbrir: (s) => irParaJanela({ tipo: 'editar', id: s.id }),
          }}
          rodape={{ novo: { aoClicar: () => irParaJanela({ tipo: 'novo', de: null }), testId: 'sinonimos.novo' } }}
        />
      )}

      {(janela.tipo === 'novo' || (janela.tipo === 'editar' && editando)) && (
        <JanelaSinonimo key={chaveDaJanela(janela)} editando={janela.tipo === 'editar' ? editando : null} fechar={() => irParaJanela(JANELA_FECHADA)} depois={invalidar} />
      )}

      <ConfirmarExclusao
        open={aExcluir !== null}
        acao="Excluir"
        objeto="o grupo"
        nome={aExcluir?.term ?? ''}
        executando={excluir.isPending}
        aoConfirmar={() => aExcluir && excluir.mutate(aExcluir)}
        onClose={() => setAExcluir(null)}
        testId="sinonimos.excluir"
      />
    </>
  );
}

function JanelaSinonimo({ editando, fechar, depois }: { editando: Sinonimo | null; fechar: () => void; depois: () => void }) {
  const toast = useToast();
  const inicial = editando ? formDoSinonimo(editando) : FORM_VAZIO;
  const [form, setForm] = useState<FormSinonimo>(inicial);
  const [id] = useState<string>(() => editando?.id ?? crypto.randomUUID());
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useMutation({
    mutationFn: (corpo: unknown) => api(`${BASE}/sinonimos/${id}`, { method: 'PUT', body: corpo }),
    onSuccess: () => {
      depois();
      toast('success', textoDeSalvo('Grupo', 'm'));
      fechar();
    },
  });
  const erroTopo = erro ?? (salvar.isError ? errorMessage(salvar.error) : null);
  return (
    <JanelaCadastro
      open
      tamanho="media"
      titulo={editando ? 'Editar grupo' : 'Novo grupo'}
      aoSalvar={() => {
        const r = sinonimoDoForm(form);
        setErro(r.ok ? null : r.erro);
        if (r.ok) salvar.mutate(r.valor);
      }}
      onClose={fechar}
      alterado={formAlterado(retratoDoForm(inicial), form)}
      salvando={salvar.isPending}
      testId="sinonimos"
    >
      <div className="flex flex-col gap-4" data-testid="sinonimos.form">
        {erroTopo && <Notice tone="danger">{erroTopo}</Notice>}
        <CampoFormulario rotulo="Termo">
          <input className={CLASSE_CAMPO} placeholder="refrigerante" value={form.termo} onChange={(e) => setForm({ ...form, termo: e.target.value })} data-testid="sinonimos.termo" />
        </CampoFormulario>
        <CampoFormulario rotulo="Sinônimos (separados por vírgula)">
          <input className={CLASSE_CAMPO} placeholder="refri, soda" value={form.sinonimos} onChange={(e) => setForm({ ...form, sinonimos: e.target.value })} data-testid="sinonimos.lista" />
        </CampoFormulario>
        <label className="inline-flex min-h-[42px] items-center gap-2 text-[15px] font-semibold">
          <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Ativo
        </label>
      </div>
    </JanelaCadastro>
  );
}

// ---------------------------------------------------------------------------------------------------------------
function SemResultado({ mudar, abas }: { mudar: Mudar; abas: AbaDaPagina[] }) {
  const fuso = useSession<{ fuso?: string }>().user?.fuso ?? DEFAULT_TZ;
  const [dias, setDias] = useState(30);
  const lista = useQuery({ queryKey: ['catalogo', 'termos', dias], queryFn: async () => ListaTermosSemResultado.parse(await api<unknown>(`${BASE}/termos-sem-resultado`, { query: { days: dias, limit: 100 } })).items });
  const itens = lista.data ?? [];
  type Termo = (typeof itens)[number];
  const colunas: ColunaDaTabela<Termo>[] = [
    { id: 'termo', titulo: 'Termo', celula: (t) => t.term, texto: (t) => t.term },
    { id: 'buscas', titulo: 'Buscas', numero: true, largura: '110px', celula: (t) => t.count },
    { id: 'ultima', titulo: 'Última vez', numero: true, largura: '170px', celula: (t) => formatDateTime(t.last_searched_at, fuso) },
  ];
  const abasNode = <AbasDaPagina aba="sem-resultado" abas={abas} mudar={mudar} total={lista.data ? itens.length : undefined} />;
  if (lista.isError) return <ListaComErro abas={abasNode} mensagem={errorMessage(lista.error)} aoTentar={() => void lista.refetch()} />;
  return (
    <ListaCadastro<Termo>
      testId="termos"
      titulo="Catálogo"
      topo={abasNode}
      filtros={
        <SelectField label="Período" value={String(dias)} onChange={(e) => setDias(Number(e.target.value))} data-testid="termos.periodo">
          <option value="7">Últimos 7 dias</option>
          <option value="30">Últimos 30 dias</option>
          <option value="90">Últimos 90 dias</option>
        </SelectField>
      }
      carregando={lista.isPending}
      vazio="Nenhuma busca sem resultado no período."
      tabela={{ rotulo: 'Buscas sem resultado', testId: 'termos.tabela', linhas: itens, chave: (t) => t.term, colunas }}
    />
  );
}
