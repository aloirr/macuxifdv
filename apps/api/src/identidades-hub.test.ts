/**
 * Testes unitários do Hub de Identidades HMAC e cliente HTTP no Macuxi FDV (T-0250).
 */
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { assinarRequisicaoIdentidadeHmac } from '@macuxi/platform-sdk/identidade-hmac';
import type { AcessoBanco } from '@macuxi/platform-sdk';
import { criarClienteIdentidadesErpHttp, registrarRotasIdentidadesHubFdv } from './identidades-hub';

const SEGREDO = 'segredo-hmac-identidade-fdv-erp-32bytes';

describe('Hub de Identidades HMAC no FDV (T-0250)', () => {
  it('rejeita requisição sem assinatura HMAC válida (401) e aceita requisição assinada', async () => {
    const app = Fastify({ logger: false });
    const bancoFalso: AcessoBanco = {
      comTenant: async () => {
        throw new Error('nao usado');
      },
      semTenant: async (fn) =>
        fn({
          query: async () => ({
            rows: [
              {
                d: {
                  encontrada: true,
                  sistema: 'fdv',
                  slug_subdominio: 'thathyany',
                  empresa_nome: 'Thathyany',
                  email: 'joao@thathyany.macuxifdv.com.br',
                  nome: 'João',
                  senha_hash_argon2id: '$argon2id$v=19$m=65536,t=3,p=4$salt$hash',
                  sistemas_ativos: ['fdv'],
                  ativa: true,
                },
              },
            ],
            rowCount: 1,
          }),
        } as never),
    };

    registrarRotasIdentidadesHubFdv(app, { banco: bancoFalso, segredoHmac: SEGREDO });
    await app.ready();

    const rSemAssinatura = await app.inject({
      method: 'POST',
      url: '/integracao/v1/identidades/consultar',
      payload: { email: 'joao@thathyany.macuxifdv.com.br' },
    });
    expect(rSemAssinatura.statusCode).toBe(401);

    const { corpoUtf8, cabecalhos } = assinarRequisicaoIdentidadeHmac({
      segredo: SEGREDO,
      corpo: { email: 'joao@thathyany.macuxifdv.com.br' },
    });
    const rValido = await app.inject({
      method: 'POST',
      url: '/integracao/v1/identidades/consultar',
      headers: { ...cabecalhos },
      payload: corpoUtf8,
    });
    expect(rValido.statusCode).toBe(200);
    expect(rValido.json()).toMatchObject({
      encontrada: true,
      sistema: 'fdv',
      slug_subdominio: 'thathyany',
    });

    await app.close();
  });

  it('cliente HTTP HMAC assina e consulta o ERP corretamente', async () => {
    const cliente = criarClienteIdentidadesErpHttp({
      baseUrl: 'https://erp.exemplo.invalid',
      segredo: SEGREDO,
      fetchFn: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        expect(headers['x-macuxi-identidade-assinatura']).toMatch(/^[0-9a-f]{64}$/);
        return new Response(
          JSON.stringify({ encontrada: true, sistema: 'erp', nome: 'Maria', email: 'maria@alfa.macuxifdv.com.br' }),
          { status: 200 },
        );
      },
    });
    const res = await cliente.consultarPorEmail('maria@alfa.macuxifdv.com.br');
    expect(res.encontrada).toBe(true);
    expect(res.nome).toBe('Maria');
  });
});
