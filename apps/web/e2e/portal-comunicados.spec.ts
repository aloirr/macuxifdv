/**
 * e2e do Portal › Comunicados (T-0217; RN-CORE-93 e RN-CORE-95), modo falso: o item no menu do time Macuxi, publicar para todas
 * e para uma empresa, editar título e link, retirar com confirmação. Prints reais (escala 1) em docs/prints/sino-bko, 1366 e
 * 390 px, com `E2E_PRINTS=1` (ver `enderecos.ts`). Roda contra o `next dev` com `NEXT_PUBLIC_PORTAL_FALSO=1`.
 */
import { expect, test, type Page } from '@playwright/test';
import { simularEntrada } from './entrada-falsa';

import { pastaDosPrints, urlDoPortal } from './enderecos';

const prints = () => pastaDosPrints('sino-bko');

async function entrar(page: Page) {
  await simularEntrada(page);
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('login.email').fill('time@macuxi.com.br');
  await page.getByTestId('login.senha').fill('certa-123');
  await page.getByTestId('login.entrar').click();
  await expect(page).toHaveURL(/\/empresas/, { timeout: 60000 });
}

async function publicar(page: Page, campos: { tipo: string; titulo: string; texto?: string; link?: string; empresa?: string }) {
  await expect(async () => {
    if (!(await page.getByRole('dialog').isVisible())) await page.getByTestId('comunicados.publicar').click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  await page.getByTestId('comunicados.campo-tipo').selectOption({ label: campos.tipo });
  if (campos.empresa) await page.getByTestId('comunicados.campo-empresa').selectOption({ label: campos.empresa });
  await page.getByTestId('comunicados.campo-titulo').fill(campos.titulo);
  if (campos.texto) await page.getByTestId('comunicados.campo-texto').fill(campos.texto);
  if (campos.link) await page.getByTestId('comunicados.campo-link').fill(campos.link);
  await page.getByTestId('comunicados.enviar').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('Comunicados: publicar, editar e retirar (1366 px) e a tela em 390 px', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await entrar(page);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByTestId('portal.menu.comunicados').click();
  await expect(page).toHaveURL(/\/comunicados$/);
  await expect(page.getByTestId('comunicados.vazio')).toHaveText('Nenhum comunicado publicado.');

  // título vazio e link fora da régua: erro na linha do campo, sem enviar
  await page.getByTestId('comunicados.publicar').click();
  await page.getByTestId('comunicados.campo-link').fill('http://x.com');
  await page.getByTestId('comunicados.enviar').click();
  await expect(page.getByRole('dialog')).toContainText('Escreva o título.');
  await expect(page.getByRole('dialog')).toContainText('Use uma rota interna (/...) ou um endereço https://.');
  await page.getByTestId('comunicados.cancelar').click();

  await publicar(page, { tipo: 'Aviso', titulo: 'Manutenção programada', texto: 'Terça, 02/12, das 22h às 23h.' });
  await publicar(page, { tipo: 'Nova versão', titulo: 'Macuxi ERP 0.3.37 no ar', texto: 'Cabeçalho com data e trilha; nomes dos produtos nos itens de preço.', empresa: 'Distribuidora Uma Ltda' });
  await publicar(page, { tipo: 'Lançamento', titulo: 'Macuxi Campo 1.0.44 disponível', texto: 'Login só com e-mail. Veja as novidades e baixe.', link: '/bko' });
  const lista = page.getByTestId('comunicados.lista');
  await expect(lista.locator('tbody tr')).toHaveCount(3);
  await expect(lista.locator('tbody tr').first()).toContainText('Macuxi Campo 1.0.44 disponível');
  await expect(lista).toContainText('Distribuidora Uma Ltda');
  await expect(lista).toContainText(/Todas · \d+ empresas?/);
  await page.screenshot({ animations: 'disabled', path: `${prints()}/portal-comunicados-1366.png` });

  // editar: só título, texto e link (sem tipo nem empresa)
  await lista.locator('tbody tr').nth(2).getByTestId('comunicados.editar').click();
  await expect(page.getByTestId('comunicados.campo-tipo')).toHaveCount(0);
  await page.getByTestId('comunicados.campo-titulo').fill('Manutenção programada (nova data)');
  await page.getByTestId('comunicados.enviar').click();
  await expect(lista).toContainText('Manutenção programada (nova data)');
  await page.getByTestId('comunicados.publicar').focus();
  await page.screenshot({ animations: 'disabled', path: `${prints()}/portal-comunicados-editado-1366.png` });

  // retirar com confirmação
  await lista.locator('tbody tr').nth(2).getByTestId('comunicados.retirar').click();
  await expect(page.getByRole('dialog')).toContainText('Retirar "Manutenção programada (nova data)" do sino?');
  await page.screenshot({ animations: 'disabled', path: `${prints()}/portal-comunicados-retirar-1366.png` });
  await page.getByTestId('comunicados.confirmar-retirar').click();
  await expect(lista.locator('tbody tr')).toHaveCount(2);

  // 390 px: um cartão por comunicado (título inteiro, destino e ações à vista), a aba ativa visível e o diálogo como folha
  await page.setViewportSize({ width: 390, height: 844 });
  const cartoes = page.getByTestId('comunicados.cartoes');
  await expect(cartoes.locator('li')).toHaveCount(2);
  await expect(cartoes.locator('li').first()).toContainText('Macuxi Campo 1.0.44 disponível');
  await expect(cartoes.locator('li').first().getByTestId('comunicados.retirar')).toBeInViewport({ ratio: 1 });
  const alvo = await cartoes.locator('li').first().getByTestId('comunicados.editar').boundingBox();
  expect(alvo && alvo.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId('portal.menu.comunicados')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ animations: 'disabled', path: `${prints()}/portal-comunicados-390.png` });
  await page.getByTestId('comunicados.publicar').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: `${prints()}/portal-comunicados-publicar-390.png` });
  await ctx.close();
});
