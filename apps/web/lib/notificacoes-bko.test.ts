/**
 * T-0217 (desenho docs/desenho/T-0217.md §6.1 e §7; RN-CORE-94): regras puras do sino do BKO: rotas do Core, destino do link,
 * trocas da página no cache depois de marcar como lida e a trilha "Notificações" da página "Ver todas".
 */
import type { ItemNotificacao, PaginaNotificacoes } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';

import { trilhaDoMenu } from './cabecalho-bko';
import { comItemLido, comTodasLidas, destinoDoLink, juntarPaginas, PAGINA_NOTIFICACOES, ROTAS_NOTIFICACOES } from './notificacoes-bko';

const item = (n: number, lida = false): ItemNotificacao => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  tipo: 'aviso',
  titulo: `Aviso ${n}`,
  texto: '',
  link: null,
  publicado_em: '2026-11-30T18:00:00.000Z',
  lida,
});
const pagina = (itens: ItemNotificacao[], nao_lidas: number): PaginaNotificacoes => ({ itens, nao_lidas, proximo_cursor: null });

describe('rotas do Core e página', () => {
  it('relativas ao /v1, como o api() do BKO chama', () => {
    expect(ROTAS_NOTIFICACOES.pagina).toBe('/core/notificacoes/bko');
    expect(ROTAS_NOTIFICACOES.lida('a b')).toBe('/core/notificacoes/bko/a%20b/lida');
    expect(ROTAS_NOTIFICACOES.todas).toBe('/core/notificacoes/bko/lidas');
    expect(PAGINA_NOTIFICACOES).toBe('/bko/notificacoes');
  });

  it('trilha da página "Ver todas" = "Notificações"', () => {
    expect(trilhaDoMenu([], null, PAGINA_NOTIFICACOES)).toEqual([{ rotulo: 'Notificações' }]);
    expect(trilhaDoMenu([], null, '/bko/outra')).toEqual([]);
  });
});

describe('destino do link', () => {
  it('rota interna pelo router; https em nova aba; sem link ou fora da régua, fica', () => {
    expect(destinoDoLink('/bko/apps')).toEqual({ tipo: 'interno', href: '/bko/apps' });
    expect(destinoDoLink('https://macuxi.com.br/novidades')).toEqual({ tipo: 'externo', href: 'https://macuxi.com.br/novidades' });
    expect(destinoDoLink(null)).toBeNull();
    expect(destinoDoLink('//evil.com')).toBeNull();
    expect(destinoDoLink('javascript:alert(1)')).toBeNull();
    expect(destinoDoLink('http://x.com')).toBeNull();
  });
});

describe('cache depois de marcar (RN-CORE-94)', () => {
  it('um item: fica lido e a contagem desce só se ele estava não lido', () => {
    const p = pagina([item(1), item(2, true)], 4);
    const depois = comItemLido(p, item(1).id);
    expect(depois.itens.map((i) => i.lida)).toEqual([true, true]);
    expect(depois.nao_lidas).toBe(3);
    expect(comItemLido(depois, item(1).id)).toBe(depois);
    expect(comItemLido(p, item(9).id)).toBe(p);
    expect(comItemLido(pagina([item(1)], 0), item(1).id).nao_lidas).toBe(0);
  });

  it('todas: tudo lido e nao_lidas 0', () => {
    const depois = comTodasLidas(pagina([item(1), item(2)], 7));
    expect(depois.itens.every((i) => i.lida)).toBe(true);
    expect(depois.nao_lidas).toBe(0);
  });

  it('juntar páginas na ordem, sem repetir', () => {
    expect(juntarPaginas([pagina([item(1), item(2)], 2), pagina([item(2), item(3)], 2)]).map((i) => i.titulo)).toEqual(['Aviso 1', 'Aviso 2', 'Aviso 3']);
    expect(juntarPaginas([])).toEqual([]);
  });
});
