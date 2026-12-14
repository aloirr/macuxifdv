import { execFileSync } from 'node:child_process';
import path from 'node:path';

import type { NextConfig } from 'next';

// API real (padrão, porta 8100) ou mock-api da demonstração (NEXT_PUBLIC_API_MODO=demo, porta 8000): ver @macuxi/platform-sdk/web
const DEMO = process.env.NEXT_PUBLIC_API_MODO?.trim().toLowerCase() === 'demo';
const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? (DEMO ? 'http://localhost:8000/v1' : 'http://localhost:8100/v1')).replace(/\/$/, '');

/** Origem da API sem o `/v1` (rotas públicas de módulo ficam em `/<modulo>/v1/...`, fora do `/v1`; T-0092). */
export function origemDaApi(apiUrl: string): string {
  return apiUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
}

/**
 * Documento público do Hub (T-0092, ADR 0030): `GET /integracao/v1/openapi.json`, sem token. O portal baixa por este caminho
 * same-origin (dentro de `/api-proxy`, que o `proxy.ts` não reescreve); só este arquivo, não o espaço `/<modulo>/v1` inteiro.
 */
export const PROXY_OPENAPI_HUB = '/api-proxy/_publico/integracao/v1/openapi.json';

/** Guia da API em PDF do Hub (v1.0.21): `GET /integracao/v1/guia.pdf`, público como o OpenAPI, pelo mesmo caminho same-origin. */
export const PROXY_GUIA_PDF_HUB = '/api-proxy/_publico/integracao/v1/guia.pdf';

/** Guia do Conector em PDF do Hub (T-0235): `GET /integracao/v1/guia-conector.pdf`, público, pelo mesmo caminho same-origin. */
export const PROXY_GUIA_CONECTOR_PDF_HUB = '/api-proxy/_publico/integracao/v1/guia-conector.pdf';

/**
 * Hosts em que o BKO roda atrás de proxy/túnel (T-0038; doc 04, "Domínio e endereços"). `MACUXI_BKO_ORIGEM` (variável
 * do build e do start) acrescenta a origem em uso, ex.: um `https://<nome>.trycloudflare.com` de reserva. Vale para o
 * `next dev` (allowedDevOrigins) e para a checagem de origem das Server Actions (hoje o BKO não tem nenhuma; fica
 * pronto). Endereço da API: o rewrite `/api-proxy` abaixo (no v1 o navegador só fala com a própria origem; a API não
 * precisa de CORS para o BKO).
 * Produção (ADR 0071, v1.0.33): `fdv.` e os antigos `bko.` e `config.macuxifdv.com.br`, fixos, sem variável: a imagem de
 * produção aceita os três qualquer que seja o `MACUXI_BKO_ORIGEM` do build. O que cada host abre: `lib/portal.ts`.
 * Só hosts explícitos, sem curinga (sem os hosts da demo, desligada pelo ADR 0051).
 */
export const HOSTS_DO_BKO_PADRAO = ['fdv.macuxifdv.com.br', 'bko.macuxifdv.com.br', 'config.macuxifdv.com.br', 'biblioteca.macuxifdv.com.br'] as const;

/** Host (sem esquema, caminho nem porta padrão) de uma origem como `https://fdv.macuxifdv.com.br/`; vazio/inválido = null. */
export function hostDaOrigem(origem: string | undefined | null): string | null {
  const o = origem?.trim();
  if (!o) return null;
  const m = /^(?:https?:\/\/)?([a-z0-9.-]+)(?::(\d+))?(?:[/?#].*)?$/i.exec(o);
  if (!m || !m[1]) return null;
  const host = m[1].toLowerCase();
  return m[2] && m[2] !== '443' && m[2] !== '80' ? `${host}:${m[2]}` : host;
}

/**
 * Hosts permitidos: os fixos (produção) + os de `MACUXI_BKO_ORIGEM`, sem repetir. A variável aceita uma origem
 * ou uma lista separada por vírgula (T-0086); item inválido da lista é ignorado.
 */
export function hostsDoBko(origem: string | undefined | null): string[] {
  const extras = (origem ?? '').split(',').map(hostDaOrigem).filter((h): h is string => h !== null);
  return [...new Set<string>([...HOSTS_DO_BKO_PADRAO, ...extras])];
}

const HOSTS = hostsDoBko(process.env.MACUXI_BKO_ORIGEM);

/**
 * Imagem Docker do BKO (T-0074, apps/web/Dockerfile): `MACUXI_NEXT_STANDALONE=1` no build gera `.next/standalone`
 * (server.js + só os node_modules rastreados), com a raiz do monorepo como raiz do rastreio. No PC (pnpm dev e
 * `next start`) a variável não existe e nada muda.
 */
export function opcoesStandalone(valor: string | undefined, raizDoWeb: string = process.cwd()): Partial<NextConfig> {
  return valor?.trim() === '1' ? { output: 'standalone', outputFileTracingRoot: path.resolve(raizDoWeb, '..', '..') } : {};
}

/** Versão do FDV exibida no rodapé legal (paridade 1:1 com Macuxi ERP): `NEXT_PUBLIC_VERSAO`, `MACUXI_VERSAO` ou última tag git. */
export function versaoDoBuildFdv(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const dada = (env.NEXT_PUBLIC_VERSAO ?? env.MACUXI_VERSAO)?.trim().replace(/^v/i, '');
  if (dada) return dada;
  try {
    return execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*'], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
      .replace(/^v/i, '');
  } catch {
    return '';
  }
}

const versaoBuild = versaoDoBuildFdv();

const nextConfig: NextConfig = {
  ...(versaoBuild ? { env: { NEXT_PUBLIC_VERSAO: versaoBuild } } : {}),
  // pacotes e módulos do monorepo são publicados como TypeScript puro (sem build)
  transpilePackages: [
    '@macuxi/comum',
    '@macuxi/platform-sdk',
    '@macuxi/ui',
    // os 8 módulos (T-0004)
    '@macuxi/core',
    '@macuxi/catalogo',
    '@macuxi/vendedor',
    '@macuxi/promotor',
    '@macuxi/gestor',
    '@macuxi/pesquisa',
    '@macuxi/treinamento',
    '@macuxi/integracao',
  ],
  reactStrictMode: true,
  poweredByHeader: false,
  ...opcoesStandalone(process.env.MACUXI_NEXT_STANDALONE),
  // BKO atrás do túnel (T-0038): origem permitida no `next dev` e nas Server Actions
  allowedDevOrigins: HOSTS,
  experimental: { serverActions: { allowedOrigins: HOSTS } },
  // não gerar AGENTS.md no `next dev`
  agentRules: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
  /** Proxy same-origin: todas as chamadas da API real e os métodos que o CORS da demo não libere (baseDaChamada). */
  async rewrites() {
    return [
      // o específico antes do geral: a 1ª regra que casa vale
      { source: PROXY_OPENAPI_HUB, destination: `${origemDaApi(API_URL)}/integracao/v1/openapi.json` },
      { source: PROXY_GUIA_PDF_HUB, destination: `${origemDaApi(API_URL)}/integracao/v1/guia.pdf` },
      { source: PROXY_GUIA_CONECTOR_PDF_HUB, destination: `${origemDaApi(API_URL)}/integracao/v1/guia-conector.pdf` },
      { source: '/api-proxy/:path*', destination: `${API_URL}/:path*` },
    ];
  },
};

export default nextConfig;
