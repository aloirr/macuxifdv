import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TAREFA_FOTOS_MAX, TAREFA_OBSERVACAO_MAX } from '../../../contracts/tarefa';
import type { ItemDaTela } from './linhas-recados-e-tarefas';
import { TelaTarefa, type PropsTelaTarefa } from './tela-tarefa';

type Item = Extract<ItemDaTela, { tipo: 'tarefa' }>;
type No = {
  children?: ReactNode;
  testID?: string;
  onLayout?: (e: { nativeEvent: { layout: { height: number } } }) => void;
  onPress?: () => void;
  style?: { paddingBottom?: number } | { paddingBottom?: number }[];
};
const sim = vi.hoisted(() => ({
  estados: [] as unknown[], indice: 0, itens: [] as Item[], clientes: [] as { id: string }[],
  medir: new Map<string, (altura: number) => void>(), tocar: new Map<string, () => void>(),
  editar: null as null | ((valor: string) => void), escala: 1, topo: 0, base: 0, sistema: 'android',
  abrir: vi.fn(), concluir: vi.fn(), desmarcar: vi.fn(),
}));

// O render do servidor não mantém estado entre quadros. Preservamos os estados da tela ao simular eventos nativos.
vi.mock('react', async (importar) => ({
  ...await importar<typeof import('react')>(),
  useState<T>(inicio: T) {
    const i = sim.indice++;
    if (!(i in sim.estados)) sim.estados[i] = inicio;
    return [sim.estados[i], (v: T | ((anterior: T) => T)) => {
      sim.estados[i] = typeof v === 'function' ? (v as (a: T) => T)(sim.estados[i] as T) : v;
    }];
  },
}));

vi.mock('react-native', () => {
  const bloco = ({ children, testID, onLayout, style, scrollEnabled, keyboardShouldPersistTaps, behavior }: No & {
    scrollEnabled?: boolean; keyboardShouldPersistTaps?: string; behavior?: string;
  }) => {
    if (testID && onLayout) sim.medir.set(testID, (height) => onLayout({ nativeEvent: { layout: { height } } }));
    return createElement('div', {
      id: testID, 'data-rolar': scrollEnabled, 'data-toque': keyboardShouldPersistTaps,
      'data-base': (Array.isArray(style) ? Object.assign({}, ...style) : style)?.paddingBottom, 'data-teclado': behavior,
    }, children);
  };
  return {
    View: bloco, Text: bloco, ScrollView: bloco, KeyboardAvoidingView: bloco,
    TextInput: ({ testID, value, maxLength, onChangeText }: No & { value: string; maxLength: number; onChangeText: (v: string) => void }) => {
      sim.editar = onChangeText;
      return createElement('textarea', { id: testID, maxLength, defaultValue: value });
    },
    Platform: { get OS() { return sim.sistema; } }, StatusBar: { currentHeight: 24 },
    StyleSheet: { create: (s: object) => s },
    useWindowDimensions: () => ({ width: 320, height: 800, fontScale: sim.escala }),
  };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: sim.topo, bottom: sim.base }) }));
vi.mock('@macuxi/ui/mobile', () => {
  const botao = ({ children, testID, onPress, rotulo, desligado, ocupado, alto, quebrarLinha }: No & {
    rotulo?: string; desligado?: boolean; ocupado?: boolean; alto?: boolean; quebrarLinha?: boolean;
  }) => {
    if (testID && onPress && !desligado && !ocupado) sim.tocar.set(testID, onPress);
    return createElement('button', { id: testID, disabled: desligado || ocupado, 'data-alto': alto, 'data-quebra': quebrarLinha }, rotulo ?? children);
  };
  return {
    Botao: botao, Pressionavel: botao, Cartao: ({ children }: No) => children, Icon: () => null,
    EstadoVazio: ({ testID }: No) => createElement('span', { id: testID }),
    Screen: ({ children, compacta, rolagemExterna, contentStyle, rodape }: No & {
      compacta?: boolean; rolagemExterna?: boolean; contentStyle: { paddingBottom: number }; rodape?: ReactNode;
    }) => createElement('section', { 'data-compacta': compacta, 'data-externa': rolagemExterna },
      createElement('main', { 'data-base': contentStyle.paddingBottom }, children), rodape && createElement('footer', null, rodape)),
    CabecalhoTela: ({ titulo, voltar }: { titulo: string; voltar: { label: string; testID: string } }) =>
      createElement('header', {}, titulo, createElement('a', { id: voltar.testID }, voltar.label)),
    CABECALHO: { respiroTopo: 12, alturaLinhaTitulo: 28, respiroBaixoCompacto: 10, respiroCorpo: 16, lateral: 20 },
    ALTURA: { toque: 48, principal: 52 }, TOUCH: 48, colors: {}, fonte: {}, type: {}, radius: {}, space: { sm: 8, md: 12 },
  };
});
vi.mock('../../lib/foto-fachada', () => ({ capturarFotoFachada: vi.fn() }));
vi.mock('../../lib/navegacao', () => ({ abrirCliente: sim.abrir }));
vi.mock('../../lib/usar-core', () => ({ useCore: () => ({ estado: { clientes: sim.clientes } }) }));
vi.mock('./usar-recados-e-tarefas', () => ({
  useRecadosETarefas: () => ({
    itens: sim.itens, contexto: { hoje: '2026-12-14', fuso: 'America/Manaus' }, carregado: true,
    concluir: sim.concluir, desmarcar: sim.desmarcar,
  }),
}));

function renderizar(props: Partial<PropsTelaTarefa> = {}) {
  sim.indice = 0;
  sim.medir.clear();
  sim.tocar.clear();
  sim.editar = null;
  return renderToStaticMarkup(createElement(TelaTarefa, { tarefaId: 't1', ...props }));
}

beforeEach(() => {
  vi.clearAllMocks();
  sim.estados = [];
  sim.escala = 1;
  sim.topo = sim.base = 0;
  sim.sistema = 'android';
  sim.clientes = [];
  sim.itens = [{
    tipo: 'tarefa', id: 't1', nova: false, aviso_id: null, conclusao_pendente: false, situacao: 'aberta',
    tarefa: {
      id: 't1', titulo: 'Conferir a vitrine', descricao: null, prazo: '2026-12-16', tipo: 'simples',
      cliente_id: null, cliente_nome: null, autor_nome: 'Ana', autor_perfil: 'supervisor', tarefa_id: 'a',
      usuario_id: 'u', external_id: null, deleted_at: null, updated_at: '2026-12-12T12:00:00Z',
      concluida_em: null, cancelada_em: null, questionario_id: null,
    },
  }];
});

describe('UX-05 · Tarefa compartilhada por Campo e Gestão', () => {
  it.each([null, 'Descrição longa. '.repeat(100)])('mantém a observação no corpo e a ação no rodapé compacto', (descricao) => {
    sim.itens[0]!.tarefa.descricao = descricao;
    renderizar();
    sim.medir.get('tarefa-rolagem')!(650);
    sim.medir.get('tarefa-cabecalho')!(98);
    sim.medir.get('tarefa-acoes')!(124);
    const html = renderizar();
    expect(html).toContain('data-teclado="padding"');
    expect(html).toContain('data-compacta="true" data-externa="false"');
    expect(html).toMatch(/<main data-base="12">.*tarefa-observacao.*<\/main><footer>.*data-base="72".*tarefa-marcar.*data-alto="true" data-quebra="true"/);
    expect(html).toContain(`maxLength="${TAREFA_OBSERVACAO_MAX}"`);
    if (descricao) expect(html).toContain(descricao);
    sim.tocar.get('tarefa-marcar')!();
    expect(sim.concluir).toHaveBeenCalledWith('t1', { fotoIds: [], observacao: '' });
  });

  it.each([1, 1.5, 2])('com fonte %s mantém o texto e alterna a rolagem conforme a altura útil', (escala) => {
    sim.escala = escala;
    sim.topo = 24;
    renderizar();
    sim.medir.get('tarefa-acoes')!(124);
    sim.editar!('Observação em edição');
    const cabecalho = 24 + 12 + 2 * 28 * escala + 10 + (escala === 2 ? 70 : 48);
    sim.medir.get('tarefa-cabecalho')!(cabecalho);
    const minimo = cabecalho + 124 + Math.max(80, 48 * escala);
    for (const altura of [140, 224, minimo - 1, minimo, 650]) {
      sim.medir.get('tarefa-rolagem')!(altura);
      const html = renderizar();
      expect(html).toContain(`data-rolar="${altura < minimo}" data-toque="handled"`);
      expect(html).toContain(`data-externa="${altura < minimo}"`);
      expect(html).toContain('Observação em edição');
    }
  });

  it('a 200% ajusta a rolagem aos 22 dp reais da segunda linha de Voltar sem perder a edição', () => {
    sim.escala = 2;
    sim.topo = 24;
    expect(renderizar()).toContain('id="tarefa-voltar">Recados e tarefas');
    sim.editar!('Mantida ao voltar');
    sim.medir.get('tarefa-acoes')!(124);
    const faixa = 24 + 12 + 2 * 56 + 10;
    sim.medir.get('tarefa-rolagem')!(faixa + 48 + 124 + 96);
    sim.medir.get('tarefa-cabecalho')!(faixa + 48);
    expect(renderizar()).toContain('data-externa="false"');
    sim.medir.get('tarefa-cabecalho')!(faixa + 70);
    expect(renderizar()).toContain('data-externa="true"');
    sim.medir.get('tarefa-rolagem')!(faixa + 70 + 124 + 96);
    const html = renderizar();
    expect(html).toContain('data-externa="false"');
    expect(html).toContain('Mantida ao voltar');
  });

  it('mantém a conclusão antes da câmera, sem exceder o limite de fotos e sem perder a observação', async () => {
    sim.itens[0]!.tarefa.tipo = 'foto';
    const tirarFoto = vi.fn().mockResolvedValueOnce(null);
    renderizar({ tirarFoto });
    sim.editar!('Vitrine');
    sim.tocar.get('tarefa-foto')!();
    await Promise.resolve();
    await Promise.resolve();
    expect(renderizar({ tirarFoto })).not.toContain('tarefa-concluir-fotos');
    const ids = [];
    for (let i = 0; i < TAREFA_FOTOS_MAX; i++) {
      ids.push('foto-' + i);
      tirarFoto.mockResolvedValueOnce(ids[i]);
      sim.tocar.get('tarefa-foto')!();
      await Promise.resolve();
      await Promise.resolve();
      renderizar({ tirarFoto });
    }
    sim.medir.get('tarefa-rolagem')!(400);
    sim.medir.get('tarefa-cabecalho')!(98);
    sim.medir.get('tarefa-acoes')!(234);
    const html = renderizar({ tirarFoto });
    expect(html).toContain('data-externa="true"');
    expect(html).toMatch(/<footer>.*tarefa-concluir-fotos.*Concluir com 5 fotos.*tarefa-foto.*disabled/);
    expect(sim.tocar.has('tarefa-foto')).toBe(false);
    sim.tocar.get('tarefa-concluir-fotos')!();
    expect(sim.concluir).toHaveBeenCalledWith('t1', { fotoIds: ids, observacao: 'Vitrine' });
  });

  it('só abre a carteira autorizada e exige pesquisa ativa, questionário e ação disponível', () => {
    const item = sim.itens[0]!;
    item.tarefa.cliente_id = 'c';
    item.tarefa.cliente_nome = 'Loja de teste';
    item.tarefa.tipo = 'pesquisa';
    const responderPesquisa = vi.fn();
    expect(renderizar({ responderPesquisa })).toContain('Loja de teste');
    expect(sim.tocar.has('tarefa-pesquisa')).toBe(false);
    expect(sim.tocar.has('tarefa-cliente')).toBe(false);
    item.tarefa.questionario_id = 'q';
    renderizar();
    expect(sim.tocar.has('tarefa-pesquisa')).toBe(false);
    sim.clientes = [{ id: 'c' }];
    const html = renderizar({ responderPesquisa });
    expect(html).not.toContain('tarefa-observacao');
    expect(html).toMatch(/<footer>.*tarefa-pesquisa/);
    sim.tocar.get('tarefa-cliente')!();
    expect(sim.abrir).toHaveBeenCalledWith('c', 'tarefa');
    sim.tocar.get('tarefa-pesquisa')!();
    expect(responderPesquisa).toHaveBeenCalledWith({ clienteId: 'c', tarefaId: 't1', questionarioId: 'q' });
    item.situacao = 'sem_modulo';
    expect(renderizar({ responderPesquisa })).not.toContain('<footer>');
  });

  it('oferece Desmarcar só antes do envio e reserva espaço inferior sem criar rodapé vazio', () => {
    const item = sim.itens[0]!;
    item.situacao = 'feita_no_prazo';
    item.tarefa.concluida_em = '2026-12-14T15:00:00Z';
    item.conclusao_pendente = true;
    expect(renderizar()).toMatch(/<footer>.*tarefa-desmarcar.*data-alto="true" data-quebra="true"/);
    sim.tocar.get('tarefa-desmarcar')!();
    expect(sim.desmarcar).toHaveBeenCalledWith('t1');
    item.conclusao_pendente = false;
    expect(renderizar()).not.toContain('<footer>');
    expect(renderizar()).toContain('<main data-base="72">');
    sim.sistema = 'ios';
    expect(renderizar()).toContain('<main data-base="32">');
    sim.base = 42;
    sim.itens = [];
    expect(renderizar()).toMatch(/<main data-base="42">.*tarefa-nao-encontrada/);
  });
});
