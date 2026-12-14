import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { corpoDaDecisao } from '../contracts';
import AprovacoesScreen from './screens/aprovacoes-screen';
import type { useGestor } from './state/use-gestor';

const pedido = {
  pedido_id: 'pedido-teste', cliente_nome: 'Cliente de teste', total_cents: 100, situacao: 'vencido', horas_restantes: -1,
  aprovacoes: [{ motivo: 'credito', pode_decidir: true }],
};
const comPedido = { itens: [pedido], resumo: { para_mim: 1, vencidos: 1, vencendo: 0 } };
const vazia = { itens: [], resumo: { para_mim: 0, vencidos: 0, vencendo: 0 } };
const decidir = vi.fn<ReturnType<typeof useGestor>['decidirAprovacao']>(async () => ({ ok: true }));
let fila: typeof comPedido | null;
type Bloco = { testID?: string; children?: React.ReactNode; onPress?: () => void; desligado?: boolean; importantForAccessibility?: string };
type Folha = Bloco & { visivel: boolean; rodapeFixo: React.ReactNode; onFechar: () => void; rodape?: { onPress: () => void } };
type Campo = { valor: string; aoMudar: (texto: string) => void; erro?: string; accessibilityHint?: string };
const toques = new Map<string, () => void>();
let campo: Campo;

// A renderização em Node não guarda estado entre toques. Preservar os valores
// na ordem dos hooks para acionar os callbacks da tela e da folha reais.
const estados: unknown[] = [];
let indice = 0;
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState(inicial: unknown) {
    const i = indice++;
    if (i === estados.length) estados.push(inicial);
    return [estados[i], (valor: unknown) => { estados[i] = valor; }];
  },
  useRef(inicial: unknown) {
    const i = indice++;
    if (i === estados.length) estados.push({ current: inicial });
    return estados[i];
  },
}));
vi.mock('./state/use-gestor', () => ({ useGestor: () => ({ carregado: true, fila, auto: {}, decidirAprovacao: decidir }) }));
vi.mock('./components/selo-faixa', () => ({ SeloFaixa: () => null }));
function bloco({ testID, children, onPress, desligado, importantForAccessibility }: Bloco) {
  if (testID && onPress && !desligado) toques.set(testID, onPress);
  return React.createElement('div', { id: testID, 'aria-hidden': importantForAccessibility === 'no-hide-descendants' || undefined }, children);
}
vi.mock('react-native', () => ({
  View: bloco, Text: bloco, Pressable: bloco, StyleSheet: { create: (s: object) => s },
}));
vi.mock('@macuxi/ui/mobile', () => ({
  Screen: bloco, Cartao: bloco, Botao: bloco, ChipEstado: bloco, Banner: bloco, type: {}, colors: {},
  BARRA_DE_ACOES: { respiro: { entre: 8 } },
  EstadoVazio: ({ titulo, texto, testID }: Bloco & { titulo: string; texto?: string }) => bloco({ testID, children: [titulo, texto] }),
  Folha: ({ visivel, children, rodapeFixo, rodape, onFechar }: Folha) => {
    if (!visivel) return null;
    toques.set('voltar-android', onFechar);
    if (rodape) toques.set('gestor-folha-decidir-rodape', rodape.onPress);
    return React.createElement(React.Fragment, null, children, rodapeFixo);
  },
  CampoTexto: (props: Campo) => { campo = props; return props.erro ?? null; },
}));

function exibir() {
  indice = 0;
  toques.clear();
  return renderToStaticMarkup(React.createElement(AprovacoesScreen));
}

function tocar(id: string) {
  const acao = toques.get(id);
  if (!acao) throw new Error('Ação ausente na tela: ' + id);
  acao();
  return exibir();
}

beforeEach(() => {
  vi.stubGlobal('React', React);
  estados.length = 0;
  fila = comPedido;
  decidir.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('RD-4065 · Aprovações', () => {
  it('a fila vazia tem uma única mensagem e preserva a âncora do roteiro', () => {
    fila = vazia;
    const html = exibir();
    expect(html.match(/id="gestor-fila-resumo"/g)).toHaveLength(1);
    expect(html.replace(/<[^>]+>/g, '')).toBe('Nada aguardando aprovação');
  });

  it('sem dados locais ainda orienta a sincronização e não confirma uma fila vazia', () => {
    fila = null;
    const html = exibir();
    expect(html).toContain('Sem dados no aparelho ainda');
    expect(html).toContain('Puxe para baixo para sincronizar.');
    expect(html).not.toMatch(/gestor-fila-resumo|Nada aguardando aprovação/);
  });

  it('com pedidos conserva os contadores e a decisão', () => {
    const html = exibir();
    expect(html.match(/id="gestor-fila-resumo"/g)).toHaveLength(1);
    expect(html).toContain('1 para você · 1 vencido · 0 vencendo');
    expect(html).not.toContain('Nada aguardando aprovação');
    expect(toques.has('gestor-aprovacao-pedido-teste-credito')).toBe(true);
  });
});

describe('RN-GES-08 · Motivo da decisão', () => {
  beforeEach(() => {
    exibir();
    tocar('gestor-aprovacao-pedido-teste-credito');
  });

  it('a orientação e o erro têm uma única leitura no texto visível, sem repetir no campo', () => {
    const html = tocar('gestor-decidir-devolver');
    expect(campo.accessibilityHint).toBeUndefined();
    expect(html.match(/Mínimo de 3 caracteres\./g)).toHaveLength(1);
    expect(html).toContain('id="gestor-motivo-aviso">Mínimo de 3 caracteres.');
    const erro = tocar('gestor-decidir-confirmar');
    expect(campo.accessibilityHint).toBeUndefined();
    expect(erro).toContain('Escreva o motivo com pelo menos 3 caracteres.');
    expect(erro).not.toContain('Mínimo de 3 caracteres.');
    expect(decidir).not.toHaveBeenCalled();
  });

  it.each(['devolver', 'rejeitar'])('Voltar de %s descarta o motivo antes de Aprovar', (acao) => {
    tocar('gestor-decidir-' + acao);
    campo.aoMudar('Texto descartado');
    exibir();
    expect(campo.valor).toBe('Texto descartado');
    tocar('gestor-folha-decidir-rodape');
    expect(decidir).not.toHaveBeenCalled();
    tocar('gestor-decidir-aprovar');
    expect(decidir).toHaveBeenCalledExactlyOnceWith('pedido-teste', 'aprovar', 'credito', '');
    expect(corpoDaDecisao('aprovar', decidir.mock.calls[0]![3], 'credito')).toEqual({ motivo_aprovacao: 'credito' });
  });

  it('reabrir a decisão começa com o motivo limpo e permite digitar outro', () => {
    tocar('gestor-decidir-rejeitar');
    campo.aoMudar('Não conservar');
    exibir();
    tocar('gestor-folha-decidir-rodape');
    tocar('gestor-decidir-devolver');
    expect(campo.valor).toBe('');
    campo.aoMudar('Conferir quantidade');
    exibir();
    tocar('gestor-decidir-confirmar');
    expect(decidir).toHaveBeenCalledExactlyOnceWith('pedido-teste', 'devolver', 'credito', 'Conferir quantidade');
  });

  it.each(['aprovar', 'devolver', 'rejeitar'])('aguarda %s sem trocar de pedido, repetir o envio ou fechar por outro caminho', async (acao) => {
    let responder!: (resultado: { ok: false; mensagem: string }) => void;
    const pendente = new Promise<{ ok: false; mensagem: string }>((resolve) => { responder = resolve; });
    decidir.mockReturnValueOnce(pendente);
    if (acao !== 'aprovar') {
      tocar('gestor-decidir-' + acao);
      campo.aoMudar('Conferir quantidade');
      exibir();
    }
    const enviar = toques.get(acao === 'aprovar' ? 'gestor-decidir-aprovar' : 'gestor-decidir-confirmar')!;
    const rodape = toques.get('gestor-folha-decidir-rodape')!;
    enviar();
    enviar();
    rodape();
    exibir();
    expect(decidir).toHaveBeenCalledTimes(1);
    expect(toques.has('gestor-folha-decidir-rodape')).toBe(false);
    tocar('voltar-android');
    expect(toques.has('voltar-android')).toBe(true);
    responder({ ok: false, mensagem: 'Decisão não confirmada' });
    await pendente;
    expect(exibir()).toContain('Decisão não confirmada');
    expect(toques.has('gestor-folha-decidir-rodape')).toBe(true);
    tocar('voltar-android');
    expect(toques.has('voltar-android')).toBe(false);
  });
});
