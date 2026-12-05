import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api-proxy/portal/integracao/guia-conector.pdf/route';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api-proxy/portal/integracao/guia-conector.pdf', () => {
  it('recusa sem cabeçalho Authorization (401)', async () => {
    const req = new NextRequest('http://localhost:3100/api-proxy/portal/integracao/guia-conector.pdf');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('consulta POST /integracao/conector/download e embute o link real clicável no PDF', async () => {
    const url = 'https://downloads.macuxifdv.com.br/conector/macuxi-conector-1.4.2.exe?sig=ok';
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          url,
          expira_em: '2026-12-05T16:00:00.000Z',
          versao: '1.4.2',
          arquivo: 'macuxi-conector-1.4.2.exe',
          tamanho_bytes: 12 * 1024 * 1024,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const req = new NextRequest(
      'http://localhost:3100/api-proxy/portal/integracao/guia-conector.pdf?fuso=America/Manaus',
      { headers: { authorization: 'Bearer tok-123', 'x-macuxi-tenant': 't-1' } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toContain('macuxi-guia-conector-v1.pdf');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const texto = Buffer.from(await res.arrayBuffer()).toString('latin1');
    expect(texto.startsWith('%PDF-1.4\n')).toBe(true);
    expect(texto).toContain('/Subtype /Link');
    expect(texto).toContain(`/URI (${url})`);
    expect(texto).toContain('macuxi-conector-1.4.2.exe');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/integracao\/conector\/download$/),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer tok-123', 'x-macuxi-tenant': 't-1' }),
      }),
    );
  });

  it('quando não há pacote publicado (404/503), devolve o PDF do guia sem o link presign', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ codigo: 'CONECTOR_SEM_PACOTE', mensagem: 'Ainda não publicado.' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const req = new NextRequest('http://localhost:3100/api-proxy/portal/integracao/guia-conector.pdf', {
      headers: { authorization: 'Bearer tok-123', 'x-macuxi-tenant': 't-1' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const texto = Buffer.from(await res.arrayBuffer()).toString('latin1');
    expect(texto.startsWith('%PDF-1.4\n')).toBe(true);
    expect(texto).toContain('Instale o Conector no servidor do ERP');
    expect(texto).not.toContain('/Subtype /Link');
  });

  it('repassa 429 da API de download sem mascarar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ codigo: 'MUITAS_TENTATIVAS', mensagem: 'Espere um minuto.' }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const req = new NextRequest('http://localhost:3100/api-proxy/portal/integracao/guia-conector.pdf', {
      headers: { authorization: 'Bearer tok-123', 'x-macuxi-tenant': 't-1' },
    });
    const res = await GET(req);
    expect(res.status).toBe(429);
  });
});
