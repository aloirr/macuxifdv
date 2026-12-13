import { describe, expect, it } from 'vitest';
import { REGRA_DA_SENHA, SENHA_MAX_CARACTERES, SENHA_MIN_CARACTERES, faltasNaSenha, mensagemDaSenha, senhaServe } from './senha';

describe('RN-CORE-32: senha com 8+ caracteres, letras e caractere especial (regra global 08/12/2026)', () => {
  it('RN-CORE-32: senha completa não tem falta (com ou sem número)', () => {
    expect(faltasNaSenha('Abcdefg!')).toEqual([]);
    expect(senhaServe('Abcdefg!')).toBe(true);
    expect(faltasNaSenha('Abcdef1!')).toEqual([]);
    expect(senhaServe('Abcdef1!')).toBe(true);
  });
  it('RN-CORE-32: aponta cada falta isolada', () => {
    expect(faltasNaSenha('1234567!')).toEqual(['letra']);
    expect(faltasNaSenha('abcdefg1')).toEqual(['especial']);
    expect(faltasNaSenha('Ab1!')).toEqual(['caracteres']);
  });
  it('RN-CORE-32: combinações de faltas vêm na ordem caracteres, letra, especial', () => {
    expect(faltasNaSenha('abcdefgh')).toEqual(['especial']);
    expect(faltasNaSenha('12345678')).toEqual(['letra', 'especial']);
    expect(faltasNaSenha('!!!!!!!!')).toEqual(['letra']);
    expect(faltasNaSenha('a')).toEqual(['caracteres', 'especial']);
    expect(faltasNaSenha('')).toEqual(['caracteres', 'letra', 'especial']);
  });
  it('RN-CORE-32: letra acentuada vale como letra', () => {
    expect(faltasNaSenha('çãoabcd!')).toEqual([]);
    expect(faltasNaSenha('ÇÃOABCD!')).toEqual([]);
  });
  it('RN-CORE-32: espaço é permitido mas não conta como especial nem para o mínimo de 8 caracteres', () => {
    expect(faltasNaSenha('abcd 1234')).toEqual(['especial']);
    expect(faltasNaSenha('abc def!')).toEqual(['caracteres']);
    expect(faltasNaSenha('abcde fg!')).toEqual([]);
  });
  it('RN-CORE-32 (2A-06): não há trim e espaços no meio não preenchem o mínimo de 8 caracteres úteis', () => {
    expect(faltasNaSenha('a  !   bc')).toEqual(['caracteres']);
    expect(faltasNaSenha('a      !')).toEqual(['caracteres']);
    expect(faltasNaSenha('        a!')).toEqual(['espaco', 'caracteres']);
    expect(faltasNaSenha('a!        ')).toEqual(['espaco', 'caracteres']);
    expect(faltasNaSenha('   a   !   ')).toEqual(['espaco', 'caracteres']);
    expect(faltasNaSenha('Abc def!gh')).toEqual([]);
    expect(faltasNaSenha('  a1!   ')).toEqual(['espaco', 'caracteres']);
  });
  it('RN-CORE-32: emoji conta como um caractere (ponto de código) e como especial', () => {
    expect(faltasNaSenha('abc123😀')).toEqual(['caracteres']);
    expect(faltasNaSenha('abcd123😀')).toEqual([]);
    expect(faltasNaSenha('a1😀😀😀😀😀😀')).toEqual([]);
  });
  it('RN-CORE-32: limites de 8 e de 200 caracteres', () => {
    expect(SENHA_MIN_CARACTERES).toBe(8);
    expect(SENHA_MAX_CARACTERES).toBe(200);
    expect(faltasNaSenha('Abcde1!')).toEqual(['caracteres']); // 7
    expect(faltasNaSenha('Abcdefg!')).toEqual([]); // 8
    expect(faltasNaSenha(`${'a'.repeat(197)}1!A`)).toEqual([]); // 200
    expect(faltasNaSenha(`${'a'.repeat(198)}1!A`)).toEqual(['caracteres']); // 201
    expect(faltasNaSenha(`${'😀'.repeat(198)}a1`)).toEqual([]); // 200 pontos de código (400 unidades UTF-16)
  });
  it('RN-CORE-32: texto da ajuda do campo aprovado (regra global 08/12/2026)', () => {
    expect(REGRA_DA_SENHA).toBe('Pelo menos 8 caracteres, com letras e caractere especial.');
  });
  it('RN-CORE-32: a mensagem diz o que falta', () => {
    expect(mensagemDaSenha([])).toBeNull();
    expect(mensagemDaSenha(['letra'])).toBe('Falta uma letra.');
    expect(mensagemDaSenha(['especial'])).toBe('Falta um caractere especial.');
    expect(mensagemDaSenha(['letra', 'especial'])).toBe('Faltam uma letra e um caractere especial.');
    expect(mensagemDaSenha(['caracteres'])).toBe('A senha precisa ter pelo menos 8 caracteres.');
    expect(mensagemDaSenha(['caracteres', 'especial'])).toBe('A senha precisa ter pelo menos 8 caracteres. Falta um caractere especial.');
    expect(mensagemDaSenha(['caracteres'], 'a'.repeat(201))).toBe('A senha pode ter até 200 caracteres.');
  });
});

describe('RN-CORE-32: espaço no começo ou no fim invalida a senha (criação e troca)', () => {
  it('RN-CORE-32: só espaços ou vazia caem nas faltas de antes, sem a falta espaco', () => {
    expect(faltasNaSenha('        ')).toEqual(['caracteres', 'letra', 'especial']);
    expect(faltasNaSenha('')).toEqual(['caracteres', 'letra', 'especial']);
    expect(mensagemDaSenha(faltasNaSenha('        '))).toBe('A senha precisa ter pelo menos 8 caracteres. Faltam uma letra e um caractere especial.');
  });
  it('RN-CORE-32: espaço na ponta só vale com algum caractere que não é espaço', () => {
    expect(faltasNaSenha(' Abc123!x')).toEqual(['espaco']);
    expect(faltasNaSenha('Abc123!x ')).toEqual(['espaco']);
    expect(faltasNaSenha('Abc 123!x')).toEqual([]);
  });
  it('RN-CORE-32: espaço na ponta é uma falta e a mensagem é a constante única', () => {
    expect(faltasNaSenha(' Abcdef1!')).toEqual(['espaco']);
    expect(faltasNaSenha('Abcdef1! ')).toEqual(['espaco']);
    expect(senhaServe(' Abcdef1!')).toBe(false);
    expect(mensagemDaSenha(['espaco'])).toBe('A senha não pode ter espaço no começo nem no fim. Apague o espaço e tente de novo.');
    expect(mensagemDaSenha(faltasNaSenha(' ab'))).toBe('A senha não pode ter espaço no começo nem no fim. Apague o espaço e tente de novo.');
  });
  it('RN-CORE-32: espaço no meio continua valendo', () => {
    expect(faltasNaSenha('Abc def1!')).toEqual([]);
  });
});
