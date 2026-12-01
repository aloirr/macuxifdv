/**
 * Caminhos do Treinamento no BKO. As páginas abrem em `/<caminho>` do shell web (ADR 0003) e a API é chamada pelo
 * cliente `api()` do platform-sdk, cuja base já termina em `/v1` (`ROTAS_TREINAMENTO` é relativo a ela).
 */
import { ROTAS_TREINAMENTO } from '../../contracts';

export const CAMINHO_TRILHAS = 'trilhas';
export const CAMINHO_TRILHA_EDITAR = 'trilha-editar';

export const apiTreinamento = ROTAS_TREINAMENTO;

export const hrefTrilhas = (aba?: string) => `/${CAMINHO_TRILHAS}${aba ? `?aba=${aba}` : ''}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parâmetros da lista que abrem a janela: `editar=<uuid>` (a trilha) ou `novo=1` (trilha nova). */
export const PARAM_EDITAR = 'editar';
export const PARAM_NOVO = 'novo';

/** Lista de Trilhas com a janela aberta no registro (`id`) ou em "Nova trilha" (sem `id`, ou `id` inválido). */
export function hrefTrilhaNaJanela(id?: string | null): string {
  return id && UUID.test(id) ? `/${CAMINHO_TRILHAS}?aba=trilhas&${PARAM_EDITAR}=${encodeURIComponent(id)}` : `/${CAMINHO_TRILHAS}?aba=trilhas&${PARAM_NOVO}=1`;
}

/** O que a URL da lista pede para abrir: a trilha (`editar`), a nova (`novo`) ou nada. */
export function alvoDaUrl(busca: string): { tipo: 'novo' } | { tipo: 'editar'; id: string } | null {
  const p = new URLSearchParams(busca);
  const id = p.get(PARAM_EDITAR);
  if (id && UUID.test(id)) return { tipo: 'editar', id };
  return p.get(PARAM_NOVO) === '1' ? { tipo: 'novo' } : null;
}

export const hrefEditarTrilha = (id?: string) => `/${CAMINHO_TRILHA_EDITAR}${id ? `?id=${encodeURIComponent(id)}` : ''}`;
