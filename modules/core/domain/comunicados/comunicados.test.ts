/** Sino do BKO (T-0217): cursor — RN-CORE-93 a RN-CORE-96. */
import { describe, expect, it } from 'vitest';
import { paginaDeNotificacoes } from './comunicados';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const linha = (n: number, publicado_em: string) => ({ id: id(n), publicado_em });

describe('paginaDeNotificacoes (RN-CORE-93)', () => {
  const tres = [linha(3, '2026-11-25T10:00:00.000Z'), linha(2, '2026-11-24T10:00:00.000Z'), linha(1, '2026-11-23T10:00:00.000Z')];
  it('RN-CORE-93: com uma linha a mais, corta e devolve o cursor <publicado_em>~<id> do último entregue', () => {
    const p = paginaDeNotificacoes(tres, 2);
    expect(p.itens.map((x) => x.id)).toEqual([id(3), id(2)]);
    expect(p.proximo_cursor).toBe(`2026-11-24T10:00:00.000Z~${id(2)}`);
  });
  it('RN-CORE-93: sem linha a mais, não há próximo cursor', () => {
    const p = paginaDeNotificacoes(tres.slice(0, 2), 2);
    expect(p.itens).toHaveLength(2);
    expect(p.proximo_cursor).toBeNull();
  });
  it('RN-CORE-93: página vazia', () => {
    expect(paginaDeNotificacoes([], 20)).toEqual({ itens: [], proximo_cursor: null });
  });
});
