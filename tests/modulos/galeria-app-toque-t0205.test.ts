/**
 * T-0205 (RN-CAT-23; desenho docs/desenho/T-0205.md §7: "Foto inteira: só quando a pessoa a abre (toque) ou chega nela na galeria;
 * nunca em lote"; simulação docs/design/galeria-produto-v1045.md) — o TOQUE na galeria da ficha do app (C4,
 * modules/catalogo/app/telas/galeria.tsx) com o código real do componente: o `abrir` da galeria é chamado como o `Pressable` chama.
 * Sem renderizador de React Native aqui: os ganchos de estado e de callback do React são trocados por versões que guardam as
 * funções do componente (o `abrir` é o 3º `useCallback`); o resolvedor de endereços é o porta do shell (`definirResolvedorMiniatura`),
 * com um espião que conta o que a tela pede para baixar.
 * Convenção: `it` = vale hoje; `it.fails` = defeito aberto (DEFEITO D1, docs/testes/T-0205-telas.md; quando corrigir, vira `it`).
 */
import type { MiniaturaProduto } from '@macuxi/catalogo/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sim = vi.hoisted(() => ({
  callbacks: [] as Array<(...a: never[]) => unknown>,
  abrirFoto: [] as unknown[],
}));

vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useState: <T>(inicial: T | (() => T)) => [
      typeof inicial === 'function' ? (inicial as () => T)() : inicial,
      () => undefined,
    ],
    useCallback: <F extends (...a: never[]) => unknown>(f: F) => {
      sim.callbacks.push(f);
      return f;
    },
  };
});
vi.mock('react-native', () => ({
  FlatList: 'FlatList',
  Image: 'Image',
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  StyleSheet: { create: <T>(s: T) => s },
}));
vi.mock('@macuxi/ui/mobile', () => ({
  colors: new Proxy({}, { get: () => '#000' }),
  fonte: { semibold: {} },
  Icon: 'Icon',
}));
vi.mock('@macuxi/platform-sdk/react', () => ({
  useAmbiente: () => ({ abrirFoto: (p: unknown) => void sim.abrirFoto.push(p) }),
}));
vi.mock('../../modules/catalogo/app/telas/miniatura', () => ({
  useFotoInteira: () => null,
  useMiniaturaDaMidia: () => null,
}));

import { fotosDaLinha, type FotoDaFicha } from '../../modules/catalogo/app/lib/galeria';
import { definirResolvedorMiniatura } from '../../modules/catalogo/app/lib/miniatura-resolvedor';
import { GaleriaDoProduto } from '../../modules/catalogo/app/telas/galeria';

const PRODUTO = '0ca00000-0000-4000-8000-000000000206';
const arq = (n: number) => `0ca00000-0000-4000-8000-${String(900100 + n).padStart(12, '0')}`;
const mid = (n: number) => `0ca00000-0000-4000-8000-${String(900200 + n).padStart(12, '0')}`;
const mini = (n: number): MiniaturaProduto => ({
  arquivo_id: arq(n),
  url: `/v1/arquivos/${arq(n)}/miniatura`,
  largura: 320,
  altura: 320,
  bytes_max: 30 * 1024,
  versao: 'v1',
});

function cincoFotos(): FotoDaFicha[] {
  const fotos = [1, 2, 3, 4, 5].map((n) => ({
    midia_id: mid(n),
    ordem: n,
    miniatura: mini(n),
    url: `/v1/arquivos/${arq(n)}`,
    bytes_max: 2 * 1024 * 1024,
    versao: 'v1',
  }));
  return fotosDaLinha(PRODUTO, { fotos, miniatura: mini(1), deleted_at: null });
}

/** "Monta" a galeria e devolve o `abrir` que o toque na foto chama (`aoTocar` → `abrir(i)`). */
function tocarEm(fotos: FotoDaFicha[]): (i: number) => Promise<void> {
  sim.callbacks = [];
  GaleriaDoProduto({ fotos });
  const abrir = sim.callbacks[2];
  expect(abrir, 'o 3º useCallback da galeria é o abrir').toBeTypeOf('function');
  return abrir as unknown as (i: number) => Promise<void>;
}

/** Resolvedor do shell: o que já está no aparelho (`noAparelho`) volta sem rede; o resto "baixa" (conta) se houver sinal. */
function resolvedor(online: boolean, noAparelho: Set<string> = new Set()) {
  const baixadas: string[] = [];
  definirResolvedorMiniatura((url) => {
    if (noAparelho.has(url)) return `file:///cache${url}`;
    if (!online) return null;
    baixadas.push(url);
    return `file:///cache${url}`;
  });
  return baixadas;
}
const inteiras = (urls: string[]) => urls.filter((u) => !u.endsWith('/miniatura'));

beforeEach(() => {
  sim.abrirFoto = [];
});

describe('T-0205 — tocar na foto da galeria do app abre o visor do shell', () => {
  it('GA-01 o visor recebe a galeria inteira na ordem, o índice da foto tocada e nenhum título', async () => {
    resolvedor(true);
    await tocarEm(cincoFotos())(2);
    expect(sim.abrirFoto).toHaveLength(1);
    const pedido = sim.abrirFoto[0] as { uri: string; galeria: { uris: string[]; indice: number } };
    expect(pedido).not.toHaveProperty('titulo');
    expect(pedido.galeria.indice).toBe(2);
    expect(pedido.uri).toBe(pedido.galeria.uris[2]);
    expect(pedido.galeria.uris).toHaveLength(5);
  });

  it('GA-02 offline: abre o que está no aparelho (a inteira já aberta ou a miniatura); a tocada sem nada no aparelho cai no arquivo_id', async () => {
    const fotos = cincoFotos();
    // no aparelho: a inteira da 1ª (aberta antes) e a miniatura da 2ª; da 3ª em diante, nada
    resolvedor(false, new Set([fotos[0]!.inteira!.url, fotos[1]!.miniatura.url]));
    const abrir = tocarEm(fotos);
    await abrir(1);
    expect(sim.abrirFoto[0]).toEqual({
      uri: `file:///cache${fotos[1]!.miniatura.url}`,
      galeria: {
        uris: [`file:///cache${fotos[0]!.inteira!.url}`, `file:///cache${fotos[1]!.miniatura.url}`],
        indice: 1,
      },
    });
    await abrir(3);
    expect(sim.abrirFoto[1], 'sem endereço local: o visor resolve e mostra "Sem internet"').toEqual({
      arquivo_id: arq(4),
    });
  });

  it.fails(
    'GA-03 DEFEITO D1 (desenho §7 "nunca em lote"; RF-CAT-08 no 4G): tocar a 1ª de 5 fotos com sinal baixa SÓ a foto inteira tocada',
    async () => {
      const baixadas = resolvedor(true);
      await tocarEm(cincoFotos())(0);
      // hoje: galeria.tsx:114 `Promise.all(fotos.map(resolver))` baixa as 5 fotos inteiras antes de abrir o visor
      expect(inteiras(baixadas)).toEqual([`/v1/arquivos/${arq(1)}`]);
    },
  );
});
