import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FolhaTrocarSenha, TelaTrocarSenha } from './tela-trocar-senha';

type No = { children?: React.ReactNode; testID?: string; onPress?: () => void };
type Campo = { valor: string; visivel: boolean; aoMudar: (v: string) => void; aoAlternar: () => void; testID: string };
const sim = vi.hoisted(() => ({
  i: 0, estado: [] as unknown[], tocar: new Map<string, () => void>(), campos: new Map<string, Campo>(),
}));
// Mantém o estado da mesma página entre quadros, inclusive quando a recuperação está empilhada.
vi.mock('react', async importar => ({
  ...await importar<typeof import('react')>(),
  useState<T>(inicial: T) {
    const i = sim.i++;
    if (!(i in sim.estado)) sim.estado[i] = inicial;
    return [sim.estado[i], (v: T | ((a: T) => T)) => {
      sim.estado[i] = typeof v === 'function' ? (v as (a: T) => T)(sim.estado[i] as T) : v;
    }];
  },
}));
vi.mock('react-native', () => {
  const bloco = ({ children, testID, onPress }: No) => {
    if (testID && onPress) sim.tocar.set(testID, onPress);
    return children;
  };
  return { View: bloco, Text: bloco, Pressable: bloco, StyleSheet: { create: (s: object) => s },
    useWindowDimensions: () => ({ width: 320, fontScale: 1 }) };
});
vi.mock('@macuxi/ui/mobile', async () => ({
  CampoSenha: (campo: Campo) => { sim.campos.set(campo.testID, campo); return null; },
  Screen: ({ children, rodape }: No & { rodape?: React.ReactNode }) => h('main', null, children, rodape),
  Folha: ({ children, rodapeFixo }: No & { rodapeFixo?: React.ReactNode }) => h('article', null, children, rodapeFixo),
  BarraDeAcoes: ({ acoes }: { acoes: { testID: string; aoAcionar: () => void }[] }) => {
    for (const a of acoes) sim.tocar.set(a.testID, a.aoAcionar);
    return null;
  },
  Botao: (await import('react-native')).Pressable, Banner: () => null, RegrasDaSenha: () => null,
  BARRA_DE_ACOES: { respiro: { lados: 20, entre: 12 }, alturaNoCelular: 52 },
  CAMPO_SENHA_NOVA: 'Senha nova', CAMPO_REPITA_A_SENHA: 'Repita a senha',
  colors: {}, type: {}, fonte: {}, radius: {},
}));
beforeEach(() => {
  sim.estado.length = 0;
  sim.tocar.clear();
  sim.campos.clear();
});

function abrir(modo: 'folha' | 'tela') {
  const aoEsqueci = vi.fn();
  const onFechar = vi.fn();
  const trocar = vi.fn().mockResolvedValue(undefined);
  const props = { online: true, trocar, aoEsqueci, aoConcluir: vi.fn() };
  const quadro = () => {
    sim.i = 0;
    sim.tocar.clear();
    sim.campos.clear();
    renderToStaticMarkup(modo === 'tela'
      ? h(TelaTrocarSenha, props)
      : h(FolhaTrocarSenha, { ...props, visivel: true, onFechar }));
    expect(sim.campos.size).toBe(3);
  };
  quadro();
  for (const c of sim.campos.values()) {
    c.aoMudar(c.testID.endsWith('.atual') ? 'Anterior#1' : 'Alterada#2');
    c.aoAlternar();
  }
  quadro();
  expect([...sim.campos.values()].every(c => c.valor && c.visivel)).toBe(true);
  return { aoEsqueci, onFechar, trocar, quadro };
}

describe.each(['tela', 'folha'] as const)('Recuperação na %s de troca de senha', modo => {
  it('limpa os três campos e oculta a leitura antes de voltar, sem chamar a API', () => {
    const { aoEsqueci, onFechar, trocar, quadro } = abrir(modo);
    sim.tocar.get('trocar-senha.esqueci')!();
    expect(aoEsqueci).toHaveBeenCalledOnce();
    expect(onFechar).toHaveBeenCalledTimes(modo === 'folha' ? 1 : 0);
    if (modo === 'folha') expect(onFechar).toHaveBeenCalledBefore(aoEsqueci);
    expect(trocar).not.toHaveBeenCalled();
    quadro();
    for (const c of sim.campos.values()) expect(c).toMatchObject({ valor: '', visivel: false });
  });
  it('preserva a troca em andamento sem iniciar a recuperação', async () => {
    const { aoEsqueci, onFechar, trocar, quadro } = abrir(modo);
    let finalizar!: () => void;
    trocar.mockImplementationOnce(() => new Promise<void>(resolver => { finalizar = resolver; }));
    sim.tocar.get('trocar-senha.salvar')!();
    expect(trocar).toHaveBeenCalledOnce();
    quadro();
    sim.tocar.get('trocar-senha.esqueci')!();
    expect(aoEsqueci).not.toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
    finalizar();
    await trocar.mock.results[0]!.value;
  });
});
