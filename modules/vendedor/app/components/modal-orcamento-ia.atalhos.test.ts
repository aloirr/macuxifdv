import { colors, contraste, MINIMO_CONTRASTE } from '@macuxi/ui/mobile/puro';
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ATALHOS_RAPIDOS_ORCAMENTO_IA, podeExibirBotaoOrcamentoIa } from '../../domain/assistente-ia';
import { ModalOrcamentoIaMobile } from './modal-orcamento-ia';
import type { PropsSeletorClientePagamento } from './seletor-cliente-pagamento';

type Bloco = { children?: ReactNode };
type Atalho = Bloco & { testID: string; onPress: () => void; accessibilityState: { selected: boolean }; style: (object | false)[] };
const cliente: PropsSeletorClientePagamento['clientes'][number] = {
  id: 'cliente', erp_code: 'C1', trade_name: 'Loja de teste', legal_name: 'Loja de teste', cnpj: '', segment: '',
  abc_curve: 'A', address: '', city: '', district: '', lat: null, lng: null, phone: '', email: '',
  seller_id: 'vendedor', seller_name: 'Vendedor', customer_since: '2026-01-01', credit_limit_cents: 0,
  open_receivables_cents: 0, available_credit_cents: 0, overdue_count: 0, overdue_cents: 0, last_purchase_at: null,
  days_since_purchase: null, avg_monthly_cents: 0, positivated_this_month: false, price_table_id: 'tabela',
};
const sim = vi.hoisted(() => ({
  indice: 0, estados: [] as unknown[], eventos: new Map<string, () => void>(),
  atalhos: new Map<string, Atalho>(), foco: vi.fn(), dispensar: vi.fn(), descricao: '',
  acoes: new Map<string, () => void>(), fechar: vi.fn(),
  seletor: null as PropsSeletorClientePagamento | null, digitar: (_texto: string) => {}, gerar: vi.fn(), desligado: true,
}));

// A renderização no Node conserva o estado entre o foco, o evento do teclado e o toque.
vi.mock('react', async (importar) => ({
  ...await importar<typeof import('react')>(),
  useState<T>(inicio: T) {
    const i = sim.indice++;
    if (!(i in sim.estados)) sim.estados[i] = inicio;
    return [sim.estados[i], (valor: T) => { sim.estados[i] = valor; }];
  },
  useEffect: (efeito: () => void) => efeito(),
}));
vi.mock('react-native', () => {
  const bloco = ({ children }: Bloco) => children;
  return {
    View: bloco, Text: bloco, Platform: { OS: 'android' }, StyleSheet: { create: (s: object) => s },
    Keyboard: {
      dismiss: sim.dispensar,
      addListener: (nome: string, fn: () => void) => {
        sim.eventos.set(nome, fn);
        return { remove: () => sim.eventos.delete(nome) };
      },
    },
    ScrollView: () => { throw Error('Os atalhos devem rolar com a folha.'); },
    Pressable: (props: Atalho) => {
      if (props.testID.startsWith('ia-orcamento-mobile-atalho-')) sim.atalhos.set(props.testID, props);
      return props.children;
    },
    TextInput: ({ value, ref, onChangeText }: { value: string; ref?: { current: unknown }; onChangeText: (s: string) => void }) => {
      sim.descricao = value;
      sim.digitar = onChangeText;
      if (ref) ref.current = { focus: sim.foco };
      return null;
    },
  };
});
vi.mock('@macuxi/ui/mobile', async () => ({
  ...await import('@macuxi/ui/mobile/puro'), fonte: {}, type: {}, ESTILO_CAMPO: {},
  Folha: ({ children, rodapeFixo }: Bloco & { rodapeFixo: ReactNode }) =>
    createElement(Fragment, null, children, rodapeFixo),
  RotuloCampo: ({ children }: Bloco) => children,
  Botao: ({ testID, onPress }: { testID: string; onPress: () => void }) => {
    sim.acoes.set(testID, onPress);
    return null;
  },
  leituraDoRotulo: (rotulo: string) => rotulo,
}));
vi.mock('./icone-ia-estrelas', () => ({
  BotaoIaEstrelas: (p: { testID: string; desligado: boolean; onPress: () => void }) => {
    sim.desligado = p.desligado;
    sim.acoes.set(p.testID, p.onPress);
    return null;
  },
}));
vi.mock('./seletor-cliente-pagamento', () => ({
  SeletorClientePagamento: (props: PropsSeletorClientePagamento) => { sim.seletor = props; return null; },
}));

function tela() {
  sim.indice = 0;
  sim.atalhos.clear();
  sim.acoes.clear();
  return renderToStaticMarkup(createElement(ModalOrcamentoIaMobile, {
    visivel: true, offline: false, usadoMes: 0, limiteMes: 300, clientes: [cliente],
    formas: [{ id: 'forma', codigo: '1', nome: 'À vista', ativo: true, ordem: 1 }],
    prazos: [{ id: 'prazo', forma_pagamento_id: 'forma', codigo: '1', descricao: 'Hoje', parcelas_dias: [0], prazo_medio_dias: 0, ativo: true, ordem: 1 }],
    limitesDe: () => ({ formas_pagamento: null }), onFechar: sim.fechar, onGerar: sim.gerar, onAbrirRevisao: vi.fn(),
  }));
}

function escolherAtalho(codigo: string, prazoId: string | null = 'prazo') {
  tela();
  sim.seletor!.onMudarCliente(sim.seletor!.clientes[0]!, { formaId: 'forma', prazoId });
  tela();
  sim.atalhos.get(`ia-orcamento-mobile-atalho-${codigo}`)!.onPress();
  tela();
}

const acionarGerar = () => sim.acoes.get('ia-orcamento-mobile-gerar')!();

describe('RN-IA-06 e RN-IA-12 · Atalhos do orçamento móvel', () => {
  beforeEach(() => {
    vi.stubGlobal('React', { createElement, Fragment });
    vi.clearAllMocks();
    sim.gerar.mockResolvedValue({ cota_usuario: { usado_mes: 1, limite_mes: 300 } });
    sim.estados = [];
    sim.eventos.clear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ['Campo', 'vendedor', true], ['Campo', 'promotor', false],
    ['Gestão', 'supervisor', true], ['Gestão', 'gerente', true],
  ] as const)('%s · %s depende de permissão e disponibilidade', (_, perfil, autorizado) => {
    expect(podeExibirBotaoOrcamentoIa({ perfil, disponivel: true, podeCriar: true })).toBe(autorizado);
    expect(podeExibirBotaoOrcamentoIa({ perfil, disponivel: false, podeCriar: true })).toBe(false);
    expect(podeExibirBotaoOrcamentoIa({ perfil, disponivel: true, podeCriar: false })).toBe(false);
  });

  it.each([false, true])('mantém os três atalhos e o foco na descrição com teclado aberto = %s', (aberto) => {
    const inicial = tela();
    if (aberto) sim.eventos.get('keyboardDidShow')!();
    expect(tela()).toBe(inicial);
    expect(inicial).not.toMatch(/cross[- ]?sell|\bmix\b/i);
    const ids = ATALHOS_RAPIDOS_ORCAMENTO_IA.map(({ codigo }) => `ia-orcamento-mobile-atalho-${codigo}`);
    expect([...sim.atalhos.keys()]).toEqual(ids);
    const textos = [/última compra/i, /R\$ $/, /orçamento para $/i];
    for (const [i, id] of ids.entries()) {
      sim.atalhos.get(id)!.onPress();
      tela();
      expect(sim.descricao).toMatch(textos[i]!);
      expect(sim.descricao).not.toMatch(/cross[- ]?sell|\bmix\b/i);
      expect(sim.foco).toHaveBeenCalledTimes(i + 1);
      expect([...sim.atalhos.values()].filter((a) => a.accessibilityState.selected).map((a) => a.testID)).toEqual([id]);
    }
    expect(sim.dispensar).not.toHaveBeenCalled();
  });

  it('preserva o contraste dos três atalhos mesmo antes da escolha', () => {
    tela();
    for (const opcao of sim.atalhos.values()) {
      const estilo: { borderColor: string } = Object.assign({}, ...opcao.style);
      expect(contraste(estilo.borderColor, colors.surface)).toBeGreaterThanOrEqual(MINIMO_CONTRASTE.grafico);
      expect(estilo.borderColor).toBe(colors.lineStrong);
    }
  });

  it.each(['mix_valor_alvo', 'veiculo_peca'])('desliga Gerar até completar %s, inclusive após apagar a resposta', (codigo) => {
    escolherAtalho(codigo);
    const modelo = sim.descricao;
    expect(sim.desligado).toBe(true);
    sim.digitar(modelo + '100');
    tela();
    expect(sim.desligado).toBe(false);
    sim.digitar(modelo.trim());
    tela();
    expect(sim.desligado).toBe(true);
    expect(sim.seletor).toMatchObject({ clienteId: 'cliente', formaPagamentoId: 'forma', prazoPagamentoId: 'prazo' });
  });

  it.each(['mix_valor_alvo', 'veiculo_peca'])('a própria ação bloqueia %s sem complemento, sem enviar nem dispensar o teclado', (codigo) => {
    escolherAtalho(codigo);
    const modelo = sim.descricao;
    for (const texto of [modelo, modelo.trim(), modelo + '  \n ', modelo + '...']) {
      sim.digitar(texto);
      tela();
      acionarGerar();
      expect(sim.gerar).not.toHaveBeenCalled();
      expect(sim.dispensar).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['Campo', 'vendedor', 'mix_valor_alvo', '1.250,50'],
    ['Gestão', 'supervisor', 'veiculo_peca', 'filtro de óleo'],
    ['Campo', 'vendedor', 'veiculo_peca', 'sedã 1.6'],
    ['Gestão', 'gerente', 'cross_sell_ultima_compra', ''],
  ] as const)('%s · %s envia %s completo com cliente, forma e prazo', (_, perfil, codigo, complemento) => {
    expect(podeExibirBotaoOrcamentoIa({ perfil, disponivel: true, podeCriar: true })).toBe(true);
    escolherAtalho(codigo);
    const texto = sim.descricao + complemento;
    if (complemento) sim.digitar(texto);
    tela();
    expect(sim.desligado).toBe(false);
    acionarGerar();
    expect(sim.gerar).toHaveBeenCalledExactlyOnceWith({
      cliente_id: 'cliente', forma_pagamento_id: 'forma', prazo_pagamento_id: 'prazo',
      solicitacao: texto.trim(), canal: 'texto', atalho_rapido: codigo,
    });
  });

  it('preserva a exigência do prazo e o mínimo de três caracteres na descrição livre', () => {
    escolherAtalho('cross_sell_ultima_compra', null);
    expect(sim.desligado).toBe(true);
    acionarGerar();
    expect(sim.gerar).not.toHaveBeenCalled();
    sim.seletor!.onMudarCliente(cliente, { formaId: 'forma', prazoId: 'prazo' });
    sim.digitar('  AB ');
    tela();
    expect(sim.desligado).toBe(true);
    acionarGerar();
    expect(sim.gerar).not.toHaveBeenCalled();
    sim.digitar('  ABC ');
    tela();
    expect(sim.desligado).toBe(false);
  });

  it.each(ATALHOS_RAPIDOS_ORCAMENTO_IA)('a descrição livre substitui $codigo, inclusive no envio', ({ codigo }) => {
    escolherAtalho(codigo);
    sim.digitar('filtro de óleo');
    tela();
    expect(sim.desligado).toBe(false);
    expect.soft([...sim.atalhos.values()].some((a) => a.accessibilityState.selected)).toBe(false);
    acionarGerar();
    expect(sim.gerar).toHaveBeenCalledExactlyOnceWith({
      cliente_id: cliente.id, forma_pagamento_id: 'forma', prazo_pagamento_id: 'prazo',
      solicitacao: 'filtro de óleo', canal: 'texto',
    });
  });

  it('ao trocar o atalho, orienta o complemento, volta a bloqueá-lo se apagado e mantém os dados do cliente', () => {
    escolherAtalho('cross_sell_ultima_compra');
    expect(sim.desligado).toBe(false);
    sim.atalhos.get('ia-orcamento-mobile-atalho-mix_valor_alvo')!.onPress();
    expect(tela()).toContain('Informe o valor em reais');
    expect(sim.desligado).toBe(true);
    sim.atalhos.get('ia-orcamento-mobile-atalho-veiculo_peca')!.onPress();
    expect(tela()).toContain('Informe o veículo ou a peça');
    const modelo = sim.descricao;
    sim.digitar(modelo + 'óleo');
    expect(tela()).toContain('Descreva o orçamento');
    expect(sim.desligado).toBe(false);
    sim.digitar(modelo);
    tela();
    expect(sim.desligado).toBe(true);
    expect(sim.atalhos.get('ia-orcamento-mobile-atalho-veiculo_peca')!.accessibilityState.selected).toBe(true);
    expect(sim.seletor).toMatchObject({ clienteId: cliente.id, formaPagamentoId: 'forma', prazoPagamentoId: 'prazo' });
    expect(sim.gerar).not.toHaveBeenCalled();
  });

  it('ocultar o teclado mantém a escolha e Fechar limpa a descrição e devolve o controle a Pedidos', () => {
    const valor = 'ia-orcamento-mobile-atalho-mix_valor_alvo';
    tela();
    sim.eventos.get('keyboardDidShow')!();
    tela();
    sim.atalhos.get(valor)!.onPress();
    sim.eventos.get('keyboardDidHide')!();
    tela();
    expect(sim.atalhos.get(valor)!.accessibilityState.selected).toBe(true);
    expect(sim.descricao).toMatch(/R\$ $/);
    expect(sim.fechar).not.toHaveBeenCalled();
    sim.acoes.get('ia-orcamento-mobile-cancelar')!();
    expect(sim.dispensar).toHaveBeenCalledOnce();
    expect(sim.fechar).toHaveBeenCalledOnce();
    tela();
    expect(sim.descricao).toBe('');
    expect(sim.atalhos.get(valor)!.accessibilityState.selected).toBe(false);
  });
});
