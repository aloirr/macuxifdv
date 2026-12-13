import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LARGURA_COLUNA_ACOES, ariaSortDaColuna, ordemInicialDaTabela, ordenarLinhas, proximaOrdem, type ColunaOrdenavel } from './tabela-dados';
import { colunasDaListaCadastro, ordemInicialDaListaCadastro } from './lista-cadastro';
import { TabelaDados } from './tabela-dados-componente';
import { Badge, CLASSE_MOLDURA_TABELA, CLASSE_ROLAGEM_TABELA, CLASSE_ZEBRA_TABELA, TableScroll, td, th, thNum } from './ui';

interface Linha {
  nome: string;
  data: string | null;
  total: number;
}
const linhas: Linha[] = [
  { nome: 'Zélia', data: '2026-11-10T10:00:00Z', total: 300 },
  { nome: 'ana', data: '2026-11-30T10:00:00Z', total: 50 },
  { nome: 'Átila', data: null, total: 1200 },
  { nome: 'bruno', data: '2026-11-20T10:00:00Z', total: 50 },
];
const colunas: ColunaOrdenavel<Linha>[] = [
  { id: 'nome', titulo: 'Nome', ordenar: (l) => l.nome },
  { id: 'data', titulo: 'Data', ordenar: (l) => l.data },
  { id: 'total', titulo: 'Total', ordenar: (l) => l.total },
  { id: 'situacao', titulo: 'Situação' },
];
const nomes = (ls: Linha[]) => ls.map((l) => l.nome);

describe('T-0223: TabelaDados ordenada', () => {
  it('abre pela coluna Nome/Descrição em ordem alfabética do pt-BR', () => {
    const ordem = ordemInicialDaTabela(colunas);
    expect(ordem).toEqual({ coluna: 'nome', direcao: 'asc' });
    expect(nomes(ordenarLinhas(linhas, colunas, ordem))).toEqual(['ana', 'Átila', 'bruno', 'Zélia']);
    expect(ordemInicialDaTabela([{ id: 'descricao', titulo: 'Descrição', ordenar: () => '' }])?.coluna).toBe('descricao');
  });

  it('sem coluna Nome/Descrição ordenável, ou com ordemInicial null, fica a ordem recebida (ex.: ranking)', () => {
    expect(ordemInicialDaTabela([{ id: 'nome', titulo: 'Nome' }])).toBeNull();
    expect(ordemInicialDaTabela(colunas, null)).toBeNull();
    expect(nomes(ordenarLinhas(linhas, colunas, null))).toEqual(nomes(linhas));
  });

  it('pedidos: ordemInicial pela data decrescente, a mais nova primeiro, sem data no fim', () => {
    const ordem = ordemInicialDaTabela(colunas, { coluna: 'data', direcao: 'desc' });
    expect(nomes(ordenarLinhas(linhas, colunas, ordem))).toEqual(['ana', 'bruno', 'Zélia', 'Átila']);
  });

  it('título da coluna troca a ordem: a mesma inverte, outra começa crescente; empate fica na ordem recebida', () => {
    const asc = proximaOrdem(null, 'total');
    expect(asc).toEqual({ coluna: 'total', direcao: 'asc' });
    expect(nomes(ordenarLinhas(linhas, colunas, asc))).toEqual(['ana', 'bruno', 'Zélia', 'Átila']);
    const desc = proximaOrdem(asc, 'total');
    expect(desc.direcao).toBe('desc');
    expect(nomes(ordenarLinhas(linhas, colunas, desc))).toEqual(['Átila', 'Zélia', 'ana', 'bruno']);
    expect(proximaOrdem(desc, 'nome')).toEqual({ coluna: 'nome', direcao: 'asc' });
  });

  it('oferece controle alternativo com "Ordenar por" único só quando há coluna oculta ordenável no cadastro', () => {
    const html = renderToStaticMarkup(
      createElement(TabelaDados<Linha>, {
        rotulo: 'Clientes',
        testId: 'clientes',
        linhas,
        chave: (linha) => linha.nome,
        colunas: [
          { id: 'codigo', titulo: 'Código', celula: (linha) => linha.total, ordenar: (linha) => linha.total },
          { id: 'nome', titulo: 'Nome', celula: (linha) => linha.nome, ordenar: (linha) => linha.nome },
          { id: 'total', titulo: 'Total', celula: (linha) => linha.total, ordenar: (linha) => linha.total, prioridade: 2 },
        ],
        acaoPrincipal: () => null,
      }),
    );
    expect(html.match(/Ordenar por/g)).toHaveLength(1);
    const grupo = html.match(/<div role="group" aria-labelledby="([^"]+)" class="flex flex-wrap items-center gap-x-2 @2xl\/tabela:hidden">/);
    expect(grupo).not.toBeNull();
    expect(html).toContain(`<span id="${grupo?.[1]}"`);
    expect(html).toContain('data-testid="clientes.ordenar.nome.estreito"');
    expect(html).toContain('aria-label="Nome, crescente"');
    expect(html).toContain('data-testid="clientes.ordenar.total.estreito"');
    expect(html).toContain('aria-label="Total, sem ordenação"');
    expect(html).not.toContain('Ordenar por Nome');
    expect(html).not.toContain('Ordenar por Total');
    expect(html).toContain('@lg/tabela:hidden');
    expect(html).toContain('@2xl/tabela:hidden');
    expect(html).toContain('@lg/tabela:table-cell');
    expect(html).toContain('aria-sort="ascending"');
    expect(html).not.toContain('clientes.ordenar.codigo.estreito');

    const semOcultaOrdenavel = renderToStaticMarkup(
      createElement(TabelaDados<Linha>, {
        rotulo: 'Clientes',
        testId: 'clientes-sem-oculta',
        linhas,
        chave: (linha) => linha.nome,
        colunas: [
          { id: 'nome', titulo: 'Nome', celula: (linha) => linha.nome, ordenar: (linha) => linha.nome },
          { id: 'situacao', titulo: 'Situação', celula: () => 'Ativo' },
        ],
        acaoPrincipal: () => null,
      }),
    );
    expect(semOcultaOrdenavel).not.toContain('Ordenar por');
    expect(semOcultaOrdenavel).not.toContain('role="group"');
    expect(semOcultaOrdenavel).not.toContain('flex-wrap');
  });

  it('aria-sort: a ordenada diz a direção, as outras none', () => {
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'desc' }, 'nome')).toBe('descending');
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'asc' }, 'nome')).toBe('ascending');
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'asc' }, 'data')).toBe('none');
  });
});

// T-0223: a ListaCadastro (T-0213) abre pela coluna Nome/Descrição, A→Z, e o título dela troca a ordem.
describe('ListaCadastro: ordem', () => {
  type ColunaCad = ColunaOrdenavel<Linha> & { texto?: (l: Linha) => string };
  const semOrdenar: ColunaCad[] = [
    { id: 'codigo', titulo: 'Código', texto: (l) => String(l.total) },
    { id: 'nome', titulo: 'Descrição', texto: (l) => l.nome },
    { id: 'total', titulo: 'Total' },
  ];

  it('a coluna Descrição ganha a chave do próprio texto e a lista abre por ela, A→Z', () => {
    const cols = colunasDaListaCadastro<Linha, ColunaCad>(semOrdenar);
    expect(cols.map((c) => !!c.ordenar)).toEqual([false, true, false]);
    const ordem = ordemInicialDaListaCadastro(cols);
    expect(ordem).toEqual({ coluna: 'nome', direcao: 'asc' });
    expect(ordenarLinhas(linhas, cols, ordem).map((l) => l.nome)).toEqual(['ana', 'Átila', 'bruno', 'Zélia']);
    expect(ordenarLinhas(linhas, cols, proximaOrdem(ordem, 'nome')).map((l) => l.nome)).toEqual(['Zélia', 'bruno', 'Átila', 'ana']);
  });

  it('sem coluna Nome/Descrição, abre pela primeira; a ordem da tela vale, e null é a recebida', () => {
    const cols = colunasDaListaCadastro<Linha, ColunaCad>([{ id: 'razao', titulo: 'Razão social', texto: (l) => l.nome }, { id: 'total', titulo: 'Total' }]);
    expect(ordemInicialDaListaCadastro(cols)).toEqual({ coluna: 'razao', direcao: 'asc' });
    expect(ordemInicialDaListaCadastro(cols, { coluna: 'total', direcao: 'desc' })).toEqual({ coluna: 'total', direcao: 'desc' });
    expect(ordemInicialDaListaCadastro(cols, null)).toBeNull();
  });

  it('o ordenar dado pela tela não é trocado', () => {
    const propria = (l: Linha) => l.total;
    const cols = colunasDaListaCadastro<Linha, ColunaCad>([{ id: 'nome', titulo: 'Nome', texto: (l) => l.nome, ordenar: propria }]);
    expect(cols[0]?.ordenar).toBe(propria);
  });
});

describe('T-0235: Tabela Padrão Modelo 1 — Corporativo Denso em TabelaDados, th, td, CLASSE_ZEBRA_TABELA e TableScroll', () => {
  it('th/thNum usam cabeçalho sólido Azul noite, 12 px negrito caixa-alta branco e células com padding equilibrado', () => {
    for (const c of [th, thNum]) {
      expect(c).toContain('bg-accent');
      expect(c).toContain('text-white');
      expect(c).toContain('text-[12px]');
      expect(c).toContain('font-bold');
      expect(c).toContain('tracking-[0.05em]');
      expect(c).toContain('uppercase');
      expect(c).toContain('px-3.5 py-2.5');
    }
    expect(td).toContain('border-b border-line');
    expect(td).toContain('px-3.5 py-2.5');
    expect(CLASSE_ZEBRA_TABELA).toContain('var(--color-linha-alternada,#FBFAF8)');
    expect(CLASSE_ZEBRA_TABELA).toContain('shadow-[inset_3px_0_0_0_var(--color-grafico)]');
    expect(LARGURA_COLUNA_ACOES).toBe(120);
  });

  it('TabelaDados aplica zebra centralizada, ordenação em branco sobre Azul noite, Ações ▾ compacto e sem borda dupla por padrão', () => {
    const html = renderToStaticMarkup(
      createElement(TabelaDados<Linha>, {
        rotulo: 'Pedidos',
        testId: 'pedidos',
        linhas,
        chave: (l) => l.nome,
        colunas: [
          { id: 'nome', titulo: 'Nome', celula: (l) => l.nome, ordenar: (l) => l.nome },
          { id: 'total', titulo: 'Total', numero: true, celula: (l) => String(l.total) },
        ],
        acoes: () => [{ id: 'ver', rotulo: 'Abrir', aoEscolher: () => undefined }],
      }),
    );
    expect(html).not.toContain(CLASSE_MOLDURA_TABELA);
    expect(html).toContain('bg-accent');
    expect(html).toContain('text-white uppercase hover:text-white/85');
    expect(html).toContain('bg-[var(--color-linha-alternada,#FBFAF8)]');
    expect(html).toContain('shadow-[inset_3px_0_0_0_var(--color-grafico)]');
    expect(html).toContain('table-auto');
    expect(html).toContain('w-[1%] text-right whitespace-nowrap');
    // botão de ações explícito e compacto mesmo com 1 ação, no lugar de "⋯"
    expect(html).toContain('data-testid="pedidos.acoes.ana"');
    expect(html).toContain('h-7 rounded-md px-2.5 text-[12px]');
    expect(html).toContain('>Ações</span>');
    expect(html).toContain('aria-haspopup="menu"');
  });

  it('TabelaDados aceita comMoldura e varianteAcoesExtras="acoes" sem duplicar API', () => {
    const html = renderToStaticMarkup(
      createElement(TabelaDados<Linha>, {
        rotulo: 'Clientes',
        testId: 'clientes',
        linhas,
        chave: (l) => l.nome,
        comMoldura: true,
        colunas: [{ id: 'nome', titulo: 'Nome', celula: (l) => l.nome }],
        acaoPrincipal: () => ({ id: 'editar', rotulo: 'Editar', aoEscolher: () => undefined }),
        acoesExtras: () => [{ id: 'excluir', rotulo: 'Excluir', aoEscolher: () => undefined }],
        varianteAcoesExtras: 'acoes',
      }),
    );
    expect(html).toContain(CLASSE_MOLDURA_TABELA);
    expect(html).toContain('data-testid="clientes.acoes.ana"');
    expect(html).toContain('>Ações</span>');
    expect(html).toContain('aria-haspopup="menu"');
  });

  it('TableScroll reutiliza a mesma zebra sem borda externa extra', () => {
    const html = renderToStaticMarkup(
      createElement(TableScroll, {
        minWidth: 600,
        children: [createElement('thead', { key: 'h' }), createElement('tbody', { key: 'b' })],
      }),
    );
    expect(html).toContain('bg-[var(--color-linha-alternada,#FBFAF8)]');
    expect(html).not.toContain('border-line');
  });

  it('Badge renderiza em pílula limpa (rounded-full) com ponto indicador decorativo sem alterar o texto', () => {
    const html = renderToStaticMarkup(createElement(Badge, { tone: 'success', children: 'Ativo' }));
    expect(html).toContain('rounded-full');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('bg-success');
    expect(html.replace(/<[^>]+>/g, '')).toBe('Ativo');
  });

  it('ACH-3B-04: TabelaDados reutiliza CLASSE_ROLAGEM_TABELA e compõe CLASSE_MOLDURA_TABELA sem duplicar rolagem nem colidir rounded', () => {
    expect(CLASSE_ROLAGEM_TABELA).toBe('w-full min-w-0 max-w-full overflow-x-auto');
    const classesMoldura = CLASSE_MOLDURA_TABELA.split(/\s+/);
    expect(classesMoldura).toEqual(expect.arrayContaining(['overflow-y-hidden', 'rounded-lg', 'border', 'border-line', 'bg-surface']));
    expect(classesMoldura).not.toContain('overflow-hidden');
    expect(classesMoldura).not.toContain('overflow-x-auto');

    for (const comMoldura of [false, true]) {
      const html = renderToStaticMarkup(
        createElement(TabelaDados<Linha>, {
          rotulo: 'Tabelas de preço',
          testId: 'tabelas-preco',
          linhas,
          chave: (l) => l.nome,
          comMoldura,
          colunas: [{ id: 'nome', titulo: 'Nome', celula: (l) => l.nome }],
        }),
      );
      expect(html).toContain('class="@container/tabela w-full min-w-0 max-w-full"');
      const wrapperMatch = html.match(/<div class="@container\/tabela w-full min-w-0 max-w-full"><div class="([^"]+)">/);
      expect(wrapperMatch).not.toBeNull();
      const classesWrapper = wrapperMatch![1]!.split(/\s+/);
      expect(classesWrapper).toEqual(expect.arrayContaining(CLASSE_ROLAGEM_TABELA.split(/\s+/)));
      expect(new Set(classesWrapper).size).toBe(classesWrapper.length);
      expect(classesWrapper).not.toContain('overflow-hidden');
      if (comMoldura) {
        expect(classesWrapper).toEqual(expect.arrayContaining(classesMoldura));
        expect(classesWrapper).not.toContain('rounded-[10px]');
      } else {
        expect(classesWrapper).toContain('rounded-[10px]');
        expect(classesWrapper).not.toContain('rounded-lg');
      }
    }
  });
});
