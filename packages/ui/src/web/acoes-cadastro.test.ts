import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { classesDaAcaoEscrita, classesDoBotaoAcoes, classesDoItemDoMenu, formaDoMenu } from './acoes-cadastro';
import { AcaoEscrita, MenuAcoes } from './menu-acoes';

const lista = (c: string) => c.split(/\s+/);

// T-0213, F10 (manual da marca §4.3) e T-0224 item 14 ("Ações ▾" explícito na variante 'acoes').
describe('formaDoMenu', () => {
  it('sem ação, nada', () => {
    expect(formaDoMenu(0, 'linha')).toBe('nada');
    expect(formaDoMenu(0, 'acoes')).toBe('nada');
    expect(formaDoMenu(0)).toBe('nada');
  });
  it('linha e rodapé: 1 ação escrita, 2 ou mais no menu', () => {
    for (const v of ['linha', 'rodape'] as const) {
      expect(formaDoMenu(1, v)).toBe('escrita');
      expect(formaDoMenu(2, v)).toBe('menu');
      expect(formaDoMenu(5, v)).toBe('menu');
    }
  });
  it('variante acoes (T-0224 item 14) é sempre menu mesmo com 1 ação', () => {
    expect(formaDoMenu(1, 'acoes')).toBe('menu');
    expect(formaDoMenu(2, 'acoes')).toBe('menu');
  });
  it('o "⋯" de antes (icone, o padrão) continua menu mesmo com 1 ação: nada muda para quem já usa', () => {
    expect(formaDoMenu(1)).toBe('menu');
    expect(formaDoMenu(1, 'icone')).toBe('menu');
  });
});

describe('MenuAcoes com variante explícita Ações ▾ (T-0224)', () => {
  const umaAcao = [{ id: 'ver', rotulo: 'Visualizar log', aoEscolher: () => undefined }];
  it('variante="acoes" e sempreMenu renderizam o botão explícito "Ações ▾" mesmo com 1 ação', () => {
    const html = renderToStaticMarkup(createElement(MenuAcoes, { acoes: umaAcao, variante: 'acoes', rotulo: 'Ações de Clientes', testId: 'clientes.acoes' }));
    expect(html).toContain('data-testid="clientes.acoes"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('>Ações</span>');
    expect(html).toContain('<svg');

    const sempre = renderToStaticMarkup(createElement(MenuAcoes, { acoes: umaAcao, variante: 'linha', sempreMenu: true, rotulo: 'Ações de Clientes' }));
    expect(sempre).toContain('aria-haspopup="menu"');
    expect(sempre).toContain('>Ações</span>');
  });
});

describe('botão "Ações ▾" (componentes.md §5.7)', () => {
  it('secundário: branco, texto ink, borda field, peso 500', () => {
    const c = lista(classesDoBotaoAcoes('linha'));
    expect(c).toEqual(expect.arrayContaining(['bg-surface', 'text-ink', 'border', 'border-field', 'font-medium']));
    expect(c).not.toContain('font-semibold');
  });
  it('linha 36 px; rodapé 42 px, a altura do "+ Novo"; abaixo de 768 px, 44 px nos dois', () => {
    expect(lista(classesDoBotaoAcoes('linha'))).toContain('h-9');
    expect(lista(classesDoBotaoAcoes('rodape'))).toContain('h-[42px]');
    for (const v of ['linha', 'rodape'] as const) expect(lista(classesDoBotaoAcoes(v))).toContain('max-md:h-11');
  });
  it('aberto: fundo Névoa', () => {
    expect(lista(classesDoBotaoAcoes('rodape', true))).toContain('bg-neutral-soft');
    expect(lista(classesDoBotaoAcoes('rodape', true))).not.toContain('bg-surface');
  });
});

describe('ação escrita no lugar do menu', () => {
  it('na linha: link Azul noite 600; perigo em vermelho; alvo de 44 px abaixo de 768 px', () => {
    const c = lista(classesDaAcaoEscrita('linha'));
    expect(c).toEqual(expect.arrayContaining(['text-accent-ink', 'font-semibold', 'whitespace-nowrap', 'max-md:min-h-11']));
    const p = lista(classesDaAcaoEscrita('linha', true));
    expect(p).toContain('text-danger');
    expect(p).not.toContain('text-accent-ink');
  });
  it('no rodapé: botão secundário de 42 px (44 px abaixo de 768 px)', () => {
    const c = lista(classesDaAcaoEscrita('rodape'));
    expect(c).toEqual(expect.arrayContaining(['h-[42px]', 'max-md:h-11', 'border-field', 'bg-surface', 'text-ink']));
    const p = lista(classesDaAcaoEscrita('rodape', true));
    expect(p).toContain('text-danger');
    expect(p).not.toContain('text-ink');
  });
});

describe('item do menu aberto', () => {
  it('comum: ink 500, hover e foco Névoa com anel Azul noite', () => {
    const c = lista(classesDoItemDoMenu(false, false));
    expect(c).toEqual(expect.arrayContaining(['text-ink', 'font-medium', 'hover:bg-neutral-soft', 'focus-visible:bg-neutral-soft', 'focus-visible:outline-accent', 'max-md:h-11']));
  });
  it('perigo: vermelho com hover danger-soft; o traço só quando vem depois de item comum', () => {
    const c = lista(classesDoItemDoMenu(true, true));
    expect(c).toEqual(expect.arrayContaining(['text-danger', 'hover:bg-danger-soft', 'border-t', 'border-line']));
    expect(lista(classesDoItemDoMenu(true, false))).not.toContain('border-t');
  });
});

describe('AcaoEscrita', () => {
  const acao = { id: 'excluir', rotulo: 'Excluir', aoEscolher: () => undefined, perigo: true };
  type No = { props: Record<string, unknown> };
  it('na linha, o leitor de tela ouve a ação e o registro', () => {
    const no = AcaoEscrita({ acao, variante: 'linha', nome: 'Rodoviária Norte' }) as unknown as No;
    expect(no.props['aria-label']).toBe('Excluir Rodoviária Norte');
    expect(no.props.className).toBe(classesDaAcaoEscrita('linha', true));
  });
  it('sem registro (rodapé), o nome é o próprio texto', () => {
    expect((AcaoEscrita({ acao, variante: 'rodape' }) as unknown as No).props['aria-label']).toBeUndefined();
  });
});
