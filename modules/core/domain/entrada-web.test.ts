import { describe, expect, it } from 'vitest';
import { decidirEntrada } from './entrada-web';

describe('RN-CORE-33: precedência do login web', () => {
  it('uma senha de super-admin confirmada prevalece inclusive sobre a recusa do tenant', () => {
    expect(decidirEntrada({ tipo: 'super_admin', conta_id: 'sa' })).toBe('plataforma');
  });
  it('conta de cliente, senha a trocar e ausência de conta dependem da decisão do tenant', () => {
    expect(decidirEntrada({ tipo: 'admin_cliente', empresas: [] })).toBe('tenant');
    expect(decidirEntrada({ tipo: 'senha_a_trocar' })).toBe('tenant');
    expect(decidirEntrada(null)).toBe('tenant');
  });
});
