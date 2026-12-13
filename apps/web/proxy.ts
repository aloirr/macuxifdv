/**
 * Proxy do Next 16 (o antigo middleware): aplica as regras puras de `lib/portal.ts` (o mapa dos hosts está lá). Sem sessão aqui:
 * o token do portal fica no `sessionStorage` (chaves `macuxi.portal.*`) e as páginas do portal conferem.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { cabecalhosParaApi, ehChamadaDaApi } from './lib/cabecalho-app';
import { caminhoInternoDoLogin } from './lib/destino-login';
import { caminhoCanonico, caminhoInternoBiblioteca, ehPaginaDeConvite, ENTRADA_DO_PORTAL, exigeCspDoPortal, hostDaRequisicao, politicaDoPortal, tipoDoHost } from './lib/portal';

/** Nonce de 128 bits, novo a cada requisição (Web Crypto: roda no proxy do Next e no vitest). */
function novoNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b));
}

/** Cabeçalhos da requisição com a CSP (o Next tira o nonce daqui). */
function comCsp(cabecalhos: Headers, csp: string): Headers {
  const h = new Headers(cabecalhos);
  h.set('content-security-policy', csp);
  return h;
}

export function proxy(request: NextRequest) {
  const host = hostDaRequisicao(request.headers.get('host'), request.headers.get('x-forwarded-host'));
  const caminho = request.nextUrl.pathname;
  // chamada à API (rewrite `/api-proxy` do next.config): só ganha o `x-macuxi-app` do web (v1.0.35, RN-VEN-25); nada do portal
  if (ehChamadaDaApi(caminho)) return NextResponse.next({ request: { headers: cabecalhosParaApi(request.headers) } });
  // T-0251: host dedicado biblioteca.macuxifdv.com.br (fonte única em aloirr/macuxifdv, rewrite mantendo URL limpa)
  if (tipoDoHost(host) === 'biblioteca') {
    const interno = caminhoInternoBiblioteca(caminho);
    const resposta =
      interno !== caminho
        ? NextResponse.rewrite(new URL(interno + request.nextUrl.search, request.url))
        : NextResponse.next();
    resposta.headers.set('x-robots-tag', 'noindex, nofollow');
    resposta.headers.set('cache-control', 'no-store');
    return resposta;
  }
  const destino = caminhoCanonico(host, caminho);
  const antigo = tipoDoHost(host) !== 'caminho';
  if (antigo || destino !== caminho) {
    let busca = request.nextUrl.search;
    if (destino === ENTRADA_DO_PORTAL) {
      const retorno = caminhoInternoDoLogin(request.nextUrl.searchParams.get('next'));
      busca = retorno ? `?${new URLSearchParams({ next: retorno })}` : '';
    }
    let origem = request.nextUrl.origin;
    if (antigo || host === 'fdv.macuxifdv.com.br' || host === 'fdv.localhost') {
      origem = host?.endsWith('.localhost')
        ? `${request.nextUrl.protocol}//fdv.localhost${request.nextUrl.port ? ':' + request.nextUrl.port : ''}`
        : 'https://fdv.macuxifdv.com.br';
    }
    const resposta = NextResponse.redirect(origem + destino + busca, antigo || caminho !== '/' ? 308 : 307);
    if (ehPaginaDeConvite(caminho)) protegerConvite(resposta);
    return resposta;
  }
  // ACH-3B-07: rota legada `/config/smtp` redireciona via HTTP 307 imediato antes do streaming com `connection()` + CSP, evitando `<main>` em branco.
  if (caminho.toLowerCase().replace(/\/$/, '') === '/config/smtp') {
    const origem =
      host === 'fdv.macuxifdv.com.br' || host === 'fdv.localhost'
        ? host.endsWith('.localhost')
          ? `${request.nextUrl.protocol}//fdv.localhost${request.nextUrl.port ? ':' + request.nextUrl.port : ''}`
          : 'https://fdv.macuxifdv.com.br'
        : request.nextUrl.origin;
    const resposta = NextResponse.redirect(`${origem}/config/email?aba=smtp`, 307);
    resposta.headers.set('x-robots-tag', 'noindex, nofollow');
    resposta.headers.set('cache-control', 'no-store');
    return resposta;
  }
  const csp = exigeCspDoPortal(caminho) ? politicaDoPortal(novoNonce(), process.env.NODE_ENV === 'development') : null;
  const resposta = NextResponse.next(csp ? { request: { headers: comCsp(request.headers, csp) } } : undefined);
  // o portal nunca entra em buscador nem em cache compartilhado
  if (csp) {
    resposta.headers.set('x-robots-tag', 'noindex, nofollow');
    resposta.headers.set('cache-control', 'no-store');
    resposta.headers.set('content-security-policy', csp);
  }
  if (ehPaginaDeConvite(caminho)) protegerConvite(resposta);
  return resposta;
}

/** O endereço do convite contém o token de primeiro acesso. */
function protegerConvite(resposta: NextResponse) {
  resposta.headers.set('referrer-policy', 'no-referrer');
  resposta.headers.set('x-robots-tag', 'noindex, nofollow');
  resposta.headers.set('cache-control', 'no-store');
}

export const config = {
  // 1º: páginas (fora: arquivos do Next, proxy da API e o favicon; a regra pura também os deixa de fora).
  // 2º: o proxy da API, só para pôr o `x-macuxi-app` do web (v1.0.35); o rewrite do next.config segue levando à API.
  // Limite: com este matcher o Next guarda o corpo de toda chamada e corta acima de `proxyClientMaxBodySize` (10 MiB padrão);
  // a parte do envio de fotos (`PARTE_ENVIO_BYTES`, 8 MiB) cabe (teste em lib/cabecalho-app.test.ts).
  matcher: ['/((?!_next/static|_next/image|api-proxy|favicon.ico).*)', '/api-proxy/:path*'],
};
