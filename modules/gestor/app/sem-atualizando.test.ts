/** R-20261120-062537: "Atualizando…" e "Sem resposta" não aparecem em nenhuma tela do Gestão (app e BKO); o selo mostra só a hora. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RAIZ, fontes } from './fontes-do-modulo';

const tsx = (dir: string): string[] => fontes(dir, (n) => /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n));

describe('R-20261120-062537: Gestão sem "Atualizando…" no app e sem "Sem resposta"', () => {
  it('nenhum .tsx de produção em app contém "Atualizando" nem "Sem resposta", e web não contém "Sem resposta"', () => {
    const appArquivos = tsx(join(RAIZ, 'app'));
    const webArquivos = tsx(join(RAIZ, 'web'));
    expect(appArquivos.length).toBeGreaterThan(0);
    expect(webArquivos.length).toBeGreaterThan(0);
    for (const f of appArquivos) expect(readFileSync(f, 'utf8'), f).not.toMatch(/Atualizando|Sem\s?resposta/i);
    for (const f of webArquivos) expect(readFileSync(f, 'utf8'), f).not.toMatch(/Sem\s?resposta/i);
  });
  it('o selo na área clara de ações mostra a hora com o contraste padrão', () => {
    const s = readFileSync(join(__dirname, 'components', 'selo-faixa.tsx'), 'utf8');
    expect(s).toContain('atualizadoEm={g.sincronizado_em}');
    expect(s).not.toContain('sobreFaixa');
  });
});
