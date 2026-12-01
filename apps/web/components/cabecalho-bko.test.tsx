/**
 * Cabeçalho do BKO (T-0216, CAB-F1), renderizado com `react-dom/server`: faixa Azul noite de 64 px fixa no topo, logo a 28 px (24 px
 * abaixo de 768 px), data vazia no servidor (o relógio entra no navegador, sem hidratação divergente), trilha com o grupo como link
 * e a tela atual sem link, o encaixe vazio do sino e o menu do usuário. Medidas reais no print (apps/web/docs/prints/cabecalho-bko).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

const render = (props: Partial<Parameters<typeof CabecalhoBko>[0]> = {}) =>
  renderToStaticMarkup(<CabecalhoBko empresa="Distribuidora Uma" trilha={[{ rotulo: 'Cadastros', href: '/clientes' }, { rotulo: 'Vendedores' }]} menuUsuario={<span data-testid="menu" />} {...props} />);

describe('cabeçalho do BKO', () => {
  it('landmark header na faixa Azul noite, 64 px, fixo no topo acima do miolo', () => {
    const classes = /data-testid="cabecalho-bko" class="([^"]*)"/.exec(render())?.[1]?.split(' ') ?? [];
    expect(classes).toEqual(expect.arrayContaining(['fixed', 'top-0', 'inset-x-0', 'z-40', 'h-16', 'bg-faixa', 'text-white']));
    expect(render()).toMatch(/^<header /);
  });

  it('logo A a 28 px (24 px abaixo de 768 px), encostado na borda', () => {
    const html = render();
    expect(html).toMatch(/<img src="data:image\/svg\+xml[^"]*" alt="Macuxi Força de Vendas" width="130" height="28" class="block h-6 w-auto shrink-0 md:h-7"/);
    expect(/data-testid="cabecalho-bko" class="([^"]*)"/.exec(html)?.[1]).toContain('pl-2');
  });

  it('data vazia no servidor (o relógio entra no navegador)', () => {
    expect(render()).toMatch(/data-testid="cabecalho-bko.data"[^>]*><\/p>/);
  });

  it('trilha: nav "Trilha da tela", o grupo como link e a tela atual sem link, em negrito e aria-current', () => {
    const html = render();
    expect(html).toContain('<nav aria-label="Trilha da tela"');
    expect(html).toMatch(/<a href="\/clientes" class="[^"]*text-faixa-texto[^"]*">Cadastros<\/a>/);
    expect(html).toContain('<span aria-hidden="true" class="hidden px-1 sm:inline">›</span>');
    expect(html).toContain('<span aria-current="page" class="truncate font-semibold text-white">Vendedores</span>');
    expect(html).not.toContain('href="/vendedores"');
  });

  it('sem trilha (tela fora do menu): sem o nav', () => {
    expect(render({ trilha: [] })).not.toContain('Trilha da tela');
  });

  it('encaixe do sino vazio (não ocupa largura) e o menu do usuário à direita', () => {
    const html = render();
    expect(html).toContain('<div data-testid="cabecalho-bko.sino" class="shrink-0 empty:hidden"></div><span data-testid="menu"></span></header>');
    expect(render({ sino: <button type="button">sino</button> })).toContain('<div data-testid="cabecalho-bko.sino" class="shrink-0 empty:hidden"><button type="button">sino</button></div>');
  });

  it('T-0224, 390 px: nada passa da borda (data e trilha numa linha com reticências; abaixo de 640 px só a tela atual na trilha)', () => {
    const html = render({ trilha: [{ rotulo: 'Parâmetros', href: '/parametros' }, { rotulo: 'Perfis de acesso e permissões dos usuários' }] });
    const classes = (testId: string) => new RegExp(`data-testid="${testId.replace('.', '\\.')}" class="([^"]*)"`).exec(html)?.[1]?.split(' ') ?? [];
    // a data curta (Seg., 30 nov. 2026 - 20:14) não quebra em 2 linhas: uma linha só, o dia com reticências e a hora inteira
    expect(classes('cabecalho-bko.data')).toEqual(expect.arrayContaining(['flex', 'min-w-0', 'whitespace-pre']));
    const fonte = readFileSync(fileURLToPath(new URL('./cabecalho-bko.tsx', import.meta.url)), 'utf8');
    expect(fonte).toContain('<span className="min-w-0 truncate sm:hidden">{data.diaCurto}</span>');
    expect(fonte).toContain('<span className="shrink-0 sm:hidden">{` - ${data.hora}`}</span>');
    expect(fonte).toContain('<span className="hidden min-w-0 truncate sm:block">{data.longa}</span>');
    // o bloco data/trilha é o único que encolhe; sino e menu do usuário ficam inteiros
    expect(html).toMatch(/<div class="ml-1 flex min-w-0 flex-1 flex-col sm:ml-3\.5">/);
    expect(classes('cabecalho-bko.sino')).toContain('shrink-0');
    expect(classes('cabecalho-bko.trilha')).toContain('min-w-0');
    // níveis anteriores e a seta somem abaixo de 640 px; a tela atual encolhe com reticências
    expect(html).toContain('<li class="items-center hidden shrink-0 sm:flex"><a href="/parametros"');
    expect(html).toContain('<li class="items-center flex min-w-0"><span aria-hidden="true" class="hidden px-1 sm:inline">›</span><span aria-current="page" class="truncate font-semibold text-white">');
  });
});
