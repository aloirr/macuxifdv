import { describe, expect, it } from 'vitest';
import { galeriaDoPedido } from '@macuxi/platform-sdk';
import { BYTES_MAX_FOTO_PRODUTO } from '../../contracts';
import { chaveMiniatura } from './miniatura';
import { enderecosParaVisor, fotosDaLinha, galeriaLocal, indiceDoDeslize, pedidoDoVisor, pilulaDaGaleria, quemCarrega } from './galeria';

const u = (n: number) => `0ca00000-0000-4000-8000-${String(205000 + n).padStart(12, '0')}`;
const mini = (n: number, versao = `m${n}`) => ({ arquivo_id: u(n), url: `/v1/arquivos/${u(n)}/miniatura`, largura: 320, altura: 240, bytes_max: 30720, versao });
const foto = (n: number, ordem = n) => ({ midia_id: u(100 + n), ordem, miniatura: mini(n), url: `/v1/arquivos/${u(n)}`, bytes_max: BYTES_MAX_FOTO_PRODUTO, versao: `v${n}` });
const linha = (extra: object = {}) => ({ id: u(1), updated_at: '2026-11-30T12:00:00.000000Z', deleted_at: null, external_id: null, produto_id: u(9), descricao: null, ...extra }) as never;

describe('RN-CAT-23: galeria na ficha do aparelho', () => {
  it('RN-CAT-23: as fotos vêm na ordem, a principal primeiro', () => {
    const r = fotosDaLinha(u(9), linha({ fotos: [foto(3), foto(1), foto(2)] }));
    expect(r.map((f) => f.ordem)).toEqual([1, 2, 3]);
    expect(r[0]!.inteira?.url).toBe(`/v1/arquivos/${u(1)}`);
  });
  it('RN-CAT-23: produto sem foto não tem galeria', () => {
    expect(fotosDaLinha(u(9), linha())).toEqual([]);
    expect(fotosDaLinha(u(9), linha({ fotos: [], miniatura: null }))).toEqual([]);
    expect(fotosDaLinha(u(9), undefined)).toEqual([]);
    expect(fotosDaLinha(u(9), linha({ fotos: [foto(1)], deleted_at: '2026-11-30T12:00:00.000000Z' }))).toEqual([]);
  });
  it('RN-CAT-23: fotos vazio ou null (APK/servidor antigo) usa a miniatura, sem foto inteira', () => {
    for (const fotos of [undefined, null, []]) {
      const r = fotosDaLinha(u(9), linha({ fotos, miniatura: mini(7) }));
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ chave: u(9), ordem: 1, inteira: null });
    }
  });
  it('RN-CAT-23: foto com miniatura acima do teto é ignorada, as outras seguem', () => {
    const ruim = { ...foto(2), miniatura: { ...mini(2), bytes_max: 99999 } };
    expect(fotosDaLinha(u(9), linha({ fotos: [foto(1), ruim] })).map((f) => f.ordem)).toEqual([1]);
  });
  it('RN-CAT-23: o cache é por mídia: cada foto tem a própria chave e reordenar não muda a chave', () => {
    const a = fotosDaLinha(u(9), linha({ fotos: [foto(1), foto(2)] }));
    const b = fotosDaLinha(u(9), linha({ fotos: [foto(1, 2), foto(2, 1)] }));
    const chaves = (l: typeof a) => l.map((f) => chaveMiniatura(f.chave, f.miniatura)).sort();
    expect(new Set(chaves(a)).size).toBe(2);
    expect(chaves(b)).toEqual(chaves(a));
    expect(b[0]!.chave).toBe(u(102));
  });
  it('RN-CAT-23: galeriaLocal lê só a linha do produto pelo índice produto_id', async () => {
    const pedidos: unknown[] = [];
    const leitor = { linhasPorCampo: async (...a: unknown[]) => (pedidos.push(a), [linha({ fotos: [foto(1), foto(2)] })]) } as never;
    expect(await galeriaLocal(leitor, u(9))).toHaveLength(2);
    expect(pedidos).toEqual([['produto_conteudo', 'produto_id', [u(9)]]]);
    expect(await galeriaLocal({} as never, u(9))).toEqual([]);
  });
  it('RN-CAT-23: a pílula "n de N" só aparece com 2 fotos ou mais', () => {
    expect(pilulaDaGaleria(0, 0)).toBeNull();
    expect(pilulaDaGaleria(0, 1)).toBeNull();
    expect(pilulaDaGaleria(0, 5)).toBe('1 de 5');
    expect(pilulaDaGaleria(4, 5)).toBe('5 de 5');
    expect(pilulaDaGaleria(9, 5)).toBe('5 de 5');
  });
  it('RN-CAT-23: deslizar troca a foto pelo deslocamento ÷ largura, dentro da lista', () => {
    expect(indiceDoDeslize(0, 360, 5)).toBe(0);
    expect(indiceDoDeslize(190, 360, 5)).toBe(1);
    expect(indiceDoDeslize(99999, 360, 5)).toBe(4);
    expect(indiceDoDeslize(-50, 360, 5)).toBe(0);
    expect(indiceDoDeslize(10, 0, 5)).toBe(0);
  });
  it('RN-CAT-23: só a foto da tela e as vizinhas carregam', () => {
    expect([0, 1, 2, 3, 4].map((i) => quemCarrega(2, i))).toEqual([false, true, true, true, false]);
  });
  it('RN-CAT-23: o visor recebe a passagem só com 2+ fotos, sem título, e o SDK a aceita', () => {
    const p = pedidoDoVisor(['file:///a', 'file:///b', 'file:///c'], 1)!;
    expect(p).toEqual({ uri: 'file:///b', galeria: { uris: ['file:///a', 'file:///b', 'file:///c'], indice: 1 } });
    expect(Object.keys(p)).not.toContain('titulo');
    expect(galeriaDoPedido(p)).toEqual(p.galeria);
    expect(pedidoDoVisor(['file:///a'], 0)).toEqual({ uri: 'file:///a' });
  });
  it('RN-CAT-23: foto sem endereço sai da passagem e o índice acompanha; a tocada sem endereço não abre', () => {
    const p = pedidoDoVisor([null, 'file:///b', null, 'file:///d'], 3)!;
    expect(p.galeria).toEqual({ uris: ['file:///b', 'file:///d'], indice: 1 });
    expect(galeriaDoPedido(p)).not.toBeNull();
    expect(pedidoDoVisor([null, 'file:///b'], 0)).toBeNull();
  });
  it('RN-CAT-23: ao tocar, só a foto tocada é resolvida; as outras entram sem baixar (https ou /v1/arquivos/<id> da foto inteira)', async () => {
    const fotos = fotosDaLinha(u(9), linha({ fotos: [foto(1), foto(2), foto(3)] }));
    fotos[1]!.inteira = { ...fotos[1]!.inteira!, url: 'https://cdn.exemplo/2.jpg' };
    const chamadas: string[] = [];
    const e = await enderecosParaVisor(fotos, 2, async (f) => {
      chamadas.push(f.chave);
      return 'file:///3';
    });
    expect(chamadas).toEqual([fotos[2]!.chave]);
    expect(e).toEqual([`/v1/arquivos/${u(1)}`, 'https://cdn.exemplo/2.jpg', 'file:///3']);
    expect(e.join()).not.toContain('/miniatura');
    const p = pedidoDoVisor(e, 2)!;
    expect(p.galeria).toEqual({ uris: e, indice: 2 });
    expect(p.galeria!.uris[p.galeria!.indice]).toBe(p.uri);
    expect(galeriaDoPedido(p)).not.toBeNull();
  });
  it('RN-CAT-23: galeria só com fotos relativas (BKO) chega inteira ao visor, só a tocada resolvida', async () => {
    const fotos = fotosDaLinha(u(9), linha({ fotos: [foto(1), foto(2), foto(3), foto(4)] }));
    const e = await enderecosParaVisor(fotos, 0, async () => 'file:///1');
    expect(e).toEqual(['file:///1', `/v1/arquivos/${u(2)}`, `/v1/arquivos/${u(3)}`, `/v1/arquivos/${u(4)}`]);
    expect(pedidoDoVisor(e, 0)!.galeria!.uris).toHaveLength(4);
  });
});
