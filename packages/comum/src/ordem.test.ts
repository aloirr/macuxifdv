import { describe, expect, it } from 'vitest';
import { compararPtBr, compararValores, ordenarPorRotulo } from './ordem';

describe('compararPtBr (T-0223)', () => {
  it('ignora acento e maiúscula', () => {
    expect(compararPtBr('Água', 'agua')).toBe(0);
    expect(compararPtBr('ÉPOCA', 'época')).toBe(0);
  });

  it('ordena no alfabeto do pt-BR, com número em ordem numérica', () => {
    expect(['Vendas', 'água', 'Ônibus', 'Cliente', 'empresa'].sort(compararPtBr)).toEqual(['água', 'Cliente', 'empresa', 'Ônibus', 'Vendas']);
    expect(['30 dias', '7 dias', '14 dias'].sort(compararPtBr)).toEqual(['7 dias', '14 dias', '30 dias']);
  });
});

describe('ordenarPorRotulo', () => {
  it('devolve cópia ordenada e mantém a ordem recebida no empate', () => {
    const itens = [
      { r: 'Zeta', id: 1 },
      { r: 'água', id: 2 },
      { r: 'Agua', id: 3 },
      { r: 'Beta', id: 4 },
    ];
    expect(ordenarPorRotulo(itens, (x) => x.r).map((x) => x.id)).toEqual([2, 3, 4, 1]);
    expect(itens.map((x) => x.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('compararValores', () => {
  it('texto pelo pt-BR e número pelo valor, nas duas direções', () => {
    expect(['b', 'Á', 'c'].sort((a, b) => compararValores(a, b))).toEqual(['Á', 'b', 'c']);
    expect([2, 10, 1].sort((a, b) => compararValores(a, b, 'desc'))).toEqual([10, 2, 1]);
  });

  it('vazio fica no fim em asc e em desc', () => {
    const valores = ['b', null, 'a', '', undefined];
    expect([...valores].sort((a, b) => compararValores(a, b)).slice(0, 2)).toEqual(['a', 'b']);
    expect([...valores].sort((a, b) => compararValores(a, b, 'desc')).slice(0, 2)).toEqual(['b', 'a']);
    expect(compararValores(null, '')).toBe(0);
  });
});
