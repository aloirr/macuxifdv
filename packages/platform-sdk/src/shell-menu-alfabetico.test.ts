/**
 * T-0223 (dono do produto, 30/11: "Coloque em ordem alfabetica sempre"): o menu do BKO é totalmente alfabético (pt-BR),
 * grupos e itens, com só o Início no topo. Monta o menu com as páginas declaradas por TODOS os módulos
 * (`modules/<m>/web/index.ts`, lidas como texto: o SDK não importa módulo) e falha se a ordem sair do alfabético.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compararGrupoMenuAlfabetico, compararRotuloMenu, grupoDoMenu, GRUPO_MENU_NO_TOPO, ROTULO_GRUPO_MENU } from './shell';

const MODULOS = resolve(__dirname, '../../../modules');

interface PaginaDeclarada {
  modulo: string;
  id: string;
  rotulo: string;
  grupo?: string;
}

/** Páginas de menu (`navegacao: '...'`) de cada `modules/<m>/web/index.ts`, com o `grupo` declarado. */
function paginasDosModulos(): PaginaDeclarada[] {
  const paginas: PaginaDeclarada[] = [];
  for (const modulo of readdirSync(MODULOS)) {
    const arquivo = join(MODULOS, modulo, 'web', 'index.ts');
    if (!existsSync(arquivo)) continue;
    const texto = readFileSync(arquivo, 'utf8');
    for (const [objeto] of texto.matchAll(/\{[^{}]*\bnavegacao:\s*'[^']+'[^{}]*\}/g)) {
      const campo = (nome: string) => new RegExp(`\\b${nome}:\\s*'([^']+)'`).exec(objeto)?.[1];
      paginas.push({ modulo, id: campo('id') ?? '', rotulo: campo('navegacao') ?? '', grupo: campo('grupo') });
    }
  }
  return paginas;
}

/** Oráculo independente do comparador do SDK: ordem do pt-BR sem acento e caixa. */
const ptBr = new Intl.Collator('pt-BR', { sensitivity: 'base' });
const emOrdem = (lista: readonly string[]) => lista.every((x, i) => i === 0 || ptBr.compare(lista[i - 1] ?? '', x) <= 0);

describe('menu do BKO com as páginas de todos os módulos (T-0223)', () => {
  const paginas = paginasDosModulos();
  const grupos = new Map<string, { id: string; titulo: string; itens: string[] }>([
    [GRUPO_MENU_NO_TOPO, { id: GRUPO_MENU_NO_TOPO, titulo: 'Início', itens: ['Início'] }],
  ]);
  for (const p of paginas) {
    const id = grupoDoMenu(p.modulo, { id: p.id, grupo: p.grupo as Parameters<typeof grupoDoMenu>[1]['grupo'] });
    const g = grupos.get(id) ?? { id, titulo: ROTULO_GRUPO_MENU[id], itens: [] };
    g.itens.push(p.rotulo);
    grupos.set(id, g);
  }
  const menu = [...grupos.values()].map((g) => ({ ...g, itens: [...g.itens].sort(compararRotuloMenu) })).sort(compararGrupoMenuAlfabetico);

  it('lê as páginas de menu dos 8 módulos', () => {
    expect(new Set(paginas.map((p) => p.modulo)).size).toBe(8);
    expect(paginas.every((p) => p.id && p.rotulo)).toBe(true);
  });

  it('Início no topo e os demais grupos em ordem alfabética', () => {
    expect(menu[0]?.titulo).toBe('Início');
    const resto = menu.slice(1).map((g) => g.titulo);
    expect(resto.length).toBeGreaterThan(5);
    expect(emOrdem(resto), resto.join(' · ')).toBe(true);
  });

  it('itens de cada grupo em ordem alfabética', () => {
    for (const g of menu) expect(emOrdem(g.itens), `${g.titulo}: ${g.itens.join(' · ')}`).toBe(true);
  });
});
