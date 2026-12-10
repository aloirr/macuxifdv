/**
 * Isolamento do `dispositivo_id` por domínio/empresa (RF-CORE-01; auditoria visual Campo v1.0.81).
 *
 * O servidor vincula cada `dispositivo_id` (UUID) a um único tenant em `core.dispositivo` com RLS e responde
 * `403 DISPOSITIVO_INVALIDO` se o mesmo UUID tentar entrar em outra empresa no mesmo aparelho.
 *
 * Regras:
 * - Cada domínio de e-mail (`empresa.macuxifdv.com.br`) recebe seu próprio UUID no aparelho.
 * - O UUID legado (`fv:dispositivo`) é migrado para o 1º domínio usado, preservando aparelhos já logados.
 * - `423 DISPOSITIVO_BLOQUEADO` (RN-CORE-15) NUNCA dispara rotação de UUID: o bloqueio remoto continua soberano.
 */
import { ErroHttp } from '@macuxi/platform-sdk';

export type MapaDispositivosPorDominio = Record<string, string>;

/** Extrai o domínio normalizado em minúsculas de um e-mail (ou `null` se inválido). */
export function dominioDoEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const limpo = email.trim().toLowerCase();
  const partes = limpo.split('@');
  if (partes.length !== 2) return null;
  const [local, dominio] = partes;
  if (!local || !dominio || /\s/.test(dominio)) return null;
  return dominio;
}

/**
 * Verdadeiro somente quando a API recusou o `dispositivo_id` por pertencer a outro tenant (`403 DISPOSITIVO_INVALIDO`).
 * Nunca casa `423 DISPOSITIVO_BLOQUEADO` (RN-CORE-15).
 */
export function ehDispositivoInvalidoDeOutroTenant(e: unknown): boolean {
  return e instanceof ErroHttp && e.status === 403 && e.codigo === 'DISPOSITIVO_INVALIDO';
}

export interface ResolucaoDispositivo {
  id: string;
  mapa: MapaDispositivosPorDominio;
  alterouMapa: boolean;
}

function normalizarMapa(mapaAtual: MapaDispositivosPorDominio | null | undefined): MapaDispositivosPorDominio {
  const mapa: MapaDispositivosPorDominio = {};
  if (mapaAtual && typeof mapaAtual === 'object') {
    for (const [k, v] of Object.entries(mapaAtual)) {
      if (typeof k === 'string' && typeof v === 'string' && v.trim()) mapa[k.toLowerCase()] = v.trim();
    }
  }
  return mapa;
}

/** Resolve (ou cria/migra) o `dispositivo_id` dedicado ao domínio do e-mail informado. */
export function resolverDispositivoPorDominio(
  mapaAtual: MapaDispositivosPorDominio | null | undefined,
  legado: string | null | undefined,
  email: string | null | undefined,
  gerarNovoId: () => string,
): ResolucaoDispositivo {
  const mapa = normalizarMapa(mapaAtual);
  const dominio = dominioDoEmail(email);
  const legadoLimpo = legado?.trim() || null;

  if (!dominio) {
    return { id: legadoLimpo ?? gerarNovoId(), mapa, alterouMapa: false };
  }

  const existente = mapa[dominio];
  if (existente) return { id: existente, mapa, alterouMapa: false };

  // Migração transparente: o 1º domínio herda o UUID legado para não criar dispositivo duplicado no servidor
  const id = Object.keys(mapa).length === 0 && legadoLimpo ? legadoLimpo : gerarNovoId();
  mapa[dominio] = id;
  return { id, mapa, alterouMapa: true };
}

/** Rotaciona o `dispositivo_id` do domínio (usado apenas em fallback único para `403 DISPOSITIVO_INVALIDO`). */
export function rotacionarDispositivoNoMapa(
  mapaAtual: MapaDispositivosPorDominio | null | undefined,
  email: string | null | undefined,
  gerarNovoId: () => string,
): ResolucaoDispositivo {
  const mapa = normalizarMapa(mapaAtual);
  const id = gerarNovoId();
  const dominio = dominioDoEmail(email);
  if (!dominio) return { id, mapa, alterouMapa: false };
  mapa[dominio] = id;
  return { id, mapa, alterouMapa: true };
}
