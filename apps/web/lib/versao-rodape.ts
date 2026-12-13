/**
 * T-0228: versão exibida no rodapé legal azul.
 * Em produção, a API já recebe `MACUXI_VERSAO` (ex.: `v1.0.50`) e a devolve em `GET /v1/saude` (`/api-proxy/saude`).
 * Lemos primeiro `NEXT_PUBLIC_VERSAO` (gravada no build, se presente), com atualização em segundo plano pela versão viva
 * de `/api-proxy/saude` (cacheada na memória da aba). Enquanto nenhuma delas é conhecida, só aparece o produto.
 */

/** Retira o prefixo `v` opcional e valida que sobrou um texto de versão útil (ex.: `1.0.50`). */
export function normalizarVersaoRodape(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null;
  const limpo = bruto.trim().replace(/^v/i, '');
  return /^\d+\.\d+\.\d+(?:[-+][0-9a-z.-]+)?$/i.test(limpo) ? limpo : null;
}

/** Versão inicial usada no SSR e antes da consulta ao `/api-proxy/saude`. */
export function versaoInicialDoRodape(): string | undefined {
  return normalizarVersaoRodape(process.env.NEXT_PUBLIC_VERSAO) ?? undefined;
}

/**
 * ACH-3B-11: não rebaixa a versão válida do build (`NEXT_PUBLIC_VERSAO`) para o fallback de dev `0.1.0`
 * devolvido por `/api-proxy/saude` quando `MACUXI_VERSAO` não está definida na API.
 */
export function escolherVersaoRodape(viva: string | null, inicial: string | undefined): string | null {
  if (viva && viva !== '0.1.0') return viva;
  if (inicial && inicial !== '0.1.0') return inicial;
  return viva ?? inicial ?? null;
}

let versaoVivaCache: string | null | undefined;
let consultaEmAndamento: Promise<string | null> | null = null;

/** Busca uma única vez na sessão da aba a versão real da API em `/api-proxy/saude`. */
export function consultarVersaoViva(): Promise<string | null> {
  if (versaoVivaCache !== undefined) return Promise.resolve(versaoVivaCache);
  if (consultaEmAndamento) return consultaEmAndamento;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  const inicial = versaoInicialDoRodape();
  consultaEmAndamento = fetch('/api-proxy/saude', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) return null;
      const corpo = (await res.json()) as { versao?: unknown };
      const v = escolherVersaoRodape(normalizarVersaoRodape(corpo?.versao), inicial);
      if (v) versaoVivaCache = v;
      return v;
    })
    .catch(() => null)
    .finally(() => {
      consultaEmAndamento = null;
    });
  return consultaEmAndamento;
}

/** Apenas para testes unitários. */
export function limparCacheVersaoViva(): void {
  versaoVivaCache = undefined;
  consultaEmAndamento = null;
}
