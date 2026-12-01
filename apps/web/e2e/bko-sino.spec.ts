/**
 * e2e do sino de notificações do BKO (T-0217; RN-CORE-93 e RN-CORE-94; referência aprovada `?v=fdv-sino` e `?v=fdv-sino-cel`), no
 * `fdv.localhost/bko`, com a sessão posta no navegador e a API do Core respondida pelo `page.route` (`/core/notificacoes/bko`):
 * ponto e `aria-label` com a contagem, abrir (foco entra no painel), Esc (fecha e o foco volta ao sino), abrir um item (marca a
 * leitura), "Marcar todas como lidas" (o ponto apaga), "Ver todas" (a página com "Carregar mais"), a folha de baixo no 390 px e
 * a falha (sem ponto, painel com a falha curta). Prints reais (escala 1) em docs/prints/sino-bko com `E2E_PRINTS=1`.
 */
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';

const USUARIO = { id: '0b6f1a52-5c1e-4c4e-9a43-0000000000a1', name: 'Ana Souza', email: 'ana@uma.com.br', perfil: 'admin', empresa: 'Distribuidora Uma', fuso: 'America/Manaus', codigoEmpresa: 'AM2808' };
const PRINTS = fileURLToPath(new URL('../docs/prints/sino-bko', import.meta.url));
const print = async (page: Page, nome: string) => {
  if (process.env.E2E_PRINTS === '1') await page.screenshot({ animations: 'disabled', path: `${PRINTS}/${nome}.png` });
};

const json = (route: Route, status: number, corpo: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const minutosAtras = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

interface Item {
  id: string;
  tipo: 'lancamento' | 'versao' | 'aviso';
  titulo: string;
  texto: string;
  link: string | null;
  publicado_em: string;
  lida: boolean;
}

/** Os 3 da referência aprovada mais 22 antigos (a página "Ver todas" tem 2 páginas de 20). */
function itensIniciais(): Item[] {
  const base: Item[] = [
    { id: uuid(1), tipo: 'lancamento', titulo: 'Macuxi Campo 1.0.44 disponível', texto: 'Login só com e-mail. Veja as novidades e baixe.', link: '/bko/notificacoes', publicado_em: minutosAtras(30), lida: false },
    { id: uuid(2), tipo: 'versao', titulo: 'Macuxi ERP 0.3.37 no ar', texto: 'Cabeçalho com data e trilha; nomes dos produtos nos itens de preço.', link: null, publicado_em: minutosAtras(90), lida: false },
    { id: uuid(3), tipo: 'aviso', titulo: 'Manutenção programada', texto: 'Terça, 02/12, das 22h às 23h.', link: null, publicado_em: minutosAtras(60 * 22), lida: true },
  ];
  for (let i = 4; i <= 25; i++) base.push({ id: uuid(i), tipo: 'versao', titulo: `Macuxi FDV 1.0.${44 - i} no ar`, texto: '', link: null, publicado_em: minutosAtras(60 * 24 * i), lida: true });
  return base;
}

/** API do BKO: o mínimo do shell e as rotas do sino, com o lido guardado aqui. `falhar` = o sino responde 503. */
async function apiFalsa(ctx: BrowserContext, opcoes: { falhar?: boolean } = {}) {
  const itens = itensIniciais();
  const pedidos = { lida: [] as string[], todas: 0, paginas: 0 };
  await ctx.route('**/api-proxy/**', async (route) => {
    const url = new URL(route.request().url());
    const caminho = url.pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/me/modulos') {
      return json(route, 200, { modulos: [{ id: 'core', versao: '1.0.0', parametros: {} }], versao_licencas: 'v1', calculado_em: new Date().toISOString(), modulos_contratados: ['core'] });
    }
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    // Início do Core atrás do painel (só o Core licenciado: os assuntos da Integração e do Gestor nem são pedidos)
    if (caminho === '/core/inicio-bko') {
      return json(route, 200, {
        agora: new Date().toISOString(),
        fuso: 'America/Manaus',
        saudacao: 'Boa tarde, Ana',
        data_extenso: 'Segunda, 30 de novembro de 2026',
        usuarios_senha_vencida: 0,
        cadastro_incompleto: { quantidade: 0, campo: null },
        carga: null,
        hoje: { vendas: null, pedidos: null, positivacao: null, visitas: { feitas: 0, planejadas: 0, na_rota: 0 } },
      });
    }
    if (caminho.startsWith('/core/notificacoes/bko') && opcoes.falhar) return json(route, 503, { codigo: 'NOTIFICACOES_INDISPONIVEIS', mensagem: 'Fora do ar.' });
    if (caminho === '/core/notificacoes/bko') {
      pedidos.paginas += 1;
      const limite = Number(url.searchParams.get('limite') ?? 20);
      const cursor = url.searchParams.get('cursor');
      const inicio = cursor ? itens.findIndex((i) => `${i.publicado_em}~${i.id}` === cursor) + 1 : 0;
      const pagina = itens.slice(inicio, inicio + limite);
      const ultimo = pagina.at(-1);
      const temMais = inicio + limite < itens.length;
      return json(route, 200, { itens: pagina, nao_lidas: itens.filter((i) => !i.lida).length, proximo_cursor: temMais && ultimo ? `${ultimo.publicado_em}~${ultimo.id}` : null });
    }
    if (caminho === '/core/notificacoes/bko/lidas') {
      pedidos.todas += 1;
      const marcadas = itens.filter((i) => !i.lida).length;
      for (const i of itens) i.lida = true;
      return json(route, 200, { marcadas, nao_lidas: 0 });
    }
    const m = /^\/core\/notificacoes\/bko\/([^/]+)\/lida$/.exec(caminho);
    if (m) {
      const alvo = itens.find((i) => i.id === m[1]);
      if (!alvo) return json(route, 404, { codigo: 'NOTIFICACAO_NAO_ENCONTRADA', mensagem: 'Não encontrada.' });
      alvo.lida = true;
      pedidos.lida.push(alvo.id);
      return json(route, 200, { id: alvo.id, lida: true });
    }
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
  return pedidos;
}

async function comSessao(ctx: BrowserContext) {
  await ctx.addInitScript((u) => {
    if (sessionStorage.getItem('e2e.sessao-posta')) return;
    sessionStorage.setItem('e2e.sessao-posta', '1');
    const texto = JSON.stringify(u);
    localStorage.setItem('macuxi.web.user', texto);
    sessionStorage.setItem('macuxi.web.token', 'acesso-e2e');
    sessionStorage.setItem('macuxi.web.token.usuario', texto);
  }, USUARIO);
}

async function abrirBko(ctx: BrowserContext, caminho = '/bko'): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto(caminho);
  await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 90000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return page;
}

const sino = (page: Page) => page.locator('[data-sino-notificacoes]');
const painel = (page: Page) => page.getByRole('dialog', { name: 'Notificações' });

/** Abre o sino (o 1º clique pode chegar antes da hidratação: repete até o painel abrir). */
async function abrirSino(page: Page) {
  await expect(async () => {
    if (!(await painel(page).isVisible())) await sino(page).click();
    await expect(painel(page)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
}

test.describe('sino do BKO', () => {
  test('1366 px: ponto e contagem, abrir, Esc com foco de volta, abrir item, marcar todas e Ver todas', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
    await comSessao(ctx);
    const pedidos = await apiFalsa(ctx);
    const page = await abrirBko(ctx);

    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações, 2 não lidas');
    await expect(sino(page).locator('[data-ponto-sino]')).toBeVisible();
    await expect(page.getByTestId('cabecalho-bko.sino').locator('[data-sino-notificacoes]')).toHaveCount(1);
    await print(page, 'cabecalho-sino-fechado-1366');

    // abrir: o painel ancora no sino, o foco entra no primeiro botão; sem abas
    await abrirSino(page);
    await expect(painel(page).locator('[data-notificacao]')).toHaveCount(5);
    await expect(painel(page).locator('[data-notificacao]').first()).toBeFocused();
    await expect(painel(page).getByRole('button', { name: 'Ver todas' })).toBeVisible();
    await expect(painel(page).getByRole('button', { name: 'Marcar todas como lidas' })).toBeVisible();
    await expect(painel(page).getByRole('tab')).toHaveCount(0);
    await page.mouse.move(0, 400);
    await print(page, 'painel-aberto-1366');

    // Esc fecha e o foco volta ao sino
    await page.keyboard.press('Escape');
    await expect(painel(page)).toHaveCount(0);
    await expect(sino(page)).toBeFocused();

    // abrir um item sem link: marca a leitura, o painel fica e o ponto do item some
    await abrirSino(page);
    await painel(page).locator(`[data-notificacao="${uuid(2)}"]`).click();
    await expect.poll(() => pedidos.lida).toEqual([uuid(2)]);
    await expect(painel(page).locator(`[data-notificacao="${uuid(2)}"] [data-ponto-item]`)).toHaveCount(0);
    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações, 1 não lida');

    // marcar todas: o ponto do sino apaga e o botão some
    await painel(page).getByRole('button', { name: 'Marcar todas como lidas' }).click();
    await expect.poll(() => pedidos.todas).toBe(1);
    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações');
    await expect(sino(page).locator('[data-ponto-sino]')).toHaveCount(0);
    await expect(painel(page).getByRole('button', { name: 'Marcar todas como lidas' })).toHaveCount(0);

    // Ver todas: a página com o título só, a trilha e "Carregar mais"
    await painel(page).getByRole('button', { name: 'Ver todas' }).click();
    await expect(page).toHaveURL(/\/bko\/notificacoes$/);
    await expect(page.getByTestId('notificacoes.lista').locator('[data-notificacao]')).toHaveCount(20);
    await expect(page.getByTestId('cabecalho-bko.trilha')).toHaveText('Notificações');
    await print(page, 'ver-todas-1366');
    await page.getByTestId('notificacoes.mais').click();
    await expect(page.getByTestId('notificacoes.lista').locator('[data-notificacao]')).toHaveCount(25);
    await expect(page.getByTestId('notificacoes.mais')).toHaveCount(0);
    await ctx.close();
  });

  test('item com link interno: marca a leitura e navega; F5 na página não dá 404', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
    await comSessao(ctx);
    const pedidos = await apiFalsa(ctx);
    const page = await abrirBko(ctx);
    await abrirSino(page);
    await painel(page).locator(`[data-notificacao="${uuid(1)}"]`).click();
    await expect(page).toHaveURL(/\/bko\/notificacoes$/);
    await expect(painel(page)).toHaveCount(0);
    await expect.poll(() => pedidos.lida).toEqual([uuid(1)]);
    await page.reload();
    await expect(page.getByTestId('notificacoes.lista')).toBeVisible({ timeout: 90000 });
    await ctx.close();
  });

  test('390 px: folha de baixo para cima e a página Ver todas', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await comSessao(ctx);
    await apiFalsa(ctx);
    const page = await abrirBko(ctx);
    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações, 2 não lidas');
    await print(page, 'cabecalho-sino-fechado-390');
    await abrirSino(page);
    const caixa = await painel(page).boundingBox();
    expect(caixa && Math.round(caixa.y + caixa.height)).toBe(844);
    expect(caixa?.width).toBe(390);
    await print(page, 'painel-aberto-390');
    await page.keyboard.press('Escape');
    await expect(sino(page)).toBeFocused();
    await page.goto('/bko/notificacoes');
    await expect(page.getByTestId('notificacoes.lista')).toBeVisible({ timeout: 90000 });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await print(page, 'ver-todas-390');
    await ctx.close();
  });

  test('falha da API: sino sem ponto e o painel com a falha curta', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
    await comSessao(ctx);
    await apiFalsa(ctx, { falhar: true });
    const page = await abrirBko(ctx);
    await expect(sino(page)).toHaveAttribute('aria-label', 'Notificações');
    await expect(sino(page).locator('[data-ponto-sino]')).toHaveCount(0);
    await abrirSino(page);
    await expect(painel(page).locator('[data-falha-notificacoes]')).toContainText('Não foi possível carregar as notificações.');
    await page.keyboard.press('Escape');
    await expect(painel(page)).toHaveCount(0);
    await expect(sino(page)).toBeFocused();
    await ctx.close();
  });
});
