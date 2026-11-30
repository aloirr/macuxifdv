/**
 * T-0217 — sino do BKO, cobertura do agente `testes` além do `apps/web/e2e/bko-sino.spec.ts` do engenheiro-apps (que cobre abrir,
 * Esc, item, marcar todas, Ver todas, 390 px e a falha):
 * - crit. 1: o sino em TODAS as páginas do shell do BKO (um só, no cabeçalho); sem não lidas, sem ponto e `aria-label` sem número;
 *   o `aria-label` traz a contagem igual ao `nao_lidas` da API (singular e plural; valor × regra, RN-CORE-94);
 * - crit. 2: o painel pede `limite=5`, mostra os itens na ordem da API (RN-CORE-93), a não lida com ponto e título em negrito, a
 *   lida sem ponto e sem negrito;
 * - crit. 6: clique fora fecha (o foco não fica preso no painel) e Tab não sai do painel aberto;
 * - valor × regra da data (RN-CORE-93; datas em UTC, exibição no fuso da empresa): "hoje" e "ontem" pelo dia de Manaus, virada
 *   de mês (UTC já em 01/12, Manaus ainda em 30/11) e virada de ano, com o navegador em UTC para provar que vale o fuso da
 *   empresa, não o do navegador; e a mesma hora em outro fuso de empresa (São Paulo).
 *
 * Roda contra o `next dev` no modo falso do portal (`NEXT_PUBLIC_PORTAL_FALSO=1 pnpm --filter web exec next dev -p 3311`), com a
 * API do BKO respondida pelo `page.route`:
 *   MACUXI_PW_CANAL= pnpm exec playwright test tests/e2e/web/sino-t0217.spec.ts --trace off
 * Porta: `PORTAL_PORTA` (padrão 3311).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { json, semDevOverlay, UMA } from './_portal-comum';

const PORTA = process.env.PORTAL_PORTA ?? '3311';
const BKO = `http://fdv.localhost:${PORTA}`;

/** 30/11/2026 23:30 em Manaus (UTC−4) = 01/12/2026 03:30 UTC: o dia UTC já virou, o de Manaus não. */
const AGORA = '2026-12-01T03:30:00.000Z';

interface Item {
  id: string;
  tipo: 'lancamento' | 'versao' | 'aviso';
  titulo: string;
  texto: string;
  link: string | null;
  publicado_em: string;
  lida: boolean;
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Itens na ordem da API (mais novo primeiro) e o rótulo de data esperado pela regra, em Manaus. */
const ITENS: Array<Item & { esperadoManaus: string }> = [
  // 01/12 02:00 UTC = 30/11 22:00 em Manaus (hoje em Manaus; em UTC seria "hoje, 02:00")
  { id: uuid(1), tipo: 'lancamento', titulo: 'Lançamento de hoje', texto: 'Novo app.', link: null, publicado_em: '2026-12-01T02:00:00.000Z', lida: false, esperadoManaus: 'hoje, 22:00' },
  // 30/11 03:59 UTC = 29/11 23:59 em Manaus (ontem)
  { id: uuid(2), tipo: 'versao', titulo: 'Versão de ontem', texto: '', link: null, publicado_em: '2026-11-30T03:59:00.000Z', lida: true, esperadoManaus: 'ontem, 23:59' },
  // 01/11 03:00 UTC = 31/10 23:00 em Manaus (virada de mês: o dia UTC é 01/11)
  { id: uuid(3), tipo: 'aviso', titulo: 'Aviso de outubro', texto: 'Manutenção.', link: null, publicado_em: '2026-11-01T03:00:00.000Z', lida: false, esperadoManaus: '31/10, 23:00' },
  // 01/01/2026 03:00 UTC = 31/12/2025 23:00 em Manaus (virada de ano: outro ano mostra a data com o ano)
  { id: uuid(4), tipo: 'versao', titulo: 'Versão do ano passado', texto: '', link: null, publicado_em: '2026-01-01T03:00:00.000Z', lida: true, esperadoManaus: '31/12/2025' },
  { id: uuid(5), tipo: 'aviso', titulo: 'Quinto item', texto: '', link: null, publicado_em: '2025-06-01T15:00:00.000Z', lida: true, esperadoManaus: '01/06/2025' },
  { id: uuid(6), tipo: 'aviso', titulo: 'Sexto item (fora do painel)', texto: '', link: null, publicado_em: '2025-05-01T15:00:00.000Z', lida: true, esperadoManaus: '01/05/2025' },
];

async function montar(ctx: BrowserContext, opcoes: { naoLidas: number; fuso?: string }) {
  const pedidos: string[] = [];
  await ctx.route('**/api-proxy/**', async (route) => {
    const url = new URL(route.request().url());
    const caminho = url.pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/me/modulos') {
      return json(route, 200, {
        modulos: ['core', 'catalogo', 'vendedor'].map((id) => ({ id, versao: '1.0.0', parametros: {} })),
        versao_licencas: 'v1',
        calculado_em: AGORA,
        modulos_contratados: ['core', 'catalogo', 'vendedor'],
      });
    }
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    if (caminho === '/core/notificacoes/bko') {
      pedidos.push(url.search);
      const limite = Number(url.searchParams.get('limite') ?? 20);
      const itens = ITENS.slice(0, limite).map(({ esperadoManaus: _, ...i }) => i);
      return json(route, 200, { itens, nao_lidas: opcoes.naoLidas, proximo_cursor: null });
    }
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
  const usuario = {
    id: '0b6f1a52-5c1e-4c4e-9a43-0000000000a1',
    name: 'Ana Souza',
    email: 'ana@uma.com.br',
    perfil: 'admin',
    empresa: 'Distribuidora Uma',
    empresaId: UMA,
    fuso: opcoes.fuso ?? 'America/Manaus',
    codigoEmpresa: 'AM2808',
  };
  await ctx.addInitScript((x) => {
    if (sessionStorage.getItem('e2e.sessao-posta')) return;
    sessionStorage.setItem('e2e.sessao-posta', '1');
    const texto = JSON.stringify(x);
    localStorage.setItem('macuxi.web.user', texto);
    sessionStorage.setItem('macuxi.web.token', 'acesso-e2e');
    sessionStorage.setItem('macuxi.web.token.usuario', texto);
  }, usuario);
  return pedidos;
}

const sino = (page: Page) => page.locator('[data-sino-notificacoes]');
const painel = (page: Page) => page.getByRole('dialog', { name: 'Notificações' });

async function abrirPagina(page: Page, caminho: string) {
  await page.goto(`${BKO}${caminho}`);
  await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 90000 });
  await semDevOverlay(page);
}
async function abrirSino(page: Page) {
  await expect(async () => {
    if (!(await painel(page).isVisible())) await sino(page).click();
    await expect(painel(page)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
}

test.describe('T-0217 sino do BKO (testes)', () => {
  test('crit. 1 (RN-CORE-94): o sino em todas as páginas do shell, um só; aria-label = nao_lidas da API, no singular e no plural', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    await montar(ctx, { naoLidas: 7 });
    const page = await ctx.newPage();
    for (const caminho of ['/bko', '/parametros', '/auditoria', '/catalogo', '/usuarios', '/pedidos', '/bko/notificacoes', '/rota-que-nao-existe']) {
      await test.step(caminho, async () => {
        await abrirPagina(page, caminho);
        await expect(sino(page)).toHaveCount(1);
        await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações, 7 não lidas');
        await expect(sino(page).locator('[data-ponto-sino]')).toBeVisible();
        // o ponto não tem número (componentes.md §5.4)
        await expect(sino(page).locator('[data-ponto-sino]')).toHaveText('');
      });
    }
    await ctx.close();

    const um = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    await montar(um, { naoLidas: 1 });
    const p1 = await um.newPage();
    await abrirPagina(p1, '/bko');
    await expect(sino(p1)).toHaveAttribute('aria-label', 'Notificações, 1 não lida');
    await um.close();
  });

  test('crit. 1 (RN-CORE-94): sem não lidas, sem ponto e aria-label só "Notificações"', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    await montar(ctx, { naoLidas: 0 });
    const page = await ctx.newPage();
    await abrirPagina(page, '/bko');
    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações');
    await expect(sino(page).locator('[data-ponto-sino]')).toHaveCount(0);
    await ctx.close();
  });

  test('crit. 2 (RN-CORE-93): o painel pede limite=5 e mostra 5 na ordem da API; não lida com ponto e negrito, lida sem', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, timezoneId: 'UTC' });
    const pedidos = await montar(ctx, { naoLidas: 2 });
    const page = await ctx.newPage();
    await page.clock.setFixedTime(new Date(AGORA));
    await abrirPagina(page, '/bko');
    await abrirSino(page);
    expect(pedidos.some((q) => new URLSearchParams(q).get('limite') === '5')).toBe(true);
    const linhas = painel(page).locator('[data-notificacao]');
    await expect(linhas).toHaveCount(5);
    expect(await linhas.evaluateAll((els) => els.map((e) => e.getAttribute('data-notificacao')))).toEqual(ITENS.slice(0, 5).map((i) => i.id));
    for (const i of ITENS.slice(0, 5)) {
      const linha = painel(page).locator(`[data-notificacao="${i.id}"]`);
      await expect(linha.locator('[data-ponto-item]'), i.titulo).toHaveCount(i.lida ? 0 : 1);
      const peso = await linha.getByText(i.titulo, { exact: false }).first().evaluate((e) => Number(getComputedStyle(e).fontWeight));
      if (i.lida) expect(peso, i.titulo).toBeLessThan(600);
      else expect(peso, i.titulo).toBeGreaterThanOrEqual(700);
    }
    // texto vazio não ocupa linha
    await expect(painel(page).locator(`[data-notificacao="${uuid(2)}"] [data-texto-notificacao]`)).toHaveCount(0);
    await expect(painel(page).locator(`[data-notificacao="${uuid(1)}"] [data-texto-notificacao]`)).toHaveText('Novo app.');
    await ctx.close();
  });

  test('valor × regra (RN-CORE-93, fuso da empresa): hoje, ontem, virada de mês e de ano pelo dia de Manaus, com o navegador em UTC', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, timezoneId: 'UTC' });
    await montar(ctx, { naoLidas: 2 });
    const page = await ctx.newPage();
    await page.clock.setFixedTime(new Date(AGORA));
    await abrirPagina(page, '/bko');
    await abrirSino(page);
    for (const i of ITENS.slice(0, 5)) {
      await expect(painel(page).locator(`[data-notificacao="${i.id}"]`), i.titulo).toContainText(i.esperadoManaus);
    }
    await ctx.close();
  });

  test('valor × regra (fuso da empresa): em São Paulo (UTC−3) o dia já virou, então 01/12 02:00 UTC é "ontem, 23:00" e 01/11 03:00 UTC é "01/11, 00:00"', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, timezoneId: 'America/Manaus' });
    await montar(ctx, { naoLidas: 2, fuso: 'America/Sao_Paulo' });
    const page = await ctx.newPage();
    // 01/12 03:30 UTC = 01/12 00:30 em São Paulo: o dia já virou lá
    await page.clock.setFixedTime(new Date(AGORA));
    await abrirPagina(page, '/bko');
    await abrirSino(page);
    // 01/12 02:00 UTC = 30/11 23:00 em São Paulo = ontem
    await expect(painel(page).locator(`[data-notificacao="${uuid(1)}"]`)).toContainText('ontem, 23:00');
    // 30/11 03:59 UTC = 30/11 00:59 em São Paulo = ontem também (hoje lá é 01/12)
    await expect(painel(page).locator(`[data-notificacao="${uuid(2)}"]`)).toContainText('ontem, 00:59');
    // 01/11 03:00 UTC = 01/11 00:00 em São Paulo (em Manaus seria 31/10)
    await expect(painel(page).locator(`[data-notificacao="${uuid(3)}"]`)).toContainText('01/11, 00:00');
    await ctx.close();
  });

  test('crit. 6: clique fora fecha o painel; Tab não sai do painel aberto', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    await montar(ctx, { naoLidas: 2 });
    const page = await ctx.newPage();
    await abrirPagina(page, '/bko');
    await abrirSino(page);
    // Tab dez vezes: o foco segue dentro do painel
    for (let k = 0; k < 10; k++) {
      await page.keyboard.press('Tab');
      expect(await painel(page).evaluate((p) => p.contains(document.activeElement)), `Tab ${k + 1}`).toBe(true);
    }
    for (let k = 0; k < 3; k++) {
      await page.keyboard.press('Shift+Tab');
      expect(await painel(page).evaluate((p) => p.contains(document.activeElement)), `Shift+Tab ${k + 1}`).toBe(true);
    }
    // clique fora (no meio do conteúdo da página)
    await page.mouse.click(400, 600);
    await expect(painel(page)).toHaveCount(0);
    await expect(sino(page)).toHaveAttribute('aria-expanded', 'false');
    await ctx.close();
  });
});
