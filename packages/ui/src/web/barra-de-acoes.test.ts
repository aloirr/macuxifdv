/** Regra 12 (30/11/2026): BarraDeAcoes do web (docs/design/v1044-entrada-sem-empresa.md §6). Sem react-dom: chamada como função. */
import { describe, expect, it } from 'vitest';

import { BarraDeAcoes, RESERVA_DA_BARRA_WEB } from './barra-de-acoes';
import { BARRA_DE_ACOES } from '../comum/barra-de-acoes';
import { classesDoBotao } from './ui';

type No = { type: unknown; props: Record<string, unknown> & { className?: string; children?: unknown } };
const filhos = (n: No): No[] => {
  const miolo = n.props.children as No;
  return miolo.props.children as No[];
};
const classes = (n: No) => String(n.props.className).split(/\s+/);

describe('BarraDeAcoes (web)', () => {
  const barra = BarraDeAcoes({
    acoes: [
      { id: 'voltar', rotulo: 'Voltar ao login', papel: 'secundaria', testId: 'esqueci.voltar' },
      { id: 'enviar', rotulo: 'Enviar instruções', papel: 'principal', tipo: 'submit', testId: 'esqueci.enviar' },
    ],
  }) as unknown as No;

  it('grupo nomeado, colado ao pé da área útil (T-0228: sticky no desktop e celular, nunca fixed), com a linha de cima', () => {
    expect(barra.props.role).toBe('group');
    expect(barra.props['aria-label']).toBe('Ações');
    expect(classes(barra)).toEqual(expect.arrayContaining(['sticky', 'bottom-[var(--faixa-rodape-altura,0px)]', 'mt-auto', 'w-full', 'border-t', 'bg-surface']));
    expect(classes(barra)).not.toContain('max-sm:static');
    expect(classes(barra)).not.toContain('fixed');
    // MC-2005: marca a barra fixa para o toast subir acima dela
    expect(barra.props['data-barra-fixa']).toBe('');
  });

  it('principal à esquerda (1º na ordem do DOM, submit), secundária depois', () => {
    const [a, b] = filhos(barra) as [No, No];
    expect(a.props.variant).toBe('primary');
    expect(a.props.type).toBe('submit');
    expect(a.props.children).toBe('Enviar instruções');
    expect(b.props.variant).toBe('secondary');
    expect(b.props.type).toBe('button');
  });

  it('celular divide a largura; a partir de 640 px, largura do texto com mínimo de 160', () => {
    const [a] = filhos(barra) as [No];
    expect(classes(a)).toEqual(expect.arrayContaining(['flex-1', 'sm:flex-none', `sm:min-w-[${BARRA_DE_ACOES.larguraMinimaNoWeb}px]`]));
  });

  it('MC-2100: abaixo de 640 px o botão tem 44 de altura; a partir de 640 px, os 34 da densidade corporativa', () => {
    const [a] = filhos(barra) as [No];
    expect(classes(a)).toContain('max-sm:h-11');
    expect(classesDoBotao('primary')).toContain('h-[34px]');
  });

  it('destrutiva vai para a ponta direita', () => {
    const b = BarraDeAcoes({
      fixa: false,
      acoes: [
        { id: 'excluir', rotulo: 'Excluir', papel: 'perigo' },
        { id: 'salvar', rotulo: 'Salvar', papel: 'principal' },
      ],
    }) as unknown as No;
    const [s, e] = filhos(b) as [No, No];
    expect(s.props.children).toBe('Salvar');
    expect(e.props.variant).toBe('danger');
    expect(classes(e)).toContain('sm:ml-auto');
    expect(classes(s)).not.toContain('sm:ml-auto');
    expect(classes(b)).not.toContain('fixed');
  });

  it('a reserva do conteúdo bate com a medida', () => {
    expect(RESERVA_DA_BARRA_WEB).toBe(`pb-[${BARRA_DE_ACOES.reservaNoWeb}px]`);
  });
});
