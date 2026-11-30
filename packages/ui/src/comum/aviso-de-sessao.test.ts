/** T-0211 (ADR 0079, RN-CORE-82): aviso "Sua sessão vai expirar" (docs/design/v1044-sessao-inatividade.md). */
import { describe, expect, it } from 'vitest';

import { conteudoDoAvisoDeSessao, leituraDoRestante, relogioDoRestante, TEXTOS_AVISO_DE_SESSAO } from './aviso-de-sessao';

describe('relogioDoRestante', () => {
  it('m:ss arredondado para cima, nunca negativo', () => {
    expect(relogioDoRestante(120_000)).toBe('2:00');
    expect(relogioDoRestante(119_001)).toBe('2:00');
    expect(relogioDoRestante(119_000)).toBe('1:59');
    expect(relogioDoRestante(65_000)).toBe('1:05');
    expect(relogioDoRestante(1)).toBe('0:01');
    expect(relogioDoRestante(0)).toBe('0:00');
    expect(relogioDoRestante(-5)).toBe('0:00');
  });
});

describe('leituraDoRestante', () => {
  it('por extenso, no singular e no plural', () => {
    expect(leituraDoRestante(120_000)).toBe('2 minutos');
    expect(leituraDoRestante(61_000)).toBe('1 minuto e 1 segundo');
    expect(leituraDoRestante(65_000)).toBe('1 minuto e 5 segundos');
    expect(leituraDoRestante(40_000)).toBe('40 segundos');
  });
});

describe('conteudoDoAvisoDeSessao', () => {
  it('inatividade: relógio e "Continuar"', () => {
    const c = conteudoDoAvisoDeSessao({ motivo: 'inatividade', continuar: true, restanteMs: 119_000 });
    expect(c.titulo).toBe('Sua sessão vai expirar');
    expect(c.texto).toBe('Ela termina em 1:59 por falta de uso.');
    expect(c.leitura).toBe('Ela termina em 1 minuto e 59 segundos por falta de uso.');
    expect(c.botao).toEqual({ rotulo: 'Continuar', acao: 'continuar' });
  });
  it('teto: sem "Continuar", só "Entendi"', () => {
    const c = conteudoDoAvisoDeSessao({ motivo: 'teto', continuar: false, restanteMs: 90_000 });
    expect(c.texto).toBe('Ela termina em 1:30 pelo limite de tempo. Salve o que estiver fazendo.');
    expect(c.botao).toEqual({ rotulo: 'Entendi', acao: 'fechar' });
  });
  it('continuar falso vale como teto (o SDK manda; nunca oferece "Continuar" que não adianta)', () => {
    expect(conteudoDoAvisoDeSessao({ motivo: 'inatividade', continuar: false, restanteMs: 1000 }).botao.acao).toBe('fechar');
  });
  it('nenhum texto com prefixo de aviso (ADR 0078 D6)', () => {
    for (const t of [TEXTOS_AVISO_DE_SESSAO.titulo, TEXTOS_AVISO_DE_SESSAO.inatividade('1:00'), TEXTOS_AVISO_DE_SESSAO.teto('1:00')]) {
      expect(t).not.toMatch(/^(Erro|Aviso|Atenção|Pronto|Sucesso)\s*[.:]/);
    }
  });
});
