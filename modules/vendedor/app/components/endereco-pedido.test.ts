import { ESTILO_CAMPO } from '@macuxi/ui/mobile';
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validarEnderecoEditado } from '../../domain/endereco-pedido';
import { formularioDoEndereco } from '../lib/endereco-pedido';
import { FormularioEndereco } from './endereco-pedido';

type Bloco = { children?: ReactNode; style?: Record<string, unknown> };
const sim = vi.hoisted(() => ({
  indice: 0, estados: [] as unknown[], escala: 1, largura: 320,
  controles: new Map<string, Record<string, unknown>>(),
  tocar: new Map<string, () => void>(), editar: new Map<string, (valor: string) => void>(),
  usar: vi.fn(), fechar: vi.fn(), fecharTeclado: vi.fn(),
}));

// A renderização em Node não conserva o estado entre a edição e a tentativa de concluir.
vi.mock('react', async (importar) => ({
  ...await importar<typeof import('react')>(),
  useState<T>(inicio: T | (() => T)) {
    const i = sim.indice++;
    if (!(i in sim.estados)) sim.estados[i] = typeof inicio === 'function' ? (inicio as () => T)() : inicio;
    return [sim.estados[i], (v: T | ((anterior: T) => T)) => {
      sim.estados[i] = typeof v === 'function' ? (v as (a: T) => T)(sim.estados[i] as T) : v;
    }];
  },
}));

vi.mock('react-native-svg', () => ({ default: () => null, Path: () => null, Circle: () => null, Rect: () => null }));
vi.mock('react-native-safe-area-context', () => ({}));
vi.mock('expo-router', () => ({}));
vi.mock('react-native', () => ({
  Keyboard: { dismiss: sim.fecharTeclado },
  StyleSheet: { create: (s: object) => s },
  Animated: { Value: class {}, createAnimatedComponent: (c: unknown) => c },
  Easing: { bezier: () => () => 0 },
  Platform: { OS: 'android', select: (p: { android: unknown }) => p.android },
  Pressable: ({ accessibilityLabel, children }: Bloco & { accessibilityLabel: string }) =>
    createElement('button', { 'aria-label': accessibilityLabel }, children),
  useWindowDimensions: () => ({ width: sim.largura, fontScale: sim.escala }),
  View: ({ style, children, ...props }: Bloco & { testID?: string }) => {
    if (props.testID) sim.controles.set(props.testID, props);
    return createElement('div', {
      'data-linhas': style?.flexWrap, 'data-largura': style?.width, 'data-peso': style?.flex, 'data-entre': style?.flexWrap ? style.gap : undefined,
      'data-id': props.testID,
    }, children);
  },
  Text: (p: Bloco & { testID?: string }) => {
    if (p.testID) sim.controles.set(p.testID, p);
    return p.children;
  },
  TextInput: (p: { testID: string; onChangeText: (v: string) => void }) => {
    sim.controles.set(p.testID, p);
    sim.editar.set(p.testID, p.onChangeText);
    return null;
  },
}));

vi.mock('@macuxi/ui/mobile', async (importar) => {
  const kit = await importar<typeof import('@macuxi/ui/mobile')>();
  return {
    ...kit,
    Folha: ({ children, rodapeFixo, evitarTeclado }: Bloco & { rodapeFixo: ReactNode; evitarTeclado: boolean }) =>
      createElement('section', { 'data-teclado': evitarTeclado }, children, createElement('footer', null, rodapeFixo)),
    RotuloCampo: (p: { children: string }) => { sim.controles.set(p.children, p); return null; },
    ListaSuspensa: (p: Parameters<typeof kit.ListaSuspensa>[0]) => {
      sim.controles.set('endereco-uf', p);
      sim.editar.set('endereco-uf', p.onChange);
      return createElement(kit.ListaSuspensa, p);
    },
    Botao: (p: { testID: string; rotulo: string; onPress: () => void }) => {
      sim.controles.set(p.testID, p);
      sim.tocar.set(p.testID, p.onPress);
      return createElement('button', null, p.rotulo);
    },
    Dialogo: ({ visivel }: { visivel: boolean }) => visivel ? 'Descartar' : null,
  };
});

const valido = { cep: '69005000', logradouro: 'Rua Um', numero: '100', bairro: 'Centro', cidade: 'Manaus', uf: 'AM' };
function tela(base: typeof valido | null = null) {
  sim.indice = 0;
  sim.controles.clear();
  return renderToStaticMarkup(createElement(FormularioEndereco, { visivel: true, base, onUsar: sim.usar, onFechar: sim.fechar }));
}

describe('RN-VEN-17 · Endereço deste pedido em Campo e Gestão', () => {
  beforeEach(() => {
    vi.stubGlobal('React', { createElement, Fragment });
    sim.estados = [];
    sim.escala = 1;
    sim.largura = 320;
    sim.tocar.clear();
    sim.editar.clear();
    vi.clearAllMocks();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('mantém um único alvo inerte no rótulo Complemento e anuncia somente o campo', () => {
    expect(tela().match(/data-id="endereco-complemento-rotulo"/g)).toHaveLength(1);
    const alvo = sim.controles.get('endereco-complemento-rotulo');
    expect(alvo).toMatchObject({ collapsable: false, accessible: false });
    expect(alvo?.onPress).toBeUndefined();
    expect(alvo?.importantForAccessibility).toBeUndefined();
    expect(sim.controles.get('Complemento')).toMatchObject({ somenteVisual: true, obrigatorio: false });
    expect(sim.controles.get('endereco-complemento')?.accessibilityLabel).toBe('Complemento');
  });

  it('marca os campos que a regra exige e anuncia a obrigação uma vez, inclusive após a tentativa', () => {
    const obrigatorios = validarEnderecoEditado(formularioDoEndereco(null))?.campos;
    for (const tentou of [false, true]) {
      if (tentou) sim.tocar.get('endereco-usar')!();
      tela();
      for (const [id, nome] of Object.entries({ cep: 'CEP', logradouro: 'Rua', numero: 'Número', complemento: 'Complemento', bairro: 'Bairro', cidade: 'Cidade' })) {
        const exigido = obrigatorios?.some((c) => c === id);
        expect(sim.controles.get(nome)).toMatchObject({ somenteVisual: true, obrigatorio: exigido });
        const campo = sim.controles.get(`endereco-${id}`);
        expect(campo?.accessibilityLabel).toBe(exigido ? `${nome}, obrigatório` : nome);
        expect((campo?.style as unknown[]).includes(ESTILO_CAMPO.entradaObrigatoria)).toBe(exigido);
      }
      expect(sim.controles.get('endereco-uf')).toMatchObject({ obrigatorio: true, preferirAcima: true, falta: tentou ? 'Obrigatório' : null });
    }
    expect(sim.usar).not.toHaveBeenCalled();
    expect(sim.fecharTeclado).not.toHaveBeenCalled();
    expect(sim.controles.has('endereco-uf-aviso')).toBe(false);
    sim.editar.get('endereco-cep')!('123');
    expect(tela()).toContain('CEP com 8 números');
    expect(sim.controles.get('endereco-cep')?.accessibilityLabel).toBe('CEP, obrigatório, com 8 números');
    expect(sim.controles.get('endereco-cep-erro')).toMatchObject({
      accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
    });
    expect(sim.controles.get('endereco-cep-erro')?.accessibilityLiveRegion).toBeUndefined();
    sim.editar.get('endereco-logradouro')!('R');
    tela();
    expect(sim.controles.get('endereco-logradouro')?.accessibilityLabel).toBe('Rua, obrigatório, Use pelo menos 2 letras');
    sim.tocar.get('endereco-voltar')!();
    expect(tela()).toContain('Descartar');
    expect(sim.fechar).not.toHaveBeenCalled();
  });

  it('renderiza a UF ao lado da cidade e lê o rótulo uma vez com ou sem erro e após a escolha', () => {
    const vazio = '<button aria-label="UF, obrigatório"><';
    const inicial = tela();
    expect(inicial).toMatch(/data-peso="2".*data-peso="1".*UF\*/);
    expect(inicial).toContain(vazio);
    sim.tocar.get('endereco-usar')!();
    const pendente = tela();
    expect(pendente).toContain(vazio);
    expect(pendente).toMatch(/aria-label="UF, obrigatório".*<\/button>.*Obrigatório/);
    sim.editar.get('endereco-uf')!('AM');
    const escolhido = tela();
    expect(escolhido).toContain('<button aria-label="UF, obrigatório, AM">AM<');
    expect(sim.controles.get('endereco-uf')?.falta).toBeNull();
  });

  it('fecha o teclado e avisa uma única vez junto à ação quando só falta a UF', () => {
    const semUf = { ...valido, uf: '' };
    sim.escala = 2;
    expect(tela(semUf)).not.toContain('Escolha a UF.');
    sim.tocar.get('endereco-usar')!();
    const pendente = tela(semUf);
    expect(sim.fecharTeclado).toHaveBeenCalledOnce();
    expect(sim.usar).not.toHaveBeenCalled();
    expect(pendente).toContain('<footer>Escolha a UF.');
    expect(pendente).not.toContain('Obrigatório');
    expect(sim.controles.get('endereco-uf-aviso')?.accessibilityLiveRegion).toBe('polite');
    expect(sim.controles.get('endereco-uf')?.falta).toBeNull();
    sim.editar.get('endereco-uf')!('AM');
    expect(tela(semUf)).not.toContain('Escolha a UF.');
    sim.tocar.get('endereco-usar')!();
    expect(sim.usar).toHaveBeenCalledWith(formularioDoEndereco(valido));
    expect(sim.fecharTeclado).toHaveBeenCalledOnce();
  });

  it.each([
    [320, 1, true], [320, 1.25, false], [400, 1.25, true], [320, 1.5, false], [320, 2, false], [320, 2.5, false],
  ] as const)('permite quebra das ações e aceita complemento vazio em %s dp, escala %s', (largura, escala, ladoALado) => {
    sim.largura = largura;
    sim.escala = escala;
    const html = tela(valido);
    expect(html).toContain('data-teclado="true"');
    expect(html.includes('data-largura="50%"')).toBe(ladoALado);
    expect(html.includes('data-peso="1"')).toBe(ladoALado);
    expect(html).toContain('<button aria-label="UF, obrigatório, AM">AM<');
    expect(html).toContain('<footer><div data-linhas="wrap" data-entre="12"><button>Usar neste pedido</button><button>Voltar</button></div></footer>');
    const style = [{ flexBasis: '40%', flexGrow: 1 }, { minWidth: Math.min(104 * escala + 32, largura - 32) }];
    expect(sim.controles.get('endereco-usar')).toMatchObject({ nivel: 'principal', quebrarLinha: true, style });
    expect(sim.controles.get('endereco-voltar')).toMatchObject({ nivel: 'neutro', alto: true, quebrarLinha: true, style });
    sim.tocar.get('endereco-usar')!();
    expect(sim.usar).toHaveBeenCalledWith(formularioDoEndereco(valido));
    sim.tocar.get('endereco-voltar')!();
    expect(sim.fechar).toHaveBeenCalledOnce();
  });
});
