import { describe, expect, it } from 'vitest';
import { safeNext } from './destino-login';

describe('T-0226 / FDV-2D: retorno compatível com a sessão na casca única', () => {
  it.each(['/config/empresas', '/plataforma/empresas', '/CONFIG/diagnosticos'])('tenant não navega ao portal por %s', (next) => {
    expect(safeNext(next, 'bko')).toBe('/bko');
  });
  it('mantém a rota da área e seus filtros (BKO e super_admin na entrada única /bko)', () => {
    expect(safeNext('/cadastros/clientes?page=2#lista', 'bko')).toBe('/cadastros/clientes?page=2#lista');
    expect(safeNext('/config/empresas/abc#dados', 'plataforma')).toBe('/config/empresas/abc#dados');
    expect(safeNext('/config/usuarios', 'plataforma')).toBe('/config/usuarios');
    expect(safeNext('/config/banco-dados', 'plataforma')).toBe('/config/banco-dados');
    expect(safeNext('/config/smtp', 'plataforma')).toBe('/config/smtp');
    expect(safeNext('/bko', 'plataforma')).toBe('/bko');
    expect(safeNext('/empresa/dados', 'plataforma')).toBe('/empresa/dados');
    expect(safeNext(null, 'plataforma')).toBe('/bko');
  });
  it.each(['/login?next=/config', '//exemplo.invalid', '/%63onfig/empresas', '/x/../config/empresas', '/%252fsite', '/api-proxy/auth/logout', '/primeira-configuracao'])(
    'recusa %s para os dois destinos (padrão /bko)',
    (next) => {
      expect(safeNext(next, 'bko')).toBe('/bko');
      expect(safeNext(next, 'plataforma')).toBe('/bko');
    },
  );
  it('recusa /config/entrar e /plataforma/* para super_admin voltando ao /bko', () => {
    expect(safeNext('/config/entrar', 'plataforma')).toBe('/bko');
    expect(safeNext('/plataforma/empresas', 'plataforma')).toBe('/bko');
  });
});
