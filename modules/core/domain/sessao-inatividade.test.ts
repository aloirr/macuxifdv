import { describe, expect, it } from 'vitest';
import { SESSAO_WEB } from '@macuxi/platform-sdk';
import { deveMarcarUso, estadoDaSessaoWeb, expiracoesDaSessao, tetoDaSessaoWebHoras } from './sessao-inatividade';

const inicio = new Date('2026-11-30T12:00:00Z');
const em = (base: Date, min: number) => new Date(base.getTime() + min * 60_000);

describe('RN-CORE-82: a sessão do BKO e a do portal expiram por inatividade (60 min) e por teto (12 h e 8 h)', () => {
  it('RN-CORE-82: a regra usa os limites do SDK (60 min, 12 h no BKO, 8 h no portal)', () => {
    expect(SESSAO_WEB.inatividadeMin).toBe(60);
    expect(tetoDaSessaoWebHoras('bko')).toBe(12);
    expect(tetoDaSessaoWebHoras('portal')).toBe(8);
  });

  it('RN-CORE-82: 59 min sem uso, a sessão está viva', () => {
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: inicio, agora: em(inicio, 59), tetoHoras: 12 })).toBe('viva');
  });

  it('RN-CORE-82: exatamente 60 min sem uso ainda vale; 61 min sem uso, inativa', () => {
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: inicio, agora: em(inicio, 60), tetoHoras: 12 })).toBe('viva');
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: inicio, agora: em(inicio, 61), tetoHoras: 12 })).toBe('inativa');
  });

  it('RN-CORE-82: o uso recente adia a inatividade (conta a partir do último uso, não do login)', () => {
    const uso = em(inicio, 300);
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(uso, 59), tetoHoras: 12 })).toBe('viva');
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(uso, 61), tetoHoras: 12 })).toBe('inativa');
  });

  it('RN-CORE-82: 12 h desde o login no BKO é o teto, mesmo com uso agora há pouco', () => {
    const uso = em(inicio, 12 * 60 - 1);
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(inicio, 12 * 60 - 1), tetoHoras: 12 })).toBe('viva');
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(inicio, 12 * 60), tetoHoras: 12 })).toBe('teto');
  });

  it('RN-CORE-82: 8 h desde o login no portal é o teto, mesmo com uso agora há pouco', () => {
    const uso = em(inicio, 8 * 60 - 1);
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(inicio, 8 * 60 - 1), tetoHoras: 8 })).toBe('viva');
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: uso, agora: em(inicio, 8 * 60), tetoHoras: 8 })).toBe('teto');
  });

  it('RN-CORE-82: o teto vence a inatividade quando os dois passaram (código SESSAO_TETO)', () => {
    expect(estadoDaSessaoWeb({ iniciadaEm: inicio, ultimoUsoEm: inicio, agora: em(inicio, 13 * 60), tetoHoras: 12 })).toBe('teto');
  });

  it('RN-CORE-82: o uso é marcado no máximo uma vez por minuto', () => {
    expect(deveMarcarUso(inicio, em(inicio, 0))).toBe(false);
    expect(deveMarcarUso(inicio, new Date(inicio.getTime() + 59_999))).toBe(false);
    expect(deveMarcarUso(inicio, new Date(inicio.getTime() + 60_000))).toBe(true);
    expect(deveMarcarUso(inicio, em(inicio, 30))).toBe(true);
  });

  it('RN-CORE-82: as expirações são o último uso + 60 min e o início + teto, em ISO UTC', () => {
    const uso = em(inicio, 10);
    expect(expiracoesDaSessao({ iniciadaEm: inicio, ultimoUsoEm: uso, tetoHoras: 12 })).toEqual({
      expira_inatividade_em: '2026-11-30T13:10:00.000Z',
      expira_teto_em: '2026-12-01T00:00:00.000Z',
    });
    expect(expiracoesDaSessao({ iniciadaEm: inicio, ultimoUsoEm: uso, tetoHoras: 8 }).expira_teto_em).toBe('2026-11-30T20:00:00.000Z');
  });
});
