/**
 * T-0213 (docs/design/componentes.md §5.7, `RodapeFixo` do kit): o que o shell do BKO garante para o rodapé fixo da página.
 * - `--menu-lateral-largura`: 0 fora do shell (portal, login) e 240 px a partir de 768 px dentro dele; o menu lateral usa a
 *   mesma variável, e o rodapé fixo começa onde o menu acaba (largura útil).
 * - `--rodape-fixo-altura` e `--rodape-fixo-reserva`: as medidas do kit (divisória 1 + 12 + botão 42/44 + 12; respiro 16),
 *   com a área segura do aparelho somada pela mesma regra do kit (`max(12px, env(safe-area-inset-bottom))`).
 * - Página com rodapé fixo: o `main` tira o próprio respiro de baixo; a reserva do kit no fim do conteúdo fica sendo o único.
 * - Teclado do celular: `interactive-widget=resizes-content`, para o `dvh` da janela de cadastro encolher com o teclado e o
 *   Salvar e o Cancelar ficarem à vista.
 * Varredura estática, como `contraste-shell.test.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = fileURLToPath(new URL('../', import.meta.url));
const de = (caminho: string) => readFileSync(`${RAIZ}${caminho}`, 'utf8');

/** Declarações `--nome: valor;` de um bloco CSS (o primeiro que casa com `seletor`). */
function variaveis(css: string, seletor: RegExp): Record<string, string> {
  const bloco = seletor.exec(css)?.[1] ?? '';
  return Object.fromEntries([...bloco.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

describe('rodapé fixo da página no shell do BKO (T-0213)', () => {
  const css = de('app/globals.css');
  const estreito = variaveis(css, /\/\* rodapé fixo \*\/\s*:root\s*\{([^}]*)\}/);
  const largo = variaveis(css, /@media \(min-width: 48rem\)\s*\{\s*:root\s*\{([^}]*)\}/);

  it('altura e reserva com as medidas do kit (69/85 px abaixo de 768 px; 67/83 px a partir dele)', () => {
    expect(estreito['--rodape-fixo-altura']).toBe('calc(57px + max(12px, env(safe-area-inset-bottom)))');
    expect(largo['--rodape-fixo-altura']).toBe('calc(55px + max(12px, env(safe-area-inset-bottom)))');
    expect(estreito['--rodape-fixo-reserva']).toBe('calc(var(--rodape-fixo-altura) + 16px)');
  });

  it('a casca herda a altura real da faixa legal, inclusive quando o texto ocupa várias linhas', () => {
    expect(de('components/legal/rodape-legal-paginas.tsx')).toContain("document.documentElement.style.setProperty('--faixa-rodape-altura'");
    expect(de('components/casca-bko.tsx')).not.toMatch(/--faixa-rodape-altura\s*:/);
    expect(de('components/suporte/tela-suporte.tsx')).toContain('sticky bottom-[var(--faixa-rodape-altura,0px)]');
  });

  it('largura do menu lateral: 0 fora do shell; 240 px a partir de 768 px no shell, no menu e no início do rodapé', () => {
    expect(estreito['--menu-lateral-largura']).toBe('0px');
    const shell = de('components/casca-bko.tsx');
    expect(shell).toMatch(/md:\[--menu-lateral-largura:240px\]/);
    expect(shell).toMatch(/w-\(--menu-lateral-largura\)/);
    expect(shell).not.toMatch(/w-\[240px\]/);
  });

  it('T-0228: barra de ações fica dentro do main acima do rodapé azul (main zera pb-10 quando tem footer e nunca reserva abaixo do rodapé azul)', () => {
    const shell = de('components/casca-bko.tsx');
    expect(shell).toMatch(/<main className="[^"]*\bpb-10\b[^"]*\bhas-\[footer\]:pb-0\b/);
    expect(shell).not.toMatch(/has-\[footer\.fixed\]:pb-\(--rodape-fixo-altura\)/);
  });

  it('teclado do celular encolhe a área da página (interactive-widget=resizes-content)', () => {
    expect(de('app/layout.tsx')).toMatch(/interactiveWidget: 'resizes-content'/);
  });
});

describe('abas do portal (MC-2105)', () => {
  // T-0214: as abas da página da empresa viraram as telas do grupo Empresa do portal Plataforma; nenhuma barra feita à mão volta
  it('nenhuma tela do portal monta barra de abas à mão (o kit tem `Abas` e `PainelAba`)', () => {
    const telas = readdirSync(`${RAIZ}components/portal`).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    for (const f of telas) {
      const tela = de(`components/portal/${f}`);
      expect(tela, f).not.toMatch(/role="tablist"/);
      expect(tela, f).not.toMatch(/role="tabpanel"/);
    }
  });
});
