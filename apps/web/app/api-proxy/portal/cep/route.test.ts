import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { CODIGOS_CEP, ERRO_CEP_INVALIDO } from '@macuxi/core/contracts';

import { MENSAGEM_CEP_INDISPONIVEL, MENSAGEM_CEP_NAO_ENCONTRADO } from '@/lib/portal-cep';
import { responderConsultaCepPortal } from './route';

function req(cep: string, auth: string | null = 'Bearer token-portal-valido'): NextRequest {
  const headers = new Headers();
  if (auth) headers.set('authorization', auth);
  return new NextRequest(`https://fdv.macuxifdv.com.br/api-proxy/portal/cep?cep=${encodeURIComponent(cep)}`, {
    method: 'GET',
    headers,
  });
}

describe('GET /api-proxy/portal/cep (T-0236)', () => {
  it('rejeita com 401 quando não há cabeçalho Authorization Bearer', async () => {
    const fetcher = vi.fn();
    const semAuth = await responderConsultaCepPortal(req('69053000', null), fetcher as unknown as typeof fetch);
    expect(semAuth.status).toBe(401);
    expect(await semAuth.json()).toEqual({ codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão ausente.' });
    expect(fetcher).not.toHaveBeenCalled();

    const invalido = await responderConsultaCepPortal(req('69053000', 'Basic abc'), fetcher as unknown as typeof fetch);
    expect(invalido.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejeita com 401 sem consultar CEP externo quando a API recusa o token (401/403)', async () => {
    for (const status of [401, 403]) {
      const fetcher = vi.fn(async () => new Response(JSON.stringify({ codigo: 'NAO_AUTENTICADO' }), { status }));
      const res = await responderConsultaCepPortal(req('69053000'), fetcher as unknown as typeof fetch);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão inválida ou expirada.' });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(String((fetcher.mock.calls[0] as unknown[])[0])).toContain('/plataforma/sessao');
    }
  });

  it('retorna 422 quando o CEP não tem 8 dígitos', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ tipo: 'super_admin' }), { status: 200 }));
    const res = await responderConsultaCepPortal(req('6905'), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ codigo: CODIGOS_CEP.invalido, mensagem: ERRO_CEP_INVALIDO });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String((fetcher.mock.calls[0] as unknown[])[0])).toContain('/plataforma/sessao');
  });

  it('retorna 200 com dados normalizados da BrasilAPI quando ela responde', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/plataforma/sessao')) {
        return new Response(JSON.stringify({ tipo: 'super_admin' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          street: 'Avenida Constantino Nery',
          neighborhood: 'Chapada',
          city: 'Manaus',
          state: 'am',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const res = await responderConsultaCepPortal(req('69053-000'), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      logradouro: 'Avenida Constantino Nery',
      bairro: 'Chapada',
      cidade: 'Manaus',
      uf: 'AM',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String((fetcher.mock.calls[0] as unknown[])[0])).toContain('/plataforma/sessao');
    expect(String((fetcher.mock.calls[1] as unknown[])[0])).toBe('https://brasilapi.com.br/api/cep/v1/69053000');
  });

  it('faz fallback automático para ViaCEP quando BrasilAPI falha ou não encontra', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/plataforma/sessao')) return new Response(JSON.stringify({ tipo: 'super_admin' }), { status: 200 });
      if (url.includes('brasilapi')) throw new Error('timeout');
      return new Response(
        JSON.stringify({
          logradouro: 'Avenida Eduardo Ribeiro',
          bairro: 'Centro',
          localidade: 'Manaus',
          uf: 'AM',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const res = await responderConsultaCepPortal(req('69010001'), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      logradouro: 'Avenida Eduardo Ribeiro',
      bairro: 'Centro',
      cidade: 'Manaus',
      uf: 'AM',
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(String((fetcher.mock.calls[2] as unknown[])[0])).toBe('https://viacep.com.br/ws/69010001/json/');
  });

  it('retorna 404 quando BrasilAPI dá 404 e ViaCEP devolve { erro: true }', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/plataforma/sessao')) return new Response(JSON.stringify({ tipo: 'super_admin' }), { status: 200 });
      if (url.includes('brasilapi')) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ erro: true }), { status: 200 });
    });
    const res = await responderConsultaCepPortal(req('00000000'), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      codigo: CODIGOS_CEP.naoEncontrado,
      mensagem: MENSAGEM_CEP_NAO_ENCONTRADO,
    });
  });

  it('retorna 503 quando BrasilAPI e ViaCEP estão indisponíveis', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('/plataforma/sessao')) return new Response(JSON.stringify({ tipo: 'super_admin' }), { status: 200 });
      return new Response('erro interno', { status: 502 });
    });
    const res = await responderConsultaCepPortal(req('69053000'), fetcher as unknown as typeof fetch);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      codigo: CODIGOS_CEP.indisponivel,
      mensagem: MENSAGEM_CEP_INDISPONIVEL,
    });
  });
});
