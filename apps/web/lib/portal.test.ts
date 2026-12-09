/** Endereços do web (T-0086, T-0087; ADR 0071, v1.0.33): as regras de `lib/portal.ts` (o mapa dos hosts está lá). */
import { describe, expect, it } from 'vitest';

import {
  caminhoCanonico,
  caminhoInternoBiblioteca,
  ehCaminhoDoPortal,
  exigeCspDoPortal,
  ehPaginaLegal,
  ENTRADA_DO_PORTAL,
  hostDaRequisicao,
  noPortal,
  politicaDoPortal,
  tipoDoHost,
} from './portal';

const CONFIG = ['config.macuxifdv.com.br', 'config.localhost'];
const BKO = ['bko.macuxifdv.com.br', 'bko.localhost'];
const BIBLIOTECA = ['biblioteca.macuxifdv.com.br', 'biblioteca.localhost'];
/** `fdv.` e todo host que não é antigo: portal por caminho. */
const CAMINHO = ['fdv.macuxifdv.com.br', 'fdv.localhost', 'localhost', '127.0.0.1', 'bko', 'abc.trycloudflare.com', null];

describe('host da requisição', () => {
  it('lê o host: x-forwarded-host primeiro, sem porta, minúsculo', () => {
    expect(hostDaRequisicao('bko:3100', 'Config.MacuxiFDV.com.br')).toBe('config.macuxifdv.com.br');
    expect(hostDaRequisicao('fdv.macuxifdv.com.br', null)).toBe('fdv.macuxifdv.com.br');
    expect(hostDaRequisicao('fdv.localhost:3311', '')).toBe('fdv.localhost');
    expect(hostDaRequisicao('x', 'FDV.macuxifdv.com.br, bko:3100')).toBe('fdv.macuxifdv.com.br');
    expect(hostDaRequisicao(null, null)).toBeNull();
  });
  it('tipo do host: config., bko., biblioteca. e caminho', () => {
    for (const h of CONFIG) expect(tipoDoHost(h), h).toBe('portal');
    for (const h of BKO) expect(tipoDoHost(h), h).toBe('bko');
    for (const h of BIBLIOTECA) expect(tipoDoHost(h), h).toBe('biblioteca');
    for (const h of CAMINHO) expect(tipoDoHost(h), String(h)).toBe('caminho');
  });
  it('caminhoInternoBiblioteca mapeia raiz, entrar e ativos públicos mantendo URL limpa', () => {
    expect(caminhoInternoBiblioteca('/')).toBe('/biblioteca');
    expect(caminhoInternoBiblioteca('/entrar')).toBe('/biblioteca/entrar');
    expect(caminhoInternoBiblioteca('/login')).toBe('/biblioteca/entrar');
    expect(caminhoInternoBiblioteca('/suporte')).toBe('/suporte');
    expect(caminhoInternoBiblioteca('/marca/macuxi-logo-negativo-grafite.svg')).toBe('/marca/macuxi-logo-negativo-grafite.svg');
  });
  it('lista explícita, sem curinga: parecidos e os hosts da demo (ADR 0051) não são hosts antigos', () => {
    for (const h of ['config-demo.macuxifdv.com.br', 'configx.macuxifdv.com.br', 'meuconfig.macuxifdv.com.br', 'bko-demo.macuxifdv.com.br', 'bkox.macuxifdv.com.br', 'config.', 'bko.']) {
      expect(tipoDoHost(h), h).toBe('caminho');
    }
  });
});

describe('favoritos do host antigo e caminhos da etapa 4a', () => {
  it('traduz favoritos do portal e conserva os recursos públicos', () => {
    for (const h of CONFIG) {
      expect(caminhoCanonico(h, '/')).toBe('/config/empresas');
      for (const c of ['/entrar', '/login', '/login/x', '/escolher-empresa', '/config/entrar']) expect(caminhoCanonico(h, c)).toBe('/login');
      for (const c of ['/empresas/abc', '/auditoria', '/loginx']) expect(caminhoCanonico(h, c)).toBe(noPortal(c));
      for (const c of ['/config/empresas', '/termos', '/privacidade/', '/convite/abc', '/_next/static/a.js', '/api-proxy/v1/x', '/favicon.ico', '/marca/logo.svg', '/.well-known/x']) expect(caminhoCanonico(h, c)).toBe(c);
    }
  });
  it('preserva a área de gestão e o destino do BKO', () => {
    for (const h of [...BKO, ...CAMINHO]) {
      expect(caminhoCanonico(h, '/')).toBe('/bko');
      expect(caminhoCanonico(h, '/config/entrar')).toBe('/login');
      for (const c of ['/login', '/bko', '/config', '/config/empresas', '/vendedor/pedidos']) expect(caminhoCanonico(h, c)).toBe(c);
    }
  });
  it('protege só o login e a gestão com CSP de nonce', () => {
    for (const c of ['/login', '/config', '/config/empresas']) expect(exigeCspDoPortal(c)).toBe(true);
    for (const c of ['/configuracoes', '/bko', '/convite/abc', '/termos', '/privacidade']) expect(exigeCspDoPortal(c)).toBe(false);
    expect(ehCaminhoDoPortal('/CONFIG/x')).toBe(true);
    for (const c of ['/termos', '/privacidade/', '/Termos']) expect(ehPaginaLegal(c)).toBe(true);
    for (const c of ['/termos/x', '/config/termos', '/termosx']) expect(ehPaginaLegal(c)).toBe(false);
  });
});

describe('links do portal e CSP', () => {
  it('noPortal põe o /config', () => {
    expect(noPortal('/empresas')).toBe('/config/empresas');
    expect(noPortal('/')).toBe('/config');
    expect(ENTRADA_DO_PORTAL).toBe('/login');
  });
  it('CSP estrita: script só da origem e com nonce, sem eval em produção, sem frame nem object', () => {
    const p = politicaDoPortal('abc123', false);
    const diretiva = (nome: string) => p.split('; ').find((d) => d.startsWith(`${nome} `));
    expect(diretiva('script-src')).toBe("script-src 'self' 'nonce-abc123'");
    expect(p).not.toContain('unsafe-eval');
    expect(diretiva('script-src')).not.toContain('unsafe-inline');
    expect(diretiva('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(diretiva('object-src')).toBe("object-src 'none'");
    expect(diretiva('base-uri')).toBe("base-uri 'self'");
    expect(diretiva('default-src')).toBe("default-src 'self'");
  });
  it('no next dev o React precisa de unsafe-eval', () => {
    expect(politicaDoPortal('n', true)).toContain("script-src 'self' 'nonce-n' 'unsafe-eval'");
  });
});
