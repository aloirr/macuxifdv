import { describe, expect, it } from 'vitest';
import { BYTES_MAX_ENVIO_FOTO_PRODUTO, FOTOS_PRODUTO_MAX } from '../../contracts';
import { abasDoProduto, janelaProdutoAlterada } from './janela-produto';
import {
  acaoTecladoFoto,
  enviarFotoNova,
  anuncioDaFoto,
  conferirEscolha,
  controlesDoAmpliar,
  erroDoArquivoFoto,
  galeriaAlterada,
  indiceAposRemover,
  indiceNoAmpliar,
  moverFoto,
  planoDeFotos,
  planoVazio,
  removerFoto,
  rotuloDaFoto,
  semV1,
  textoNDeN,
  tornarPrincipal,
  type FotoDaTela,
} from './galeria';

const g = (...ids: string[]): FotoDaTela[] => ids.map((id) => ({ id, novo: false }));
const n = (id: string): FotoDaTela => ({ id, novo: true });
const jpeg = (name: string, size = 1000) => ({ name, type: 'image/jpeg', size });

describe('RN-CAT-23: galeria do produto no BKO', () => {
  it('RN-CAT-23: textos de acessibilidade — "Foto n de N, arrastando" e "n de N"', () => {
    expect(rotuloDaFoto(3, 5, true)).toBe('Foto 4 de 5, arrastando');
    expect(rotuloDaFoto(0, 5)).toBe('Foto 1 de 5');
    expect(textoNDeN(1, 5)).toBe('2 de 5');
    expect(anuncioDaFoto('moveu', 2, 5)).toBe('Foto 3 de 5.');
  });
  it('RN-CAT-23: mover, remover e tornar principal mantêm a principal na posição 1', () => {
    expect(moverFoto(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moverFoto(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    expect(removerFoto(g('a', 'b', 'c'), 'a').map((f) => f.id)).toEqual(['b', 'c']);
    expect(tornarPrincipal(g('a', 'b', 'c'), 'c').map((f) => f.id)).toEqual(['c', 'a', 'b']);
  });
  it('RN-CAT-23: Alt com setas move a foto; sem Alt, nas pontas ou em outra tecla, não faz nada', () => {
    expect(acaoTecladoFoto({ key: 'ArrowRight', altKey: true }, 1, 5)).toEqual({ tipo: 'mover', para: 2 });
    expect(acaoTecladoFoto({ key: 'ArrowLeft', altKey: true }, 1, 5)).toEqual({ tipo: 'mover', para: 0 });
    expect(acaoTecladoFoto({ key: 'End', altKey: true }, 1, 5)).toEqual({ tipo: 'mover', para: 4 });
    expect(acaoTecladoFoto({ key: 'ArrowRight' }, 1, 5)).toBeNull();
    expect(acaoTecladoFoto({ key: 'ArrowLeft', altKey: true }, 0, 5)).toBeNull();
    expect(acaoTecladoFoto({ key: 'ArrowRight', altKey: true }, 4, 5)).toBeNull();
  });
  it('RN-CAT-23: ampliar — setas só com 2+ fotos e somem nas pontas; Tornar principal não aparece na foto 1; sem permissão só vê', () => {
    expect(controlesDoAmpliar(0, 1, true)).toEqual({ anterior: false, proxima: false, remover: true, tornarPrincipal: false });
    expect(controlesDoAmpliar(0, 5, true)).toEqual({ anterior: false, proxima: true, remover: true, tornarPrincipal: false });
    expect(controlesDoAmpliar(4, 5, true)).toEqual({ anterior: true, proxima: false, remover: true, tornarPrincipal: true });
    expect(controlesDoAmpliar(2, 5, false)).toEqual({ anterior: true, proxima: true, remover: false, tornarPrincipal: false });
    expect(indiceNoAmpliar('ArrowRight', 1, 5)).toBe(2);
    expect(indiceNoAmpliar('ArrowLeft', 0, 5)).toBeNull();
    expect(indiceNoAmpliar('Enter', 1, 5)).toBeNull();
    expect(indiceAposRemover(4, 4)).toBe(3);
    expect(indiceAposRemover(1, 4)).toBe(1);
    expect(indiceAposRemover(0, 0)).toBeNull();
  });
  it('RN-CAT-23: arquivo — só JPEG até o limite do upload da plataforma, com o nome e o motivo do lote por ZIP', () => {
    expect(erroDoArquivoFoto(jpeg('a.jpg'))).toBeNull();
    expect(erroDoArquivoFoto({ name: 'a.gif', type: 'image/gif', size: 10 })).toBe('a.gif: Não é JPEG');
    expect(erroDoArquivoFoto(jpeg('vazia.jpg', 0))).toBe('vazia.jpg: Arquivo vazio');
    expect(erroDoArquivoFoto(jpeg('grande.jpg', BYTES_MAX_ENVIO_FOTO_PRODUTO + 1))).toBe('grande.jpg: Foto acima de 2 MB');
    expect(erroDoArquivoFoto(jpeg('limite.jpg', BYTES_MAX_ENVIO_FOTO_PRODUTO))).toBeNull();
  });
  it('RN-CAT-23: várias de uma vez — o inválido não impede os outros e o teto de 99 gera o aviso do limite uma vez', () => {
    const r = conferirEscolha([jpeg('a.jpg'), { name: 'b.png', type: 'image/png', size: 5 }, jpeg('c.jpg')], 0);
    expect(r.aceitos).toEqual([0, 2]);
    expect(r.erros).toEqual(['b.png: Não é JPEG']);
    const cheio = conferirEscolha([jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')], FOTOS_PRODUTO_MAX - 1);
    expect(cheio.aceitos).toEqual([0]);
    expect(cheio.erros).toEqual([`Este produto já tem ${FOTOS_PRODUTO_MAX} fotos. Remova uma para adicionar outra.`]);
  });
  it('RN-CAT-23: tudo grava só no Salvar — sem mudança, plano vazio e janela sem alteração', () => {
    const p = planoDeFotos(['a', 'b'], g('a', 'b'));
    expect(planoVazio(p)).toBe(true);
    expect(galeriaAlterada(['a', 'b'], g('a', 'b'))).toBe(false);
    expect(galeriaAlterada(['a', 'b'], g('b', 'a'))).toBe(true);
    expect(galeriaAlterada(['a'], [...g('a'), n('x')])).toBe(true);
    expect(galeriaAlterada(['a', 'b'], g('a'))).toBe(true);
  });
  it('RN-CAT-23: plano — remover, adicionar no fim e ordem só quando difere do que o servidor terá', () => {
    expect(planoDeFotos(['a', 'b', 'c'], [...g('a', 'c'), n('x'), n('y')])).toEqual({ remover: ['b'], adicionar: ['x', 'y'], ordem: null });
    expect(planoDeFotos(['a', 'b', 'c'], g('c', 'a', 'b'))).toEqual({ remover: [], adicionar: [], ordem: ['c', 'a', 'b'] });
    expect(planoDeFotos(['a'], [n('x'), ...g('a')])).toEqual({ remover: [], adicionar: ['x'], ordem: ['x', 'a'] });
    expect(planoDeFotos(['a', 'b'], [])).toEqual({ remover: ['a', 'b'], adicionar: [], ordem: null });
  });
  it('RN-CAT-23: a janela conta a galeria como alteração não salva; todo perfil vê Fotos na primeira aba', () => {
    expect(janelaProdutoAlterada({ ficha: false, cadastro: false, fotos: true })).toBe(true);
    expect(janelaProdutoAlterada({ ficha: false, cadastro: false })).toBe(false);
    expect(abasDoProduto(true)[0]!.id).toBe('ficha');
    expect(abasDoProduto(false)[0]!.id).toBe('aplicacao');
  });
  it('RN-CAT-23: o endereço da foto no BKO sai sem o /v1', () => {
    expect(semV1('/v1/arquivos/x/miniatura')).toBe('/arquivos/x/miniatura');
    expect(semV1('https://cdn/x.jpg')).toBe('https://cdn/x.jpg');
  });
});

describe('RN-CAT-23: envio da foto nova', () => {
  it('RN-CAT-23: se os bytes falham depois de criar a mídia, a mídia é apagada e o erro do envio segue', async () => {
    const passos: string[] = [];
    await expect(
      enviarFotoNova({
        criar: async () => void passos.push('criar'),
        enviarBytes: async () => {
          passos.push('bytes');
          throw new Error('Foto acima de 2 MB');
        },
        apagar: async () => void passos.push('apagar'),
      }),
    ).rejects.toThrow('Foto acima de 2 MB');
    expect(passos).toEqual(['criar', 'bytes', 'apagar']);
  });
  it('RN-CAT-23: com os bytes enviados não apaga nada; se criar falha, nem envia', async () => {
    const passos: string[] = [];
    await enviarFotoNova({ criar: async () => void passos.push('criar'), enviarBytes: async () => void passos.push('bytes'), apagar: async () => void passos.push('apagar') });
    expect(passos).toEqual(['criar', 'bytes']);
    const outros: string[] = [];
    await expect(enviarFotoNova({ criar: async () => Promise.reject(new Error('x')), enviarBytes: async () => void outros.push('bytes'), apagar: async () => void outros.push('apagar') })).rejects.toThrow('x');
    expect(outros).toEqual([]);
  });
});
