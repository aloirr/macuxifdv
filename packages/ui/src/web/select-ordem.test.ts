import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ordenarOpcoesDoSelect } from './select-ordem';
import { SelectField } from './ui';

type PropsOpcao = { value?: string; children?: ReactNode; disabled?: boolean };
const opcao = (value: string, texto: ReactNode) => createElement('option', { key: value || 'vazio', value }, texto);
const textos = (nos: ReactNode[]) => nos.map((n) => (isValidElement<PropsOpcao>(n) ? n.props.children : n));
const valores = (nos: ReactNode[]) => nos.map((n) => (isValidElement<PropsOpcao>(n) ? n.props.value : n));

describe('T-0223: SelectField em ordem alfabética', () => {
  const fora = [opcao('', 'Todas'), opcao('pvh', 'Porto Velho'), opcao('aju', 'aracaju'), opcao('bvb', 'Boa Vista'), opcao('blm', 'Belém')];

  it('opções saem em ordem alfabética do pt-BR, com a de valor vazio no topo', () => {
    expect(textos(ordenarOpcoesDoSelect(fora))).toEqual(['Todas', 'aracaju', 'Belém', 'Boa Vista', 'Porto Velho']);
  });

  it('ordena Situação por texto com valor implícito e preserva sentinelas e props', () => {
    const situacoes = ['Planejada', 'Em andamento', 'Concluída', 'Sem rota', 'Feriado'];
    const opcoes = [
      createElement('option', { key: 'placeholder', value: '', disabled: true }, 'Escolha uma situação'),
      opcao('', 'Todas'),
      ...situacoes.map((nome) => createElement('option', { key: nome, disabled: nome === 'Feriado' }, nome)),
    ];
    const ordenadas = ordenarOpcoesDoSelect(opcoes);
    expect(textos(ordenadas)).toEqual([
      'Escolha uma situação', 'Todas', 'Concluída', 'Em andamento', 'Feriado', 'Planejada', 'Sem rota',
    ]);
    expect(valores(ordenadas)).toEqual(['', '', undefined, undefined, undefined, undefined, undefined]);
    expect(ordenadas.map((n) => isValidElement<PropsOpcao>(n) && n.props.disabled)).toEqual([
      true, undefined, false, false, true, false, false,
    ]);
    expect(textos(ordenarOpcoesDoSelect(opcoes, 'recebida'))).toEqual(['Escolha uma situação', 'Todas', ...situacoes]);
  });

  it('ordem "recebida" desliga (período, nível)', () => {
    const periodo = [opcao('7', 'Últimos 7 dias'), opcao('90', 'Últimos 90 dias'), opcao('30', 'Últimos 30 dias')];
    expect(valores(ordenarOpcoesDoSelect(periodo, 'recebida'))).toEqual(['7', '90', '30']);
    expect(valores(ordenarOpcoesDoSelect(periodo))).toEqual(['7', '30', '90']);
  });

  it('texto em partes é ordenado dentro do bloco; opção opaca fica no lugar', () => {
    const nos = [
      opcao('x', createElement('span', null, 'X')),
      opcao('z', ['Filial ', 'Zeta']),
      opcao('a', ['Filial ', 'Alfa']),
    ];
    expect(valores(ordenarOpcoesDoSelect(nos))).toEqual(['x', 'a', 'z']);
  });

  it('filhos booleanos, nulos ou indefinidos em array são ignorados sem tornar a opção opaca', () => {
    const inativo = false;
    const nos = [
      opcao('z', ['Filial ', inativo, null, undefined, 'Zeta']),
      opcao('b', ['Filial ', null, true, 'Beta']),
      opcao('x', ['Filial ', inativo, createElement('span', null, 'X')]),
      opcao('a', ['Filial ', undefined, 'Alfa']),
    ];
    expect(valores(ordenarOpcoesDoSelect(nos))).toEqual(['b', 'z', 'x', 'a']);
  });

  it('mantém grupos e componentes opacos no lugar e ordena opções pelo label visível', () => {
    const grupo = createElement('optgroup', { key: 'grupo', label: 'Regiões', disabled: true }, [
      opcao('ns', 'Norte'),
      opcao('ss', 'Sul'),
    ]);
    function OpcaoOpaca() {
      return opcao('opaca', 'Opaca');
    }
    const opaca = createElement(OpcaoOpaca, { key: 'opaca' });
    const rotuloExplicito = createElement('option', { key: 'r', label: 'Água' }, 'Zeta');
    const empate = createElement('option', { key: 'e', label: 'agua' }, 'Outro');
    const nos = [opcao('b', 'Boa Vista'), rotuloExplicito, empate, grupo, opcao('c', 'Central'), opaca, opcao('a', 'Alfa')];
    const ordenadas = ordenarOpcoesDoSelect(nos);
    expect(valores(ordenadas)).toEqual([undefined, undefined, 'b', undefined, 'c', undefined, 'a']);
    expect(ordenadas.slice(0, 2).map((n) => isValidElement(n) && n.props)).toEqual([
      rotuloExplicito.props,
      empate.props,
    ]);
    expect(isValidElement(ordenadas[3]) && ordenadas[3].props).toEqual(grupo.props);
    expect(isValidElement(ordenadas[5]) && ordenadas[5].type).toBe(OpcaoOpaca);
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
