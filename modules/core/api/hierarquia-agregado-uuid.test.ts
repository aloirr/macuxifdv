import { describe, expect, it } from 'vitest';
import { rotasDeCarteiraMovimentos } from './carteira-movimentos';
import { publicarHierarquiaAlterada } from './hierarquia-superior';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

describe('T-0214: o agregado do evento é uuid (plataforma.evento.agregado_id)', () => {
  it('RN-CORE-88: a hierarquia alterada publica o usuario_id como agregado, não texto composto', async () => {
    const agregados: unknown[] = [];
    const tx = { publicar: async (_def: unknown, _p: unknown, agregadoId?: string) => void agregados.push(agregadoId) };
    const antes = [{ id: U1, superior_id: null, gerente_id: null }];
    const depois = [
      { id: U1, superior_id: U2, gerente_id: null },
      { id: U2, superior_id: null, gerente_id: null },
    ];
    const n = await publicarHierarquiaAlterada(tx as never, antes as never, depois as never, 'bko', new Date('2026-11-30T12:00:00Z'));
    expect(n).toBeGreaterThan(0);
    for (const a of agregados) expect(String(a)).toMatch(UUID);
  });

  it('RN-CORE-89/90: as rotas de movimento de carteira valem para o BKO e o app Gestão (sem superficie bko)', () => {
    expect(rotasDeCarteiraMovimentos).toHaveLength(3);
    for (const r of rotasDeCarteiraMovimentos) expect(r.superficie).toBeUndefined();
  });
});
