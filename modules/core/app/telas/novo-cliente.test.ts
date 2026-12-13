import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FolhaNovoCliente, TelaNovoClientePreCadastro } from './novo-cliente';

const ambiente = vi.hoisted(() => ({
  usuario: () => ({ perfil: 'vendedor' }),
  online: () => false,
  novoId: vi.fn(() => 'bbbbbbbb-0000-4000-8000-000000000001'),
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({ motor: { ambiente, armazenamentoDoModulo: () => null } }),
  useAmbiente: () => ambiente,
  useBloquearSaida: () => undefined,
}));
vi.mock('expo-router', () => ({ router: {} }));
vi.mock('react-native', () => {
  const bloco = ({ children }: { children?: ReactNode }) => children;
  return { View: bloco, Text: bloco, Pressable: bloco, ScrollView: bloco, KeyboardAvoidingView: bloco, Platform: { OS: 'android' }, StatusBar: {} };
});
vi.mock('@macuxi/ui/mobile', () => ({
  Folha: ({ visivel, children }: { visivel: boolean; children: ReactNode }) => visivel ? children : null,
  CampoTexto: ({ testID }: { testID: string }) => createElement('input', { 'data-testid': testID }),
  CampoEscolha: () => null, Icon: () => null, Botao: () => null, CabecalhoTela: () => null, RotuloSecao: () => null,
  AvisoRodape: () => null, useAvisoRodape: () => ({ props: {} }), faltaVisivel: () => null, colors: {}, type: {},
}));

describe('RN-CORE-78 e RN-CORE-79: UUID do pré-cadastro sem Web Crypto no Android', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    ambiente.novoId.mockClear();
  });

  it.each(['folha', 'página'])('abre a %s offline e gera um único UUID pelo ambiente do aparelho', (modo) => {
    vi.stubGlobal('crypto', undefined);
    const tela = modo === 'folha' ? createElement(FolhaNovoCliente, { visivel: true, onFechar: vi.fn() }) : createElement(TelaNovoClientePreCadastro, {});
    expect(renderToStaticMarkup(tela)).toContain('novo-cliente-documento');
    expect(ambiente.novoId).toHaveBeenCalledTimes(1);
  });

  it('abre a correção sem gerar outro UUID', () => {
    vi.stubGlobal('crypto', {});
    const folha = createElement(FolhaNovoCliente, { visivel: true, onFechar: vi.fn(), clienteId: 'bbbbbbbb-0000-4000-8000-000000000002' });
    expect(renderToStaticMarkup(folha)).toContain('novo-cliente-documento');
    expect(ambiente.novoId).not.toHaveBeenCalled();
  });
});
