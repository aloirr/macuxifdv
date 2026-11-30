import { describe, expect, it } from 'vitest';
import { VendedorPayload } from '../contracts';
import { validarLinhas } from './idempotencia';
import { mapearHierarquiaVendedor } from './vendedor-hierarquia';

const base = { external_id: 'V1', alterado_em: '2026-11-30T12:00:00Z', nome: 'Maria', filial_external_id: 'FIL-1' };
const conhecidos = new Set(['S1', 'G1']);

describe('hierarquia do vendedor no Hub (T-0214, ADR 0081, acréscimo compatível no v1)', () => {
  it('RN-INT-03: o payload antigo, sem supervisor e sem gerente, continua válido e passa pelo lote sem aviso novo', () => {
    expect(VendedorPayload.safeParse(base).success).toBe(true);
    const r = validarLinhas('vendedor', [base]);
    expect(r.erros).toEqual([]);
    expect(r.avisos).toEqual([]);
  });
  it('RN-INT-03: o contrato aceita supervisor_external_id e gerente_external_id, com null e ausente', () => {
    expect(VendedorPayload.safeParse({ ...base, supervisor_external_id: 'S1', gerente_external_id: 'G1' }).success).toBe(true);
    expect(VendedorPayload.safeParse({ ...base, supervisor_external_id: null, gerente_external_id: null }).success).toBe(true);
  });
  it('supervisor ausente: nada a vincular e nenhum aviso', () => {
    const m = mapearHierarquiaVendedor(base, conhecidos);
    expect(m.supervisorExternalId).toBeNull();
    expect(m.gerenteExternalId).toBeNull();
    expect(m.avisos).toEqual([]);
  });
  it('supervisor e gerente presentes e conhecidos: viram vínculo, sem aviso', () => {
    const m = mapearHierarquiaVendedor({ ...base, supervisor_external_id: ' S1 ', gerente_external_id: 'G1' }, conhecidos);
    expect(m.supervisorExternalId).toBe('S1');
    expect(m.gerenteExternalId).toBe('G1');
    expect(m.avisos).toEqual([]);
  });
  it('código inexistente vira aviso por linha e não rejeita o vendedor (o vínculo fica vazio)', () => {
    const m = mapearHierarquiaVendedor({ ...base, supervisor_external_id: 'S9', gerente_external_id: 'G9' }, conhecidos);
    expect(m.supervisorExternalId).toBeNull();
    expect(m.gerenteExternalId).toBeNull();
    expect(m.avisos.map((a) => a.codigo)).toEqual(['vendedor_superior_inexistente', 'vendedor_gerente_inexistente']);
    expect(m.avisos.every((a) => a.external_id === 'V1')).toBe(true);
  });
  it('o vendedor não pode ser o próprio superior: aviso e vínculo descartado, sem rejeitar a linha', () => {
    const m = mapearHierarquiaVendedor({ ...base, supervisor_external_id: 'V1', gerente_external_id: 'V1' }, new Set(['V1']));
    expect(m.supervisorExternalId).toBeNull();
    expect(m.gerenteExternalId).toBeNull();
    expect(m.avisos.map((a) => a.codigo)).toEqual(['vendedor_superior_proprio', 'vendedor_superior_proprio']);
  });
  it('decisão N3: vendedor que chega pela integração nasce com acessaSistema = false, com ou sem hierarquia', () => {
    expect(mapearHierarquiaVendedor(base, conhecidos).acessaSistema).toBe(false);
    expect(mapearHierarquiaVendedor({ ...base, supervisor_external_id: 'S1' }, conhecidos).acessaSistema).toBe(false);
  });
  it('campo ausente não altera, null limpa e código válido define', () => {
    expect(mapearHierarquiaVendedor(base, conhecidos).supervisor).toBe('manter');
    expect(mapearHierarquiaVendedor({ ...base, supervisor_external_id: null }, conhecidos).supervisor).toBe('limpar');
    expect(mapearHierarquiaVendedor({ ...base, supervisor_external_id: 'S1' }, conhecidos).supervisor).toBe('definir');
  });
});
