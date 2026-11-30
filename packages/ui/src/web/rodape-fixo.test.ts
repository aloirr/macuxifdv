import { describe, expect, it } from 'vitest';
import { ALTURA_RODAPE_FIXO, bordaDoAviso, CLASSE_RESERVA_DO_RODAPE, classesDaPilhaDeAvisos, classesDoRodapeFixo, RESPIRO_ACIMA_DO_RODAPE } from './rodape-fixo';

const lista = (c: string) => c.split(/\s+/);

// T-0213 (componentes.md §5.7): rodapé fixo da página de cadastro.
describe('RodapeFixo', () => {
  it('fixo: preso ao pé, depois do menu lateral de 240 px a partir de 768 px', () => {
    const c = lista(classesDoRodapeFixo());
    expect(c).toEqual(expect.arrayContaining(['fixed', 'inset-x-0', 'bottom-0', 'md:left-[240px]', 'z-30']));
    expect(classesDoRodapeFixo('fixo')).toBe(classesDoRodapeFixo());
  });
  it('colado: sticky no pé do conteúdo (construtor, edição de trilha)', () => {
    const c = lista(classesDoRodapeFixo('colado'));
    expect(c).toEqual(expect.arrayContaining(['sticky', 'bottom-0']));
    expect(c).not.toContain('fixed');
  });
  it('branco, divisória line em cima, botões à direita, sem sombra', () => {
    for (const p of ['fixo', 'colado'] as const) {
      const c = lista(classesDoRodapeFixo(p));
      expect(c).toEqual(expect.arrayContaining(['bg-surface', 'border-t', 'border-line', 'justify-end']));
      expect(c.some((x) => x.startsWith('shadow'))).toBe(false);
    }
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
  it('destaque (MC-2098): borda Azul noite, o par do Azul suave', () => {
    expect(lista(bordaDoAviso('destaque'))).toContain('border-accent');
  });
  it('info: borda `field` (3,75:1; MC-2104), não `line`', () => {
    expect(lista(bordaDoAviso('info'))).toContain('border-field');
    expect(lista(bordaDoAviso('info'))).not.toContain('border-line');
  });
});
