import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListaDeRotas, type LinhaDeRota } from './routes-lista-erp';

const linhasExemplo: LinhaDeRota[] = [
  {
    key: 'v1:2026-12-12',
    sellerId: 'v1',
    date: '2026-12-12',
    route: {
      id: 'rota-1',
      seller_id: 'v1',
      date: '2026-12-12',
      stops: [
        {
          id: 'p1',
          sequence: 1,
          status: 'pending',
          customer: {
            id: 'c1',
            name: 'Auto Peças Manaus',
            lat: -3.119,
            lng: -60.0217,
            address: null,
          },
        },
      ],
    } as unknown as LinhaDeRota['route'],
  },
];

describe('ACH-3B-16 / UX-3C-03: tabela de Roteirização (/rotas)', () => {
  it('usa cabeçalho Azul noite (bg-accent text-white) em caixa alta e nunca bg-ground claro', () => {
    const html = renderToStaticMarkup(
      createElement(ListaDeRotas, {
        rows: linhasExemplo,
        vendedores: { v1: 'Camila Freitas' },
        equipes: { v1: 'Equipe Norte' },
        base: () => ({ lat: -3.1, lng: -60.02 }),
        carregando: false,
        podeEditar: true,
        podeCriarDia: () => true,
        onEditar: () => undefined,
        onCriar: () => undefined,
        onCopiar: () => undefined,
        onSemana: () => undefined,
        onMapa: () => undefined,
      }),
    );

    expect(html).toContain('data-testid="rotas.tabela-wrap"');
    expect(html).toContain('overflow-x-auto');
    expect(html).toMatch(/<thead class="bg-accent text-white">/);
    expect(html).toContain('uppercase');
    expect(html).not.toContain('bg-ground text-ink-2');
    // Colunas secundárias ocultas abaixo de lg para não cortar Ações ▾ em 640 px e 390 px
    expect(html).toContain('hidden lg:table-cell');
    expect(html).toContain('Camila Freitas');
    expect(html).toContain('Planejada');
  });
});
