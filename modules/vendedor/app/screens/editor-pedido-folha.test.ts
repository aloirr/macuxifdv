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

import type { MembroEquipeEmNome } from '../../contracts/extensoes';
import type { ModeloDoCredito } from '../lib/credito-cliente';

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

type AtualizarRascunho = (
  chave: string,
  clienteId: string,
  alterar: (rascunho: Record<string, unknown>) => Record<string, unknown>,
) => Promise<void>;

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

const janela = vi.hoisted(() => ({ width: 320, fontScale: 1 }));
const equipe = vi.hoisted(() => [] as MembroEquipeEmNome[]);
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
          precos_embalagens: {} as Record<string, Record<string, number>>,
        },
      },
      rascunhos,
    },
    pedidos: [
      { id: 'ord-1', number: '10045', tipo: 'pedido', status: 'received', customer_id: 'cli-1', customer_name: 'Oficina Manaus', local: false },
      { id: 'orc-1', number: '', tipo: 'orcamento', status: 'draft', customer_id: 'cli-1', customer_name: 'Oficina Manaus', local: true },
    ],
    formas: [],
    prazos: [],
    enderecos: [],
    transportadoras: [],
    carteiras: [],
    unidades: [] as { produto_id: string; unidade: string; fator: number; padrao: boolean }[],
    filiais: [] as { id: string; minimo_cif_cents: number }[],
    saldosEstoque: [],
    similaresCatalogo: [],
    limiteDesconto: null,
    condicoesDe: vi.fn(() => []),
    limitesDe: vi.fn(() => ({ formas_pagamento: [], prazos_pagamento: [] })),
    situacaoDoCliente: vi.fn(() => ({ ativo: true, bloqueado: false, cadastro_incompleto: false, campos_faltantes: [] })),
    garantirProdutos: vi.fn(async () => []),
    chaveDaTabela: () => 'tab-1',
    tabelaDe() { return this.dados.produtos['tab-1'].items; },
    enviarPedido: vi.fn(async () => ({ kind: 'queued', id: 'ord-novo' })),
    salvarEdicao: vi.fn(async () => ({ kind: 'server', order: { id: 'ord-1', number: '10045', tipo: 'pedido', status: 'received' } })),
    guardarComoPedidoSalvo: vi.fn(() => ({ chave: 'salvo-1', gravado: Promise.resolve() })),
    descartarRascunho: vi.fn(async () => undefined),
    atualizarRascunho: vi.fn<AtualizarRascunho>(async () => undefined),
    creditoDoCliente: vi.fn(async (): Promise<ModeloDoCredito | null> => null),
    sugestoesDoPedido: vi.fn(async () => ({ mais_vendidos: [], combina: [], embalagem_maior: [] })),
    buscarProdutos: vi.fn(async () => ({ tipo: 'reserva' })),
    consultarVeiculos: vi.fn(async () => null),
    textosDeProdutos: vi.fn(async () => new Map()),
    fotosDeProdutos: vi.fn(async () => new Set()),
    abrirFotoProduto: vi.fn(async () => ({ tipo: 'indisponivel', texto: 'Sem foto' })),
  };
  const tecladoAberto = vi.fn((_nome: string, _ouvir: (e: { endCoordinates: { screenY: number } }) => void) => ({ remove: vi.fn() }));
  const emFoco = vi.fn();
  return { listenersVoltar, bloquearSaida, routerMock, vendedor, rascunhos, tecladoAberto, emFoco, iaDisponivel: false,
    mostrarAviso: vi.fn(), online: true, motor: null as object | null, solicitarSugestao: vi.fn(), parametrosPagina: {} as Record<string, string> };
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
  Keyboard: { dismiss: vi.fn(), isVisible: () => false, addListener: mocks.tecladoAberto },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  useWindowDimensions: () => janela,
  Platform: { OS: 'android' },
  StatusBar: { currentHeight: 24 },
  TextInput: { State: { currentlyFocusedInput: mocks.emFoco } },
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
  useLocalSearchParams: () => mocks.parametrosPagina,
}));

vi.mock('@macuxi/platform-sdk/react', () => {
  // A instância do SDK é estável entre renders. Uma nova a cada chamada repetiria o GET de status da IA.
  const ambiente = {
    online: () => mocks.online,
    usuario: () => ({ id: 'vend-1', nome: 'Carlos', perfil: 'vendedor' }),
    parametros: () => ({}),
    fracaoLiberada: () => false,
    http: {
      requisitar: vi.fn(async (metodo: string, _rota: string, opcoes?: { body: unknown }) => metodo === 'POST' ? mocks.solicitarSugestao(opcoes?.body) : ({
        disponivel: mocks.iaDisponivel, habilitado_empresa: true, provedor_configurado: true, usado_mes: 1, limite_mes: 5,
      })),
    },
  };
  return {
    useAmbiente: () => ambiente,
    useExtensoes: (slot: string) => slot === 'pedido.equipe_em_nome' ? [{ payload: { usarMembros: () => equipe } }] : [],
    useMotorSync: () => ({ motor: mocks.motor }),
    usePode: () => true,
    useVisaoShell: () => ({ app: mocks.vendedor.perfil === 'vendedor' ? 'campo' : 'gestao', modulosAtivos: ['vendedor', 'catalogo'] }),
    useBloquearSaida: (...args: unknown[]) => mocks.bloquearSaida(...args),
  };
});

vi.mock('@macuxi/ui/mobile', () => ({
  Abas: (props: Record<string, unknown>) => createElement('Abas', props),
  ALVO_TOQUE: 48,
  space: { xs: 4, sm: 8, md: 12, lg: 16 },
  BARRA_DE_ACOES: { alturaNoCelular: 52, respiro: { lados: 20, topo: 12, baixoMinimo: 12, entre: 12 } },
  AvisoRodape: (props: Record<string, unknown>) => createElement('AvisoRodape', props),
  Badge: (props: Record<string, unknown>) => createElement('Badge', props),
  Banner: (props: Record<string, unknown>) => createElement('Banner', props),
  Botao: (props: Record<string, unknown>) => createElement('Botao', props),
  BotaoFiltro: (props: Record<string, unknown>) => createElement('BotaoFiltro', props),
  CABECALHO: { respiroCorpo: 12 },
  TrechosDosCodigos: (props: Record<string, unknown>) => createElement('TrechosDosCodigos', props),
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
  fonte: { body: {}, semibold: {}, bold: {}, mono: { fontFamily: 'monospace' } },
  ESTILO_CAMPO: { entradaObrigatoria: { borderColor: 'obrigatorio' } },
  RotuloCampo: (props: Record<string, unknown>) => createElement('RotuloCampo', props),
  Icon: (props: Record<string, unknown>) => createElement('Icon', props),
  LinhaEtiquetas: (props: Record<string, unknown>) => createElement('LinhaEtiquetas', props),
  ListaSuspensa: (props: Record<string, unknown>) => createElement('ListaSuspensa', props),
  Loading: (props: Record<string, unknown>) => createElement('Loading', props),
  Pressionavel: (props: Record<string, unknown>) => createElement('Pressionavel', props),
  radius: { md: 8, lg: 12, folha: 20 },
  Screen: (props: Record<string, unknown>) => createElement('Screen', props),
  shadow: { folha: {} },
  Strong: (props: Record<string, unknown>) => createElement('Strong', props),
  type: { bodyStrong: {}, small: {}, sub: {}, body: {} },
  DescontoCompacto: 'DescontoCompacto',
  Passo: 'Passo',
  Segmentado: 'Segmentado',
  useAvisoRodape: () => ({ mostrar: mocks.mostrarAviso, props: { chave: 0 } }),
}));

vi.mock('../state/use-vendedor', () => ({
  useVendedor: () => mocks.vendedor,
}));

vi.mock('../components/novo-pedido-abas', async (carregar) => ({
  ...await carregar<typeof import('../components/novo-pedido-abas')>(),
  AbaVenda: (props: Record<string, unknown>) => createElement('AbaVenda', props, props.emNome as ReactNode),
  AbaEntrega: (props: Record<string, unknown>) => createElement('AbaEntrega', props),
  AbaResumo: (props: Record<string, unknown>) => createElement('AbaResumo', props),
  CardPagamento: (props: Record<string, unknown>) => createElement('CardPagamento', props),
  FimDaAbaItens: (props: Record<string, unknown>) => createElement('FimDaAbaItens', props),
  linhasDoLeveMais: () => [],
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

import { FolhaNovoPedidoInicial } from '../components/folha-novo-pedido-inicial';
import NewOrderScreen, { FolhaEditorPedido } from './new-order-screen';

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
    equipe.length = 0;
    janela.width = 320;
    janela.fontScale = 1;
    mocks.iaDisponivel = false;
    mocks.online = true;
    mocks.motor = null;
    mocks.solicitarSugestao.mockReset();
    mocks.vendedor.atualizarRascunho.mockReset();
    mocks.vendedor.dados.produtos['tab-1'].items.splice(1);
    mocks.vendedor.dados.produtos['tab-1'].precos_embalagens = {};
    mocks.vendedor.unidades = [];
    mocks.vendedor.filiais = [];
    mocks.mostrarAviso.mockReset();
    mocks.vendedor.perfil = 'vendedor';
    mocks.tecladoAberto.mockClear();
    mocks.emFoco.mockReset();
    mocks.listenersVoltar.length = 0;
    mocks.bloquearSaida.mockReset();
    mocks.routerMock.push.mockReset();
    mocks.routerMock.replace.mockReset();
    mocks.routerMock.back.mockReset();
    mocks.vendedor.salvarEdicao.mockClear();
    mocks.vendedor.descartarRascunho.mockClear();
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

    const cliente = porTestID(arvore, 'novo-pedido-inicial-cliente-cli-1');
    expect(cliente).toBeDefined();
    expect(porTestID(arvore, 'novo-pedido-inicial-forma')).toBeUndefined();
    expect(porTestID(arvore, 'novo-pedido-inicial-prazo')).toBeUndefined();
    expect(porTestID(arvore, 'novo-pedido-inicial-continuar')?.props.desligado).toBe(true);
    (cliente?.props.onPress as () => void)();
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

  it.each([false, true])('RN-VEN-25: forma e prazo único abrem acima do rodapé fixo na abertura (emNome=%s)', (emNome) => {
    let arvore = runtime.montar(
      createElement(FolhaNovoPedidoInicial, {
        visivel: true,
        clientes: mocks.vendedor.dados.clientes as never,
        formas: [
          { id: 'din', codigo: 'DIN', nome: 'À vista', ativo: true, ordem: 1 },
          { id: 'pix', codigo: 'PIX', nome: 'Pix', ativo: true, ordem: 2 },
        ],
        prazos: [{ id: 'p0', forma_pagamento_id: 'pix', codigo: '0', descricao: 'À vista', parcelas_dias: [0], prazo_medio_dias: 0, ordem: 1, ativo: true }],
        limitesDe: () => ({ formas_pagamento: ['PIX'] }),
        emNome,
        onFechar: vi.fn(),
        onConfirmar: vi.fn(),
      }),
    );
    const obrigatorio = (no: NoRender) => buscar(no, (n) => n.tipo === 'RotuloCampo' && n.props.children === 'Cliente' && n.props.obrigatorio === true);
    expect(obrigatorio(arvore)).toHaveLength(1);
    expect(porTestID(arvore, 'novo-pedido-inicial-busca-cliente')?.props.obrigatorio).toBeUndefined();
    expect(porTestID(arvore, 'novo-pedido-inicial-forma')?.props.desligado).toBe(true);
    expect(porTestID(arvore, 'novo-pedido-inicial-prazo')?.props.desligado).toBe(true);
    (porTestID(arvore, 'novo-pedido-inicial-cliente-cli-1')?.props.onPress as () => void)();
    arvore = runtime.atualizar();
    expect(obrigatorio(arvore)).toHaveLength(1);
    const escolhido = porTestID(arvore, 'novo-pedido-inicial-cliente-selecionado')!;
    expect(buscar(escolhido, (n) => n.tipo === 'TrechosDosCodigos')[0]?.props.codigos).toEqual({ erp: 'C001' });
    expect(buscar(escolhido, (n) => n.tipo === 'Text' && n.props.accessibilityLabel === 'Código ERP C001, Manaus')).toHaveLength(1);
    const forma = porTestID(arvore, 'novo-pedido-inicial-forma')!.props;
    const prazo = porTestID(arvore, 'novo-pedido-inicial-prazo')!.props;
    expect(forma).toMatchObject({ obrigatorio: true, preferirAcima: true, desligado: false, valor: 'pix' });
    expect(forma.opcoes).toContainEqual(expect.objectContaining({ id: 'din', desabilitada: true, motivo: expect.any(String) }));
    expect(prazo).toMatchObject({ obrigatorio: true, preferirAcima: true, desligado: false, valor: 'p0', opcoes: [{ id: 'p0' }] });
    expect(porTestID(arvore, 'novo-pedido-inicial-sheet')?.props.evitarTeclado).toBe(true);
    const rodape = porTestID(arvore, 'novo-pedido-inicial-rodape')!;
    expect(rodape.props.style).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(buscar(rodape, (n) => n.tipo === 'Botao').map((n) => n.props.quebrarLinha)).toEqual([true, true]);
    expect(porTestID(rodape, 'novo-pedido-inicial-continuar')?.props.desligado).toBe(false);
    expect(porTestID(rodape, 'novo-pedido-inicial-cancelar')?.props.desligado).toBe(false);
  });

  it.each([
    ['sem vendedores', null],
    ['apenas inativo', false],
    ['disponível', true],
  ] as const)('RN-VEN-35: Em nome de no Gestão indica a exigência quando editável (%s)', (_caso, ativo) => {
    mocks.vendedor.perfil = 'gerente';
    if (ativo !== null) equipe.push({
      usuario_id: '22222222-2222-4222-8222-222222222222', nome: 'Vendedor da equipe', perfil: 'vendedor',
      equipe_id: null, equipe_nome: null, ativo,
    });
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', origem: 'cliente', emNomeLivre: true, onFechar: vi.fn() }));
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('venda');
    const venda = runtime.atualizar();
    const campo = porTestID(venda, 'em-nome-de')!;
    expect(campo.props.rotulo).toBe('Em nome de');
    expect(campo.props.obrigatorio).toBe(ativo === true);
    expect(campo.props.falta).toBeNull();
    expect(Boolean(porTestID(venda, 'em-nome-de-vazio'))).toBe(ativo === null);
    if (ativo !== null) expect(campo.props.opcoes).toMatchObject([{ desabilitada: !ativo, motivo: ativo ? null : 'Saiu da equipe' }]);
    (porTestID(venda, 'avancar')!.props.onPress as () => void)();
    (porTestID(runtime.atualizar(), 'abas-pedido')!.props.onChange as (id: string) => void)('resumo');
    const alerta = porTestID(runtime.atualizar(), 'alerta-faltante-Venda-Falta vendedor')!;
    expect(alerta).toBeDefined();
    (alerta.props.onPress as () => void)();
    const retorno = runtime.atualizar();
    expect(porTestID(retorno, 'abas-pedido')?.props.valor).toBe('venda');
    const seletor = porTestID(retorno, 'em-nome-de')!;
    expect(seletor.props.obrigatorio).toBe(ativo === true);
    expect(seletor.props.falta).toBe(ativo ? 'Obrigatório' : null);
    expect(Boolean(porTestID(retorno, 'em-nome-de-vazio'))).toBe(ativo === null);
    if (ativo === false) expect(seletor.props.opcoes).toMatchObject([{ desabilitada: true, motivo: 'Saiu da equipe' }]);
  });

  it.each([
    ['vendedor', 320, 1, 136],
    ['supervisor', 320, 1.5, 188],
    ['gerente', 320, 2, 240],
    ['gerente', 260, 2, 220],
  ] as const)('mesmas larguras em Venda e Resumo de %s, janela %i, escala %f', (perfil, width, fontScale, minWidth) => {
    mocks.vendedor.perfil = perfil;
    Object.assign(janela, { width, fontScale });
    const emNome = perfil === 'vendedor' ? {} : { vendedorEmNomeId: 'vend-1', vendedorEmNomeNome: 'Carlos' };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn(), ...emNome }));
    for (const aba of ['venda', 'resumo']) {
      (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)(aba);
      const atual = runtime.atualizar();
      expect(porTestID(atual, 'em-nome-de')).toBeUndefined();
      const principal = aba === 'venda' ? 'avancar' : 'salvar-pedido';
      const barra = buscar(atual, (n) => n.filhos.some((f) => f.props.testID === principal))[0]!;
      expect(barra.props.style).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 12 });
      expect(barra.filhos).toHaveLength(2);
      for (const botao of barra.filhos) {
        expect(botao.props.quebrarLinha).toBe(true);
        expect(botao.props.style).toMatchObject({ flexBasis: '40%', flexGrow: 1, minWidth });
      }
    }
  });

  it.each(['vendedor', 'gerente'])('RN-VEN-38/42: Resumo sem item indica Itens uma vez e mantém o título vencido para %s', async (perfil) => {
    mocks.vendedor.perfil = perfil;
    mocks.vendedor.creditoDoCliente.mockResolvedValueOnce({
      tipo: 'dados', limite_informado: false, limite_cents: 0, disponivel_cents: 0,
      alerta: { titulos: 1, valorCents: 8000, dias: 15 },
    });
    const emNome = perfil === 'vendedor' ? {} : { vendedorEmNomeId: 'vend-1', vendedorEmNomeNome: 'Carlos' };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn(), ...emNome }));
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('itens');
    await Promise.resolve();
    for (const aba of ['itens', 'entrega']) {
      const atual = runtime.atualizar();
      expect(porTestID(atual, 'abas-pedido')?.props.valor).toBe(aba);
      (porTestID(atual, 'avancar')!.props.onPress as () => void)();
    }
    const resumo = runtime.atualizar();
    expect(porTestID(resumo, 'abas-pedido')?.props.valor).toBe('resumo');
    expect(porTestID(resumo, 'alerta-titulo')).toBeDefined();
    const falta = buscar(resumo, (n) => n.props.testID === 'alerta-faltante-Itens-Falta pelo menos 1 item');
    expect(falta).toHaveLength(1);
    expect(porTestID(resumo, 'salvar-pedido')?.props.desligado).toBe(true);
    expect(porTestID(resumo, 'salvar-pedido-motivo')).toBeUndefined();
    const botoes = porTestID(resumo, 'botoes-resumo')!;
    expect(botoes.filhos.map((x) => x.props.testID)).toEqual(['salvar-pedido', 'cancelar-pedido']);
    expect(botoes.props.style).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(botoes.filhos.every((x) => x.props.quebrarLinha)).toBe(true);
    (falta[0]!.props.onPress as () => void)();
    expect(porTestID(runtime.atualizar(), 'abas-pedido')?.props.valor).toBe('itens');
  });

  it('RD-0170: indo direto ao Resumo, o motivo do bloqueio leva a Itens sem antecipar um alerta', () => {
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn() }));
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('resumo');
    const resumo = runtime.atualizar();
    expect(porTestID(resumo, 'alerta-faltante-Itens-Falta pelo menos 1 item')).toBeUndefined();
    expect(porTestID(resumo, 'salvar-pedido')?.props.desligado).toBe(true);
    const motivo = porTestID(resumo, 'salvar-pedido-motivo')!;
    expect(motivo.props.accessibilityRole).toBe('link');
    expect(porTestID(resumo, 'botoes-resumo')?.filhos.map((x) => x.props.testID)).toEqual(['salvar-pedido', 'cancelar-pedido']);
    (motivo.props.onPress as () => void)();
    expect(porTestID(runtime.atualizar(), 'abas-pedido')?.props.valor).toBe('itens');
  });

  it('RN-VEN-38: com item o Resumo libera Salvar e mantém a confirmação de saída no Cancelar', () => {
    mocks.rascunhos['cli-1'] = {
      customer_id: 'cli-1', lines: { 'p1@UN': 1 }, ajustes: {}, discount_pct: 0,
      payment_terms: 'À vista', updated_at: '2026-12-07T15:00:00.000Z', aba: 'resumo',
    };
    const resumo = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn() }));
    expect(porTestID(resumo, 'salvar-pedido')?.props.desligado).toBe(false);
    expect(porTestID(resumo, 'salvar-pedido-motivo')).toBeUndefined();
    expect(porTestID(resumo, 'alerta-faltante-Itens-Falta pelo menos 1 item')).toBeUndefined();
    (porTestID(resumo, 'cancelar-pedido')!.props.onPress as () => void)();
    expect(porTestID(runtime.atualizar(), 'folha-sair')?.props.visivel).toBe(true);
  });

  function medir(id: string, height: number) {
    const no = porTestID(runtime.atualizar(), id)!;
    (no.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { width: janela.width, height } } });
  }

  async function abrirItens(perfil: string) {
    mocks.vendedor.perfil = perfil;
    mocks.iaDisponivel = true;
    const emNome = perfil === 'vendedor' ? {} : { vendedorEmNomeId: 'vend-1', vendedorEmNomeNome: 'Carlos' };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn(), ...emNome }));
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('itens');
    await Promise.resolve();
    return runtime.atualizar();
  }

  it.each(['vendedor', 'gerente'])('RN-IA-06: sem pagamento ou conexão o aviso de %s é informativo', async (perfil) => {
    const itens = await abrirItens(perfil);
    const gerar = porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void;
    gerar();
    expect(mocks.mostrarAviso).toHaveBeenLastCalledWith({ tom: 'info', texto: 'Em Venda, defina o pagamento.' });
    mocks.online = false;
    gerar();
    expect(mocks.mostrarAviso).toHaveBeenLastCalledWith({ tom: 'info', texto: 'Sem sinal. Adicione itens à mão.' });
  });

  function prepararSugestao(quantidade: number) {
    mocks.rascunhos['cli-1'] = {
      customer_id: 'cli-1', lines: {}, ajustes: {}, discount_pct: 0, forma_pagamento_id: 'fp-1',
      payment_terms: 'À vista', updated_at: '2026-12-07T15:00:00.000Z', aba: 'itens',
    };
    const productId = '00000000-0000-4000-8000-000000000002';
    mocks.vendedor.dados.produtos['tab-1'].items.push({
      id: productId, erp_code: 'A', description: 'Peça', price_cents: 100, unit: 'UN', stock_total: 1,
    });
    const subtotal = 100 * quantidade;
    const resposta = {
      telemetria_id: '00000000-0000-4000-8000-000000000001',
      itens: quantidade ? [{
        product_id: productId, sku: 'A', nome: 'Peça', unidade: 'UN', quantidade,
        preco_unitario_cents: 100, subtotal_cents: subtotal, caixa_master_unidade: null, caixa_master_quantidade: null,
        estoque_disponivel_base: 1, justificativa_curta: 'Item sugerido',
      }] : [],
      resumo: {
        subtotal_carrinho_atual_cents: 0, subtotal_sugerido_cents: subtotal, total_projetado_cents: subtotal,
        piso_minimo_cents: 0, piso_estrito_acima_minimo_cents: 0, alvo_comercial_cents: 100, fonte_mix: 'catalogo_filial',
      },
      alertas: [] as string[], cota_usuario: { usado_mes: 2, limite_mes: 5 },
    };
    mocks.solicitarSugestao.mockReturnValue(resposta);
    return resposta;
  }

  function aplicarProximaAlteracao() {
    mocks.vendedor.atualizarRascunho.mockImplementationOnce(async (chave, _cliente, alterar) => {
      mocks.rascunhos[chave] = alterar(mocks.rascunhos[chave]!);
    });
  }

  it.each(['vendedor', 'supervisor', 'gerente'])('%s: pede a sugestão para o cliente sem usar a filial estimada para o CIF', async (perfil) => {
    mocks.vendedor.filiais.push({ id: 'fil-2', minimo_cif_cents: 30000 });
    prepararSugestao(0);
    const itens = await abrirItens(perfil);
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    expect(mocks.solicitarSugestao).toHaveBeenCalledExactlyOnceWith({
      cliente_id: 'cli-1', forma_pagamento_id: 'fp-1', itens_atuais: [],
      ...(perfil === 'vendedor' ? {} : { em_nome_de_usuario_id: 'vend-1' }),
      origem_app: perfil === 'vendedor' ? 'campo' : 'gestao',
    });
  });

  it.each(['supervisor', 'gerente'])('%s: ao retomar o orçamento da IA no Gestão, mantém o vendedor da aba Venda', (perfil) => {
    mocks.vendedor.perfil = perfil;
    const id = '22222222-2222-4222-8222-222222222222';
    equipe.push({ usuario_id: id, nome: 'Vendedor da equipe', perfil: 'vendedor', equipe_id: null, equipe_nome: null, ativo: true });
    mocks.rascunhos['ia:1'] = {
      customer_id: 'cli-1', lines: { p1: 2 }, discount_pct: 0, payment_terms: 'À vista', aba: 'itens',
      vendedor_em_nome_id: id, vendedor_em_nome_nome: 'Vendedor da equipe', updated_at: '2026-12-07T15:00:00.000Z',
    };
    mocks.vendedor.atualizarRascunho.mockImplementation(async (chave, _cliente, alterar) => {
      mocks.rascunhos[chave] = alterar(mocks.rascunhos[chave]!);
    });
    mocks.parametrosPagina = { customerId: 'cli-1', rascunhoId: 'ia:1', emNome: '1' };
    try {
      const tela = runtime.montar(createElement(NewOrderScreen));
      (porTestID(tela, 'abas-pedido')!.props.onChange as (aba: string) => void)('venda');
      expect(porTestID(runtime.atualizar(), 'em-nome-de')?.props.valor).toBe(id);
      expect(mocks.rascunhos['ia:1']).toMatchObject({ vendedor_em_nome_id: id, lines: { p1: 2 } });
    } finally {
      mocks.parametrosPagina = {};
    }
  });

  it.each([0, 1])('RN-IA-06: o aviso confirma somente uma inclusão efetiva (%i item novo)', async (quantidade) => {
    const resposta = prepararSugestao(quantidade);
    const itens = await abrirItens('vendedor');
    if (quantidade) aplicarProximaAlteracao();
    const gerar = porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void;
    gerar();
    gerar();
    await Promise.resolve();
    expect(mocks.solicitarSugestao).toHaveBeenCalledTimes(1);
    expect(mocks.rascunhos['cli-1']!.lines).toEqual(quantidade ? { [resposta.itens[0]!.product_id]: 1 } : {});
    expect(mocks.mostrarAviso).toHaveBeenCalledExactlyOnceWith(quantidade
      ? { tom: 'sucesso', texto: '1 item sugerido adicionado.' }
      : { tom: 'info', texto: 'Sugestão sem itens novos.' });
  });

  it.each([
    ['vendedor', 'excluir', { lines: {} }],
    ['vendedor', 'trocar forma', { forma_pagamento_id: 'fp-2' }],
    ['gerente', 'trocar prazo', { prazo_pagamento_id: 'prazo-2' }],
    ['gerente', 'alterar o desconto', { discount_pct: 5 }],
  ] as const)('%s: o aviso da última cota perde a validade ao %s depois da inclusão', async (perfil, _acao, alteracao) => {
    const resposta = prepararSugestao(1);
    resposta.cota_usuario.usado_mes = 5;
    resposta.alertas.push('Acima do limite de crédito.');
    const itens = await abrirItens(perfil);
    aplicarProximaAlteracao();
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    const aposMescla = runtime.atualizar();
    expect(porTestID(aposMescla, 'area-alertas-ia')).toBeDefined();
    expect(porTestID(aposMescla, 'itens-gerar-sugestao-ia')).toBeUndefined();
    mocks.rascunhos['cli-1'] = { ...mocks.rascunhos['cli-1'], ...alteracao };
    expect(porTestID(runtime.atualizar(), 'area-alertas-ia')).toBeUndefined();
    expect(mocks.solicitarSugestao).toHaveBeenCalledTimes(1);
  });

  it('preserva o item recém-digitado que a memória recebeu antes de o editor redesenhar', async () => {
    prepararSugestao(1);
    const itens = await abrirItens('vendedor');
    const memoria = { ...mocks.rascunhos['cli-1'], lines: { p1: 3 } };
    let resultado: Record<string, unknown> | undefined;
    mocks.vendedor.atualizarRascunho.mockImplementationOnce(async (_chave, _cliente, alterar) => {
      resultado = alterar(memoria);
    });
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    expect(resultado).toBe(memoria);
    expect(mocks.mostrarAviso).not.toHaveBeenCalled();
  });

  it.each(['vendedor', 'gerente'])('%s: preserva a edição durante a sugestão, mas desconta a última cota', async (perfil) => {
    const resposta = prepararSugestao(1);
    resposta.cota_usuario.usado_mes = 5;
    resposta.alertas.push('Aviso da versão anterior.');
    const itens = await abrirItens(perfil);
    mocks.vendedor.atualizarRascunho.mockClear();
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    mocks.rascunhos['cli-1'] = { ...mocks.rascunhos['cli-1'], lines: { p1: 3 } };
    runtime.atualizar();
    await Promise.resolve();
    const atual = runtime.atualizar();
    expect(mocks.vendedor.atualizarRascunho).not.toHaveBeenCalled();
    expect(mocks.mostrarAviso).not.toHaveBeenCalled();
    for (const id of ['itens-gerar-sugestao-ia', 'area-alertas-ia', 'order-error']) expect(porTestID(atual, id)).toBeUndefined();
  });

  it.each(['saldo', 'preço', 'falha'])('Itens mostra o retorno de %s no topo uma única vez e preserva a rolagem ao voltar', async (caso) => {
    const resposta = prepararSugestao(0);
    if (caso === 'saldo') resposta.alertas.push('Sem saldo disponível.');
    if (caso === 'preço') resposta.resumo.total_projetado_cents++;
    if (caso === 'falha') mocks.solicitarSugestao.mockRejectedValueOnce(new Error('Serviço indisponível.'));
    const itens = await abrirItens('vendedor');
    const scrollTo = vi.fn();
    (porTestID(itens, 'new-order')!.props.ref as { current: unknown }).current = { scrollTo };
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    // A chamada HTTP adota a promessa do provedor. Aguarde a rejeição atravessar ambas.
    await new Promise<void>((resolve) => setImmediate(resolve));
    const atual = runtime.atualizar();
    const id = caso === 'saldo' ? 'area-alertas-ia' : 'order-error';
    expect(buscar(atual, (no) => no.props.testID === id)).toHaveLength(1);
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 0, animated: false });
    (porTestID(atual, 'abas-pedido')!.props.onChange as (aba: string) => void)('venda');
    const venda = runtime.atualizar();
    expect(porTestID(venda, id)).toBeUndefined();
    (porTestID(venda, 'abas-pedido')!.props.onChange as (aba: string) => void)('itens');
    runtime.atualizar();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it.each(['vendedor', 'gerente'])('%s: explica o motivo uma vez, sem uma segunda mensagem de lista vazia', async (perfil) => {
    prepararSugestao(0).alertas.push('Sem saldo disponível.', ' Sem saldo disponível. ');
    const itens = await abrirItens(perfil);
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    const atual = runtime.atualizar();
    expect(mocks.mostrarAviso).not.toHaveBeenCalled();
    expect(porTestID(atual, 'alerta-ia-sugestao-0')?.props.accessibilityLabel).toBe('Sem saldo disponível.');
    expect(porTestID(atual, 'alerta-ia-sugestao-1')).toBeUndefined();
  });

  it.each([
    ['vendedor', 0, 901, 10], ['gerente', 10, 991, 10], ['vendedor', -10, 811, 10], ['supervisor', 0, 901, 12],
  ] as const)('RN-CAT-20: %s confere preço da CX com prazo de %i%%, preço de %i centavos e fator %i', async (perfil, prazo, preco, fator) => {
    const resposta = prepararSugestao(1);
    const item = resposta.itens[0]!;
    Object.assign(item, {
      unidade: 'CX', preco_unitario_cents: preco, subtotal_cents: preco, caixa_master_unidade: 'CX', caixa_master_quantidade: fator,
    });
    resposta.resumo.subtotal_sugerido_cents = preco;
    resposta.resumo.total_projetado_cents = preco;
    mocks.rascunhos['cli-1']!.prazo_percentual_ajuste = prazo;
    mocks.vendedor.unidades.push({ produto_id: item.product_id, unidade: 'CX', fator: 10, padrao: false });
    mocks.vendedor.dados.produtos['tab-1'].precos_embalagens[item.product_id] = { CX: 901 };
    const itens = await abrirItens(perfil);
    aplicarProximaAlteracao();
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    const tela = runtime.atualizar();
    if (fator !== 10) {
      expect(mocks.rascunhos['cli-1']!.lines).toEqual({});
      expect(porTestID(tela, 'order-error')).toBeDefined();
      return;
    }
    expect(mocks.rascunhos['cli-1']!.lines).toEqual({ [item.product_id + '@CX']: 1 });
    (porTestID(tela, 'abas-pedido')!.props.onChange as (aba: string) => void)('resumo');
    const resumo = buscar(runtime.atualizar(), (n) => n.tipo === 'AbaResumo')[0]!;
    expect(resumo.props.calculo).toMatchObject({ total_cents: preco, linhas: [{ fator: 10, preco_tabela_cents: preco }] });
  });

  it.each(['subtotal', 'projeção', 'tabela'])('RN-VEN-15/23: divergência de %s preserva as linhas e não anuncia inclusão', async (origem) => {
    const resposta = prepararSugestao(1);
    if (origem === 'subtotal') resposta.resumo.subtotal_carrinho_atual_cents++;
    if (origem === 'projeção') resposta.resumo.total_projetado_cents++;
    if (origem === 'tabela') mocks.vendedor.dados.produtos['tab-1'].items[1]!.price_cents++;
    const itens = await abrirItens('vendedor');
    mocks.vendedor.atualizarRascunho.mockClear();
    (porTestID(itens, 'itens-gerar-sugestao-ia')!.props.onPress as () => void)();
    await Promise.resolve();
    expect(mocks.vendedor.atualizarRascunho).not.toHaveBeenCalled();
    expect(mocks.mostrarAviso).not.toHaveBeenCalled();
    expect(porTestID(runtime.atualizar(), 'order-error')).toBeDefined();
  });

  it('Campo: erro ao preparar o catálogo mantém o pedido aberto e Gestão mantém a ação indisponível', async () => {
    mocks.motor = {};
    const itens = await abrirItens('vendedor');
    mocks.vendedor.atualizarRascunho.mockRejectedValueOnce(new Error('Erro de gravação'));
    (porTestID(itens, 'itens-catalogo')!.props.onPress as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.mostrarAviso).toHaveBeenCalledExactlyOnceWith({ tom: 'erro', texto: 'Falha ao abrir o catálogo.' });
    expect(mocks.routerMock.push).not.toHaveBeenCalled();
    runtime.resetar();
    expect(porTestID(await abrirItens('gerente'), 'itens-catalogo')).toBeUndefined();
  });

  it.each(['vendedor', 'gerente'])('Trocar por similar oferece alvo de 48 dp para %s com texto ampliado', async (perfil) => {
    mocks.vendedor.perfil = perfil;
    janela.fontScale = 2;
    const { FolhaDoItem } = await vi.importActual<typeof import('../components/folha-do-item')>('../components/folha-do-item');
    const trocar = vi.fn();
    const folha = runtime.montar(createElement(FolhaDoItem, {
      produto: { ...mocks.vendedor.dados.produtos['tab-1'].items[0]!, stock_total: 0, brand: '', line: '', applications: '', is_campaign: false, stock: [] },
      medidas: [{ produto_id: 'p1', unidade: 'UN', fator: 1, padrao: true }], lines: {}, ajustes: {}, previa: () => null,
      similares: [{ produto_id: 'p2', sku: 'B', nome: 'Peça alternativa', marca: null, unidade: 'UN', quantidade_base: 2, preco_cents: null, ordem: 1 }],
      onTrocarSimilar: trocar, onConfirmar: vi.fn(), onRemover: vi.fn(), onFechar: vi.fn(),
    }));
    const botao = porTestID(folha, 'popup-item-trocar-p2')!;
    expect(botao.props.style).toMatchObject({ minHeight: 48, minWidth: 48 });
    expect(botao.props.accessibilityLabel).toBe('Trocar por Peça alternativa');
    (botao.props.onPress as () => void)();
    expect(trocar).toHaveBeenCalledExactlyOnceWith('p2');
  });

  it.each(['vendedor', 'gerente'])('RN-IA-06: a sugestão não repete a dupla de ações e Avançar mantém o destino de %s', async (perfil) => {
    const atual = await abrirItens(perfil);
    const acoes = porTestID(atual, 'order-editor-rodape-fixo')!;
    const botoes = buscar(acoes, (n) => n.tipo === 'Botao' || n.tipo === 'BotaoIaEstrelas');
    expect(botoes.map((n) => n.props.rotulo)).toEqual(['Gerar sugestão com IA', 'Avançar', 'Cancelar']);
    expect(botoes.map((n) => n.props.quebrarLinha)).toEqual([true, true, true]);
    (porTestID(acoes, 'avancar')!.props.onPress as () => void)();
    const entrega = runtime.atualizar();
    expect(porTestID(entrega, 'abas-pedido')?.props.valor).toBe('entrega');
    expect(porTestID(entrega, 'itens-gerar-sugestao-ia')).toBeUndefined();
  });

  it.each(['vendedor', 'supervisor', 'gerente'])('RF-VEN-11: em Itens, %s vê o cliente sem código e a venda em nome quando aplicável', (perfil) => {
    const cliente = mocks.vendedor.dados.clientes[0]!;
    const codigo = cliente.erp_code;
    const anteriores = mocks.parametrosPagina;
    const vendedorNome = 'Vendedora responsável pela região Norte';
    const equipe = perfil !== 'vendedor';
    mocks.vendedor.perfil = perfil;
    mocks.parametrosPagina = { customerId: cliente.id, ...(equipe ? { vendedorId: 'vend-1', vendedorNome } : {}) };
    cliente.erp_code = '  ';
    try {
      const inicio = runtime.montar(createElement(NewOrderScreen));
      (porTestID(inicio, 'abas-pedido')!.props.onChange as (id: string) => void)('itens');
      expect(porTestID(runtime.atualizar(), 'order-editor-cabecalho')!.props).toMatchObject({
        subtituloCompleto: true, codigos: { erp: null },
        subtitulo: equipe ? `${cliente.trade_name}\nEm nome de ${vendedorNome}` : cliente.trade_name,
      });
    } finally {
      cliente.erp_code = codigo;
      mocks.parametrosPagina = anteriores;
    }
  });

  it.each(['vendedor', 'supervisor', 'gerente'])('a página de %s conserva a identificação completa quando o topo precisa rolar', (perfil) => {
    const cliente = mocks.vendedor.dados.clientes[0]!;
    const anterior = cliente.trade_name;
    const vendedorNome = 'Vendedora responsável pela região Norte';
    const equipe = perfil !== 'vendedor';
    mocks.vendedor.perfil = perfil;
    mocks.parametrosPagina = { customerId: cliente.id, ...(equipe ? { vendedorId: 'vend-1', vendedorNome } : {}) };
    cliente.trade_name = 'Oficina de Manutenção de Veículos e Distribuição de Peças da Unidade Norte';
    try {
      runtime.montar(createElement(NewOrderScreen));
      medir('order-editor-area', 580);
      medir('order-editor-acoes', 120);
      // Com 580 dp úteis e 120 dp de ações, um topo de 364 dp ainda deixa dois alvos de 48 dp.
      for (const [aba, altura] of [['venda', 364], ['venda', 365], ['itens', 650], ['itens', 180]] as const) {
        (porTestID(runtime.atualizar(), 'abas-pedido')!.props.onChange as (id: string) => void)(aba);
        medir('order-editor-topo', altura);
        const tela = runtime.atualizar();
        expect(porTestID(tela, 'abas-pedido')!.props.valor).toBe(aba);
        const lista = porTestID(tela, 'new-order')!;
        const id = 'order-editor-cabecalho';
        expect(buscar(tela, (n) => n.props.testID === id)).toHaveLength(1);
        expect(porTestID(tela, id)!.props).toMatchObject({
          subtituloCompleto: true, codigos: { erp: 'C001' },
          subtitulo: equipe ? `${cliente.trade_name}\nEm nome de ${vendedorNome}` : cliente.trade_name,
        });
        expect(Boolean(porTestID(lista, id))).toBe(altura > 364);
      }
    } finally {
      mocks.parametrosPagina = {};
      cliente.trade_name = anterior;
    }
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
    expect(porTestID(arvore, 'order-editor-codigo')?.props.codigos).toEqual({ erp: 'C001' });
    expect(porTestID(arvore, 'order-editor-identificacao')?.props.accessibilityLabel).toBe('Código ERP C001, Oficina Manaus');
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

  it.each(['vendedor', 'supervisor', 'gerente'])('Itens e Entrega de %s aproximam as ações sem colocá-las na rolagem nem sob o teclado', (perfil) => {
    mocks.vendedor.perfil = perfil;
    const emNome = perfil === 'vendedor' ? {} : { vendedorEmNomeId: 'vend-1', vendedorEmNomeNome: 'Carlos' };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn(), ...emNome }));
    for (const aba of ['itens', 'entrega']) {
      (porTestID(tela, 'abas-pedido')?.props.onChange as (id: string) => void)(aba);
      const atual = runtime.atualizar();
      expect(porTestID(atual, 'abas-pedido')?.props.valor).toBe(aba);
      const teclado = buscar(atual, (n) => n.tipo === 'KeyboardAvoidingView')[0]!;
      expect(teclado.props.behavior).toBe('padding');
      const lista = porTestID(teclado, 'new-order')!;
      expect(lista.props.style).toMatchObject({ flexGrow: 0, flexShrink: 1 });
      expect(lista.props.keyboardShouldPersistTaps).toBe('handled');
      expect(porTestID(lista, 'order-editor-rodape-fixo')).toBeUndefined();
      const acoes = porTestID(teclado, 'order-editor-rodape-fixo')!;
      expect(porTestID(acoes, 'avancar')?.props.rotulo).toBe('Avançar');
      expect(porTestID(acoes, 'order-editor-rodape-cancelar')?.props.rotulo).toBe('Cancelar');
      expect(buscar(acoes, (n) => n.props.rotulo === 'Ações')).toHaveLength(0);
      if (aba === 'itens') {
        expect(porTestID(lista, 'product-search')?.props.placeholder).toBe('Código, descrição ou veículo');
        expect(porTestID(lista, 'itens-vazio')?.props).toMatchObject({ titulo: 'Nenhum item ainda', texto: undefined });
      } else {
        expect(buscar(lista, (n) => n.tipo === 'AbaEntrega')).toHaveLength(1);
      }
    }
  });

  it.each(['vendedor', 'gerente'])('a 320 dp e fonte ampliada de %s, a altura útil determina quando o rodapé rola junto', async (perfil) => {
    janela.fontScale = 2;
    await abrirItens(perfil);
    medir('order-editor-area', 600);
    medir('order-editor-topo', 144);
    medir('order-editor-acoes', 241);
    const antes = porTestID(runtime.atualizar(), 'new-order')!;
    expect(porTestID(antes, 'order-editor-rodape-fixo')).toBeUndefined();
    for (const altura of [440, 224, 140, 600]) {
      medir('order-editor-area', altura);
      const atual = runtime.atualizar();
      const lista = porTestID(atual, 'new-order')!;
      expect(lista.props.ref).toBe(antes.props.ref);
      const area = porTestID(atual, 'order-editor-area')!;
      const avisos = buscar(area, (n) => n.tipo === 'AvisoRodape');
      expect(avisos).toHaveLength(1);
      expect(avisos[0]!.props.respiroInferior).toBe(altura < 481 ? 0 : 241);
      expect(buscar(lista, (n) => n.tipo === 'AvisoRodape')).toHaveLength(0);
      expect(porTestID(lista, 'product-search')).toBeDefined();
      for (const id of ['abas-pedido', 'itens-gerar-sugestao-ia', 'avancar', 'order-editor-rodape-cancelar']) {
        expect(buscar(atual, (n) => n.props.testID === id)).toHaveLength(1);
        expect(Boolean(porTestID(lista, id))).toBe(altura < 481);
      }
    }
  });

  it('Entrega com teclado aberto rola o campo até a borda visível acima das ações, sem mover o que já cabe', () => {
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn() }));
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('entrega');
    const lista = porTestID(runtime.atualizar(), 'new-order')!;
    const scrollTo = vi.fn();
    const caixa = (y: number, altura: number) => ({ measureInWindow: (medir: (...v: number[]) => void) => medir(0, y, 320, altura) });
    (lista.props.ref as { current: unknown }).current = { getNativeScrollRef: () => caixa(180, 240), scrollTo };
    const abrir = mocks.tecladoAberto.mock.calls.find(([nome]) => nome === 'keyboardDidShow')![1];
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => fn());
    try {
      // O campo termina em 460, acima do teclado (500), mas por trás das ações (420).
      for (const y of [412, 312]) {
        mocks.emFoco.mockReturnValue(caixa(y, 48));
        abrir({ endCoordinates: { screenY: 500 } });
        (lista.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { height: 240 } } });
      }
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 48, animated: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(['vendedor', 'gerente'])('ajusta o foco de %s sem reabrir o teclado e cancela medições ao fechar', (perfil) => {
    mocks.vendedor.perfil = perfil;
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn() }));
    const lista = porTestID(tela, 'new-order')!;
    const scrollTo = vi.fn();
    const caixa = (topo: number, altura: number) => ({ measureInWindow: (medir: (...v: number[]) => void) => medir(0, topo, 320, altura) });
    (lista.props.ref as { current: unknown }).current = { getNativeScrollRef: () => caixa(180, 240), scrollTo };
    const evento = (nome: string) => mocks.tecladoAberto.mock.calls.find(([id]) => id === nome)![1]({ endCoordinates: { screenY: 500 } });
    const quadros: Array<() => void> = [];
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => quadros.push(fn));
    try {
      mocks.emFoco.mockReturnValue(caixa(300, 48));
      evento('keyboardDidShow');
      (lista.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { height: 240 } } });
      quadros.shift()!();
      expect(scrollTo).not.toHaveBeenCalled();
      mocks.emFoco.mockReturnValue(caixa(412, 48));
      (lista.props.onFocus as () => void)();
      quadros.shift()!();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 48, animated: true });
      (lista.props.onScroll as (e: object) => void)({ nativeEvent: { contentOffset: { y: 48 } } });
      mocks.emFoco.mockReturnValue(caixa(160, 48));
      (lista.props.onFocus as () => void)();
      quadros.shift()!();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 20, animated: true });
      (lista.props.onFocus as () => void)();
      evento('keyboardDidHide');
      quadros.shift()!();
      evento('keyboardDidShow');
      evento('keyboardDidHide');
      vi.advanceTimersByTime(300);
      expect(quadros).toHaveLength(0);
      expect(scrollTo).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it.each(['vendedor', 'gerente'])('interrompe a rolagem de %s sob uma folha e retoma ao continuar o pedido', (perfil) => {
    mocks.vendedor.perfil = perfil;
    mocks.rascunhos['cli-1'] = {
      customer_id: 'cli-1', lines: { 'p1@UN': 2 }, ajustes: {}, discount_pct: 0,
      payment_terms: 'À vista', updated_at: '2026-12-07T15:00:00.000Z',
    };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', onFechar: vi.fn() }));
    const lista = porTestID(tela, 'new-order')!;
    const scrollTo = vi.fn();
    const caixa = (topo: number, altura: number) => ({ measureInWindow: (medir: (...v: number[]) => void) => medir(0, topo, 320, altura) });
    (lista.props.ref as { current: unknown }).current = { getNativeScrollRef: () => caixa(180, 240), scrollTo };
    const quadros: Array<() => void> = [];
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => quadros.push(fn));
    try {
      const evento = { endCoordinates: { screenY: 500 } };
      mocks.emFoco.mockReturnValue(caixa(412, 48));
      const i = mocks.tecladoAberto.mock.calls.findIndex(([id]) => id === 'keyboardDidShow');
      mocks.tecladoAberto.mock.calls[i]![1](evento);
      (lista.props.onFocus as () => void)();
      expect(quadros).toHaveLength(1);
      expect(mocks.listenersVoltar.at(-1)!()).toBe(true);
      const folha = porTestID(runtime.atualizar(), 'folha-sair')!;
      expect(folha.props.visivel).toBe(true);
      quadros.shift()!();
      expect(scrollTo).not.toHaveBeenCalled();
      expect(mocks.tecladoAberto.mock.results[i]!.value.remove).toHaveBeenCalledOnce();
      (lista.props.onFocus as () => void)();
      vi.advanceTimersByTime(300);
      expect(quadros).toHaveLength(0);
      (folha.props.onAcao as (valor: string) => void)('continuar');
      const retorno = runtime.atualizar();
      expect(porTestID(retorno, 'folha-sair')!.props.visivel).toBe(false);
      const ouvintes = mocks.tecladoAberto.mock.calls.filter(([id]) => id === 'keyboardDidShow');
      expect(ouvintes).toHaveLength(2);
      ouvintes[1]![1](evento);
      (porTestID(retorno, 'new-order')!.props.onFocus as () => void)();
      quadros.shift()!();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 48, animated: true });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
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
    expect(folhaSair?.props.titulo).toBe('Sair do pedido?');
    expect(onFechar).not.toHaveBeenCalled();
  });

  it('RN-VEN-38: sair da edição do orçamento identifica o documento e descarta somente alterações', () => {
    mocks.rascunhos['edit:orc-1'] = {
      customer_id: 'cli-1',
      tipo: 'orcamento',
      lines: { p1: 1 },
      ajustes: {},
      discount_pct: 0,
      aba: 'venda',
      updated_at: '2026-12-07T15:00:00.000Z',
    };
    const arvore = runtime.montar(
      createElement(FolhaEditorPedido, {
        visivel: true,
        customerId: 'cli-1',
        editId: 'orc-1',
        origem: 'pedidos',
        onFechar: vi.fn(),
      }),
    );
    expect(porTestID(arvore, 'order-editor-fechar')?.props.accessibilityLabel).toBe('Fechar orçamento');
    (porTestID(arvore, 'order-editor-fechar')?.props.onPress as () => void)();
    expect(porTestID(runtime.atualizar(), 'folha-sair')?.props).toMatchObject({
      visivel: true,
      titulo: 'Sair do orçamento?',
      salvar: { rotulo: 'Salvar orçamento' },
      descartar: { testID: 'sair-descartar', confirmacao: { titulo: 'Descartar as alterações?' } },
    });
  });

  function prepararEdicao(id: 'ord-1' | 'orc-1') {
    mocks.vendedor.formas = [{ id: 'fp-1', codigo: 'BOL', nome: 'Boleto', ativo: true, ordem: 1 }] as never;
    mocks.vendedor.prazos = [{ id: 'pz-1', forma_pagamento_id: 'fp-1', codigo: '30D', descricao: '30 dias', parcelas_dias: [30], prazo_medio_dias: 30, ordem: 1, ativo: true }] as never;
    mocks.vendedor.limitesDe.mockReturnValue({ formas_pagamento: null } as never);
    mocks.rascunhos[`edit:${id}`] = {
      ...(id === 'orc-1' ? { tipo: 'orcamento' } : {}),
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
  }

  function adiarGravacaoDoOrcamento() {
    const resposta = { kind: 'server', order: { id: 'orc-1', number: '10046', tipo: 'orcamento', status: 'draft' } };
    let concluir!: (r: typeof resposta) => void;
    const pendente = new Promise<typeof resposta>((resolve) => { concluir = resolve; });
    mocks.vendedor.salvarEdicao.mockReturnValueOnce(pendente);
    return async () => {
      concluir(resposta);
      await pendente;
    };
  }

  it.each([
    ['vendedor', 'send-order', 'transformar-em-pedido'],
    ['gerente', 'transformar-em-pedido', 'send-order'],
  ] as const)('RN-VEN-18: edição de orçamento por %s grava uma vez e respeita a primeira ação', async (perfil, primeira, outra) => {
    mocks.vendedor.perfil = perfil;
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const onConcluir = vi.fn();
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar: vi.fn(), onConcluir }));
    expect(porTestID(tela, primeira)?.props.desligado).toBe(false);
    expect(porTestID(tela, outra)?.props.desligado).toBe(false);
    (porTestID(tela, primeira)!.props.onPress as () => void)();
    const durante = runtime.atualizar();
    expect.soft(porTestID(durante, primeira)?.props.ocupado).toBe(true);
    expect.soft(porTestID(durante, outra)?.props).toMatchObject({ ocupado: false, desligado: true });
    expect.soft(porTestID(durante, 'cancelar-pedido')?.props.desligado).toBe(true);
    expect.soft(porTestID(durante, 'order-editor-fechar')?.props).toMatchObject({ disabled: true, accessibilityState: { disabled: true } });
    // O segundo toque já pode estar na fila nativa quando os botões mudam.
    (porTestID(tela, outra)!.props.onPress as () => void)();
    expect.soft(mocks.vendedor.salvarEdicao).toHaveBeenCalledTimes(1);
    expect(onConcluir).not.toHaveBeenCalled();
    await concluir();
    expect(onConcluir).toHaveBeenCalledTimes(1);
    expect(onConcluir).toHaveBeenCalledWith(expect.objectContaining({
      pedidoId: 'orc-1', transformar: primeira === 'transformar-em-pedido' ? true : undefined,
    }));
  });

  it.each(['cancelar-pedido', 'order-editor-fechar', 'Voltar Android'])('RN-VEN-38: %s não permite descartar enquanto o orçamento é gravado', async (saida) => {
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const onFechar = vi.fn();
    const onConcluir = vi.fn();
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar, onConcluir }));
    (porTestID(tela, 'transformar-em-pedido')!.props.onPress as () => void)();
    if (saida === 'Voltar Android') {
      // Mesmo após toques suficientes para voltar de Resumo até a saída pela primeira aba.
      for (let i = 0; i < 4; i++) expect(mocks.listenersVoltar.at(-1)!()).toBe(true);
    } else {
      // Um toque capturado antes da desativação visual também deve ser ignorado.
      (porTestID(tela, saida)!.props.onPress as () => void)();
    }
    const durante = runtime.atualizar();
    expect.soft(porTestID(durante, 'abas-pedido')?.props.valor).toBe('resumo');
    expect.soft(porTestID(durante, 'folha-sair')?.props.visivel).toBe(false);
    if (porTestID(durante, 'folha-sair')?.props.visivel) {
      (porTestID(durante, 'folha-sair')!.props.onAcao as (id: string) => void)('descartar');
      await Promise.resolve();
    }
    expect.soft(mocks.vendedor.descartarRascunho).not.toHaveBeenCalled();
    expect.soft(onFechar).not.toHaveBeenCalled();
    await concluir();
    expect(onConcluir).toHaveBeenCalledTimes(1);
    expect(onConcluir).toHaveBeenCalledWith(expect.objectContaining({ pedidoId: 'orc-1', transformar: true }));
  });

  it('RN-VEN-38: salvar pela saída ignora uma confirmação de descarte atrasada', async () => {
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const onFechar = vi.fn();
    const onConcluir = vi.fn();
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar, onConcluir }));
    (porTestID(tela, 'order-editor-fechar')!.props.onPress as () => void)();
    const escolher = porTestID(runtime.atualizar(), 'folha-sair')!.props.onAcao as (id: string) => void;
    escolher('salvar');
    expect(porTestID(runtime.atualizar(), 'send-order')?.props.ocupado).toBe(true);
    escolher('descartar');
    await Promise.resolve();
    expect.soft(mocks.vendedor.descartarRascunho).not.toHaveBeenCalled();
    expect.soft(onFechar).not.toHaveBeenCalled();
    await concluir();
    expect(onConcluir).toHaveBeenCalledTimes(1);
  });

  it('RN-VEN-38: Voltar do cabeçalho e troca de aba do shell aguardam a gravação na página', async () => {
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const anteriores = mocks.parametrosPagina;
    mocks.parametrosPagina = { customerId: 'cli-1', editId: 'orc-1' };
    try {
      const tela = runtime.montar(createElement(NewOrderScreen));
      (porTestID(tela, 'send-order')!.props.onPress as () => void)();
      const prosseguir = vi.fn();
      const [bloqueado, tentarSair] = mocks.bloquearSaida.mock.calls.at(-1)!;
      expect.soft(bloqueado).toBe(true);
      if (bloqueado) tentarSair(prosseguir);
      else prosseguir();
      expect.soft(prosseguir).not.toHaveBeenCalled();
      (porTestID(tela, 'order-editor-cabecalho')!.props.voltar as { aoVoltar: () => void }).aoVoltar();
      expect.soft(porTestID(runtime.atualizar(), 'folha-sair')?.props.visivel).toBe(false);
      expect(mocks.routerMock.back).not.toHaveBeenCalled();
      await concluir();
      expect(mocks.routerMock.back).toHaveBeenCalledTimes(1);
    } finally {
      mocks.parametrosPagina = anteriores;
    }
  });

  it.each(['rascunho', 'cliente'])('RN-VEN-38: a remoção de %s durante a gravação não abre outra saída', async (ausente) => {
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const onConcluir = vi.fn();
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar: vi.fn(), onConcluir }));
    (porTestID(tela, 'send-order')!.props.onPress as () => void)();
    (porTestID(tela, 'abas-pedido')!.props.onChange as (id: string) => void)('itens');
    expect.soft(porTestID(runtime.atualizar(), 'abas-pedido')?.props.valor).toBe('resumo');
    const clientes = mocks.vendedor.dados.clientes;
    try {
      if (ausente === 'rascunho') delete mocks.rascunhos['edit:orc-1'];
      else mocks.vendedor.dados.clientes = [];
      const durante = runtime.atualizar();
      expect.soft(buscar(durante, (n) => n.tipo === 'Loading')).toHaveLength(1);
      expect.soft(porTestID(durante, 'order-editor-fechar')).toBeUndefined();
      expect(onConcluir).not.toHaveBeenCalled();
      await concluir();
      expect(onConcluir).toHaveBeenCalledTimes(1);
    } finally {
      mocks.vendedor.dados.clientes = clientes;
    }
  });

  it('RN-VEN-38: resposta após desmontagem não conclui na tela que já saiu', async () => {
    prepararEdicao('orc-1');
    const concluir = adiarGravacaoDoOrcamento();
    const props = { customerId: 'cli-1', editId: 'orc-1', onFechar: vi.fn(), onConcluir: vi.fn() };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { ...props, visivel: true }));
    (porTestID(tela, 'transformar-em-pedido')!.props.onPress as () => void)();
    expect(mocks.vendedor.salvarEdicao).toHaveBeenCalledTimes(1);
    runtime.montar(createElement(FolhaEditorPedido, { ...props, visivel: false }));
    await concluir();
    expect(props.onFechar).not.toHaveBeenCalled();
    expect(props.onConcluir).not.toHaveBeenCalled();
  });

  it('RN-VEN-18: edição de orçamento com falha só grava de novo por escolha do usuário', async () => {
    prepararEdicao('orc-1');
    mocks.vendedor.salvarEdicao.mockRejectedValueOnce(new Error('Falha ao salvar.'));
    const onConcluir = vi.fn();
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar: vi.fn(), onConcluir }));
    (porTestID(tela, 'send-order')!.props.onPress as () => void)();
    await Promise.resolve();
    const retorno = runtime.atualizar();
    expect(porTestID(retorno, 'order-error')).toBeDefined();
    expect(porTestID(retorno, 'order-editor-fechar')?.props.disabled).toBe(false);
    expect(porTestID(retorno, 'cancelar-pedido')?.props.desligado).toBe(false);
    expect(mocks.bloquearSaida.mock.calls.at(-1)?.[0]).toBe(false);
    (porTestID(retorno, 'order-editor-fechar')!.props.onPress as () => void)();
    const folha = porTestID(runtime.atualizar(), 'folha-sair')!;
    expect(folha.props.visivel).toBe(true);
    (folha.props.onAcao as (id: string) => void)('continuar');
    expect(porTestID(retorno, 'send-order')?.props.ocupado).toBe(false);
    expect(porTestID(retorno, 'transformar-em-pedido')?.props.desligado).toBe(false);
    expect(mocks.vendedor.salvarEdicao).toHaveBeenCalledTimes(1);
    expect(onConcluir).not.toHaveBeenCalled();
    mocks.vendedor.salvarEdicao.mockResolvedValueOnce({ kind: 'server', order: { id: 'orc-1', number: '10046', tipo: 'orcamento', status: 'draft' } });
    (porTestID(retorno, 'transformar-em-pedido')!.props.onPress as () => void)();
    await Promise.resolve();
    expect(mocks.vendedor.salvarEdicao).toHaveBeenCalledTimes(2);
    expect(onConcluir).toHaveBeenCalledTimes(1);
    expect(onConcluir).toHaveBeenCalledWith(expect.objectContaining({ pedidoId: 'orc-1', transformar: true }));
  });

  it('RN-VEN-18: edição de orçamento com frete incompleto leva a Entrega antes de converter', () => {
    prepararEdicao('orc-1');
    mocks.rascunhos['edit:orc-1']!.frete = { modalidade: 'FOB' };
    const tela = runtime.montar(createElement(FolhaEditorPedido, { visivel: true, customerId: 'cli-1', editId: 'orc-1', onFechar: vi.fn() }));
    (porTestID(tela, 'transformar-em-pedido')!.props.onPress as () => void)();
    expect(porTestID(runtime.atualizar(), 'abas-pedido')?.props.valor).toBe('entrega');
    expect(mocks.vendedor.salvarEdicao).not.toHaveBeenCalled();
  });

  it('na edição modal (editId), X aciona FolhaSaidaDoPedido com opções da edição e salvar chama onConcluir sem sair da tela de origem', async () => {
    prepararEdicao('ord-1');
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
    const botoesResumo = porTestID(porTestID(arvore, 'order-editor-rodape-fixo')!, 'botoes-resumo');
    expect(botoesResumo).toBeDefined();

    expect(porTestID(arvore, 'order-editor-fechar')?.props.accessibilityLabel).toBe('Fechar pedido');
    // Tocar no X na edição abre FolhaSaidaDoPedido
    (porTestID(arvore, 'order-editor-fechar')?.props.onPress as () => void)();
    arvore = runtime.atualizar();
    expect(porTestID(arvore, 'folha-sair')?.props.visivel).toBe(true);
    expect(porTestID(arvore, 'folha-sair')?.props.titulo).toBe('Sair do pedido?');

    // Continuar editando fecha a folha de saída
    (porTestID(arvore, 'folha-sair')?.props.onAcao as (a: string) => void)('continuar');
    arvore = runtime.atualizar();
    expect(porTestID(arvore, 'folha-sair')?.props.visivel).toBe(false);

    // Salvar alterações chama onConcluir devolvendo à tela de detalhe sem router.replace
    const salvar = porTestID(porTestID(arvore, 'order-editor-rodape-fixo')!, 'send-order')!;
    expect(salvar.props.desligado).toBe(false);
    (salvar.props.onPress as () => void)();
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
    expect(src).toContain("setEditorModal({ customerId: o.customer_id, rascunhoId: o.id, emNomeLivre: gestao, origem: 'pedidos' })");
    expect(src).toContain("setEditorModal({ customerId: r.customerId, rascunhoId: r.chave, emNomeLivre: gestao, origem: 'pedidos' })");
    expect(src).toContain("setEditorModal({ customerId: salvo.customerId, rascunhoId: salvo.chave, emNomeLivre: gestao, origem: 'pedidos' })");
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
    expect(rascunhos).toContain('rascunhoId: rascunhoIdNaRota(l.chave, l.customer_id), emNome: gestao');
    expect(retomada).toContain('rascunhoId: rascunhoIdNaRota(o.chave, o.customerId), emNome: gestao');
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
      'useCampoAcimaDoTeclado(!temSubFolhaAberta)',
      'useBloquearSaida(alterado',
    ]) {
      expect(src).toContain(simbolo);
    }
  });
});
