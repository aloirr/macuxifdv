import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { INDICADORES_RANKING } from '../contracts';
import { INDICADOR_ROTULO } from './lib/apresentacao';

it('Ranking mantém os períodos e todos os indicadores, inclusive Ruptura, sem exigir deslize lateral', () => {
  const tela = readFileSync(join(__dirname, 'screens/ranking-screen.tsx'), 'utf8');
  const grupos = [...tela.matchAll(/<LinhaChips quebrarLinhas>([\s\S]*?)<\/LinhaChips>/g)].map((m) => m[1]);
  expect(grupos).toHaveLength(2);
  expect(grupos[0]).toContain('PERIODOS_RANKING.map');
  expect(grupos[1]).toContain('INDICADORES_RANKING.map');
  expect(INDICADORES_RANKING).toContain('ruptura_pct');
  expect(INDICADOR_ROTULO.ruptura_pct).toBe('Ruptura');
  expect(tela).not.toMatch(/ScrollView|marginHorizontal:\s*-/);
});
