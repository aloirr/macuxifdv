/**
 * T-0224: campo de data no celular. O shell garante, na camada base, que todo `<input>` de data, mês, hora e data-hora
 * (inclusive o cru dos módulos, sem a classe do kit) cabe na largura do pai, e que no Safari do iPhone a aparência nativa
 * sai (ela impõe largura mínima e centraliza o valor). Varredura estática, como `contraste-shell.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8');
const SELETOR = "input:is([type='date'], [type='month'], [type='time'], [type='datetime-local'])";

/** Conteúdo da camada base (até o fecho na coluna 0). */
const base = /@layer base \{\n([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

function bloco(texto: string, inicio: string): string {
  const i = texto.indexOf(`${inicio} {`);
  if (i < 0) return '';
  return texto.slice(i + inicio.length + 2, texto.indexOf('}', i));
}

describe('campo de data no shell do BKO (T-0224)', () => {
  it('cabe na largura do pai: min-width 0 e max-width 100%, na camada base', () => {
    const regra = bloco(base, SELETOR);
    expect(regra).toMatch(/min-width:\s*0;/);
    expect(regra).toMatch(/max-width:\s*100%;/);
  });

  it('no Safari do iPhone, sem a aparência nativa', () => {
    const suporte = bloco(base, '@supports (-webkit-touch-callout: none)');
    expect(suporte).toContain(SELETOR);
    expect(suporte).toMatch(/-webkit-appearance:\s*none;/);
    expect(suporte).toMatch(/\bappearance:\s*none;/);
  });

  it('valor alinhado à esquerda e com altura mínima', () => {
    const regra = bloco(base, '::-webkit-date-and-time-value');
    expect(regra).toMatch(/text-align:\s*left;/);
    expect(regra).toMatch(/min-height:\s*1\.5em;/);
  });
});
