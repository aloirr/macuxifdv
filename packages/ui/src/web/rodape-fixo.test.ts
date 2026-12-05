import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RodapeCadastro } from './cadastro';
import { ALTURA_RODAPE_FIXO, bordaDoAviso, CLASSE_RESERVA_DO_RODAPE, classesDaPilhaDeAvisos, classesDoRodapeFixo, RESPIRO_ACIMA_DO_RODAPE } from './rodape-fixo';

const lista = (c: string) => c.split(/\s+/);

// T-0213 / T-0224: rodapé fixo da página de cadastro com botões sempre embaixo e juntos, alinhados à esquerda.
describe('RodapeFixo', () => {
  it('fixo (paridade FDV = ERP): sticky acima do rodapé legal azul escuro (44 px), estático empilhado no mobile (max-sm:static flex-col), nunca fixed', () => {
    const c = lista(classesDoRodapeFixo());
    expect(c).toEqual(
      expect.arrayContaining([
        'sticky',
        'max-sm:static',
        'bottom-[var(--faixa-rodape-altura,44px)]',
        'mt-auto',
        'z-20',
        '-mx-4',
        'md:-mx-8',
        'max-sm:flex-col',
        'max-sm:items-stretch',
      ]),
    );
    expect(c).not.toContain('fixed');
    expect(classesDoRodapeFixo('fixo')).toBe(classesDoRodapeFixo());
  });
  it('colado: sticky no pé do conteúdo acima do rodapé legal e estático no mobile (max-sm:static)', () => {
    const c = lista(classesDoRodapeFixo('colado'));
    expect(c).toEqual(expect.arrayContaining(['sticky', 'max-sm:static', 'bottom-[var(--faixa-rodape-altura,44px)]', 'max-sm:flex-col']));
    expect(c).not.toContain('fixed');
  });
  it('fundo Pérola (bg-ground), divisória line em cima, botões à esquerda, sem sombra', () => {
    for (const p of ['fixo', 'colado'] as const) {
      const c = lista(classesDoRodapeFixo(p));
      expect(c).toEqual(expect.arrayContaining(['bg-ground', 'border-t', 'border-line', 'justify-start']));
      expect(c).not.toContain('justify-end');
      expect(c.some((x) => x.startsWith('shadow'))).toBe(false);
    }
  });
  it('RodapeCadastro coloca "+ Novo" à esquerda e ações logo ao lado, empilhando em w-full no mobile sem shrink-0', () => {
    const html = renderToStaticMarkup(
      createElement(RodapeCadastro, {
        novo: { aoClicar: () => undefined },
        acoes: [
          { id: 'csv', rotulo: 'Exportar CSV', aoEscolher: () => undefined },
          { id: 'atualizar', rotulo: 'Atualizar', aoEscolher: () => undefined },
        ],
      }),
    );
    expect(html).toContain('justify-start');
    expect(html).not.toContain('justify-end');
    expect(html).toContain('max-sm:flex-col');
    expect(html).toContain('max-sm:[&amp;&gt;button]:w-full');
    expect(html.indexOf('data-testid="cadastro.rodape.novo"')).toBeLessThan(html.indexOf('data-testid="cadastro.rodape.acoes"'));
  });
  it('altura: 1 + 12 + 42 + 12 = 67 px; 69 px com o botão de 44 px', () => {
    expect(ALTURA_RODAPE_FIXO).toEqual({ largo: 67, estreito: 69 });
  });
  it('a reserva no fim do conteúdo é a altura mais o respiro (a última linha nunca fica atrás)', () => {
    const c = lista(CLASSE_RESERVA_DO_RODAPE);
    expect(c).toContain(`h-[${ALTURA_RODAPE_FIXO.estreito + RESPIRO_ACIMA_DO_RODAPE}px]`);
    expect(c).toContain(`md:h-[${ALTURA_RODAPE_FIXO.largo + RESPIRO_ACIMA_DO_RODAPE}px]`);
  });
});

describe('aviso de salvo acima do rodapé fixo', () => {
  it('com rodapé fixo, sobe a altura dele mais o respiro; sem rodapé, a 16 px do pé', () => {
    const com = lista(classesDaPilhaDeAvisos(true));
    expect(com).toContain(`bottom-[${ALTURA_RODAPE_FIXO.estreito + RESPIRO_ACIMA_DO_RODAPE}px]`);
    expect(com).toContain(`md:bottom-[${ALTURA_RODAPE_FIXO.largo + RESPIRO_ACIMA_DO_RODAPE}px]`);
    expect(com).not.toContain('bottom-4');
    expect(lista(classesDaPilhaDeAvisos(false))).toContain('bottom-4');
  });
  it('borda da cor do tom, sem sombra', () => {
    expect(lista(bordaDoAviso('success'))).toEqual(expect.arrayContaining(['border', 'border-success']));
    expect(lista(bordaDoAviso('danger'))).toContain('border-danger');
    expect(bordaDoAviso('info')).not.toMatch(/shadow/);
  });
  it('info: borda `field` (3,75:1; MC-2104), não `line`', () => {
    expect(lista(bordaDoAviso('info'))).toContain('border-field');
    expect(lista(bordaDoAviso('info'))).not.toContain('border-line');
  });
});
