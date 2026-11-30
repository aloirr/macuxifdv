import { describe, expect, it } from 'vitest';
import { IconAmpliar, IconChevronLeft, IconChevronRight, IconFoto } from './icons';

interface No {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

describe('ícones das fotos do cliente (T-0200)', () => {
  it('ampliar, foto e seta para a esquerda existem e aceitam o tamanho', () => {
    for (const Icone of [IconAmpliar, IconFoto, IconChevronLeft]) {
      const no = Icone({ size: 22 }) as unknown as No;
      expect(no.props.size).toBe(22);
      expect(no.props.children).toBeTruthy();
    }
  });

  it('a seta para a esquerda é o espelho da seta para a direita', () => {
    const d = (no: No) => ((no.props.children as No).props.d as string);
    expect(d(IconChevronRight({}) as unknown as No)).toBe('m9 6 6 6-6 6');
    expect(d(IconChevronLeft({}) as unknown as No)).toBe('m15 6-6 6 6 6');
  });
});
