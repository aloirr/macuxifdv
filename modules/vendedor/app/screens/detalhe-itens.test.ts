import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { orderActions } from '../../domain/order';
import { identificarItensDaTela, type ReferenciaDoItem } from '../lib/tabela-itens';
import OrderDetailScreen from './order-detail-screen';

type Bloco = { children?: ReactNode; testID?: string; accessibilityLabel?: string };
const sim = vi.hoisted(() => ({
  perfil: 'vendedor', largura: 390, escala: 1, comCadastro: true, parcial: false,
  controles: new Map<string, string>(),
}));
const produtos = [
  { id: 'p1', sku: 'ALFA-001', nome: 'Pastilha de freio dianteira', marca: 'Norfreio', deleted_at: null },
  { id: 'p2', sku: 'ALFA-002', nome: 'Filtro de óleo', marca: 'FiltraMax', deleted_at: null },
];
const detalhe = () => ({
  id: 'pedido', number: '000003', customer_name: 'Oficina', seller_name: 'Vendedor Um',
  status: 'received', tipo: 'pedido', payment_terms: '28 dias', history: [],
  subtotal_cents: 300_000, discount_pct: 5, total_cents: 285_000,
  items: produtos.map((p, i) => ({
    id: `linha-${i}`, product_id: p.id, erp_code: '', description: '', quantity: 2 - i,
    unit_price_cents: 100_000, discount_pct: 5, total_cents: 95_000 * (2 - i),
    application: i ? null : 'Motos 150 cc', quantity_invoiced: sim.parcial && !i ? 1 : 0,
  })),
});

vi.mock('../state/use-vendedor', () => ({
  useVendedor: () => ({
    perfil: sim.perfil, v1: true, dados: { clientes: [], exibicoes: {} }, pedidos: [], fila: [], detalhe,
    tz: 'America/Manaus', offline: false, acoesDe: orderActions,
    identificarItens: (linhas: ReferenciaDoItem[]) => identificarItensDaTela(linhas, sim.comCadastro ? produtos : []),
  }),
}));
vi.mock('@macuxi/platform-sdk/react', () => ({
  useAmbiente: () => ({ parametros: () => ({}) }),
  usePode: (acao: string) => sim.perfil === 'vendedor' && acao !== 'pedido.aprovar',
}));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'pedido' }), useFocusEffect: () => undefined }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null, Circle: () => null, Rect: () => null }));
vi.mock('./new-order-screen', () => ({ FolhaEditorPedido: () => null }));
vi.mock('../lib/pdf-export', () => ({ exportPdf: vi.fn() }));
vi.mock('../components/order-sheets', () => ({ DecisionSheet: () => null, DeleteOrderSheet: () => null, PdfSheet: () => null }));
vi.mock('../components/aviso', () => ({ AvisoRapido: () => null, useAviso: () => ({ mostrar: vi.fn() }) }));
vi.mock('react-native', () => {
  const bloco = (p: Bloco) => p.children;
  return {
    View: bloco, ScrollView: bloco, Text: bloco, RefreshControl: () => null, Modal: () => null,
    Pressable: (p: Bloco) => {
      if (p.testID) sim.controles.set(p.testID, p.accessibilityLabel ?? '');
      return p.children;
    },
    StyleSheet: { create: (s: object) => s }, Animated: { Value: class {}, createAnimatedComponent: (c: unknown) => c },
    Easing: { bezier: () => () => 0 }, Platform: { OS: 'android', select: (p: { android: unknown }) => p.android },
    useWindowDimensions: () => ({ width: sim.largura, fontScale: sim.escala }),
  };
});

// A tabela, as células e os balões são os componentes reais do kit. Não há navegação nem escrita.
vi.mock('@macuxi/ui/mobile', async (importar) => ({
  ...await importar<typeof import('@macuxi/ui/mobile')>(),
  useAtualizacaoAutomatica: () => ({}), CabecalhoTela: ({ direita }: { direita?: ReactNode }) => direita ?? null, RodapeAcoes: () => null,
  Folha: () => null, Dialogo: () => null, RotuloSecao: ({ texto }: { texto: string }) => texto,
  MenuMais: ({ opcoes }: { opcoes: { rotulo: string }[] }) => opcoes.map((o) => o.rotulo).join(' '),
}));

describe('RF-VEN-05 e RN-VEN-42 · detalhe de pedido com itens sem retrato', () => {
  beforeEach(() => {
    vi.stubGlobal('React', { createElement, Fragment });
    sim.controles.clear();
    Object.assign(sim, { perfil: 'vendedor', largura: 390, escala: 1, comCadastro: true, parcial: false });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it.each(['vendedor', 'supervisor', 'gerente', 'promotor'])('mostra os dois códigos e uma única situação para %s', (perfil) => {
    sim.perfil = perfil;
    for (const [largura, escala] of [[390, 1], [320, 2], [800, 1]] as const) {
      Object.assign(sim, { largura, escala });
      sim.controles.clear();
      const tela = renderToStaticMarkup(createElement(OrderDetailScreen));
      expect(tela).toContain('ALFA-001 · Aplicação: Motos 150 cc');
      expect(tela).toContain('ALFA-002');
      expect(tela.match(/Não faturado/g)).toHaveLength(1);
      expect(tela).toContain('2.850,00');
      expect(sim.controles.get('linha-ALFA-001')).toContain('Pastilha de freio dianteira - Norfreio');
      expect(sim.controles.get('codigo-ALFA-002')).toBe('ALFA-002, Filtro de óleo - FiltraMax');
      expect(tela.includes('Cancelar pedido')).toBe(perfil === 'vendedor');
    }
  });
  it('sem cadastro, identifica aplicação e faturamento parcial pela posição, sem código ou balão vazio', () => {
    Object.assign(sim, { comCadastro: false, parcial: true, largura: 320, escala: 2 });
    const tela = renderToStaticMarkup(createElement(OrderDetailScreen));
    expect(tela).not.toContain('Código');
    expect(tela).toContain('Item 1 · Aplicação: Motos 150 cc');
    expect(tela).toContain('Item 1 · Faturado 1 de 2');
    expect(tela).toContain('Item 2 · Não faturado');
    expect(sim.controles.get('linha-item-2')).toContain('Item 2, UN, quantidade 1');
    expect([...sim.controles.keys()].some((id) => id.startsWith('codigo-'))).toBe(false);
  });
});
