/**
 * Monta a página mínima do kit do cadastro (`pagina.ts`) numa pasta temporária: JS pelo esbuild e CSS pelo Tailwind do
 * `apps/web` (o mesmo `globals.css`, que já lê o kit por `@source`). `MACUXI_KIT_RAIZ` aponta outro checkout (ex.: o
 * worktree do branch do kit); sem ela, a raiz deste repositório. Devolve o `file://` do `index.html`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// CJS no Playwright deste repositório (sem "type": "module"): `__dirname`, não `import.meta`.
const AQUI = __dirname;

export async function montarPagina(): Promise<string> {
  const raiz = path.resolve(process.env.MACUXI_KIT_RAIZ ?? path.join(AQUI, '..', '..', '..'));
  const exigir = createRequire(path.join(raiz, 'package.json'));
  const esbuild = exigir('esbuild') as typeof import('esbuild');
  const postcss = exigir('postcss') as (plugins: unknown[]) => { process: (css: string, o: { from: string }) => Promise<{ css: string }> };
  const tailwind = exigir('@tailwindcss/postcss') as () => unknown;
  const saida = mkdtempSync(path.join(process.env.MACUXI_KIT_SAIDA ?? tmpdir(), 'kit-cadastro-'));
  const kitIndex = path.join(raiz, 'packages/ui/src/web/index.ts');
  const exigirDoKit = createRequire(kitIndex);

  await esbuild.build({
    entryPoints: [path.join(AQUI, 'pagina.ts')],
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    outfile: path.join(saida, 'pagina.js'),
    define: { 'process.env.NODE_ENV': '"development"' },
    nodePaths: [path.join(raiz, 'node_modules'), path.join(raiz, 'packages/ui/node_modules')],
    logLevel: 'error',
    plugins: [
      {
        name: 'kit-da-raiz',
        setup(b) {
          b.onResolve({ filter: /packages\/ui\/src\/web\/index$/ }, () => ({ path: kitIndex }));
          // Um React só (o do checkout do kit), senão os hooks do kit quebram.
          b.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (a) => ({ path: exigirDoKit.resolve(a.path) }));
        },
      },
    ],
  });

  const globais = path.join(raiz, 'apps/web/app/globals.css');
  const fonte = `${readFileSync(globais, 'utf8')}\n@source '${path.relative(path.dirname(globais), AQUI)}/*.ts';\n`;
  const css = await postcss([tailwind()]).process(fonte, { from: globais });
  writeFileSync(path.join(saida, 'pagina.css'), css.css);
  writeFileSync(
    path.join(saida, 'index.html'),
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<link rel="stylesheet" href="pagina.css"></head><body><div id="raiz"></div><script src="pagina.js"></script></body></html>',
  );
  return `file://${path.join(saida, 'index.html')}`;
}
