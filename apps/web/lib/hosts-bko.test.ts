/**
 * T-0038: o BKO aceita rodar atrás de proxy/túnel, com a origem informada em `MACUXI_BKO_ORIGEM` (host e origem
 * permitidos no Next). ADR 0071 (v1.0.33): produção em `fdv.macuxifdv.com.br` e, até o corte, nos antigos `bko.` e `config.`
 * (fixos, sem variável); a variável aceita lista. Sem os hosts da demo (desligada, ADR 0051).
 */
import { describe, expect, it } from 'vitest';

import nextConfig, { hostDaOrigem, hostsDoBko, origemDaApi, PROXY_GUIA_CONECTOR_PDF_HUB, PROXY_GUIA_PDF_HUB, PROXY_OPENAPI_HUB } from '../next.config';
import { GUIA_CONECTOR_PDF_HUB, GUIA_PDF_HUB, OPENAPI_HUB } from './portal-rotas';

const FIXOS = ['fdv.macuxifdv.com.br', 'bko.macuxifdv.com.br', 'config.macuxifdv.com.br', 'biblioteca.macuxifdv.com.br'];

describe('hosts do BKO atrás do túnel (T-0038, T-0086, ADR 0071)', () => {
  it('produção (fdv. primeiro, e os antigos bko. e config.) sempre permitida; os hosts da demo não entram', () => {
    expect(hostsDoBko(undefined)).toEqual(FIXOS);
    expect(hostsDoBko(undefined).some((h) => h.includes('-demo.'))).toBe(false);
    // build arg do workflow "producao — publicar" (o padrão do Dockerfile passa a fdv.; o antigo bko. também não acrescenta nada)
    expect(hostsDoBko('https://fdv.macuxifdv.com.br')).toEqual(FIXOS);
    expect(hostsDoBko('https://bko.macuxifdv.com.br')).toEqual(FIXOS);
  });
  it('MACUXI_BKO_ORIGEM acrescenta o host da origem (ex.: túnel rápido de reserva)', () => {
    expect(hostsDoBko('https://abc-def.trycloudflare.com/')).toEqual([...FIXOS, 'abc-def.trycloudflare.com']);
    expect(hostDaOrigem(' HTTPS://Bko.MacuxiFDV.com.br:443/login ')).toBe('bko.macuxifdv.com.br');
    expect(hostDaOrigem('http://192.168.0.10:3100')).toBe('192.168.0.10:3100');
    expect(hostDaOrigem('')).toBeNull();
    expect(hostDaOrigem('https://x .com')).toBeNull();
  });
  it('MACUXI_BKO_ORIGEM em lista separada por vírgula; item vazio ou inválido é ignorado', () => {
    expect(hostsDoBko('https://bko.macuxifdv.com.br, https://config.macuxifdv.com.br, https://fdv.macuxifdv.com.br/bko')).toEqual(FIXOS);
    expect(hostsDoBko('https://a.trycloudflare.com,, https://x .com ,http://192.168.0.10:3100')).toEqual([...FIXOS, 'a.trycloudflare.com', '192.168.0.10:3100']);
  });
  it('next.config: allowedDevOrigins e serverActions.allowedOrigins com produção; /api-proxy segue para a API', async () => {
    for (const h of FIXOS) {
      expect(nextConfig.allowedDevOrigins).toContain(h);
      expect(nextConfig.experimental?.serverActions?.allowedOrigins).toContain(h);
    }
    const rewrites = await (nextConfig.rewrites as () => Promise<{ source: string; destination: string }[]>)();
    const geral = rewrites.find((r) => r.source === '/api-proxy/:path*');
    expect(geral?.destination).toMatch(/\/v1\/:path\*$/);
    // T-0092: o OpenAPI público do Hub fica fora do /v1; a regra dele vem antes da geral
    const doc = rewrites.findIndex((r) => r.source === PROXY_OPENAPI_HUB);
    expect(doc).toBeGreaterThanOrEqual(0);
    expect(doc).toBeLessThan(rewrites.findIndex((r) => r.source === '/api-proxy/:path*'));
    expect(rewrites[doc]?.destination).toMatch(/:\d+\/integracao\/v1\/openapi\.json$/);
    // o botão do portal (aba Integração) usa o mesmo caminho
    expect(OPENAPI_HUB.viaProxy).toBe(PROXY_OPENAPI_HUB);
    expect(rewrites[doc]?.destination.endsWith(OPENAPI_HUB.rotaNaApi)).toBe(true);
    // v1.0.21: o guia da API em PDF, público como o OpenAPI, também antes da geral e com o caminho do botão "Baixar o guia (PDF)"
    const guia = rewrites.findIndex((r) => r.source === PROXY_GUIA_PDF_HUB);
    expect(guia).toBeGreaterThanOrEqual(0);
    expect(guia).toBeLessThan(rewrites.findIndex((r) => r.source === '/api-proxy/:path*'));
    expect(GUIA_PDF_HUB.viaProxy).toBe(PROXY_GUIA_PDF_HUB);
    expect(rewrites[guia]?.destination).toMatch(/:\d+\/integracao\/v1\/guia\.pdf$/);
    expect(rewrites[guia]?.destination.endsWith(GUIA_PDF_HUB.rotaNaApi)).toBe(true);
    // T-0235: o guia do Conector em PDF, também antes da regra geral
    const guiaConector = rewrites.findIndex((r) => r.source === PROXY_GUIA_CONECTOR_PDF_HUB);
    expect(guiaConector).toBeGreaterThanOrEqual(0);
    expect(guiaConector).toBeLessThan(rewrites.findIndex((r) => r.source === '/api-proxy/:path*'));
    expect(GUIA_CONECTOR_PDF_HUB.viaProxy).toBe(PROXY_GUIA_CONECTOR_PDF_HUB);
    expect(rewrites[guiaConector]?.destination).toMatch(/:\d+\/integracao\/v1\/guia-conector\.pdf$/);
    expect(rewrites[guiaConector]?.destination.endsWith(GUIA_CONECTOR_PDF_HUB.rotaNaApi)).toBe(true);
  });
  it('origem da API sem o /v1 (rotas públicas de módulo)', () => {
    expect(origemDaApi('http://api:8100/v1')).toBe('http://api:8100');
    expect(origemDaApi('http://127.0.0.1:8100/v1/')).toBe('http://127.0.0.1:8100');
    expect(origemDaApi('https://api.exemplo.com.br')).toBe('https://api.exemplo.com.br');
  });
  it('Dockerfile: MACUXI_BKO_ORIGEM padrão em fdv.', async () => {
    const { readFileSync } = await import('node:fs');
    const docker = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
    expect(docker).toMatch(/^ARG MACUXI_BKO_ORIGEM=https:\/\/fdv\.macuxifdv\.com\.br$/m);
  });
});
