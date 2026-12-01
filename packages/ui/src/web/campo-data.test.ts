import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { CLASSE_ACOES_CABECALHO, CLASSE_BARRA_FILTROS, FilterBar, PageHeader } from './ui';

const TIPOS = ':is([type=date],[type=month],[type=time],[type=datetime-local])';

describe('Filtro de data não passa da borda no celular (T-0224, item 3)', () => {
  it('a barra de filtros estica o rótulo e o campo de data, do kit ou cru, até 640 px', () => {
    expect(CLASSE_BARRA_FILTROS.split(' ')).toEqual(
      expect.arrayContaining([`max-sm:[&>label:has(>input${TIPOS})]:w-full`, `max-sm:[&>label>input${TIPOS}]:w-full`]),
    );
    expect((FilterBar({ children: null }) as ReactElement<{ className?: string }>).props.className).toBe(CLASSE_BARRA_FILTROS);
  });
});

describe('Ações do cabeçalho não passam da borda no celular (T-0224, item 3)', () => {
  it('até 640 px a linha de ações se limita à largura da tela e os botões quebram linha', () => {
    expect(CLASSE_ACOES_CABECALHO.split(' ')).toEqual(
      expect.arrayContaining(['flex-wrap', 'max-sm:min-w-0', 'max-sm:max-w-full']),
    );
    const cabecalho = PageHeader({ title: 'Metas', actions: 'x' }) as ReactElement<{ children: ReactElement[] }>;
    const acoes = cabecalho.props.children[1] as ReactElement<{ className?: string }>;
    expect(acoes.props.className).toBe(CLASSE_ACOES_CABECALHO);
  });
});
