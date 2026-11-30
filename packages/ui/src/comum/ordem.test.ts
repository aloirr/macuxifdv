import { describe, expect, it } from 'vitest';
import type { OpcaoEscolha } from '../mobile/campo-escolha';
import type { OpcaoLista } from '../mobile/selecao';
import { compararPtBr, compararValores, opcoesNaOrdem, ordenarPorRotulo } from './ordem';

describe('T-0223: comparação única do pt-BR', () => {
  it('acento e maiúscula não mudam a ordem', () => {
    expect(['Rotas', 'ácido', 'Análise', 'BELÉM', 'avenida'].sort(compararPtBr)).toEqual(['ácido', 'Análise', 'avenida', 'BELÉM', 'Rotas']);
    expect(compararPtBr('Operação', 'operacao')).toBe(0);
  });

  it('número dentro do texto em ordem numérica', () => {
    expect(['30 dias', '7 dias', '90 dias'].sort(compararPtBr)).toEqual(['7 dias', '30 dias', '90 dias']);
  });

  it('empate mantém a ordem recebida (estável)', () => {
    const itens = [
      { id: '1', rotulo: 'Manaus' },
      { id: '2', rotulo: 'belém' },
      { id: '3', rotulo: 'MANAUS' },
      { id: '4', rotulo: 'Belém' },
    ];
    expect(ordenarPorRotulo(itens, (i) => i.rotulo).map((i) => i.id)).toEqual(['2', '4', '1', '3']);
  });
});

describe('T-0223: opções do seletor do app (ListaSuspensa e CampoEscolha)', () => {
  const filiais: OpcaoEscolha[] = [
    { id: 'pvh', rotulo: 'Porto Velho' },
    { id: 'bvb', rotulo: 'Boa Vista' },
    { id: 'mao', rotulo: 'Manaus' },
    { id: 'aju', rotulo: 'Aracaju' },
  ];

  it('saem em ordem alfabética mesmo vindas fora de ordem, sem mexer na lista do módulo', () => {
    expect(opcoesNaOrdem(filiais).map((o) => o.rotulo)).toEqual(['Aracaju', 'Boa Vista', 'Manaus', 'Porto Velho']);
    expect(filiais[0]?.id).toBe('pvh');
  });

  it('ordem "recebida" mantém a ordem do módulo (níveis, prazos, períodos)', () => {
    const niveis: OpcaoLista[] = [
      { id: 'b', rotulo: 'Básico' },
      { id: 'i', rotulo: 'Intermediário' },
      { id: 'a', rotulo: 'Avançado' },
    ];
    expect(opcoesNaOrdem(niveis, 'recebida').map((o) => o.id)).toEqual(['b', 'i', 'a']);
    expect(opcoesNaOrdem(niveis).map((o) => o.id)).toEqual(['a', 'b', 'i']);
  });
});

describe('T-0223: compararValores (tabela)', () => {
  it('texto em pt-BR, número pelo valor, vazio sempre no fim', () => {
    const v = ['b', null, 'Á', '', 'c'];
    expect([...v].sort((a, b) => compararValores(a, b, 'asc'))).toEqual(['Á', 'b', 'c', null, '']);
    expect([...v].sort((a, b) => compararValores(a, b, 'desc'))).toEqual(['c', 'b', 'Á', null, '']);
    expect([10, 2, 33].sort((a, b) => compararValores(a, b))).toEqual([2, 10, 33]);
  });

  it('data ISO decrescente: a mais nova primeiro', () => {
    const d = ['2026-11-01T10:00:00Z', '2026-11-30T08:00:00Z', '2026-11-15T12:00:00Z'];
    expect([...d].sort((a, b) => compararValores(a, b, 'desc'))[0]).toBe('2026-11-30T08:00:00Z');
  });
});
