'use client';

/**
 * Cadastros de trade no BKO (T-0069, RF-PRO-11; padrão de cadastro do BKO T-0213): cada aba tem um só cadastro (checklists
 * de visita, categorias, metas de share, mix de ruptura por loja ou segmento, produtos do concorrente). Lista primeiro
 * (`ListaCadastro`): Editar · Ações ▾ (Duplicar · Inativar) em cada linha, Duplicar só em Checklists e Metas de share (F5);
 * ações da página no rodapé (Exportar CSV, Mostrar inativos, Atualizar) e "+ Novo". Editar, Novo e Duplicar abrem a janela
 * média sobre a lista. Analista e admin escrevem; supervisor e gerente só leem, sem as ações. Inativar é lógico. Os
 * parâmetros do tenant ficam em Parâmetros › Trade. Aba, inativos e busca na URL e na tela; exporta CSV. RN-PRO-01: nada de pedido aqui.
 */
import { usePode } from '@macuxi/platform-sdk/react';
import { downloadBlob, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import { ordenarPorRotulo } from '@macuxi/comum/ordem';
import {
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  ConfirmarExclusao,
  cx,
  DEFAULT_TZ,
  formatDateTime,
  JanelaCadastro,
  ListaCadastro,
  Notice,
  rotuloComContagem,
  SeloSituacao,
  textoDeSalvo,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACAO_CADASTRO, type CadastroGravavel } from '../../contracts';
import {
  ABAS_CADASTRO,
  ACAO_MARCAS,
  avisoMarcas,
  cadastroCsv,
  CADASTROS_DA_ABA,
  contagemDasEtapas,
  corpoDoForm,
  errosDoForm,
  formDaLinha,
  formVazio,
  lerAbaCadastro,
  lerIncluirInativos,
  paraBuscaAba,
  pctBr,
  ROTULO_ABA,
  rotuloAlvo,
  rotuloVigencia,
  textosDoCadastro,
  TIPOS_ETAPA,
  type AbaCadastro,
  type CampoDoForm,
  type EtapaForm,
  type FormCadastro,
} from '../lib/cadastros';
import { acoesDaLinha, etapasDaLinha, filtrarLinhas, formDuplicado, nomeDaLinha, resumoDaLinha, seloDeInativo, type ApoioDaLista } from '../lib/lista-trade';
import { useDesativarCadastro, useGravarCadastro, useListaCadastro, type LinhaDoCadastro } from '../lib/queries-cadastros';

const novoId = () => crypto.randomUUID();
const hojeIso = () => new Date().toISOString().slice(0, 10);
const SEM_ERROS: ReturnType<typeof errosDoForm> = { campos: {}, gerais: [] };

function useAbaNaUrl(): [AbaCadastro, boolean, (aba: AbaCadastro, inativos: boolean) => void] {
  const [estado, setEstado] = useState<[AbaCadastro, boolean]>(() => {
    const s = typeof window === 'undefined' ? '' : window.location.search;
    return [lerAbaCadastro(s), lerIncluirInativos(s)];
  });
  useEffect(() => {
    const voltar = () => setEstado([lerAbaCadastro(window.location.search), lerIncluirInativos(window.location.search)]);
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const mudar = useCallback((aba: AbaCadastro, inativos: boolean) => {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${paraBuscaAba(aba, inativos)}`);
    setEstado([aba, inativos]);
  }, []);
  return [estado[0], estado[1], mudar];
}

/** O que a janela está editando: o formulário inicial (para saber se mudou) e se o registro é novo (Novo e Duplicar). */
interface EstadoDaJanela {
  id: string;
  nova: boolean;
  form: FormCadastro;
}

export function CadastrosTradePage() {
  const [aba, inativos, mudar] = useAbaNaUrl();
  const cadastro = CADASTROS_DA_ABA[aba][0]!;
  const fuso = useSession<{ fuso?: string }>().user?.fuso ?? DEFAULT_TZ;
  const pode = usePode(ACAO_CADASTRO[cadastro]);
  const textos = textosDoCadastro(cadastro);
  const toast = useToast();
  // contagem de cada aba (§P6): as listas são as mesmas que a aba mostraria
  const contagem: Record<AbaCadastro, number> = {
    checklists: useListaCadastro('checklist_loja', inativos).data?.length ?? 0,
    categorias: useListaCadastro('categoria_gondola', inativos).data?.length ?? 0,
    metas: useListaCadastro('meta_share', inativos).data?.length ?? 0,
    mix: useListaCadastro('mix_obrigatorio', inativos).data?.length ?? 0,
    concorrentes: useListaCadastro('produto_concorrente', inativos).data?.length ?? 0,
  };
  const lista = useListaCadastro(cadastro, inativos);
  // seletores de categoria e de concorrente (nomes também para o CSV e as tabelas)
  const categorias = useListaCadastro('categoria_gondola', false);
  const concorrentes = useListaCadastro('concorrente', true); // com inativas: o nome aparece no histórico e no CSV (ADR 0034)
  const nomeCategorias = useMemo(() => new Map((categorias.data ?? []).map((l) => [l.id, String(l.nome)] as const)), [categorias.data]);
  const nomeConcorrentes = useMemo(() => new Map((concorrentes.data ?? []).map((l) => [l.id, String(l.nome)] as const)), [concorrentes.data]);
  const apoio: ApoioDaLista = useMemo(() => ({ categorias: nomeCategorias, concorrentes: nomeConcorrentes }), [nomeCategorias, nomeConcorrentes]);
  const [editando, setEditando] = useState<EstadoDaJanela | null>(null);
  const [confirmar, setConfirmar] = useState<LinhaDoCadastro | null>(null);
  const [busca, setBusca] = useState('');
  const desativar = useDesativarCadastro(cadastro);
  const reativar = useGravarCadastro(cadastro);

  useEffect(() => {
    setEditando(null);
    setConfirmar(null);
    setBusca('');
  }, [cadastro]);

  const itens = lista.data ?? [];
  const visiveis = useMemo(() => filtrarLinhas(cadastro, itens, busca, apoio), [cadastro, itens, busca, apoio]);
  const abrirNovo = () => setEditando({ id: novoId(), nova: true, form: formVazio(hojeIso(), novoId) });
  const abrirEdicao = (l: LinhaDoCadastro) => setEditando({ id: l.id, nova: false, form: formDaLinha(l) });
  // F5: registro NOVO (id gerado aqui, escrita idempotente) com os campos copiados e o que identifica em branco
  const abrirCopia = (l: LinhaDoCadastro) => {
    const form = formDuplicado(cadastro, l, novoId);
    if (form) setEditando({ id: novoId(), nova: true, form });
  };
  const reativarLinha = (l: LinhaDoCadastro) => {
    const corpo = corpoDoForm(cadastro, { ...formDaLinha(l), ativo: true }, l.id) as { id: string } & Record<string, unknown>;
    reativar.mutate({ corpo, nova: false }, { onSuccess: () => toast('success', textos.reativado) });
  };
  const nomesParaCsv = cadastro === 'produto_concorrente' ? nomeConcorrentes : nomeCategorias;

  const acoesDaPagina: AcaoDoMenu[] = [
    ...(itens.length > 0
      ? [{ id: 'csv', rotulo: 'Exportar CSV', testId: `cadastros-trade.${cadastro}.csv`, aoEscolher: () => downloadBlob(new Blob([cadastroCsv(cadastro, itens, nomesParaCsv)], { type: 'text/csv;charset=utf-8' }), `${cadastro}.csv`) }]
      : []),
    { id: 'inativos', rotulo: inativos ? 'Ocultar inativos' : 'Mostrar inativos', testId: 'cadastros-trade.inativos', aoEscolher: () => mudar(aba, !inativos) },
    { id: 'atualizar', rotulo: 'Atualizar', aoEscolher: () => void lista.refetch() },
  ];

  const colunas = colunasDoCadastro(cadastro, { fuso, categorias: nomeCategorias, concorrentes: nomeConcorrentes, apoio });
  const extrasDaLinha = (l: LinhaDoCadastro): AcaoDoMenu[] =>
    acoesDaLinha(cadastro, l, pode).extras.map((a) =>
      a === 'duplicar'
        ? { id: 'duplicar', rotulo: 'Duplicar', testId: `cadastros-trade.${cadastro}.duplicar`, aoEscolher: () => abrirCopia(l) }
        : a === 'reativar'
          ? { id: 'reativar', rotulo: 'Reativar', testId: `cadastros-trade.${cadastro}.reativar`, aoEscolher: () => reativarLinha(l) }
          : { id: 'inativar', rotulo: 'Inativar', perigo: true, testId: `cadastros-trade.${cadastro}.inativar`, aoEscolher: () => setConfirmar(l) },
    );
  const erroDaAcao = desativar.isError ? desativar.error : reativar.isError && !editando ? reativar.error : null;

  return (
    <div className="w-full max-w-[1180px]" data-testid="cadastros-trade.tela">
      <ListaCadastro<LinhaDoCadastro>
        testId="cadastros-trade.lista"
        titulo="Cadastros de trade"
        topo={
          <>
            <div role="tablist" aria-label="Cadastros de trade" className="flex flex-wrap gap-1 border-b border-line">
              {ABAS_CADASTRO.map((a) => (
                <button
                  key={a}
                  type="button"
                  role="tab"
                  aria-selected={aba === a}
                  data-testid={`cadastros-trade.aba-${a}`}
                  onClick={() => mudar(a, inativos)}
                  className={cx('-mb-px min-h-[44px] border-b-2 px-4 text-[15px] font-semibold', aba === a ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
                  {rotuloComContagem(ROTULO_ABA[a], contagem[a])}
                </button>
              ))}
            </div>
            {aba === 'concorrentes' && <AvisoMarcas />}
            {erroDaAcao !== null && <Notice tone="danger">{errorMessage(erroDaAcao)}</Notice>}
            {lista.isError && <Notice tone="danger">{errorMessage(lista.error)}</Notice>}
          </>
        }
        busca={{ rotulo: textos.buscar, valor: busca, aoMudar: setBusca, testId: 'cadastros-trade.busca' }}
        filtrado={busca.trim() !== ''}
        carregando={lista.isPending}
        vazio={textos.vazio}
        vazioComFiltro={textos.vazioComFiltro}
        tabela={{
          rotulo: ROTULO_ABA[aba],
          testId: `cadastros-trade.${cadastro}.tabela`,
          colunas,
          linhas: visiveis,
          chave: (l) => l.id,
          acaoPrincipal: pode
            ? (l) => (acoesDaLinha(cadastro, l, pode).principal ? { id: 'editar', rotulo: 'Editar', testId: `cadastros-trade.${cadastro}.editar.${l.id}`, aoEscolher: () => abrirEdicao(l) } : null)
            : undefined,
          acoesExtras: pode ? extrasDaLinha : undefined,
          resumo: (l) => resumoDaLinha(cadastro, l, apoio),
          esmaecida: (l) => seloDeInativo(cadastro, l) !== null,
        }}
        rodape={{ acoes: acoesDaPagina, novo: pode ? { aoClicar: abrirNovo, testId: `cadastros-trade.${cadastro}.novo` } : undefined }}
      />
      {editando && (
        <JanelaDoCadastro
          key={editando.id}
          cadastro={cadastro}
          estado={editando}
          categorias={categorias.data ?? []}
          concorrentes={concorrentes.data ?? []}
          aoFechar={() => setEditando(null)}
          aoGravar={() => {
            toast('success', textoDeSalvo(textos.registro, textos.fem ? 'f' : 'm'));
            setEditando(null);
          }}
        />
      )}
      <ConfirmarExclusao
        open={confirmar !== null}
        acao="Inativar"
        objeto={textos.objeto}
        nome={confirmar ? nomeDaLinha(cadastro, confirmar, apoio) : ''}
        executando={desativar.isPending}
        testId={`cadastros-trade.${cadastro}.confirmar`}
        onClose={() => setConfirmar(null)}
        aoConfirmar={() => {
          if (!confirmar) return;
          desativar.mutate(confirmar.id, {
            onSuccess: () => {
              toast('success', textos.inativado);
              setConfirmar(null);
            },
            onError: () => setConfirmar(null),
          });
        }}
      />
    </div>
  );
}

/** T-0113 (ADR 0034): as marcas concorrentes são do Catálogo; aqui só o aviso, sem cadastro (a aba de produtos usa a lista). */
function AvisoMarcas() {
  const { link } = avisoMarcas(usePode(ACAO_MARCAS));
  return (
    <Notice tone="info">
      <span data-testid="cadastros-trade.aviso-marcas">
        {link ? (
          <>
            Cadastre a marca em{' '}
            <a className="font-semibold underline" href="/catalogo/marcas" data-testid="cadastros-trade.link-marcas">
              Catálogo → Marcas concorrentes
            </a>
            .
          </>
        ) : (
          'A marca é cadastrada em Catálogo → Marcas concorrentes.'
        )}
      </span>
    </Notice>
  );
}

type Coluna = ColunaDaTabela<LinhaDoCadastro>;

/** Colunas de cada cadastro (§P2: no máximo 6 de prioridade 1 e 2; "Atualizado em" é 3). A primeira é o nome, com o selo só se inativo. */
function colunasDoCadastro(
  cadastro: CadastroGravavel,
  { fuso, categorias, concorrentes, apoio }: { fuso: string; categorias: ReadonlyMap<string, string>; concorrentes: ReadonlyMap<string, string>; apoio: ApoioDaLista },
): Coluna[] {
  const cat = (id: unknown) => (typeof id === 'string' ? (categorias.get(id) ?? '—') : '—');
  const idTexto = (v: unknown) => (typeof v === 'string' && v ? v : '—');
  const concorrente = (l: LinhaDoCadastro) => (typeof l.concorrente_id === 'string' ? (concorrentes.get(l.concorrente_id) ?? '—') : '—');
  /** Primeira coluna: o nome do registro; o selo "Inativo(a)" só quando é a exceção. */
  const nome = (titulo: string, mono = false): Coluna => ({
    id: 'nome',
    titulo,
    celula: (l) => {
      const selo = seloDeInativo(cadastro, l);
      return (
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {mono ? <span className="font-mono text-[12px]">{nomeDaLinha(cadastro, l, apoio)}</span> : nomeDaLinha(cadastro, l, apoio)}
          {selo && <SeloSituacao selos={[{ tom: 'neutral', texto: selo }]} />}
        </span>
      );
    },
    texto: (l) => nomeDaLinha(cadastro, l, apoio),
  });
  const atualizado: Coluna = { id: 'atualizado', titulo: 'Atualizado em', prioridade: 3, celula: (l) => formatDateTime(l.updated_at, fuso), texto: (l) => formatDateTime(l.updated_at, fuso), largura: '150px' };
  const alvo: Coluna = { id: 'alvo', titulo: 'Vale para', celula: (l) => rotuloAlvo(l), texto: (l) => (typeof l.cliente_id === 'string' ? `Loja ${l.cliente_id}` : rotuloAlvo(l)) };
  const vigencia: Coluna = { id: 'vigencia', titulo: 'Vigência', prioridade: 2, celula: (l) => rotuloVigencia(l), texto: (l) => rotuloVigencia(l) };
  switch (cadastro) {
    case 'checklist_loja':
      return [
        nome('Checklist'),
        { id: 'etapas', titulo: 'Etapas', numero: true, celula: (l) => etapasDaLinha(l).total, largura: '90px' },
        { id: 'obrigatorias', titulo: 'Obrigatórias', numero: true, prioridade: 2, celula: (l) => etapasDaLinha(l).obrigatorias, largura: '120px' },
        alvo,
        vigencia,
        atualizado,
      ];
    case 'categoria_gondola':
      return [nome('Categoria'), { id: 'ordem', titulo: 'Ordem', numero: true, celula: (l) => String(l.ordem), largura: '90px' }, atualizado];
    case 'meta_share':
      return [nome('Categoria'), { id: 'meta', titulo: 'Meta', numero: true, celula: (l) => pctBr(l.meta_pct), largura: '90px' }, alvo, vigencia, atualizado];
    case 'mix_obrigatorio':
      return [
        nome('Produto (id)', true),
        { id: 'categoria', titulo: 'Categoria', celula: (l) => cat(l.categoria_gondola_id), texto: (l) => cat(l.categoria_gondola_id) },
        { ...alvo, prioridade: 2 },
        vigencia,
        atualizado,
      ];
    case 'produto_concorrente':
      return [
        nome('Produto do concorrente'),
        { id: 'concorrente', titulo: 'Concorrente', celula: concorrente, texto: concorrente },
        { id: 'produto_nosso', titulo: 'Produto nosso (id)', prioridade: 2, celula: (l) => <span className="font-mono text-[12px]">{idTexto(l.produto_id)}</span>, texto: (l) => idTexto(l.produto_id) },
        atualizado,
      ];
  }
}

/** A janela média de Novo, Editar e Duplicar (F5): sem abas, os grupos têm menos de 6 campos; pares curtos lado a lado. */
function JanelaDoCadastro({ cadastro, estado, categorias, concorrentes, aoFechar, aoGravar }: {
  cadastro: CadastroGravavel;
  estado: EstadoDaJanela;
  categorias: readonly LinhaDoCadastro[];
  concorrentes: readonly LinhaDoCadastro[];
  aoFechar: () => void;
  aoGravar: () => void;
}) {
  const textos = textosDoCadastro(cadastro);
  const [f, setF] = useState<FormCadastro>(estado.form);
  const [tentou, setTentou] = useState(false);
  const gravar = useGravarCadastro(cadastro);
  const muda = (patch: Partial<FormCadastro>) => setF((x) => ({ ...x, ...patch }));
  const comAlvo = cadastro === 'checklist_loja' || cadastro === 'meta_share' || cadastro === 'mix_obrigatorio';
  const comNome = cadastro !== 'meta_share' && cadastro !== 'mix_obrigatorio';
  const categoriasVivas = categorias.filter((c) => !c.deleted_at);
  const concorrentesVivos = concorrentes.filter((c) => !c.deleted_at && c.ativo !== false); // seletor: só marcas ativas
  // o erro só aparece depois da 1ª tentativa de salvar (§P8.3) e acompanha a correção
  const erros = tentou ? errosDoForm(cadastro, f, estado.id) : SEM_ERROS;
  const erro = (c: CampoDoForm) => erros.campos[c];
  const invalido = (c: CampoDoForm) => (erro(c) ? true : undefined);
  const alterado = JSON.stringify(f) !== JSON.stringify(estado.form);

  const salvar = () => {
    setTentou(true);
    const e = errosDoForm(cadastro, f, estado.id);
    if (Object.keys(e.campos).length > 0 || e.gerais.length > 0) return;
    gravar.mutate({ corpo: corpoDoForm(cadastro, f, estado.id) as { id: string } & Record<string, unknown>, nova: estado.nova }, { onSuccess: aoGravar });
  };
  const mudaEtapa = (i: number, patch: Partial<EtapaForm>) => muda({ etapas: f.etapas.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const moverEtapa = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= f.etapas.length) return;
    const e = [...f.etapas];
    [e[i], e[j]] = [e[j]!, e[i]!];
    muda({ etapas: e });
  };
  const par = 'grid grid-cols-2 gap-3 max-sm:grid-cols-1';

  return (
    <JanelaCadastro
      open
      testId="cadastros-trade.janela"
      titulo={estado.nova ? textos.novo : textos.editar}
      tamanho="media"
      alterado={alterado}
      salvando={gravar.isPending}
      aoSalvar={salvar}
      onClose={aoFechar}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); salvar(); }}>
        {(erros.gerais.length > 0 || gravar.isError) && (
          <Notice tone="danger">
            <ul className="m-0 list-none p-0" data-testid="cadastros-trade.problemas">
              {erros.gerais.map((p) => <li key={p}>{p}</li>)}
              {gravar.isError && <li>{errorMessage(gravar.error)}</li>}
            </ul>
          </Notice>
        )}
        {comNome && (
          <CampoFormulario rotulo="Nome" erro={erro('nome')}>
            <input className={CLASSE_CAMPO} aria-invalid={invalido('nome')} data-testid="cadastros-trade.campo-nome" value={f.nome} maxLength={cadastro === 'produto_concorrente' ? 200 : 120} onChange={(e) => muda({ nome: e.target.value })} />
          </CampoFormulario>
        )}
        {cadastro === 'categoria_gondola' && (
          <CampoFormulario rotulo="Ordem na lista" erro={erro('ordem')}>
            <input className={CLASSE_CAMPO} aria-invalid={invalido('ordem')} type="number" min={0} step={1} value={f.ordem} onChange={(e) => muda({ ordem: e.target.value })} />
          </CampoFormulario>
        )}
        {cadastro === 'produto_concorrente' && (
          <div className={par}>
            <CampoFormulario rotulo="Concorrente" erro={erro('concorrente_id')}>
              <select className={CLASSE_CAMPO} aria-invalid={invalido('concorrente_id')} value={f.concorrente_id} data-testid="cadastros-trade.campo-concorrente" onChange={(e) => muda({ concorrente_id: e.target.value })}>
                <option value="">Escolha…</option>
                {ordenarPorRotulo(concorrentesVivos, (c) => String(c.nome)).map((c) => <option key={c.id} value={c.id}>{String(c.nome)}</option>)}
              </select>
            </CampoFormulario>
            <CampoFormulario rotulo="Produto nosso comparado (identificador)" opcional erro={erro('produto_id')}>
              <input className={CLASSE_CAMPO} aria-invalid={invalido('produto_id')} value={f.produto_id} onChange={(e) => muda({ produto_id: e.target.value })} />
            </CampoFormulario>
          </div>
        )}
        {cadastro === 'mix_obrigatorio' && (
          <CampoFormulario rotulo="Produto (identificador do cadastro de produtos)" erro={erro('produto_id')}>
            <input className={CLASSE_CAMPO} aria-invalid={invalido('produto_id')} data-testid="cadastros-trade.campo-produto" value={f.produto_id} onChange={(e) => muda({ produto_id: e.target.value })} />
          </CampoFormulario>
        )}
        {(cadastro === 'meta_share' || cadastro === 'mix_obrigatorio' || cadastro === 'produto_concorrente') && (
          <div className={cadastro === 'meta_share' ? par : undefined}>
            <CampoFormulario rotulo="Categoria" opcional={cadastro !== 'meta_share'} erro={erro('categoria_gondola_id')}>
              <select className={CLASSE_CAMPO} aria-invalid={invalido('categoria_gondola_id')} value={f.categoria_gondola_id} data-testid="cadastros-trade.campo-categoria" onChange={(e) => muda({ categoria_gondola_id: e.target.value })}>
                <option value="">{cadastro === 'meta_share' ? 'Escolha…' : 'Nenhuma'}</option>
                {ordenarPorRotulo(categoriasVivas, (c) => String(c.nome)).map((c) => <option key={c.id} value={c.id}>{String(c.nome)}</option>)}
              </select>
            </CampoFormulario>
            {cadastro === 'meta_share' && (
              <CampoFormulario rotulo="Meta de share (%), de 0 a 100" erro={erro('meta_pct')}>
                <input className={CLASSE_CAMPO} aria-invalid={invalido('meta_pct')} inputMode="decimal" data-testid="cadastros-trade.campo-meta" value={f.meta_pct} onChange={(e) => muda({ meta_pct: e.target.value })} />
              </CampoFormulario>
            )}
          </div>
        )}
        {comAlvo && (
          <>
            <div className={par}>
              <CampoFormulario rotulo="Vale para">
                <select className={CLASSE_CAMPO} value={f.alvo_tipo} data-testid="cadastros-trade.campo-alvo" onChange={(e) => muda({ alvo_tipo: e.target.value as FormCadastro['alvo_tipo'], alvo_valor: '' })}>
                  <option value="todas">Todas as lojas</option>
                  <option value="segmento">Um segmento (canal)</option>
                  <option value="loja">Uma loja</option>
                </select>
              </CampoFormulario>
              {f.alvo_tipo !== 'todas' && (
                <CampoFormulario rotulo={f.alvo_tipo === 'loja' ? 'Loja (identificador do cadastro de clientes)' : 'Segmento'} erro={erro('alvo_valor')}>
                  <input className={CLASSE_CAMPO} aria-invalid={invalido('alvo_valor')} value={f.alvo_valor} onChange={(e) => muda({ alvo_valor: e.target.value })} />
                </CampoFormulario>
              )}
            </div>
            <div className={par}>
              <CampoFormulario rotulo="Vigência: início" erro={erro('vigencia_inicio')}>
                <input className={CLASSE_CAMPO} aria-invalid={invalido('vigencia_inicio')} type="date" data-testid="cadastros-trade.campo-vigencia-inicio" value={f.vigencia_inicio} onChange={(e) => muda({ vigencia_inicio: e.target.value })} />
              </CampoFormulario>
              <CampoFormulario rotulo="Vigência: fim" opcional erro={erro('vigencia_fim')}>
                <input className={CLASSE_CAMPO} aria-invalid={invalido('vigencia_fim')} type="date" value={f.vigencia_fim} onChange={(e) => muda({ vigencia_fim: e.target.value })} />
              </CampoFormulario>
            </div>
          </>
        )}
        {cadastro === 'checklist_loja' && (
          <fieldset className="flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 text-[13px] font-semibold text-ink">Etapas ({contagemDasEtapas(f.etapas).total})</legend>
            {f.etapas.map((e, i) => (
              <div key={e.id} className="flex flex-wrap items-end gap-2" data-testid="cadastros-trade.etapa">
                <CampoFormulario rotulo={`Etapa ${i + 1}`} className="min-w-[130px] flex-1">
                  <input className={CLASSE_CAMPO} aria-invalid={erro('etapas') && !e.rotulo.trim() ? true : undefined} value={e.rotulo} maxLength={200} onChange={(x) => mudaEtapa(i, { rotulo: x.target.value })} />
                </CampoFormulario>
                <CampoFormulario rotulo="Tipo" className="w-[130px] shrink-0 max-sm:w-full">
                  <select className={CLASSE_CAMPO} value={e.tipo} onChange={(x) => mudaEtapa(i, { tipo: x.target.value })}>
                    {Object.entries(TIPOS_ETAPA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </CampoFormulario>
                <label className="flex min-h-[44px] items-center gap-1.5 text-[13px] font-semibold">
                  <input type="checkbox" checked={e.obrigatoria} onChange={(x) => mudaEtapa(i, { obrigatoria: x.target.checked })} /> Obrigatória
                </label>
                <Button size="sm" type="button" aria-label={`Subir etapa ${i + 1}`} onClick={() => moverEtapa(i, -1)}>↑</Button>
                <Button size="sm" type="button" aria-label={`Descer etapa ${i + 1}`} onClick={() => moverEtapa(i, 1)}>↓</Button>
                <Button size="sm" type="button" aria-label={`Excluir etapa ${i + 1}`} onClick={() => muda({ etapas: f.etapas.filter((_, j) => j !== i) })}>Excluir</Button>
              </div>
            ))}
            {erro('etapas') && <span className="text-[12px] text-danger">{erro('etapas')}</span>}
            <Button size="sm" type="button" data-testid="cadastros-trade.nova-etapa" onClick={() => muda({ etapas: [...f.etapas, { id: novoId(), rotulo: '', tipo: 'marcar', obrigatoria: false }] })}>
              + Etapa
            </Button>
          </fieldset>
        )}
      </form>
    </JanelaCadastro>
  );
}
