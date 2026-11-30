import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ordenarOpcoesDoSelect } from './select-ordem';
import { SelectField } from './ui';

type PropsOpcao = { value?: string; children?: ReactNode };
const opcao = (value: string, texto: ReactNode) => createElement('option', { key: value || 'vazio', value }, texto);
const textos = (nos: ReactNode[]) => nos.map((n) => (isValidElement<PropsOpcao>(n) ? n.props.children : n));
const valores = (nos: ReactNode[]) => nos.map((n) => (isValidElement<PropsOpcao>(n) ? n.props.value : n));

describe('T-0223: SelectField em ordem alfabética', () => {
  const fora = [opcao('', 'Todas'), opcao('pvh', 'Porto Velho'), opcao('aju', 'aracaju'), opcao('bvb', 'Boa Vista'), opcao('blm', 'Belém')];

  it('opções saem em ordem alfabética do pt-BR, com a de valor vazio no topo', () => {
    expect(textos(ordenarOpcoesDoSelect(fora))).toEqual(['Todas', 'aracaju', 'Belém', 'Boa Vista', 'Porto Velho']);
  });

  it('ordem "recebida" desliga (período, nível)', () => {
    const periodo = [opcao('7', 'Últimos 7 dias'), opcao('90', 'Últimos 90 dias'), opcao('30', 'Últimos 30 dias')];
    expect(valores(ordenarOpcoesDoSelect(periodo, 'recebida'))).toEqual(['7', '90', '30']);
    expect(valores(ordenarOpcoesDoSelect(periodo))).toEqual(['7', '30', '90']);
  });

  it('texto composto ("Filial ", nome) é ordenado; filho que não é texto fica no topo', () => {
    const nos = [opcao('z', ['Filial ', 'Zeta']), opcao('x', createElement('span', null, 'X')), opcao('a', ['Filial ', 'Alfa'])];
    expect(valores(ordenarOpcoesDoSelect(nos))).toEqual(['x', 'a', 'z']);
  });

  it('o SelectField usa a ordem alfabética por padrão e respeita ordem="recebida"', () => {
    const dentro = (el: ReactNode) => {
      const rotulo = el as ReactElement<{ children: ReactNode[] }>;
      return (rotulo.props.children[1] as ReactElement<{ children: ReactNode[] }>).props.children;
    };
    expect(textos(dentro(SelectField({ label: 'Filial', children: fora })))).toEqual(['Todas', 'aracaju', 'Belém', 'Boa Vista', 'Porto Velho']);
    expect(valores(dentro(SelectField({ label: 'Filial', children: fora, ordem: 'recebida' })))).toEqual(['', 'pvh', 'aju', 'bvb', 'blm']);
  });
});
