import { describe, expect, it, vi } from 'vitest';
import { ConsultaFotosHashRespostaSchema, type ClienteBanco } from '@macuxi/platform-sdk';
import { ROTAS_CATALOGO } from '../contracts';
import { consultaFotosHashProduto, consultarHashesFotosProduto, criarRotasGaleria } from './galeria';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const PRODUTO_ID = '22222222-2222-4222-8222-222222222222';
const MIDIA_1 = '33333333-3333-4333-8333-333333333333';
const MIDIA_2 = '44444444-4444-4444-8444-444444444444';
const ARQ_1 = '55555555-5555-4555-8555-555555555555';
const HASH_1 = 'a'.repeat(64);

function criarDbFake(linhas: Array<Record<string, unknown>>): ClienteBanco {
  return {
    query: vi.fn(async () => ({ rows: linhas, rowCount: linhas.length })),
  } as unknown as ClienteBanco;
}

describe('RN-CAT-25: consulta de hashes SHA-256 das fotos do produto', () => {
  it('retorna lista ordenada de fotos e hashes deduplicados em minúsculas, validada pelo contrato SDK', async () => {
    const db = criarDbFake([
      {
        id: MIDIA_1,
        arquivo_id: ARQ_1,
        ordem: 1,
        principal: true,
        hash_conteudo: HASH_1.toUpperCase(),
        updated_at: '2026-12-06T09:00:00.000Z',
      },
      {
        id: MIDIA_2,
        arquivo_id: null,
        ordem: 2,
        principal: false,
        hash_conteudo: null,
        updated_at: '2026-12-06T09:05:00.000Z',
      },
    ]);

    const res = await consultarHashesFotosProduto(db, TENANT_ID, PRODUTO_ID, 'SKU-001');
    const validado = ConsultaFotosHashRespostaSchema.parse(res);

    expect(validado.produto_id).toBe(PRODUTO_ID);
    expect(validado.produto_external_id).toBe('SKU-001');
    expect(validado.total_fotos).toBe(2);
    expect(validado.hashes).toEqual([HASH_1]);
    expect(validado.fotos).toHaveLength(2);
    expect(validado.fotos[0]!.sha256).toBe(HASH_1);
    expect(validado.fotos[1]!.sha256).toBeNull();
  });

  it('expõe rota GET produtos/:id/fotos-hash em criarRotasGaleria', async () => {
    const db = criarDbFake([
      {
        id: MIDIA_1,
        arquivo_id: ARQ_1,
        ordem: 1,
        principal: true,
        hash_conteudo: HASH_1,
        updated_at: '2026-12-06T09:00:00.000Z',
      },
    ]);
    const repo = {
      produto: vi.fn(async (id: string) => (id === PRODUTO_ID ? { id: PRODUTO_ID } : null)),
    };
    const rotas = criarRotasGaleria({
      repositorio: () => repo as never,
    });
    const rotaHash = rotas.find((r) => r.metodo === 'GET' && r.caminho === ROTAS_CATALOGO.fotosHashProduto);
    expect(rotaHash).toBeDefined();
    expect(rotaHash?.acao).toBe('produto.consultar');

    const resultado = await rotaHash!.executar({
      params: { id: PRODUTO_ID },
      usuario: { tenant_id: TENANT_ID },
      comTenant: async (fn: (db: ClienteBanco, tx: unknown) => unknown) => fn(db, {}),
    } as never);

    expect(ConsultaFotosHashRespostaSchema.parse(resultado)).toMatchObject({
      produto_id: PRODUTO_ID,
      total_fotos: 1,
      hashes: [HASH_1],
    });

    await expect(
      rotaHash!.executar({
        params: { id: MIDIA_2 },
        usuario: { tenant_id: TENANT_ID },
        comTenant: async (fn: (db: ClienteBanco, tx: unknown) => unknown) => fn(db, {}),
      } as never),
    ).rejects.toThrow();
  });

  it('consulta inter-módulo catalogo.fotos_hash_produto@1 retorna hashes do produto para o Hub', async () => {
    const db = criarDbFake([
      {
        id: MIDIA_1,
        arquivo_id: ARQ_1,
        ordem: 1,
        principal: true,
        hash_conteudo: HASH_1,
        updated_at: '2026-12-06T09:00:00.000Z',
      },
    ]);
    const out = await consultaFotosHashProduto.executar(
      { produto_id: PRODUTO_ID, produto_external_id: 'SKU-001' },
      { db, usuario: { tenant_id: TENANT_ID } } as never,
    );
    expect(out.hashes).toEqual([HASH_1]);
    expect(out.produto_external_id).toBe('SKU-001');
  });
});
