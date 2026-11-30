/**
 * e2e da sessão do portal por inatividade (T-0211; ADR 0079; RN-CORE-82; spec docs/design/v1044-sessao-inatividade.md), modo
 * falso, nos dois hosts (ADR 0071), com relógio falso (`page.clock`). O modo falso faz o que a API faz: 60 min sem uso = 401
 * `SESSAO_INATIVA`, teto = 401 `SESSAO_TETO`, o `renovar` em segundo plano não conta como uso.
 * - o aviso "Sua sessão vai expirar" abre aos 58 min sem uso; "Continuar" renova; sem uso até o fim, volta ao Entrar com
 *   "Sua sessão expirou por inatividade." em atenção, o e-mail preenchido e o foco na Senha;
 * - no teto, o aviso só tem "Entendi" e o Entrar mostra "Sua sessão chegou ao limite de tempo. Entre novamente.".
 * O relógio anda de 2 em 2 min: a guarda renova o token de 15 min nos últimos 3 min, como no navegador de verdade.
 * Prints (escala 1) em `E2E_PRINTS_DIR`, quando definido, só no projeto `fdv`.
 */
import { expect, test, type Page } from '@playwright/test';

import { urlDoPortal } from './enderecos';

const MIN = 60_000;
const INICIO = Date.UTC(2026, 10, 30, 13, 0, 0);
const EMAIL = 'time@macuxi.com.br';

async function entrar(page: Page) {
  await page.clock.install({ time: INICIO });
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('entrar.email').fill(EMAIL);
  await page.getByTestId('entrar.senha').fill('Senha#Forte2026');
  await page.getByTestId('entrar.entrar').click();
  await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 60000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
}

/** Anda o relógio da página até `ate` (ms desde o início), de 2 em 2 min, dando tempo à renovação do token. */
async function andar(page: Page, desde: number, ate: number) {
  for (let t = desde; t < ate; ) {
    const passo = Math.min(2 * MIN, ate - t);
    await page.clock.fastForward(passo);
    t += passo;
    await page.waitForTimeout(400);
  }
}

const print = async (page: Page, nome: string) => {
  if (process.env.E2E_PRINTS_DIR && test.info().project.name === 'fdv') await page.screenshot({ animations: 'disabled', path: `${process.env.E2E_PRINTS_DIR}/${nome}.png` });
};

for (const largura of [1366, 390]) {
  test(`${largura} px: aviso aos 58 min, "Continuar" renova; sem uso até o fim, volta ao Entrar com o texto da inatividade`, async ({ browser }) => {
    test.setTimeout(300000);
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 640 ? 800 : 844 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await entrar(page);

    await andar(page, 0, 56 * MIN);
    await expect(page.getByTestId('aviso-sessao')).toHaveCount(0);
    await andar(page, 56 * MIN, 58 * MIN);
    const aviso = page.getByRole('alertdialog', { name: 'Sua sessão vai expirar' });
    await expect(aviso).toBeVisible();
    await expect(page.getByTestId('aviso-sessao.texto')).toHaveText(/^Ela termina em [12]:\d{2} por falta de uso\.$/);
    await expect(page.getByTestId('aviso-sessao.continuar')).toBeFocused();
    await print(page, `config-aviso-inatividade-${largura}`);

    await page.getByTestId('aviso-sessao.continuar').click();
    await expect(aviso).toHaveCount(0);

    // sem uso por mais 60 min: o portal volta ao Entrar com o motivo (o relógio da página também anda o tempo real do teste,
    // então o aviso é esperado de 30 em 30 s a partir dos 115 min)
    await andar(page, 58 * MIN, 115 * MIN);
    await expect(async () => {
      if (!(await aviso.isVisible())) await page.clock.fastForward(30_000);
      await expect(aviso).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30000 });
    await andar(page, 0, 3 * MIN);
    await expect(page.getByTestId('entrar.aviso')).toHaveText('Sua sessão expirou por inatividade.', { timeout: 30000 });
    await expect(page.getByTestId('entrar.aviso').getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('entrar.email')).toHaveValue(EMAIL);
    await expect(page.locator('#entrar-senha')).toBeFocused();
    await print(page, `config-entrar-inatividade-${largura}`);
    await ctx.close();
  });
}

test('1366 px: teto, aviso só com "Entendi" e volta ao Entrar com o texto do teto', async ({ browser }) => {
  test.setTimeout(300000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await entrar(page);
  // a sessão falsa passa a ter o teto aos 20 min (como se o login tivesse sido há 7 h 40); a próxima renovação traz o prazo
  await page.evaluate((teto) => {
    const chave = 'macuxi.portal.falso';
    const e = JSON.parse(sessionStorage.getItem(chave) ?? '{}') as { sessoes?: Record<string, { teto: string }> };
    for (const s of Object.values(e.sessoes ?? {})) s.teto = teto;
    sessionStorage.setItem(chave, JSON.stringify(e));
  }, new Date(INICIO + 20 * MIN).toISOString());

  await andar(page, 0, 18 * MIN);
  const aviso = page.getByRole('alertdialog', { name: 'Sua sessão vai expirar' });
  await expect(aviso).toBeVisible();
  await expect(page.getByTestId('aviso-sessao.texto')).toHaveText(/pelo limite de tempo\. Salve o que estiver fazendo\.$/);
  await expect(page.getByTestId('aviso-sessao.continuar')).toHaveCount(0);
  await print(page, 'config-aviso-teto-1366');
  await page.getByTestId('aviso-sessao.fechar').click();
  await expect(aviso).toHaveCount(0);

  await andar(page, 18 * MIN, 21 * MIN);
  await expect(page.getByTestId('entrar.aviso')).toHaveText('Sua sessão chegou ao limite de tempo. Entre novamente.', { timeout: 30000 });
  await print(page, 'config-entrar-teto-1366');
  await ctx.close();
});
