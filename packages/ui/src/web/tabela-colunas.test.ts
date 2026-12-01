import { describe, expect, it } from 'vitest';
import { codigoNaColuna, textoDosCodigos } from '../comum/codigos-cliente';
import { classesDoBotaoAcoes } from './acoes-cadastro';
import { ListaCadastro, RodapeCadastro } from './cadastro';
import { AcaoEscrita, BotaoAcoes, MenuAcoes, type AcaoDoMenu } from './menu-acoes';
import { RolagemDaTabela } from './rolagem-da-tabela';
import { acoesDaLinha, colunasDosCodigos, TabelaDados, type ColunaDaTabela, type PropsTabelaDados } from './tabela-dados-componente';
import { botaoNaArea, bordaDaAreaPresa, classesDaColunaAcoes, classesDaPresaEsquerda, CLASSE_TEXTO_QUE_QUEBRA, colunasPresas, estadoDaRolagem, indiceDaIdentificacao, intersecao } from './tabela-dados';

// T-0224, itens 4 e 14 e regra P4b (dono do produto, 01/12/2026; docs/design/componentes.md §5.7.1).
// Sem react-dom: os componentes sem hooks são chamados como função; os que têm hooks (MenuAcoes, RolagemDaTabela,
// RodapeFixo) ficam como nó, e a árvore segue pelos filhos deles.
type No = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const EXPANDE = new Set<unknown>([TabelaDados, AcaoEscrita, BotaoAcoes, RodapeCadastro]);

function nos(x: unknown): No[] {
  if (Array.isArray(x)) return x.flatMap(nos);
  if (!x || typeof x !== 'object' || !('props' in x)) return [];
  const n = x as No;
  if (EXPANDE.has(n.type)) return [n, ...nos((n.type as (p: unknown) => unknown)(n.props))];
  return [n, ...nos(n.props.children)];
}

function texto(x: unknown): string {
  if (typeof x === 'string' || typeof x === 'number') return String(x);
  if (Array.isArray(x)) return x.map(texto).join('');
  if (!x || typeof x !== 'object' || !('props' in x)) return '';
  const n = x as No;
  if (n.props['aria-hidden'] === 'true') return '';
  if (EXPANDE.has(n.type)) return texto((n.type as (p: unknown) => unknown)(n.props));
  return texto(n.props.children);
}

const classes = (n: No | undefined) => String(n?.props.className ?? '').split(/\s+/);
const tag = (a: No[], t: string) => a.filter((n) => n.type === t);
const f = () => undefined;

interface Linha {
  id: string;
  codigo: string;
  nome: string;
  cidade: string;
}
const LINHAS: Linha[] = [
  { id: '1', codigo: 'T001', nome: 'Rodoviária Norte Cargas', cidade: 'Boa Vista' },
  { id: '2', codigo: 'T002', nome: 'Expresso Macuxi', cidade: 'Manaus' },
];
const COLUNAS: ColunaDaTabela<Linha>[] = [
  { id: 'codigo', titulo: 'Código', naoQuebra: true, fixa: 'esquerda-larga', celula: (l) => l.codigo },
  { id: 'nome', titulo: 'Nome', fixa: 'esquerda', texto: (l) => l.nome, celula: (l) => l.nome },
  { id: 'cidade', titulo: 'Cidade', prioridade: 3, celula: (l) => l.cidade },
];
const editar = (l: Linha): AcaoDoMenu => ({ id: 'editar', rotulo: 'Editar', aoEscolher: f, testId: `t.editar.${l.id}` });
const excluir = (): AcaoDoMenu[] => [{ id: 'excluir', rotulo: 'Excluir', perigo: true, aoEscolher: f }];

const arvore = (p: Partial<PropsTabelaDados<Linha>> = {}) => nos(TabelaDados<Linha>({ colunas: COLUNAS, linhas: LINHAS, chave: (l) => l.id, rotulo: 'Transportadoras', testId: 't', ...p }));
const cabecalho = (a: No[]) => tag(a, 'th');
const ultimoTitulo = (a: No[]) => cabecalho(a).at(-1);
const menus = (a: No[]) => a.filter((n) => n.type === MenuAcoes);

describe('item 4: cada dado na sua coluna, coluna presa e rolagem lateral', () => {
  it('a tabela rola de lado dentro do quadro (RolagemDaTabela), com largura pelo conteúdo', () => {
    const a = arvore();
    expect(a[0]?.type).toBe(RolagemDaTabela);
    expect(classes(tag(a, 'table')[0])).toEqual(expect.arrayContaining(['table-auto', 'border-separate', 'border-spacing-0']));
  });

  it('todas as colunas aparecem em qualquer largura: a prioridade não esconde coluna nas listas', () => {
    for (const n of [...cabecalho(arvore()), ...tag(arvore(), 'td')]) expect(String(n.props.className)).not.toMatch(/\bhidden\b|table-cell/);
  });

  it('presa à esquerda: a que identifica a linha sempre; o Código só a partir de 768 px (passa por baixo do nome a 390 px)', () => {
    const [codigo, nome, cidade] = cabecalho(arvore());
    expect(classes(nome)).toEqual(expect.arrayContaining(['sticky', 'bg-surface']));
    expect(classes(codigo)).toEqual(expect.arrayContaining(['md:sticky']));
    expect(classes(codigo)).not.toContain('sticky');
    expect(classes(cidade).some((c) => c.includes('sticky'))).toBe(false);
    expect(nome?.props['data-presa']).toBe(1);
    expect((nome?.props.style as { left?: string }).left).toBe('var(--presa-1, 0px)');
    expect(cidade?.props['data-presa']).toBeUndefined();
  });

  it('sem coluna marcada, a 1ª fica presa e dá nome à linha', () => {
    const soltas = COLUNAS.map(({ fixa: _f, ...c }) => c);
    expect(colunasPresas(soltas)).toEqual(['esquerda', undefined, undefined]);
    expect(indiceDaIdentificacao(soltas)).toBe(0);
    expect(colunasPresas(COLUNAS)).toEqual(['esquerda-larga', 'esquerda', undefined]);
    expect(indiceDaIdentificacao(COLUNAS)).toBe(1);
  });

  it('a sombra só com a tabela rolada, na borda da área presa; a célula presa leva o fundo da linha sob o mouse', () => {
    const c = classes({ type: 'td', props: { className: classesDaPresaEsquerda('esquerda', true) } });
    expect(c).toEqual(expect.arrayContaining(['group-hover/linha:bg-ground', 'data-[borda=sim]:shadow-[8px_0_8px_-8px_var(--sombra-rolagem,rgb(22_32_42/0.25))]']));
    expect(classesDaPresaEsquerda(undefined, true)).toBe('');
  });

  it('texto longo quebra por palavra (máx. 150 px abaixo de 768 px); código e número não quebram', () => {
    const a = arvore();
    const linha = tag(a, 'tr')[1];
    const [codigo, nome] = tag(nos(linha), 'td');
    expect(classes(codigo)).toContain('whitespace-nowrap');
    const bloco = nos(nome).find((n) => n.type === 'div');
    expect(bloco?.props.className).toBe(CLASSE_TEXTO_QUE_QUEBRA);
    expect(CLASSE_TEXTO_QUE_QUEBRA.split(' ')).toEqual(expect.arrayContaining(['max-w-[150px]', 'break-words', 'whitespace-normal']));
    expect(classes(cabecalho(a)[1])).toContain('whitespace-normal');
  });

  it('sem resumo embaixo do nome (decisão 1): o `resumo` antigo é ignorado', () => {
    const a = arvore({ resumo: () => 'RESUMO-QUE-SAIU' });
    expect(texto(a[0])).not.toContain('RESUMO-QUE-SAIU');
  });

  it('gaveta e diálogo estreitos (`semRolagem`): como antes, sem rolagem e com a prioridade', () => {
    const a = arvore({ semRolagem: true });
    expect(a.some((n) => n.type === RolagemDaTabela)).toBe(false);
    expect(classes(tag(a, 'table')[0])).toContain('table-fixed');
    expect(classes(cabecalho(a)[2])).toEqual(expect.arrayContaining(['hidden', '@5xl/tabela:table-cell']));
    expect(cabecalho(a).some((n) => String(n.props.className).includes('sticky'))).toBe(false);
  });
});

describe('item 14: "Ações ▾" em toda tabela com ação', () => {
  it('a última coluna é "Ações", com o título visível (sem sr-only)', () => {
    for (const p of [{ acoes: excluir }, { acaoPrincipal: editar }, { acaoPrincipal: editar, acoesExtras: excluir }, { aoAbrir: f }]) {
      const ultimo = ultimoTitulo(arvore(p));
      expect(ultimo?.props['data-coluna']).toBe('acoes');
      expect(texto(ultimo)).toBe('Ações');
      expect(classes(ultimo)).toContain('align-bottom');
      expect(nos(ultimo).some((n) => String(n.props.className).includes('sr-only'))).toBe(false);
    }
  });

  it('sem ação, sem a coluna', () => {
    expect(ultimoTitulo(arvore())?.props['data-coluna']).toBeUndefined();
  });

  it('toda linha com ação tem o "Ações ▾" (variante linha), mesmo com 1 ação só (decisão 13)', () => {
    const a = arvore({ acoes: () => [{ id: 'log', rotulo: 'Ver log', aoEscolher: f }] });
    const m = menus(a);
    expect(m).toHaveLength(2);
    for (const n of m) {
      expect(n.props.variante).toBe('linha');
      expect(String(n.props.rotulo)).toMatch(/^Ações de /);
    }
    expect(m[0]?.props.rotulo).toBe('Ações de Rodoviária Norte Cargas');
  });

  it('o botão "Ações ▾": texto visível "Ações", nome que começa por "Ações", abre um menu; nunca só ícone', () => {
    const b = nos(BotaoAcoes({ rotulo: 'Ações de Expresso Macuxi' }));
    const botao = tag(b, 'button')[0];
    expect(botao?.props['aria-haspopup']).toBe('menu');
    expect(String(botao?.props['aria-label'])).toMatch(/^Ações/);
    expect(botao?.props.className).toBe(classesDoBotaoAcoes('linha', false));
    const visivel = tag(b, 'span').find((n) => n.props.children === 'Ações');
    expect(visivel).toBeDefined();
    expect(String(visivel?.props.className ?? '')).not.toContain('sr-only');
  });

  it('a principal escrita ao lado a partir de 768 px (decisão 2) e repetida como 1º item do menu; perigo por último', () => {
    const a = arvore({ acaoPrincipal: editar, acoesExtras: excluir });
    const casca = a.find((n) => n.type === 'span' && classes(n).includes('md:inline-flex'));
    expect(classes(casca)).toContain('hidden');
    const escrita = nos(casca).find((n) => n.type === AcaoEscrita);
    expect((escrita?.props.acao as AcaoDoMenu).rotulo).toBe('Editar');
    const itens = menus(a)[0]?.props.acoes as AcaoDoMenu[];
    expect(itens.map((i) => i.rotulo)).toEqual(['Editar', 'Excluir']);
    expect(itens[0]?.testId).toBe('t.editar.1.menu');
  });

  it('só `aoAbrir` (a linha abria só pelo clique): só o "Ações ▾" com "Abrir" como item único (decisão 13), sem a forma escrita', () => {
    const r = acoesDaLinha<Linha>({ aoAbrir: f }, LINHAS[0]!, (id) => `t.${id}.1`);
    expect(r.principal).toBeNull();
    expect(r.menu.map((i) => [i.rotulo, i.testId])).toEqual([['Abrir', 't.abrir.1']]);
    expect(acoesDaLinha<Linha>({ aoAbrir: f, rotuloAoAbrir: 'Ver só este cliente' }, LINHAS[0]!).menu[0]?.rotulo).toBe('Ver só este cliente');
    const a = arvore({ aoAbrir: f });
    expect(typeof tag(a, 'tr')[1]?.props.onClick).toBe('function');
    expect(a.some((n) => n.type === AcaoEscrita)).toBe(false);
    const itens = menus(a)[0]?.props.acoes as AcaoDoMenu[];
    expect(itens.map((i) => [i.rotulo, i.testId])).toEqual([['Abrir', 't.abrir.1']]);
  });

  it('"Ações ▾" alinhado à direita da coluna em toda linha, com ou sem ação escrita (mesma posição; T-0213)', () => {
    const linhas: Linha[] = [...LINHAS, { id: '3', codigo: 'T003', nome: 'Sem edição', cidade: 'Caracaraí' }];
    for (const semRolagem of [false, true]) {
      const a = nos(TabelaDados<Linha>({ colunas: COLUNAS, linhas, chave: (l) => l.id, rotulo: 'Transportadoras', testId: 't', aoAbrir: f, acaoPrincipal: (l) => (l.id === '3' ? null : editar(l)), acoes: excluir, semRolagem }));
      const celulas = tag(a, 'td').filter((c) => c.props['data-coluna'] === 'acoes');
      expect(celulas).toHaveLength(3);
      for (const c of celulas) {
        const caixa = (c.props.children as No | undefined) ?? undefined;
        expect(classes(caixa)).toContain('justify-end');
        expect(classes(caixa)).not.toContain('justify-start');
      }
    }
  });

  it('principal sem outra ação: só o "Ações ▾" com ela, sem a forma escrita ao lado', () => {
    const a = arvore({ acaoPrincipal: editar });
    expect(a.some((n) => n.type === AcaoEscrita)).toBe(false);
    expect((menus(a)[0]?.props.acoes as AcaoDoMenu[]).map((i) => i.rotulo)).toEqual(['Editar']);
  });

  it('`aoAbrir` com outras ações: "Abrir" é a principal e o 1º item do menu (teclado e leitor de tela chegam; WCAG 2.1.1)', () => {
    const r = acoesDaLinha<Linha>({ aoAbrir: f, acoes: excluir }, LINHAS[0]!, (id) => `t.${id}.1`);
    expect(r.principal?.rotulo).toBe('Abrir');
    expect(r.principal?.testId).toBe('t.abrir.1');
    expect(r.menu.map((i) => [i.rotulo, i.testId])).toEqual([
      ['Abrir', 't.abrir.1.menu'],
      ['Excluir', undefined],
    ]);
    const itens = menus(arvore({ aoAbrir: f, acoes: excluir }))[0]?.props.acoes as AcaoDoMenu[];
    expect(itens.map((i) => i.rotulo)).toEqual(['Abrir', 'Excluir']);
    // com `acaoPrincipal`, ela é a principal; o `aoAbrir` fica só no clique da linha
    expect(acoesDaLinha<Linha>({ aoAbrir: f, acaoPrincipal: editar, acoes: excluir }, LINHAS[0]!).menu.map((i) => i.rotulo)).toEqual(['Editar', 'Excluir']);
  });

  it('`acoes` é a prop; `acoesExtras` (obsoleta) dá o mesmo resultado', () => {
    const pelaNova = acoesDaLinha<Linha>({ acaoPrincipal: editar, acoes: excluir }, LINHAS[0]!);
    const pelaVelha = acoesDaLinha<Linha>({ acaoPrincipal: editar, acoesExtras: excluir }, LINHAS[0]!);
    expect(pelaVelha.menu.map((i) => i.rotulo)).toEqual(pelaNova.menu.map((i) => i.rotulo));
  });

  it('nenhum botão solto fora da coluna "Ações" (o nome não vira botão)', () => {
    const a = arvore({ aoAbrir: f, acaoPrincipal: editar });
    for (const linha of tag(a, 'tr').slice(1)) {
      for (const celula of tag(nos(linha), 'td')) {
        if (celula.props['data-coluna'] === 'acoes') continue;
        expect(nos(celula).some((n) => n.type === 'button' || n.type === AcaoEscrita || n.type === MenuAcoes)).toBe(false);
      }
    }
  });

  it('"Ações" presa à direita em toda tabela que rola, com sombra e esmaecido quando há coluna à direita', () => {
    const c = classesDaColunaAcoes('sempre').split(' ');
    expect(c).toEqual(expect.arrayContaining(['sticky', 'right-0', 'bg-surface', 'group-data-[mais-direita=sim]/rolagem:before:block', 'before:from-surface']));
    expect(classes(ultimoTitulo(arvore({ acoes: excluir })))).toEqual(expect.arrayContaining(['sticky', 'right-0']));
  });

  it('sem "Ações" presa, a sombra vai na borda direita do quadro enquanto há coluna à direita', () => {
    expect(arvore()[0]?.props.sombraNaBorda).toBe('sempre');
    expect(arvore({ acoes: excluir })[0]?.props.sombraNaBorda).toBe('nunca');
    expect(arvore({ acoes: excluir, acoesPresas: 'largo' })[0]?.props.sombraNaBorda).toBe('estreito');
  });

  it('Pedidos (`acoesPresas="largo"`): presa só a partir de 768 px (decisão 16)', () => {
    const c = classesDaColunaAcoes('largo').split(' ');
    expect(c).toEqual(expect.arrayContaining(['md:sticky', 'md:right-0', 'md:group-data-[mais-direita=sim]/rolagem:before:block']));
    expect(c).not.toContain('sticky');
    expect(classes(ultimoTitulo(arvore({ acoes: excluir, acoesPresas: 'largo' })))).toContain('md:sticky');
  });

  it('linha sem nenhuma ação: célula vazia, sem botão', () => {
    const a = arvore({ acoes: (l) => (l.id === '1' ? [] : excluir()) });
    expect(menus(a)).toHaveLength(1);
  });
});

describe('códigos do cliente em tabela: Cód. ERP | Cód. FDV', () => {
  const cols = colunasDosCodigos<{ c: { erp?: string; fdv?: string } | null }>((l) => l.c, { fixa: 'esquerda-larga' });
  it('duas colunas, sem sigla nem " · " na célula, em mono e sem quebra; o que falta vira "—"', () => {
    expect(cols.map((c) => c.titulo)).toEqual(['Cód. ERP', 'Cód. FDV']);
    expect(cols.every((c) => c.naoQuebra)).toBe(true);
    expect(cols[0]?.fixa).toBe('esquerda-larga');
    const l = { c: { erp: 'C5007', fdv: '' } };
    expect(cols.map((c) => c.texto?.(l))).toEqual(['C5007', '—']);
    const celula = cols[0]?.celula(l) as unknown as No;
    expect(celula.props.className).toBe('font-mono');
    expect(texto(celula)).not.toContain(' · ');
    expect(codigoNaColuna(null, 'erp')).toBe('—');
    // fora de tabela, o texto de antes
    expect(textoDosCodigos({ erp: 'C5007', fdv: '00012' })).toBe('ERP C5007 · FDV 00012');
  });
});

describe('regra P4b no rodapé (RodapeCadastro e ListaCadastro)', () => {
  const acao = (id: string, rotulo: string): AcaoDoMenu => ({ id, rotulo, aoEscolher: f });
  const exportar = acao('exportar', 'Exportar CSV');
  const atualizar = acao('atualizar', 'Atualizar');
  const rodape = (p: Parameters<typeof RodapeCadastro>[0]) => nos(RodapeCadastro({ testId: 'r', ...p }));
  const escritas = (a: No[]) => a.filter((n) => n.type === AcaoEscrita).map((n) => (n.props.acao as AcaoDoMenu).rotulo);

  it('até 3 ações e nenhuma ação por linha: os botões lado a lado, sem "Ações ▾" (ex.: Preço da UN)', () => {
    const a = rodape({ acoes: [exportar, atualizar] });
    expect(escritas(a)).toEqual(['Exportar CSV', 'Atualizar']);
    expect(menus(a)).toHaveLength(0);
    expect(a.filter((n) => n.type === AcaoEscrita).map((n) => n.props.testId)).toEqual(['r.acoes.exportar', 'r.acoes.atualizar']);
    expect(escritas(rodape({ acoes: [exportar, atualizar, acao('imprimir', 'Imprimir')] }))).toHaveLength(3);
  });

  it('"Ações ▾" no rodapé só com mais de 3', () => {
    const a = rodape({ acoes: [exportar, atualizar, acao('a', 'A'), acao('b', 'B')] });
    expect(menus(a)).toHaveLength(1);
    expect(menus(a)[0]?.props.variante).toBe('rodape');
    expect(escritas(a)).toHaveLength(0);
  });

  it('com ação por linha, 2 ações vão no "Ações ▾"; 1 fica escrita', () => {
    expect(menus(rodape({ acoes: [exportar, atualizar], linhasComAcoes: true }))).toHaveLength(1);
    const uma = rodape({ acoes: [atualizar], linhasComAcoes: true });
    expect(escritas(uma)).toEqual(['Atualizar']);
    expect(uma.find((n) => n.type === AcaoEscrita)?.props.testId).toBe('r.acoes');
  });

  it('a ListaCadastro diz ao rodapé, sozinha, se a tabela tem ação por linha', () => {
    const base = { titulo: 'Transportadoras', vazio: 'Nenhuma', rodape: { acoes: [exportar, atualizar] } };
    const tabela = { colunas: COLUNAS, linhas: LINHAS, chave: (l: Linha) => l.id, rotulo: 'Transportadoras' };
    const achar = (x: unknown) => nos(x).find((n) => n.type === RodapeCadastro);
    expect(achar(ListaCadastro<Linha>({ ...base, tabela }))?.props.linhasComAcoes).toBe(false);
    expect(achar(ListaCadastro<Linha>({ ...base, tabela: { ...tabela, acaoPrincipal: editar } }))?.props.linhasComAcoes).toBe(true);
    expect(achar(ListaCadastro<Linha>({ ...base, tabela: { ...tabela, aoAbrir: f } }))?.props.linhasComAcoes).toBe(true);
  });
});

describe('rolagem e menu aberto: contas sem DOM', () => {
  it('a tabela rolou e ainda há coluna à direita', () => {
    expect(estadoDaRolagem({ scrollLeft: 0, scrollWidth: 800, clientWidth: 800 })).toEqual({ rolada: false, maisDireita: false });
    expect(estadoDaRolagem({ scrollLeft: 0, scrollWidth: 1200, clientWidth: 390 })).toEqual({ rolada: false, maisDireita: true });
    expect(estadoDaRolagem({ scrollLeft: 400, scrollWidth: 1200, clientWidth: 390 })).toEqual({ rolada: true, maisDireita: true });
    expect(estadoDaRolagem({ scrollLeft: 810, scrollWidth: 1200, clientWidth: 390 })).toEqual({ rolada: true, maisDireita: false });
  });

  it('a sombra vai na presa mais à direita que já encostou; sem rolagem, em nenhuma', () => {
    // Código (0) preso a partir de 768 px, Nome (1) preso; Cidade rola
    const presas = [
      { indice: 0, inicio: 0, lugar: 0 },
      { indice: 1, inicio: 80, lugar: 80 },
    ];
    expect(bordaDaAreaPresa(presas, 0)).toBeUndefined();
    expect(bordaDaAreaPresa(presas, 30)).toBe(1);
    // a 390 px o Código rola: o Nome só encosta depois de o Código sair
    const estreito = [{ indice: 1, inicio: 80, lugar: 0 }];
    expect(bordaDaAreaPresa(estreito, 40)).toBeUndefined();
    expect(bordaDaAreaPresa(estreito, 80)).toBe(1);
  });

  it('o menu aberto segue o botão enquanto ele aparece na área visível (janela ∩ quadro) e fecha quando sai', () => {
    const janela = { top: 0, left: 0, bottom: 800, right: 1366 };
    const quadro = intersecao(janela, { top: 120, left: 240, bottom: 1400, right: 1340 });
    expect(quadro).toEqual({ top: 120, left: 240, bottom: 800, right: 1340 });
    expect(botaoNaArea({ top: 300, bottom: 336, left: 1250, right: 1330 }, quadro)).toBe(true);
    expect(botaoNaArea({ top: 90, bottom: 126, left: 1250, right: 1330 }, quadro)).toBe(true);
    expect(botaoNaArea({ top: 60, bottom: 96, left: 1250, right: 1330 }, quadro)).toBe(false);
    expect(botaoNaArea({ top: 300, bottom: 336, left: 160, right: 236 }, quadro)).toBe(false);
  });
});
