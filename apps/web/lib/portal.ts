/** Endereços da etapa 4a da T-0226. O login é único; o portal ainda atende em /config. */
export const ROTA_DO_PORTAL = '/config';

const ehRaiz = (caminho: string): boolean => caminho === '/' || caminho === '';

/** Caminho do portal com o prefixo `/config` (`/empresas` → `/config/empresas`); vale em qualquer host. */
export const noPortal = (caminho: string): string => (ehRaiz(caminho) ? ROTA_DO_PORTAL : `${ROTA_DO_PORTAL}${caminho}`);

/** Entrada comum ao BKO e à Plataforma. */
export const ENTRADA_DO_PORTAL = '/login';
export const INICIO_DO_BKO = '/bko';

export function tipoDoHost(host: string | null | undefined): 'portal' | 'bko' | 'biblioteca' | 'caminho' {
  if (host === 'config.macuxifdv.com.br' || host === 'config.localhost') return 'portal';
  if (host === 'bko.macuxifdv.com.br' || host === 'bko.localhost') return 'bko';
  if (host === 'biblioteca.macuxifdv.com.br' || host === 'biblioteca.localhost') return 'biblioteca';
  return 'caminho';
}

/** Caminho interno do Next para requisições no host `biblioteca.macuxifdv.com.br` (mantém URL limpa via rewrite). */
export function caminhoInternoBiblioteca(caminho: string): string {
  const c = caminho.toLowerCase().replace(/\/$/, '') || '/';
  if (c === '/') return '/biblioteca';
  if (c === '/entrar' || c === '/login') return '/biblioteca/entrar';
  const seg = c.split('/')[1] ?? '';
  if (['biblioteca', 'suporte', 'api-proxy', '_next', 'favicon.ico', 'marca', '.well-known', 'termos', 'privacidade'].includes(seg)) {
    return caminho;
  }
  return '/biblioteca';
}

/** Termos de uso e Política de privacidade (T-0220): páginas públicas, sem login nem empresa, lidas de `docs/legal/`. */
export const ROTA_TERMOS = '/termos';
export const ROTA_PRIVACIDADE = '/privacidade';

/** `/termos` e `/privacidade` (sem diferença de maiúsculas, com ou sem a barra no fim). */
export function ehPaginaLegal(caminho: string): boolean {
  const c = caminho.toLowerCase().replace(/\/$/, '');
  return c === ROTA_TERMOS || c === ROTA_PRIVACIDADE;
}

/** Host da requisição (sem porta), em minúsculas. Atrás de proxy vale o `x-forwarded-host` (o 1º da lista). */
export function hostDaRequisicao(host: string | null | undefined, hostEncaminhado?: string | null): string | null {
  const bruto = (hostEncaminhado?.split(',')[0] ?? '').trim() || (host ?? '').trim();
  if (!bruto) return null;
  return bruto.toLowerCase().replace(/:\d+$/, '');
}

/** `/config` e `/config/*` (sem diferença de maiúsculas). */
export function ehCaminhoDoPortal(caminho: string): boolean {
  const c = caminho.toLowerCase();
  return c === ROTA_DO_PORTAL || c.startsWith(`${ROTA_DO_PORTAL}/`);
}

/** Primeira configuração inicial da VM sem banco/SMTP prévios (pública apenas em modo primeira_configuracao). */
export const ROTA_PRIMEIRA_CONFIGURACAO = '/primeira-configuracao';

/** `/primeira-configuracao` (sem diferença de maiúsculas, com ou sem barra final). */
export function ehPaginaPrimeiraConfiguracao(caminho: string): boolean {
  const c = caminho.toLowerCase().replace(/\/$/, '');
  return c === ROTA_PRIMEIRA_CONFIGURACAO;
}

/** `/plataforma` e `/plataforma/*` (alias canônico do portal em paridade 1:1 com Macuxi ERP). */
export function ehCaminhoAliasPlataforma(caminho: string): boolean {
  const c = caminho.toLowerCase();
  return c === '/plataforma' || c.startsWith('/plataforma/');
}

/** O nonce também protege a tela que recebe a senha do super-admin e a primeira configuração da VM. */
export function exigeCspDoPortal(caminho: string): boolean {
  return (
    caminho.replace(/\/$/, '').toLowerCase() === ENTRADA_DO_PORTAL ||
    ehCaminhoDoPortal(caminho) ||
    ehCaminhoAliasPlataforma(caminho) ||
    ehPaginaPrimeiraConfiguracao(caminho)
  );
}

/** Caminho final de um favorito antigo. Em 4a o host muda, mas as telas de gestão continuam em /config. */
export function caminhoCanonico(host: string | null, caminho: string): string {
  const c = caminho.toLowerCase().replace(/\/$/, '');
  if (c === '/config/entrar' || c === '/config/escolher-empresa') return ENTRADA_DO_PORTAL;
  if (tipoDoHost(host) === 'portal') {
    if (c === '/entrar' || c === '/escolher-empresa' || c === '/login' || c.startsWith('/login/')) return ENTRADA_DO_PORTAL;
    if (ehRaiz(caminho)) return noPortal('/empresas');
    const prefixo = c.split('/')[1];
    const publico = ['api-proxy', '_next', 'favicon.ico', 'marca', '.well-known'].includes(prefixo ?? '');
    if (
      !publico &&
      !ehCaminhoDoPortal(caminho) &&
      !ehCaminhoAliasPlataforma(caminho) &&
      !ehPaginaLegal(caminho) &&
      !ehPaginaDeConvite(caminho) &&
      !ehPaginaPrimeiraConfiguracao(caminho)
    ) {
      return noPortal(caminho);
    }
  }
  return ehRaiz(caminho) ? INICIO_DO_BKO : caminho;
}

/**
 * CSP das páginas do portal (ADR 0071 §6): scripts só da própria origem e com o nonce da requisição (o Next põe o nonce nos
 * scripts dele quando acha o `nonce-...` no cabeçalho da requisição); `unsafe-eval` só no `next dev` (o React usa `eval` para as
 * pilhas de erro). Estilos com `unsafe-inline`: o portal usa `style=` do React e o `next dev` injeta `<style>`; o risco de XSS
 * está nos scripts. Imagens: `blob:` (logo e print do diagnóstico) e `data:`. Sem `upgrade-insecure-requests`: o HSTS do `fdv.`
 * fica na Cloudflare, e no PC o portal roda em http.
 */
export function politicaDoPortal(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Prefixos reservados na raiz do host (ADR 0071 §3): rotas do shell, do portal e do Next. Nenhum módulo pode ter id nem página do
 * BKO cujo 1º segmento seja um destes (`prefixos-reservados.test.ts`). Exceção: as páginas do grupo Parâmetros em
 * `parametros/<secao>`, que são seções da página Parâmetros do shell. `marca`: os ícones dos apps em `public/marca/` (T-0218).
 */
export const PREFIXOS_RESERVADOS = [
  'api-proxy',
  'biblioteca',
  'bko',
  'config',
  'plataforma',
  'login',
  'convite',
  'primeira-configuracao',
  '_next',
  'parametros',
  'auditoria',
  'perfil',
  'suporte',
  '.well-known',
  'marca',
  'termos',
  'privacidade',
] as const;

/** Caminho público do convite de 1º acesso no BKO (T-0087 fatia E; o `caminho` que a API devolve: `/convite/<token>`). */
export const PREFIXO_CONVITE = '/convite';

/** `/convite` e `/convite/*`: página pública com o token no endereço (o proxy manda `no-referrer`, `no-store` e `noindex`). */
export function ehPaginaDeConvite(caminho: string): boolean {
  const c = caminho.toLowerCase();
  return c === PREFIXO_CONVITE || c.startsWith(`${PREFIXO_CONVITE}/`);
}
