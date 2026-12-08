/**
 * Helpers server-side para detectar `modo === 'primeira_configuracao'` ou `manutencao_banco` em Server Components
 * sem jamais quebrar SSR, `next build` ou testes unitários quando a API não está acessível.
 */
import { EstadoSetupSchema, ModoServidorSchema, type ModoServidor } from '@macuxi/platform-sdk';
import { headers } from 'next/headers';

import { ROTAS_SETUP_PROXY } from './portal-rotas';
import type { ResultadoEstadoSetup } from './setup-primeira-configuracao';

function urlBaseApiServidor(): string | null {
  if (process.env.NODE_ENV === 'test') return null;
  if (process.env.NEXT_PUBLIC_API_MODO?.trim().toLowerCase() === 'demo') return null;
  if (process.env.NEXT_PUBLIC_PORTAL_FALSO === '1') return null;
  const bruta = (process.env.MACUXI_API_URL_INTERNA ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8100/v1').trim();
  return bruta ? bruta.replace(/\/+$/, '') : null;
}

/** Consulta `/v1/saude` no servidor com timeout curto (1,5 s). Falha silenciosa devolve `null`. */
export async function lerModoServidorNoServidor(): Promise<ModoServidor | null> {
  const base = urlBaseApiServidor();
  if (!base) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_500);
  try {
    const res = await fetch(`${base}${ROTAS_SETUP_PROXY.saude}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const corpo: unknown = await res.json().catch(() => null);
    if (!corpo || typeof corpo !== 'object') return null;
    const modo = (corpo as { modo?: unknown }).modo;
    const parsed = ModoServidorSchema.safeParse(modo);
    return parsed.success ? parsed.data : 'operacao';
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta `/v1/setup/estado` no servidor encaminhando o cookie da requisição (`macuxi_setup_sessao` / `mx_setup_sessao`).
 * Devolve `null` quando a API estiver inacessível (deixando o cliente tentar via `/api-proxy`).
 */
export async function lerEstadoSetupNoServidor(): Promise<ResultadoEstadoSetup | null> {
  const base = urlBaseApiServidor();
  if (!base) return null;
  let cookieHeader: string | null = null;
  try {
    const h = await headers();
    cookieHeader = h.get('cookie');
  } catch {
    cookieHeader = null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_000);
  try {
    const res = await fetch(`${base}${ROTAS_SETUP_PROXY.estado}`, {
      method: 'GET',
      cache: 'no-store',
      headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      signal: controller.signal,
    });
    if (res.status === 403) {
      const modo = await lerModoServidorNoServidor();
      return modo === 'manutencao_banco' ? { tipo: 'manutencao_banco' } : { tipo: 'operacao' };
    }
    if (!res.ok) return null;
    const corpo: unknown = await res.json().catch(() => null);
    const parsed = EstadoSetupSchema.safeParse(corpo);
    if (!parsed.success) return null;
    if (parsed.data.modo === 'primeira_configuracao') {
      return { tipo: 'primeira_configuracao', estado: parsed.data };
    }
    return parsed.data.modo === 'manutencao_banco' ? { tipo: 'manutencao_banco' } : { tipo: 'operacao' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
