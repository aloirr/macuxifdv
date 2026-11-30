/** Sino do BKO (T-0217): lido por usuário, ordem, cursor e limite — RN-CORE-93 a RN-CORE-96. */
import { describe, expect, it } from 'vitest';
import { comunicadoLido, limiteDaPagina, ordenarComunicados, paginaDeNotificacoes } from './comunicados';

const U = '2026-11-10T12:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const linha = (n: number, publicado_em: string) => ({ id: id(n), publicado_em });

describe('comunicadoLido (RN-CORE-94)', () => {
  it('RN-CORE-94: com leitura gravada do usuário, está lido', () => {
    expect(comunicadoLido({ publicado_em: '2026-11-20T10:00:00.000Z', lida_em: '2026-11-21T10:00:00.000Z', usuario_criado_em: U })).toBe(true);
  });
  it('RN-CORE-94: sem leitura e publicado depois da criação do usuário, não está lido', () => {
    expect(comunicadoLido({ publicado_em: '2026-11-20T10:00:00.000Z', lida_em: null, usuario_criado_em: U })).toBe(false);
  });
  it('RN-CORE-94: publicado antes da criação do usuário conta como lido', () => {
    expect(comunicadoLido({ publicado_em: '2026-11-01T10:00:00.000Z', lida_em: null, usuario_criado_em: U })).toBe(true);
  });
  it('RN-CORE-94: publicado na mesma hora da criação do usuário não está lido (só o anterior conta)', () => {
    expect(comunicadoLido({ publicado_em: U, lida_em: null, usuario_criado_em: U })).toBe(false);
  });
});

describe('ordenarComunicados (RN-CORE-93)', () => {
  it('RN-CORE-93: do mais novo para o mais antigo; empate em publicado_em desempata por id desc', () => {
    const a = linha(1, '2026-11-20T10:00:00.000Z');
    const b = linha(2, '2026-11-20T10:00:00.000Z');
    const c = linha(3, '2026-11-25T10:00:00.000Z');
    expect(ordenarComunicados([a, b, c]).map((x) => x.id)).toEqual([c.id, b.id, a.id]);
  });
});

describe('limiteDaPagina (RN-CORE-93)', () => {
  it('RN-CORE-93: limite padrão 20 e máximo 50', () => {
    expect(limiteDaPagina(undefined)).toBe(20);
    expect(limiteDaPagina(5)).toBe(5);
    expect(limiteDaPagina(500)).toBe(50);
    expect(limiteDaPagina(0)).toBe(20);
  });
});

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
