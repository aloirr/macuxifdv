import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENDERECO_IBGE_VAZIO } from '../../domain';
import { BlocoEnderecoIbgeMobile } from '../components/bloco-endereco-ibge-mobile';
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
  CampoTexto: ({ testID, obrigatorio }: { testID: string; obrigatorio?: boolean }) => createElement('input', { 'data-testid': testID, required: obrigatorio }),
  Botao: ({ testID }: { testID: string }) => createElement('button', { 'data-testid': testID }),
  CampoEscolha: () => null, Icon: () => null, CabecalhoTela: () => null, RotuloSecao: () => null,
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

describe('Novo cliente offline', () => {
  it('destaca a razão social obrigatória sem indicar que o CPF ou CNPJ é exigido para salvar', () => {
    const tela = renderToStaticMarkup(createElement(FolhaNovoCliente, { visivel: true, onFechar: vi.fn() }));
    expect(tela).toMatch(/data-testid="novo-cliente-razao_social" required/);
    expect(tela).not.toMatch(/data-testid="novo-cliente-documento" required/);
  });
  it.each(['cobranca', 'entrega'])('só permite copiar o endereço de %s quando o vínculo automático está desmarcado', (tipo) => {
    const bloco = (mesmoQuePrincipal: boolean) => renderToStaticMarkup(createElement(BlocoEnderecoIbgeMobile, {
      titulo: tipo,
      testIDPrefixo: tipo,
      valor: ENDERECO_IBGE_VAZIO,
      aoMudar: vi.fn(),
      mesmoQuePrincipal,
      aoAlternarMesmo: vi.fn(),
      aoCopiarDoPrincipal: vi.fn(),
    }));
    const ligado = bloco(true);
    expect(ligado).toContain('Mesmo endereço principal');
    expect(ligado).not.toContain(tipo + '-copiar');
    expect(ligado).not.toContain(tipo + '-logradouro');
    const livre = bloco(false);
    expect(livre).toContain(tipo + '-copiar');
    expect(livre).toContain(tipo + '-logradouro');
  });
});
