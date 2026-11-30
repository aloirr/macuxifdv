/**
 * e2e do portal Plataforma (T-0214; desenho docs/desenho/T-0214.md §8.3; spec docs/design/T-0214/README.md §1, §3 e §7), modo
 * falso, nos dois hosts (`config.localhost` e `fdv.localhost/config`, ADR 0071):
 * - admin do cliente: entrar no `/config` (ou abrir a ficha antiga) encerra a sessão do portal e leva ao BKO no destino
 *   equivalente (Dados cadastrais; Integração pelo `#integracao`); no host `config.` antigo, ao `fdv.` do mesmo domínio;
 * - time Macuxi: menu lateral com os grupos Empresa e Plataforma e o seletor abaixo da logo; escolher outra empresa recarrega a
 *   tela de Empresa nela; a ficha antiga `/config/empresas/<id>#integracao` leva a Empresa › Integração dessa empresa; a 390 px,
 *   o topo com o seletor e os chips do grupo.
 * Prints (escala 1, 1366 e 390 px) em `E2E_PRINTS_DIR`, quando definido, com o prefixo `T0214-`.
 */
import { expect, test, type Page } from '@playwright/test';

import { urlDoPortal } from './enderecos';

const UMA = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const SENHA = 'Senha#Forte2026';

const print = async (page: Page, nome: string, largura: number) => {
  if (process.env.E2E_PRINTS_DIR) await page.screenshot({ animations: 'disabled', path: `${process.env.E2E_PRINTS_DIR}/T0214-${nome}-${test.info().project.name}-${largura}.png` });
};

async function entrar(page: Page, email: string) {
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('entrar.email').fill(email);
  await page.getByTestId('entrar.senha').fill(SENHA);
  await page.getByTestId('entrar.entrar').click();
}

/** O BKO no destino (sem sessão do BKO, o `/login?next=` do destino); no host `config.`, no `fdv.` do mesmo domínio. */
const noBko = (destino: string) => new RegExp(`//fdv\\.localhost:\\d+/(${destino.slice(1).replace('/', '\\/')}|login\\?next=${encodeURIComponent(destino)})$`);

test('admin do cliente: entrar no portal leva ao BKO, em Empresa › Dados cadastrais, sem sessão do portal', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await entrar(page, 'admin@uma.com.br');
  await expect(page).toHaveURL(noBko('/empresa/dados'), { timeout: 60000 });
  // a sessão do portal foi encerrada: voltar ao portal pede a entrada
  await page.goto(urlDoPortal('/escolher-empresa'));
  await expect(page.getByTestId('entrar.email')).toBeVisible({ timeout: 60000 });
  await ctx.close();
});

test('admin do cliente: a ficha antiga #integracao leva, depois da entrada, a Empresa › Integração do BKO', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(urlDoPortal(`/empresas/${UMA}#integracao`));
  await expect(page.getByTestId('entrar.email')).toBeVisible({ timeout: 60000 });
  await page.getByTestId('entrar.email').fill('admin@uma.com.br');
  await page.getByTestId('entrar.senha').fill(SENHA);
  await page.getByTestId('entrar.entrar').click();
  await expect(page).toHaveURL(noBko('/empresa/integracao'), { timeout: 60000 });
  await ctx.close();
});

test('time Macuxi (1366 px): menu com Empresa e Plataforma, seletor abaixo da logo; escolher recarrega a tela na outra empresa', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await entrar(page, 'time@macuxi.com.br');
  await expect(page).toHaveURL(/\/empresas$/, { timeout: 60000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  const menu = page.getByTestId('portal.menu');
  await expect(menu).toBeVisible();
  expect((await menu.boundingBox())?.width).toBe(240);
  await expect(page.getByTestId('portal.grupo-empresa')).toHaveText('Empresa');
  await expect(page.getByTestId('portal.grupo-plataforma')).toHaveText('Plataforma');
  await expect(menu.locator('[data-testid^="portal.menu."]')).toHaveText(['Dados cadastrais', 'Licenças', 'Integração', 'Empresas', 'Diagnósticos', 'Frases da carga']);
  await expect(page.getByTestId('portal.menu.empresas')).toHaveAttribute('aria-current', 'page');
  // seletor a 18 px da logo, com 44 px
  const logo = (await page.getByTestId('portal.marca').boundingBox())!;
  const botao = (await page.getByTestId('seletor-empresa.botao').boundingBox())!;
  expect(Math.round(botao.y - (logo.y + logo.height))).toBe(18);
  expect(botao.height).toBe(44);
  await expect(page.getByTestId('empresas.lista')).toBeVisible({ timeout: 60000 });
  await print(page, 'plataforma-empresas', 1366);

  // "Abrir" (o nome da empresa na lista) escolhe a empresa e vai a Dados cadastrais
  await page.getByTestId('empresas.abrir-AM2290').click();
  await expect(page).toHaveURL(/\/empresa\/dados$/, { timeout: 60000 });
  await expect(page.getByTestId('seletor-empresa.botao')).toContainText('Mercantil Rio Branco Ltda', { timeout: 60000 });
  await expect(page.getByTestId('portal.menu.empresa-dados')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('empresa-cadastro.editar')).toBeVisible({ timeout: 60000 });
  await print(page, 'empresa-dados', 1366);

  // seletor aberto: busca e uma linha por empresa; escolher outra recarrega a mesma tela nela
  await expect(async () => {
    if (!(await page.getByTestId('seletor-empresa.lista').isVisible())) await page.getByTestId('seletor-empresa.botao').click();
    await expect(page.getByTestId('seletor-empresa.lista')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  await expect(page.getByTestId('seletor-empresa.busca')).toHaveAttribute('placeholder', 'Buscar empresa ou código');
  await print(page, 'seletor-empresa-aberto', 1366);
  await page.getByTestId('seletor-empresa.busca').fill('atacado');
  await page.getByTestId('seletor-empresa.empresa-atacado-norte').click();
  await expect(page.getByTestId('seletor-empresa.botao')).toContainText('Atacado Norte S.A.');
  await expect(page).toHaveURL(/\/empresa\/dados$/);
  await expect(page.getByTestId('plataforma.empresa-dados')).toHaveAttribute('data-empresa', 'atacado-norte', { timeout: 60000 });
  // F5: a escolha fica na aba (sessionStorage)
  await page.reload();
  await expect(page.getByTestId('seletor-empresa.botao')).toContainText('Atacado Norte S.A.', { timeout: 60000 });
  await ctx.close();
});

test('time Macuxi: a ficha antiga #integracao leva a Empresa › Integração da empresa', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await entrar(page, 'time@macuxi.com.br');
  await expect(page).toHaveURL(/\/empresas$/, { timeout: 60000 });
  await page.goto(urlDoPortal(`/empresas/${UMA}#integracao`));
  await expect(page).toHaveURL(/\/empresa\/integracao$/, { timeout: 60000 });
  await expect(page.getByTestId('seletor-empresa.botao')).toContainText('Distribuidora Uma Ltda', { timeout: 60000 });
  await expect(page.getByTestId('integracao.aba')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('portal.menu.empresa-integracao')).toHaveAttribute('aria-current', 'page');
  await ctx.close();
});

test('time Macuxi (390 px): topo com a logo, o seletor e o menu do usuário; o grupo e os itens em chips', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await entrar(page, 'time@macuxi.com.br');
  await expect(page).toHaveURL(/\/empresas$/, { timeout: 60000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.getByTestId('portal.menu')).toHaveCount(0);
  await expect(page.getByTestId('portal.menu-estreito')).toBeVisible();
  await expect(page.getByTestId('portal.grupo-estreito')).toHaveValue('plataforma');
  const botao = (await page.getByTestId('seletor-empresa.botao').boundingBox())!;
  expect(botao.width).toBeLessThanOrEqual(180);
  expect(botao.height).toBe(44);
  for (const id of ['portal.menu.empresas', 'portal.menu.diagnosticos', 'portal.menu.frases-carga']) expect((await page.getByTestId(id).boundingBox())?.height).toBe(44);
  await expect(page.getByTestId('empresas.lista')).toBeVisible({ timeout: 60000 });
  // nada passa da borda
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await print(page, 'plataforma-empresas', 390);
  await expect(async () => {
    if (!(await page.getByTestId('seletor-empresa.lista').isVisible())) await page.getByTestId('seletor-empresa.botao').click();
    await expect(page.getByTestId('seletor-empresa.lista')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  const lista = (await page.getByTestId('seletor-empresa.lista').boundingBox())!;
  expect(Math.round(lista.x)).toBe(8);
  expect(Math.round(lista.width)).toBe(390 - 16);
  await print(page, 'seletor-empresa-aberto', 390);
  // na tela de Plataforma, escolher a empresa abre Dados cadastrais dela
  await page.getByTestId('seletor-empresa.empresa-distribuidora-uma').click();
  await expect(page).toHaveURL(/\/empresa\/dados$/, { timeout: 60000 });
  await expect(page.getByTestId('portal.grupo-estreito')).toHaveValue('empresa');
  await expect(page.getByTestId('empresa-cadastro.editar')).toBeVisible({ timeout: 60000 });
  await print(page, 'empresa-dados', 390);
  await ctx.close();
});
