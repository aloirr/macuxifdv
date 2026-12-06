/**
 * T-0241 — Compressão HTTP GZIP / Brotli ponta a ponta nas rotas `/integracao/v1/*` com trava anti-zip-bomb
 * estrita de 8 MiB (`8 * 1024 * 1024` bytes) APÓS descompressão.
 */
import { Readable } from 'node:stream';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { manifest as integracao } from '@macuxi/integracao/manifest';
import { AUD_JWT_COMPAT_MAXPEDIDO, definirApiConector, definirModuloApi, TYP_JWT_COMPAT_MAXPEDIDO, type ApiConector, type ModuloApi } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app';
import { descomprimirStreamComTeto, negociarEncodingResposta, TETO_DESCOMPRESSAO_BYTES, TETO_DESCOMPRESSAO_COMPAT_BYTES } from '../src/compressao';
import { modulosDeTeste } from './apoio';

const TENANT_A = '0a000000-0000-4000-8000-0000000000a1';
const CHAVE_A = 'chave-a-0123456789abcdef';
const CONECTOR_ID = 'erp-alfa';

const conectorApi: ApiConector = definirApiConector<{ id: string; identificador: string }>({
  async autenticar(e) {
    if (e.cabecalhos.authorization !== `Bearer ${CHAVE_A}` || e.cabecalhos['x-macuxi-conector-id'] !== CONECTOR_ID) {
      return { ok: false, status: 401, codigo: 'credencial_invalida', mensagem: 'Credencial inválida.' };
    }
    return { ok: true, tenantId: TENANT_A, conector: { id: '0f000000-0000-4000-8000-0000000000a1', identificador: CONECTOR_ID } };
  },
  rotas: [
    {
      id: 'enviar_lote',
      metodo: 'POST',
      caminho: '/lotes',
      status: 202,
      limiteCorpoBytes: TETO_DESCOMPRESSAO_BYTES,
      maxElementosCorpo: 1_000_000,
      corpo: z.object({ entidade: z.string(), registros: z.array(z.record(z.unknown())) }),
      executar: async (ctx) => ({
        aceito: true,
        entidade: ctx.corpo.entidade,
        quantidade: ctx.corpo.registros.length,
        bytes_descomprimidos: ctx.bytesCorpo,
        observacao: 'resposta suficientemente longa para acionar a compressao HTTP de saida '.repeat(8),
      }),
    },
    {
      id: 'listar_grande',
      metodo: 'GET',
      caminho: '/grande',
      executar: async () => ({
        itens: Array.from({ length: 40 }, (_, i) => ({ external_id: `CLI-${i}`, razao_social: `Empresa Demonstracao ${i} Ltda` })),
      }),
    },
  ],
});

function appDeTeste() {
  const moduloIntegracao: ModuloApi = definirModuloApi({
    manifesto: integracao,
    rotas: [],
    conector: conectorApi,
  });
  return createApp({
    modulos: [...modulosDeTeste().filter((m) => m.manifesto.id !== 'integracao'), moduloIntegracao],
    licencasTenant: async () => ({ ativosNoTenant: ['core', 'integracao'], parametros: {}, fuso: 'America/Manaus' }),
  });
}

const HEADERS_AUTH = {
  authorization: `Bearer ${CHAVE_A}`,
  'x-macuxi-conector-id': CONECTOR_ID,
};

describe('T-0241: negociação de Accept-Encoding (RFC 9110)', () => {
  it('prefere br sobre gzip em empate, respeita pesos q e q=0', () => {
    expect(negociarEncodingResposta('gzip, br')).toBe('br');
    expect(negociarEncodingResposta('gzip;q=1.0, br;q=0.5')).toBe('gzip');
    expect(negociarEncodingResposta('br;q=0, gzip')).toBe('gzip');
    expect(negociarEncodingResposta('gzip;q=0, br;q=0')).toBeNull();
    expect(negociarEncodingResposta('identity')).toBeNull();
    expect(negociarEncodingResposta(undefined)).toBeNull();
  });
});

describe('T-0241: compressão GZIP / Brotli ponta a ponta + anti-zip-bomb (8 MiB pós-descompressão)', () => {
  it('aceita POST /integracao/v1/lotes com Content-Encoding: gzip e registra bytes descomprimidos', async () => {
    const app = appDeTeste();
    const json = JSON.stringify({ entidade: 'cliente', registros: [{ external_id: 'C-1', razao_social: 'Alfa Ltda' }] });
    const comprimido = gzipSync(Buffer.from(json, 'utf8'));

    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'gzip' },
      payload: comprimido,
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({
      aceito: true,
      entidade: 'cliente',
      quantidade: 1,
      bytes_descomprimidos: Buffer.byteLength(json, 'utf8'),
    });
    await app.close();
  });

  it('aceita POST /integracao/v1/lotes com Content-Encoding: br', async () => {
    const app = appDeTeste();
    const json = JSON.stringify({ entidade: 'produto', registros: [{ external_id: 'P-1', nome: 'Filtro' }] });
    const comprimido = brotliCompressSync(Buffer.from(json, 'utf8'));

    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'br' },
      payload: comprimido,
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({
      aceito: true,
      entidade: 'produto',
      quantidade: 1,
      bytes_descomprimidos: Buffer.byteLength(json, 'utf8'),
    });
    await app.close();
  });

  it('anti-zip-bomb GZIP: payload comprimido pequeno (< 20 KiB) que expande acima de 8 MiB retorna 413 sem estourar memória', async () => {
    const app = appDeTeste();
    const grande = Buffer.concat([
      Buffer.from('{"entidade":"cliente","registros":[{"d":"'),
      Buffer.alloc(TETO_DESCOMPRESSAO_BYTES + 256 * 1024, 0x61), // 8.25 MiB descomprimido
      Buffer.from('"}]}'),
    ]);
    const bombaGzip = gzipSync(grande, { level: 9 });
    expect(bombaGzip.length).toBeLessThan(32 * 1024);

    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'gzip' },
      payload: bombaGzip,
    });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ codigo: 'corpo_grande' });
    await app.close();
  });

  it('anti-zip-bomb Brotli: payload comprimido minúsculo que expande acima de 8 MiB retorna 413', async () => {
    const app = appDeTeste();
    const grande = Buffer.concat([
      Buffer.from('{"entidade":"cliente","registros":[{"d":"'),
      Buffer.alloc(TETO_DESCOMPRESSAO_BYTES + 128 * 1024, 0x62), // 8.125 MiB descomprimido
      Buffer.from('"}]}'),
    ]);
    const bombaBr = brotliCompressSync(grande);
    expect(bombaBr.length).toBeLessThan(4 * 1024);

    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'br' },
      payload: bombaBr,
    });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ codigo: 'corpo_grande' });
    await app.close();
  });

  it('retorna 400 para gzip corrompido e 415 para Content-Encoding não suportado', async () => {
    const app = appDeTeste();
    const res400 = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'gzip' },
      payload: Buffer.from('nao-eh-gzip-valido'),
    });
    expect(res400.statusCode).toBe(400);
    expect(res400.json()).toMatchObject({ codigo: 'requisicao_invalida' });

    const res415 = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { ...HEADERS_AUTH, 'content-type': 'application/json', 'content-encoding': 'deflate' },
      payload: Buffer.from('{}'),
    });
    expect(res415.statusCode).toBe(415);
    expect(res415.json()).toMatchObject({ codigo: 'encoding_nao_suportado' });
    await app.close();
  });

  it('comprime resposta com br ou gzip conforme Accept-Encoding e envia Vary: Accept-Encoding', async () => {
    const app = appDeTeste();

    const resBr = await app.inject({
      method: 'GET',
      url: '/integracao/v1/grande',
      headers: { ...HEADERS_AUTH, 'accept-encoding': 'gzip, br' },
    });
    expect(resBr.statusCode).toBe(200);
    expect(resBr.headers['content-encoding']).toBe('br');
    expect(String(resBr.headers.vary)).toContain('Accept-Encoding');
    const jsonBr = JSON.parse(brotliDecompressSync(resBr.rawPayload).toString('utf8')) as { itens: unknown[] };
    expect(jsonBr.itens).toHaveLength(40);

    const resGzip = await app.inject({
      method: 'GET',
      url: '/integracao/v1/grande',
      headers: { ...HEADERS_AUTH, 'accept-encoding': 'gzip' },
    });
    expect(resGzip.statusCode).toBe(200);
    expect(resGzip.headers['content-encoding']).toBe('gzip');
    expect(String(resGzip.headers.vary)).toContain('Accept-Encoding');
    const jsonGzip = JSON.parse(gunzipSync(resGzip.rawPayload).toString('utf8')) as { itens: unknown[] };
    expect(jsonGzip.itens).toHaveLength(40);

    const resPlain = await app.inject({
      method: 'GET',
      url: '/integracao/v1/grande',
      headers: { ...HEADERS_AUTH, 'accept-encoding': 'identity' },
    });
    expect(resPlain.statusCode).toBe(200);
    expect(resPlain.headers['content-encoding']).toBeUndefined();
    expect((resPlain.json() as { itens: unknown[] }).itens).toHaveLength(40);

    await app.close();
  });

  it('RN-INT-37 (ADR 0092): descomprimirStreamComTeto suporta teto de 10 MiB para compatibilidade e rejeita 10 MiB + 1 byte com 413', async () => {
    const ok10Mb = gzipSync(Buffer.alloc(TETO_DESCOMPRESSAO_COMPAT_BYTES, 0x41));
    const bufOk = await descomprimirStreamComTeto(Readable.from([ok10Mb]), 'gzip', TETO_DESCOMPRESSAO_COMPAT_BYTES, {
      tetoMaximoBytes: TETO_DESCOMPRESSAO_COMPAT_BYTES,
      timeoutMs: 5_000,
    });
    expect(bufOk.length).toBe(TETO_DESCOMPRESSAO_COMPAT_BYTES);

    const bomba10MbMais1 = gzipSync(Buffer.alloc(TETO_DESCOMPRESSAO_COMPAT_BYTES + 1, 0x41));
    await expect(
      descomprimirStreamComTeto(Readable.from([bomba10MbMais1]), 'gzip', TETO_DESCOMPRESSAO_COMPAT_BYTES, {
        tetoMaximoBytes: TETO_DESCOMPRESSAO_COMPAT_BYTES,
        timeoutMs: 5_000,
      }),
    ).rejects.toMatchObject({ statusCode: 413, codigo: 'corpo_grande' });
  });

  it('RN-INT-37 (ADR 0092): descomprimirStreamComTeto aborta com 408 quando excede timeoutMs', async () => {
    const lento = new Readable({ read() {} });
    await expect(
      descomprimirStreamComTeto(lento, 'gzip', 1024, { timeoutMs: 30 }),
    ).rejects.toMatchObject({ statusCode: 408, codigo: 'tempo_esgotado' });
  });

  it('RN-INT-36 (ADR 0092): token JWT do Modo 3 (compat_jwt / aud macuxi-compat-maxpedido) é sempre rejeitado em rotas de usuário (401)', async () => {
    let autenticadorChamado = false;
    const app = createApp({
      modulos: modulosDeTeste(),
      autenticar: async () => {
        autenticadorChamado = true;
        return { id: '00000000-0000-4000-8000-000000000001', tenant_id: TENANT_A, perfil: 'admin' };
      },
    });
    const b64 = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const jwtCompat = `${b64({ alg: 'HS256', typ: TYP_JWT_COMPAT_MAXPEDIDO })}.${b64({ aud: AUD_JWT_COMPAT_MAXPEDIDO, typ: TYP_JWT_COMPAT_MAXPEDIDO })}.assinatura`;
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me/modulos',
      headers: { authorization: `Bearer ${jwtCompat}` },
    });
    expect(res.statusCode).toBe(401);
    expect(autenticadorChamado).toBe(false);
    await app.close();
  });
});
