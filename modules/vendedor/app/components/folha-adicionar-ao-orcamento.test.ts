/**
 * APP-UI-03 (Campo → Catálogo → Adicionar ao orçamento):
 * - Registro no slot `produto.acoes` (`modules/vendedor/app/index.ts`) com `Folha: FolhaAdicionarAoOrcamento` e fallback `abrir`;
 * - Renderização real de `FolhaAdicionarAoOrcamento` (`evitarTeclado`, `rodapeFixo` F12);
 * - Destaque/ordenação dos orçamentos compatíveis com `clienteId`;
 * - Estado vazio sem orçamento em aberto com mensagem clara e ação limpa de fechamento;
 * - Confirmação chamando `aoConcluir(mensagem)` (para `AvisoRodape` no Catálogo);
 * - Idempotência estrita contra toque duplo rápido (trava síncrona `useRef` + estado `ocupado` = 1 única inclusão!);
 * - Respeito total à fronteira arquitetural (Regra 1): vendedor importa apenas `@macuxi/catalogo/contracts`, e catálogo nunca importa vendedor.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PropsFolhaAcaoProduto } from '@macuxi/catalogo/contracts';
import type { OrcamentoParaEscolha } from '../../domain/orcamento-em-aberto';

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

const vendedorMock = vi.hoisted(() => ({
  carregado: true,
  tz: 'America/Manaus',
  orcamentosParaAdicionar: [] as OrcamentoParaEscolha[],
  adicionarProdutoAoOrcamento: vi.fn<(orcamentoId: string, produtoId: string) => Promise<string>>(),
}));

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
  StyleSheet: { create: <T extends Record<string, unknown>>(x: T): T => x },
  Text: 'Text',
  View: 'View',
}));

vi.mock('@macuxi/ui/mobile', () => ({
  Botao: (props: Record<string, unknown>) => createElement('Botao', props),
  colors: {
    ground: '#f5f5f5',
    surface: '#ffffff',
    line: '#e0e0e0',
    lineSoft: '#eeeeee',
    lineStrong: '#cccccc',
    ink: '#111111',
    ink2: '#555555',
    accent: '#0b2545',
    accentSoft: '#e8eef7',
    danger: '#c62828',
    dangerBg: '#fdecea',
  },
  EstadoVazio: (props: Record<string, unknown>) => createElement('EstadoVazio', props),
  Folha: (props: Record<string, unknown>) => createElement('Folha', props),
  fonte: { body: {}, semibold: {}, bold: {} },
  Icon: (props: Record<string, unknown>) => createElement('Icon', props),
  Loading: (props: Record<string, unknown>) => createElement('Loading', props),
  Pressionavel: (props: Record<string, unknown>) => createElement('Pressionavel', props),
  radius: { md: 8, lg: 12 },
  RotuloSecao: (props: Record<string, unknown>) => createElement('RotuloSecao', props),
  Selo: (props: Record<string, unknown>) => createElement('Selo', props),
}));

vi.mock('../state/use-vendedor', () => ({
  useVendedor: () => vendedorMock,
}));

import { FolhaAdicionarAoOrcamento } from './folha-adicionar-ao-orcamento';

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

function listarArquivosTs(dir: string): string[] {
  const saida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    if (entrada === 'node_modules' || entrada === 'dist') continue;
    const caminho = join(dir, entrada);
    const st = statSync(caminho);
    if (st.isDirectory()) saida.push(...listarArquivosTs(caminho));
    else if (/\.(ts|tsx)$/.test(entrada)) saida.push(caminho);
  }
  return saida;
}

describe('APP-UI-03: FolhaAdicionarAoOrcamento (Catálogo → Adicionar ao orçamento)', () => {
  beforeEach(() => {
    runtime.resetar();
    vendedorMock.carregado = true;
    vendedorMock.orcamentosParaAdicionar = [];
    vendedorMock.adicionarProdutoAoOrcamento.mockReset();
  });

  it('trata estado vazio sem orçamento aberto com mensagem clara e fechamento limpo', () => {
    const aoFechar = vi.fn();
    const aoConcluir = vi.fn();
    const arvore = runtime.montar(
      createElement(FolhaAdicionarAoOrcamento, {
        produtoId: 'prod-1',
        produtoNome: 'Filtro de óleo',
        clienteId: 'cli-1',
        aoFechar,
        aoConcluir,
      } satisfies PropsFolhaAcaoProduto),
    );

    const folha = porTestID(arvore, 'folha-adicionar-ao-orcamento');
    expect(folha?.props.evitarTeclado).toBe(true);
    expect(folha?.props.rodapeFixo).toBeTruthy();

    const vazio = porTestID(arvore, 'adicionar-ao-orcamento-vazio');
    expect(vazio).toBeDefined();
    expect(vazio?.props.titulo).toBe('Nenhum orçamento em aberto.');
    expect(porTestID(arvore, 'adicionar-ao-orcamento-confirmar')).toBeUndefined();

    const fechar = porTestID(arvore, 'adicionar-ao-orcamento-cancelar');
    expect(fechar).toBeDefined();
    (fechar?.props.onPress as () => void)();
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(aoConcluir).not.toHaveBeenCalled();
  });

  it('destaca orçamentos compatíveis com clienteId e chama aoConcluir(mensagem) ao confirmar', async () => {
    vendedorMock.orcamentosParaAdicionar = [
      { id: 'orc-outro', numero: '2001', cliente_id: 'cli-2', cliente_nome: 'Outro Cliente', criado_em: '2026-12-07T15:00:00.000Z' },
      { id: 'orc-cliente', numero: '2002', cliente_id: 'cli-1', cliente_nome: 'Oficina Alfa', criado_em: '2026-12-07T14:00:00.000Z' },
    ];
    vendedorMock.adicionarProdutoAoOrcamento.mockResolvedValue('Adicionado ao orçamento 2002');

    const aoFechar = vi.fn();
    const aoConcluir = vi.fn();
    const arvore = runtime.montar(
      createElement(FolhaAdicionarAoOrcamento, {
        produtoId: 'prod-99',
        produtoNome: 'Pastilha de freio',
        clienteId: 'cli-1',
        contexto: { produtoId: 'prod-99', sku: 'P-99', nomeProduto: 'Pastilha de freio', clienteId: 'cli-1', vendavel: true },
        aoFechar,
        aoConcluir,
      } satisfies PropsFolhaAcaoProduto),
    );

    // Compatível do cliente vem destacado e já pré-selecionado
    expect(porTestID(arvore, 'adicionar-ao-orcamento-compativeis')).toBeDefined();
    expect(porTestID(arvore, 'adicionar-ao-orcamento-outros')).toBeDefined();
    expect(porTestID(arvore, 'orcamento-selecionado-2002')).toBeDefined();

    // Regra F12: ação principal à esquerda e Fechar à direita no rodapé fixo
    const rodape = porTestID(arvore, 'adicionar-ao-orcamento-rodape');
    expect(rodape).toBeDefined();
    const botoesRodape = buscar(rodape!, (n) => n.tipo === 'Botao');
    expect(botoesRodape.map((b) => b.props.testID)).toEqual([
      'adicionar-ao-orcamento-confirmar',
      'adicionar-ao-orcamento-cancelar',
    ]);

    const confirmar = porTestID(arvore, 'adicionar-ao-orcamento-confirmar');
    expect(confirmar?.props.desligado).toBe(false);
    (confirmar?.props.onPress as () => void)();
    await Promise.resolve();
    await Promise.resolve();

    expect(vendedorMock.adicionarProdutoAoOrcamento).toHaveBeenCalledTimes(1);
    expect(vendedorMock.adicionarProdutoAoOrcamento).toHaveBeenCalledWith('orc-cliente', 'prod-99');
    expect(aoConcluir).toHaveBeenCalledTimes(1);
    expect(aoConcluir).toHaveBeenCalledWith('Adicionado ao orçamento 2002');
  });

  it('garante idempotência contra toque duplo rápido (trava síncrona useRef + estado ocupado = 1 única inclusão)', async () => {
    vendedorMock.orcamentosParaAdicionar = [
      { id: 'orc-1', numero: '3001', cliente_id: 'cli-1', cliente_nome: 'Auto Peças Manaus', criado_em: '2026-12-07T15:00:00.000Z' },
    ];
    let resolver!: (msg: string) => void;
    vendedorMock.adicionarProdutoAoOrcamento.mockImplementation(
      () => new Promise<string>((r) => { resolver = r; }),
    );

    const aoFechar = vi.fn();
    const aoConcluir = vi.fn();
    const arvore = runtime.montar(
      createElement(FolhaAdicionarAoOrcamento, {
        produtoId: 'prod-dup',
        produtoNome: 'Correia dentada',
        clienteId: 'cli-1',
        aoFechar,
        aoConcluir,
      } satisfies PropsFolhaAcaoProduto),
    );

    const confirmarAntes = porTestID(arvore, 'adicionar-ao-orcamento-confirmar');
    const acionar = confirmarAntes?.props.onPress as () => void;

    // 3 toques síncronos seguidos no mesmo tick/frame (double-tap rápido)
    acionar();
    acionar();
    acionar();

    expect(vendedorMock.adicionarProdutoAoOrcamento).toHaveBeenCalledTimes(1);

    // Durante o envio: botão ocupado e desligado, e fechar bloqueado
    const arvoreOcupada = runtime.atualizar();
    const confirmarOcupado = porTestID(arvoreOcupada, 'adicionar-ao-orcamento-confirmar');
    expect(confirmarOcupado?.props.ocupado).toBe(true);
    expect(confirmarOcupado?.props.desligado).toBe(true);
    (porTestID(arvoreOcupada, 'adicionar-ao-orcamento-cancelar')?.props.onPress as () => void)();
    expect(aoFechar).not.toHaveBeenCalled();

    // Resolve a inclusão e tenta um toque extra durante o fechamento
    resolver('Adicionado ao orçamento 3001');
    await Promise.resolve();
    await Promise.resolve();
    acionar();

    expect(vendedorMock.adicionarProdutoAoOrcamento).toHaveBeenCalledTimes(1);
    expect(aoConcluir).toHaveBeenCalledTimes(1);
    expect(aoConcluir).toHaveBeenCalledWith('Adicionado ao orçamento 3001');
  });

  it('em caso de erro exibe alerta dentro da folha, mantém aberta e libera trava para nova tentativa', async () => {
    vendedorMock.orcamentosParaAdicionar = [
      { id: 'orc-1', numero: '3001', cliente_id: 'cli-1', cliente_nome: 'Auto Peças', criado_em: '2026-12-07T15:00:00.000Z' },
    ];
    vendedorMock.adicionarProdutoAoOrcamento
      .mockRejectedValueOnce(new Error('Sem sinal para editar'))
      .mockResolvedValueOnce('Adicionado ao orçamento 3001');

    const aoConcluir = vi.fn();
    let arvore = runtime.montar(
      createElement(FolhaAdicionarAoOrcamento, {
        produtoId: 'prod-1',
        produtoNome: 'Vela',
        clienteId: 'cli-1',
        aoFechar: vi.fn(),
        aoConcluir,
      } satisfies PropsFolhaAcaoProduto),
    );

    (porTestID(arvore, 'adicionar-ao-orcamento-confirmar')?.props.onPress as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    arvore = runtime.atualizar();

    expect(porTestID(arvore, 'adicionar-ao-orcamento-erro')).toBeDefined();
    expect(aoConcluir).not.toHaveBeenCalled();

    // Nova tentativa após erro funciona normalmente
    (porTestID(arvore, 'adicionar-ao-orcamento-confirmar')?.props.onPress as () => void)();
    await Promise.resolve();
    await Promise.resolve();

    expect(vendedorMock.adicionarProdutoAoOrcamento).toHaveBeenCalledTimes(2);
    expect(aoConcluir).toHaveBeenCalledWith('Adicionado ao orçamento 3001');
  });

  it('registra FolhaAdicionarAoOrcamento no slot produto.acoes mantendo fallback abrir e fronteira estrita', () => {
    const appDir = resolve(__dirname, '..');
    const idx = readFileSync(join(appDir, 'index.ts'), 'utf8');
    const bloco = idx.slice(idx.indexOf("id: 'adicionar-ao-orcamento'"), idx.indexOf("id: 'adicionar-ao-pedido'"));

    expect(bloco).toContain("onde: 'consulta'");
    expect(bloco).toContain("acao: 'pedido.criar'");
    expect(bloco).toContain("apps: ['campo']");
    expect(bloco).toContain('Folha: FolhaAdicionarAoOrcamento');
    expect(bloco).toContain('abrir: (ctx) => irParaAdicionarAoOrcamento(ctx.produtoId, ctx.nomeProduto)');

    // Fronteira Regra 1: vendedor nunca importa modules/catalogo/app
    const folhaSrc = readFileSync(join(__dirname, 'folha-adicionar-ao-orcamento.tsx'), 'utf8');
    expect(folhaSrc).toContain("from '@macuxi/catalogo/contracts'");
    expect(folhaSrc).not.toMatch(/catalogo\/app/);
    expect(idx).not.toMatch(/catalogo\/app/);

    // Fronteira Regra 1: modules/catalogo nunca importa modules/vendedor
    const catalogoDir = resolve(__dirname, '../../../catalogo');
    for (const arq of listarArquivosTs(catalogoDir)) {
      const conteudo = readFileSync(arq, 'utf8');
      expect(conteudo, `${arq} não pode importar @macuxi/vendedor`).not.toMatch(/from\s+['"]@macuxi\/vendedor|modules\/vendedor/);
    }
  });
});
