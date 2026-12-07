import { describe, expect, it } from 'vitest';
import { timeoutDaRotaPortal, TIMEOUTS_BANCO_PORTAL_MS } from './portal-api';
import { ROTAS_PORTAL } from './portal-rotas';

describe('portal-api — timeouts amplos para operações longas de Banco de Dados (/config/banco-dados)', () => {
  it('garante timeout >= 180_000 ms para preparar, ativar e reverter banco', () => {
    expect(TIMEOUTS_BANCO_PORTAL_MS.preparar).toBeGreaterThanOrEqual(180_000);
    expect(TIMEOUTS_BANCO_PORTAL_MS.ativar).toBeGreaterThanOrEqual(180_000);
    expect(TIMEOUTS_BANCO_PORTAL_MS.reverter).toBeGreaterThanOrEqual(180_000);

    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoPreparar)).toBeGreaterThanOrEqual(180_000);
    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoAtivar)).toBeGreaterThanOrEqual(180_000);
    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoReverter)).toBeGreaterThanOrEqual(180_000);
    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoTestar)).toBe(TIMEOUTS_BANCO_PORTAL_MS.testar);
    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoInspecionar)).toBe(TIMEOUTS_BANCO_PORTAL_MS.inspecionar);
    expect(timeoutDaRotaPortal(ROTAS_PORTAL.bancoCopiar)).toBe(TIMEOUTS_BANCO_PORTAL_MS.copiar);
    expect(timeoutDaRotaPortal('/plataforma/empresas')).toBeUndefined();
    expect(timeoutDaRotaPortal('/plataforma/empresas', 25_000)).toBe(25_000);
  });
});
