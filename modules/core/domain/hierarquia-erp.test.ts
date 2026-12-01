import { describe, expect, it } from 'vitest';
import { decidirHierarquiaDoErp } from './hierarquia-erp';
import type { PessoaHierarquia } from './hierarquia-superior';

const p = (id: string, cargo: PessoaHierarquia['cargo'], superior_id: string | null = null, acessa_sistema = true): PessoaHierarquia => ({ id, cargo, superior_id, ativo: true, acessa_sistema });
const G = p('g', 'gerente');
const S1 = p('s1', 'supervisor', 'g');
const S2 = p('s2', 'supervisor');
const V = p('v', 'vendedor', null, false);
const pessoas = [G, S1, S2, V, p('x', 'vendedor')];
const ext = new Map([['G1', 'g'], ['S1', 's1'], ['S2', 's2'], ['V1', 'v'], ['X1', 'x']]);
const vendedor = { id: 'v', acessa_sistema: false, superior_id: null as string | null };

describe('RN-CORE-83: hierarquia do vendedor vinda do ERP', () => {
  it('RN-CORE-83: supervisor do ERP vira o superior do vendedor', () => {
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'S1' }, vendedor, pessoas, ext)).toEqual({ superior_do_vendedor: 's1', avisos: [], log: [] });
  });
  it('RN-CORE-83: campos ausentes não alteram nada', () => {
    expect(decidirHierarquiaDoErp({}, vendedor, pessoas, ext)).toEqual({ avisos: [], log: [] });
  });
  it('RN-CORE-83: código desconhecido ou de outro cargo não altera e avisa referencia_fraca_ausente', () => {
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'ZZ' }, vendedor, pessoas, ext).avisos).toEqual(['referencia_fraca_ausente']);
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'G1' }, vendedor, pessoas, ext)).toEqual({ avisos: ['referencia_fraca_ausente'], log: [] });
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'X1' }, vendedor, pessoas, ext).superior_do_vendedor).toBeUndefined();
  });
  it('RN-CORE-85: null tira o superior de quem está sem acesso; com acesso não altera e só registra no log', () => {
    expect(decidirHierarquiaDoErp({ supervisor_external_id: null }, { ...vendedor, superior_id: 's1' }, pessoas, ext)).toEqual({ superior_do_vendedor: null, avisos: [], log: [] });
    expect(decidirHierarquiaDoErp({ supervisor_external_id: null }, { ...vendedor, acessa_sistema: true, superior_id: 's1' }, pessoas, ext)).toEqual({ avisos: [], log: ['hierarquia_incompleta'] });
  });
  it('RN-CORE-84: o gerente do ERP completa o supervisor que não tem superior', () => {
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'S2', gerente_external_id: 'G1' }, vendedor, pessoas, ext)).toEqual({ superior_do_vendedor: 's2', superior_do_supervisor: { id: 's2', superior_id: 'g' }, avisos: [], log: [] });
  });
  it('RN-CORE-84: supervisor que já tem outro gerente não muda e só registra gerente_divergente no log; o mesmo gerente é só conferência', () => {
    const outro = p('g2', 'gerente');
    const m = new Map([...ext, ['G2', 'g2']]);
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'S1', gerente_external_id: 'G2' }, vendedor, [...pessoas, outro], m)).toEqual({ superior_do_vendedor: 's1', avisos: [], log: ['gerente_divergente'] });
    expect(decidirHierarquiaDoErp({ supervisor_external_id: 'S1', gerente_external_id: 'G1' }, vendedor, pessoas, ext)).toEqual({ superior_do_vendedor: 's1', avisos: [], log: [] });
  });
  it('RN-CORE-83: gerente sozinho vira o superior imediato do vendedor, sem aviso (Q1)', () => {
    expect(decidirHierarquiaDoErp({ gerente_external_id: 'G1' }, vendedor, pessoas, ext)).toEqual({ superior_do_vendedor: 'g', avisos: [], log: [] });
    expect(decidirHierarquiaDoErp({ gerente_external_id: 'S1' }, vendedor, pessoas, ext)).toEqual({ avisos: ['referencia_fraca_ausente'], log: [] });
  });
  it('RN-CORE-83: gerente null ou ausente não altera o superior', () => {
    expect(decidirHierarquiaDoErp({ gerente_external_id: null }, { ...vendedor, superior_id: 's1' }, pessoas, ext)).toEqual({ avisos: [], log: [] });
  });
});
