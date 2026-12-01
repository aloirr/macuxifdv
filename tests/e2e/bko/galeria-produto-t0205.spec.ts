/**
 * T-0205 (RN-CAT-23, RF-CAT-07; simulação aprovada docs/design/galeria-produto-v1045.md) — seção "Fotos" da janela "Editar produto"
 * do BKO (`modules/catalogo/web/pages/galeria-produto.tsx`), com a API SIMULADA por `page.route` (sem banco nem demo). A ordem
 * real no servidor está em tests/modulos/galeria-telas-t0205.test.ts (GT-06..GT-10). Matriz: docs/testes/T-0205-telas.md.
 *  - GE-01 a seção Fotos é a 1ª da janela: as fotos na ordem, "Principal" só na 1ª, "+ Adicionar" no fim;
 *  - GE-02 Adicionar: só JPEG até 2 MB (PNG e 2 MB + 1 byte recusados com o nome do arquivo; o JPEG entra no fim, sem gravar);
 *  - GE-03 ampliar: "n de N" e Fechar no topo, setas só onde levam, Remover e Tornar principal JUNTOS embaixo (sem Tornar
 *          principal na 1ª), ← → trocam, Esc fecha só o ampliar;
 *  - GE-04 nada grava antes do Salvar; o Salvar grava na ordem DELETE → POST + PUT do arquivo (JPEG) → PUT da ordem, com a
 *          lista que a tela mostra (Remover, Adicionar, Tornar principal, Alt+← e arrastar);
 *  - GE-05 Cancelar → "Descartar" desfaz: nenhuma escrita;
 *  - GE-06 perfil sem `produto.enriquecer` (gerente) só vê: sem Adicionar, sem Remover/Tornar principal, sem arrastar nem Alt+setas;
 *  - GE-07 console: nenhum erro do React vindo da seção (key, hydration, prop desconhecida);
 *  - GE-08 o envio dos bytes falha no Salvar → a mídia recém-criada é apagada (DELETE) e o erro aparece; Cancelar não grava mais nada.
 *
 * Pré-requisito: o BKO no ar (`pnpm --filter web dev`). Rodar (Chromium do Playwright, host do tenant por `*.localhost`):
 *   MACUXI_PW_CANAL= MACUXI_PW_CHROMIUM=<chrome já instalado> MACUXI_BKO_URL=http://fdv.localhost:3000 pnpm exec playwright test tests/e2e/bko/galeria-produto-t0205.spec.ts --trace off
 */
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';

test.use({
  launchOptions: {
    args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1'],
    // Chromium já instalado na sessão (sem `playwright install`)
    ...(process.env.MACUXI_PW_CHROMIUM ? { executablePath: process.env.MACUXI_PW_CHROMIUM } : {}),
  },
});

const MODULOS = [
  'core',
  'catalogo',
  'vendedor',
  'promotor',
  'gestor',
  'pesquisa',
  'treinamento',
  'integracao',
];
const PID = '0ca00000-0000-4000-8000-000000000980';
const u = (n: number) => `0ca00000-0000-4000-8000-${String(900000 + n).padStart(12, '0')}`;
/** Mídia n (0..4) da galeria guardada; arquivo = u(50 + n). */
const FOTOS = [0, 1, 2, 3, 4].map((i) => ({
  midia_id: u(i),
  ordem: i + 1,
  principal: i === 0,
  arquivo_id: u(50 + i),
  url: `/v1/arquivos/${u(50 + i)}`,
  url_miniatura: `/v1/arquivos/${u(50 + i)}/miniatura`,
  titulo: null,
  criada_em: '2026-11-30T12:00:00.000Z',
}));
const FICHA = {
  product: {
    id: PID,
    erp_code: '980',
    description: 'Pastilha de freio dianteira',
    brand: 'Marca Fictícia',
    line: 'Freios',
    unit: 'JG',
    ean: null,
    thumbnail_url: null,
    is_campaign: false,
    price: null,
    availability: null,
    price_stock_visible: false,
  },
  attributes: [],
  media: [],
  content: { description: 'Jogo com 4 pastilhas.', selling_points: [], faq: [] },
  content_updated_at: null,
  catalogo: { aplicacao: null, referencias: [], oferece_junto: [], etiquetas: [] },
};
const svg = (n: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#fff"/><text x="160" y="175" font-size="60" text-anchor="middle">${n + 1}</text></svg>`;
/** JPEG mínimo (cabeçalho SOI/APP0) com `tamanho` bytes: o BKO confere tipo e tamanho; os bytes não são decodificados aqui. */
const jpeg = (tamanho: number) => {
  const b = Buffer.alloc(tamanho, 0);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const DOIS_MB = 2 * 1024 * 1024;

interface Escrita {
  metodo: string;
  caminho: string;
  corpo: unknown;
  tipo: string | undefined;
}

async function abrir(
  page: Page,
  perfil: 'admin' | 'gerente' = 'admin',
  largura = 1366,
  opcoes: { falharBytes?: boolean } = {},
): Promise<{ escritas: Escrita[]; erros: string[] }> {
  await page.setViewportSize({ width: largura, height: 800 });
  const usuario = {
    id: u(99),
    name: 'Teste',
    email: `${perfil}@exemplo.invalid`,
    perfil,
    empresa: 'Empresa Fictícia',
    fuso: 'America/Manaus',
  };
  await page.addInitScript((usr) => {
    if (sessionStorage.getItem('e2e')) return;
    sessionStorage.setItem('e2e', '1');
    const j = JSON.stringify(usr);
    localStorage.setItem('macuxi.web.user', j);
    sessionStorage.setItem('macuxi.web.token', 'token-ficticio');
    sessionStorage.setItem('macuxi.web.token.usuario', j);
  }, usuario);
  const escritas: Escrita[] = [];
  const erros: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') erros.push(m.text());
  });
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/(api-proxy|v1)\//, async (r) => {
    const req = r.request();
    const p = new URL(req.url()).pathname.replace(/^\/api-proxy/, '').replace(/^\/v1(?=\/)/, '');
    const m = req.method();
    const json = (status: number, corpo: unknown) =>
      r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
    if (m !== 'GET' && p !== '/auth/refresh') {
      const tipo = req.headers()['content-type'];
      escritas.push({
        metodo: m,
        caminho: p,
        corpo: tipo?.includes('json') ? req.postDataJSON() : null,
        tipo,
      });
    }
    if (p === '/auth/refresh')
      return json(200, { access_token: 'token-ficticio', token_type: 'Bearer', expires_in: 900 });
    if (p === '/me/modulos')
      return json(200, {
        modulos: MODULOS.map((id) => ({ id, versao: '1.0.0', parametros: {} })),
        versao_licencas: 'e2e',
        calculado_em: '2026-11-30T12:00:00.000Z',
        modulos_contratados: MODULOS,
      });
    const a = /^\/arquivos\/([^/]+)(\/miniatura)?$/.exec(p);
    if (a && m === 'GET')
      return r.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: svg(Number(a[1]!.slice(-6)) - 900050),
      });
    if (a && m === 'PUT')
      return opcoes.falharBytes
        ? json(500, { codigo: 'ERRO_INTERNO', mensagem: 'Falha simulada no e2e.' })
        : json(200, { id: a[1], criado: true });
    if (p === `/catalogo/produtos/${PID}/fotos` && m === 'GET') return json(200, { fotos: FOTOS, max: 99 });
    if (p === `/catalogo/produtos/${PID}/fotos` && m === 'POST')
      return json(201, { id: (req.postDataJSON() as { id: string }).id, criado: true });
    if (p.startsWith(`/catalogo/produtos/${PID}/fotos/`) && (m === 'DELETE' || m === 'PUT'))
      return json(200, { ok: true });
    // as outras seções da janela gravam no mesmo Salvar (Ficha e cadastro do catálogo): aceitas, fora do escopo deste e2e
    if (
      m === 'PUT' &&
      (p === `/catalogo/produtos/${PID}/conteudo` || p === `/catalogo/produtos/${PID}/cadastro-catalogo`)
    )
      return json(200, {});
    if (p === `/catalogo/produtos/${PID}` && m === 'GET') return json(200, FICHA);
    if (p === '/catalogo/produtos') return json(200, { items: [FICHA.product], total: 1, next_offset: null });
    if (p === '/catalogo/marcas-concorrentes') return json(200, { items: [] });
    return json(404, { codigo: 'NAO_SIMULADO', mensagem: 'Não simulado no e2e.' });
  });
  await page.goto(`/catalogo?editar=${PID}`);
  await expect(page.getByTestId('catalogo.fotos')).toBeVisible({ timeout: 60_000 });
  return { escritas, erros };
}

const foto = (page: Page, n: number) => page.getByTestId(`catalogo.fotos.foto.${n}`);
const ampliar = (page: Page) => page.getByTestId('catalogo.fotos.ampliar');
/** A seção Fotos e o ampliar; mídia de cada posição lida pelo PUT da ordem no Salvar (a tela não expõe o id). */
const escritasDaGaleria = (e: Escrita[]) =>
  e.filter((x) => x.caminho.includes('/fotos') || x.caminho.startsWith('/arquivos/'));

test.describe('T-0205 — seção Fotos da janela "Editar produto" (BKO)', () => {
  test('GE-01 a seção Fotos é a 1ª da janela: fotos na ordem, "Principal" só na 1ª, "+ Adicionar" no fim', async ({
    page,
  }) => {
    await abrir(page);
    const secao = page.getByTestId('catalogo.fotos');
    await expect(secao.getByRole('heading', { name: 'Fotos' })).toBeVisible();
    // 1ª seção do corpo da janela (antes do conteúdo da Ficha)
    const primeira = await page
      .locator('[data-corpo] > *')
      .first()
      .evaluate((el) => el.querySelector('[data-testid="catalogo.fotos"]') !== null);
    expect(primeira).toBe(true);
    await expect(secao.getByRole('listitem')).toHaveCount(5);
    for (let n = 1; n <= 5; n += 1)
      await expect(foto(page, n)).toHaveAttribute('aria-label', `Foto ${n} de 5`);
    await expect(secao.getByText('Principal', { exact: true })).toHaveCount(1);
    await expect(secao.getByRole('listitem').first().getByText('Principal', { exact: true })).toBeVisible();
    await expect(page.getByTestId('catalogo.fotos.adicionar')).toHaveText('Adicionar');
  });

  test('GE-02 Adicionar aceita só JPEG até 2 MB; o recusado diz o nome; o aceito entra no fim sem gravar', async ({
    page,
  }) => {
    const { escritas } = await abrir(page);
    await expect(page.getByTestId('catalogo.fotos.arquivo')).toHaveAttribute('accept', 'image/jpeg');
    await page.getByTestId('catalogo.fotos.arquivo').setInputFiles([
      { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: 'grande.jpg', mimeType: 'image/jpeg', buffer: jpeg(DOIS_MB + 1) },
      { name: 'limite.jpg', mimeType: 'image/jpeg', buffer: jpeg(DOIS_MB) },
    ]);
    const aviso = page.getByTestId('catalogo.fotos').getByText(/logo\.png|grande\.jpg/);
    await expect(aviso).toHaveCount(2);
    await expect(page.getByText('logo.png: Não é JPEG')).toBeVisible();
    await expect(page.getByText(/^grande\.jpg: /)).toBeVisible();
    await expect(page.getByText(/limite\.jpg/)).toHaveCount(0);
    await expect(page.getByTestId('catalogo.fotos').getByRole('listitem')).toHaveCount(6);
    await expect(foto(page, 6)).toHaveAttribute('aria-label', 'Foto 6 de 6');
    expect(escritasDaGaleria(escritas), 'nada grava antes do Salvar').toEqual([]);
  });

  test('GE-03 ampliar: "n de N" e Fechar; Remover e Tornar principal juntos; ← →; Esc fecha só o ampliar', async ({
    page,
  }) => {
    await abrir(page);
    await foto(page, 2).click();
    const caixa = ampliar(page);
    await expect(caixa).toBeVisible();
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('2 de 5');
    await expect(caixa.getByRole('button', { name: 'Fechar' })).toBeVisible();
    const remover = page.getByTestId('catalogo.fotos.remover');
    const principal = page.getByTestId('catalogo.fotos.tornar-principal');
    await expect(remover).toBeVisible();
    await expect(principal).toBeVisible();
    // juntos: o mesmo grupo e a mesma linha
    const mesmoGrupo = await remover.evaluate(
      (el, outro) => el.parentElement === document.querySelector(outro)?.parentElement,
      '[data-testid="catalogo.fotos.tornar-principal"]',
    );
    expect(mesmoGrupo).toBe(true);
    const [a, b] = [await remover.boundingBox(), await principal.boundingBox()];
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
    await expect(caixa.getByRole('button', { name: 'Foto anterior' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('1 de 5');
    await expect(principal, 'na 1ª não há Tornar principal').toHaveCount(0);
    await expect(caixa.getByRole('button', { name: 'Foto anterior' }), 'seta some na ponta').toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('2 de 5');
    await page.keyboard.press('Escape');
    await expect(caixa).toHaveCount(0);
    await expect(page.getByTestId('catalogo'), 'a janela do produto continua aberta').toBeVisible();
  });

  test('GE-04 o Salvar grava na ordem DELETE → POST + PUT arquivo → PUT ordem, com a lista da tela (Remover, Adicionar, Tornar principal, Alt+←, arrastar)', async ({
    page,
  }) => {
    const { escritas } = await abrir(page);
    // Remover a 2ª (u1)
    await foto(page, 2).click();
    await page.getByTestId('catalogo.fotos.remover').click();
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('2 de 4');
    await page.keyboard.press('Escape');
    // tela: u0 u2 u3 u4 → Adicionar (nova N) → u0 u2 u3 u4 N
    await page
      .getByTestId('catalogo.fotos.arquivo')
      .setInputFiles({ name: 'nova.jpg', mimeType: 'image/jpeg', buffer: jpeg(10_000) });
    await expect(foto(page, 5)).toBeVisible();
    // Tornar principal a 3ª (u3) → u3 u0 u2 u4 N
    await foto(page, 3).click();
    await page.getByTestId('catalogo.fotos.tornar-principal').click();
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('1 de 5');
    await page.keyboard.press('Escape');
    // Alt+← na 4ª (u4) → u3 u0 u4 u2 N
    await foto(page, 4).focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(foto(page, 3)).toBeFocused();
    // arrastar a 5ª (N) sobre a 2ª → u3 N u0 u4 u2
    await foto(page, 5).dragTo(foto(page, 2));
    expect(escritasDaGaleria(escritas), 'nada grava antes do Salvar').toEqual([]);

    await page.getByTestId('catalogo.salvar').click();
    // Ficha e cadastro gravam em paralelo (outras seções, fora deste e2e): espera a última escrita da galeria
    await expect.poll(() => escritasDaGaleria(escritas).length, { timeout: 15_000 }).toBe(4);
    const g = escritasDaGaleria(escritas);
    expect(
      g.map(
        (e) =>
          `${e.metodo} ${e.caminho.replace(PID, 'P').replace(/[0-9a-f-]{36}/g, (x) => (x.startsWith('0ca00000') ? `u${Number(x.slice(-6)) - 900000}` : 'novo'))}`,
      ),
    ).toEqual([
      'DELETE /catalogo/produtos/P/fotos/u1',
      'POST /catalogo/produtos/P/fotos',
      'PUT /arquivos/novo',
      'PUT /catalogo/produtos/P/fotos/ordem',
    ]);
    const post = g[1]!.corpo as { id: string; arquivo_id: string };
    expect(g[2]!.caminho).toBe(`/arquivos/${post.arquivo_id}`);
    expect(g[2]!.tipo).toBe('image/jpeg');
    expect((g[3]!.corpo as { midia_ids: string[] }).midia_ids, 'a ordem gravada é a da tela').toEqual([
      u(3),
      post.id,
      u(0),
      u(4),
      u(2),
    ]);
  });

  test('GE-05 Cancelar desfaz: depois de mexer, Cancelar → Descartar não grava nada', async ({ page }) => {
    const { escritas } = await abrir(page);
    await foto(page, 3).click();
    await page.getByTestId('catalogo.fotos.tornar-principal').click();
    await page.keyboard.press('Escape');
    await foto(page, 2).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await page.getByTestId('catalogo.cancelar').click();
    await page.getByTestId('catalogo.descartar').click();
    await expect(page.getByTestId('catalogo')).toHaveCount(0);
    expect(escritasDaGaleria(escritas)).toEqual([]);
    // reabrir: a ordem do servidor (nada mudou)
    await page.goto(`/catalogo?editar=${PID}`);
    await expect(page.getByTestId('catalogo.fotos').getByRole('listitem')).toHaveCount(5);
  });

  test('GE-06 sem produto.enriquecer (gerente) só vê: grade e ampliar, sem Adicionar, Remover, Tornar principal, arrastar nem Alt+setas', async ({
    page,
  }) => {
    const { escritas } = await abrir(page, 'gerente');
    await expect(page.getByTestId('catalogo.fotos').getByRole('listitem')).toHaveCount(5);
    await expect(page.getByTestId('catalogo.fotos.adicionar')).toHaveCount(0);
    await expect(foto(page, 1)).toHaveAttribute('draggable', 'false');
    await foto(page, 2).focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(foto(page, 2), 'Alt+← não move').toBeFocused();
    await foto(page, 2).click();
    await expect(page.getByTestId('catalogo.fotos.ampliar.contagem')).toHaveText('2 de 5');
    await expect(page.getByTestId('catalogo.fotos.remover')).toHaveCount(0);
    await expect(page.getByTestId('catalogo.fotos.tornar-principal')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('catalogo.salvar')).toHaveCount(0);
    expect(escritasDaGaleria(escritas)).toEqual([]);
  });

  test('GE-07 console sem erro do React vindo da seção Fotos (key, hydration, prop desconhecida); 390 px sem rolagem horizontal', async ({
    page,
  }) => {
    const { erros } = await abrir(page, 'admin', 390);
    await foto(page, 2).click();
    await page.keyboard.press('Escape');
    await page.getByTestId('catalogo.fotos.arquivo').setInputFiles([
      { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([1]) },
      { name: 'b.jpg', mimeType: 'image/jpeg', buffer: jpeg(5_000) },
    ]);
    await expect(foto(page, 6)).toBeVisible();
    const largura = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(largura).toBeLessThanOrEqual(390);
    const doReact = erros.filter((e) => /unique "key"|Hydration|hydrat|does not recognize|Warning:/i.test(e));
    // fora da seção (já no main, T-0213): `{...busca}` da busca do Catálogo leva `aoMudar` ao <input> (DEFEITO D2, docs/testes/T-0205-telas.md)
    const daSecao = doReact.filter((e) => !e.includes('aoMudar'));
    expect(daSecao, erros.join('\n')).toEqual([]);
  });

  test('GE-08 o envio dos bytes falha no Salvar → DELETE da mídia recém-criada e erro na tela; Cancelar → Descartar não grava mais nada', async ({
    page,
  }) => {
    const { escritas } = await abrir(page, 'admin', 1366, { falharBytes: true });
    await page
      .getByTestId('catalogo.fotos.arquivo')
      .setInputFiles({ name: 'nova.jpg', mimeType: 'image/jpeg', buffer: jpeg(10_000) });
    await expect(foto(page, 6)).toBeVisible();
    await page.getByTestId('catalogo.salvar').click();
    await expect.poll(() => escritasDaGaleria(escritas).length, { timeout: 15_000 }).toBe(3);
    const g = escritasDaGaleria(escritas);
    const post = g[0]!.corpo as { id: string; arquivo_id: string };
    expect(g.map((e) => `${e.metodo} ${e.caminho}`)).toEqual([
      `POST /catalogo/produtos/${PID}/fotos`,
      `PUT /arquivos/${post.arquivo_id}`,
      `DELETE /catalogo/produtos/${PID}/fotos/${post.id}`,
    ]);
    await expect(page.getByTestId('catalogo.fotos').getByText('Não foi possível enviar a foto (500).')).toBeVisible();
    await expect(page.getByTestId('catalogo'), 'a janela continua aberta com o erro').toBeVisible();
    await page.getByTestId('catalogo.cancelar').click();
    await page.getByTestId('catalogo.descartar').click();
    await expect(page.getByTestId('catalogo')).toHaveCount(0);
    expect(escritasDaGaleria(escritas), 'Cancelar não grava nada depois da falha').toHaveLength(3);
  });
});
