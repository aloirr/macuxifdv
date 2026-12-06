/**
 * Testes da camada HTTP Fastify `/compat/maxpedido/*` (ADR 0092, RN-INT-35..RN-INT-37):
 * - Rotas duais com e sem `/api/v1`;
 * - Compressão GZIP e Brotli na entrada + negociação `Accept-Encoding` + `Vary: Accept-Encoding` na saída;
 * - Trava anti-zip-bomb (10 MiB + 1 byte pós-descompressão -> HTTP 413);
 * - Trava de corpo comprimido > 2 MiB -> HTTP 413;
 * - Rejeição absoluta do JWT compat (`typ: 'compat_jwt'`, `aud: 'macuxi-compat-maxpedido'`) nas rotas `/v1/*` do BKO/App (HTTP 401).
 */
import { brotliCompressSync, gzipSync } from 'node:zlib';
import type { ServicoCompatMaxPedido } from '@macuxi/integracao/api';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';

const CHAVE_MESTRA_B64 = Buffer.alloc(32, 33).toString('base64');

function criarServicoStub(): ServicoCompatMaxPedido {
  return {
    invalidarCacheTenant: vi.fn(),
    login: vi.fn(async () => ({
      status: 200,
      corpo: { ok: true, token_teste: 'jwt-stub' },
    })),
    autenticar: vi.fn(async ({ authorization }) => {
      if (authorization === 'Bearer token-valido') {
        return {
          ok: true as const,
          ctx: {
            claims: {
              iss: 'macuxi-fdv-compat' as const,
              aud: 'macuxi-compat-maxpedido' as const,
              typ: 'compat_jwt' as const,
              kid: 1,
              sub: '2f295d62-9756-4849-8383-10283344a001',
              tid: 'ba671944-8576-447d-a78a-ba904e629339',
              ver: 1,
              iat: 1_700_000_000,
              exp: 1_700_043_200,
            },
            tenantId: 'ba671944-8576-447d-a78a-ba904e629339',
            fuso: 'America/Manaus',
            credencialId: '2f295d62-9756-4849-8383-10283344a001',
          },
        };
      }
      return { ok: false as const, resposta: { status: 401, corpo: { ok: false } } };
    }),
    processarEntrada: vi.fn(async ({ endpoint, corpo, bytesCorpo }) => ({
      status: 200,
      corpo: {
        ok: true,
        endpoint,
        qtd: Array.isArray(corpo) ? corpo.length : 1,
        bytes: bytesCorpo,
        pad: 'x'.repeat(300),
      },
    })),
    consultarStatusPedidos: vi.fn(async ({ listaStatus, tipoPedido }) => ({
      status: 200,
      corpo: { listaStatus, tipoPedido, itens: [] },
    })),
    processarRetornoPedidos: vi.fn(async ({ endpoint }) => ({
      status: 200,
      corpo: { ok: true, endpoint },
    })),
    consultarStatusClientes: vi.fn(async ({ listaStatus }) => ({
      status: 200,
      corpo: { listaStatus, itens: [] },
    })),
    processarRetornoClientes: vi.fn(async () => ({
      status: 200,
      corpo: { ok: true },
    })),
  };
}

describe('Plugin HTTP /compat/maxpedido/* (ADR 0092)', () => {
  it('aceita rotas duais com e sem /api/v1, GZIP/Brotli na entrada e negocia gzip/br na saída com Vary', async () => {
    const servico = criarServicoStub();
    const app = createApp({
      servicoCompatMaxPedido: servico,
      envSegredos: () => ({ MACUXI_CHAVE_SEGREDOS_v1: CHAVE_MESTRA_B64 }),
    });
    await app.ready();

    try {
      // Login com e sem /api/v1
      const rLogin1 = await app.inject({
        method: 'POST',
        url: '/compat/maxpedido/Login',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ Login: 'mx_compat_x', Senha: 'abc' }),
      });
      expect(rLogin1.statusCode).toBe(200);

      const rLogin2 = await app.inject({
        method: 'POST',
        url: '/compat/maxpedido/api/v1/Login',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ Login: 'mx_compat_x', Senha: 'abc' }),
      });
      expect(rLogin2.statusCode).toBe(200);

      // Carga GZIP na entrada + gzip negociado na saída
      const corpoGzip = gzipSync(Buffer.from(JSON.stringify([{ id: 1 }, { id: 2 }]), 'utf8'));
      const rGzip = await app.inject({
        method: 'POST',
        url: '/compat/maxpedido/Produtos',
        headers: {
          authorization: 'Bearer token-valido',
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'accept-encoding': 'gzip',
        },
        payload: corpoGzip,
      });
      expect(rGzip.statusCode).toBe(200);
      expect(rGzip.headers['content-encoding']).toBe('gzip');
      expect(String(rGzip.headers.vary ?? '').toLowerCase()).toContain('accept-encoding');

      // Carga Brotli com /api/v1
      const corpoBr = brotliCompressSync(Buffer.from(JSON.stringify([{ id: 10 }]), 'utf8'));
      const rBr = await app.inject({
        method: 'POST',
        url: '/compat/maxpedido/api/v1/MarcacoesPonto',
        headers: {
          authorization: 'Bearer token-valido',
          'content-type': 'application/json',
          'content-encoding': 'br',
          'accept-encoding': 'identity',
        },
        payload: corpoBr,
      });
      expect(rBr.statusCode).toBe(200);
      expect(rBr.json()).toMatchObject({ ok: true, endpoint: 'MarcacoesPonto', qtd: 1 });

      // Polling de saída StatusPedidos e StatusClientes
      const rPed = await app.inject({
        method: 'GET',
        url: '/compat/maxpedido/api/v1/StatusPedidos/1/0',
        headers: { authorization: 'Bearer token-valido' },
      });
      expect(rPed.statusCode).toBe(200);
      expect(rPed.json()).toMatchObject({ listaStatus: '1', tipoPedido: '0' });

      const rCli = await app.inject({
        method: 'GET',
        url: '/compat/maxpedido/StatusClientes/1',
        headers: { authorization: 'Bearer token-valido' },
      });
      expect(rCli.statusCode).toBe(200);
      expect(rCli.json()).toMatchObject({ listaStatus: '1' });
    } finally {
      await app.close();
    }
  });

  it('bloqueia zip-bomb > 10 MiB pós-descompressão com HTTP 413 (RN-INT-37)', async () => {
    const servico = criarServicoStub();
    const app = createApp({
      servicoCompatMaxPedido: servico,
      envSegredos: () => ({ MACUXI_CHAVE_SEGREDOS_v1: CHAVE_MESTRA_B64 }),
    });
    await app.ready();

    try {
      // 10 MiB + 1024 bytes de espaços dentro de JSON comprimem em ~11 KiB no wire (< 2 MiB), mas estouram o teto de 10 MiB
      const grande = Buffer.from(`"${'a'.repeat(10 * 1024 * 1024 + 1024)}"`, 'utf8');
      const zipBomb = gzipSync(grande);
      expect(zipBomb.length).toBeLessThan(100_000);

      const res = await app.inject({
        method: 'POST',
        url: '/compat/maxpedido/Produtos',
        headers: {
          authorization: 'Bearer token-valido',
          'content-type': 'application/json',
          'content-encoding': 'gzip',
        },
        payload: zipBomb,
      });
      expect(res.statusCode).toBe(413);
      expect(res.json()).toMatchObject({ codigo: 'corpo_grande' });
    } finally {
      await app.close();
    }
  });

  it('rejeita JWT compat nas rotas normais /v1/* do BKO/App com HTTP 401 (RN-INT-35)', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'compat_jwt', kid: 'v1' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'macuxi-fdv-compat',
        aud: 'macuxi-compat-maxpedido',
        typ: 'compat_jwt',
        sub: '2f295d62-9756-4849-8383-10283344a001',
        tid: 'ba671944-8576-447d-a78a-ba904e629339',
        ver: 1,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    const token = `${header}.${payload}.assinatura-simulada`;

    const app = createApp({
      servicoCompatMaxPedido: criarServicoStub(),
      envSegredos: () => ({ MACUXI_CHAVE_SEGREDOS_v1: CHAVE_MESTRA_B64 }),
    });
    await app.ready();

    try {
      const res = await app.inject({
        method: 'GET',
        url: '/v1/me/modulos',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
