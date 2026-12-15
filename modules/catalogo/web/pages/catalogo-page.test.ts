/**
 * FDV-UI-07: criação rápida de marca concorrente dentro da aba Referências da `JanelaProduto`.
 * - Sem `<a href="/catalogo/marcas">` (nunca desmonta o catálogo nem navega fora da janela).
 * - Preserva 100% do estado não salvo de todas as abas do produto ao salvar ou cancelar a criação rápida.
 * - Valida nome, bloqueia duplo clique, envia `POST /catalogo/marcas`, invalida `['catalogo', 'marcas-concorrentes']`
 *   e `['catalogo', 'marcas']` e já seleciona automaticamente a nova marca criada na aba Referências.
 */
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FichaProduto, ItemVitrine } from '../../contracts';

interface NoRender {
  tipo: string;
  props: Record<string, unknown>;
  filhos: NoRender[];
}

interface EfeitoPendente {
  fn: () => void | (() => void);
  deps: readonly unknown[] | undefined;
  limpar?: () => void;
}

interface EstadoNo {
  hooks: unknown[];
  efeitos: Map<number, EfeitoPendente>;
}

const runtime = vi.hoisted(() => {
  const nos = new Map<string, EstadoNo>();
  const vistos = new Set<string>();
  let caminhoAtual = '';
  let indiceHook = 0;
  let sujo = false;
  let raizElemento: ReactElement | null = null;
  let ultimaArvore: NoRender | null = null;
  let efeitosRodar: Array<{ estado: EstadoNo; idx: number; fn: () => void | (() => void); deps: readonly unknown[] | undefined }> = [];

  const depsIguais = (a?: readonly unknown[], b?: readonly unknown[]) =>
    Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

  const garantirNo = (caminho: string): EstadoNo => {
    let n = nos.get(caminho);
    if (!n) {
      n = { hooks: [], efeitos: new Map() };
      nos.set(caminho, n);
    }
    return n;
  };

  function renderNo(node: ReactNode, caminho: string): NoRender[] {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (typeof node === 'string' || typeof node === 'number') {
      return [{ tipo: '#text', props: { texto: String(node) }, filhos: [] }];
    }
    if (Array.isArray(node)) {
      return node.flatMap((item, i) => {
        const k = isValidElement(item) && item.key !== null ? `k:${String(item.key)}` : `i:${i}`;
        return renderNo(item, `${caminho}.${k}`);
      });
    }
    if (!isValidElement(node)) return [];
    const props = (node.props ?? {}) as Record<string, unknown>;
    const tipo = node.type;
    if (tipo === Fragment) {
      return renderNo(props.children as ReactNode, `${caminho}.frag`);
    }
    const fn =
      typeof tipo === 'function'
        ? (tipo as (p: Record<string, unknown>) => ReactNode)
        : typeof tipo === 'object' && tipo !== null && 'type' in tipo && typeof (tipo as { type?: unknown }).type === 'function'
          ? ((tipo as { type: (p: Record<string, unknown>) => ReactNode }).type)
          : null;
    if (fn) {
      const chave = `${caminho}/${fn.name || 'anon'}:${node.key ?? ''}`;
      vistos.add(chave);
      const anteriorCaminho = caminhoAtual;
      const anteriorIndice = indiceHook;
      caminhoAtual = chave;
      indiceHook = 0;
      const saida = fn(props);
      caminhoAtual = anteriorCaminho;
      indiceHook = anteriorIndice;
      return renderNo(saida, chave);
    }
    return [{ tipo: String(tipo), props, filhos: renderNo(props.children as ReactNode, `${caminho}/${String(tipo)}`) }];
  }

  function renderizarRaiz(): NoRender {
    for (let passo = 0; passo < 15; passo++) {
      sujo = false;
      vistos.clear();
      efeitosRodar = [];
      const saida = renderNo(raizElemento, 'root');
      for (const [k, st] of [...nos.entries()]) {
        if (!vistos.has(k)) {
          for (const ef of st.efeitos.values()) ef.limpar?.();
          nos.delete(k);
        }
      }
      ultimaArvore = { tipo: 'root', props: {}, filhos: saida };
      const pendentes = efeitosRodar;
      efeitosRodar = [];
      for (const ef of pendentes) {
        const anterior = ef.estado.efeitos.get(ef.idx);
        anterior?.limpar?.();
        const retorno = ef.fn();
        ef.estado.efeitos.set(ef.idx, { fn: ef.fn, deps: ef.deps, limpar: typeof retorno === 'function' ? retorno : undefined });
      }
      if (!sujo) break;
    }
    return ultimaArvore!;
  }

  return {
    resetar() {
      for (const st of nos.values()) for (const ef of st.efeitos.values()) ef.limpar?.();
      nos.clear();
      vistos.clear();
      raizElemento = null;
      ultimaArvore = null;
    },
    montar(el: ReactElement): NoRender {
      raizElemento = el;
      return renderizarRaiz();
    },
    atualizar(): NoRender {
      return renderizarRaiz();
    },
    useState<T>(inicial: T | (() => T)): [T, (v: T | ((prev: T) => T)) => void] {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      if (!(idx in st.hooks)) {
        st.hooks[idx] = typeof inicial === 'function' ? (inicial as () => T)() : inicial;
      }
      const set = (valor: T | ((prev: T) => T)) => {
        const atual = st.hooks[idx] as T;
        const proximo = typeof valor === 'function' ? (valor as (p: T) => T)(atual) : valor;
        if (!Object.is(atual, proximo)) {
          st.hooks[idx] = proximo;
          sujo = true;
        }
      };
      return [st.hooks[idx] as T, set];
    },
    useRef<T>(inicial: T): { current: T } {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      if (!(idx in st.hooks)) st.hooks[idx] = { current: inicial };
      return st.hooks[idx] as { current: T };
    },
    useMemo<T>(fn: () => T, deps?: readonly unknown[]): T {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      const salvo = st.hooks[idx] as { valor: T; deps?: readonly unknown[] } | undefined;
      if (salvo && depsIguais(salvo.deps, deps)) return salvo.valor;
      const valor = fn();
      st.hooks[idx] = { valor, deps };
      return valor;
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T, deps?: readonly unknown[]): T {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      const salvo = st.hooks[idx] as { valor: T; deps?: readonly unknown[] } | undefined;
      if (salvo && depsIguais(salvo.deps, deps)) return salvo.valor;
      st.hooks[idx] = { valor: fn, deps };
      return fn;
    },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      const anterior = st.efeitos.get(idx);
      if (!anterior || !deps || !depsIguais(anterior.deps, deps)) {
        efeitosRodar.push({ estado: st, idx, fn, deps });
      }
    },
    useImperativeHandle<T>(ref: { current: T | null } | ((v: T | null) => void) | null | undefined, criar: () => T): void {
      const valor = criar();
      if (typeof ref === 'function') ref(valor);
      else if (ref && typeof ref === 'object') ref.current = valor;
    },
    useId(): string {
      const st = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      if (!(idx in st.hooks)) st.hooks[idx] = `id-${idx}`;
      return st.hooks[idx] as string;
    },
  };
});

const sim = vi.hoisted(() => ({
  permissoes: new Set<string>(['produto.enriquecer', 'marca.gerenciar']),
  marcasServidor: [] as { id: string; nome: string }[],
  estadoMarcas: 'ok' as 'ok' | 'carregando' | 'erro',
  listaDeMarcasHabilitada: false,
  ficha: null as FichaProduto | null,
  apiCalls: [] as Array<{ caminho: string; init?: { method?: string; body?: unknown } }>,
  invalidacoes: [] as unknown[],
  toasts: [] as Array<{ tom: string; msg: string }>,
  postPendente: null as null | { resolve: (v: unknown) => void; reject: (e: unknown) => void },
  atrasarPost: false,
  erroPost: null as null | Error,
  uuidSeq: 1,
}));

vi.mock('react', async (importar) => {
  const real = await importar<typeof import('react')>();
  return {
    ...real,
    useState: runtime.useState,
    useRef: runtime.useRef,
    useMemo: runtime.useMemo,
    useCallback: runtime.useCallback,
    useEffect: runtime.useEffect,
    useImperativeHandle: runtime.useImperativeHandle,
    useId: runtime.useId,
  };
});

vi.mock('@macuxi/platform-sdk/react', () => ({
  usePode: (acao: string) => sim.permissoes.has(acao),
  useParametros: () => ({}),
}));

vi.mock('@macuxi/platform-sdk/web', () => ({
  api: vi.fn(async (caminho: string, init?: { method?: string; body?: unknown }) => {
    sim.apiCalls.push({ caminho, init });
    if (caminho === '/catalogo/marcas' && init?.method === 'POST') {
      if (sim.atrasarPost) {
        return new Promise((resolve, reject) => {
          sim.postPendente = { resolve, reject };
        });
      }
      if (sim.erroPost) throw sim.erroPost;
      const corpo = init.body as { id: string; nome: string };
      sim.marcasServidor = [...sim.marcasServidor, { id: corpo.id, nome: corpo.nome }];
      return { id: corpo.id, criado: true };
    }
    return {};
  }),
  downloadBlob: vi.fn(),
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  useSession: () => ({ user: { id: 'analista-1', perfil: 'analista' } }),
}));

vi.mock('@tanstack/react-query', () => {
  const qc = {
    invalidateQueries: vi.fn(async (arg: { queryKey: unknown }) => {
      sim.invalidacoes.push(arg.queryKey);
    }),
    setQueryData: vi.fn((key: unknown[], updater: (atual: unknown) => unknown) => {
      if (Array.isArray(key) && key[0] === 'catalogo' && key[1] === 'marcas-concorrentes') {
        sim.marcasServidor = updater(sim.marcasServidor) as { id: string; nome: string }[];
      }
    }),
  };
  return {
    useQueryClient: () => qc,
    useInfiniteQuery: () => ({ data: undefined, isPending: false, isError: false, isFetching: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() }),
    useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => {
      if (queryKey[0] === 'catalogo' && queryKey[1] === 'ficha') {
        return { data: sim.ficha, isError: false, isPending: false, refetch: vi.fn() };
      }
      if (queryKey[0] === 'catalogo' && queryKey[1] === 'marcas-concorrentes') {
        sim.listaDeMarcasHabilitada = enabled !== false;
        return { data: sim.estadoMarcas === 'ok' ? sim.marcasServidor : undefined, isError: sim.estadoMarcas === 'erro', isPending: sim.estadoMarcas === 'carregando', refetch: vi.fn() };
      }
      return { data: undefined, isError: false, isPending: false, refetch: vi.fn() };
    },
    useMutation: ({ mutationFn, onSuccess, onSettled }: { mutationFn: (v: never) => Promise<unknown>; onSuccess?: (d: unknown, v: never) => void; onSettled?: () => void }) => {
      const [estado, setEstado] = runtime.useState<{ isPending: boolean; isError: boolean; error: unknown }>({ isPending: false, isError: false, error: null });
      return {
        ...estado,
        reset: () => setEstado({ isPending: false, isError: false, error: null }),
        mutate: (v: never) => {
          setEstado({ isPending: true, isError: false, error: null });
          void Promise.resolve(mutationFn(v))
            .then((dados) => {
              setEstado({ isPending: false, isError: false, error: null });
              onSuccess?.(dados, v);
              onSettled?.();
            })
            .catch((erro: unknown) => {
              setEstado({ isPending: false, isError: true, error: erro });
              onSettled?.();
            });
        },
        mutateAsync: async (v: never) => mutationFn(v),
      };
    },
  };
});

vi.mock('@macuxi/ui/web', () => ({
  Abas: () => null,
  Button: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('button', props, children),
  CampoBusca: () => null,
  CampoFormulario: ({ rotulo, erro, children }: { rotulo: string; erro?: string; children?: ReactNode }) =>
    createElement('label', { 'data-rotulo': rotulo }, erro ? createElement('span', { 'data-erro': erro }, erro) : null, children),
  CLASSE_CAMPO: 'campo',
  CLASSE_CAMPO_BASE: 'campo-base',
  ConfirmarExclusao: () => null,
  DEFAULT_TZ: 'America/Manaus',
  ErrorBlock: ({ message }: { message: string }) => createElement('div', { 'data-testid': 'erro' }, message),
  EstadoVazio: () => null,
  FilterBar: () => null,
  formatDateTime: () => '',
  JanelaCadastro: ({ abas, children, alterado, aoSalvar }: { aoSalvar: () => void; abas?: { itens: { id: string; rotulo: string }[]; valor: string; onChange: (id: string) => void }; children?: ReactNode; alterado?: boolean }) =>
    createElement(
      'div',
      { 'data-testid': 'janela-produto', 'data-alterado': String(Boolean(alterado)), aoSalvar },
      abas
        ? createElement(
            'div',
            { 'data-testid': 'janela-produto.abas' },
            abas.itens.map((a) =>
              createElement(
                'button',
                { key: a.id, 'data-testid': `aba.${a.id}`, 'aria-selected': String(abas.valor === a.id), onClick: () => abas.onChange(a.id) },
                a.rotulo,
              ),
            ),
          )
        : null,
      children,
    ),
  ListaCadastro: () => null,
  LoadingBlock: () => createElement('div', { 'data-testid': 'carregando' }),
  nomeLegivel: (s: string) => s,
  Notice: ({ children, tone }: { children?: ReactNode; tone?: string }) => createElement('div', { 'data-notice': tone }, children),
  PageHeader: () => null,
  PainelAba: ({ id, ativo, testid, children }: { id: string; ativo: boolean; testid?: string; children?: ReactNode }) =>
    createElement('div', { 'data-testid': testid ?? `painel.${id}`, hidden: !ativo }, children),
  RodapeCadastro: () => null,
  rotuloComContagem: (r: string) => r,
  SelectField: () => null,
  SeloSituacao: () => null,
  TabelaDados: () => null,
  textoDeSalvo: (nome: string, genero: 'm' | 'f') => `${nome} ${genero === 'f' ? 'salva' : 'salvo'}`,
  useToast: () => (tom: string, msg: string) => sim.toasts.push({ tom, msg }),
}));

vi.mock('./galeria-produto', () => ({
  SecaoFotos: () => createElement('div', { 'data-testid': 'galeria-fotos' }),
}));

vi.mock('../exportacao/exportacao-catalogo', () => ({
  useAcoesExportacao: () => [],
  useDadosExportacao: () => null,
}));

const { JanelaProduto } = await import('./catalogo-page');

function buscarPorTestId(raiz: NoRender, testId: string): NoRender | null {
  if (raiz.props['data-testid'] === testId) return raiz;
  for (const f of raiz.filhos) {
    const achado = buscarPorTestId(f, testId);
    if (achado) return achado;
  }
  return null;
}

function buscarTodosPorTipo(raiz: NoRender, tipo: string): NoRender[] {
  const out: NoRender[] = [];
  if (raiz.tipo === tipo) out.push(raiz);
  for (const f of raiz.filhos) out.push(...buscarTodosPorTipo(f, tipo));
  return out;
}

function textoDoNo(no: NoRender): string {
  if (no.tipo === '#text') return String(no.props.texto ?? '');
  return no.filhos.map(textoDoNo).join('');
}

const PRODUTO_ID = '00000000-0000-4000-8000-000000000010';
const ITEM: ItemVitrine = {
  id: PRODUTO_ID,
  erp_code: 'PAS-001',
  description: 'Pastilha de freio dianteira',
  brand: 'BAP',
  line: 'Freios',
  unit: 'JG',
  ean: null,
  thumbnail_url: null,
  is_campaign: false,
  price: null,
  availability: null,
  price_stock_visible: false,
};

function fichaBase(): FichaProduto {
  return {
    product: ITEM,
    attributes: [],
    media: [],
    content: { description: 'Descrição original', selling_points: [], faq: [] },
    content_updated_at: null,
    catalogo: { aplicacao: 'Aplicação original', oferece_junto: [], referencias: [], etiquetas: [] },
  };
}

const aguardarMicrotasks = () => new Promise((r) => setTimeout(r, 0));

describe('FDV-UI-07: criação rápida de marca concorrente em JanelaProduto', () => {
  beforeEach(() => {
    runtime.resetar();
    sim.permissoes = new Set(['produto.enriquecer', 'marca.gerenciar']);
    sim.marcasServidor = [];
    sim.estadoMarcas = 'ok';
    sim.listaDeMarcasHabilitada = false;
    sim.ficha = fichaBase();
    sim.apiCalls = [];
    sim.invalidacoes = [];
    sim.toasts = [];
    sim.postPendente = null;
    sim.atrasarPost = false;
    sim.erroPost = null;
    sim.uuidSeq = 1;
    vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(
      () => `11111111-1111-4111-8111-${String(sim.uuidSeq++).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`,
    );
  });

  it('RN-CAT-09: exibe 23 referências mais uma linha livre e preserva a última ao acrescentar outra', () => {
    const marca = { id: '11111111-1111-4111-8111-000000000001', nome: 'Marca A' };
    sim.marcasServidor = [marca];
    sim.ficha!.catalogo!.referencias = Array.from({ length: 23 }, (_, i) => ({ marca_id: marca.id, marca_nome: marca.nome, codigo: `R${i + 1}` }));
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    (buscarPorTestId(arvore, 'aba.referencias')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.22')?.props.value).toBe('R23');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.marca.23')?.props.disabled).toBe(false);
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.23')?.props.value).toBe('');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.24')).toBeNull();
    (buscarPorTestId(arvore, 'catalogo.cadastro.codigo.23')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'R24' } });
    arvore = runtime.atualizar();
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.22')?.props.value).toBe('R23');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.23')?.props.value).toBe('R24');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.24')?.props.value).toBe('');
  });

  it.each(['carregando', 'erro'] as const)('RN-CAT-09: com marcas em estado %s, desabilita edição e só envia os demais campos', async (estado) => {
    sim.estadoMarcas = estado;
    sim.ficha!.catalogo!.referencias = [{ marca_id: null, marca_nome: '', codigo: 'R-1' }];
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    for (const campo of ['marca', 'codigo']) expect(buscarPorTestId(arvore, `catalogo.cadastro.${campo}.0`)?.props.disabled).toBe(true);
    (buscarPorTestId(arvore, 'catalogo.cadastro.etiquetas')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Nova' } });
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'janela-produto')!.props.aoSalvar as () => void)();
    await aguardarMicrotasks();
    const envio = sim.apiCalls.find((c) => c.caminho.endsWith('/cadastro-catalogo'));
    expect(envio?.init).toMatchObject({ method: 'PUT', query: { catalogo_ampliado: 1 }, body: { etiquetas: ['Nova'] } });
    expect(JSON.stringify(envio?.init?.body)).not.toContain('referencias');
  });

  it('RN-CAT-09: sem opções, mantém só a marca já vinculada e todos os códigos editáveis', () => {
    const marca = { marca_id: '11111111-1111-4111-8111-000000000001', marca_nome: 'Marca Alfa', codigo: 'R-1' };
    sim.ficha!.catalogo!.referencias = [marca, { marca_id: null, marca_nome: '', codigo: 'R-2' }];
    const arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    const seletor = buscarPorTestId(arvore, 'catalogo.cadastro.marca.0')!;
    expect(seletor.props.value).toBe(marca.marca_id);
    expect(textoDoNo(seletor)).toContain(marca.marca_nome);
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.marca.1')).toBeNull();
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.marca.2')).toBeNull();
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.1')?.props).toMatchObject({ value: 'R-2', disabled: false });
  });

  it('RN-CAT-09: sem marcas salva só o código, e uma falha após digitar mantém o formulário sem enviar alterações', async () => {
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    const codigo = buscarPorTestId(arvore, 'catalogo.cadastro.codigo.0')!;
    expect(codigo.props.disabled).toBe(false);
    (codigo.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'R-202' } });
    sim.estadoMarcas = 'erro';
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'janela-produto')!.props.aoSalvar as () => void)();
    await aguardarMicrotasks();
    expect(sim.apiCalls).toHaveLength(0);
    sim.estadoMarcas = 'ok';
    arvore = runtime.atualizar();
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.0')?.props.value).toBe('R-202');
    (buscarPorTestId(arvore, 'janela-produto')!.props.aoSalvar as () => void)();
    await aguardarMicrotasks();
    const envio = sim.apiCalls.find((c) => c.caminho.endsWith('/cadastro-catalogo'));
    expect(envio?.init?.body).toMatchObject({ referencias: [{ marca_id: null, codigo: 'R-202' }] });
  });

  it('RN-CAT-09: a leitura usa o retrato da ficha e dispensa o seletor restrito à edição', () => {
    sim.permissoes = new Set();
    sim.ficha!.catalogo!.referencias = [
      { marca_id: '00000000-0000-4000-8000-000000000123', marca_nome: 'Marca Alfa', codigo: 'R-1' },
      { marca_id: null, marca_nome: '', codigo: 'R-2' },
    ];
    const arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: false, fechar: vi.fn() }));
    expect(sim.listaDeMarcasHabilitada).toBe(false);
    const nomes = textoDoNo(buscarPorTestId(arvore, 'catalogo.cadastro.referencias')!);
    expect(nomes).toContain('Marca Alfa');
    expect(nomes).toContain('R-2');
  });

  it('RN-CAT-09: abre a aba Referências no erro e mostra o aviso só na primeira linha inválida', () => {
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    const codigo = buscarPorTestId(arvore, 'catalogo.cadastro.codigo.2')!;
    (codigo.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '---' } });
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'janela-produto')!.props.aoSalvar as () => void)();
    arvore = runtime.atualizar();
    expect(buscarPorTestId(arvore, 'aba.referencias')?.props['aria-selected']).toBe('true');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.2')?.props['aria-invalid']).toBe(true);
    expect(textoDoNo(arvore).match(/Informe o código do concorrente/g)).toHaveLength(1);
    expect(sim.apiCalls).toHaveLength(0);
  });

  it('RN-CAT-09: exibe limite sem trocar a primeira marca ao preencher os 32 códigos', () => {
    sim.ficha!.catalogo!.referencias = Array.from({ length: 32 }, (_, i) => ({ marca_id: null, marca_nome: '', codigo: `R-${i + 1}` }));
    const arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    expect(textoDoNo(buscarPorTestId(arvore, 'catalogo.cadastro.referencias')!)).toContain('Limite de 32 referências atingido.');
    expect(buscarPorTestId(arvore, 'catalogo.cadastrar-marca')).toBeNull();
    expect(buscarTodosPorTipo(buscarPorTestId(arvore, 'catalogo.cadastro.referencias')!, 'select')).toHaveLength(0);
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.31')?.props.value).toBe('R-32');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.32')).toBeNull();
  });

  it('com zero marcas ativas exibe botão sem <a href="/catalogo/marcas"> e oculta sem permissão marca.gerenciar', () => {
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    const links = buscarTodosPorTipo(arvore, 'a');
    expect(links.some((a) => a.props.href === '/catalogo/marcas')).toBe(false);

    expect(buscarPorTestId(arvore, 'catalogo.cadastro.marca.0')).toBeNull();
    expect(buscarPorTestId(arvore, 'catalogo.sem-marcas')).not.toBeNull();
    const botao = buscarPorTestId(arvore, 'catalogo.cadastrar-marca');
    expect(botao).not.toBeNull();
    expect(botao?.tipo).toBe('button');
    expect(textoDoNo(botao!)).toBe('Cadastrar marcas concorrentes');

    runtime.resetar();
    sim.permissoes = new Set(['produto.enriquecer']);
    arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar: vi.fn() }));
    expect(buscarPorTestId(arvore, 'catalogo.cadastrar-marca')).toBeNull();
    expect(buscarTodosPorTipo(arvore, 'a').some((a) => a.props.href === '/catalogo/marcas')).toBe(false);
  });

  it('cria marca via POST /catalogo/marcas, invalida queries, seleciona automaticamente na referência, bloqueia duplo clique e preserva 100% dos campos de todas as abas', async () => {
    const fechar = vi.fn();
    let arvore = runtime.montar(createElement(JanelaProduto, { id: PRODUTO_ID, todos: [ITEM], podeConteudo: true, fechar }));

    // 1. Digita alterações não salvas na aba Ficha
    const campoDescricao = buscarPorTestId(arvore, 'catalogo.conteudo.descricao');
    (campoDescricao!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Pastilha cerâmica silenciosa' } });
    arvore = runtime.atualizar();

    // 2. Troca para aba Aplicação e digita aplicação + etiquetas não salvas
    (buscarPorTestId(arvore, 'aba.aplicacao')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.cadastro.aplicacao')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Fiat Uno 1.0 2012' } });
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.cadastro.etiquetas')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Dianteira, Novo' } });
    arvore = runtime.atualizar();

    // 3. Troca para aba Referências e digita um código antes de criar a marca
    (buscarPorTestId(arvore, 'aba.referencias')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.cadastro.codigo.0')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'COB-123' } });
    arvore = runtime.atualizar();

    // 4. Abre criação rápida interna (sem desmontar JanelaProduto)
    (buscarPorTestId(arvore, 'catalogo.cadastrar-marca')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    expect(buscarPorTestId(arvore, 'catalogo.marca-rapida')).not.toBeNull();
    expect(fechar).not.toHaveBeenCalled();

    // Confere ordem F12 na barra de ações da criação rápida: Salvar marca à esquerda, Cancelar à direita
    const acoesRapida = buscarPorTestId(arvore, 'catalogo.marca-rapida.acoes')!;
    expect(acoesRapida.filhos.map((b) => b.props['data-testid'])).toEqual(['catalogo.marca-rapida.salvar', 'catalogo.marca-rapida.cancelar']);

    // 5. Validação de nome vazio impede POST
    (buscarPorTestId(arvore, 'catalogo.marca-rapida.salvar')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    expect(sim.apiCalls).toHaveLength(0);
    expect(buscarPorTestId(arvore, 'catalogo.marca-rapida.nome')!.props['aria-invalid']).toBe(true);

    // 6. Preenche nome + código ERP e testa bloqueio de duplo clique durante POST pendente
    sim.atrasarPost = true;
    (buscarPorTestId(arvore, 'catalogo.marca-rapida.nome')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '  Cobreq  ' } });
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.marca-rapida.external-id')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'EXT-99' } });
    arvore = runtime.atualizar();

    const salvarBtn = buscarPorTestId(arvore, 'catalogo.marca-rapida.salvar')!;
    (salvarBtn.props.onClick as () => void)();
    // Segundo clique imediato no mesmo tick não pode disparar 2º POST
    (salvarBtn.props.onClick as () => void)();
    arvore = runtime.atualizar();
    expect(sim.apiCalls).toHaveLength(1);
    expect(sim.apiCalls[0]).toEqual({
      caminho: '/catalogo/marcas',
      init: { method: 'POST', body: { id: '11111111-1111-4111-8111-000000000001', nome: 'Cobreq', external_id: 'EXT-99' } },
    });
    expect(buscarPorTestId(arvore, 'catalogo.marca-rapida.salvar')!.props.disabled).toBe(true);

    // Resolve o POST
    sim.postPendente!.resolve({ id: '11111111-1111-4111-8111-000000000001', criado: true });
    await aguardarMicrotasks();
    arvore = runtime.atualizar();

    // 7. Comprova invalidação das duas queries, fechamento da seção rápida e seleção automática da nova marca
    expect(sim.invalidacoes).toContainEqual(['catalogo', 'marcas-concorrentes']);
    expect(sim.invalidacoes).toContainEqual(['catalogo', 'marcas']);
    expect(buscarPorTestId(arvore, 'catalogo.marca-rapida')).toBeNull();
    expect(sim.toasts).toContainEqual({ tom: 'success', msg: 'Marca salva' });

    const selectMarca0 = buscarPorTestId(arvore, 'catalogo.cadastro.marca.0')!;
    expect(selectMarca0.props.value).toBe('11111111-1111-4111-8111-000000000001');
    expect(buscarTodosPorTipo(selectMarca0, 'option').map((o) => textoDoNo(o))).toEqual(['Sem marca', 'Cobreq']);
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.0')!.props.value).toBe('COB-123');

    // 8. Comprova preservação 100% dos campos digitados em TODAS as abas do produto
    expect(buscarPorTestId(arvore, 'catalogo.conteudo.descricao')!.props.value).toBe('Pastilha cerâmica silenciosa');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.aplicacao')!.props.value).toBe('Fiat Uno 1.0 2012');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.etiquetas')!.props.value).toBe('Dianteira, Novo');
    expect(fechar).not.toHaveBeenCalled();

    // 9. Cancelar criação rápida volta intacto sem disparar novo POST nem perder o estado
    (buscarPorTestId(arvore, 'catalogo.cadastrar-marca')!.props.onClick as () => void)();
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.marca-rapida.nome')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Marca Descartada' } });
    arvore = runtime.atualizar();
    (buscarPorTestId(arvore, 'catalogo.marca-rapida.cancelar')!.props.onClick as () => void)();
    arvore = runtime.atualizar();

    expect(buscarPorTestId(arvore, 'catalogo.marca-rapida')).toBeNull();
    expect(sim.apiCalls).toHaveLength(1);
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.marca.0')!.props.value).toBe('11111111-1111-4111-8111-000000000001');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.codigo.0')!.props.value).toBe('COB-123');
    expect(buscarPorTestId(arvore, 'catalogo.conteudo.descricao')!.props.value).toBe('Pastilha cerâmica silenciosa');
    expect(buscarPorTestId(arvore, 'catalogo.cadastro.aplicacao')!.props.value).toBe('Fiat Uno 1.0 2012');
  });
});
