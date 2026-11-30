import { describe, expect, it } from 'vitest';
import { CODIGOS_AUTH } from './auth';
import { codigoDoErro, tomDoErroDoLogin } from './ciclo-senha';

describe('RF-CORE-01 / ADR 0078: tom do erro do login (uma regra só, app e BKO)', () => {
  it('empresa suspensa é atenção (warning)', () => {
    expect(tomDoErroDoLogin(CODIGOS_AUTH.empresaSuspensa)).toBe('warning');
    expect(tomDoErroDoLogin(codigoDoErro({ code: 'EMPRESA_SUSPENSA' }))).toBe('warning');
  });
  it('qualquer outro código, ou nenhum, é erro (danger)', () => {
    expect(tomDoErroDoLogin(CODIGOS_AUTH.credenciais)).toBe('danger');
    expect(tomDoErroDoLogin(CODIGOS_AUTH.bloqueado)).toBe('danger');
    expect(tomDoErroDoLogin(undefined)).toBe('danger');
  });
});
