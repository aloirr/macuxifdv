// Prints do BKO (T-0213, Trilhas): a página real (TrilhasPage e TrilhaJanela) em 1366 e 390 px, dados fictícios; só o platform-sdk é stub.
// Uso, na raiz: node docs/modulos/treinamento/prints/t0213/gerar.mjs  (saída nesta pasta).
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '../../../../..');
const req = createRequire(join(RAIZ, 'package.json'));
const esbuild = req('esbuild');
const postcss = req('postcss');
const tailwind = req('@tailwindcss/postcss');
const { chromium } = req('playwright');
const pasta = mkdtempSync(join(tmpdir(), 'print-trilhas-'));

await esbuild.build({
  entryPoints: [join(AQUI, 'harness/entrada.tsx')],
  bundle: true,
  outfile: join(pasta, 'app.js'),
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: { '@macuxi/platform-sdk/react': join(AQUI, 'harness/sdk-react.ts'), '@macuxi/platform-sdk/web': join(AQUI, 'harness/sdk-web.ts') },
  nodePaths: [join(RAIZ, 'node_modules')],
  logLevel: 'warning',
});
const css = join(RAIZ, 'apps/web/app/globals.css');
const { css: saida } = await postcss([tailwind()]).process(await (await import('node:fs/promises')).readFile(css, 'utf8'), { from: css });
writeFileSync(join(pasta, 'app.css'), saida);
writeFileSync(join(pasta, 'index.html'), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><div id="raiz"></div><script src="app.js"></script>');

const navegador = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
const ID = '00000000-0000-4000-8000-000000000003';
const url = (q) => `file://${join(pasta, 'index.html')}?aba=trilhas${q}`;
for (const [largura, altura] of [[1366, 768], [390, 844]]) {
  const pagina = await navegador.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: 1 });
  pagina.on('pageerror', (e) => console.error('erro na página:', e.message));
  const foto = (nome) => pagina.screenshot({ path: join(AQUI, `${nome}-${largura}.png`) });
  await pagina.goto(url(''));
  await pagina.waitForSelector('[data-testid="treinamento.tabela-trilhas"]');
  await foto('lista');
  // menu da linha (rascunho: Publicar, Duplicar · Inativar)
  await pagina.getByRole('button', { name: 'Ações de Mix obrigatório 2027' }).click();
  await pagina.waitForSelector('[role="menu"]');
  await foto('menu-linha');
  await pagina.keyboard.press('Escape');
  // janela, aba Dados e aba Conteúdo (Editar do rascunho)
  await pagina.goto(url(`&editar=${ID}`));
  await pagina.waitForSelector('[data-testid="treinamento.janela"]');
  await pagina.waitForSelector('[data-testid="treinamento.titulo"]');
  await foto('janela-dados');
  await pagina.getByRole('tab', { name: 'Conteúdo' }).click();
  await foto('janela-conteudo');
  // F5: Duplicar abre a janela já preenchida
  await pagina.goto(url(''));
  await pagina.waitForSelector('[data-testid="treinamento.tabela-trilhas"]');
  await pagina.getByRole('button', { name: 'Ações de Mix obrigatório 2027' }).click();
  await pagina.getByRole('menuitem', { name: 'Duplicar' }).click();
  await pagina.waitForSelector('[data-testid="treinamento.titulo"]');
  console.log(largura, 'título da cópia:', await pagina.inputValue('[data-testid="treinamento.titulo"]'));
  await foto('janela-duplicar');
  // limites: nenhum botão fora da borda
  const fora = await pagina.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().right > window.innerWidth + 0.5).map((b) => b.textContent));
  console.log(largura, fora.length ? `botão fora da borda: ${fora}` : 'nenhum botão fora da borda');
  await pagina.close();
}
await navegador.close();
