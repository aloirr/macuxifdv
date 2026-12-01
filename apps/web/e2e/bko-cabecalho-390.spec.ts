/**
 * e2e do cabeçalho do BKO a 390 px (T-0224, item 3: nada passa da borda no celular), no `fdv.localhost`, com a sessão posta no
 * navegador e a API respondida pelo `page.route`: em cinco telas (Parâmetros › Calendário, Acesso › Auditoria, Cadastros ›
 * Clientes, Operação › Rotas e Visitas), o cabeçalho fica nos 390 px, a data fica numa linha só e inteira (sem o ano, MC-2410), a trilha mostra só a tela atual (com reticências se não
 * couber) e a aba ativa, o sino e o menu do usuário ficam inteiros na tela. Prints reais (escala 1) em
 * docs/prints/cabecalho-bko-390 com `E2E_PRINTS=1`.
 */
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { comSessao, json } from './bko-falso';

const PRINTS = fileURLToPath(new URL('../docs/prints/cabecalho-bko-390', import.meta.url));
const MODULOS = ['core', 'catalogo', 'vendedor', 'gestor', 'promotor', 'pesquisa', 'treinamento', 'integracao'];

async function apiFalsa(ctx: BrowserContext) {
  await ctx.route('**/api-proxy/**', async (route) => {
    const caminho = new URL(route.request().url()).pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/me/modulos') {
      return json(route, 200, { modulos: MODULOS.map((id) => ({ id, versao: '1.0.0', parametros: {} })), versao_licencas: 'v1', calculado_em: new Date().toISOString(), modulos_contratados: MODULOS });
    }
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    if (caminho === '/core/notificacoes/bko') return json(route, 200, { itens: [], nao_lidas: 0, proximo_cursor: null });
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
}

const caixa = async (page: Page, testId: string) => {
  const b = await page.getByTestId(testId).boundingBox();
  if (!b) throw new Error(`sem caixa: ${testId}`);
  return b;
};

const TELAS = [
  { caminho: '/parametros/calendario', atual: 'Calendário', print: 'parametros-calendario' },
  { caminho: '/auditoria', atual: 'Auditoria', print: 'acesso-auditoria' },
  { caminho: '/clientes', atual: 'Clientes', print: 'cadastros-clientes' },
  // Operação: as abas de Pedidos e Aprovações chegam com os módulos efetivos, antes da ativa
  { caminho: '/rotas', atual: 'Rotas', print: 'operacao-rotas' },
  { caminho: '/visitas', atual: 'Visitas', print: 'operacao-visitas' },
];

test.describe('cabeçalho do BKO a 390 px', () => {
  for (const tela of TELAS) {
    test(`${tela.caminho}: nada passa da borda; sino e menu do usuário inteiros`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      await comSessao(ctx);
      await apiFalsa(ctx);
      const page = await ctx.newPage();
      await page.goto(tela.caminho);
      await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 90000 });
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await expect(page.getByTestId('cabecalho-bko.data')).not.toBeEmpty({ timeout: 70000 });

      const cabecalho = await caixa(page, 'cabecalho-bko');
      expect(cabecalho.x).toBe(0);
      expect(cabecalho.width).toBe(390);
      expect(cabecalho.height).toBe(64);
      // nada do cabeçalho passa da largura dele
      expect(await page.getByTestId('cabecalho-bko').evaluate((e) => e.scrollWidth)).toBeLessThanOrEqual(390);

      // data numa linha só (13 px, linha de 16 px)
      const data = await caixa(page, 'cabecalho-bko.data');
      expect(data.height).toBeLessThanOrEqual(16);
      // dia curto sem o ano e inteiro, sem reticências (MC-2410); a hora inteira, antes do sino
      const dia = page.getByTestId('cabecalho-bko.data').locator('span:visible').first();
      expect(await dia.innerText()).toMatch(/^(Dom|Seg|Ter|Qua|Qui|Sex|Sáb)\., \d{1,2} (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.$/);
      expect(await dia.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      const hora = page.getByTestId('cabecalho-bko.data').locator('span').filter({ hasText: /^ - \d{2}:\d{2}$/ });
      const h = await hora.boundingBox();
      if (!h) throw new Error('sem a hora');
      expect(h.x + h.width).toBeLessThanOrEqual((await caixa(page, 'cabecalho-bko.sino')).x);
      expect(await hora.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);

      // trilha: só a tela atual, numa linha
      const trilha = page.getByTestId('cabecalho-bko.trilha');
      expect(await trilha.innerText()).toBe(tela.atual);
      await expect(trilha.getByRole('link')).toBeHidden();
      expect((await caixa(page, 'cabecalho-bko.trilha')).height).toBeLessThanOrEqual(20);

      // sino e menu do usuário inteiros dentro dos 390 px
      for (const id of ['cabecalho-bko.sino', 'menu-usuario.botao']) {
        const b = await caixa(page, id);
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(390);
      }
      // a aba ativa da faixa de abas fica inteira na tela (a faixa rola até ela)
      const aba = await page.locator('a[aria-current="page"]:visible').boundingBox();
      if (!aba) throw new Error('sem a aba ativa');
      expect(aba.x).toBeGreaterThanOrEqual(0);
      expect(aba.x + aba.width).toBeLessThanOrEqual(390);
      if (process.env.E2E_PRINTS === '1') await page.screenshot({ animations: 'disabled', path: `${PRINTS}/${tela.print}-390.png`, clip: { x: 0, y: 0, width: 390, height: 140 } });
      await ctx.close();
    });
  }
});
