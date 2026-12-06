/**
 * T-0241 — Valida que o ClienteHub do Conector envia lotes compactados com Content-Encoding: gzip
 * e solicita respostas comprimidas com Accept-Encoding: gzip, br.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ClienteHub } from '../src/hub/cliente';

describe('T-0241: compressão HTTP GZIP/Brotli no ClienteHub do Conector', () => {
  it('envia POST /lotes com Content-Encoding: gzip, corpo gzip válido e Accept-Encoding: gzip, br', async () => {
    let headersRecebidos: Record<string, string> = {};
    let corpoRecebido: Uint8Array | undefined;
    const envelopeJson = JSON.stringify({
      versao_contrato: 'v1',
      entidade: 'cliente',
      modo: 'delta',
      registros: [{ external_id: 'C-1', razao_social: 'Cliente Teste', alterado_em: '2026-12-06T00:00:00Z' }],
    });

    const cliente = new ClienteHub({
      url: 'https://api.macuxifdv.com.br',
      conectorId: 'erp-matriz',
      token: async () => 'mxc_chave_teste_012345678901234567890123456',
      fetch: (async (_url, init) => {
        headersRecebidos = Object.fromEntries(
          Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
        );
        corpoRecebido = init?.body as Uint8Array;
        const respostaJson = JSON.stringify({
          lote_id: '0a000000-0000-4000-8000-000000000001',
          status: 'recebido',
          entidade: 'cliente',
          modo: 'delta',
          recebidos: 1,
          consulta: '/integracao/v1/lotes/0a000000-0000-4000-8000-000000000001',
        });
        return new Response(respostaJson, { status: 202, headers: { 'content-type': 'application/json' } });
      }) as typeof fetch,
    });

    const resp = await cliente.enviarLote(envelopeJson, 'chave-idem-0123456789');
    expect(resp.tipo).toBe('aceito');
    expect(headersRecebidos['content-encoding']).toBe('gzip');
    expect(headersRecebidos['accept-encoding']).toBe('gzip, br');
    expect(corpoRecebido).toBeInstanceOf(Uint8Array);
    expect(gunzipSync(Buffer.from(corpoRecebido!)).toString('utf8')).toBe(envelopeJson);
    // garante que o buffer enviado é realmente menor ou igual ao gzip padrão
    expect(corpoRecebido!.byteLength).toBe(gzipSync(Buffer.from(envelopeJson, 'utf8')).byteLength);
  });
});
