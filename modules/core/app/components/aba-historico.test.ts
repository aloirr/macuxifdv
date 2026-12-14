/** Renderiza a aba real com controles em memória. Não lê dados, não abre o servidor e não simula pixels do Android. */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinhaHistoricoNfContrato } from '../../contracts';
import { FILTRO_PADRAO, type FiltroDaFicha } from '../lib/ficha-v2';
import { AbaHistorico } from './aba-historico';

const sim = vi.hoisted(() => ({ cursor: 0, estados: [] as unknown[], entrada: new Map<string, { valor: string; aoMudar: (x: string) => void }>() }));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState<T>(v: T) {
    const i = sim.cursor++;
    if (!(i in sim.estados)) sim.estados[i] = v;
    return [sim.estados[i] as T, (proximo: T) => { sim.estados[i] = proximo; }] as const;
  },
}));
const toques = vi.hoisted(() => new Map<string, () => void>());
type Controle = { testID: string; label?: string; texto?: string; rotulo?: string; onPress?: () => void; onRemover?: () => void };
vi.mock('react-native', () => {
  const bloco = ({ children, testID }: { children?: ReactNode; testID?: string }) => h('div', { id: testID }, children);
  return { View: bloco, Text: bloco, useWindowDimensions: () => ({ width: 320, fontScale: 2 }) };
});
vi.mock('@macuxi/ui/mobile', () => {
  function controle({ testID, label, texto, rotulo, onPress, onRemover }: Controle) {
    const tocar = onPress ?? onRemover;
    if (tocar) toques.set(testID, tocar);
    return h('button', { id: testID }, label ?? texto ?? rotulo);
  }
  const vazio = () => null;
  return {
    type: {}, colors: {}, Botao: controle, BotaoFiltro: controle, Chip: controle, EtiquetaFiltro: controle,
    Badge: vazio, TabelaDados: vazio, CelulaTexto: vazio, CampoBusca: vazio, CampoTexto: (props: { rotulo: string; valor: string; aoMudar: (x: string) => void }) => {
      sim.entrada.set(props.rotulo, props);
      return null;
    }, Folha: vazio, Loading: vazio,
  };
});
vi.mock('./folha-filtrar', () => ({
  FolhaFiltrar: ({ visivel, limpar, children }: { visivel: boolean; limpar: { testID: string; onPress: () => void }; children: ReactNode }) => {
    if (!visivel) return null;
    toques.set(limpar.testID, limpar.onPress);
    return children;
  },
}));
vi.mock('./erro-online', () => ({ ErroOnline: () => null }));

const nota: LinhaHistoricoNfContrato = { id: 'nf', numero_nf: '0007', data: '2026-12-01', valor_cents: 1500, forma_pagamento: null, status: 'pago' };
function renderizar(filtro: FiltroDaFicha, linhas: LinhaHistoricoNfContrato[], onFiltro = vi.fn()) {
  sim.cursor = 0;
  sim.entrada.clear();
  toques.clear();
  const html = renderToStaticMarkup(h(AbaHistorico, {
    filtro, onFiltro, hoje: '2026-12-14',
    notas: { estado: 'ok', falha: null, formas: [], linhas, recarregar: vi.fn() },
    detalhe: { estado: 'ocioso', linha: null, nota: null, falha: null, abrir: vi.fn(), baixar: vi.fn(), fechar: vi.fn(), tentarDeNovo: vi.fn() },
  }));
  return { html, onFiltro };
}

describe('Histórico da ficha no Campo e Gestão • RD-4060', () => {
  beforeEach(() => { sim.estados.length = 0; });
  it('limpar elimina as duas datas digitadas sem fechar a folha ou alterar o filtro salvo', () => {
    const salvo: FiltroDaFicha = { ...FILTRO_PADRAO, periodo: 'datas', de: '2026-11-01', ate: '2026-12-14' };
    const onFiltro = vi.fn();
    const ler = () => renderizar(salvo, [], onFiltro);
    ler();
    toques.get('historico-filtro')!();
    ler();
    ler();
    expect(sim.entrada.get('De')?.valor).toBe('01/11/2026');
    sim.entrada.get('De')!.aoMudar('32122026');
    sim.entrada.get('Até')!.aoMudar('10122026');
    ler();
    expect(sim.entrada.get('De')?.valor).toBe('32/12/2026');
    toques.get('filtro-limpar')!();
    ler();
    toques.get('filtro-periodo-datas')!();
    ler();
    expect(sim.entrada.get('De')?.valor).toBe('');
    expect(sim.entrada.get('Até')?.valor).toBe('');
    expect(onFiltro).not.toHaveBeenCalled();
    expect(salvo.de).toBe('2026-11-01');
  });
  it('conserva a âncora de automação, uma frase no vazio e o acesso a 12 meses', () => {
    const { html, onFiltro } = renderizar(FILTRO_PADRAO, []);
    expect(html).toContain('id="historico-contagem"');
    expect(html.match(/90 dias/g)).toHaveLength(1);
    expect(html.match(/Nenhuma nota/g)).toHaveLength(1);
    expect(html).not.toContain('0 notas');
    toques.get('historico-ver-12m')?.();
    expect(onFiltro).toHaveBeenCalledWith({ ...FILTRO_PADRAO, periodo: '12m' });
  });
  it.each([['180d', '180 dias'], ['todas', 'Todas']] as const)('o atalho ativo %s remove o período sem limpar o status', (periodo, rotulo) => {
    const status = ['pago' as const];
    const { html, onFiltro } = renderizar({ ...FILTRO_PADRAO, periodo, status }, [nota]);
    expect(html).toContain('>1 nota<');
    expect(html.split(rotulo)).toHaveLength(2);
    expect(html).toContain('id="chip-status:pago"');
    toques.get('chip-periodo')?.();
    expect(onFiltro).toHaveBeenCalledWith({ ...FILTRO_PADRAO, status });
  });
  it('preserva o intervalo personalizado até escolher outro período', () => {
    const { html, onFiltro } = renderizar({ ...FILTRO_PADRAO, periodo: 'datas', de: '2026-11-01', ate: '2026-12-14' }, []);
    expect(html).toContain('01/11/2026 a 14/12/2026');
    expect(html).not.toContain('historico-ver-12m');
    toques.get('historico-periodo-180d')?.();
    expect(onFiltro).toHaveBeenCalledWith({ ...FILTRO_PADRAO, periodo: '180d', de: undefined, ate: undefined });
  });
});
