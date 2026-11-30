/**
 * e2e da sessão do BKO por inatividade (T-0211; ADR 0079; RN-CORE-82; spec docs/design/v1044-sessao-inatividade.md), no
 * `fdv.localhost/bko`, com relógio falso (`page.clock`) e a API respondida pelo `page.route` (a sessão do login real posta no
 * navegador, como o SDK grava):
 * - o aviso "Sua sessão vai expirar" abre aos 58 min sem uso, com "Continuar"; o "Continuar" chama `POST /auth/continuar` com
 *   `x-macuxi-uso: 1` e o aviso some;
 * - aos 60 min sem uso, o refresh recusa com `SESSAO_INATIVA` e o Entrar mostra "Sua sessão expirou por inatividade." em
 *   atenção, com o e-mail preenchido e o foco na Senha;
 * - no teto, o aviso só tem "Entendi" e o Entrar mostra "Sua sessão chegou ao limite de tempo. Entre novamente.".
 * Prints (escala 1) em `E2E_PRINTS_DIR`, quando definido.
 */
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const USUARIO = { id: '0b6f1a52-5c1e-4c4e-9a43-0000000000a1', name: 'Ana Souza', email: 'ana@uma.com.br', perfil: 'admin', empresa: 'Distribuidora Uma', fuso: 'America/Manaus' };
const MIN = 60_000;
const HORA = 60 * MIN;
/** Início do relógio falso da página (as expirações da API falsa contam daqui; sem `Date`, o navegador usa os instantes como vêm). */
const INICIO = Date.UTC(2026, 10, 30, 13, 0, 0);
const iso = (ms: number) => new Date(INICIO + ms).toISOString();

const json = (route: Route, status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: cabecalhos, body: status === 204 ? '' : JSON.stringify(corpo) });

/** A API falsa: as expirações e o que o refresh responde mudam pelo teste. */
async function apiFalsa(ctx: BrowserContext, exp: { inatividade: number; teto: number }) {
  const estado = { exp, recusa: null as null | 'SESSAO_INATIVA' | 'SESSAO_TETO', continuar: [] as Record<string, string>[] };
  const MENSAGENS = { SESSAO_INATIVA: 'Sua sessão expirou por inatividade.', SESSAO_TETO: 'Sua sessão chegou ao limite de tempo. Entre novamente.' };
  const cabecalhos = () => ({ 'x-macuxi-expira-inatividade': iso(estado.exp.inatividade), 'x-macuxi-expira-teto': iso(estado.exp.teto) });
  await ctx.route('**/api-proxy/**', async (route) => {
    const caminho = new URL(route.request().url()).pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/me/modulos') {
      return json(route, 200, { modulos: [{ id: 'core', versao: '1.0.0', parametros: {} }], versao_licencas: 'v1', calculado_em: iso(0), modulos_contratados: ['core'] }, cabecalhos());
    }
    if (caminho === '/auth/refresh') {
      if (estado.recusa) return json(route, 401, { codigo: estado.recusa, mensagem: MENSAGENS[estado.recusa] });
      return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900, expira_inatividade_em: iso(estado.exp.inatividade), expira_teto_em: iso(estado.exp.teto) });
    }
    if (caminho === '/auth/continuar') {
      estado.continuar.push(route.request().headers());
      estado.exp = { ...estado.exp, inatividade: estado.exp.inatividade + 60 * MIN };
      return json(route, 200, { expira_inatividade_em: iso(estado.exp.inatividade), expira_teto_em: iso(estado.exp.teto) });
    }
    if (caminho === '/auth/logout') return json(route, 204, null);
    // o Início do Core, sem pendências (só para a tela de fundo dos prints)
    if (caminho === '/core/inicio-bko') {
      const hoje = { vendas: null, pedidos: null, positivacao: null, visitas: { feitas: 0, planejadas: 0, na_rota: 0 } };
      return json(route, 200, { agora: iso(0), fuso: USUARIO.fuso, saudacao: 'Bom dia, Ana', data_extenso: 'segunda-feira, 30 de novembro', usuarios_senha_vencida: 0, cadastro_incompleto: { quantidade: 0, campo: null }, carga: null, hoje }, cabecalhos());
    }
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' }, cabecalhos());
  });
  return estado;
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

async function abrirBko(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage();
  await page.clock.install({ time: INICIO });
  await page.goto('/bko');
  await expect(page.getByTestId('menu-usuario.botao').first()).toBeVisible({ timeout: 90000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return page;
}

const print = async (page: Page, nome: string) => {
  if (process.env.E2E_PRINTS_DIR) await page.screenshot({ animations: 'disabled', path: `${process.env.E2E_PRINTS_DIR}/${nome}.png` });
};

for (const largura of [1366, 390]) {
  test(`${largura} px: aviso aos 58 min, "Continuar" renova; aos 60 min volta ao Entrar com o texto da inatividade`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 640 ? 800 : 844 }, deviceScaleFactor: 1 });
    const api = await apiFalsa(ctx, { inatividade: 60 * MIN, teto: 12 * HORA });
    await comSessao(ctx);
    const page = await abrirBko(ctx);

    await page.clock.fastForward(57 * MIN + 50_000);
    await expect(page.getByTestId('aviso-sessao')).toHaveCount(0);
    await page.clock.fastForward(10_000);
    const aviso = page.getByRole('alertdialog', { name: 'Sua sessão vai expirar' });
    await expect(aviso).toBeVisible();
    await expect(page.getByTestId('aviso-sessao.texto')).toHaveText(/^Ela termina em [12]:\d{2} por falta de uso\.$/);
    await expect(page.getByTestId('aviso-sessao.fechar')).toHaveCount(0);
    await expect(page.getByTestId('aviso-sessao.continuar')).toBeFocused();
    await print(page, `bko-aviso-inatividade-${largura}`);

    await page.getByTestId('aviso-sessao.continuar').click();
    await expect(aviso).toHaveCount(0);
    expect(api.continuar).toHaveLength(1);
    expect(api.continuar[0]?.['x-macuxi-uso']).toBe('1');
    expect(api.continuar[0]?.authorization).toBe('Bearer acesso-e2e');

    // sem uso até o fim do prazo novo (a API falsa deu mais 60 min, até os 120): o refresh recusa e a tela volta ao Entrar
    await page.clock.fastForward(60 * MIN);
    await expect(aviso).toBeVisible();
    api.recusa = 'SESSAO_INATIVA';
    await page.clock.fastForward(2 * MIN + 1_000);
    await expect(page.getByTestId('login.aviso')).toHaveText('Sua sessão expirou por inatividade.', { timeout: 30000 });
    await expect(page.getByTestId('login.aviso').getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('aviso-sessao')).toHaveCount(0);
    await expect(page.getByTestId('login.email')).toHaveValue('ana@uma.com.br');
    await expect(page.locator('#login-senha')).toBeFocused();
    await print(page, `bko-entrar-inatividade-${largura}`);

    // o aviso não volta no F5
    await page.reload();
    await expect(page.getByTestId('login.tela')).toBeVisible({ timeout: 60000 });
    await expect(page.getByTestId('login.aviso')).toHaveCount(0);
    await ctx.close();
  });
}

test('1366 px: teto de 12 h, aviso só com "Entendi" e volta ao Entrar com o texto do teto', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: 1 });
  // como se a sessão tivesse 11 h 50, com uso recente: o teto (aos 10 min) vem antes da inatividade (aos 50 min)
  const api = await apiFalsa(ctx, { inatividade: 50 * MIN, teto: 10 * MIN });
  await comSessao(ctx);
  const page = await abrirBko(ctx);

  await page.clock.fastForward(8 * MIN);
  const aviso = page.getByRole('alertdialog', { name: 'Sua sessão vai expirar' });
  await expect(aviso).toBeVisible();
  await expect(page.getByTestId('aviso-sessao.texto')).toHaveText(/pelo limite de tempo\. Salve o que estiver fazendo\.$/);
  await expect(page.getByTestId('aviso-sessao.continuar')).toHaveCount(0);
  await print(page, 'bko-aviso-teto-1366');
  await page.getByTestId('aviso-sessao.fechar').click();
  await expect(aviso).toHaveCount(0);

  api.recusa = 'SESSAO_TETO';
  await page.clock.fastForward(2 * MIN + 1_000);
  await expect(page.getByTestId('login.aviso')).toHaveText('Sua sessão chegou ao limite de tempo. Entre novamente.', { timeout: 30000 });
  expect(api.continuar).toHaveLength(0);
  await print(page, 'bko-entrar-teto-1366');
  await ctx.close();
});
