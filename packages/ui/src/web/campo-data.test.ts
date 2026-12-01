import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { CLASSE_BARRA_FILTROS, FilterBar } from './ui';

const TIPOS = ':is([type=date],[type=month],[type=time],[type=datetime-local])';

describe('Filtro de data não passa da borda no celular (T-0224, item 3)', () => {
  it('a barra de filtros estica o rótulo e o campo de data, do kit ou cru, até 640 px', () => {
    expect(CLASSE_BARRA_FILTROS.split(' ')).toEqual(
      expect.arrayContaining([`max-sm:[&>label:has(>input${TIPOS})]:w-full`, `max-sm:[&>label>input${TIPOS}]:w-full`]),
    );
    expect((FilterBar({ children: null }) as ReactElement<{ className?: string }>).props.className).toBe(CLASSE_BARRA_FILTROS);
  });
});
