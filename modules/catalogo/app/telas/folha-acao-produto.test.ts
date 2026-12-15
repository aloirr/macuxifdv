/**
 * APP-UI-03 (lado Catálogo App): extensão `produto.acoes` com `Folha` modal opcional.
 * - Na grade (`catalogo.tsx`): abre a `Folha` diretamente sobre a tela preservando busca, filtros e instância do `Screen`,
 *   sem chamar `abrir(ctx)`; ao concluir, fecha a folha e exibe `AvisoRodape` (+ acessibilidade); preserva fallback `abrir(ctx)`.
 * - Na ficha (`produto.tsx`): abre a `Folha` diretamente sobre a ficha preservando o produto, cliente e estado local,
 *   fecha e exibe `AvisoRodape` ao concluir.
 */
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcaoProduto, FichaProduto, ItemVitrine, PropsFolhaAcaoProduto } from '../../contracts';
import { montarArvore } from '../../domain/arvore';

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
  };
});

const ITEM_1: ItemVitrine = {
  id: '00000000-0000-4000-8000-000000000001',
  erp_code: 'P001',
  description: 'Pastilha dianteira cerâmica',
  brand: 'BAP',
  line: 'Freios',
  unit: 'JG',
  ean: '7890000000001',
  thumbnail_url: null,
  is_campaign: false,
  price: {
    product_id: '00000000-0000-4000-8000-000000000001',
    price_cents: 10990,
    base_cents: 12000,
    on_promotion: false,
    promotion_id: null,
    promotion_ends_at: null,
    price_table_id: 't1',
    source: 'cliente',
    sellable: true,
    reason: null,
    notice: null,
  },
  availability: {
    product_id: '00000000-0000-4000-8000-000000000001',
    band: 'disponivel',
    quantity: 12,
    by_branch: [{ branch_id: 'b1', branch_name: 'Matriz', band: 'disponivel', quantity: 12 }],
    updated_at: '2026-12-08T00:00:00Z',
    stale: false,
  },
  price_stock_visible: true,
};

const FICHA_1: FichaProduto = {
  product: ITEM_1,
  attributes: [],
  media: [],
  content: { description: 'Pastilha de alta durabilidade', selling_points: [], faq: [] },
  content_updated_at: null,
  catalogo: {
    aplicacao: 'Fiat Uno 1.0 2010–2014 · Palio 1.0/1.4 · Siena 1.4 · Strada 1.4 · Fiorino 1.4 · Punto 1.4 · Idea 1.4 · Doblo 1.4 · Linea 1.8',
    oferece_junto: [],
    referencias: [],
    etiquetas: [],
  },
};

const sim = vi.hoisted(() => ({
  params: {} as Record<string, string | undefined>,
  parametros: {},
  caminho: ['catalogo'],
  extensoes: [] as Array<{ id: string; payload: AcaoProduto }>,
  anuncios: [] as string[],
  screenMontagens: 0,
  screenDesmontagens: 0,
  ultimoFolhaProps: null as PropsFolhaAcaoProduto | null,
  ambiente: {
    usuario: () => ({ id: 'u1', perfil: 'vendedor', fuso: 'America/Manaus' }),
    online: (): boolean => true,
    http: { get: vi.fn() },
    consultar: vi.fn(async () => null),
  },
  motor: { tipo: 'motor-simulado' },
  sync: { sincronizado_em: '2026-12-08T00:00:00Z', fase: 'pronto', progresso: 100 },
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
    memo: <T,>(c: T) => c,
  };
});

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => sim.params,
  useRoute: () => ({ params: { ...sim.params, caminho: sim.caminho } }),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: <T,>(o: T) => o },
  AccessibilityInfo: { announceForAccessibility: (t: string) => sim.anuncios.push(t) },
  ToastAndroid: { SHORT: 0, show: vi.fn() },
  Clipboard: { setString: vi.fn() },
  ActivityIndicator: () => createElement('activity-indicator'),
  Switch: (props: Record<string, unknown>) => createElement('switch', props),
  Pressable: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('pressable', props, children),
  Text: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('text', props, children),
  View: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('view', props, children),
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  useAmbiente: () => sim.ambiente,
  useMotorSync: () => ({ motor: sim.motor, estado: sim.sync }),
  useParametros: () => sim.parametros,
  useExtensoes: () => sim.extensoes,
}));

vi.mock('@macuxi/ui/mobile', () => ({
  ALTURA: { principal: 52, toque: 48 },
  colors: { accent: '#f60', ground: '#fff', ink: '#111', ink2: '#444', ink3: '#777', success: '#0a0', lineSoft: '#eee', lineStrong: '#ccc', surface: '#fff', accentInk: '#c40' },
  DEFAULT_TZ: 'America/Manaus',
  fonte: { body: {}, medium: {}, semibold: {}, mono: {} },
  type: { body: {}, bodyStrong: {}, label: {}, number: {}, small: {} },
  AvisoRodape: (props: Record<string, unknown>) => createElement('aviso-rodape', props),
  useAvisoRodape: () => {
    const [estado, setEstado] = runtime.useState<{ visivel: boolean; texto: string; tom?: string; chave: number }>({ visivel: false, texto: '', chave: 0 });
    const mostrar = runtime.useCallback((a: { texto: string; tom?: string }) => {
      setEstado((e) => ({ visivel: true, texto: a.texto, tom: a.tom, chave: e.chave + 1 }));
    }, []);
    const esconder = runtime.useCallback(() => {
      setEstado((e) => ({ ...e, visivel: false }));
    }, []);
    return { mostrar, esconder, props: { ...estado, onFechar: esconder } };
  },
  Badge: (props: Record<string, unknown>) => createElement('badge', props),
  Banner: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('banner', props, children),
  Botao: (props: Record<string, unknown>) => createElement('botao', props),
  BotaoFiltro: (props: Record<string, unknown>) => createElement('botao-filtro', props),
  BotaoIcone: (props: Record<string, unknown>) => createElement('botao-icone', props),
  Button: (props: Record<string, unknown>) => createElement('button', props),
  CampoBusca: (props: Record<string, unknown>) => createElement('campo-busca', props),
  Card: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('card', props, children),
  Cartao: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('cartao', props, children),
  CatalogoCarregando: () => createElement('catalogo-carregando'),
  Chip: (props: Record<string, unknown>) => createElement('chip', props),
  ChipEstado: (props: Record<string, unknown>) => createElement('chip-estado', props),
  Empty: (props: Record<string, unknown>) => createElement('empty', props),
  EstadoVazio: (props: Record<string, unknown>) => createElement('estado-vazio', props),
  EtiquetaFiltro: (props: Record<string, unknown>) => createElement('etiqueta-filtro', props),
  Folha: ({ visivel, children, rodapeFixo, ...props }: Record<string, unknown> & { children?: ReactNode; rodapeFixo?: ReactNode }) =>
    visivel ? createElement('folha', props, children, rodapeFixo && createElement('rodape', { testID: 'rodape-fixo' }, rodapeFixo)) : null,
  FolhaVeiculo: () => null,
  Icon: () => createElement('icon'),
  LinhaEtiquetas: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => createElement('linha-etiquetas', props, children),
  MostrarMais: (props: Record<string, unknown>) => createElement('mostrar-mais', props),
  NadaEncontrado: (props: Record<string, unknown>) => createElement('nada-encontrado', props),
  PAGINA_DA_BUSCA: 20,
  proximaPaginaDaBusca: (m: number) => m + 20,
  Screen: function ScreenSimulado({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) {
    runtime.useEffect(() => {
      sim.screenMontagens += 1;
      return () => {
        sim.screenDesmontagens += 1;
      };
    }, []);
    return createElement('screen', props, children);
  },
  SectionHeader: (props: Record<string, unknown>) => createElement('section-header', props),
  TEXTO_CATALOGO_CARREGANDO: 'Carregando catálogo',
  useAtualizacaoAutomatica: () => ({ puxar: vi.fn() }),
}));

vi.mock('../lib/local', () => ({
  arvoreLocal: vi.fn(async () => ({ arvore: { nos: new Map(), filhos: new Map(), raizes: [] }, vinculos: [] })),
  buscarLocal: vi.fn(async () => ({ items: [ITEM_1], total: 1 })),
  estoqueLocalDosProdutos: vi.fn(async () => new Map()),
  fichaLocal: vi.fn(async () => FICHA_1),
  filialDeCadastroLocal: vi.fn(async () => ({ id: 'b1', nome: 'Matriz' })),
  filiaisDoUsuarioLocal: vi.fn(async () => ({ filiaisVenda: ['b1'] })),
  filiaisLocais: vi.fn(async () => [{ id: 'b1', nome: 'Matriz' }]),
  nomeDoClienteLocal: vi.fn(async () => 'Auto Peças Manaus'),
  produtosDaNavegacao: vi.fn(async () => new Set([ITEM_1.id])),
  produtosLocais: vi.fn(async () => [{ id: ITEM_1.id, ativo: true }]),
  situacaoDoCatalogoNoPedido: vi.fn(async () => ({ produtosNoAparelho: 1, clienteTemTabela: true })),
  vitrineLocal: vi.fn(async () => ({ items: [ITEM_1], total: 1 })),
}));

vi.mock('../lib/carga-online', async (importar) => ({
  ...await importar<typeof import('../lib/carga-online')>(),
  buscaComSinal: vi.fn(async () => ({ origem: 'aparelho', aviso: null })),
  modoDaCarga: vi.fn(() => 'local'),
}));

vi.mock('../lib/prazo-padrao', () => ({
  ajustarPeloPrazoPadrao: async <T,>(xs: T[]) => xs,
}));

vi.mock('../lib/galeria', () => ({
  galeriaLocal: vi.fn(async () => []),
}));

vi.mock('../texto-consultas', () => ({
  sugestaoDaBuscaLocal: vi.fn(async () => null),
}));

vi.mock('../veiculos-consulta', () => ({
  cascataLocal: vi.fn(async () => ({ disponivel: false, niveis: [] })),
  indiceVeiculosLocal: vi.fn(async () => null),
  lembrarVeiculo: vi.fn(),
  listaComVeiculo: vi.fn(async () => ({ items: [ITEM_1], total: 1 })),
}));

vi.mock('./miniatura', () => ({
  MiniaturaProduto: () => createElement('miniatura'),
  useMiniaturasDosItens: () => new Map(),
}));

vi.mock('./galeria', () => ({
  GaleriaDoProduto: () => createElement('galeria'),
}));

vi.mock('../rotas', () => ({
  hrefCatalogo: () => '/m/catalogo',
  irParaProduto: vi.fn(),
}));

const { default: TelaCatalogo } = await import('./catalogo');
const { default: TelaProduto } = await import('./produto');

function buscarPorTestID(raiz: NoRender, testID: string): NoRender | null {
  if (raiz.props.testID === testID) return raiz;
  for (const f of raiz.filhos) {
    const achado = buscarPorTestID(f, testID);
    if (achado) return achado;
  }
  return null;
}

function FolhaSimulada(props: PropsFolhaAcaoProduto) {
  sim.ultimoFolhaProps = props;
  return createElement('folha-orcamento', { testID: 'folha-adicionar-orcamento', produtoId: props.produtoId, produtoNome: props.produtoNome, clienteId: props.clienteId });
}

const aguardar = () => new Promise((r) => setTimeout(r, 0));

describe('APP-UI-03: folha modal em produto.acoes no Catálogo App (grade e ficha)', () => {
  beforeEach(() => {
    runtime.resetar();
    sim.params = {};
    sim.caminho = ['catalogo'];
    sim.extensoes = [];
    sim.anuncios = [];
    sim.screenMontagens = 0;
    sim.screenDesmontagens = 0;
    sim.ultimoFolhaProps = null;
  });

  describe('Filtro do catálogo no Campo e no Gestão', () => {
    const perfis = ['vendedor', 'promotor', 'supervisor', 'gerente'];
    const filiais = [{ id: 'b1', nome: 'Matriz' }, { id: 'b2', nome: 'Filial Boa Vista' }, { id: 'b3', nome: 'Outra' }];
    const sistema = (id: string) => ({ id, nome: id, codigo: id, pai_id: null, nivel: 1, ordem: 0, ativo: true });
    const vinculo = (no_id: string) => ({ produto_id: ITEM_1.id, no_id });
    const montarGrade = async () => {
      runtime.montar(createElement(TelaCatalogo));
      await aguardar();
      runtime.atualizar();
      await aguardar();
      return runtime.atualizar();
    };

    it.each(['busca', 'produtos'])('RN-CAT-09: a grade pede equivalência sem marca apenas na busca, rota %s', async (rota) => {
      const { modoDaCarga } = await import('../lib/carga-online');
      vi.mocked(modoDaCarga).mockReturnValue('api');
      const busca = rota === 'busca';
      sim.params = { cliente: 'cli-42', ...(busca ? { q: 'Pastilha' } : {}) };
      sim.ambiente.http.get.mockResolvedValue({ items: [ITEM_1], total: 1, next_offset: null });
      try {
        await montarGrade();
        expect(sim.ambiente.http.get).toHaveBeenCalledWith(`/v1/catalogo/${rota}`, {
          customer_id: 'cli-42', limit: busca ? 20 : 50, offset: 0,
          ...(busca ? { q: 'Pastilha', catalogo_ampliado: 1 } : {}),
        });
      } finally {
        vi.mocked(modoDaCarga).mockReturnValue('local');
        sim.ambiente.http.get.mockReset();
      }
    });

    it.each(perfis)('RN-CORE-39 e RN-CAT-22: %s com uma filial de venda e um sistema não recebe um filtro vazio', async (perfil) => {
      const { filiaisLocais, arvoreLocal } = await import('../lib/local');
      const usuario = vi.spyOn(sim.ambiente, 'usuario').mockReturnValue({ id: 'u1', perfil, fuso: 'America/Manaus' });
      vi.mocked(filiaisLocais).mockResolvedValueOnce(filiais);
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore([sistema('FREIOS')]), vinculos: [vinculo('FREIOS')] });
      try {
        const grade = await montarGrade();
        expect(buscarPorTestID(grade, 'catalogo-filtro')).toBeNull();
        expect(buscarPorTestID(grade, 'catalogo-busca')).not.toBeNull();
        (buscarPorTestID(grade, 'catalogo-chave-estoque')!.props.onValueChange as (v: boolean) => void)(true);
        expect(buscarPorTestID(runtime.atualizar(), 'catalogo-chave-estoque')!.props.value).toBe(true);
      } finally {
        usuario.mockRestore();
      }
    });

    it.each(perfis)('RN-CORE-39: %s escolhe entre as duas filiais de venda sem ver a terceira', async (perfil) => {
      const { arvoreLocal, filiaisDoUsuarioLocal, filiaisLocais } = await import('../lib/local');
      const usuario = vi.spyOn(sim.ambiente, 'usuario').mockReturnValue({ id: 'u1', perfil, fuso: 'America/Manaus' });
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore([sistema('FREIOS')]), vinculos: [vinculo('FREIOS')] });
      vi.mocked(filiaisLocais).mockResolvedValueOnce(filiais);
      vi.mocked(filiaisDoUsuarioLocal).mockResolvedValueOnce({ filiaisVenda: ['b1', 'b2'], filialCadastro: 'b1', semFilial: false });
      try {
        const grade = await montarGrade();
        (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
        expect(buscarPorTestID(runtime.atualizar(), 'catalogo-chips-sistema')).toBeNull();
        await aguardar();
        const folha = runtime.atualizar();
        expect(buscarPorTestID(folha, 'catalogo-filtro-sem-opcoes')).toBeNull();
        expect(buscarPorTestID(folha, 'catalogo-filtro-filial-todas')).not.toBeNull();
        expect(buscarPorTestID(folha, 'catalogo-filtro-filial-b1')).not.toBeNull();
        expect(buscarPorTestID(folha, 'catalogo-filtro-filial-b3')).toBeNull();
        const rodape = buscarPorTestID(folha, 'rodape-fixo');
        expect(rodape?.filhos[0]?.filhos.map((botao) => botao.props.testID)).toEqual(['catalogo-filtro-ver', 'catalogo-filtro-limpar']);
        expect(buscarPorTestID(rodape!, 'catalogo-filtro-ver')!.props).toMatchObject({ nivel: 'principal', quebrarLinha: true });
        expect(buscarPorTestID(rodape!, 'catalogo-filtro-limpar')!.props).toMatchObject({ nivel: 'neutro', alto: true, quebrarLinha: true });
        (buscarPorTestID(folha, 'catalogo-filtro-filial-b2')!.props.onPress as () => void)();
        (buscarPorTestID(runtime.atualizar(), 'catalogo-filtro-ver')!.props.onPress as () => void)();
        const filtrada = runtime.atualizar();
        expect(buscarPorTestID(filtrada, 'catalogo-filtro-ver')).toBeNull();
        expect(buscarPorTestID(filtrada, 'catalogo-filtro')!.props.contagem).toBe(1);
        expect(buscarPorTestID(filtrada, 'catalogo-etiqueta-filial')!.props).toMatchObject({ texto: 'Filial Boa Vista', rotuloRemover: 'Remover filtro Filial Boa Vista' });
        (buscarPorTestID(filtrada, 'catalogo-filtro')!.props.onPress as () => void)();
        (buscarPorTestID(runtime.atualizar(), 'catalogo-filtro-limpar')!.props.onPress as () => void)();
        expect(buscarPorTestID(runtime.atualizar(), 'catalogo-etiqueta-filial')).toBeNull();
      } finally {
        usuario.mockRestore();
      }
    });

    it('RN-CAT-22: dois sistemas com produtos permitem filtrar mesmo sem escolha de filial', async () => {
      const { arvoreLocal } = await import('../lib/local');
      const sistemas = ['FREIOS', 'MOTOR'];
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore(sistemas.map(sistema)), vinculos: sistemas.map(vinculo) });
      const grade = await montarGrade();
      (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
      runtime.atualizar();
      await aguardar();
      const folha = runtime.atualizar();
      expect(buscarPorTestID(folha, 'catalogo-chip-sistema-FREIOS')!.props.contagem).toBe(1);
      expect(buscarPorTestID(folha, 'catalogo-chip-sistema-MOTOR')!.props.contagem).toBe(1);
      expect(buscarPorTestID(folha, 'catalogo-filtro-filial-b1')).toBeNull();
    });

    it('RN-CAT-22: o sistema recebido pela rota pode ser removido mesmo sem outra opção', async () => {
      const { arvoreLocal } = await import('../lib/local');
      sim.params = { no: 'FREIOS' };
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore([sistema('FREIOS')]), vinculos: [vinculo('FREIOS')] });
      const grade = await montarGrade();
      expect(buscarPorTestID(grade, 'catalogo-filtro')).toBeNull();
      (buscarPorTestID(grade, 'catalogo-etiqueta-sistema')!.props.onRemover as () => void)();
      expect(buscarPorTestID(runtime.atualizar(), 'catalogo-etiqueta-sistema')).toBeNull();
    });

    it('RN-CAT-22: duas famílias do sistema selecionado mantêm o filtro disponível', async () => {
      const { arvoreLocal } = await import('../lib/local');
      sim.params = { no: 'FREIOS' };
      const familias = ['PASTILHAS', 'DISCOS'];
      const nos = [sistema('FREIOS'), ...familias.map((id) => ({ ...sistema(id), nivel: 2, pai_id: 'FREIOS' }))];
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore(nos), vinculos: familias.map(vinculo) });
      const grade = await montarGrade();
      (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
      runtime.atualizar();
      await aguardar();
      const folha = runtime.atualizar();
      expect(buscarPorTestID(folha, 'catalogo-chips-sistema')).toBeNull();
      expect(buscarPorTestID(folha, 'catalogo-chip-familia-PASTILHAS')!.props.contagem).toBe(1);
      expect(buscarPorTestID(folha, 'catalogo-chip-familia-DISCOS')!.props.contagem).toBe(1);
    });

    it.each(perfis)('RN-CAT-22: %s chega direto às famílias do sistema único sem filtrar até tocar no chip', async (perfil) => {
      const { arvoreLocal, vitrineLocal } = await import('../lib/local');
      const usuario = vi.spyOn(sim.ambiente, 'usuario').mockReturnValue({ id: 'u1', perfil, fuso: 'America/Manaus' });
      const familias = ['PASTILHAS', 'DISCOS'];
      const nos = [sistema('FREIOS'), ...familias.map((id) => ({ ...sistema(id), nivel: 2, pai_id: 'FREIOS' }))];
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore(nos), vinculos: familias.map(vinculo) });
      vi.mocked(vitrineLocal).mockClear();
      try {
        const grade = await montarGrade();
        expect(buscarPorTestID(grade, 'catalogo-filtro')?.props.contagem).toBe(0);
        expect(buscarPorTestID(grade, 'catalogo-etiquetas')).toBeNull();
        (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
        runtime.atualizar();
        await aguardar();
        const folha = runtime.atualizar();
        expect(buscarPorTestID(folha, 'catalogo-chips-sistema')).toBeNull();
        expect(buscarPorTestID(folha, 'catalogo-chip-familia-PASTILHAS')!.props.contagem).toBe(1);
        expect(vitrineLocal).toHaveBeenCalledTimes(1);
        expect(vi.mocked(vitrineLocal).mock.calls[0]![1].chips).not.toHaveProperty('only_product_ids');
        (buscarPorTestID(folha, 'catalogo-chip-familia-DISCOS')!.props.onPress as () => void)();
        (buscarPorTestID(runtime.atualizar(), 'catalogo-filtro-ver')!.props.onPress as () => void)();
        await aguardar();
        const filtrada = runtime.atualizar();
        expect(buscarPorTestID(filtrada, 'catalogo-filtro')!.props.contagem).toBe(1);
        expect(buscarPorTestID(filtrada, 'catalogo-etiqueta-sistema')).toBeNull();
        expect(vitrineLocal).toHaveBeenLastCalledWith(sim.motor, expect.objectContaining({ chips: { only_product_ids: new Set([ITEM_1.id]) } }));
        (buscarPorTestID(filtrada, 'catalogo-etiqueta-familia')!.props.onRemover as () => void)();
        const limpa = runtime.atualizar();
        expect(buscarPorTestID(limpa, 'catalogo-etiquetas')).toBeNull();
        expect(buscarPorTestID(limpa, 'catalogo-filtro')!.props.contagem).toBe(0);
      } finally {
        usuario.mockRestore();
      }
    });

    it('RN-CAT-22: a contagem troca dois sistemas por duas famílias quando só um sistema atende à busca', async () => {
      const { arvoreLocal } = await import('../lib/local');
      sim.params = { q: 'Pastilha' };
      const familias = ['PASTILHAS', 'DISCOS'];
      const nos = [sistema('FREIOS'), sistema('MOTOR'), ...familias.map((id) => ({ ...sistema(id), nivel: 2, pai_id: 'FREIOS' }))];
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore(nos), vinculos: familias.map(vinculo) });
      const grade = await montarGrade();
      (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
      runtime.atualizar();
      await aguardar();
      const folha = runtime.atualizar();
      expect(buscarPorTestID(folha, 'catalogo-chips-sistema')).toBeNull();
      expect(buscarPorTestID(folha, 'catalogo-filtro-sem-opcoes')).toBeNull();
      expect(buscarPorTestID(folha, 'catalogo-chip-familia-PASTILHAS')!.props.contagem).toBe(1);
      expect(buscarPorTestID(folha, 'catalogo-chip-familia-DISCOS')!.props.contagem).toBe(1);
    });

    it('RN-CAT-22: se a contagem descarta o único grupo, explica a ausência e volta a avaliar ao mudar a busca', async () => {
      const { arvoreLocal, produtosLocais } = await import('../lib/local');
      vi.mocked(arvoreLocal).mockResolvedValueOnce({ arvore: montarArvore(['FREIOS', 'MOTOR'].map(sistema)), vinculos: [vinculo('FREIOS')] });
      vi.mocked(produtosLocais).mockClear();
      const grade = await montarGrade();
      expect(produtosLocais).toHaveBeenCalledTimes(1); // só a consulta da grade
      vi.mocked(produtosLocais).mockClear();
      (buscarPorTestID(grade, 'catalogo-filtro')!.props.onPress as () => void)();
      runtime.atualizar();
      await aguardar();
      const folha = runtime.atualizar();
      expect(buscarPorTestID(folha, 'catalogo-filtro-sem-opcoes')).not.toBeNull();
      expect(buscarPorTestID(folha, 'rodape-fixo')).toBeNull();
      expect(buscarPorTestID(folha, 'catalogo-filtro-limpar')).toBeNull();
      expect(buscarPorTestID(folha, 'catalogo-filtro-ver')).toBeNull();
      (buscarPorTestID(folha, 'catalogo-filtro')!.props.onFechar as () => void)();
      runtime.atualizar();
      const fechada = runtime.atualizar();
      expect(buscarPorTestID(fechada, 'catalogo-filtro')).toBeNull();
      expect(produtosLocais).toHaveBeenCalledTimes(1); // uma contagem ao abrir
      (buscarPorTestID(fechada, 'catalogo-busca')!.props.onChange as (v: string) => void)('Pastilha');
      (buscarPorTestID(runtime.atualizar(), 'catalogo-busca')!.props.onEnviar as () => void)();
      runtime.atualizar();
      expect(buscarPorTestID(runtime.atualizar(), 'catalogo-filtro')).not.toBeNull();
    });
  });

  it.each(['vendedor', 'promotor', 'supervisor', 'gerente'])('RF-CAT-02: %s volta da ficha com a busca, sem reaproveitar resultados', async (perfil) => {
    const usuario = vi.spyOn(sim.ambiente, 'usuario').mockReturnValue({ id: 'u1', perfil, fuso: 'America/Manaus' });
    const online = vi.spyOn(sim.ambiente, 'online').mockReturnValue(false);
    const { buscarLocal } = await import('../lib/local');
    const { irParaProduto } = await import('../rotas');
    const caminho = sim.caminho;
    vi.mocked(buscarLocal).mockClear();
    vi.mocked(irParaProduto).mockClear();
    try {
      let grade = runtime.montar(createElement(TelaCatalogo));
      await aguardar();
      grade = runtime.atualizar();
      await aguardar();
      grade = runtime.atualizar();
      (buscarPorTestID(grade, 'catalogo-busca')!.props.onChange as (v: string) => void)('Pastilha');
      grade = runtime.atualizar();
      (buscarPorTestID(grade, 'catalogo-busca')!.props.onEnviar as () => void)();
      runtime.atualizar();
      await aguardar();
      grade = runtime.atualizar();
      expect(buscarLocal).toHaveBeenCalledWith(sim.motor, expect.objectContaining({ q: 'Pastilha', offline: true }));
      (buscarPorTestID(grade, 'catalogo-item-P001')!.props.onPress as () => void)();
      expect(irParaProduto).toHaveBeenLastCalledWith(ITEM_1.id, null, null);
      sim.caminho = ['produto'];
      sim.params = { id: ITEM_1.id };
      runtime.montar(createElement(TelaProduto));
      online.mockReturnValue(true);
      vi.mocked(buscarLocal).mockClear();

      // GO_BACK transfere os parâmetros da entrada anterior para a rota genérica do shell.
      sim.caminho = caminho;
      sim.params = {};
      grade = runtime.montar(createElement(TelaCatalogo));
      expect(buscarPorTestID(grade, 'catalogo-busca')!.props.valor).toBe('Pastilha');
      await aguardar();
      runtime.atualizar();
      await aguardar();
      expect(buscarLocal).toHaveBeenCalledWith(sim.motor, expect.objectContaining({ q: 'Pastilha', perfil, offline: false }));
    } finally {
      usuario.mockRestore();
      online.mockRestore();
    }
  });

  it.each(['nova abertura', 'outra sessão', 'outro cliente', 'outro pedido', 'limpeza explícita'])('RF-CAT-02: a busca não reaparece após %s', (troca) => {
    let grade = runtime.montar(createElement(TelaCatalogo));
    (buscarPorTestID(grade, 'catalogo-busca')!.props.onChange as (v: string) => void)('Pastilha');
    grade = runtime.atualizar();
    if (troca === 'limpeza explícita') {
      (buscarPorTestID(grade, 'catalogo-busca')!.props.onLimpar as () => void)();
      runtime.atualizar();
    }
    runtime.resetar();
    if (troca === 'nova abertura') sim.caminho = ['catalogo'];
    if (troca === 'outra sessão') sim.motor = { ...sim.motor };
    if (troca === 'outro cliente') sim.params = { cliente: 'cliente-2' };
    if (troca === 'outro pedido') sim.params = { pedido: 'pedido-2' };
    grade = runtime.montar(createElement(TelaCatalogo));
    expect(buscarPorTestID(grade, 'catalogo-busca')!.props.valor).toBe('');
  });

  it.each(['motor', 'usuário', 'perfil', 'cliente', 'pedido', 'q', 'no', 'caminho'])('RF-CAT-02: troca de %s com a grade aberta isola texto e itens desde o primeiro quadro', async (troca) => {
    const usuario = vi.spyOn(sim.ambiente, 'usuario');
    const { buscarLocal } = await import('../lib/local');
    try {
      let grade = runtime.montar(createElement(TelaCatalogo));
      (buscarPorTestID(grade, 'catalogo-busca')!.props.onChange as (v: string) => void)('Pastilha');
      grade = runtime.atualizar();
      (buscarPorTestID(grade, 'catalogo-busca')!.props.onEnviar as () => void)();
      await aguardar();
      runtime.atualizar();
      await aguardar();
      grade = runtime.atualizar();
      expect(buscarPorTestID(grade, 'catalogo-item-P001')).not.toBeNull();
      expect(buscarPorTestID(grade, 'catalogo-busca')!.props.valor).toBe('Pastilha');
      vi.mocked(buscarLocal).mockClear();

      if (troca === 'motor') sim.motor = { ...sim.motor };
      else if (troca === 'usuário') usuario.mockReturnValue({ ...sim.ambiente.usuario(), id: 'u2' });
      else if (troca === 'perfil') usuario.mockReturnValue({ ...sim.ambiente.usuario(), perfil: 'gerente' });
      else if (troca === 'caminho') sim.caminho = [...sim.caminho];
      else sim.params = { [troca]: 'novo' };
      const esperado = troca === 'q' ? 'novo' : '';
      grade = runtime.atualizar();
      expect(buscarPorTestID(grade, 'catalogo-busca')!.props.valor).toBe(esperado);
      expect(buscarPorTestID(grade, 'catalogo-item-P001')).toBeNull();
      await aguardar();
      runtime.atualizar();
      await aguardar();
      expect(buscarLocal).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ q: 'Pastilha' }));

      // A troca não pode ter gravado o termo do contexto anterior no atual.
      runtime.resetar();
      grade = runtime.montar(createElement(TelaCatalogo));
      expect(buscarPorTestID(grade, 'catalogo-busca')!.props.valor).toBe(esperado);
    } finally {
      usuario.mockRestore();
    }
  });

  it('grade (catalogo.tsx): abre Folha sobre a tela preservando busca, filtros e montagem do Screen; exibe AvisoRodape ao concluir e mantém fallback abrir(ctx)', async () => {
    const abrirComFolha = vi.fn();
    const abrirFallback = vi.fn(() => 'Adicionado via fallback');
    sim.params = { cliente: 'cli-42' };
    sim.extensoes = [
      {
        id: 'adicionar-ao-orcamento',
        payload: { rotulo: 'Adicionar ao orçamento', testID: 'produto-adicionar-orcamento', icone: 'plus', onde: 'consulta', Folha: FolhaSimulada, abrir: abrirComFolha },
      },
      {
        id: 'acao-legada',
        payload: { rotulo: 'Ação legada', testID: 'produto-acao-legada', icone: 'check', onde: 'consulta', abrir: abrirFallback },
      },
    ];

    let arvore = runtime.montar(createElement(TelaCatalogo));
    await aguardar();
    arvore = runtime.atualizar();
    await aguardar();
    arvore = runtime.atualizar();

    expect(sim.screenMontagens).toBe(1);
    expect(sim.screenDesmontagens).toBe(0);

    // Aplica busca e liga filtro "Só com estoque" antes de abrir a folha
    (buscarPorTestID(arvore, 'catalogo-busca')!.props.onChange as (v: string) => void)('Pastilha');
    arvore = runtime.atualizar();
    (buscarPorTestID(arvore, 'catalogo-chave-estoque')!.props.onValueChange as (v: boolean) => void)(true);
    arvore = runtime.atualizar();
    await aguardar();
    arvore = runtime.atualizar();

    // Toca na ação com Folha no cartão do produto P001
    const btnFolha = buscarPorTestID(arvore, 'produto-adicionar-orcamento-P001');
    expect(btnFolha).not.toBeNull();
    (btnFolha!.props.onPress as () => void)();
    arvore = runtime.atualizar();

    // Folha abriu sobre a grade sem navegar nem desmontar Screen, mantendo busca e filtro intactos
    const folha = buscarPorTestID(arvore, 'folha-adicionar-orcamento');
    expect(folha).not.toBeNull();
    expect(abrirComFolha).not.toHaveBeenCalled();
    expect(sim.ultimoFolhaProps).toMatchObject({ produtoId: ITEM_1.id, produtoNome: ITEM_1.description, clienteId: 'cli-42' });
    expect(buscarPorTestID(arvore, 'catalogo-busca')!.props.valor).toBe('Pastilha');
    expect(buscarPorTestID(arvore, 'catalogo-chave-estoque')!.props.value).toBe(true);
    expect(sim.screenMontagens).toBe(1);
    expect(sim.screenDesmontagens).toBe(0);

    // Fechar sem concluir mantém tudo intacto e não exibe AvisoRodape
    sim.ultimoFolhaProps!.aoFechar();
    arvore = runtime.atualizar();
    expect(buscarPorTestID(arvore, 'folha-adicionar-orcamento')).toBeNull();
    expect(buscarPorTestID(arvore, 'catalogo-aviso-rodape')!.props.visivel).toBe(false);
    expect(buscarPorTestID(arvore, 'catalogo-busca')!.props.valor).toBe('Pastilha');

    // Reabre e conclui: fecha a folha e exibe AvisoRodape + anúncio de acessibilidade
    (buscarPorTestID(arvore, 'produto-adicionar-orcamento-P001')!.props.onPress as () => void)();
    arvore = runtime.atualizar();
    sim.ultimoFolhaProps!.aoConcluir('Adicionado ao orçamento #12');
    arvore = runtime.atualizar();

    expect(buscarPorTestID(arvore, 'folha-adicionar-orcamento')).toBeNull();
    expect(buscarPorTestID(arvore, 'catalogo-aviso-rodape')!.props).toMatchObject({
      visivel: true,
      texto: 'Adicionado ao orçamento #12',
      tom: 'sucesso',
    });
    expect(sim.anuncios).toContain('Adicionado ao orçamento #12');
    expect(buscarPorTestID(arvore, 'catalogo-busca')!.props.valor).toBe('Pastilha');
    expect(buscarPorTestID(arvore, 'catalogo-chave-estoque')!.props.value).toBe(true);
    expect(sim.screenDesmontagens).toBe(0);

    // Fallback para ação sem Folha executa abrir(ctx) e mostra retorno no AvisoRodape
    (buscarPorTestID(arvore, 'produto-acao-legada-P001')!.props.onPress as () => void)();
    await aguardar();
    arvore = runtime.atualizar();
    expect(abrirFallback).toHaveBeenCalledTimes(1);
    expect(buscarPorTestID(arvore, 'catalogo-aviso-rodape')!.props).toMatchObject({
      visivel: true,
      texto: 'Adicionado via fallback',
    });
  });

  it('ficha (produto.tsx): abre Folha sobre a ficha sem desmontar e exibe AvisoRodape ao concluir', async () => {
    const abrirComFolha = vi.fn();
    sim.params = { id: ITEM_1.id, cliente: 'cli-77' };
    sim.extensoes = [
      {
        id: 'adicionar-ao-orcamento',
        payload: { rotulo: 'Adicionar ao orçamento', testID: 'produto-adicionar-orcamento', icone: 'plus', onde: 'consulta', Folha: FolhaSimulada, abrir: abrirComFolha },
      },
    ];

    let arvore = runtime.montar(createElement(TelaProduto));
    await aguardar();
    arvore = runtime.atualizar();

    expect(buscarPorTestID(arvore, 'pagina-catalogo-produto')).not.toBeNull();
    const montagensAposPronta = sim.screenMontagens;

    // Toca em "Adicionar ao orçamento" na ficha do produto
    const botao = buscarPorTestID(arvore, 'produto-adicionar-orcamento-P001');
    expect(botao).not.toBeNull();
    (botao!.props.onPress as () => void)();
    arvore = runtime.atualizar();

    expect(buscarPorTestID(arvore, 'folha-adicionar-orcamento')).not.toBeNull();
    expect(abrirComFolha).not.toHaveBeenCalled();
    expect(sim.ultimoFolhaProps).toMatchObject({ produtoId: ITEM_1.id, produtoNome: ITEM_1.description, clienteId: 'cli-77' });
    expect(sim.screenMontagens).toBe(montagensAposPronta);

    // Concluir fecha a folha e exibe AvisoRodape sobre a ficha
    sim.ultimoFolhaProps!.aoConcluir('Item incluído no orçamento');
    arvore = runtime.atualizar();

    expect(buscarPorTestID(arvore, 'folha-adicionar-orcamento')).toBeNull();
    expect(buscarPorTestID(arvore, 'produto-aviso-rodape')!.props).toMatchObject({
      visivel: true,
      texto: 'Item incluído no orçamento',
      tom: 'sucesso',
    });
    expect(sim.anuncios).toContain('Item incluído no orçamento');
    expect(sim.screenMontagens).toBe(montagensAposPronta);
  });
});
