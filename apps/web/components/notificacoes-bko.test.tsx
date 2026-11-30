/**
 * T-0217: sino do cabeçalho do BKO e página "Ver todas", renderizados com `react-dom/server` (dados no cache do React Query).
 * Abrir, Esc, foco, marcar todas e "Ver todas" estão no e2e (`apps/web/e2e/bko-sino.spec.ts`).
 */
import type { ItemNotificacao, PaginaNotificacoes } from '@macuxi/platform-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock('@/lib/session', () => ({ useSessao: () => ({ status: 'authenticated', user: { fuso: 'America/Manaus' } }) }));

const { PaginaNotificacoesBko, SinoBko } = await import('./notificacoes-bko');

const item = (n: number, lida = false, texto = ''): ItemNotificacao => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  tipo: 'versao',
  titulo: `Macuxi ERP 0.3.${n} no ar`,
  texto,
  link: null,
  publicado_em: '2026-11-28T13:10:00.000Z',
  lida,
});

function comCache(preencher: (qc: QueryClient) => void, filho: ReactNode): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  preencher(qc);
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{filho}</QueryClientProvider>);
}
const sino = (p: PaginaNotificacoes | undefined) => comCache((qc) => p && qc.setQueryData(['core', 'notificacoes-bko', 'sino'], p), <SinoBko fuso="America/Manaus" />);

describe('sino do cabeçalho', () => {
  it('com não lidas: ponto aceso e aria-label com a contagem, painel fechado', () => {
    const html = sino({ itens: [item(1), item(2)], nao_lidas: 2, proximo_cursor: null });
    expect(html).toContain('aria-label="Notificações, 2 não lidas"');
    expect(html).toContain('data-ponto-sino');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="dialog"');
  });

  it('sem não lidas ou sem resposta ainda: sem ponto', () => {
    expect(sino({ itens: [item(1, true)], nao_lidas: 0, proximo_cursor: null })).not.toContain('data-ponto-sino');
    const vazio = sino(undefined);
    expect(vazio).toContain('aria-label="Notificações"');
    expect(vazio).not.toContain('data-ponto-sino');
  });
});

describe('página "Ver todas"', () => {
  const infinita = (pages: PaginaNotificacoes[]) => (qc: QueryClient) =>
    qc.setQueryData(['core', 'notificacoes-bko', 'pagina'], { pages, pageParams: pages.map((_, i) => (i === 0 ? undefined : `c${i}`)) });

  it('título só, a mesma linha do painel e "Carregar mais" com próxima página', () => {
    const html = comCache(infinita([{ itens: [item(1, false, 'Cabeçalho com data.'), item(2, true)], nao_lidas: 1, proximo_cursor: `2026-11-28T13:10:00.000Z~${item(2).id}` }]), <PaginaNotificacoesBko />);
    const texto = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(texto.startsWith('Notificações Não lida: Macuxi ERP 0.3.1 no ar Nova versão Cabeçalho com data. 28/11')).toBe(true);
    expect(html.match(/data-notificacao=/g)).toHaveLength(2);
    expect(html).toContain('data-testid="notificacoes.mais"');
  });

  it('última página: sem "Carregar mais"; vazia: "Nenhuma notificação."', () => {
    expect(comCache(infinita([{ itens: [item(1)], nao_lidas: 1, proximo_cursor: null }]), <PaginaNotificacoesBko />)).not.toContain('notificacoes.mais');
    expect(comCache(infinita([{ itens: [], nao_lidas: 0, proximo_cursor: null }]), <PaginaNotificacoesBko />)).toContain('Nenhuma notificação.');
  });
});
