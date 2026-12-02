import { describe, expect, it } from 'vitest';
import { safeNext } from './destino-login';

describe('T-0226: retorno compatível com a sessão', () => {
  it.each(['/config/empresas', '/plataforma/empresas', '/CONFIG/diagnosticos'])('tenant não navega ao portal por %s', next => {
    expect(safeNext(next, 'bko')).toBe('/bko');
  });
  it('mantém a rota da área e seus filtros', () => {
    expect(safeNext('/cadastros/clientes?page=2#lista', 'bko')).toBe('/cadastros/clientes?page=2#lista');
    expect(safeNext('/config/empresas/abc#dados', 'plataforma')).toBe('/config/empresas/abc#dados');
  });
  it.each(['/login?next=/config', '//exemplo.invalid', '/%63onfig/empresas', '/x/../config/empresas', '/%252fsite', '/api-proxy/auth/logout'])('recusa %s para os dois destinos', next => {
    expect(safeNext(next, 'bko')).toBe('/bko');
    expect(safeNext(next, 'plataforma')).toBe('/config/empresas');
  });
  it('a Plataforma não herda o retorno do BKO', () => expect(safeNext('/bko', 'plataforma')).toBe('/config/empresas'));
});
