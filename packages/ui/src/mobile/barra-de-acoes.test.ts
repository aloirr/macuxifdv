/**
 * Regra 12 (30/11/2026): BarraDeAcoes do app e a prop `rodape` da Screen (docs/design/v1044-entrada-sem-empresa.md §6).
 * Sem react-native no Vitest: confere o código-fonte do componente.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const aqui = dirname(fileURLToPath(import.meta.url));
const barra = readFileSync(join(aqui, 'barra-de-acoes-rn.tsx'), 'utf8');
const ui = readFileSync(join(aqui, 'ui.tsx'), 'utf8');

describe('BarraDeAcoes (app)', () => {
  it('nível pela cor: principal accent, secundária outlineDark, perigo danger; todos com a altura da barra', () => {
    expect(barra).toContain("principal: 'accent', secundaria: 'outlineDark', perigo: 'danger'");
    expect(barra).toContain('height={BARRA_DE_ACOES.alturaNoCelular}');
  });
  it('ordena (principal à esquerda) e confere em desenvolvimento', () => {
    expect(barra).toContain('ordenarAcoesDaBarra(acoes).map');
    expect(barra).toContain('acusarBarraDeAcoes(acoes)');
  });
  it('linha com quebra, 2 por linha, linha de cima e área segura embaixo', () => {
    expect(barra).toMatch(/flexDirection: 'row', flexWrap: 'wrap'/);
    expect(barra).toContain("flexBasis: '40%', flexGrow: 1");
    expect(barra).toContain('borderTopWidth: 1');
    expect(barra).toContain('Math.max(r.baixoMinimo, insets.bottom)');
  });
});

describe('Screen com rodape', () => {
  it('a barra fica depois da rolagem (presa ao pé, fora do ScrollView)', () => {
    const corpo = ui.slice(ui.indexOf('export function Screen('), ui.indexOf('export function BackLink('));
    expect(corpo).toContain('rodape?: ReactNode;');
    expect(corpo.indexOf('{rolavel}')).toBeLessThan(corpo.indexOf('{rodape}'));
    expect(corpo).toContain('if (!cabecalho && !rodape) return rolavel;');
  });
});
