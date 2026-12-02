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

  it('ordena instantes pelo horário UTC, incluindo o deslocamento e a fração de segundo', () => {
    const anterior = '2026-12-02T10:00:00+02:00';
    const posterior = '2026-12-02T09:00:00Z';
    expect(compararValores(anterior, posterior)).toBeLessThan(0);
    expect(compararValores(anterior, posterior, 'desc')).toBeGreaterThan(0);
    expect(compararValores(anterior, '2026-12-02T04:00:00.000-04:00')).toBe(0);
    expect(compararValores('2026-12-01T23:55:00-02:00', '2026-12-02T01:00:00Z')).toBeGreaterThan(0);
    expect(compararValores('2026-12-02T08:00:00.000025Z', '2026-12-02T08:00:00.0001Z')).toBeLessThan(0);
    expect(compararValores('2026-12-02T08:00:00.01Z', '2026-12-02T08:00:00.0100Z')).toBe(0);
  });

  it('preserva a ordem das datas civis e a comparação natural de rótulos com números', () => {
    expect(compararValores('2026-12-01', '2026-12-02')).toBeLessThan(0);
    expect(compararValores('2026-12-02', '2026-12-02')).toBe(0);
    expect(compararValores('Parcela 2', 'Parcela 10')).toBeLessThan(0);
  });

  it('vazio fica no fim em asc e em desc', () => {
    const valores = ['b', null, 'a', '', undefined];
    expect([...valores].sort((a, b) => compararValores(a, b)).slice(0, 2)).toEqual(['a', 'b']);
    expect([...valores].sort((a, b) => compararValores(a, b, 'desc')).slice(0, 2)).toEqual(['b', 'a']);
    expect(compararValores(null, '')).toBe(0);
  });
});
