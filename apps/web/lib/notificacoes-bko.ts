/**
 * T-0217 (desenho docs/desenho/T-0217.md §6.1 e §7; RN-CORE-93 e RN-CORE-94): sino de notificações do BKO. Puro, para teste:
 * caminhos das rotas do Core, o destino do `link` do item e as trocas da página no cache depois de marcar como lida. A regra
 * do lido é da API; aqui só se espelha o que ela devolveu.
 */
import {
  CAMINHO_NOTIFICACOES_BKO,
  linkComunicadoValido,
  type ItemNotificacao,
  type PaginaNotificacoes,
} from '@macuxi/platform-sdk';
import { TEXTOS_SINO } from '@macuxi/ui/web';

import { INICIO_DO_BKO } from './portal';

/** Página "Ver todas" do BKO. */
export const PAGINA_NOTIFICACOES = `${INICIO_DO_BKO}/notificacoes`;

/** Rotas do Core, relativas ao `/v1` (como o `api()` do BKO chama). */
export const ROTAS_NOTIFICACOES = {
  pagina: `/core/${CAMINHO_NOTIFICACOES_BKO}`,
  lida: (id: string) => `/core/${CAMINHO_NOTIFICACOES_BKO}/${encodeURIComponent(id)}/lida`,
  todas: `/core/${CAMINHO_NOTIFICACOES_BKO}/lidas`,
} as const;

/** Itens que o painel do sino pede; a página "Ver todas" usa o padrão da API (20). */
export const LIMITE_DO_SINO = 5;

/** Chave do cache: o sino e a página ficam sob o mesmo prefixo (marcar numa atualiza a outra). */
export const CHAVE_NOTIFICACOES = ['core', 'notificacoes-bko'] as const;

/** Título e vazio são os do sino (`TEXTOS_SINO` do kit): a página "Ver todas" fala igual ao painel. */
export const TEXTOS_NOTIFICACOES = {
  titulo: TEXTOS_SINO.titulo,
  falha: 'Não foi possível carregar as notificações.',
  vazio: TEXTOS_SINO.vazio,
  carregarMais: 'Carregar mais',
  carregando: 'Carregando…',
} as const;

export type DestinoDoLink = { tipo: 'interno'; href: string } | { tipo: 'externo'; href: string };

/** Para onde o item leva: rota interna (no próprio BKO) ou `https://` (nova aba). Sem link ou link fora da régua: fica onde está. */
export function destinoDoLink(link: string | null): DestinoDoLink | null {
  if (!link || !linkComunicadoValido(link)) return null;
  return link.startsWith('/') ? { tipo: 'interno', href: link } : { tipo: 'externo', href: link };
}

/** A página com o item marcado como lido (a contagem desce só se ele estava não lido). */
export function comItemLido(pagina: PaginaNotificacoes, id: string): PaginaNotificacoes {
  const alvo = pagina.itens.find((i) => i.id === id);
  if (!alvo || alvo.lida) return pagina;
  return {
    ...pagina,
    itens: pagina.itens.map((i): ItemNotificacao => (i.id === id ? { ...i, lida: true } : i)),
    nao_lidas: Math.max(0, pagina.nao_lidas - 1),
  };
}

/** A página com tudo lido (resposta do "Marcar todas como lidas": `nao_lidas` 0). */
export function comTodasLidas(pagina: PaginaNotificacoes): PaginaNotificacoes {
  return { ...pagina, itens: pagina.itens.map((i) => (i.lida ? i : { ...i, lida: true })), nao_lidas: 0 };
}

/** Itens das páginas carregadas, na ordem, sem repetir (`id`). */
export function juntarPaginas(paginas: readonly PaginaNotificacoes[]): ItemNotificacao[] {
  const vistos = new Set<string>();
  const itens: ItemNotificacao[] = [];
  for (const p of paginas)
    for (const i of p.itens) {
      if (vistos.has(i.id)) continue;
      vistos.add(i.id);
      itens.push(i);
    }
  return itens;
}
