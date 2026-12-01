/**
 * T-0224 — token da sombra da rolagem da tabela (MC-2423): o shell declara `--sombra-rolagem` com o grafite do texto
 * (`--color-ink`) a 25%, o mesmo valor de reserva do kit (`TabelaDados`, colunas presas e `RolagemDaTabela`).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8').toLowerCase();

describe('token --sombra-rolagem no globals.css', () => {
  it('declarado uma vez, no :root, com o grafite a 25%', () => {
    const declaracoes = [...css.matchAll(/--sombra-rolagem:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    expect(declaracoes).toEqual(['rgb(22 32 42 / 0.25)']);
    expect(css).toMatch(/:root\s*\{\s*--sombra-rolagem:/);
  });

  it('o rgb é o --color-ink (grafite)', () => {
    const ink = /--color-ink:\s*#([0-9a-f]{6})/.exec(css)?.[1] ?? '';
    const rgb = [0, 2, 4].map((i) => parseInt(ink.slice(i, i + 2), 16)).join(' ');
    expect(css).toContain(`--sombra-rolagem: rgb(${rgb} / 0.25)`);
  });
});
