import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { classesDaAcaoEscrita, classesDoBotaoAcoes, classesDoItemDoMenu, formaDoMenu } from './acoes-cadastro';
import { AcaoEscrita, MenuAcoes } from './menu-acoes';

import { TabelaDados } from './tabela-dados-componente';

const lista = (c: string) => c.split(/\s+/);

// T-0213, T-0224 e T-0233 ("Ações ▾" obrigatório em 100% das tabelas mesmo com 1 ação).
describe('formaDoMenu', () => {
  it('sem ação, nada', () => {
    expect(formaDoMenu(0, 'linha')).toBe('nada');
    expect(formaDoMenu(0, 'acoes')).toBe('nada');
    expect(formaDoMenu(0, 'rodape')).toBe('nada');
    expect(formaDoMenu(0)).toBe('nada');
  });
  it('rodapé: 1 ação escrita, 2 ou mais no menu', () => {
    expect(formaDoMenu(1, 'rodape')).toBe('escrita');
    expect(formaDoMenu(2, 'rodape')).toBe('menu');
    expect(formaDoMenu(5, 'rodape')).toBe('menu');
  });
  it('T-0233: variantes de linha de tabela (linha e acoes) são SEMPRE menu mesmo com 1 ação', () => {
    for (const v of ['linha', 'acoes'] as const) {
      expect(formaDoMenu(1, v)).toBe('menu');
      expect(formaDoMenu(2, v)).toBe('menu');
    }
  });
  it('o "⋯" de antes (icone, o padrão) continua menu mesmo com 1 ação', () => {
    expect(formaDoMenu(1)).toBe('menu');
    expect(formaDoMenu(1, 'icone')).toBe('menu');
  });
});

describe('MenuAcoes e TabelaDados (T-0232 + T-0233)', () => {
  const umaAcao = [{ id: 'ver', rotulo: 'Visualizar log', aoEscolher: () => undefined }];
  it('variante="acoes" e variante="linha" renderizam o botão explícito "Ações ▾" mesmo com 1 ação', () => {
    for (const variante of ['acoes', 'linha'] as const) {
      const html = renderToStaticMarkup(createElement(MenuAcoes, { acoes: umaAcao, variante, rotulo: 'Ações de Clientes', testId: 'clientes.acoes' }));
      expect(html).toContain('data-testid="clientes.acoes"');
      expect(html).toContain('aria-haspopup="menu"');
      expect(html).toContain('>Ações</span>');
      expect(html).toContain('<svg');
    }
  });
  it('TabelaDados unifica acaoPrincipal + acoesExtras num único botão "Ações ▾" e usa table-auto sem truncar cabeçalho', () => {
    const html = renderToStaticMarkup(
      createElement(TabelaDados<{ id: string; nome: string; total: number }>, {
        colunas: [
          { id: 'nome', titulo: 'Entidade', celula: (l) => l.nome, texto: (l) => l.nome },
          { id: 'total', titulo: 'Linhas integradas', numero: true, celula: (l) => String(l.total) },
        ],
        linhas: [{ id: '1', nome: 'Clientes', total: 42 }],
        chave: (l) => l.id,
        rotulo: 'Entidades',
        acaoPrincipal: () => ({ id: 'editar', rotulo: 'Editar', aoEscolher: () => undefined }),
        acoesExtras: () => [{ id: 'inativar', rotulo: 'Inativar', perigo: true, aoEscolher: () => undefined }],
        testId: 'teste',
      }),
    );
    expect(html).toContain('table-auto');
    expect(html).not.toContain('table-fixed');
    expect(html).toContain('>Ações</span>');
    expect(html).toContain('data-testid="teste.acoes.1"');
    // Não renderiza links soltos "Editar" nem "Inativar" fora do menu dropdown
    expect(html).not.toContain('>Editar</button>');
    expect(html).not.toContain('>Inativar</button>');
  });
});

describe('botão "Ações ▾" (componentes.md §5.7)', () => {
  it('secundário: branco, texto ink, borda field, peso 500', () => {
    const c = lista(classesDoBotaoAcoes('linha'));
    expect(c).toEqual(expect.arrayContaining(['bg-surface', 'text-ink', 'border', 'border-field', 'font-medium']));
    expect(c).not.toContain('font-semibold');
  });
  it('linha compacto (h-7 px-2.5 text-[12px]); rodapé 34 px (44 px no celular), a altura do "+ Novo"; abaixo de 768 px, 44 px nos dois', () => {
    expect(lista(classesDoBotaoAcoes('linha'))).toEqual(expect.arrayContaining(['h-7', 'px-2.5', 'text-[12px]', 'whitespace-nowrap']));
    expect(lista(classesDoBotaoAcoes('rodape'))).toContain('h-[34px]');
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
  it('no rodapé: botão secundário de 34 px (44 px abaixo de 768 px)', () => {
    const c = lista(classesDaAcaoEscrita('rodape'));
    expect(c).toEqual(expect.arrayContaining(['h-[34px]', 'max-md:h-11', 'border-field', 'bg-surface', 'text-ink']));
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
