/**
 * Cabeçalho do BKO (T-0216, CAB-F1), renderizado com `react-dom/server`: faixa Azul noite de 64 px fixa no topo, logo a 28 px (24 px
 * abaixo de 768 px), data vazia no servidor (o relógio entra no navegador, sem hidratação divergente), trilha com o grupo como link
 * e a tela atual sem link, o encaixe vazio do sino e o menu do usuário. Medidas reais no print (apps/web/docs/prints/cabecalho-bko).
 */
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _p, ...resto }: { children: ReactNode; href: string; prefetch?: boolean } & Record<string, unknown>) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const { CabecalhoBko } = await import('./cabecalho-bko');
const { TrilhaBko } = await import('./trilha-bko');
const { SRC_LOGO_NEGATIVO_GRAFITE, SRC_LOGO_NEGATIVO_HORIZONTAL } = await import('@/lib/logo-marca');

const render = (props: Partial<Parameters<typeof CabecalhoBko>[0]> = {}) =>
  renderToStaticMarkup(<CabecalhoBko empresa="Distribuidora Uma" menuUsuario={<span data-testid="menu" />} {...props} />);

describe('cabeçalho do BKO', () => {
  it('landmark header na faixa Azul noite, 64 px, fixo no topo acima do miolo', () => {
    const classes = /data-testid="cabecalho-bko" class="([^"]*)"/.exec(render())?.[1]?.split(' ') ?? [];
    expect(classes).toEqual(expect.arrayContaining(['fixed', 'top-0', 'inset-x-0', 'z-40', 'h-16', 'bg-faixa', 'text-white']));
    expect(render()).toMatch(/^<header /);
  });

  it('logo A a 28 px (24 px abaixo de 768 px), encostado na borda, usando SRC_LOGO_NEGATIVO_HORIZONTAL na faixa Azul noite (SYS-01)', () => {
    const html = render();
    expect(html).toMatch(/<img src="data:image\/svg\+xml[^"]*" alt="Macuxi Força de Vendas" width="130" height="28" class="block h-6 w-auto shrink-0 md:h-7"/);
    expect(html).toContain(SRC_LOGO_NEGATIVO_HORIZONTAL);
    expect(html).not.toContain(SRC_LOGO_NEGATIVO_GRAFITE);
    expect(/data-testid="cabecalho-bko" class="([^"]*)"/.exec(html)?.[1]).toContain('pl-2');
  });

  it('data vazia no servidor (o relógio entra no navegador)', () => {
    expect(render()).toMatch(/data-testid="cabecalho-bko.data"[^>]*><\/p>/);
  });

  it('T-0230: a barra superior azul escura não renderiza a trilha (a trilha fica em TrilhaBko no topo do <main>)', () => {
    const html = render({ trilha: [{ rotulo: 'Empresa', href: '/empresa/dados' }, { rotulo: 'Licenças' }] });
    expect(html).not.toContain('Trilha da tela');
  });

  it('TrilhaBko (T-0230): nav "Trilha da tela" no topo do conteúdo, nível pai clicável e atual em negrito Azul noite', () => {
    const html = renderToStaticMarkup(<TrilhaBko niveis={[{ rotulo: 'Cadastros', href: '/clientes' }, { rotulo: 'Vendedores' }]} />);
    expect(html).toContain('<nav aria-label="Trilha da tela" data-testid="trilha-bko"');
    expect(html).toMatch(/<a href="\/clientes" class="[^"]*text-texto-apoio[^"]*underline[^"]*">Cadastros<\/a>/);
    expect(html).toContain('<span aria-hidden="true" class="text-texto-apoio">›</span>');
    expect(html).toContain('<span aria-current="page" class="truncate font-semibold text-accent-ink">Vendedores</span>');
    expect(html).not.toContain('href="/vendedores"');
    expect(renderToStaticMarkup(<TrilhaBko niveis={[]} />)).toBe('');
  });

  it('encaixe do sino vazio (não ocupa largura) e o menu do usuário à direita', () => {
    const html = render();
    expect(html).toContain('<div data-testid="cabecalho-bko.sino" class="shrink-0 empty:hidden"></div><span data-testid="menu"></span></header>');
    expect(render({ sino: <button type="button">sino</button> })).toContain('<div data-testid="cabecalho-bko.sino" class="shrink-0 empty:hidden"><button type="button">sino</button></div>');
  });

  it('T-0224 / T-0236 / Paridade ERP, 390 e 640 px: nada passa da borda (overflow-x-clip, pr-3, data oculta até 640 px com hidden min-[641px]:flex, selo opcional; sino e menu inteiros)', () => {
    const html = render({ selo: <span data-testid="selo">Plataforma</span> });
    const classes = (testId: string) => new RegExp(`data-testid="${testId.replace('.', '\\.')}" class="([^"]*)"`).exec(html)?.[1]?.split(' ') ?? [];
    expect(classes('cabecalho-bko')).toEqual(expect.arrayContaining(['overflow-x-clip', 'pr-3', 'w-full', 'max-w-full']));
    expect(classes('cabecalho-bko.data')).toEqual(expect.arrayContaining(['hidden', 'min-[641px]:flex', 'min-w-0', 'max-w-full', 'overflow-hidden', 'whitespace-pre']));
    expect(classes('cabecalho-bko.data')).not.toContain('max-[640px]:hidden');
    expect(classes('cabecalho-bko.data')).not.toContain('sm:flex');
    expect(html).toContain('data-testid="selo"');
    expect(html).toMatch(/<div class="ml-0\.5 flex min-w-0 flex-1 items-center overflow-hidden sm:ml-3\.5">/);
    expect(classes('cabecalho-bko.sino')).toContain('shrink-0');
  });
});
