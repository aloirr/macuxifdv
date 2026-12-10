import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorMessage, MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL, MENSAGEM_ERRO_PADRAO } from './erros';

describe('errorMessage (sanitização de erros técnicos na tela do vendedor)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('oculta erro cru do expo-sqlite (NativeDatabase.prepareAsync / NativeStatement released)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error(
      "Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: The 2nd argument cannot be cast to type class expo.modules.sqlite.NativeStatement (received class java.lang.Integer)\n→ Caused by: Cannot use shared object that was already released",
    );
    expect(errorMessage(err)).toBe(MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('oculta ZodError, erros nativos JS e erros SQLite/Java sem vazar jargão ao vendedor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const zod = Object.assign(new Error('[{"code":"invalid_type"}]'), { name: 'ZodError' });
    const zodMin = Object.assign(new Error('falha interna'), { issues: [{ path: ['id'] }] });
    expect(errorMessage(zod)).toBe(MENSAGEM_ERRO_PADRAO);
    expect(errorMessage(zodMin)).toBe(MENSAGEM_ERRO_PADRAO);
    expect(errorMessage(new TypeError('x.map is not a function'))).toBe(MENSAGEM_ERRO_PADRAO);
    expect(errorMessage(new SyntaxError("Unexpected token '<'"))).toBe(MENSAGEM_ERRO_PADRAO);
    expect(errorMessage(new Error('java.io.IOException: broken pipe'))).toBe(MENSAGEM_ERRO_PADRAO);
    expect(errorMessage(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed'))).toBe(MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL);
    expect(errorMessage(new Error('no such table: ent_pedido'))).toBe(MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL);
    expect(spy).toHaveBeenCalledTimes(7);
  });

  it('preserva mensagens humanas em português vindas da regra de negócio ou da API', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(errorMessage(new Error('Cliente bloqueado pelo financeiro.'))).toBe('Cliente bloqueado pelo financeiro.');
    expect(errorMessage('erro qualquer')).toBe(MENSAGEM_ERRO_PADRAO);
    expect(spy).not.toHaveBeenCalled();
  });
});
