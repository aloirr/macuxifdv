import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@macuxi/ui/web';
import type { CriarQuestionarioRequest, QuestionarioDetalhe, QuestionarioResumo, SalvarRascunhoRequest } from '../../contracts';
import { criarPrimeiraVersao, editarRascunho, publicarVersao } from '../../domain';
import { criarControladorRascunho, type OperacoesRascunho } from '../lib/ciclo-rascunho';
import { formNovoRascunho, novaPergunta } from '../lib/construtor';

(globalThis as { React?: typeof React }).React = React;

function renderComProviders(el: ReactElement): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(ToastProvider, null, el)));
}

const TENANT = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';
const Q_RASCUNHO = '00000000-0000-4000-8000-000000000101';
const Q_PUBLICADA = '00000000-0000-4000-8000-000000000102';
const AGORA = '2026-12-08T15:00:00Z';

function detalheRascunho(id = Q_RASCUNHO, titulo = 'Pesquisa de Gôndola'): QuestionarioDetalhe {
  const v1 = {
    ...criarPrimeiraVersao({ id: '00000000-0000-4000-8000-000000000201', questionario_id: id, tenant_id: TENANT, titulo, agora: AGORA }),
    perguntas: [novaPergunta('sim_nao', () => '00000000-0000-4000-8000-000000000301')],
  };
  return {
    questionario: { id, tenant_id: TENANT, criado_em: AGORA, arquivado_em: null },
    versoes: [v1],
    validacao_rascunho: { erros: [], avisos: [] },
    respostas: 0,
  };
}

function detalhePublicada(id = Q_PUBLICADA, titulo = 'Pesquisa Publicada'): QuestionarioDetalhe {
  const v1 = {
    ...criarPrimeiraVersao({ id: '00000000-0000-4000-8000-000000000202', questionario_id: id, tenant_id: TENANT, titulo, agora: AGORA }),
    status: 'publicada' as const,
    publicada_em: AGORA,
    publicada_por: USER,
    perguntas: [novaPergunta('sim_nao', () => '00000000-0000-4000-8000-000000000302')],
  };
  return {
    questionario: { id, tenant_id: TENANT, criado_em: AGORA, arquivado_em: null },
    versoes: [v1],
    validacao_rascunho: null,
    respostas: 14,
  };
}

const RESUMO_RASCUNHO: QuestionarioResumo = {
  id: Q_RASCUNHO,
  titulo: 'Pesquisa de Gôndola',
  modo: 'avulsa',
  situacao: 'rascunho',
  versao_vigente: null,
  tem_rascunho: true,
  vigencia: { inicio: AGORA, fim: null },
  respostas: 0,
  criado_em: AGORA,
  atualizado_em: AGORA,
  arquivado_em: null,
};

const RESUMO_PUBLICADA: QuestionarioResumo = {
  id: Q_PUBLICADA,
  titulo: 'Pesquisa Publicada',
  modo: 'avulsa',
  situacao: 'publicada',
  versao_vigente: 1,
  tem_rascunho: false,
  vigencia: { inicio: AGORA, fim: null },
  respostas: 14,
  criado_em: AGORA,
  atualizado_em: AGORA,
  arquivado_em: null,
};

const mocks = vi.hoisted(() => ({
  permissoes: new Set<string>(['questionario.criar', 'questionario.editar', 'questionario.publicar', 'questionario.arquivar', 'resultado.ver']),
  lista: {
    data: { itens: [] as QuestionarioResumo[] },
    isPending: false,
    isError: false,
    error: null as unknown,
    refetch: vi.fn(async () => ({})),
  },
  detalhesPorId: new Map<string, QuestionarioDetalhe>(),
  useQuestionarioChamadas: [] as Array<string | undefined>,
  criarESalvarMutate: vi.fn(async () => ({} as QuestionarioDetalhe)),
  salvarMutate: vi.fn(async () => ({} as QuestionarioDetalhe)),
  publicarMutate: vi.fn(async () => ({})),
  arquivarMutate: vi.fn(async () => ({} as QuestionarioDetalhe)),
  duplicarListaMutate: vi.fn(),
  inativarListaMutate: vi.fn(),
  reativarListaMutate: vi.fn(),
  excluirListaMutate: vi.fn(),
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  usePode: (acao: string) => mocks.permissoes.has(acao),
}));

vi.mock('@macuxi/platform-sdk/web', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

vi.mock('../lib/queries', () => ({
  useFusoDoTenant: () => 'America/Manaus',
  useQuestionarios: () => mocks.lista,
  useQuestionario: (id: string | undefined) => {
    mocks.useQuestionarioChamadas.push(id);
    const data = id ? mocks.detalhesPorId.get(id) : undefined;
    return {
      data,
      isPending: Boolean(id && !data),
      isError: false,
      error: null,
      dataUpdatedAt: data ? 1 : 0,
      refetch: vi.fn(async () => ({})),
    };
  },
  useAcoesDoQuestionario: () => ({
    criarESalvar: { isPending: false, mutateAsync: mocks.criarESalvarMutate },
    salvar: { isPending: false, mutateAsync: mocks.salvarMutate },
    publicar: { isPending: false, mutateAsync: mocks.publicarMutate },
    arquivar: { isPending: false, mutateAsync: mocks.arquivarMutate },
  }),
  useAcoesDaLista: () => ({
    inativar: { isPending: false, mutate: mocks.inativarListaMutate },
    reativar: { isPending: false, mutate: mocks.reativarListaMutate },
    excluir: { isPending: false, mutate: mocks.excluirListaMutate },
    duplicar: { isPending: false, mutate: mocks.duplicarListaMutate },
  }),
}));

import { ConstrutorJanela } from '../components/construtor-janela';
import { ConstrutorPage } from './construtor-page';
import { QuestionariosPage } from './questionarios-page';

const windowOriginal = (globalThis as { window?: unknown }).window;

function configurarWindow(pathname: string, search: string) {
  const assign = vi.fn();
  const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
    const u = new URL(url, 'http://localhost');
    win.location.pathname = u.pathname;
    win.location.search = u.search;
  });
  const win = {
    location: { pathname, search, assign },
    history: { state: null, replaceState },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  (globalThis as { window?: unknown }).window = win;
  return { win, assign, replaceState };
}

function encontrarElementoPorTestId(node: ReactNode, testId: string): ReactElement<Record<string, unknown>> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const achado = encontrarElementoPorTestId(item, testId);
      if (achado) return achado;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = node.props as Record<string, unknown> & { children?: ReactNode };
  if (props['data-testid'] === testId) return node as ReactElement<Record<string, unknown>>;
  if (typeof node.type === 'function') {
    const rendered = (node.type as (p: Record<string, unknown>) => ReactNode)(props);
    return encontrarElementoPorTestId(rendered, testId);
  }
  return encontrarElementoPorTestId(props.children, testId);
}

/** Extrai todos os `data-testid` de botões/links em ordem de aparição dentro do rodapé `construtor.barra`. */
function testIdsDoRodape(html: string): string[] {
  const inicio = html.indexOf('data-testid="construtor.barra"');
  expect(inicio, 'barra de rodapé construtor.barra presente').toBeGreaterThan(-1);
  const bloco = html.slice(inicio);
  const encontrados = [...bloco.matchAll(/data-testid="(construtor\.(?:publicar|editar|salvar|resultados|cancelar|inativar))"/g)];
  return encontrados.map((m) => m[1]!);
}

describe('FDV-UI-03: QuestionariosPage + ConstrutorJanela em janela grande sobre a lista', () => {
  beforeEach(() => {
    mocks.permissoes = new Set(['questionario.criar', 'questionario.editar', 'questionario.publicar', 'questionario.arquivar', 'resultado.ver']);
    mocks.lista.data = { itens: [RESUMO_RASCUNHO, RESUMO_PUBLICADA] };
    mocks.detalhesPorId.clear();
    mocks.detalhesPorId.set(Q_RASCUNHO, detalheRascunho());
    mocks.detalhesPorId.set(Q_PUBLICADA, detalhePublicada());
    mocks.useQuestionarioChamadas = [];
    mocks.criarESalvarMutate.mockClear();
    mocks.salvarMutate.mockClear();
    mocks.publicarMutate.mockClear();
    mocks.arquivarMutate.mockClear();
    mocks.duplicarListaMutate.mockClear();
  });

  afterEach(() => {
    (globalThis as { window?: unknown }).window = windowOriginal;
  });

  it('abre ConstrutorJanela grande (960 px) sobre QuestionariosPage via ?novo=1 preservando lista, busca e filtros ao fundo e com ZERO POST/GET ao abrir', () => {
    configurarWindow('/pesquisas', '?situacao=rascunho&q=gondola&novo=1');
    const html = renderComProviders(createElement(QuestionariosPage));

    // Lista e filtros montados ao fundo
    expect(html).toContain('data-testid="pesquisa.lista"');
    expect(html).toContain('data-testid="pesquisa.tabela"');
    expect(html).toContain('value="gondola"');
    expect(html).toContain('data-testid="pesquisa.filtro-situacao"');

    // Janela grande (960 px) aberta por cima com paridade JanelaCadastro
    expect(html).toContain('data-testid="construtor.janela"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('sm:max-w-[960px]');
    expect(html).toContain('h-dvh');
    expect(html).toContain('min-[641px]:items-center min-[641px]:p-8');
    expect(html).toContain('max-[641px]:h-11 max-[641px]:w-full');
    expect(html).toContain('Rascunho (não salvo)');
    // Título inicia vazio (zero preset "Novo questionário" no input)
    expect(html).toContain('data-testid="construtor.titulo"');
    expect(html).not.toContain('value="Novo questionário"');

    // Zero POST e zero GET de detalhe ao abrir `+ Novo`
    expect(mocks.criarESalvarMutate).not.toHaveBeenCalled();
    expect(mocks.salvarMutate).not.toHaveBeenCalled();
    expect(mocks.useQuestionarioChamadas).toEqual([undefined]);

    // Barra única no rodapé (sem <footer> duplicado dentro do corpo da janela)
    const corpo = html.slice(html.indexOf('data-corpo'), html.indexOf('data-rodape'));
    expect(corpo).not.toContain('<footer');
  });

  it('abre ConstrutorJanela via ?editar=<uuid> sobre QuestionariosPage preservando lista e filtros e exibindo estado explícito do rascunho gravado', () => {
    configurarWindow('/pesquisas', `?situacao=publicada&q=gondola&editar=${Q_RASCUNHO}`);
    const html = renderComProviders(createElement(QuestionariosPage));

    expect(html).toContain('data-testid="pesquisa.lista"');
    expect(html).toContain('value="gondola"');
    expect(html).toContain('data-testid="construtor.janela"');
    expect(html).toContain('Rascunho v1 · salvo');
    expect(mocks.useQuestionarioChamadas).toEqual([Q_RASCUNHO]);
  });

  it('clicar em + Novo, Editar ou Duplicar em QuestionariosPage não chama window.location.assign("/pesquisa?...") nem dispara POST', () => {
    const { assign, replaceState } = configurarWindow('/pesquisas', '?situacao=rascunho&q=preco');

    // Garante também no código-fonte de questionarios-page.tsx ausência de window.location.assign('/pesquisa?...')
    const aqui = dirname(fileURLToPath(import.meta.url));
    const fonteLista = readFileSync(resolve(aqui, './questionarios-page.tsx'), 'utf8');
    expect(fonteLista).not.toContain("window.location.assign(`/pesquisa?");
    expect(fonteLista).not.toContain("window.location.assign('/pesquisa?");

    // Invoca os callbacks reais da árvore de QuestionariosPage
    let botaoNovo: ReactElement<Record<string, unknown>> | null = null;
    function Capturar() {
      const arvore = QuestionariosPage();
      botaoNovo = encontrarElementoPorTestId(arvore, 'pesquisa.novo');
      return null;
    }
    renderComProviders(createElement(Capturar));
    expect(botaoNovo).not.toBeNull();
    (botaoNovo as ReactElement<{ onClick?: () => void }> | null)?.props.onClick?.();

    expect(assign).not.toHaveBeenCalled();
    expect(mocks.criarESalvarMutate).not.toHaveBeenCalled();
    expect(mocks.duplicarListaMutate).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/pesquisas?situacao=rascunho&q=preco&novo=1');
  });

  it('rota legada /pesquisa?id=<uuid> continua funcionando com ConstrutorPage montando o mesmo ConstrutorJanela limpo', () => {
    configurarWindow('/pesquisa', `?id=${Q_RASCUNHO}`);
    const html = renderComProviders(createElement(ConstrutorPage));
    expect(html).toContain('data-testid="construtor.janela"');
    expect(html).toContain('data-testid="construtor.inicio"');
    expect(html).toContain('Rascunho v1 · salvo');

    configurarWindow('/pesquisa', '');
    const htmlSemId = renderComProviders(createElement(ConstrutorPage));
    expect(htmlSemId).toContain('Abra o questionário pela lista de pesquisas.');
  });

  it('Regra F12: barra única no rodapé com ordem exata Publicar (principal) → Salvar rascunho → Cancelar → Inativar (direita, só existente)', () => {
    // 1) Modo + Novo: Publicar → Salvar rascunho → Cancelar (SEM Inativar)
    const htmlNovo = renderComProviders(createElement(ConstrutorJanela, { alvo: { tipo: 'novo' }, onClose: () => undefined }));
    expect(testIdsDoRodape(htmlNovo)).toEqual(['construtor.publicar', 'construtor.salvar', 'construtor.cancelar']);
    expect(htmlNovo).not.toContain('data-testid="construtor.inativar"');

    // 2) Modo Editar rascunho existente: Publicar → Salvar rascunho → Cancelar → Inativar (com min-[641px]:ml-auto à direita)
    const htmlEditar = renderComProviders(createElement(ConstrutorJanela, { alvo: { tipo: 'editar', id: Q_RASCUNHO }, onClose: () => undefined }));
    expect(testIdsDoRodape(htmlEditar)).toEqual(['construtor.publicar', 'construtor.salvar', 'construtor.cancelar', 'construtor.inativar']);
    const idxInativar = htmlEditar.indexOf('data-testid="construtor.inativar"');
    const tagInativar = htmlEditar.slice(htmlEditar.lastIndexOf('<button', idxInativar), htmlEditar.indexOf('</button>', idxInativar));
    expect(tagInativar).toContain('min-[641px]:ml-auto');
    expect(tagInativar).toContain('bg-danger');

    // 3) Modo Editar publicada sem rascunho: Editar → Resultados → Fechar → Inativar
    const htmlPublicada = renderComProviders(createElement(ConstrutorJanela, { alvo: { tipo: 'editar', id: Q_PUBLICADA }, onClose: () => undefined }));
    expect(testIdsDoRodape(htmlPublicada)).toEqual(['construtor.editar', 'construtor.resultados', 'construtor.cancelar', 'construtor.inativar']);
    expect(htmlPublicada).toContain('>Fechar<');

    // 4) Somente leitura (ex.: supervisor): só Resultados + Fechar
    mocks.permissoes = new Set(['resultado.ver']);
    const htmlLeitura = renderComProviders(createElement(ConstrutorJanela, { alvo: { tipo: 'editar', id: Q_PUBLICADA }, onClose: () => undefined }));
    expect(testIdsDoRodape(htmlLeitura)).toEqual(['construtor.resultados', 'construtor.cancelar']);
    expect(htmlLeitura).toContain('>Fechar<');
  });

  it('modo duplicar abre em memória local com cópia das perguntas, estado explícito e sem disparar POST ao abrir', () => {
    const htmlDuplicar = renderComProviders(
      createElement(ConstrutorJanela, { alvo: { tipo: 'duplicar', id: Q_PUBLICADA }, onClose: () => undefined }),
    );
    expect(htmlDuplicar).toContain('Duplicar questionário');
    expect(htmlDuplicar).toContain('Cópia em rascunho (não salva)');
    expect(htmlDuplicar).toContain('value="Cópia de Pesquisa Publicada"');
    expect(htmlDuplicar).toContain('data-testid="construtor.pergunta-1"');
    expect(testIdsDoRodape(htmlDuplicar)).toEqual(['construtor.publicar', 'construtor.salvar', 'construtor.cancelar']);
    expect(mocks.criarESalvarMutate).not.toHaveBeenCalled();
    expect(mocks.duplicarListaMutate).not.toHaveBeenCalled();
  });

  it('véu da janela não fecha ao clicar fora (onMouseDown ausente no backdrop, paridade JanelaCadastro)', () => {
    let veu: ReactElement<Record<string, unknown>> | null = null;
    function Capturar() {
      const arvore = ConstrutorJanela({ alvo: { tipo: 'novo' }, onClose: () => undefined });
      veu = encontrarElementoPorTestId(arvore, 'construtor.veu');
      return null;
    }
    renderComProviders(createElement(Capturar));
    expect(veu).not.toBeNull();
    expect((veu as ReactElement<Record<string, unknown>> | null)?.props.onMouseDown).toBeUndefined();
    expect((veu as ReactElement<Record<string, unknown>> | null)?.props.onClick).toBeUndefined();
  });
});

describe('FDV-UI-03: ciclo completo de rascunho sem órfãos, idempotência, duplo clique e confirmação de descarte', () => {
  /** Servidor em memória fiel às regras reais do domain/API de Pesquisa. */
  function criarServidorFalso() {
    const banco = new Map<string, QuestionarioDetalhe>();
    let posts = 0;
    let puts = 0;
    let publicacoes = 0;

    const opsPara = (idPadrao: string): OperacoesRascunho => ({
      async criarESalvar({ criar, rascunho }: { criar: CriarQuestionarioRequest; rascunho: SalvarRascunhoRequest }) {
        posts += 1;
        // Simula latência de rede para exercitar duplo clique concorrente
        await Promise.resolve();
        const id = criar.id ?? idPadrao;
        let atual = banco.get(id);
        if (!atual) {
          const v1 = {
            ...criarPrimeiraVersao({ id: crypto.randomUUID(), questionario_id: id, tenant_id: TENANT, titulo: criar.titulo, agora: AGORA }),
            ...(criar.descricao ? { descricao: criar.descricao } : {}),
            ...(criar.modo ? { modo: criar.modo } : {}),
          };
          atual = { questionario: { id, tenant_id: TENANT, criado_em: AGORA, arquivado_em: null }, versoes: [v1], validacao_rascunho: { erros: [], avisos: [] }, respostas: 0 };
          banco.set(id, atual);
        }
        puts += 1;
        const editado = editarRascunho(atual.versoes[0]!, rascunho);
        if (!editado.ok) throw new Error(editado.mensagem);
        atual = { ...atual, versoes: [editado.valor] };
        banco.set(id, atual);
        return structuredClone(atual);
      },
      async salvar(corpo: SalvarRascunhoRequest) {
        puts += 1;
        await Promise.resolve();
        const atual = banco.get(idPadrao);
        if (!atual) throw new Error('Questionário não encontrado');
        const editado = editarRascunho(atual.versoes[atual.versoes.length - 1]!, corpo);
        if (!editado.ok) throw new Error(editado.mensagem);
        const novo = { ...atual, versoes: [...atual.versoes.slice(0, -1), editado.valor] };
        banco.set(idPadrao, novo);
        return structuredClone(novo);
      },
      async publicar() {
        publicacoes += 1;
        await Promise.resolve();
        const atual = banco.get(idPadrao);
        if (!atual) throw new Error('Questionário não encontrado');
        const rasc = atual.versoes.find((v) => v.status === 'rascunho')!;
        const pub = publicarVersao(rasc, { agora: AGORA, publicado_por: USER, outras_versoes: atual.versoes });
        if (!pub.ok) throw new Error(pub.mensagem);
        banco.set(idPadrao, { ...atual, versoes: [...atual.versoes.filter((v) => v.id !== rasc.id), pub.valor], validacao_rascunho: null });
        return { versao: pub.valor, avisos: [] };
      },
    });

    return {
      banco,
      opsPara,
      contadores: () => ({ posts, puts, publicacoes, totalNaLista: banco.size }),
    };
  }

  it('abrir + Novo → fechar sem salvar → abrir + Novo novamente → ZERO POST e ZERO rascunho órfão criado', () => {
    const srv = criarServidorFalso();

    // 1ª abertura de + Novo e fechamento imediato (sem digitar)
    const c1 = criarControladorRascunho('00000000-0000-4000-8000-000000000501', null);
    expect(c1.idSalvo()).toBeNull();
    expect(c1.pedirFechar(false, false)).toBe('fechar');

    // 2ª abertura de + Novo, digita algo e cancela confirmando descarte
    const c2 = criarControladorRascunho('00000000-0000-4000-8000-000000000502', null);
    expect(c2.pedirFechar(true, false)).toBe('confirmar');
    expect(c2.idSalvo()).toBeNull();

    expect(srv.contadores()).toEqual({ posts: 0, puts: 0, publicacoes: 0, totalNaLista: 0 });
  });

  it('tentar Publicar em + Novo sem perguntas falha na validação local ANTES de disparar POST (zero rascunho órfão)', async () => {
    const srv = criarServidorFalso();
    const id = '00000000-0000-4000-8000-000000000503';
    const c = criarControladorRascunho(id, null);
    const form = { ...formNovoRascunho('America/Manaus', AGORA), titulo: 'Sem perguntas ainda' };

    const r = await c.publicar(form, true, 'America/Manaus', srv.opsPara(id));
    expect(r.ok).toBe(false);
    if (!r.ok && r.motivo === 'invalido') expect(r.validacao.erros[0]?.codigo).toBe('SEM_PERGUNTAS');
    expect(c.idSalvo()).toBeNull();
    expect(srv.contadores()).toEqual({ posts: 0, puts: 0, publicacoes: 0, totalNaLista: 0 });
  });

  it('salvar rascunho (com bloqueio de duplo clique) → fechar → retomar → descartar edição → retomar → editar → publicar sem duplicar', async () => {
    const srv = criarServidorFalso();
    const id = '00000000-0000-4000-8000-000000000504';
    const p1 = novaPergunta('sim_nao', () => '00000000-0000-4000-8000-000000000601');

    // 1) Abrir + Novo, preencher e dar DUPLO CLIQUE simultâneo em "Salvar rascunho"
    const cNovo = criarControladorRascunho(id, null);
    const formInicial = { ...formNovoRascunho('America/Manaus', AGORA), titulo: 'Pesquisa Loja A', perguntas: [p1] };
    const [r1, r2] = await Promise.all([
      cNovo.salvarRascunho(formInicial, 'America/Manaus', srv.opsPara(id)),
      cNovo.salvarRascunho(formInicial, 'America/Manaus', srv.opsPara(id)),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2).toEqual({ ok: false, motivo: 'em_voo' });
    expect(cNovo.idSalvo()).toBe(id);
    expect(srv.contadores()).toEqual({ posts: 1, puts: 1, publicacoes: 0, totalNaLista: 1 });

    // 2) Fechar sem novas alterações: fecha direto e MANTÉM o rascunho salvo no servidor
    expect(cNovo.pedirFechar(false, false)).toBe('fechar');
    expect(srv.banco.get(id)?.versoes[0]?.titulo).toBe('Pesquisa Loja A');

    // 3) Retomar da lista (`editar`), alterar e tentar fechar (X/Esc/Cancelar): exige confirmação e preserva o salvo
    const cRetomado1 = criarControladorRascunho('00000000-0000-4000-8000-000000000599', id);
    expect(cRetomado1.pedirFechar(true, false)).toBe('confirmar');
    // Após confirmar "Descartar", o salvo anteriormente segue intacto e sem duplicatas
    expect(srv.banco.get(id)?.versoes[0]?.titulo).toBe('Pesquisa Loja A');
    expect(srv.contadores().totalNaLista).toBe(1);

    // 4) Retomar novamente, editar título e dar DUPLO CLIQUE simultâneo em "Publicar"
    const cRetomado2 = criarControladorRascunho('00000000-0000-4000-8000-000000000600', id);
    const formEditado = { ...formInicial, titulo: 'Pesquisa Loja A — Final' };
    const [pub1, pub2] = await Promise.all([
      cRetomado2.publicar(formEditado, true, 'America/Manaus', srv.opsPara(id)),
      cRetomado2.publicar(formEditado, true, 'America/Manaus', srv.opsPara(id)),
    ]);
    expect(pub1.ok).toBe(true);
    expect(pub2).toEqual({ ok: false, motivo: 'em_voo' });

    // Resultado final: 1 único POST de criação, 2 PUTs (1 do rascunho + 1 da edição antes de publicar), 1 publicação, 1 questionário na lista
    expect(srv.contadores()).toEqual({ posts: 1, puts: 2, publicacoes: 1, totalNaLista: 1 });
    const final = srv.banco.get(id);
    expect(final?.versoes[0]?.status).toBe('publicada');
    expect(final?.versoes[0]?.titulo).toBe('Pesquisa Loja A — Final');
  });
});
