/**
 * Item 19 — `BotaoVerificarAtualizacao`, renderizado com `react-dom/server` (`react-native`, o kit e o Expo simulados):
 * ao abrir, só o botão "Verificar atualização", sem mensagem; o toque consulta a rota com a variante e a versão do app.
 * T-0195: com versão nova, "Versão X.Y.Z disponível" abre a folha `/atualizar-app` (sem texto próprio de instrução).
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { PortaoAtualizacao } from '@/lib/portao-atualizacao';

type Props = { children?: ReactNode; testID?: string };
const host = (tag: string) =>
  function Host({ children, testID }: Props) {
    return createElement(tag, { 'data-testid': testID }, children);
  };

const sim = vi.hoisted(() => ({
  variante: 'campo' as 'campo' | 'gestao',
  toques: [] as Array<() => void>,
  pedidos: [] as Array<[string, unknown]>,
  recebidas: [] as unknown[],
  rotas: [] as string[],
  /** Resultado com que o botão já abre (simula a verificação concluída). */
  resultado: null as unknown,
}));

vi.mock('react', async (original) => {
  const r = await original<typeof import('react')>();
  return { ...r, useState: (inicial: unknown) => (inicial === null && sim.resultado ? [sim.resultado, () => undefined] : r.useState(inicial)) };
});
vi.mock('expo-router', () => ({ router: { push: (rota: string) => sim.rotas.push(rota) } }));
vi.mock('@/state/plataforma', () => ({ usePlataforma: () => ({ receberVersaoPublicada: (c: unknown) => sim.recebidas.push(c) }) }));

vi.mock('react-native', () => ({ Text: host('span'), View: host('div'), ScrollView: host('main'), StyleSheet: { create: <T,>(s: T) => s } }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.16' } } }));
vi.mock('@/lib/variante', () => ({ varianteAtual: () => sim.variante }));
vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({ estado: { fila: [], arquivos: [], sincronizando: false, erro: 'Sem rede' } }),
  useHttp: () => ({
    get: async (caminho: string, query: unknown) => {
      sim.pedidos.push([caminho, query]);
      return { variante: 'campo', versao: '1.0.17', publicada_em: null, fracao_liberada: true };
    },
  }),
}));
vi.mock('@macuxi/ui/mobile', () => ({
  type: { sub: {} },
  ALVO_TOQUE: 48,
  colors: {}, fonte: {}, layout: {}, space: {},
  Icon: () => null,
  Banner: host('p'),
  ChipEstado: host('span'),
  CabecalhoTela: ({ titulo }: { titulo: string }) => createElement('h1', null, titulo),
  Botao: ({ rotulo, testID }: { rotulo: string; testID: string }) => createElement('button', { 'data-testid': testID }, rotulo),
  Button: ({ label, testID, onPress, disabled, variant = 'accent' }: { variant?: string; label: string; testID?: string; onPress?: () => void; disabled?: boolean }) => {
    if (onPress) sim.toques.push(onPress);
    return createElement('button', { 'data-variant': variant, 'data-testid': testID, disabled }, label);
  },
}));

const { BotaoVerificarAtualizacao } = await import('./verificar-atualizacao');

describe('BotaoVerificarAtualizacao (item 19)', () => {
  it.each(['gestao', 'campo'] as const)('%s abre com botão principal de verificar atualização, sem mensagem', (variante) => {
    sim.variante = variante;
    const html = renderToStaticMarkup(createElement(BotaoVerificarAtualizacao));
    expect(html).toContain('data-testid="verificar-atualizacao-botao"');
    expect(html).toContain('data-variant="accent"');
    expect(html).toContain('>Verificar atualização</button>');
    expect(html).not.toContain('verificar-atualizacao-mensagem');
    expect(html).not.toContain('verificar-atualizacao-nova');
  });

  it('o toque pergunta a versão publicada da variante do app', async () => {
    sim.variante = 'campo';
    sim.toques = [];
    renderToStaticMarkup(createElement(BotaoVerificarAtualizacao));
    sim.toques.at(-1)!();
    await new Promise((r) => setTimeout(r, 0));
    expect(sim.pedidos).toEqual([['/app/versao', { variante: 'campo', contrato: '3' }]]);
    // a resposta vai para a versão guardada do app (a folha mostra a mesma versão)
    expect(sim.recebidas).toEqual([{ variante: 'campo', versao: '1.0.17', publicada_em: null, fracao_liberada: true }]);
  });

  it('T-0195: versão nova = "Versão 1.0.17 disponível", sem linha de instrução, e o toque abre a folha /atualizar-app', () => {
    sim.variante = 'campo';
    sim.toques = [];
    sim.resultado = { tipo: 'nova', versao: '1.0.17' };
    try {
      const html = renderToStaticMarkup(createElement(BotaoVerificarAtualizacao));
      expect(html).toContain('data-testid="verificar-atualizacao-nova"');
      expect(html).toContain('>Versão 1.0.17 disponível</button>');
      expect(html).not.toContain('verificar-atualizacao-mensagem');
      expect(html).not.toContain('administrador');
      sim.toques.at(-1)!();
      expect(sim.rotas).toEqual(['/atualizar-app']);
    } finally {
      sim.resultado = null;
    }
  });
});

describe('BotaoVerificarAtualizacao no Perfil (RD-1324)', () => {
  it('fica no rodapé do Perfil, junto de Meus módulos e Sair', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../app/profile.tsx', import.meta.url), 'utf8');
    const rodape = src.slice(src.indexOf('rodape={'), src.indexOf('testID="profile"'));
    expect(rodape).toContain('<BotaoVerificarAtualizacao />');
    expect(rodape).toContain('{modulos}');
    expect(rodape).toContain('{sair}');
  });
});

const { TelaAtualizacaoApp } = await import('./tela-atualizacao');

describe('Atualização obrigatória nos dois aplicativos', () => {
  const render = (pendentes: number) => {
    const portao: PortaoAtualizacao = {
      estado: () => ({
        temSessao: true, envio: 'parado', link: 'parado', detalhe: null,
        contagem: { pendentes, naoAceitos: 0, rascunhos: 0, hrefRascunhos: null, pendenciasComErro: null },
      }),
      entrar: vi.fn(), enviarAgora: vi.fn(), recontar: vi.fn(), baixar: vi.fn(), assinar: vi.fn(),
    };
    return renderToStaticMarkup(createElement(TelaAtualizacaoApp, { portao, versao: '1.0.17', aoAbrir: vi.fn() }));
  };

  it.each(['campo', 'gestao'] as const)('%s usa o mesmo cabeçalho, versões e restrição de download com pendências', (variante) => {
    sim.variante = variante;
    const html = render(0);
    expect(html).toContain('Atualização necessária');
    expect(html).toContain(variante === 'campo' ? 'Atualize o Campo para continuar' : 'Atualize o Gestão para continuar');
    expect(html).toContain('Versão instalada 1.0.16');
    expect(html).toContain('Versão disponível 1.0.17');
    expect(html).toContain('Sincronização interrompida');
    expect(html).toContain('Nenhum envio ou rascunho pendente');
    expect(html).toContain('Baixar a versão');
    expect(render(1)).not.toMatch(/Baixar a versão|Nenhum envio ou rascunho pendente/);
  });
});
