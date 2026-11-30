import { describe, expect, it } from 'vitest';
import type { OpcaoEscolha } from '../mobile/campo-escolha';
import type { OpcaoLista } from '../mobile/selecao';
import { compararValores, opcoesNaOrdem } from './ordem';

// A comparação do pt-BR (compararPtBr, ordenarPorRotulo, compararValores) é testada em @macuxi/comum (src/ordem.test.ts).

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

  it('acento e maiúscula não mudam a ordem das opções', () => {
    const cidades: OpcaoLista[] = [
      { id: 'r', rotulo: 'Rotas' },
      { id: 'b', rotulo: 'BELÉM' },
      { id: 'a', rotulo: 'ácido' },
    ];
    expect(opcoesNaOrdem(cidades).map((o) => o.id)).toEqual(['a', 'b', 'r']);
  });
});

describe('T-0223: ordem da coluna de data da tabela', () => {
  it('data ISO decrescente: a mais nova primeiro', () => {
    const d = ['2026-11-01T10:00:00Z', '2026-11-30T08:00:00Z', '2026-11-15T12:00:00Z'];
    expect([...d].sort((a, b) => compararValores(a, b, 'desc'))[0]).toBe('2026-11-30T08:00:00Z');
  });
});
