import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { CLASSE_BARRA_FILTROS, CLASSE_CAMPO, CLASSE_CAMPO_BASE, CLASSE_CAMPO_DATA, FilterBar, TextField } from './ui';

type El = ReactElement<{ className?: string; children?: unknown }>;
const filhos = (e: El) => ([] as unknown[]).concat(e.props.children) as El[];
const TIPOS = ':is([type=date],[type=month],[type=time],[type=datetime-local])';

describe('Campo de data não passa da borda no celular (T-0224, item 3)', () => {
  it('data, mês e hora encolhem até a caixa; só o iOS perde o visual nativo; data à esquerda', () => {
    for (const classe of [`[&${TIPOS}]:min-w-0`, `[&${TIPOS}]:max-w-full`, `supports-[-webkit-touch-callout:none]:[&${TIPOS}]:appearance-none`, '[&::-webkit-date-and-time-value]:text-left', '[&::-webkit-date-and-time-value]:min-h-[1.5em]']) {
      expect(CLASSE_CAMPO_DATA.split(' ')).toContain(classe);
    }
  });

  it('vale em todo campo do kit (base, formulário e filtro de texto)', () => {
    expect(CLASSE_CAMPO_BASE).toContain(CLASSE_CAMPO_DATA);
    expect(CLASSE_CAMPO).toContain(CLASSE_CAMPO_DATA);
    expect(CLASSE_CAMPO.split(' ')).toContain('w-full');
    const rotulo = TextField({ label: 'Dia' }) as El;
    expect(filhos(rotulo)[1]!.props.className).toContain(CLASSE_CAMPO_DATA);
  });

  it('filtro de data do kit ocupa a linha inteira até 640 px; o de texto não muda', () => {
    const data = TextField({ label: 'Dia', type: 'date' }) as El;
    expect(data.props.className!.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'max-sm:w-full']));
    expect(filhos(data)[1]!.props.className!.split(' ')).toContain('max-sm:w-full');
    const texto = TextField({ label: 'Código' }) as El;
    expect(texto.props.className!.split(' ')).not.toContain('max-sm:w-full');
    expect(filhos(texto)[1]!.props.className!.split(' ')).not.toContain('max-sm:w-full');
  });

  it('a barra de filtros estica o rótulo e o campo de data cru dos módulos até 640 px', () => {
    expect(CLASSE_BARRA_FILTROS.split(' ')).toEqual(
      expect.arrayContaining([`max-sm:[&>label:has(>input${TIPOS})]:w-full`, `max-sm:[&>label>input${TIPOS}]:w-full`]),
    );
    expect((FilterBar({ children: null }) as El).props.className).toBe(CLASSE_BARRA_FILTROS);
  });
});
