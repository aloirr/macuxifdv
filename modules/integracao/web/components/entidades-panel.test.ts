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

  it('T-0232: colunas compactas usam naoQuebra sem largura fixa espremida, evitando truncar "Linhas integradas"', () => {
    expect(coluna('ultima')).toMatch(/naoQuebra: true/);
    expect(coluna('situacao')).toMatch(/naoQuebra: true/);
    expect(coluna('linhas')).toMatch(/naoQuebra: true/);
    expect(coluna('linhas')).not.toMatch(/largura:/);
    expect(coluna('situacao')).not.toMatch(/largura:/);
  });

  it('Paridade ERP: selo só na exceção em Entidades (Em dia sem Badge success) e Tabela Modelo 1 / tokens em integracoes-rest.css', () => {
    expect(painel).toContain('<Badge tone="danger">Com falha</Badge>');
    expect(painel).not.toContain('tone="success"');
    expect(painel).toContain('>Em dia<');

    const css = readFileSync(new URL('./integracoes-rest.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.tabela-permissoes thead th \{[^}]*background: var\(--mx-cor-azul-noite\);[^}]*color: var\(--mx-cor-branco\);/s);
    expect(css).not.toMatch(/\.tabela-permissoes thead th \{[^}]*var\(--mx-cor-nevoa\)/s);
    expect(css).toMatch(/\.tabela-integracoes-fdv tbody tr:hover \{[^}]*background: var\(--mx-cor-linha-hover\);/s);
    expect(css).not.toContain('#ffffff');
  });
});
