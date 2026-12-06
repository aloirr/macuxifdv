import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const raiz = join(__dirname, '..', '..');

function fontes(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return fontes(caminho);
    return caminho.endsWith('.tsx') && !caminho.endsWith('.test.tsx') ? [caminho] : [];
  });
}

describe('R-20261120-062537: selos de atualização sem "Atualizando…" nem "Sem resposta"', () => {
  it('nenhuma tela do app traz "Atualizando…", "Sem resposta" nem as props do selo', () => {
    const arquivosApp = fontes(join(raiz, 'app'));
    expect(arquivosApp.length).toBeGreaterThan(0);
    for (const arq of arquivosApp) {
      const texto = readFileSync(arq, 'utf8');
      expect(texto, arq).not.toMatch(/Atualizando…|atualizando…|Sem resposta/);
      expect(texto, arq).not.toMatch(/\batualizando=|\bsemResposta=/);
    }
  });

  it('nenhuma tela do BKO do core traz "Sem resposta" nem props de selo; "Atualizando…" só aparece no botão padrão Atualizar', () => {
    const arquivosWeb = fontes(join(raiz, 'web'));
    expect(arquivosWeb.length).toBeGreaterThan(0);
    for (const arq of arquivosWeb) {
      const texto = readFileSync(arq, 'utf8');
      expect(texto, arq).not.toMatch(/Sem resposta|\bsemResposta=/);
      // Apenas o componente padrão BotaoAtualizar e o rótulo de ação do botão Atualizar em routes-page podem usar "Atualizando…"
      if (!arq.endsWith('botao-atualizar.tsx') && !arq.endsWith('routes-page.tsx')) {
        expect(texto, arq).not.toMatch(/Atualizando…|atualizando…/);
      }
    }
  });
});
