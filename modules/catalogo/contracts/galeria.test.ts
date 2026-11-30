import { describe, expect, it } from 'vitest';
import { LIMITES_ZIP_TETO } from '@macuxi/platform-sdk';
import { AdicionarFotoProduto, BYTES_MAX_ENVIO_FOTO_PRODUTO, BYTES_MAX_FOTO_PRODUTO, FOTOS_PRODUTO_MAX, FotoGaleriaSyncSchema, ListaFotosProduto, OrdenarFotosProduto, ProdutoConteudoSyncSchema, ROTAS_CATALOGO } from './index';

const u = (n: number) => `0ca00000-0000-4000-8000-${String(205000 + n).padStart(12, '0')}`;
const minia = { arquivo_id: u(1), url: `/v1/arquivos/${u(1)}/miniatura`, largura: 320, altura: 320, bytes_max: 30720, versao: 'v1' };
const foto = (n: number) => ({ midia_id: u(n), ordem: n, miniatura: minia, url: `/v1/arquivos/${u(1)}`, bytes_max: BYTES_MAX_FOTO_PRODUTO, versao: `v${n}` });
const linha = { id: u(50), updated_at: '2026-11-30T12:00:00.000000Z', deleted_at: null, external_id: null, produto_id: u(51), descricao: null };

describe('RN-CAT-23: contrato da galeria no pull de produto_conteudo', () => {
  it('RN-CAT-23: o teto é 99 fotos; o envio pelo BKO vai até 2 MB (upload da plataforma) e o pull declara o teto da foto do lote', () => {
    expect(FOTOS_PRODUTO_MAX).toBe(99);
    expect(BYTES_MAX_ENVIO_FOTO_PRODUTO).toBe(2 * 1024 * 1024);
    expect(BYTES_MAX_FOTO_PRODUTO).toBe(LIMITES_ZIP_TETO.bytesEntradaMax);
    expect(BYTES_MAX_FOTO_PRODUTO).toBeGreaterThanOrEqual(BYTES_MAX_ENVIO_FOTO_PRODUTO);
  });
  it('RN-CAT-23: linha sem `fotos` (servidor antigo) continua válida', () => {
    expect(ProdutoConteudoSyncSchema.parse(linha).fotos).toBeUndefined();
  });
  it('RN-CAT-23: `fotos` válidas passam na ordem', () => {
    expect(ProdutoConteudoSyncSchema.parse({ ...linha, fotos: [foto(1), foto(2)] }).fotos?.map((f) => f.ordem)).toEqual([1, 2]);
  });
  it('RN-CAT-23: foto inválida é descartada sozinha: as outras fotos, a linha e a miniatura seguem', () => {
    const r = ProdutoConteudoSyncSchema.parse({ ...linha, miniatura: minia, fotos: [foto(1), { ...foto(2), bytes_max: BYTES_MAX_FOTO_PRODUTO + 1 }, foto(3)] });
    expect(r.fotos?.map((f) => f.ordem)).toEqual([1, 3]);
    expect(r.miniatura).toEqual(minia);
    expect(ProdutoConteudoSyncSchema.parse({ ...linha, fotos: [{ ...foto(1), bytes_max: BYTES_MAX_FOTO_PRODUTO + 1 }] }).fotos).toEqual([]);
  });
  it('RN-CAT-23: mais de 99 fotos no pull vira null', () => {
    const cem = Array.from({ length: FOTOS_PRODUTO_MAX + 1 }, (_, i) => ({ ...foto(1), ordem: Math.min(i + 1, FOTOS_PRODUTO_MAX) }));
    expect(ProdutoConteudoSyncSchema.parse({ ...linha, fotos: cem }).fotos).toBeNull();
  });
  it('RN-CAT-23: ordem fora de 1..99 e url fora de /v1/arquivos ou https recusadas', () => {
    expect(FotoGaleriaSyncSchema.safeParse({ ...foto(1), ordem: 0 }).success).toBe(false);
    expect(FotoGaleriaSyncSchema.safeParse({ ...foto(1), ordem: 100 }).success).toBe(false);
    expect(FotoGaleriaSyncSchema.safeParse({ ...foto(1), url: 'http://x/a.jpg' }).success).toBe(false);
  });
});

describe('RN-CAT-23: contratos das rotas da galeria no BKO', () => {
  it('RN-CAT-23: caminhos das rotas', () => {
    expect([ROTAS_CATALOGO.fotosProduto, ROTAS_CATALOGO.ordemFotosProduto, ROTAS_CATALOGO.fotoProduto]).toEqual(['produtos/:id/fotos', 'produtos/:id/fotos/ordem', 'produtos/:id/fotos/:midia_id']);
  });
  it('RN-CAT-23: POST exige os dois ids e recusa campo extra', () => {
    expect(AdicionarFotoProduto.safeParse({ id: u(1), arquivo_id: u(2) }).success).toBe(true);
    expect(AdicionarFotoProduto.safeParse({ id: u(1) }).success).toBe(false);
    expect(AdicionarFotoProduto.safeParse({ id: u(1), arquivo_id: u(2), ordem: 3 }).success).toBe(false);
  });
  it('RN-CAT-23: a ordem leva de 1 a 99 ids', () => {
    expect(OrdenarFotosProduto.safeParse({ midia_ids: [] }).success).toBe(false);
    expect(OrdenarFotosProduto.safeParse({ midia_ids: [u(1)] }).success).toBe(true);
    expect(OrdenarFotosProduto.safeParse({ midia_ids: Array.from({ length: 100 }, (_, i) => u(i + 1)) }).success).toBe(false);
  });
  it('RN-CAT-23: a lista do BKO declara o teto', () => {
    expect(ListaFotosProduto.safeParse({ fotos: [], max: 99 }).success).toBe(true);
    expect(ListaFotosProduto.safeParse({ fotos: [], max: 50 }).success).toBe(false);
  });
});
