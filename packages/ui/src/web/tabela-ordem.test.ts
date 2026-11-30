import { describe, expect, it } from 'vitest';
import { ariaSortDaColuna, ordemInicialDaTabela, ordenarLinhas, proximaOrdem, type ColunaOrdenavel } from './tabela-dados';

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

  it('aria-sort: a ordenada diz a direção, as outras none', () => {
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'desc' }, 'nome')).toBe('descending');
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'asc' }, 'nome')).toBe('ascending');
    expect(ariaSortDaColuna({ coluna: 'nome', direcao: 'asc' }, 'data')).toBe('none');
  });
});
