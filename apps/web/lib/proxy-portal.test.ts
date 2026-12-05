/**
 * T-0091 §9 e ADR 0071 (v1.0.33): o `proxy.ts` de verdade nos três hosts (o mapa dos hosts está em `lib/portal.ts`). A CSP com
 * nonce vai no cabeçalho da resposta e no da requisição, de onde o Next lê o nonce. O caminho same-origin do OpenAPI do Hub não
 * passa pelo proxy (o rewrite do `next.config.ts` é que vale).
 */
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import nextConfig, { PROXY_GUIA_CONECTOR_PDF_HUB, PROXY_GUIA_PDF_HUB, PROXY_OPENAPI_HUB } from '../next.config';
import { config as configDoProxy, proxy } from '../proxy';
import { caminhoDeRetornoSeguro } from './portal-sessao';

const CONFIG = 'config.macuxifdv.com.br';
const BKO = 'bko.macuxifdv.com.br';
const FDV = 'fdv.macuxifdv.com.br';

/** Requisição como chega do túnel: `Host: bko:3100` e o host público no `x-forwarded-host`. */
function pedido(host: string, caminho: string): NextRequest {
  return new NextRequest(`http://bko:3100${caminho}`, { headers: { host: 'bko:3100', 'x-forwarded-host': host } });
}

/** Caminho para onde o proxy reescreveu (`x-middleware-rewrite`), ou `null` se seguiu sem reescrever. */
function reescritoPara(r: Response): string | null {
  const u = r.headers.get('x-middleware-rewrite');
  return u ? new URL(u).pathname : null;
}

/** CSP repassada à renderização (o Next põe os cabeçalhos da requisição alterados em `x-middleware-request-*`). */
const cspDaRequisicao = (r: Response) => r.headers.get('x-middleware-request-content-security-policy');

function confereCabecalhosDoPortal(r: Response, rotulo: string) {
  expect(r.headers.get('x-robots-tag'), rotulo).toBe('noindex, nofollow');
  expect(r.headers.get('cache-control'), rotulo).toBe('no-store');
  const csp = r.headers.get('content-security-policy') ?? '';
  expect(csp, rotulo).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{16,}'/);
  expect(csp, rotulo).toContain("frame-ancestors 'none'");
  expect(cspDaRequisicao(r), rotulo).toBe(csp);
}

describe('redirecionamentos e cabeçalhos da entrada única', () => {
  it('redireciona os dois hosts antigos para a origem exata, mantendo os favoritos', () => {
    for (const [host, caminho, destino] of [
      [CONFIG, '/', '/config/empresas'], [CONFIG, '/empresas/abc?aba=x', '/config/empresas/abc?aba=x'],
      [BKO, '/', '/bko'], [BKO, '/config/empresas', '/config/empresas'], [CONFIG, '/entrar', '/login'],
      [BKO, '/login', '/login'], [CONFIG, '/termos', '/termos'], [BKO, '/privacidade', '/privacidade'],
    ] as const) {
      const r = proxy(pedido(host, caminho));
      expect(r.status).toBe(308);
      expect(r.headers.get('location')).toBe('https://' + FDV + destino);
    }
    for (const host of ['config.localhost', 'bko.localhost']) expect(proxy(pedido(host, '/login')).headers.get('location')).toBe('http://fdv.localhost:3100/login');
    expect(proxy(pedido('config.fora.test', '/login')).headers.get('location')).toBeNull();
  });
  it('a antiga entrada leva só o retorno interno validado ao login', () => {
    const acesso = (busca: string) => proxy(pedido(FDV, '/config/entrar?' + busca));
    expect(acesso('next=%2Fconfig%2Fempresas&email=descartar').headers.get('location')).toBe('https://' + FDV + '/login?next=%2Fconfig%2Fempresas');
    for (const next of ['https://fora.test', '//fora.test', '/login']) {
      const r = acesso(new URLSearchParams({ next }).toString());
      expect(r.status).toBe(308);
      expect(r.headers.get('location')).toBe('https://' + FDV + '/login');
    }
  });
  it('usa um nonce novo no login e no portal, na requisição e na resposta', () => {
    for (const caminho of ['/login', '/config', '/config/empresas/abc']) {
      const r = proxy(pedido(FDV, caminho));
      expect(r.status).toBe(200);
      expect(reescritoPara(r)).toBeNull();
      confereCabecalhosDoPortal(r, caminho);
      expect(cspDaRequisicao(proxy(pedido(FDV, caminho)))).not.toBe(cspDaRequisicao(r));
    }
  });
  it('mantém a raiz do host atual e o BKO', () => {
    for (const host of [FDV, 'fdv.localhost', 'localhost', '127.0.0.1']) {
      const r = proxy(pedido(host, '/'));
      expect(r.status).toBe(307);
      const origem = host === FDV ? 'https://' + FDV : host === 'fdv.localhost' ? 'http://fdv.localhost:3100' : 'http://bko:3100';
      expect(r.headers.get('location')).toBe(origem + '/bko');
      for (const c of ['/bko', '/catalogo/marcas']) {
        const pagina = proxy(pedido(host, c));
        expect(pagina.status).toBe(200);
        expect(pagina.headers.get('location')).toBeNull();
        expect(pagina.headers.get('content-security-policy')).toBeNull();
      }
    }
  });
  it('protege o token de convite no redirecionamento e na resposta final', () => {
    for (const host of [CONFIG, BKO, FDV]) {
      const r = proxy(pedido(host, '/convite/abc'));
      expect(r.headers.get('location')).toBe(host === FDV ? null : 'https://' + FDV + '/convite/abc');
      expect(r.headers.get('referrer-policy')).toBe('no-referrer');
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(r.headers.get('content-security-policy')).toBeNull();
    }
  });
});

describe('Hub e retorno depois do login', () => {
  it('openapi.json e guia.pdf do Hub: o proxy não reescreve (o 1º matcher, o das páginas, exclui api-proxy) e o rewrite do next.config leva à API', async () => {
    const matcher = new RegExp(`^${configDoProxy.matcher[0]}$`);
    expect(matcher.test('/entrar')).toBe(true);
    expect(matcher.test('/config/entrar')).toBe(true);
    const rewrites = await (nextConfig.rewrites as () => Promise<{ source: string; destination: string }[]>)();
    for (const caminho of [PROXY_OPENAPI_HUB, PROXY_GUIA_PDF_HUB, PROXY_GUIA_CONECTOR_PDF_HUB]) {
      expect(matcher.test(caminho)).toBe(false);
      for (const host of [CONFIG, FDV]) {
        expect(proxy(pedido(host, caminho)).headers.get('location')).toBeNull();
        expect(reescritoPara(proxy(pedido(host, caminho)))).toBeNull();
      }
      // a regra não depende de host (sem `has`)
      const doc = rewrites.find((r) => r.source === caminho) as { has?: unknown } | undefined;
      expect(doc).toBeDefined();
      expect(doc?.has).toBeUndefined();
    }
  });
  it('retorno depois do login: os caminhos da lista branca abrem páginas do portal nos dois hosts', () => {
    const aceitos = ['/config/empresas', '/config/empresas/nova', '/config/empresas/0b6f2a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b#integracao'];
    for (const c of aceitos) {
      expect(caminhoDeRetornoSeguro(c)).toBe(c);
      const semAba = c.split('#')[0] ?? c;
      expect(proxy(pedido(CONFIG, semAba)).headers.get('location')).toBe('https://' + FDV + semAba);
      expect(proxy(pedido(FDV, semAba)).status, `fdv.${semAba}`).toBe(200);
    }
    // endereço reescrito de um favorito antigo do config. (`/empresas/...`) volta com o prefixo
    expect(caminhoDeRetornoSeguro('/empresas/abc#integracao')).toBe('/config/empresas/abc#integracao');
    expect(proxy(pedido(CONFIG, '/empresas/abc')).headers.get('location')).toBe('https://' + FDV + '/config/empresas/abc');
    // a lista continua só de caminhos internos, qualquer que seja o host
    for (const ruim of ['https://fdv.macuxifdv.com.br/config/empresas', '//config.macuxifdv.com.br/empresas', '//bko.macuxifdv.com.br', '/config/config/empresas', '/bko']) {
      expect(caminhoDeRetornoSeguro(ruim)).toBeNull();
    }
  });
});

describe('T-0220: páginas legais públicas em todo host', () => {
  it('/termos e /privacidade seguem sem login, sem reescrita, sem redirecionamento e sem os cabeçalhos do portal', () => {
    for (const host of [FDV, 'localhost']) {
      for (const caminho of ['/termos', '/privacidade', '/termos/']) {
        const r = proxy(pedido(host, caminho));
        const rotulo = `${host}${caminho}`;
        expect(r.status, rotulo).toBe(200);
        expect(r.headers.get('location'), rotulo).toBeNull();
        expect(reescritoPara(r), rotulo).toBeNull();
        expect(r.headers.get('content-security-policy'), rotulo).toBeNull();
        expect(r.headers.get('x-robots-tag'), rotulo).toBeNull();
        expect(r.headers.get('cache-control'), rotulo).toBeNull();
      }
    }
  });
});
