/**
 * e2e do menu do BKO (T-0214, spec docs/design/T-0214 §1), no `fdv.localhost`, com os 8 módulos contratados e a API respondida
 * pelo `page.route`: grupos de operação em ordem alfabética, a divisa e o bloco Empresa, Parâmetros e Acesso no fim (Auditoria
 * em Acesso, sem Sistema), a 1366 px (menu lateral) e a 390 px (lista "Grupo do menu" com a divisa). Prints em escala 1 em
 * `E2E_PRINTS_DIR`, quando definido.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { comSessao, json } from './bko-falso';

const MODULOS = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'];
const OPERACAO = ['analise', 'cadastros', 'comunicacao', 'operacao', 'pesquisa', 'produtos', 'trade', 'treinamento'];
const ADMINISTRACAO = ['empresa', 'parametros', 'acesso'];
const ROTULOS = ['Análise', 'Cadastros', 'Comunicação', 'Operação', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento', 'Empresa', 'Parâmetros', 'Acesso'];

async function abrir(ctx: BrowserContext, caminho: string): Promise<Page> {
  await ctx.route('**/api-proxy/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api-proxy/me/modulos') {
      return json(route, 200, {
        modulos: MODULOS.map((id) => ({ id, versao: '1.0.0', parametros: {} })),
        versao_licencas: 'v1',
        calculado_em: new Date().toISOString(),
        modulos_contratados: MODULOS,
      });
    }
    if (url.pathname === '/api-proxy/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
  await comSessao(ctx);
  const page = await ctx.newPage();
  await page.goto(caminho);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return page;
}

const print = async (page: Page, nome: string) => {
  if (process.env.E2E_PRINTS_DIR) await page.screenshot({ animations: 'disabled', path: `${process.env.E2E_PRINTS_DIR}/${nome}` });
};

test('1366 px: operação em ordem alfabética, a divisa e Empresa, Parâmetros e Acesso no fim; Auditoria em Acesso', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await abrir(ctx, '/usuarios');
  const menu = page.getByTestId('menu-bko');
  await expect(menu.getByTestId('nav-grupo-acesso')).toBeVisible({ timeout: 90000 });
  const grupos = menu.locator('[data-testid^="nav-grupo-"]:not([data-testid$="-dica"])');
  await expect(grupos).toHaveText(ROTULOS.map((r) => new RegExp(`^${r}$`, 'i')));
  expect(await grupos.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual([...OPERACAO, ...ADMINISTRACAO].map((g) => `nav-grupo-${g}`));
  await expect(menu.locator('[data-divisa]')).toHaveCount(1);
  await expect(menu.locator('[data-divisa]')).toHaveAttribute('data-menu-grupo', 'empresa');
  await expect(menu.locator('#menu-grupo-acesso a')).toHaveText(['Usuários', 'Aparelhos', 'Auditoria']);
  await expect(menu.getByTestId('nav-grupo-sistema')).toHaveCount(0);
  // a divisa: 1 px, 8 px abaixo do grupo anterior e 8 px acima de Empresa
  const linha = await menu.locator('[data-divisa]').evaluate((el) => {
    const antes = getComputedStyle(el, '::before');
    const anterior = el.previousElementSibling?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { altura: antes.height, cor: antes.backgroundColor, acima: anterior ? r.top - anterior.bottom - 9 : null, abaixo: -parseFloat(antes.top) - 1 };
  });
  expect(linha).toEqual({ altura: '1px', cor: 'rgb(43, 55, 67)', acima: 8, abaixo: 8 });
  await print(page, 'menu-bko-1366.png');
  await ctx.close();
});

test('390 px: a lista "Grupo do menu" tem a divisa entre Treinamento e Empresa', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await abrir(ctx, '/usuarios');
  const seletor = page.getByLabel('Grupo do menu');
  await expect(seletor).toHaveValue('acesso', { timeout: 90000 });
  expect(await seletor.evaluate((s) => [...s.children].map((c) => (c.tagName === 'HR' ? '—' : (c.textContent ?? ''))))).toEqual([...ROTULOS.slice(0, 8), '—', ...ROTULOS.slice(8)]);
  await expect(page.getByTestId('nav-plataforma-auditoria').last()).toBeVisible();
  await print(page, 'menu-bko-390.png');
  await ctx.close();
});
