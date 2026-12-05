/**
 * e2e de Empresa › Dados cadastrais e Empresa › Licenças do portal Plataforma (T-0214; antes a aba Empresa da ficha,
 * R-20261124-090942 item 04; ADR 0075 e ADR 0074), modo falso, nos dois hosts (`config.localhost` e `fdv.localhost/config`, ADR
 * 0071), com o time Macuxi (o portal é só dele):
 * - Dados cadastrais: Dados da empresa e Administradores à esquerda, Logo à direita; em branco no que falta; "Editar" → "Trazer
 *   dados da Receita Federal" preenche só os vazios (o telefone e o e-mail já gravados ficam); CEP inválido = erro no campo;
 *   "Salvar" grava e o cartão mostra; nome fantasia (uma informação, um lugar) só no cartão Dados da empresa, editável na gaveta;
 * - Licenças: só o Plano (T-0218: o download dos apps saiu do portal; o link "Baixar os apps" para a página `/apps` do BKO é só do
 *   admin do cliente, que o portal leva ao BKO).
 * Prints em 1366 px (escala 2), prefixo `04-`, em `E2E_PRINTS_DIR`, quando definido.
 */
import { expect, test, type Page } from '@playwright/test';

import { simularEntrada } from './entrada-falsa';
import { urlDoPortal } from './enderecos';

const UMA = '0b6f1a52-5c1e-4c4e-9a43-000000000001';

const print = async (page: Page, nome: string, inteira = true) => {
  if (process.env.E2E_PRINTS_DIR) await page.screenshot({ animations: 'disabled', fullPage: inteira, path: `${process.env.E2E_PRINTS_DIR}/04-${nome}-${test.info().project.name}-1366.png` });
};

/** Entra como o time Macuxi e abre uma tela do grupo Empresa na Distribuidora Uma (`?empresa=`, como o "Abrir" da lista). */
async function abrirEmpresa(page: Page, tela: 'dados' | 'licencas') {
  await simularEntrada(page);
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('login.email').fill('time@macuxi.com.br');
  await page.getByTestId('login.senha').fill('Senha#Forte2026');
  await page.getByTestId('login.entrar').click();
  await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 60000 });
  await page.goto(urlDoPortal(`/empresa/${tela}?empresa=${UMA}`));
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.getByTestId('seletor-empresa.botao')).toContainText('Distribuidora Uma Ltda', { timeout: 60000 });
  await expect(page.getByTestId(tela === 'dados' ? 'empresa-cadastro.editar' : 'empresa-licencas.tabela')).toBeVisible({ timeout: 60000 });
}

/** Caixa do elemento (falha se não estiver na tela). */
async function caixa(page: Page, testId: string) {
  const b = await page.getByTestId(testId).boundingBox();
  if (!b) throw new Error(`sem ${testId}`);
  return b;
}

test('Dados cadastrais: Dados da empresa e Administradores à esquerda, Logo à direita', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await abrirEmpresa(page, 'dados');
  const cadastro = await caixa(page, 'empresa-cadastro');
  const admins = await caixa(page, 'empresa-admins');
  const logo = await caixa(page, 'empresa-logo');
  expect(Math.abs(admins.x - cadastro.x)).toBeLessThan(40);
  expect(admins.y).toBeGreaterThan(cadastro.y + cadastro.height);
  expect(logo.x).toBeGreaterThan(cadastro.x + cadastro.width);
  // a tabela de Licenças fica em Licenças
  await expect(page.getByTestId('empresa-licencas.tabela')).toHaveCount(0);
  await expect(page.getByTestId('empresa-pagina.apps')).toHaveCount(0);
  // em branco no que não está preenchido; o que já está gravado aparece com máscara
  await expect(page.getByTestId('empresa-cadastro.cnpj')).toHaveText('11.222.333/0001-81');
  await expect(page.getByTestId('empresa-cadastro.endereco')).toHaveText('');
  await expect(page.getByTestId('empresa-cadastro.logradouro')).toHaveCount(0);
  await expect(page.getByText(/^Código .*CNPJ/)).toHaveCount(0);
  await expect(page.getByTestId('empresa-cadastro.telefone')).toHaveText('(92) 3633-0000');
  // o nome fantasia só no cartão Dados da empresa: o cartão da logo fica só com a logo
  await expect(page.getByTestId('empresa-cadastro.nome_fantasia')).toBeVisible();
  await expect(page.locator('[data-testid^="empresa-nome-fantasia"]')).toHaveCount(0);
  await expect(page.getByTestId('empresa-pagina.dados').getByText('Nome fantasia', { exact: true })).toHaveCount(1);
  await print(page, 'empresa-dados');
  await ctx.close();
});

test('Licenças: Tela Nova de Licenças (Tabela Modelo 1 + RodapeFixo); o download dos apps saiu do portal (T-0218)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await abrirEmpresa(page, 'licencas');
  await caixa(page, 'empresa-licencas.tabela');
  await expect(page.getByTestId('empresa-cadastro')).toHaveCount(0);
  // o time Macuxi não tem sessão do BKO na empresa: sem o link "Baixar os apps" e sem o cartão Apps
  await expect(page.getByTestId('empresa-pagina.apps')).toHaveCount(0);
  await expect(page.locator('[data-testid^="empresa-pagina.baixar-"]')).toHaveCount(0);
  await print(page, 'empresa-licencas');
  await ctx.close();
});

test('Dados da empresa: Receita preenche só os vazios, CEP inválido no campo, Salvar grava', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await abrirEmpresa(page, 'dados');
  await page.getByTestId('empresa-cadastro.editar').click();
  const gaveta = page.getByRole('dialog', { name: 'Dados da empresa' });
  await expect(gaveta).toBeVisible();
  await expect(page.getByTestId('empresa-cadastro.campo-cnpj')).toBeDisabled();
  await expect(page.getByTestId('empresa-cadastro.salvar')).toBeDisabled();
  // o bairro digitado antes da consulta fica
  await page.getByTestId('empresa-cadastro.campo-bairro').fill('Chapada');
  await page.getByTestId('empresa-cadastro.receita').click();
  await expect(page.getByTestId('empresa-cadastro.aviso')).toContainText('campos preenchidos com os dados da Receita. Confira e salve.', { timeout: 30000 });
  await expect(page.getByTestId('empresa-cadastro.campo-logradouro')).toHaveValue('Rua Fictícia');
  await expect(page.getByTestId('empresa-cadastro.campo-uf')).toHaveValue('AM');
  await expect(page.getByTestId('empresa-cadastro.campo-bairro')).toHaveValue('Chapada');
  await expect(page.getByTestId('empresa-cadastro.campo-telefone')).toHaveValue('(92) 3633-0000');
  await expect(page.getByTestId('empresa-cadastro.campo-email')).toHaveValue('financeiro@distribuidora-uma.com.br');
  await expect(page.getByTestId('empresa-cadastro.campo-inscricao_estadual')).toHaveValue('');
  await print(page, 'dados-cadastrais-receita', false);

  await page.getByTestId('empresa-cadastro.campo-cep').fill('123');
  await page.getByTestId('empresa-cadastro.salvar').click();
  await expect(gaveta).toContainText('CEP inválido: use os 8 números.');
  await page.getByTestId('empresa-cadastro.campo-cep').fill('69050-010');
  await page.getByTestId('empresa-cadastro.campo-inscricao_estadual').fill('04.123.456-7');
  await page.getByTestId('empresa-cadastro.salvar').click();
  await expect(gaveta).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByTestId('empresa-cadastro.endereco')).toHaveText('Rua Fictícia, 100 · Sala 2 · Chapada · Manaus/AM · 69050-010');
  await expect(page.getByTestId('empresa-cadastro.inscricao_estadual')).toHaveText('041234567');
  await print(page, 'dados-cadastrais-salvos');
  await ctx.close();
});

test('Nome fantasia: o time Macuxi edita na gaveta dos Dados da empresa e só ele grava (rota da marca)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await abrirEmpresa(page, 'dados');
  await page.getByTestId('empresa-cadastro.editar').click();
  const gaveta = page.getByRole('dialog', { name: 'Dados da empresa' });
  await expect(gaveta).toBeVisible();
  const nome = page.getByTestId('empresa-cadastro.campo-nome_fantasia');
  await expect(nome).toBeEnabled();
  await expect(page.getByTestId('empresa-cadastro.campo-cnpj')).toBeDisabled();
  await expect(page.getByTestId('empresa-cadastro.salvar')).toBeDisabled();
  // só o nome fantasia mudou: o Salvar libera e grava só ele
  await nome.fill('Uma Distribuidora');
  await expect(page.getByTestId('empresa-cadastro.salvar')).toBeEnabled();
  await print(page, 'dados-cadastrais-nome-fantasia', false);
  await page.getByTestId('empresa-cadastro.salvar').click();
  await expect(gaveta).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByTestId('empresa-cadastro.nome_fantasia')).toHaveText('Uma Distribuidora');
  await print(page, 'dados-cadastrais-nome-fantasia-salvo');
  await ctx.close();
});
