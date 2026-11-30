/**
 * T-0218 (RN-CORE-67; desenho docs/desenho/T-0218.md §3 e §5) — página oficial "Apps Macuxi" do BKO (`/apps`) e o link temporário,
 * com a API SIMULADA por `page.route` (sem banco nem demo). Matriz: docs/testes/T-0218.md.
 *  - AP-01 critério 1: sem sessão, `/apps` vai ao login;
 *  - AP-02 critério 2: admin licenciado gera o link do Campo e do Gestão; a janela mostra "Baixar <arquivo>" (href = URL), o QR code,
 *          "Copiar link" e "O link vale até DD/MM às HH:MM" no fuso do TENANT (navegador em UTC; Manaus e São Paulo, com virada de
 *          dia e de mês em UTC); Esc e "Fechar" devolvem o foco ao botão; cada clique gera outro link (nada guardado), com exatamente 1 POST;
 *  - AP-03 critério 3: sem licença, o botão do app fica desativado com o motivo visível, sem chamar o POST;
 *  - AP-04 critério 4: quem não administra vê destaque, "O que mudou" e "Versões anteriores", e "Peça o link a quem administra a
 *          empresa" uma vez; nenhum botão de gerar link;
 *  - AP-05 critério 5: "O que mudou na <versão>" e "Versões anteriores" vêm da resposta (do arquivo); versão sem notas não quebra;
 *  - AP-06 critério 9: 1366 e 390 px sem rolagem horizontal; botão com 44 px no celular; prints em `E2E_PRINT_DIR`;
 *  - AP-07 critério 8: Início do BKO com "Apps Macuxi · versão X disponível" e "Ver e baixar" (→ `/apps`); 390 px sem rolagem horizontal.
 * Seletores pelos testIDs da página (`apps-macuxi.*`, `modules/core/web/components/apps-macuxi/`) e do Início (desenho §5).
 *
 * Pré-requisito: o BKO no ar (`pnpm --filter web dev`, porta 3000). Rodar:
 *   MACUXI_PW_CANAL= pnpm exec playwright test tests/e2e/bko/apps-macuxi-t0218.spec.ts --trace off
 * Em `next dev` o Next abre o próprio `role=dialog`: a janela do link é achada pelo nome acessível.
 */
import { expect, test, type Page } from '@playwright/test';

const MODULOS = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'integracao'];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRINTS = process.env.E2E_PRINT_DIR;

type Motivo = null | 'SEM_PERMISSAO' | 'APP_SEM_LICENCA' | 'APP_SEM_PACOTE';
interface Cenario {
  perfil?: 'admin' | 'gerente';
  fuso?: string;
  motivos?: { campo: Motivo; gestao: Motivo };
  /** Validade devolvida pelo POST (ISO UTC). */
  expira?: string;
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

interface Registro {
  posts: { variante: string }[];
}

async function abrir(page: Page, c: Cenario = {}, caminho = '/apps', largura = 1366, altura = 900): Promise<Registro> {
  await page.setViewportSize({ width: largura, height: altura });
  const perfil = c.perfil ?? 'admin';
  const usuario = { id: id(1), name: 'Teste', email: `${perfil}@exemplo.invalid`, perfil, empresa: 'Empresa Fictícia', fuso: c.fuso ?? 'America/Manaus' };
  await page.addInitScript((u) => {
    const j = JSON.stringify(u);
    localStorage.setItem('macuxi.web.user', j);
    sessionStorage.setItem('macuxi.web.token', 'token-ficticio');
    sessionStorage.setItem('macuxi.web.token.usuario', j);
  }, usuario);
  const reg: Registro = { posts: [] };
  const motivos = c.motivos ?? (perfil === 'admin' ? { campo: null, gestao: null } : { campo: 'SEM_PERMISSAO', gestao: 'SEM_PERMISSAO' });
  const vigente = c.versaoVigente ?? '1.0.44';
  let n = 0;
  await page.route('**/api-proxy/**', async (r) => {
    const req = r.request();
    const p = new URL(req.url()).pathname.replace(/^\/api-proxy(\/v1)?/, '');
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
          baixavel: motivos[variante] === null,
          motivo: motivos[variante],
        })),
        versoes: c.versoes ?? [V44, V43],
      });
    if (p === '/core/apps/download' && req.method() === 'POST') {
      const { variante } = req.postDataJSON() as { variante: 'campo' | 'gestao' };
      reg.posts.push({ variante });
      if (motivos[variante] !== null) return json(403, { codigo: motivos[variante] ?? 'SEM_PERMISSAO', mensagem: 'Sem acesso.' });
      const nome = variante === 'campo' ? 'Campo' : 'Gestao';
      n += 1;
      return json(200, {
        variante,
        url: `https://pacotes.exemplo.invalid/pacotes/${variante}/${nome}-Oficial-v${vigente}.apk?X-Amz-Signature=${String(n).padStart(64, '0')}`,
        expira_em: c.expira ?? '2026-12-01T23:30:00.000Z',
        versao: vigente,
        arquivo: `${nome}-Oficial-v${vigente}.apk`,
        tamanho_bytes: 52_428_800,
        sha256: 'a'.repeat(64),
      });
    }
    return json(404, { codigo: 'NAO_SIMULADO', mensagem: 'Não simulado no e2e.' });
  });
  await page.goto(caminho);
  return reg;
}

const botoesGerar = (page: Page) => page.locator('[data-testid^="apps-macuxi.app."][data-testid$=".gerar"]');
const gerar = (page: Page, v: 'campo' | 'gestao') => page.getByTestId(`apps-macuxi.app.${v}.gerar`);
/** A janela do link (o `role=dialog` do Next em `next dev` fica de fora: filtra pelo conteúdo da página). */
const janela = (page: Page, arquivo: string) => page.getByRole('dialog').filter({ has: page.getByTestId('apps-macuxi.janela') }).filter({ hasText: `Baixar ${arquivo}` });

async function semRolagemHorizontal(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, 'rolagem horizontal').toBeLessThanOrEqual(cw);
}
async function print(page: Page, nome: string) {
  if (PRINTS) await page.screenshot({ path: `${PRINTS}/t0218-${nome}.png`, fullPage: true });
}

test.describe('T-0218 — página Apps Macuxi (/apps)', () => {
  test.use({ deviceScaleFactor: 2, timezoneId: 'UTC' });

  test('AP-01 critério 1: sem sessão, /apps vai ao login', async ({ page }) => {
    await page.route('**/api-proxy/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ codigo: 'NAO_AUTENTICADO', mensagem: 'Entre.' }) }));
    await page.goto('/apps');
    await expect(page).toHaveURL(/\/login(\?next=%2Fapps)?/, { timeout: 60_000 });
  });

  test('AP-02 critério 2: admin gera o link do Campo e do Gestão; janela com link, QR, Copiar e validade no fuso; Esc e Fechar devolvem o foco; 1 POST por clique', async ({ page }) => {
    // 23:30 UTC de 01/12 = 19:30 de 01/12 em Manaus (UTC−4)
    const reg = await abrir(page, { expira: '2026-12-01T23:30:00.000Z' });
    await expect(botoesGerar(page)).toHaveCount(2, { timeout: 60_000 });
    for (const [variante, arquivo, fechar] of [
      ['campo', 'Campo-Oficial-v1.0.44.apk', 'esc'],
      ['gestao', 'Gestao-Oficial-v1.0.44.apk', 'botao'],
    ] as const) {
      const botao = gerar(page, variante);
      await botao.click();
      const j = janela(page, arquivo);
      await expect(j).toBeVisible({ timeout: 30_000 });
      const baixar = j.getByTestId('apps-macuxi.janela.baixar');
      await expect(baixar).toHaveText(new RegExp(`Baixar ${arquivo.replace(/\./g, '\\.')}`));
      await expect(baixar).toHaveAttribute('href', new RegExp(`^https://pacotes\\.exemplo\\.invalid/pacotes/${variante}/`));
      await expect(j.getByLabel('QR code do link de download')).toBeVisible();
      await expect(j.getByRole('button', { name: 'Copiar link' })).toBeVisible();
      await expect(j.getByTestId('apps-macuxi.janela.validade')).toHaveText('O link vale até 01/12 às 19:30');
      await print(page, `janela-${variante}-1366`);
      if (fechar === 'esc') await page.keyboard.press('Escape');
      else await j.getByTestId('apps-macuxi.janela.fechar').click();
      await expect(j).toBeHidden();
      await expect(botao).toBeFocused();
    }
    // um clique = 1 POST (a geração fica no handler do clique, não num efeito: vale também no modo estrito do `next dev`)
    expect(reg.posts).toEqual([{ variante: 'campo' }, { variante: 'gestao' }]);
    // cada clique gera outro link (o link nunca é guardado), de novo com 1 POST
    await gerar(page, 'campo').click();
    await expect(janela(page, 'Campo-Oficial-v1.0.44.apk')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => reg.posts.length).toBe(3);
    await page.waitForTimeout(500);
    expect(reg.posts).toEqual([{ variante: 'campo' }, { variante: 'gestao' }, { variante: 'campo' }]);
  });

  for (const caso of [
    // 02:10 UTC de 01/12 = 22:10 de 30/11 em Manaus e 23:10 de 30/11 em São Paulo: virada de dia e de mês em UTC
    { fuso: 'America/Manaus', expira: '2026-12-01T02:10:00.000Z', texto: '30/11 às 22:10' },
    { fuso: 'America/Sao_Paulo', expira: '2026-12-01T02:10:00.000Z', texto: '30/11 às 23:10' },
  ]) {
    test(`AP-02 valor × regra (${caso.fuso}): validade no fuso do tenant, navegador em UTC, virada de mês`, async ({ page }) => {
      await abrir(page, { fuso: caso.fuso, expira: caso.expira });
      await gerar(page, 'campo').click({ timeout: 60_000 });
      await expect(janela(page, 'Campo-Oficial-v1.0.44.apk').getByTestId('apps-macuxi.janela.validade')).toHaveText(`O link vale até ${caso.texto}`, { timeout: 30_000 });
    });
  }

  test('AP-03 critério 3: sem licença do Gestor, o botão do Gestão fica desativado com o motivo visível e não chama a API', async ({ page }) => {
    const reg = await abrir(page, { motivos: { campo: null, gestao: 'APP_SEM_LICENCA' } });
    await expect(botoesGerar(page)).toHaveCount(2, { timeout: 60_000 });
    await expect(gerar(page, 'campo')).toBeEnabled();
    await expect(gerar(page, 'gestao')).toBeDisabled();
    await expect(page.getByTestId('apps-macuxi.app.gestao.motivo')).toBeVisible();
    await expect(page.getByTestId('apps-macuxi.app.gestao.motivo')).toContainText('licença');
    await expect(page.getByTestId('apps-macuxi.app.campo.motivo')).toHaveCount(0);
    await gerar(page, 'gestao').click({ force: true }).catch(() => undefined);
    expect(reg.posts).toEqual([]);
    await print(page, 'sem-licenca-1366');
  });

  test('AP-04 critério 4: quem não administra vê destaque, o que mudou e versões anteriores, e "Peça o link" uma vez; sem botão', async ({ page }) => {
    const reg = await abrir(page, { perfil: 'gerente' });
    await expect(page.getByTestId('apps-macuxi.destaque')).toContainText('Entrar só com e-mail', { timeout: 60_000 });
    await expect(page.getByTestId('apps-macuxi.destaque')).toContainText('Novo · 1.0.44 · 30/11/2026');
    await expect(page.getByText('O que mudou na 1.0.44', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('apps-macuxi.mudou')).toContainText('Entrar só com e-mail e senha.');
    await expect(page.getByTestId('apps-macuxi.anteriores')).toContainText('1.0.43');
    await expect(page.getByText('Peça o link a quem administra a empresa')).toHaveCount(1);
    await expect(page.getByTestId('apps-macuxi.sem-permissao')).toHaveText('Peça o link a quem administra a empresa');
    await expect(botoesGerar(page)).toHaveCount(0);
    expect(reg.posts).toEqual([]);
    await print(page, 'nao-admin-1366');
  });

  test('AP-05 critério 5: "O que mudou" e "Versões anteriores" vêm da resposta; versão anterior abre as notas; vigente sem notas não quebra', async ({ page }) => {
    await abrir(page);
    const mudou = page.getByTestId('apps-macuxi.mudou');
    await expect(mudou).toContainText('Entrar só com e-mail e senha.', { timeout: 60_000 });
    await expect(mudou).toContainText('Copiar a chave com um toque.');
    await expect(mudou).toContainText('A sessão que expira avisa e leva você para entrar de novo.');
    // a vigente não se repete em "Versões anteriores"; a anterior só abre as notas (sem botão de gerar link nela)
    await expect(page.getByTestId('apps-macuxi.anterior.1.0.44')).toHaveCount(0);
    const anterior = page.getByTestId('apps-macuxi.anterior.1.0.43');
    await expect(anterior).toContainText('28/11');
    await anterior.click();
    const notas = page.getByRole('dialog').filter({ has: page.getByTestId('apps-macuxi.versao') });
    await expect(notas).toBeVisible();
    await expect(notas).toContainText('O que mudou na 1.0.43');
    await expect(notas).toContainText('Vendas do mês mostra a base usada no cálculo.');
    await expect(notas.getByText('Correções')).toHaveCount(0);
    await expect(notas.locator('[data-testid$=".gerar"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(notas).toBeHidden();
    await expect(anterior).toBeFocused();
  });

  test('AP-05 vigente sem entrada no arquivo: a página mostra a versão sem notas e o botão', async ({ page }) => {
    await abrir(page, { versaoVigente: '1.0.45', versoes: [] });
    await expect(botoesGerar(page)).toHaveCount(2, { timeout: 60_000 });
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

  test('AP-06 critério 9: 1366 e 390 px sem rolagem horizontal; botão com 44 px no celular', async ({ page }) => {
    await abrir(page);
    await expect(botoesGerar(page)).toHaveCount(2, { timeout: 60_000 });
    await semRolagemHorizontal(page);
    await print(page, 'admin-1366');
    await page.setViewportSize({ width: 390, height: 844 });
    await semRolagemHorizontal(page);
    for (let i = 0; i < 2; i++) {
      const b = await botoesGerar(page).nth(i).boundingBox();
      expect(b?.height ?? 0, `altura do botão ${i}`).toBeGreaterThanOrEqual(44);
    }
    await print(page, 'admin-390');
    await gerar(page, 'campo').click();
    await expect(janela(page, 'Campo-Oficial-v1.0.44.apk')).toBeVisible({ timeout: 30_000 });
    await semRolagemHorizontal(page);
    await print(page, 'janela-campo-390');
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
});
