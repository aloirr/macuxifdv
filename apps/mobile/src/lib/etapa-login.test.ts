/**
 * T-0094 (🟡 2 da revisão de UX da fatia W, R-20261108-054817; spec docs/design/ciclo-de-senha.md §2 item 8 e §3
 * Confirmação item 4): ao voltar da "Crie sua senha", do "Esqueci a senha" ou pelo voltar do Android, o login reabre com
 * o e-mail preenchido. A senha nunca volta. T-0209 (ADR 0078): nenhuma etapa leva o código da empresa.
 */
import { describe, expect, it } from 'vitest';

import { areaDaFaixa, ETAPA_INICIAL, etapaDeVolta, propsDoLogin } from './etapa-login';

describe('etapaDeVolta', () => {
  it('guarda o aviso e o e-mail (sem espaços nas pontas)', () => {
    expect(etapaDeVolta('Link vencido', ' ana@uma.com ')).toEqual({ tipo: 'entrar', aviso: 'Link vencido', email: 'ana@uma.com' });
  });
  it('vazio ou ausente vira "sem valor"', () => {
    expect(etapaDeVolta(undefined, '  ')).toEqual(ETAPA_INICIAL);
  });
  it('nunca carrega a senha nem o código da empresa', () => {
    const chaves = Object.keys(etapaDeVolta(null, 'ana@uma.com'));
    expect(chaves).not.toContain('senha_atual');
    expect(chaves.some((k) => /codigo/i.test(k))).toBe(false);
  });
});

describe('propsDoLogin', () => {
  it('primeira abertura: nenhum e-mail e nada da empresa', () => {
    expect(propsDoLogin(ETAPA_INICIAL)).toEqual({ key: 'entrar|', aviso: null });
  });
  it('de volta da troca ou do pedido: o e-mail digitado, e a tela renasce (key nova)', () => {
    const props = propsDoLogin(etapaDeVolta(null, 'ana@uma.com'));
    expect(props).toEqual({ key: 'entrar|ana@uma.com', aviso: null, emailInicial: 'ana@uma.com' });
    expect(props.key).not.toBe(propsDoLogin(etapaDeVolta(null, 'bia@uma.com')).key);
  });
});

describe('areaDaFaixa', () => {
  it('Campo e Gestão com o nome da área na faixa', () => {
    expect(areaDaFaixa('campo')).toBe('Campo');
    expect(areaDaFaixa('gestao')).toBe('Gestão');
  });
});
