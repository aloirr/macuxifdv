/**
 * e2e do menu do BKO (T-0214, spec docs/design/T-0214 §1), no `fdv.localhost`, com os 8 módulos contratados e a API respondida
 * pelo `page.route`: grupos e itens em ordem alfabética pt-BR, sem divisa (T-0223; Auditoria em Acesso, sem Sistema), a 1366 px
 * (menu lateral) e a 390 px (gaveta no cabeçalho). Prints em escala 1 em
 * `E2E_PRINTS_DIR`, quando definido.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { comSessao, json } from './bko-falso';

const MODULOS = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'];
const GRUPOS = ['acesso', 'analise', 'cadastros', 'comunicacao', 'empresa', 'operacao', 'parametros', 'pesquisa', 'produtos', 'trade', 'treinamento'];
const ROTULOS = ['Acesso', 'Análise', 'Cadastros', 'Comunicação', 'Empresa', 'Operação', 'Parâmetros', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento'];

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

test('1366 px: grupos e itens em ordem alfabética, sem divisa; Auditoria em Acesso', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await abrir(ctx, '/usuarios');
  const menu = page.getByTestId('menu-bko');
  await expect(menu.getByTestId('nav-grupo-acesso')).toBeVisible({ timeout: 90000 });
  const grupos = menu.locator('[data-testid^="nav-grupo-"]:not([data-testid$="-dica"])');
  await expect(grupos).toHaveText(ROTULOS.map((r) => new RegExp(`^${r}$`, 'i')));
  expect(await grupos.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(GRUPOS.map((g) => `nav-grupo-${g}`));
  await expect(menu.locator('[data-divisa]')).toHaveCount(0);
  await expect(menu.locator('#menu-grupo-acesso a')).toHaveText(['Aparelhos', 'Auditoria', 'Usuários']);
  await expect(menu.getByTestId('nav-grupo-sistema')).toHaveCount(0);
  await print(page, 'menu-bko-1366.png');
  await ctx.close();
});

test('390 px: a gaveta usa a lista real, fecha ao navegar e devolve foco ao acionador', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await abrir(ctx, '/usuarios');
  const abrirMenu = page.getByRole('button', { name: 'Abrir menu' });
  await expect(abrirMenu).toBeVisible({ timeout: 90000 });
  await expect(page.getByLabel('Grupo do menu')).toHaveCount(0);
  await abrirMenu.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  const grupos = menu.locator('button[data-menu-titulo]');
  await expect(grupos).toHaveText(ROTULOS.map((r) => new RegExp(`^${r}$`, 'i')));
  await expect(menu.getByTestId('nav-grupo-acesso')).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('button[aria-expanded=true]')).toHaveCount(1);
  await expect(menu.locator('a[aria-current=page]')).toHaveText('Usuários');
  await expect(menu).toHaveCSS('width', '320px');
  await print(page, 'menu-bko-390.png');
  await page.keyboard.press('Escape');
  await expect(abrirMenu).toBeFocused();
  await abrirMenu.click();
  await menu.getByTestId('nav-plataforma-auditoria').click();
  await expect(page).toHaveURL(/\/auditoria$/);
  await expect(menu).toHaveCount(0);
  await ctx.close();
});
