/**
 * e2e do portal Plataforma (T-0214; desenho docs/desenho/T-0214.md §8.3; spec docs/design/T-0214/README.md §1, §3 e §7), modo
 * falso, nos dois hosts (`config.localhost` e `fdv.localhost/config`, ADR 0071):
 * - admin do cliente: como as páginas de Empresa já existem no registro de páginas do BKO (`SHELL_WEB`), `ClienteVaiAoBko`
 *   encerra a sessão do portal e leva ao destino equivalente no BKO (`/empresa/dados`, `/empresa/integracao`) sem ficar no portal;
 * - time Macuxi: menu lateral com os grupos Empresa e Plataforma e o seletor abaixo da logo; escolher outra empresa recarrega a
 *   tela de Empresa nela; a ficha antiga `/config/empresas/<id>#integracao` leva a Empresa › Integração dessa empresa; a 390 px,
 *   o topo com o seletor e os chips do grupo.
 * Prints (escala 1, 1366 e 390 px) em `E2E_PRINTS_DIR`, quando definido, com o prefixo `T0214-`.
 */
import { expect, test, type Page } from '@playwright/test';

import { json, TENANT, tokenFalsoBko } from './bko-falso';
import { simularEntrada } from './entrada-falsa';
import { urlDoPortal } from './enderecos';

const UMA = TENANT;
const SENHA = 'Senha#Forte2026';
const MODULOS_BKO = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'];

const print = async (page: Page, nome: string, largura: number) => {
  if (process.env.E2E_PRINTS_DIR) await page.screenshot({ animations: 'disabled', path: `${process.env.E2E_PRINTS_DIR}/T0214-${nome}-${test.info().project.name}-${largura}.png` });
};

async function simularBkoEmpresa(page: Page) {
  await page.route('**/api-proxy/**', async (route) => {
    const caminho = new URL(route.request().url()).pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/auth/entrar') return route.fallback();
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: tokenFalsoBko(), token_type: 'Bearer', expires_in: 900 });
    if (caminho === '/me/modulos') {
      return json(route, 200, {
        modulos: MODULOS_BKO.map((id) => ({ id, versao: '1.0.0', parametros: {} })),
        versao_licencas: 'v1',
        calculado_em: new Date().toISOString(),
        modulos_contratados: MODULOS_BKO,
      });
    }
    if (caminho === '/core/empresa/dados') {
      return json(route, 200, {
        tenant_id: UMA,
        cnpj: '11222333000181',
        razao_social: 'Distribuidora Uma Ltda',
        nome_fantasia: 'Distribuidora Uma',
        logradouro: null,
        numero: null,
        complemento: null,
        bairro: null,
        municipio: 'Manaus',
        uf: 'AM',
        cep: null,
        telefone: null,
        email: null,
        inscricao_estadual: 'ISENTO',
        atualizado_em: null,
        codigo: 'AM2808',
        fuso: 'America/Manaus',
      });
    }
    if (caminho === '/integracao/conectores') return json(route, 200, { itens: [] });
    if (caminho === '/integracao/monitor') {
      return json(route, 200, {
        conectores: [],
        lotes_recentes: [],
        reconciliacoes_pendentes: [],
        fila_pedidos_erp: { pendentes: 0, entregues: 0, confirmados: 0, falhas: 0 },
      });
    }
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
}

async function entrar(page: Page, email: string) {
  await simularEntrada(page);
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('login.email').fill(email);
  await page.getByTestId('login.senha').fill(SENHA);
  await page.getByTestId('login.entrar').click();
}

test('admin do cliente: com Empresa no BKO, /config/empresa/dados redireciona para /empresa/dados sem ficar no portal', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await simularBkoEmpresa(page);
  await entrar(page, 'admin@uma.com.br');
  await page.waitForURL(/\/bko$/);
  await page.goto(urlDoPortal('/empresa/dados'));
  await expect(page).toHaveURL(/^(?!.*\/config).*\/empresa\/dados$/, { timeout: 60000 });
  await expect(page.getByTestId('menu-bko')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('pagina-core-empresa-dados')).toContainText('Distribuidora Uma Ltda', { timeout: 60000 });
  await expect(page.getByTestId('portal.menu')).toHaveCount(0);
  await expect(page.getByTestId('seletor-empresa.botao')).toHaveCount(0);
  await expect(page.getByTestId('plataforma.empresa-dados')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('macuxi.portal.sessao'))).toBeNull();
  await ctx.close();
});

test('admin do cliente: a ficha antiga #integracao leva, depois da entrada, a /empresa/integracao no BKO', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await ctx.newPage();
  await simularBkoEmpresa(page);
  await simularEntrada(page);
  await page.goto(urlDoPortal(`/empresas/${UMA}#integracao`));
  await expect(page.getByTestId('login.email')).toBeVisible({ timeout: 60000 });
  await page.getByTestId('login.email').fill('admin@uma.com.br');
  await page.getByTestId('login.senha').fill(SENHA);
  await page.getByTestId('login.entrar').click();
  await page.waitForURL(/\/bko$/);
  await page.goto(urlDoPortal(`/empresas/${UMA}#integracao`));
  await expect(page).toHaveURL(/^(?!.*\/config).*\/empresa\/integracao$/, { timeout: 60000 });
  await expect(page.getByTestId('pagina-integracao-empresa-integracao')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('integracao.aba')).toBeVisible({ timeout: 60000 });
  await expect(page.getByTestId('portal.menu.empresa-integracao')).toHaveCount(0);
  await expect(page.getByTestId('dados.aba')).toHaveCount(0);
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
  await expect(menu.locator('[data-testid^="portal.menu."]')).toHaveText(['Dados cadastrais', 'Licenças', 'Integração', 'Empresas', 'Diagnósticos', 'Frases da carga', 'Comunicados']);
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
  await simularEntrada(page);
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
