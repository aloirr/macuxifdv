/**
 * APP-UI-02 (Campo e Gestão → Pedidos → Novo pedido e Editar em Folha modal):
 * - Preserva `FolhaNovoPedidoInicial` → `onAbrirEditor` → `FolhaEditorPedido` sobre `OrdersScreen`;
 * - `Editar` / `Duplicar` em `OrdersScreen` e `OrderDetailScreen` abrem `FolhaEditorPedido` sobre a tela de origem sem desmontar lista/filtros/rolagem;
 * - Ficha do Cliente (`cliente.acoes`, Campo e Gestão `emNome`) repassa `origem: 'cliente'` preservando retorno exato à ficha;
 * - Camada modal quase tela cheia SEM `<Modal>` externo aninhado (evita `Modal` dentro de `Modal` no Android), preservando todas as 10 sub-folhas/diálogos internos;
 * - Rodapé fixo F12 fora da rolagem, 4 abas (`Venda`, `Itens`, `Entrega`, `Resumo`), `useBloquearSaida`, botão `Voltar` Android e `FolhaSaidaDoPedido`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    const filhos = [
      ...renderNo(props.rodapeFixo as ReactNode, `${caminho}/${String(tipo)}.rodapeFixo`),
      ...renderNo(props.children as ReactNode, `${caminho}/${String(tipo)}`),
    ];
    return [{ tipo: String(tipo), props, filhos }];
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
    useState<T>(inicial: T | (() => T)): [T, (v: T | ((a: T) => T)) => void] {
      const estado = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      if (estado.hooks.length <= idx) {
        estado.hooks[idx] = typeof inicial === 'function' ? (inicial as () => T)() : inicial;
      }
      const set = (valor: T | ((a: T) => T)) => {
        const atual = estado.hooks[idx] as T;
        const proximo = typeof valor === 'function' ? (valor as (a: T) => T)(atual) : valor;
        if (!Object.is(atual, proximo)) {
          estado.hooks[idx] = proximo;
          sujo = true;
          renderizarRaiz();
        }
      };
      return [estado.hooks[idx] as T, set];
    },
    useRef<T>(inicial: T): { current: T } {
      const estado = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      if (estado.hooks.length <= idx) estado.hooks[idx] = { current: inicial };
      return estado.hooks[idx] as { current: T };
    },
    useMemo<T>(fn: () => T, deps?: readonly unknown[]): T {
      const estado = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      const anterior = estado.hooks[idx] as { valor: T; deps?: readonly unknown[] } | undefined;
      if (!anterior || !deps || !depsIguais(anterior.deps, deps)) {
        const valor = fn();
        estado.hooks[idx] = { valor, deps };
        return valor;
      }
      return anterior.valor;
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T, deps?: readonly unknown[]): T {
      return this.useMemo(() => fn, deps);
    },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const estado = garantirNo(caminhoAtual);
      const idx = indiceHook++;
      const anterior = estado.efeitos.get(idx);
      if (!anterior || !deps || !depsIguais(anterior.deps, deps)) {
        efeitosRodar.push({ estado, idx, fn, deps });
      }
    },
  };
});

const mocks = vi.hoisted(() => {
  const listenersVoltar: Array<() => boolean> = [];
  const bloquearSaida = vi.fn();
  const routerMock = {
    push: vi.fn(),
    replace: vi.fn(),
    navigate: vi.fn(),
    back: vi.fn(),
    canGoBack: vi.fn(() => true),
    setParams: vi.fn(),
  };
  const rascunhos: Record<string, Record<string, unknown>> = {};
  const vendedor = {
    carregado: true,
    tz: 'America/Manaus',
    offline: false,
    v1: true,
    perfil: 'vendedor',
    preVendaLigada: true,
    sincronizadoEm: '2026-12-07T12:00:00.000Z',
    dados: {
      me: { seller: { id: 'vend-1', name: 'Carlos', branch_id: 'fil-1' }, tenant: { product_name: 'Macuxi FDV' } },
      politica: {
        seller_pct: 10,
        supervisor_pct: 15,
        manager_pct: 20,
        director_pct: 25,
        exceptions: [],
      },
      clientes: [
        { id: 'cli-1', erp_code: 'C001', trade_name: 'Oficina Manaus', legal_name: 'Oficina Manaus Ltda', cnpj: '12345678000199', city: 'Manaus', district: 'Centro', price_table_id: 'tab-1' },
      ],
      produtos: {
        'tab-1': {
          items: [
            { id: 'p1', erp_code: 'SKU-1', description: 'Filtro de óleo', unit: 'UN', price_cents: 5000, stock_total: 10 },
          ],
          faixas: [],
        },
      },
      rascunhos,
    },
    pedidos: [
      { id: 'ord-1', number: '10045', tipo: 'pedido', status: 'received', customer_id: 'cli-1', customer_name: 'Oficina Manaus', local: false },
    ],
    formas: [],
    prazos: [],
    enderecos: [],
    transportadoras: [],
    carteiras: [],
    unidades: [],
    filiais: [],
    saldosEstoque: [],
    similaresCatalogo: [],
    limiteDesconto: null,
    condicoesDe: vi.fn(() => []),
    limitesDe: vi.fn(() => ({ formas_pagamento: [], prazos_pagamento: [] })),
    situacaoDoCliente: vi.fn(() => ({ bloqueado: false, motivo_bloqueio: null })),
    garantirProdutos: vi.fn(async () => []),
    enviarPedido: vi.fn(async () => ({ kind: 'queued', id: 'ord-novo' })),
    salvarEdicao: vi.fn(async () => ({ kind: 'server', order: { id: 'ord-1', number: '10045', tipo: 'pedido', status: 'received' } })),
    guardarComoPedidoSalvo: vi.fn(() => ({ chave: 'salvo-1', gravado: Promise.resolve() })),
    descartarRascunho: vi.fn(async () => undefined),
    atualizarRascunho: vi.fn(async () => undefined),
    creditoDoCliente: vi.fn(async () => null),
    sugestoesDoPedido: vi.fn(async () => ({ mais_vendidos: [], combina: [], embalagem_maior: [] })),
    buscarProdutos: vi.fn(async () => ({ tipo: 'reserva' })),
    consultarVeiculos: vi.fn(async () => null),
    textosDeProdutos: vi.fn(async () => new Map()),
    fotosDeProdutos: vi.fn(async () => new Set()),
    abrirFotoProduto: vi.fn(async () => ({ tipo: 'indisponivel', texto: 'Sem foto' })),
  };
  return { listenersVoltar, bloquearSaida, routerMock, vendedor, rascunhos };
});

vi.mock('react', async () => {
  const real = await vi.importActual<typeof import('react')>('react');
  return {
    ...real,
    useState: runtime.useState.bind(runtime),
    useRef: runtime.useRef.bind(runtime),
    useMemo: runtime.useMemo.bind(runtime),
    useCallback: runtime.useCallback.bind(runtime),
    useEffect: runtime.useEffect.bind(runtime),
  };
});

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  BackHandler: {
    addEventListener: (_ev: string, fn: () => boolean) => {
      mocks.listenersVoltar.push(fn);
      return {
        remove: () => {
          const i = mocks.listenersVoltar.indexOf(fn);
          if (i >= 0) mocks.listenersVoltar.splice(i, 1);
        },
      };
    },
  },
  Keyboard: { dismiss: vi.fn(), isVisible: () => false },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: {
    absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    create: <T extends Record<string, unknown>>(x: T): T => x,
  },
  Text: 'Text',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));

vi.mock('expo-router', () => ({
  router: mocks.routerMock,
  useFocusEffect: (cb: () => void | (() => void)) => runtime.useEffect(cb, [cb]),
  useLocalSearchParams: () => ({}),
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  useAmbiente: () => ({
    online: () => true,
    usuario: () => ({ id: 'vend-1', nome: 'Carlos', perfil: 'vendedor' }),
    parametros: () => ({}),
    fracaoLiberada: () => false,
    http: { requisitar: vi.fn(async () => ({ disponivel: false })) },
  }),
  useExtensoes: () => [],
  useMotorSync: () => ({ motor: null }),
  usePode: () => true,
  useVisaoShell: () => ({ app: 'campo', modulosAtivos: ['vendedor', 'catalogo'] }),
  useBloquearSaida: (...args: unknown[]) => mocks.bloquearSaida(...args),
}));

vi.mock('@macuxi/ui/mobile', () => ({
  Abas: (props: Record<string, unknown>) => createElement('Abas', props),
  ALVO_TOQUE: 48,
  AvisoRodape: (props: Record<string, unknown>) => createElement('AvisoRodape', props),
  Badge: (props: Record<string, unknown>) => createElement('Badge', props),
  Banner: (props: Record<string, unknown>) => createElement('Banner', props),
  Botao: (props: Record<string, unknown>) => createElement('Botao', props),
  BotaoFiltro: (props: Record<string, unknown>) => createElement('BotaoFiltro', props),
  CABECALHO: { respiroCorpo: 12 },
  CabecalhoTela: (props: Record<string, unknown>) => createElement('CabecalhoTela', props),
  CampoBusca: (props: Record<string, unknown>) => createElement('CampoBusca', props),
  Card: (props: Record<string, unknown>) => createElement('Card', props),
  colors: {
    ground: '#f5f5f5',
    surface: '#ffffff',
    line: '#e0e0e0',
    lineSoft: '#eeeeee',
    lineStrong: '#cccccc',
    ink: '#111111',
    ink2: '#555555',
    ink3: '#888888',
    accent: '#0b2545',
    accentSoft: '#e8eef7',
    accentInk: '#0b2545',
    danger: '#c62828',
    dangerBg: '#fdecea',
    success: '#2e7d32',
    successBg: '#e8f5e9',
    scrim: 'rgba(0,0,0,0.45)',
  },
  Dialogo: (props: Record<string, unknown>) => createElement('Dialogo', props),
  EstadoVazio: (props: Record<string, unknown>) => createElement('EstadoVazio', props),
  EtiquetaFiltro: (props: Record<string, unknown>) => createElement('EtiquetaFiltro', props),
  Folha: (props: Record<string, unknown>) => createElement('Folha', props),
  FolhaSairDoFormulario: (props: Record<string, unknown>) => createElement('FolhaSairDoFormulario', props),
  FolhaVeiculo: (props: Record<string, unknown>) => createElement('FolhaVeiculo', props),
  fonte: { body: {}, semibold: {}, bold: {} },
  Icon: (props: Record<string, unknown>) => createElement('Icon', props),
  LinhaEtiquetas: (props: Record<string, unknown>) => createElement('LinhaEtiquetas', props),
  Loading: (props: Record<string, unknown>) => createElement('Loading', props),
  Pressionavel: (props: Record<string, unknown>) => createElement('Pressionavel', props),
  radius: { md: 8, lg: 12, folha: 20 },
  Screen: (props: Record<string, unknown>) => createElement('Screen', props),
  shadow: { folha: {} },
  Strong: (props: Record<string, unknown>) => createElement('Strong', props),
  type: { bodyStrong: {}, small: {}, sub: {}, body: {} },
  useAvisoRodape: () => ({ mostrar: vi.fn(), props: { chave: 0 } }),
}));

vi.mock('../state/use-vendedor', () => ({
  useVendedor: () => mocks.vendedor,
}));

vi.mock('../components/acima-do-teclado', () => ({
  AcimaDoTeclado: (props: Record<string, unknown>) => createElement('AcimaDoTeclado', props),
  useCampoAcimaDoTeclado: () => ({ ref: { current: null }, onScroll: vi.fn(), onLayout: vi.fn() }),
}));

vi.mock('../components/novo-pedido-abas', () => ({
  AbaVenda: (props: Record<string, unknown>) => createElement('AbaVenda', props),
  AbaEntrega: (props: Record<string, unknown>) => createElement('AbaEntrega', props),
  AbaResumo: (props: Record<string, unknown>) => createElement('AbaResumo', props),
  BotoesDoResumoView: (props: Record<string, unknown>) => createElement('BotoesDoResumoView', props),
  CampoEmNomeDe: (props: Record<string, unknown>) => createElement('CampoEmNomeDe', props),
  CardPagamento: (props: Record<string, unknown>) => createElement('CardPagamento', props),
  FimDaAbaItens: (props: Record<string, unknown>) => createElement('FimDaAbaItens', props),
  linhasDoLeveMais: () => [],
}));

vi.mock('../components/area-alertas', () => ({
  AreaAlertas: (props: Record<string, unknown>) => createElement('AreaAlertas', props),
}));
vi.mock('../components/busca-itens', () => ({
  MostrarMais: (props: Record<string, unknown>) => createElement('MostrarMais', props),
  ResultadosDaBusca: (props: Record<string, unknown>) => createElement('ResultadosDaBusca', props),
  SemResultadoDaBusca: (props: Record<string, unknown>) => createElement('SemResultadoDaBusca', props),
  VisorDeFoto: (props: Record<string, unknown>) => createElement('VisorDeFoto', props),
}));
vi.mock('../components/desconto-geral', () => ({
  DescontoGeral: (props: Record<string, unknown>) => createElement('DescontoGeral', props),
}));
vi.mock('../components/folha-do-item', () => ({
  FolhaDoItem: (props: Record<string, unknown>) => createElement('FolhaDoItem', props),
}));
vi.mock('../components/folha-de-opcoes', () => ({
  FolhaDeOpcoes: (props: Record<string, unknown>) => createElement('FolhaDeOpcoes', props),
}));
vi.mock('../components/icone-ia-estrelas', () => ({
  BotaoIaEstrelas: (props: Record<string, unknown>) => createElement('BotaoIaEstrelas', props),
}));
vi.mock('../components/seletor-cliente-pagamento', () => ({
  resolverResumoPagamento: () => ({ paymentTerms: 'Boleto · 30 dias', prazoPercentualAjuste: 0 }),
  SeletorClientePagamento: (props: Record<string, unknown>) => createElement('SeletorClientePagamento', props),
}));

import { FolhaNovoPedidoInicial } from '../components/folha-novo-pedido-inicial';
import { FolhaEditorPedido } from './new-order-screen';

(globalThis as { React?: unknown }).React = { createElement, Fragment };

function buscar(no: NoRender, pred: (n: NoRender) => boolean): NoRender[] {
  const res: NoRender[] = [];
  const visitar = (n: NoRender) => {
    if (pred(n)) res.push(n);
    for (const f of n.filhos) visitar(f);
  };
  visitar(no);
  return res;
}

function porTestID(no: NoRender, id: string): NoRender | undefined {
  return buscar(no, (n) => n.props.testID === id)[0];
}

describe('APP-UI-02: FolhaNovoPedidoInicial → FolhaEditorPedido (comportamento vivo)', () => {
  beforeEach(() => {
    runtime.resetar();
    mocks.listenersVoltar.length = 0;
    mocks.bloquearSaida.mockReset();
    mocks.routerMock.push.mockReset();
    mocks.routerMock.replace.mockReset();
    mocks.routerMock.back.mockReset();
    mocks.vendedor.salvarEdicao.mockClear();
    mocks.vendedor.enviarPedido.mockClear();
    mocks.vendedor.formas = [];
    mocks.vendedor.prazos = [];
    mocks.vendedor.limitesDe.mockReturnValue({ formas_pagamento: [], prazos_pagamento: [] });
    for (const k of Object.keys(mocks.rascunhos)) delete mocks.rascunhos[k];
  });

  it('FolhaNovoPedidoInicial aciona onAbrirEditor sobre a lista em vez de navegar com router.push', async () => {
    const onFechar = vi.fn();
    const onConfirmar = vi.fn(async () => undefined);
    const onAbrirEditor = vi.fn();

    let arvore = runtime.montar(
      createElement(FolhaNovoPedidoInicial, {
        visivel: true,
        clientes: mocks.vendedor.dados.clientes as never,
        formas: [],
        prazos: [],
        limitesDe: mocks.vendedor.limitesDe,
        emNome: false,
        onFechar,
        onConfirmar,
        onAbrirEditor,
      }),
    );

    const seletor = buscar(arvore, (n) => n.tipo === 'SeletorClientePagamento')[0];
    expect(seletor).toBeDefined();
    (seletor?.props.onMudarCliente as (c: unknown, p: { formaId: null; prazoId: null }) => void)(
      mocks.vendedor.dados.clientes[0],
      { formaId: null, prazoId: null },
    );
    arvore = runtime.atualizar();

    const continuar = porTestID(arvore, 'novo-pedido-inicial-continuar');
    expect(continuar?.props.desligado).toBe(false);
    (continuar?.props.onPress as () => void)();
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirmar).toHaveBeenCalledTimes(1);
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(onAbrirEditor).toHaveBeenCalledWith({ customerId: 'cli-1' });
    expect(mocks.routerMock.push).not.toHaveBeenCalled();
  });

  it('FolhaEditorPedido monta camada modal quase tela cheia com 4 abas, rodapé fixo F12 e sem Modal externo aninhado', () => {
    const onFechar = vi.fn();
    const arvore = runtime.montar(
      createElement(FolhaEditorPedido, {
        visivel: true,
        customerId: 'cli-1',
        origem: 'pedidos',
        onFechar,
      }),
    );

    const camada = porTestID(arvore, 'folha-editor-pedido');
    expect(camada).toBeDefined();
    expect(camada?.tipo).toBe('View');
    expect(camada?.props.accessibilityViewIsModal).toBe(true);

    // Cabeçalho modal com botão X, 4 abas e rodapé fixo F12 fora do ScrollView
    expect(porTestID(arvore, 'order-editor-cabecalho-modal')).toBeDefined();
    expect(porTestID(arvore, 'order-editor-fechar')).toBeDefined();
    const abas = porTestID(arvore, 'abas-pedido');
    expect((abas?.props.abas as Array<{ id: string }>).map((a) => a.id)).toEqual(['venda', 'itens', 'entrega', 'resumo']);

    const rodapeFixo = porTestID(arvore, 'order-editor-rodape-fixo');
    expect(rodapeFixo).toBeDefined();
    expect(porTestID(rodapeFixo!, 'avancar')).toBeDefined();
    expect(porTestID(rodapeFixo!, 'order-editor-rodape-cancelar')).toBeDefined();

    // Sem alteração: X fecha direto devolvendo à tela de origem
    (porTestID(arvore, 'order-editor-fechar')?.props.onPress as () => void)();
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(mocks.routerMock.replace).not.toHaveBeenCalled();
  });

  it('no modo modal, BackHandler consome Voltar Android na aba Venda sem fechar a tela de origem e aciona FolhaSaidaDoPedido se alterado', () => {
    mocks.rascunhos['cli-1'] = {
      customer_id: 'cli-1',
      lines: { 'p1@UN': 2 },
      ajustes: {},
      discount_pct: 0,
      payment_terms: 'À vista',
      updated_at: '2026-12-07T15:00:00.000Z',
    };
    const onFechar = vi.fn();
    let arvore = runtime.montar(
      createElement(FolhaEditorPedido, {
        visivel: true,
        customerId: 'cli-1',
        origem: 'pedidos',
        onFechar,
      }),
    );

    // useBloquearSaida ativo com pedido alterado
    expect(mocks.bloquearSaida).toHaveBeenCalledWith(true, expect.any(Function));
    expect(mocks.listenersVoltar.length).toBeGreaterThan(0);

    // Voltar Android na aba Venda com alteração: consome evento e abre FolhaSaidaDoPedido
    const consumido = mocks.listenersVoltar[mocks.listenersVoltar.length - 1]!();
    expect(consumido).toBe(true);
    arvore = runtime.atualizar();

    const folhaSair = porTestID(arvore, 'folha-sair');
    expect(folhaSair?.props.visivel).toBe(true);
    expect(onFechar).not.toHaveBeenCalled();
  });

  it('na edição modal (editId), X aciona FolhaSaidaDoPedido com opções da edição e salvar chama onConcluir sem sair da tela de origem', async () => {
    mocks.vendedor.formas = [{ id: 'fp-1', codigo: 'BOL', nome: 'Boleto', ativo: true, ordem: 1 }] as never;
    mocks.vendedor.prazos = [{ id: 'pz-1', forma_pagamento_id: 'fp-1', codigo: '30D', descricao: '30 dias', parcelas_dias: [30], prazo_medio_dias: 30, ordem: 1, ativo: true }] as never;
    mocks.vendedor.limitesDe.mockReturnValue({ formas_pagamento: null } as never);
    mocks.rascunhos['edit:ord-1'] = {
      customer_id: 'cli-1',
      lines: { 'p1@UN': 1 },
      ajustes: {},
      discount_pct: 0,
      payment_terms: 'Boleto · 30 dias',
      forma_pagamento_id: 'fp-1',
      prazo_pagamento_id: 'pz-1',
      aba: 'resumo',
      updated_at: '2026-12-07T15:00:00.000Z',
    };
    const onFechar = vi.fn();
    const onConcluir = vi.fn();

    let arvore = runtime.montar(
      createElement(FolhaEditorPedido, {
        visivel: true,
        customerId: 'cli-1',
        editId: 'ord-1',
        origem: 'detalhe',
        onFechar,
        onConcluir,
      }),
    );

    // Botões do Resumo renderizados no rodapé fixo F12 (e ocultados dentro de AbaResumo)
    const abaResumo = buscar(arvore, (n) => n.tipo === 'AbaResumo')[0];
    expect(abaResumo?.props.ocultarBotoes).toBe(true);
    const botoesResumo = buscar(porTestID(arvore, 'order-editor-rodape-fixo')!, (n) => n.tipo === 'BotoesDoResumoView')[0];
    expect(botoesResumo).toBeDefined();

    // Tocar no X na edição abre FolhaSaidaDoPedido
    (porTestID(arvore, 'order-editor-fechar')?.props.onPress as () => void)();
    arvore = runtime.atualizar();
    expect(porTestID(arvore, 'folha-sair')?.props.visivel).toBe(true);

    // Continuar editando fecha a folha de saída
    (porTestID(arvore, 'folha-sair')?.props.onAcao as (a: string) => void)('continuar');
    arvore = runtime.atualizar();
    expect(porTestID(arvore, 'folha-sair')?.props.visivel).toBe(false);

    // Salvar alterações chama onConcluir devolvendo à tela de detalhe sem router.replace
    const botoesAtual = buscar(porTestID(arvore, 'order-editor-rodape-fixo')!, (n) => n.tipo === 'BotoesDoResumoView')[0];
    (botoesAtual?.props.onSalvarAlteracoes as () => void)();
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.vendedor.salvarEdicao).toHaveBeenCalledTimes(1);
    expect(onConcluir).toHaveBeenCalledWith(
      expect.objectContaining({
        pedidoId: 'ord-1',
        aviso: expect.stringContaining('10045'),
      }),
    );
    expect(mocks.routerMock.replace).not.toHaveBeenCalled();
  });
});

describe('APP-UI-02: integração nos pontos de entrada (OrdersScreen, OrderDetailScreen, Ficha do Cliente e fallback)', () => {
  const ler = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

  it('RN-VEN-42: edição no servidor usa o mesmo aviso antes do envio e na queda de conexão, sem criar outra entrada na fila', () => {
    const hook = ler('../state/use-vendedor.ts');
    const salvar = hook.slice(hook.indexOf('const salvarEdicao ='), hook.indexOf('const orcamentosParaAdicionar ='));
    expect(salvar).toContain('motor.alterar(orderId,');
    expect(salvar).not.toContain('motor.enfileirar');
    // Orçamento recebido e pedido legado usam a mesma orientação da tela.
    expect(salvar.match(/if \(!ambiente\.online\(\)\) throw new Error\(TEXTO_SEM_SINAL_PARA_SALVAR\)/g)).toHaveLength(2);
    expect(salvar.match(/if \(ehSemConexao\(e\)\) throw new Error\(TEXTO_SEM_SINAL_PARA_SALVAR\)/g)).toHaveLength(2);
  });

  it('OrdersScreen abre FolhaEditorPedido sobre a lista em Novo (via FolhaNovoPedidoInicial), Editar/Duplicar e IA preservando lista/filtros', () => {
    const src = ler('orders-screen.tsx');
    expect(src).toContain('<FolhaNovoPedidoInicial');
    expect(src).toContain('onAbrirEditor={({ customerId, emNome }) =>');
    expect(src).toContain('<FolhaEditorPedido');
    expect(src).toContain("setEditorModal({ customerId: o.customer_id, rascunhoId: o.id, origem: 'pedidos' })");
    expect(src).toContain("acao === 'editar' ? { customerId: r.customerId, editId: o.id, origem: 'pedidos' }");
    expect(src).toContain('void refreshOrders();');
    expect(src).not.toContain('irParaNovoPedido');
  });

  it('OrderDetailScreen abre FolhaEditorPedido sobre o detalhe ao Editar/Duplicar e recarrega o pedido ao concluir', () => {
    const src = ler('order-detail-screen.tsx');
    expect(src).toContain('<FolhaEditorPedido');
    expect(src).toContain("mode === 'edit' ? { customerId: r.customerId, editId: id ?? null, origem: 'detalhe' }");
    expect(src).toContain('if (abrirConversao) void transformar();');
    expect(src).not.toContain('irParaNovoPedido');
  });

  it('Ficha do Cliente (cliente.acoes Campo e Gestão emNome) passa origem cliente e mantém fallback /m/novo-pedido', () => {
    const idx = ler('../index.ts');
    const ext = idx.slice(idx.indexOf('extensoes: ['));
    const blocoCampo = ext.slice(ext.indexOf("id: 'novo-pedido'"), ext.indexOf("id: 'novo-pedido-em-nome'"));
    const blocoGestao = ext.slice(ext.indexOf("id: 'novo-pedido-em-nome'"), ext.indexOf("id: 'adicionar-ao-orcamento'"));
    expect(blocoCampo).toContain("origem: 'cliente'");
    expect(blocoGestao).toContain("emNome: true, origem: 'cliente'");

    const rascunhos = ler('rascunhos-screen.tsx');
    const retomada = ler('../components/retomada-do-pedido.tsx');
    expect(rascunhos).toContain('irParaNovoPedido(');
    expect(retomada).toContain('irParaNovoPedido(');
  });

  it('preserva todas as sub-folhas/diálogos internos e teclado dentro do editor de pedidos', () => {
    const src = ler('new-order-screen.tsx');
    for (const simbolo of [
      '<FolhaVeiculo',
      '<VisorDeFoto',
      '<FolhaDoItem',
      '<Dialogo',
      '<FolhaSaidaDoPedido',
      '<FolhaDeOpcoes',
      '<DescontoGeral',
      '<AbaEntrega',
      '<AcimaDoTeclado>',
      'useCampoAcimaDoTeclado()',
      'useBloquearSaida(alterado',
    ]) {
      expect(src).toContain(simbolo);
    }
  });
});
