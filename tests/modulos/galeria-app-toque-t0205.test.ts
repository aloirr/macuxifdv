/**
 * T-0205 (RN-CAT-23; desenho docs/desenho/T-0205.md §7: "Foto inteira: só quando a pessoa a abre (toque) ou chega nela na galeria;
 * nunca em lote"; simulação docs/design/galeria-produto-v1045.md) — o TOQUE na galeria da ficha do app (C4,
 * modules/catalogo/app/telas/galeria.tsx) com o código real do componente: o `abrir` da galeria é chamado como o `Pressable` chama.
 * Sem renderizador de React Native aqui: os ganchos de estado e de callback do React são trocados por versões que guardam as
 * funções do componente (o `abrir` é o 3º `useCallback`); o resolvedor de endereços é o porta do shell (`definirResolvedorMiniatura`),
 * com um espião que conta o que a tela pede para baixar.
 * Convenção: `it` = vale hoje; `it.fails` = defeito aberto (docs/testes/T-0205-telas.md; quando corrigir, vira `it`). D1 fechado em 0c1e27b3
 * (GA-03); D3 fechado em e113cb13 (GA-04: as não tocadas entram com a relativa `/v1/arquivos/<id>`, que o visor baixa ao chegar nela).
 */
import type { MiniaturaProduto } from '@macuxi/catalogo/contracts';
import { galeriaDoPedido, MAX_FOTOS_GALERIA_VISOR, type PedidoAbrirFoto } from '@macuxi/platform-sdk';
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

/** N fotos como o pull manda: `/v1/arquivos/<id>` (BKO, `m.url` nulo) ou `https://` (url externa guardada na mídia). */
function fotosDoPull(n: number, origem: 'relativa' | 'https' = 'relativa'): FotoDaFicha[] {
  const base = (k: number) => (origem === 'https' ? `https://cdn.exemplo/${arq(k)}` : `/v1/arquivos/${arq(k)}`);
  const fotos = Array.from({ length: n }, (_v, i) => i + 1).map((k) => ({
    midia_id: mid(k),
    ordem: k,
    miniatura: { ...mini(k), url: `${base(k)}/miniatura` },
    url: base(k),
    bytes_max: 2 * 1024 * 1024,
    versao: 'v1',
  }));
  return fotosDaLinha(PRODUTO, { fotos, miniatura: { ...mini(1), url: `${base(1)}/miniatura` }, deleted_at: null });
}
const cincoFotos = () => fotosDoPull(5);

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
  it('GA-01 fotos com https: o visor recebe a galeria inteira na ordem, o índice da tocada, uri === uris[indice] e nenhum título', async () => {
    const baixadas = resolvedor(true);
    await tocarEm(fotosDoPull(5, 'https'))(2);
    expect(sim.abrirFoto).toHaveLength(1);
    const pedido = sim.abrirFoto[0] as PedidoAbrirFoto;
    expect(pedido).not.toHaveProperty('titulo');
    expect(pedido.galeria).toEqual({ uris: [1, 2, 3, 4, 5].map((k) => `https://cdn.exemplo/${arq(k)}`), indice: 2 });
    expect(pedido.uri).toBe(pedido.galeria!.uris[2]);
    expect(galeriaDoPedido(pedido), 'a regra única do SDK aceita a passagem').not.toBeNull();
    expect(baixadas, 'https não passa pelo resolvedor do shell').toEqual([]);
  });

  it('GA-02 offline: a tocada abre o que está no aparelho (miniatura no cache) e a passagem leva as 5; a tocada sem nada no aparelho cai no arquivo_id', async () => {
    const fotos = cincoFotos();
    // no aparelho: a inteira da 1ª (aberta antes) e a miniatura da 2ª; da 3ª em diante, nada
    const baixadas = resolvedor(false, new Set([fotos[0]!.inteira!.url, fotos[1]!.miniatura.url]));
    const abrir = tocarEm(fotos);
    await abrir(1);
    // e113cb13: as não tocadas entram com a relativa da foto inteira (nunca a /miniatura); o visor resolve ao chegar nela
    expect(sim.abrirFoto[0]).toEqual({
      uri: `file:///cache${fotos[1]!.miniatura.url}`,
      galeria: {
        uris: [`/v1/arquivos/${arq(1)}`, `file:///cache${fotos[1]!.miniatura.url}`, ...[3, 4, 5].map((k) => `/v1/arquivos/${arq(k)}`)],
        indice: 1,
      },
    });
    await abrir(3);
    expect(sim.abrirFoto[1], 'sem endereço local: o visor resolve e mostra "Sem internet"').toEqual({
      arquivo_id: arq(4),
    });
    expect(baixadas).toEqual([]);
  });

  it('GA-03 D1 fechado (desenho §6.2 "nunca em lote"; RF-CAT-08 no 4G): tocar a 1ª de 5 fotos com sinal baixa SÓ a foto inteira tocada', async () => {
    const baixadas = resolvedor(true);
    await tocarEm(cincoFotos())(0);
    expect(inteiras(baixadas)).toEqual([`/v1/arquivos/${arq(1)}`]);
    expect(baixadas, 'nem miniatura das outras').toHaveLength(1);
  });

  it('GA-04 D3 fechado (critério 7, simulação: o visor desliza com "n de N"): fotos do BKO (url relativa) com sinal, tocar a 3ª de 5 → a passagem leva as 5 e só a 3ª é baixada', async () => {
    const baixadas = resolvedor(true);
    await tocarEm(cincoFotos())(2);
    expect(inteiras(baixadas)).toEqual([`/v1/arquivos/${arq(3)}`]); // D1 continua fechado
    expect(baixadas, 'nem miniatura das outras').toHaveLength(1);
    const pedido = sim.abrirFoto[0] as PedidoAbrirFoto;
    expect(pedido.galeria).toEqual({
      uris: [1, 2, 3, 4, 5].map((k) => (k === 3 ? `file:///cache/v1/arquivos/${arq(3)}` : `/v1/arquivos/${arq(k)}`)),
      indice: 2,
    });
    expect(pedido.uri).toBe(pedido.galeria!.uris[2]);
    expect(pedido.galeria!.uris.join(), 'nunca a /miniatura no visor').not.toContain('/miniatura');
    expect(pedido).not.toHaveProperty('titulo');
    expect(galeriaDoPedido(pedido)).not.toBeNull();
  });

  it('GA-05 limites da passagem: 99 fotos https → 99 uris e índice certo; 1 foto → sem galeria; mistura relativa/https → as 4 na ordem e uri === uris[indice]', async () => {
    resolvedor(true);
    await tocarEm(fotosDoPull(99, 'https'))(98);
    const cheio = sim.abrirFoto[0] as PedidoAbrirFoto;
    expect(cheio.galeria!.uris).toHaveLength(MAX_FOTOS_GALERIA_VISOR);
    expect(cheio.galeria!.indice).toBe(98);
    expect(cheio.uri).toBe(cheio.galeria!.uris[98]);
    expect(galeriaDoPedido(cheio)).not.toBeNull();

    await tocarEm(fotosDoPull(1, 'https'))(0);
    expect(sim.abrirFoto[1]).toEqual({ uri: `https://cdn.exemplo/${arq(1)}` });

    const mistas = [...fotosDoPull(2), ...fotosDoPull(4, 'https').slice(2)]; // relativa, relativa, https, https
    await tocarEm(mistas)(1);
    const mista = sim.abrirFoto[2] as PedidoAbrirFoto;
    expect(mista.galeria).toEqual({
      uris: [`/v1/arquivos/${arq(1)}`, `file:///cache/v1/arquivos/${arq(2)}`, `https://cdn.exemplo/${arq(3)}`, `https://cdn.exemplo/${arq(4)}`],
      indice: 1,
    });
    expect(mista.uri).toBe(mista.galeria!.uris[mista.galeria!.indice]);
    expect(galeriaDoPedido(mista)).not.toBeNull();
  });
});
