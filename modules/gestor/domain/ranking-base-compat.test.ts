/** T-0210: `base_vendas` (com `misto`) convive com o `base_apuracao` do app Gestão instalado (enum antigo, opcional). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { RankingEquipe, type MembroEquipe } from '../contracts';
import { meta, u } from './fixtures';
import { aplicarEventos, estadoInicial } from './projecao';
import { rankingDaEquipe } from './ranking';

const SUP = u(2), A = u(11), B = u(12);
const m = (id: string, nome: string, perfil: MembroEquipe['perfil'], superior_id: string | null): MembroEquipe => ({ id, nome, perfil, superior_id, ativo: true });
const ROSTER = [m(SUP, 'Sandro', 'supervisor', null), m(A, 'Ana', 'vendedor', SUP), m(B, 'Bruno', 'vendedor', SUP)];
const metaPedidoA = meta(A, '2026-10', 100, '2026-10-01T10:00:00Z', undefined, 'pedido');
const metaFaturamento = (id: string) => meta(id, '2026-10', 100, '2026-10-01T10:00:00Z', undefined, 'faturamento');
const base = { membros: ROSTER, modulos: new Set(['core', 'vendedor']), data_ref: '2026-10-30', agora: '2026-10-30T20:00:00Z', viewer: { id: SUP, perfil: 'supervisor' as const }, periodo: 'mensal' as const };

/** Schema do main (app instalado): estrito, `base_apuracao` com enum fechado e opcional, sem `base_vendas`. */
const RankingAntigo = RankingEquipe.omit({ base_apuracao: true, base_vendas: true }).extend({ base_apuracao: z.enum(['aprovado', 'faturado']).optional() }).strict();

describe('RN-CORE-21: compatibilidade do ranking com o app antigo', () => {
  it('RN-CORE-21: equipe mista valida no schema antigo (base_apuracao omitido) e traz base_vendas misto', () => {
    const estado = aplicarEventos(estadoInicial(), [metaPedidoA, metaFaturamento(B)]).estado;
    const r = rankingDaEquipe({ ...base, estado, indicador: 'vendas_cents' });
    expect(r.base_vendas).toBe('misto');
    expect('base_apuracao' in r).toBe(false);
    expect(RankingEquipe.parse(r)).toEqual(r);
    const { base_vendas: _, ...semNovo } = r; // a API só entrega `base_vendas` a quem pede `base_vendas=1`
    expect(RankingAntigo.safeParse(semNovo).success).toBe(true);
    expect(RankingAntigo.safeParse(r).success).toBe(false);
  });
  it('RN-CORE-21: base única repete o valor nos dois campos; só Vendas e Ticket médio levam rótulo', () => {
    const estado = aplicarEventos(estadoInicial(), [metaFaturamento(A)]).estado;
    const r = rankingDaEquipe({ ...base, estado, indicador: 'ticket_medio_cents' });
    expect([r.base_apuracao, r.base_vendas]).toEqual(['faturado', 'faturado']);
    for (const i of ['positivados', 'pedidos', 'cobertura_pct'] as const) {
      const x = rankingDaEquipe({ ...base, estado, indicador: i });
      expect([x.base_apuracao, x.base_vendas]).toEqual([undefined, undefined]);
    }
  });
  it('RN-CORE-21: app e BKO leem base_vendas ?? base_apuracao (rótulo "pela meta de cada pessoa" no misto)', () => {
    for (const f of ['app/screens/ranking-screen.tsx', 'web/pages/ranking-page.tsx']) {
      expect(readFileSync(join(__dirname, '..', f), 'utf8'), f).toMatch(/base_vendas \?\? [\w.]*base_apuracao/);
    }
  });
});
