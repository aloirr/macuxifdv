import { describe, expect, it, vi } from 'vitest';
import { consultarFotosHashHub } from './rotas-fotos-hash';

const UUID_PRODUTO = '22222222-2222-4222-8222-222222222222';
const HASH_A = 'a'.repeat(64);

describe('GET /integracao/v1/produtos/:produto_id/fotos-hash', () => {
  it('devolve hashes SHA-256 via consulta opcional catalogo.fotos_hash_produto@1', async () => {
    const resposta = await consultarFotosHashHub({
      params: { produto_id: UUID_PRODUTO },
      conector: { escopos: ['integracao.v1'] },
      comTenant: async (fn: (db: unknown, tx: unknown) => unknown) =>
        fn(
          {},
          {
            consultar: vi.fn(async () => ({
              produto_id: UUID_PRODUTO,
              total_fotos: 1,
              hashes: [HASH_A],
              fotos: [
                {
                  midia_id: '33333333-3333-4333-8333-333333333333',
                  arquivo_id: '44444444-4444-4444-8444-444444444444',
                  ordem: 1,
                  principal: true,
                  sha256: HASH_A,
                },
              ],
            })),
          },
        ),
    } as never);

    expect(resposta.produto_id).toBe(UUID_PRODUTO);
    expect(resposta.hashes).toEqual([HASH_A]);
    expect(resposta.total_fotos).toBe(1);
  });
});
