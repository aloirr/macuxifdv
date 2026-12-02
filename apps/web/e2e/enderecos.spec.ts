/** Endereços canônicos, hidratação e CSP do login unificado (T-0226 etapa 4a). */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const porta = () => (test.info().project.metadata as { porta?: string }).porta ?? '3311';
const url = (host: string, caminho: string) => `http://${host}:${porta()}${caminho}`;

/** Pedido HTTP fora do navegador: o Node não resolve `*.localhost`, então vai ao 127.0.0.1 com o host no `x-forwarded-host` (como o túnel). */
const pedir = (request: APIRequestContext, host: string, caminho: string) =>
  request.get(`http://127.0.0.1:${porta()}${caminho}`, { maxRedirects: 0, headers: { 'x-forwarded-host': host } });

/** Mensagens de violação de CSP no console da página. */
function violacoesDeCsp(page: Page): string[] {
  const lista: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to (execute|load|apply|evaluate)/i.test(m.text())) lista.push(m.text());
  });
  page.on('pageerror', (e) => {
    if (/Content Security Policy|unsafe-eval/i.test(e.message)) lista.push(e.message);
  });
  return lista;
}

test('fdv.: a raiz vai para /bko e o /login do BKO abre', async ({ page, request }) => {
  const raiz = await pedir(request, 'fdv.localhost', '/');
  expect(raiz.status()).toBe(307);
  expect(new URL(raiz.headers()['location'] ?? '', 'http://x').pathname).toBe('/bko');
  await page.goto(url('fdv.localhost', '/'));
  await expect(page).toHaveURL(/\/(bko|login)(\?|$)/, { timeout: 60000 });
  const login = await page.goto(url('fdv.localhost', '/login'));
  expect(login?.status()).toBe(200);
  expect(login?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  await expect(page.getByRole('button', { name: /entrar/i }).first()).toBeVisible({ timeout: 60000 });
});

test('fdv.: /config/entrar abre o login único, sem 404 e sem erro de CSP', async ({ page }) => {
  const erros = violacoesDeCsp(page);
  const r = await page.goto(url('fdv.localhost', '/config/entrar'));
  expect(r?.status()).toBe(200);
  await expect(page).toHaveURL(url('fdv.localhost', '/login'));
  const csp = r?.headers()['content-security-policy'] ?? '';
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(r?.headers()['x-robots-tag']).toBe('noindex, nofollow');
  expect(r?.headers()['cache-control']).toBe('no-store');
  await expect(page.getByTestId('login.email')).toBeVisible({ timeout: 60000 });
  // hidratado (os scripts do Next rodaram com o nonce): o "Mostrar senha" troca o campo, sem servidor (vale no next start, sem o
  // modo falso)
  await page.getByTestId('login.senha').fill('certa-123');
  await expect(async () => {
    await page.getByRole('button', { name: 'Mostrar senha' }).click();
    await expect(page.getByTestId('login.senha')).toHaveAttribute('type', 'text', { timeout: 1000 });
  }).toPass({ timeout: 60000 });
  expect(erros).toEqual([]);
});

test('config. (antigo): a entrada vai ao login canônico com CSP', async ({ page }) => {
  const erros = violacoesDeCsp(page);
  const r = await page.goto(url('config.localhost', '/entrar'));
  expect(r?.status()).toBe(200);
  await expect(page).toHaveURL(url('fdv.localhost', '/login'));
  expect(r?.headers()['content-security-policy'] ?? '').toMatch(/script-src 'self' 'nonce-/);
  await expect(page.getByTestId('login.email')).toBeVisible({ timeout: 60000 });
  expect(erros).toEqual([]);
});

test('os favoritos e os endereços conferidos na publicação têm destino canônico', async ({ request }) => {
  for (const [host, caminho, destino] of [
    ['bko.localhost', '/config/entrar', '/login'],
    ['config.localhost', '/login', '/login'],
    ['bko.localhost', '/login', '/login'],
    ['bko.localhost', '/', '/bko'],
    ['config.localhost', '/empresas', '/config/empresas'],
    ['config.localhost', '/privacidade', '/privacidade'],
  ] as const) {
    const r = await pedir(request, host, caminho);
    expect(r.status()).toBe(308);
    expect(r.headers()['location']).toBe(url('fdv.localhost', destino));
  }
  expect((await pedir(request, 'fdv.localhost', '/login')).status()).toBe(200);
});
