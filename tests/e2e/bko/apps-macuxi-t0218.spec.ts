/**
 * T-0218 e T-0219 (RN-CORE-67; desenhos docs/desenho/T-0218.md §3 e §5 e docs/desenho/T-0219.md §5) — página oficial "Apps Macuxi"
 * do BKO (`/apps`) com o LINK FIXO de cada app (T-0219, ADR 0086), com a API SIMULADA por `page.route` (sem banco nem demo).
 * Matrizes: docs/testes/T-0218.md e docs/testes/T-0219.md.
 *  - AP-01 critério 1: sem sessão, `/apps` vai ao login;
 *  - AP-02 T-0219 critério 6: o admin vê, por app, o link fixo (`<api>/v1/apps/baixar/<app>`), "Copiar link" (a área de
 *          transferência recebe o link) e o QR do mesmo link; sem "Gerar link", janela, validade, tamanho nem SHA-256; nenhuma
 *          chamada a rota de link (`/apps/download`, `/apps/baixar`): a página só mostra o que veio em `GET /core/apps/novidades`;
 *  - AP-03 critério 3: sem licença, o app mostra o motivo visível e não mostra link nem QR;
 *  - AP-04 critério 4 (T-0219 critério 6): quem não administra vê destaque, "O que mudou" e "Versões anteriores", e "Peça o link a
 *          quem administra a empresa" uma vez; nenhum link nem QR no DOM;
 *  - AP-05 critério 5: "O que mudou na <versão>" e "Versões anteriores" vêm da resposta (do arquivo); versão sem notas não quebra;
 *  - AP-06 critério 9 (T-0219 critério 9): 1366 e 390 px sem rolagem horizontal; "Copiar link" com 44 px no celular; prints em
 *          `E2E_PRINT_DIR` (t0219-*.png);
 *  - AP-07 critério 8: Início do BKO com "Apps Macuxi · versão X disponível" e "Ver e baixar" (→ `/apps`); 390 px sem rolagem horizontal;
 *  - AP-08 T-0219 critério 8: admin do tenant A e admin do tenant B (fuso e empresa diferentes) veem o MESMO link e o MESMO QR.
 * O QR é conferido pela matriz desenhada (`path d` do SVG) contra `caminhoDoQr(matrizDoQr(link))` do kit: a leitura com câmera
 * fica no roteiro manual (docs/testes/T-0219.md).
 * Seletores pelos testIDs da página (`apps-macuxi.*`, `modules/core/web/components/apps-macuxi/`) e do Início (desenho §5).
 *
 * Pré-requisito: o BKO no ar (`pnpm --filter web dev`, porta 3000). Rodar:
 *   MACUXI_PW_CANAL= pnpm exec playwright test tests/e2e/bko/apps-macuxi-t0218.spec.ts --trace off
 */
import { expect, test, type Page } from '@playwright/test';
import { caminhoDoQr, matrizDoQr } from '../../../packages/ui/src/web/qr-codigo';

const MODULOS = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'integracao'];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRINTS = process.env.E2E_PRINT_DIR;

type Motivo = null | 'SEM_PERMISSAO' | 'APP_SEM_LICENCA' | 'APP_SEM_PACOTE';
interface Cenario {
  perfil?: 'admin' | 'gerente';
  fuso?: string;
  motivos?: { campo: Motivo; gestao: Motivo };
  /** Empresa e e-mail do admin (AP-08: dois tenants). */
  empresa?: string;
  email?: string;
  /** Lista de versões da resposta (padrão: 1.0.44 vigente nos dois, 1.0.43 anterior). */
  versoes?: unknown[];
  versaoVigente?: string;
}

const V44 = {
  versao: '1.0.44',
  data: '2026-11-30',
  apps: ['campo', 'gestao'],
  destaque: { titulo: 'Entrar só com e-mail', texto: 'A tela de entrar não pede mais o código da empresa.' },
  novidades: ['Entrar só com e-mail e senha.', 'Copiar a chave com um toque.'],
  correcoes: ['A sessão que expira avisa e leva você para entrar de novo.'],
  vigente_em: ['campo', 'gestao'],
};
const V43 = {
  versao: '1.0.43',
  data: '2026-11-28',
  apps: ['campo', 'gestao'],
  novidades: ['Vendas do mês mostra a base usada no cálculo.'],
  correcoes: [],
  vigente_em: [],
};

/** T-0219: link fixo de cada app, como a API monta (`linkFixoDoApp`, igual para todos os clientes). */
const LINK = { campo: 'https://api.macuxifdv.com.br/v1/apps/baixar/campo', gestao: 'https://api.macuxifdv.com.br/v1/apps/baixar/gestao' } as const;

interface Registro {
  /** Chamadas a qualquer rota de link de app (T-0219: a página não gera nem pede link). */
  chamadasLink: string[];
}

async function abrir(page: Page, c: Cenario = {}, caminho = '/apps', largura = 1366, altura = 900): Promise<Registro> {
  await page.setViewportSize({ width: largura, height: altura });
  const perfil = c.perfil ?? 'admin';
  const usuario = { id: id(1), name: 'Teste', email: c.email ?? `${perfil}@exemplo.invalid`, perfil, empresa: c.empresa ?? 'Empresa Fictícia', fuso: c.fuso ?? 'America/Manaus' };
  await page.addInitScript((u) => {
    const j = JSON.stringify(u);
    localStorage.setItem('macuxi.web.user', j);
    sessionStorage.setItem('macuxi.web.token', 'token-ficticio');
    sessionStorage.setItem('macuxi.web.token.usuario', j);
  }, usuario);
  const reg: Registro = { chamadasLink: [] };
  const motivos = c.motivos ?? (perfil === 'admin' ? { campo: null, gestao: null } : { campo: 'SEM_PERMISSAO', gestao: 'SEM_PERMISSAO' });
  const vigente = c.versaoVigente ?? '1.0.44';
  await page.route('**/api-proxy/**', async (r) => {
    const req = r.request();
    const p = new URL(req.url()).pathname.replace(/^\/api-proxy(\/v1)?/, '');
    if (/\/apps\/(download|baixar)/.test(p)) reg.chamadasLink.push(`${req.method()} ${p}`);
    const json = (status: number, corpo: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
    if (p === '/auth/refresh') return json(200, { access_token: 'token-ficticio', token_type: 'Bearer', expires_in: 900 });
    if (p === '/me/modulos')
      return json(200, { modulos: MODULOS.map((m) => ({ id: m, versao: '1.0.0', parametros: {} })), versao_licencas: 'e2e', calculado_em: '2026-11-30T12:00:00.000Z', modulos_contratados: MODULOS });
    if (p === '/core/inicio-bko')
      return json(200, {
        agora: '2026-11-30T14:00:00.000Z',
        fuso: c.fuso ?? 'America/Manaus',
        saudacao: 'Bom dia',
        data_extenso: 'segunda-feira, 30 de novembro',
        usuarios_senha_vencida: 0,
        cadastro_incompleto: { quantidade: 0, campo: null },
        carga: null,
        hoje: { vendas: null, pedidos: null, positivacao: null, visitas: { feitas: 0, planejadas: 0, na_rota: 0 } },
      });
    if (p === '/core/apps/novidades')
      return json(200, {
        apps: (['campo', 'gestao'] as const).map((variante) => ({
          variante,
          versao: motivos[variante] === 'APP_SEM_PACOTE' ? null : vigente,
          publicada_em: motivos[variante] === 'APP_SEM_PACOTE' ? null : '2026-11-30T20:00:00.000Z',
          motivo: motivos[variante],
          link: motivos[variante] === null ? LINK[variante] : null,
        })),
        versoes: c.versoes ?? [V44, V43],
      });
    return json(404, { codigo: 'NAO_SIMULADO', mensagem: 'Não simulado no e2e.' });
  });
  await page.goto(caminho);
  return reg;
}

const copiar = (page: Page, v: 'campo' | 'gestao') => page.getByTestId(`apps-macuxi.${v}.copiar`);
const linkDe = (page: Page, v: 'campo' | 'gestao') => page.getByTestId(`apps-macuxi.${v}.link`);
const botoesCopiar = (page: Page) => page.locator('[data-testid^="apps-macuxi."][data-testid$=".copiar"]');
/** O QR de um app (SVG `role=img`) dentro do cartão. */
const qrDe = (page: Page, v: 'campo' | 'gestao') => page.getByTestId(`apps-macuxi.app.${v}`).getByRole('img', { name: /^QR code do link do / });

/** Nada do fluxo antigo de gerar link (T-0218) nem dado do arquivo assinado na página. */
async function semFluxoAntigo(page: Page) {
  await expect(page.locator('[data-testid$=".gerar"]')).toHaveCount(0);
  await expect(page.getByTestId('apps-macuxi.janela')).toHaveCount(0);
  await expect(page.getByText(/Gerar link/i)).toHaveCount(0);
  const texto = (await page.getByTestId('apps-macuxi').innerText()).toLowerCase();
  for (const proibido of ['vale até', 'validade', 'sha-256', 'sha256', ' mb', '.apk', 'x-amz']) expect(texto, proibido).not.toContain(proibido);
}

async function semRolagemHorizontal(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, 'rolagem horizontal').toBeLessThanOrEqual(cw);
}
async function print(page: Page, nome: string) {
  if (PRINTS) await page.screenshot({ path: `${PRINTS}/t0219-${nome}.png`, fullPage: true });
}

test.describe('T-0218/T-0219 — página Apps Macuxi (/apps) com o link fixo', () => {
  test.use({ deviceScaleFactor: 2, timezoneId: 'UTC', permissions: ['clipboard-read', 'clipboard-write'] });

  test('AP-01 critério 1: sem sessão, /apps vai ao login', async ({ page }) => {
    await page.route('**/api-proxy/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ codigo: 'NAO_AUTENTICADO', mensagem: 'Entre.' }) }));
    await page.goto('/apps');
    await expect(page).toHaveURL(/\/login(\?next=%2Fapps)?/, { timeout: 60_000 });
  });

  test('AP-02 T-0219 critério 6: admin vê o link fixo de cada app, Copiar link copia o link e o QR é do mesmo link; sem gerar link nem validade', async ({ page }) => {
    const reg = await abrir(page);
    await expect(botoesCopiar(page)).toHaveCount(2, { timeout: 60_000 });
    for (const v of ['campo', 'gestao'] as const) {
      // valor × regra (RN-CORE-67, ADR 0086): o texto é exatamente o link fixo da variante, sem token, tenant nem validade
      await expect(linkDe(page, v)).toHaveText(LINK[v]);
      await expect(copiar(page, v)).toHaveText('Copiar link');
      await copiar(page, v).click();
      await expect(page.getByText('Link copiado.').first()).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText()), `área de transferência ${v}`).toBe(LINK[v]);
      const qr = qrDe(page, v);
      await expect(qr).toBeVisible();
      expect(await qr.locator('path').getAttribute('d'), `QR ${v}`).toBe(caminhoDoQr(matrizDoQr(LINK[v])!));
    }
    await semFluxoAntigo(page);
    await page.waitForTimeout(500);
    expect(reg.chamadasLink).toEqual([]);
    await print(page, 'admin-1366');
  });

  test('AP-03 critério 3: sem licença do Gestor, o Gestão mostra o motivo, sem link nem QR; o Campo segue com o link', async ({ page }) => {
    const reg = await abrir(page, { motivos: { campo: null, gestao: 'APP_SEM_LICENCA' } });
    await expect(linkDe(page, 'campo')).toHaveText(LINK.campo, { timeout: 60_000 });
    await expect(page.getByTestId('apps-macuxi.app.gestao.motivo')).toBeVisible();
    await expect(page.getByTestId('apps-macuxi.app.gestao.motivo')).toContainText('licença');
    await expect(page.getByTestId('apps-macuxi.app.campo.motivo')).toHaveCount(0);
    await expect(linkDe(page, 'gestao')).toHaveCount(0);
    await expect(copiar(page, 'gestao')).toHaveCount(0);
    await expect(qrDe(page, 'gestao')).toHaveCount(0);
    expect(await page.content()).not.toContain(LINK.gestao);
    expect(reg.chamadasLink).toEqual([]);
    await print(page, 'sem-licenca-1366');
  });

  test('AP-04 critério 4 (T-0219 critério 6): quem não administra vê destaque, o que mudou e versões anteriores, e "Peça o link" uma vez; sem link nem QR', async ({ page }) => {
    const reg = await abrir(page, { perfil: 'gerente' });
    await expect(page.getByTestId('apps-macuxi.destaque')).toContainText('Entrar só com e-mail', { timeout: 60_000 });
    await expect(page.getByTestId('apps-macuxi.destaque')).toContainText('Novo · 1.0.44 · 30/11/2026');
    await expect(page.getByText('O que mudou na 1.0.44', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('apps-macuxi.mudou')).toContainText('Entrar só com e-mail e senha.');
    await expect(page.getByTestId('apps-macuxi.anteriores')).toContainText('1.0.43');
    await expect(page.getByText('Peça o link a quem administra a empresa')).toHaveCount(1);
    await expect(page.getByTestId('apps-macuxi.sem-permissao')).toHaveText('Peça o link a quem administra a empresa');
    await expect(botoesCopiar(page)).toHaveCount(0);
    await expect(page.getByRole('img', { name: /^QR code/ })).toHaveCount(0);
    const html = await page.content();
    for (const v of ['campo', 'gestao'] as const) expect(html, v).not.toContain(LINK[v]);
    expect(html).not.toContain('/v1/apps/baixar');
    await semFluxoAntigo(page);
    expect(reg.chamadasLink).toEqual([]);
    await print(page, 'nao-admin-1366');
    await page.setViewportSize({ width: 390, height: 844 });
    await semRolagemHorizontal(page);
    await print(page, 'nao-admin-390');
  });

  test('AP-05 critério 5: "O que mudou" e "Versões anteriores" vêm da resposta; versão anterior abre as notas; vigente sem notas não quebra', async ({ page }) => {
    await abrir(page);
    const mudou = page.getByTestId('apps-macuxi.mudou');
    await expect(mudou).toContainText('Entrar só com e-mail e senha.', { timeout: 60_000 });
    await expect(mudou).toContainText('Copiar a chave com um toque.');
    await expect(mudou).toContainText('A sessão que expira avisa e leva você para entrar de novo.');
    // a vigente não se repete em "Versões anteriores"; a anterior só abre as notas (sem link nela: versões anteriores não têm link)
    await expect(page.getByTestId('apps-macuxi.anterior.1.0.44')).toHaveCount(0);
    const anterior = page.getByTestId('apps-macuxi.anterior.1.0.43');
    await expect(anterior).toContainText('28/11');
    await anterior.click();
    const notas = page.getByRole('dialog').filter({ has: page.getByTestId('apps-macuxi.versao') });
    await expect(notas).toBeVisible();
    await expect(notas).toContainText('O que mudou na 1.0.43');
    await expect(notas).toContainText('Vendas do mês mostra a base usada no cálculo.');
    await expect(notas.getByText('Correções')).toHaveCount(0);
    await expect(notas.locator('[data-testid$=".gerar"], [data-testid$=".copiar"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(notas).toBeHidden();
    await expect(anterior).toBeFocused();
  });

  test('AP-05 vigente sem entrada no arquivo: a página mostra a versão sem notas e o link', async ({ page }) => {
    await abrir(page, { versaoVigente: '1.0.45', versoes: [] });
    await expect(botoesCopiar(page)).toHaveCount(2, { timeout: 60_000 });
    await expect(page.getByTestId('apps-macuxi.app.campo')).toContainText('versão 1.0.45');
    await expect(page.getByTestId('apps-macuxi.mudou')).toHaveCount(0);
    await expect(page.getByTestId('apps-macuxi.destaque')).toContainText('Apps Macuxi');
  });

  // Valor × rótulo (desenho §3.2: destaque e "O que mudou" são da MAIOR VIGENTE). Vigente 1.0.45 sem entrada no arquivo e a 1.0.44
  // no arquivo (como a API real devolve: entradas ≤ vigente, a 1.0.44 com `vigente_em: []`): o destaque diz "Novo · 1.0.45" sem data,
  // não há "O que mudou" e a 1.0.44 e a 1.0.43 ficam em "Versões anteriores" (D1, corrigido pelo modulo-core em b3ae9fa0).
  test('AP-05 valor × rótulo (D1): vigente 1.0.45 sem entrada no arquivo vira "Novo · 1.0.45"; a 1.0.44 e a 1.0.43 ficam em Versões anteriores', async ({ page }) => {
    await abrir(page, { versaoVigente: '1.0.45', versoes: [{ ...V44, vigente_em: [] }, V43] });
    await expect(page.getByTestId('apps-macuxi.app.campo')).toContainText('versão 1.0.45', { timeout: 60_000 });
    const destaque = page.getByTestId('apps-macuxi.destaque');
    await expect(destaque).toContainText('Novo · 1.0.45');
    await expect(destaque).not.toContainText('1.0.44');
    await expect(destaque).not.toContainText('Entrar só com e-mail');
    await expect(page.getByTestId('apps-macuxi.mudou')).toHaveCount(0);
    await expect(page.getByText(/O que mudou na/)).toHaveCount(0);
    await expect(page.getByTestId('apps-macuxi.anterior.1.0.44')).toBeVisible();
    await expect(page.getByTestId('apps-macuxi.anterior.1.0.43')).toBeVisible();
    await print(page, 'd1-vigente-sem-entrada-1366');
  });

  test('AP-06 critério 9 (T-0219 critério 9): 1366 e 390 px sem rolagem horizontal; Copiar link com 44 px no celular; link e QR visíveis', async ({ page }) => {
    await abrir(page);
    await expect(botoesCopiar(page)).toHaveCount(2, { timeout: 60_000 });
    await semRolagemHorizontal(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await semRolagemHorizontal(page);
    for (const v of ['campo', 'gestao'] as const) {
      const b = await copiar(page, v).boundingBox();
      expect(b?.height ?? 0, `altura do Copiar link ${v}`).toBeGreaterThanOrEqual(44);
      await expect(linkDe(page, v)).toHaveText(LINK[v]);
      const caixa = await linkDe(page, v).boundingBox();
      expect((caixa?.x ?? 0) + (caixa?.width ?? 0), `link ${v} dentro da tela`).toBeLessThanOrEqual(390);
      await expect(qrDe(page, v)).toBeVisible();
    }
    await print(page, 'admin-390');
  });

  test('AP-07 critério 8: Início do BKO com "Apps Macuxi · versão X disponível" e "Ver e baixar" (→ /apps)', async ({ page }) => {
    await abrir(page, {}, '/');
    const linha = page.getByTestId('inicio-bko.apps');
    await expect(linha).toBeVisible({ timeout: 60_000 });
    await expect(linha).toContainText('Apps Macuxi');
    await expect(linha).toContainText('Apps Macuxi · versão 1.0.44 disponível');
    await expect(linha.locator('img')).toHaveCount(2);
    // logo depois de "Precisa de você"
    const precisa = await page.getByText('Precisa de você', { exact: true }).first().boundingBox();
    const caixa = await linha.boundingBox();
    expect(precisa && caixa && caixa.y > precisa.y).toBe(true);
    await print(page, 'inicio-1366');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(linha).toBeVisible();
    await semRolagemHorizontal(page);
    await print(page, 'inicio-390');
    await page.getByTestId('inicio-bko.apps.ver').click();
    await expect(page).toHaveURL(/\/apps$/);
  });

  test('AP-08 T-0219 critério 8: admin do tenant A e admin do tenant B veem o mesmo link e o mesmo QR', async ({ browser }) => {
    const vistos: Record<string, { link: string; qr: string | null }[]> = {};
    for (const t of [
      { nome: 'A', empresa: 'Empresa Fictícia Alfa', email: 'admin@alfa.invalid', fuso: 'America/Manaus' },
      { nome: 'B', empresa: 'Empresa Fictícia Beta', email: 'admin@beta.invalid', fuso: 'America/Sao_Paulo' },
    ]) {
      const ctx = await browser.newContext({ deviceScaleFactor: 2, timezoneId: 'UTC', permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await ctx.newPage();
      await abrir(page, { empresa: t.empresa, email: t.email, fuso: t.fuso });
      await expect(botoesCopiar(page)).toHaveCount(2, { timeout: 60_000 });
      vistos[t.nome] = [];
      for (const v of ['campo', 'gestao'] as const) {
        const link = (await linkDe(page, v).innerText()).trim();
        expect(link, `${t.nome} ${v}`).toBe(LINK[v]);
        for (const proibido of [t.empresa, t.email]) expect(link).not.toContain(proibido);
        vistos[t.nome]!.push({ link, qr: await qrDe(page, v).locator('path').getAttribute('d') });
      }
      await print(page, `tenant-${t.nome}-1366`);
      await ctx.close();
    }
    expect(vistos.A).toEqual(vistos.B);
  });
});
