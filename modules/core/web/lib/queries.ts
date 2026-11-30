'use client';

/**
 * Consultas das páginas do Core no BKO (copiadas de lib/queries.ts da Fase M). `useMe` usa a mesma chave
 * do shell (`['me']`), então os dados são compartilhados no cache do React Query. Chamadas pelo cliente
 * da API do platform-sdk (`@macuxi/platform-sdk/web`); a sessão vem de `useSession`.
 */
import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, useSession } from '@macuxi/platform-sdk/web';
import { CarteiraDoUsuarioRespostaSchema, HierarquiaEquipeSchema, ModelosDePerfilRespostaSchema, PerfilListaRespostaV2Schema, PerfilOpcoesRespostaV2Schema, RotasListaSchema, type BaseNoMapa, type CalendarioRotas, type MembroHierarquia, type RouteDay } from '../../contracts';
import { intervaloSyncAutoMs, SYNC_AUTO_PADRAO_MIN } from '@macuxi/ui/web';
import { hojeNoFuso } from './hoje';
import { clienteDaCarteira, donosDeRotaDaHierarquia, equipesDaHierarquia, paraRouteDay, pontoDaBase } from './rotas-api';

export const qk = {
  me: ['me'] as const,
  routes: (f: object) => ['routes', f] as const,
  sellerCustomers: (sellerId: string) => ['customers', 'seller', sellerId] as const,
  hierarquia: ['core', 'hierarquia'] as const,
};

/** Lê `GET /v1/core/perfis` (perfis-v2); `chamar` é injetável para teste e para as telas que montam as próprias chamadas. */
export const lerPerfisV2 = async (chamar: typeof api = api) => PerfilListaRespostaV2Schema.parse(await chamar<unknown>('/core/perfis')).itens;
/** Lê `GET /v1/core/perfis/opcoes` (perfis ativos do cadastro de usuário, sem `base`); mesmo leitor para a tela e para o teste. */
export const lerPerfilOpcoesV2 = async (chamar: typeof api = api) => PerfilOpcoesRespostaV2Schema.parse(await chamar<unknown>('/core/perfis/opcoes')).itens;
export const usePerfisV2 = () => useQuery({ queryKey: ['core', 'perfis'], queryFn: () => lerPerfisV2() });

/** Os 7 perfis padrão como modelo, para "Copiar permissões de…" (`GET /core/perfis/modelos`). */
export const useModelosDePerfil = () =>
  useQuery({ queryKey: ['core', 'modelos-de-perfil'], queryFn: async () => ModelosDePerfilRespostaSchema.parse(await api('/core/perfis/modelos')).itens, staleTime: 5 * 60_000 });

function useAuthed() {
  return useSession().status === 'authenticated';
}

/**
 * Quem está logado, sem chamar `/v1/me` (rota só da Fase M): o fuso do tenant vem da sessão do login real
 * (`SessaoResposta.tenant.fuso`, RN-CORE-11) e o "hoje" é a data nesse fuso. Mesmo formato de leitura de antes.
 */
export function useMe() {
  const sessao = useSession<{ fuso?: string }>();
  const fuso = sessao.user?.fuso || 'America/Manaus';
  const data = useMemo(() => ({ today: hojeNoFuso(new Date(), fuso), tenant: { timezone: fuso } }), [fuso]);
  return { data, isPending: sessao.status === 'loading', isError: false as const };
}

export interface RoutesResponse {
  /** RN-CORE-75: a base de cada vendedor da lista (`null` = sem base). */
  bases: Record<string, BaseNoMapa | null>;
  /** Semana útil e feriados do tenant para a lista de dias (RN-CORE-76, D3). */
  calendario: CalendarioRotas | null;
  items: RouteDay[];
}

export interface RoutesFilter {
  from: string;
  to: string;
  seller_id: string;
  team_id: string;
}

/** Hierarquia do Core (T-0018): uma só chamada (`qk.hierarquia`); cada tela deriva dela, por `select`, a equipe de campo ou os donos de rota. */
function useHierarquia<T>(select: (membros: MembroHierarquia[]) => T) {
  const enabled = useAuthed();
  return useQuery({
    queryKey: qk.hierarquia,
    queryFn: () => api<unknown>('/core/equipe/hierarquia').then((r) => HierarquiaEquipeSchema.parse(r).membros),
    select,
    enabled,
    staleTime: 5 * 60_000,
  });
}
/** Equipe de campo (vendedores e promotores) e "equipes" (o supervisor de cada um). */
const useEquipeDeCampo = <T,>(select: (e: ReturnType<typeof equipesDaHierarquia>) => T) => useHierarquia((m) => select(equipesDaHierarquia(m)));
/** Donos de rota (Operação › Rotas): a equipe de campo e o supervisor (T-0187, P1 A). */
const useDonosDeRota = <T,>(select: (e: ReturnType<typeof donosDeRotaDaHierarquia>) => T) => useHierarquia((m) => select(donosDeRotaDaHierarquia(m)));
export const useSellersDeRota = () => useDonosDeRota((e) => e.sellers);
export const useTeamsDeRota = () => useDonosDeRota((e) => e.teams);
export const useSellersDeCampo = () => useEquipeDeCampo((e) => e.sellers);
export const useTeamsDeCampo = () => useEquipeDeCampo((e) => e.teams);
/** Papel do vínculo da carteira por usuário (o do perfil, premissa da T-0017). */
export const usePapeisDeCampo = () => useEquipeDeCampo((e) => e.papeis);

/** "Hoje" (AAAA-MM-DD) no fuso do tenant da sessão, lido no momento da chamada (RN-CORE-11; nunca a data UTC). */
export function useHojeDoTenant(): () => string {
  const fuso = useMe().data.tenant.timezone;
  return useCallback(() => hojeNoFuso(new Date(), fuso), [fuso]);
}


/**
 * Rotas do período (até 62 dias) de `GET /v1/core/rotas`, no formato do editor. Sem filtro de usuário, as dos
 * usuários visíveis (a API filtra pelo escopo, RN-CORE-04). Atualiza a cada `sync_auto_min` (30 min) ou pelo botão Atualizar da página (RN-CORE-23).
 */
export function useRoutes(f: RoutesFilter, enabled = true) {
  const authed = useAuthed();
  const hojeIso = useHojeDoTenant();
  return useQuery({
    queryKey: qk.routes(f),
    queryFn: async ({ signal }): Promise<RoutesResponse> => {
      const r = await api<unknown>('/core/rotas', { query: { de: f.from, ate: f.to, ...(f.seller_id ? { usuario_id: f.seller_id } : {}) }, signal });
      const hoje = hojeIso();
      const lista = RotasListaSchema.parse(r);
      return { bases: lista.bases, calendario: lista.calendario ?? null, items: lista.itens.map((i) => paraRouteDay(i, hoje, pontoDaBase(lista.bases[i.usuario_id]))) };
    },
    enabled: authed && enabled && !!f.from,
    refetchInterval: intervaloSyncAutoMs(SYNC_AUTO_PADRAO_MIN), // RN-CORE-23 item 6: sync_auto_min (30, mín. 15); o botão Atualizar cobre o resto
    placeholderData: (prev) => prev,
  });
}

/** Carteira vigente do usuário (com lat/lng) para incluir clientes na rota. */
export function useSellerCustomers(sellerId: string | null) {
  const enabled = useAuthed() && !!sellerId;
  const hojeIso = useHojeDoTenant();
  return useQuery({
    queryKey: qk.sellerCustomers(sellerId ?? ''),
    queryFn: ({ signal }) => api<unknown>(`/core/usuarios/${encodeURIComponent(sellerId ?? '')}/clientes`, { signal }).then((r) => CarteiraDoUsuarioRespostaSchema.parse(r).itens.map((c) => clienteDaCarteira(c, hojeIso()))),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/**
 * Carteira do usuário (a lista inteira) de `GET /v1/core/usuarios/:id/clientes`: a tela Carteira, a janela "Transferir carteira" e a aba
 * Carteira do usuário leem a mesma chave e o mesmo formato (lista); quem precisa só da contagem usa `.length`.
 */
export function useCarteiraDoUsuario(usuarioId: string, enabled = true) {
  return useQuery({
    queryKey: ['core', 'carteira-do-usuario', usuarioId],
    queryFn: async () => CarteiraDoUsuarioRespostaSchema.parse(await api<unknown>(`/core/usuarios/${usuarioId}/clientes`)).itens,
    enabled: enabled && usuarioId !== '',
  });
}
