import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VisitSheetsProvider, useVisitSheets } from './visit-sheets';

type Controle = {
  children?: ReactNode;
  testID?: string;
  onPress?: () => void;
  quebrarLinha?: boolean;
  rotuloAcessivel?: string;
  accessibilityRole?: string;
  accessibilityState?: { checked?: boolean };
  style?: { backgroundColor?: string }[];
};
const sim = vi.hoisted(() => ({
  i: 0, estado: [] as unknown[], abrir: (() => undefined) as () => void, vendedor: false, pendente: false,
  controles: new Map<string, Controle>(), enviar: vi.fn(), foto: '00000000-0000-4000-8000-000000000001',
}));

// Conserva o estado da folha entre toques no teste em Node.
vi.mock('react', async importar => {
  function useState<T>(inicial: T) {
    const i = sim.i++;
    if (!(i in sim.estado)) sim.estado[i] = inicial;
    return [sim.estado[i] as T, (v: T) => { sim.estado[i] = v; }] as const;
  }
  return {
    ...await importar<typeof import('react')>(), useState,
    useRef: (current: unknown) => useState({ current })[0],
    useEffect: (efeito: () => void) => { efeito(); },
  };
});
vi.mock('react-native', () => {
  function bloco(c: Controle) {
    if (c.testID) sim.controles.set(c.testID, c);
    return c.children;
  }
  return { View: bloco, Pressable: bloco, Text: bloco, StyleSheet: { create: (s: object) => s } };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock('@macuxi/ui/mobile', () => ({
  ALVO_TOQUE: 48, colors: { successBg: 'verde' }, type: {}, fonte: {}, space: {}, radius: {}, formatHHMM: () => '09:00',
  Folha: ({ visivel, children, rodapeFixo, rodape }: Controle & { visivel: boolean; rodapeFixo: ReactNode; rodape: Controle }) => {
    if (!visivel) return null;
    sim.controles.set(rodape.testID!, rodape);
    return h('article', null, children, h('footer', null, rodapeFixo));
  },
  Botao: (c: Controle & { rotulo: string }) => { sim.controles.set(c.testID!, c); return c.rotulo; },
  Icon: () => null, ChipEstado: ({ texto }: { texto: string }) => texto,
}));
vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({ estado: { fila: [], modulosAtivos: sim.vendedor ? ['vendedor'] : [] } }),
  useExtensoes: () => [{
    modulo: 'pesquisa', id: 'pesquisa-obrigatoria',
    payload: {
      rotulo: 'Pesquisa obrigatória', testID: 'checkout-etapa-pesquisa', obrigatoria: true,
      // O módulo também libera a etapa quando recebe o contexto já dispensado (RN-CORE-14).
      concluida: (ctx: { clienteFechado?: boolean; motivoClienteFechado?: string }) => Boolean(ctx.clienteFechado || ctx.motivoClienteFechado) || !sim.pendente,
      componente: () => sim.pendente ? 'Responder agora' : 'Nenhuma pesquisa obrigatória',
    },
  }],
}));
vi.mock('../lib/usar-core', () => ({
  useCore: () => ({
    atendimentoAberto: { id: 'visita', customer_id: 'cliente', customer_name: 'Loja teste', checkin_at: '2026-01-01T13:00:00Z' },
    motor: {}, armazem: {}, pedidos: [], estado: { motivos: [
      { id: 'a', codigo: 'loja_fechada', tipo: 'cliente_fechado', descricao: 'Loja fechada', ordem: 1 },
      { id: 'b', codigo: 'acesso_negado', tipo: 'cliente_fechado', descricao: 'Acesso negado', ordem: 2 },
    ] },
  }),
}));
vi.mock('../lib/foto-fachada', () => ({ capturarFotoFachada: async () => sim.foto }));
vi.mock('../lib/acoes-visita', () => ({ fazerCheckout: sim.enviar }));
vi.mock('../lib/navegacao', () => ({ abrirRota: vi.fn() }));

function Ficha() {
  sim.abrir = useVisitSheets().askCheckout;
  return null;
}
function quadro() {
  sim.i = 0;
  sim.controles.clear();
  return renderToStaticMarkup(h(VisitSheetsProvider, { children: h(Ficha) }));
}
function abrir() {
  quadro();
  sim.abrir();
  quadro(); // Inicializa o resultado da visita ao abrir.
  return quadro();
}
function tocar(id: string) {
  sim.controles.get(id)!.onPress!();
  return quadro();
}
function marcados() {
  return [...sim.controles].filter(([, c]) => c.accessibilityRole === 'radio' && c.accessibilityState?.checked).map(([id]) => id);
}

beforeEach(() => {
  sim.estado.length = 0;
  sim.enviar.mockReset();
  sim.pendente = false;
  sim.vendedor = false;
});

describe.each([['Campo', 'promotor'], ['Campo', 'vendedor'], ['Gestão', 'supervisor'], ['Gestão', 'gerente']] as const)('Checkout no %s com %s', (_app, perfil) => {
  beforeEach(() => { sim.vendedor = perfil !== 'promotor'; });

  it('RN-CORE-12 exibe o estado da etapa sem declarar uma pesquisa inexistente como exigida ou feita', () => {
    const texto = abrir();
    expect(texto).toContain('Nenhuma pesquisa obrigatória');
    expect(texto).not.toMatch(/Pesquisa obrigatória|Feita|Obrigatória/);
    expect(texto).toContain('<footer>Concluir checkout</footer>');
    expect(sim.controles.get('checkout-confirm')?.quebrarLinha).toBe(true);
    expect(tocar('checkout-continue')).not.toContain('Concluir checkout');
  });

  it('RN-CORE-14 dispensa as etapas para loja fechada ou acesso negado e continua exigindo a foto', async () => {
    sim.pendente = true;
    expect(abrir()).toContain('Responder agora');
    if (sim.vendedor) tocar('checkout-no-order');
    const fechado = tocar('reason-loja_fechada');
    expect(fechado).toContain('Foto da fachada (obrigatória)');
    expect(fechado).not.toMatch(/Responder agora|etapas obrigatórias/);
    expect(fechado).toContain('Tirar foto');
    expect(fechado).not.toContain('Tirar foto da fachada');
    expect(sim.controles.get('checkout-tirar-foto')).toMatchObject({ quebrarLinha: true, rotuloAcessivel: 'Tirar foto da fachada' });
    expect(tocar('checkout-confirm')).toContain('Tire uma foto da fachada.');
    expect(sim.enviar).not.toHaveBeenCalled();
    tocar('reason-acesso_negado');
    expect(marcados().filter(id => id.startsWith('reason-'))).toEqual(['reason-acesso_negado']);
    tocar('checkout-tirar-foto');
    await Promise.resolve();
    expect(quadro()).toContain('Foto tirada');
    tocar('checkout-confirm');
    expect(sim.enviar).toHaveBeenCalledWith(expect.anything(), 'visita', expect.objectContaining({
      resultado: 'cliente_fechado', motivo_id: 'b', foto_fachada_id: sim.foto,
      etapas: [{ modulo: 'pesquisa', etapa: 'pesquisa-obrigatoria', situacao: 'dispensada' }],
    }));
  });
});

it('Campo mantém um único desfecho para o promotor e volta a exigir a etapa ao retomar o atendimento', () => {
  sim.pendente = true;
  abrir();
  expect(marcados()).toEqual(['checkout-atendido']);
  tocar('reason-loja_fechada');
  expect(marcados()).toEqual(['reason-loja_fechada']);
  expect(sim.controles.get('checkout-atendido')!.style).not.toContainEqual(expect.objectContaining({ backgroundColor: 'verde' }));
  expect(tocar('checkout-atendido')).toContain('Responder agora');
  expect(marcados()).toEqual(['checkout-atendido']);
  expect(sim.controles.has('checkout-foto-fachada')).toBe(false);
  expect(tocar('checkout-confirm')).toContain('Conclua a etapa “Pesquisa obrigatória”.');
  expect(sim.enviar).not.toHaveBeenCalled();
});
