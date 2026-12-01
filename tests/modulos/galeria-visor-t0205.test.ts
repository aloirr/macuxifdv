/**
 * T-0205 (RN-CAT-23; desenho docs/desenho/T-0205.md §6.2 "Foto inteira: só quando a pessoa a abre (toque) ou chega nela na
 * galeria; nunca em lote"; simulação docs/design/galeria-produto-v1045.md) — o VISOR do shell com a passagem que o Catálogo monta
 * (fotos do BKO = `/v1/arquivos/<id>`), entre módulos e sem render: `pedidoDoVisor`/`enderecosParaVisor` do Catálogo → `rotaDoVisor`
 * e a leitura da rota do shell → o resolvedor do visor (`criarResolvedorDoVisor`, o mesmo que `apps/mobile/src/app/foto.tsx` usa,
 * chamado só para a foto da tela) com um carregador espião no lugar do `carregarFotoPdv`. O deslize é o `indiceDoDeslize` do shell.
 * Convenção: `it` = vale hoje; `it.fails` = defeito aberto (docs/testes/T-0205-telas.md; quando corrigir, vira `it`).
 */
import type { MiniaturaProduto } from '@macuxi/catalogo/contracts';
import { galeriaDoPedido, type PedidoAbrirFoto } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { TEXTO_SEM_SINAL_FOTO } from '../../apps/mobile/src/lib/foto-pdv';
import {
  criarResolvedorDoVisor,
  indiceDoDeslize,
  pedidoDoVisor as pedidoDaRota,
  rotaDoVisor,
  type EstadoVisor,
  type VisorCarregado,
} from '../../apps/mobile/src/lib/visor-foto';
import { enderecosParaVisor, fotosDaLinha, pedidoDoVisor } from '../../modules/catalogo/app/lib/galeria';

const PRODUTO = '0ca00000-0000-4000-8000-000000000207';
const arq = (n: number) => `0ca00000-0000-4000-8000-${String(900300 + n).padStart(12, '0')}`;
const mid = (n: number) => `0ca00000-0000-4000-8000-${String(900400 + n).padStart(12, '0')}`;
const LARGURA = 400;
const ESQUERDA = { x: -200, y: 5 }; // próxima
const DIREITA = { x: 200, y: 5 }; // anterior

function fotosDoBko(n: number) {
  const mini = (k: number): MiniaturaProduto => ({
    arquivo_id: arq(k),
    url: `/v1/arquivos/${arq(k)}/miniatura`,
    largura: 320,
    altura: 320,
    bytes_max: 30 * 1024,
    versao: 'v1',
  });
  const fotos = Array.from({ length: n }, (_v, i) => i + 1).map((k) => ({
    midia_id: mid(k),
    ordem: k,
    miniatura: mini(k),
    url: `/v1/arquivos/${arq(k)}`,
    bytes_max: 2 * 1024 * 1024,
    versao: 'v1',
  }));
  return fotosDaLinha(PRODUTO, { fotos, miniatura: mini(1), deleted_at: null });
}

/** O toque na ficha (Catálogo) → a rota do shell → o pedido lido na tela do visor. Só a tocada vira `file://` (já no cache). */
async function abrirNoVisor(n: number, tocada: number): Promise<PedidoAbrirFoto> {
  const enderecos = await enderecosParaVisor(fotosDoBko(n), tocada, async (f) => `file:///cache/${f.inteira!.arquivo_id}-v1.foto`);
  const pedido = pedidoDoVisor(enderecos, tocada)!;
  expect(galeriaDoPedido(pedido), 'a regra do SDK aceita a passagem').not.toBeNull();
  const lido = pedidoDaRota(rotaDoVisor(pedido).params);
  expect(lido?.galeria?.uris, 'a galeria sobrevive à rota').toHaveLength(n);
  return lido!;
}

/** A tela do visor (foto.tsx): guarda o índice; a cada troca, resolve só a foto da tela. */
function visor(pedido: PedidoAbrirFoto, online: () => boolean) {
  const baixados: string[] = [];
  const carregar = async (id: string): Promise<VisorCarregado> => {
    baixados.push(id);
    return { tipo: 'ok', uri: `data:image/jpeg;base64,${id}` };
  };
  const resolver = criarResolvedorDoVisor(carregar);
  const uris = pedido.galeria?.uris ?? [pedido.uri!];
  let indice = pedido.galeria?.indice ?? 0;
  const mostrar = async (): Promise<EstadoVisor> => resolver(uris[indice]!, online());
  return {
    baixados,
    get indice() {
      return indice;
    },
    mostrar,
    async deslizar(d: { x: number; y: number }) {
      indice = indiceDoDeslize(indice, uris.length, d, LARGURA);
      return mostrar();
    },
  };
}

describe('T-0205 — visor do shell com a galeria do BKO (url relativa)', () => {
  it('GV-01 abrir na 3ª de 5 não baixa nada (a tocada já é file://); deslizar até a 4ª chama o carregador UMA vez, só para ela; voltar e ir de novo não baixa', async () => {
    const v = visor(await abrirNoVisor(5, 2), () => true);
    expect(await v.mostrar()).toEqual({ tipo: 'ok', uri: `file:///cache/${arq(3)}-v1.foto` });
    expect(v.baixados, 'abrir o visor não baixa as outras').toEqual([]);

    expect(await v.deslizar(ESQUERDA)).toEqual({ tipo: 'ok', uri: `data:image/jpeg;base64,${arq(4)}` });
    expect(v.indice).toBe(3);
    expect(v.baixados).toEqual([arq(4)]);

    await v.deslizar(DIREITA); // volta à 3ª (file://)
    await v.deslizar(ESQUERDA); // 4ª de novo: já guardada
    expect(v.baixados, 'voltar a uma foto aberta não baixa de novo').toEqual([arq(4)]);
  });

  it('GV-02 nenhuma foto baixada em lote: 99 fotos, tocar a 1ª e deslizar 2 vezes = 2 downloads, na ordem em que a pessoa chegou; nas pontas não passa', async () => {
    const v = visor(await abrirNoVisor(99, 0), () => true);
    await v.mostrar();
    await v.deslizar(DIREITA); // ponta: fica na 1ª
    expect(v.indice).toBe(0);
    await v.deslizar(ESQUERDA);
    await v.deslizar(ESQUERDA);
    expect(v.indice).toBe(2);
    expect(v.baixados).toEqual([arq(2), arq(3)]);
    // deslize curto ou mais vertical que horizontal não troca nem baixa
    await v.deslizar({ x: -20, y: 0 });
    await v.deslizar({ x: -200, y: 300 });
    expect(v.indice).toBe(2);
    expect(v.baixados).toHaveLength(2);
  });

  it('GV-03 sem sinal: deslizar até uma foto relativa nunca aberta mostra "Sem internet" sem chamar o carregador; a tocada (file://) abre', async () => {
    const v = visor(await abrirNoVisor(5, 0), () => false);
    expect((await v.mostrar()).tipo).toBe('ok');
    expect(await v.deslizar(ESQUERDA)).toEqual({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO });
    expect(v.baixados).toEqual([]);
  });

  it('GV-04 sem galeria = T-0200: foto do PDV (arquivo_id) e foto única seguem com título, sem contador nem deslize', async () => {
    const pdv = { arquivo_id: arq(50), titulo: 'Fachada', subtitulo: '30/11 às 10:00' };
    const rotaPdv = rotaDoVisor(pdv);
    expect(rotaPdv.params).not.toHaveProperty('galeria');
    expect(rotaPdv.params).toMatchObject({ arquivo: arq(50), titulo: 'Fachada', subtitulo: '30/11 às 10:00' });

    const uma = await enderecosParaVisor(fotosDoBko(1), 0, async () => 'file:///cache/1.foto');
    const pedido = pedidoDoVisor(uma, 0)!;
    expect(pedido).toEqual({ uri: 'file:///cache/1.foto' });
    const lido = pedidoDaRota(rotaDoVisor(pedido).params)!;
    expect(lido).toEqual({ uri: 'file:///cache/1.foto' });
    const v = visor(lido, () => true);
    await v.deslizar(ESQUERDA);
    expect(v.indice).toBe(0);
    expect(v.baixados).toEqual([]);

    // a rota da miniatura nunca entra no visor; nem como foto única
    expect(() => rotaDoVisor({ uri: `/v1/arquivos/${arq(1)}/miniatura` })).toThrow();
  });

  it.fails(
    'GV-05 DEFEITO D4 (desenho §1 e §6.2: "o que já foi aberto abre sem sinal"): sem sinal, deslizar até a foto aberta antes (no cache de disco do shell) mostra a foto, não "Sem internet"',
    async () => {
      // a 1ª foi aberta antes com sinal pelo resolvedor do Catálogo (cache/miniaturas/<id>-v1.foto); agora, sem sinal, toca a 2ª e desliza para a 1ª
      const pedido = await abrirNoVisor(5, 1);
      expect(pedido.galeria!.uris[0]).toBe(`/v1/arquivos/${arq(1)}`);
      const v = visor(pedido, () => false);
      // hoje: o resolvedor do visor responde "Sem internet" sem olhar o cache do shell (nem o carregador é chamado)
      expect((await v.deslizar(DIREITA)).tipo).toBe('ok');
    },
  );
});
