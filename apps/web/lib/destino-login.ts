import { INICIO_DO_BKO, noPortal } from './portal';

/** Valida também antes de transportar o next de um favorito para o endereço canônico. */
export function caminhoInternoDoLogin(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null;
  if ([...next].some((c) => c <= ' ' || c === '\x7f' || c === '\\')) return null;
  const caminho = next.split(/[?#]/, 1)[0]!;
  if (/%(?:2f|5c|25|2e|0[0-9a-f]|1[0-9a-f]|7f)/i.test(caminho)) return null;
  // O Next pode decodificar segmentos antes de escolher a rota. O primeiro segmento é um ID de módulo em ASCII.
  if (!/^\/[a-zA-Z0-9_-]+(?:\/|$)/.test(caminho)) return null;
  const url = new URL(next, 'https://fdv.invalid');
  if (url.pathname !== caminho || /^\/(?:login|api-proxy|_next|convite|\.well-known)(?:\/|$)/i.test(caminho)) return null;
  return caminho === '/' ? null : next;
}

export function safeNext(next: string | null, destino: 'bko' | 'plataforma' = 'bko'): string {
  const interno = caminhoInternoDoLogin(next);
  const caminho = interno?.split(/[?#]/, 1)[0] ?? '';
  if (destino === 'plataforma') {
    const pagina = /^\/config\/(?:empresa|empresas|diagnosticos|comunicados|frases-carga)(?:\/|$)/.test(caminho);
    return interno && pagina ? interno : noPortal('/empresas');
  }
  return interno && !/^\/(?:config|plataforma)(?:\/|$)/i.test(caminho) ? interno : INICIO_DO_BKO;
}
