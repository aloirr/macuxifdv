import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Revisão v1.0.31 (designer-ux R2-1, R2-3; marca MC-2000): leitura da fonte, como o `monitor-page.test.ts`. */
describe('entidades-panel e monitor-painel: colunas, menu "⋯" e sem título próprio', () => {
  const painel = readFileSync(new URL('./entidades-panel.tsx', import.meta.url), 'utf8');
  const monitor = readFileSync(new URL('./monitor-painel.tsx', import.meta.url), 'utf8');
  const coluna = (id: string) => painel.split('\n').find((l) => l.includes(`id: '${id}'`)) ?? '';

  it('R2-1: sem botões extras de quem monta o painel ("Zerar dados" mora no "⋯" da aba Dados do portal)', () => {
    expect(painel).not.toMatch(/acoesDaEntidade/);
    expect(monitor).not.toMatch(/acoesDaEntidade/);
    expect(painel).not.toMatch(/380px/);
  });

  it('R2-3: Reprocessar e Visualizar log vão para o menu "⋯" (sem coluna de botões)', () => {
    expect(coluna('acoes')).toBe('');
    expect(painel).not.toMatch(/<Button/);
    expect(painel).toMatch(/acoes=\{\(l\) =>\s*menuDaEntidade\(/);
  });

  it('R2-3: no quadro estreito ficam Entidade e Situação ("Última carga" prioridade 3, "Linhas integradas" prioridade 2)', () => {
    expect(coluna('entidade')).not.toMatch(/prioridade/);
    expect(coluna('situacao')).not.toMatch(/prioridade/);
    expect(coluna('ultima')).toMatch(/prioridade: 3/);
    expect(coluna('linhas')).toMatch(/prioridade: 2/);
  });

  it('RD-3873: o quadro não tem `titulo` (o título é o da página) e o painel só serve ao BKO', () => {
    expect(monitor).not.toMatch(/titulo/);
    expect(painel).not.toMatch(/titulo\?: string/);
    expect(painel).toMatch(/<Panel label="Entidades">/);
  });

  it('R3-1 (engenheiro-apps v1.0.31): a 390 px, folga ≥ 4 px no selo "Com falha" e no nome mais largo da Entidade', () => {
    const situacao = Number(/largura: '(\d+)px'/.exec(coluna('situacao'))?.[1]);
    expect(painel).toMatch(/const SELO = '-mr-2\.5';/);
    expect(coluna('situacao').match(/className=\{SELO\}/g)).toHaveLength(2);
    // medidas no Chromium: selo "Com falha" 74,16 px; "Formas de pagamento" 158,48 px; tabela de 324 px a 390 px; "⋯" 52 px
    const seloCabe = situacao - 10 - 74.16; // respiro esquerdo de 10 px; o direito fica para o selo
    const nomeCabe = 324 - 52 - situacao - 20 - 158.48;
    expect(seloCabe).toBeGreaterThanOrEqual(4);
    expect(nomeCabe).toBeGreaterThanOrEqual(4);
  });
});
