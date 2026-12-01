/**
 * T-0224, item 3 (critério 2), cobertura do agente `testes` além do `apps/web/e2e/bko-cabecalho-390.spec.ts` do engenheiro-apps
 * e dos testes de classe do kit (`packages/ui/src/web/campo-data.test.ts`, `apps/web/lib/campo-data-shell.test.ts`):
 * a 390 px, nas telas do BKO com campo de data ou mês — Calendário (com feriados), Rotas (Copiar este dia), Painel da equipe,
 * Trajeto do dia, Clientes › Farol, Metas, Plano de RV (lista e editor), Pesquisa (editor do questionário, pergunta de data),
 * Trade (indicadores e Cadastros › Metas de share) e Trilhas (filtro e janela da trilha) — o teste falha se:
 * - a página rolar na horizontal (`document.documentElement.scrollWidth > 390`);
 * - algum `input[type=date|month]` visível sair dos 390 px (à esquerda ou à direita);
 * - o sino, o menu do usuário ou a aba ativa do menu estreito saírem da tela;
 * - abaixo de 640 px, o filtro de data de uma `FilterBar` não ocupar a linha inteira (rótulo = largura da barra, campo = rótulo).
 * Só CSS e layout: perfil, escopo e licença não mudam (o admin abre todas; o Trajeto do dia pede `trajeto.ver_equipe`, do gerente).
 *
 * Roda contra o `next dev` no modo falso do portal (`NEXT_PUBLIC_PORTAL_FALSO=1 pnpm --filter web exec next dev -p 3311`), com a
 * API do BKO respondida pelo `page.route`:
 *   MACUXI_PW_CANAL= pnpm exec playwright test tests/e2e/web/campo-data-390-t0224.spec.ts --trace off
 * Porta: `PORTAL_PORTA` (padrão 3311). Só Chromium nesta sessão; o WebKit (Safari do iPhone) fica no roteiro manual.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { json, semDevOverlay, UMA } from './_portal-comum';

const PORTA = process.env.PORTAL_PORTA ?? '3311';
const BKO = `http://fdv.localhost:${PORTA}`;
const LARGURA = 390;
const MODULOS = ['core', 'catalogo', 'vendedor', 'gestor', 'promotor', 'pesquisa', 'treinamento', 'integracao'];
const DATAS = 'input[type="date"]:visible, input[type="month"]:visible';
/** A `FilterBar` do kit (classe `CLASSE_BARRA_FILTROS`, T-0224). */
const FILTER_BAR = 'div[class*="max-sm:[&>label:has("]';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOJE = new Date().toISOString().slice(0, 10); // hora-fixa-ok: a tela pede as rotas do dia de hoje no fuso do tenant
const VENDEDOR = uuid(11);
const CLIENTE = uuid(31);
const QUESTIONARIO = uuid(41);

/** Rota do dia com uma parada, para abrir o editor e o "Copiar este dia para…". */
function rotasDoDia(de: string) {
  const rota = uuid(21);
  const base = { updated_at: '2026-11-30T12:00:00.000Z', deleted_at: null, external_id: null };
  return {
    itens: [
      {
        usuario_id: VENDEDOR,
        usuario_nome: 'Bruno Lima',
        data: de,
        rota: { ...base, id: rota, usuario_id: VENDEDOR, data: de, situacao: 'publicada', origem: 'bko', regiao: 'Centro', observacao: null },
        paradas: [
          { ...base, id: uuid(22), rota_id: rota, usuario_id: VENDEDOR, data: de, cliente_id: CLIENTE, sequencia: 1, janela_inicio: null, janela_fim: null, status: 'pendente', visita_id: null, cliente_nome: 'Mercado Bom Preço', cliente_cidade: 'Manaus', cliente_bairro: 'Centro', lat: -3.1, lng: -60.02 },
        ],
        feitas: 0,
        total: 1,
      },
    ],
    bases: {},
    calendario: { dias_uteis_semana: [1, 2, 3, 4, 5, 6], feriados: [] },
  };
}

/** Questionário com rascunho e uma pergunta de data (o editor mostra vigência e data mínima/máxima). */
const QUESTIONARIO_DETALHE = {
  questionario: { id: QUESTIONARIO, tenant_id: UMA, criado_em: '2026-11-01T12:00:00.000Z', arquivado_em: null },
  versoes: [
    {
      id: uuid(42),
      questionario_id: QUESTIONARIO,
      tenant_id: UMA,
      numero: 1,
      status: 'rascunho',
      titulo: 'Validade na gôndola',
      modo: 'avulsa',
      frequencia: 'a_cada_visita',
      publico_alvo: {},
      vigencia: { inicio: '2026-12-01T04:00:00.000Z', fim: null },
      perguntas: [{ id: uuid(43), enunciado: 'Data de validade do lote', obrigatoria: true, tipo: 'data' }],
      regras: [],
      criada_em: '2026-11-01T12:00:00.000Z',
      publicada_em: null,
      publicada_por: null,
    },
  ],
  validacao_rascunho: { erros: [], avisos: [] },
  respostas: 0,
};

async function montar(ctx: BrowserContext, perfil: string) {
  await ctx.route('**/api-proxy/**', async (route) => {
    const url = new URL(route.request().url());
    const caminho = url.pathname.replace(/^\/api-proxy/, '');
    if (caminho === '/me/modulos') {
      return json(route, 200, { modulos: MODULOS.map((id) => ({ id, versao: '1.0.0', parametros: {} })), versao_licencas: 'v1', calculado_em: new Date().toISOString(), modulos_contratados: MODULOS }); // hora-fixa-ok: carimbo do mock
    }
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    if (caminho === '/core/notificacoes/bko') return json(route, 200, { itens: [], nao_lidas: 0, proximo_cursor: null });
    if (caminho === '/core/parametros/calendario' && route.request().method() === 'GET') {
      return json(route, 200, { feriados: [{ data: '2026-10-24', nome: 'Aniversário de Manaus' }, { data: '2026-12-08', nome: 'Nossa Senhora da Conceição' }] });
    }
    if (caminho === '/core/equipe/hierarquia') {
      return json(route, 200, { membros: [{ id: VENDEDOR, nome: 'Bruno Lima', perfil: 'vendedor', superior_id: null, ativo: true }] });
    }
    if (caminho === '/core/rotas' && route.request().method() === 'GET') return json(route, 200, rotasDoDia(url.searchParams.get('de') ?? HOJE));
    if (caminho === '/core/plano-rv' && route.request().method() === 'GET') return json(route, 200, { vigente: null, planos: [] });
    if (caminho === `/pesquisa/questionarios/${QUESTIONARIO}`) return json(route, 200, QUESTIONARIO_DETALHE);
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
  await ctx.addInitScript((u) => {
    if (sessionStorage.getItem('e2e.sessao-posta')) return;
    sessionStorage.setItem('e2e.sessao-posta', '1');
    const texto = JSON.stringify(u);
    localStorage.setItem('macuxi.web.user', texto);
    sessionStorage.setItem('macuxi.web.token', 'acesso-e2e');
    sessionStorage.setItem('macuxi.web.token.usuario', texto);
  }, { id: uuid(1), name: 'Ana Souza', email: 'ana@uma.com.br', perfil, empresa: 'Distribuidora Uma', fuso: 'America/Manaus' });
}

interface Tela {
  nome: string;
  caminho: string;
  perfil?: string;
  /** Campos de data/mês que a tela precisa mostrar (depois do `abrir`). */
  minimo: number;
  /** Quantos ficam numa `FilterBar` (filtro de data com a linha inteira abaixo de 640 px). */
  naBarra: number;
  abrir?: (page: Page) => Promise<void>;
}

const novoNoRodape = async (page: Page) => {
  await page.getByRole('button', { name: /^\+ Novo/ }).last().click();
};

const TELAS: Tela[] = [
  {
    nome: 'Parâmetros › Calendário (com feriados) e Ausências',
    caminho: '/parametros/calendario',
    minimo: 3,
    naBarra: 0,
    abrir: async (page) => {
      await expect(page.getByTestId('calendario.feriado.data')).toBeVisible({ timeout: 60000 });
      await expect(page.getByTestId('calendario.tela')).toContainText('Aniversário de Manaus');
    },
  },
  {
    nome: 'Rotas › Copiar este dia para…',
    caminho: '/rotas',
    minimo: 1,
    naBarra: 0,
    abrir: async (page) => {
      await page.getByTestId('route-row').first().click({ timeout: 60000 });
      await page.getByRole('button', { name: /Copiar este dia para/ }).click({ timeout: 60000 });
    },
  },
  { nome: 'Painel da equipe', caminho: '/equipe', minimo: 1, naBarra: 1 },
  { nome: 'Trajeto do dia', caminho: '/trajeto', perfil: 'gerente', minimo: 1, naBarra: 1 },
  { nome: 'Clientes › Farol', caminho: '/clientes', minimo: 1, naBarra: 1 },
  { nome: 'Metas', caminho: '/metas', minimo: 1, naBarra: 1 },
  { nome: 'Plano de RV (lista)', caminho: '/plano-rv', minimo: 1, naBarra: 1 },
  {
    nome: 'Plano de RV (editor)',
    caminho: '/plano-rv',
    minimo: 1,
    naBarra: 1,
    abrir: async (page) => {
      await page.getByTestId('plano-rv.novo').click({ timeout: 60000 });
      await expect(page.getByTestId('plano-rv.vigencia')).toBeVisible({ timeout: 30000 });
    },
  },
  {
    nome: 'Pesquisa › editor do questionário (pergunta de data)',
    caminho: `/pesquisa?id=${QUESTIONARIO}`,
    minimo: 4,
    naBarra: 0,
    abrir: async (page) => {
      await expect(page.getByTestId('construtor.inicio')).toBeVisible({ timeout: 60000 });
      await expect(page.getByRole('textbox', { name: 'Data mínima' })).toBeVisible();
    },
  },
  { nome: 'Trade (indicadores)', caminho: '/trade', minimo: 2, naBarra: 2 },
  {
    nome: 'Trade › Cadastros › Metas de share (nova)',
    caminho: '/trade-cadastros',
    minimo: 2,
    naBarra: 0,
    abrir: async (page) => {
      await page.getByTestId('cadastros-trade.aba-metas').click({ timeout: 60000 });
      await novoNoRodape(page);
      await expect(page.getByTestId('cadastros-trade.campo-vigencia-inicio')).toBeVisible();
    },
  },
  { nome: 'Trilhas (filtro do mês)', caminho: '/trilhas', minimo: 1, naBarra: 1 },
  {
    nome: 'Trilhas › nova trilha (prazo)',
    caminho: '/trilhas',
    minimo: 1,
    naBarra: 0,
    abrir: async (page) => {
      await page.getByTestId('treinamento.aba-trilhas').click({ timeout: 60000 });
      await page.getByTestId('treinamento.nova-trilha').click({ timeout: 60000 });
    },
  },
];

const dentro = (b: { x: number; width: number }) => b.x >= -0.5 && b.x + b.width <= LARGURA + 0.5;

test.describe('T-0224 item 3: campo de data a 390 px', () => {
  for (const tela of TELAS) {
    test(`${tela.nome}: nada passa da borda`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: LARGURA, height: 844 }, deviceScaleFactor: 1 });
      await montar(ctx, tela.perfil ?? 'admin');
      const page = await ctx.newPage();
      await page.goto(`${BKO}${tela.caminho}`);
      await expect(page.getByTestId('menu-usuario.botao')).toBeVisible({ timeout: 90000 });
      await semDevOverlay(page);
      if (tela.abrir) await tela.abrir(page);
      await expect.poll(() => page.locator(DATAS).count(), { timeout: 60000, message: 'campos de data na tela' }).toBeGreaterThanOrEqual(tela.minimo);
      await page.waitForTimeout(300);

      // 1) a página não rola na horizontal
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      const largos = await page.evaluate((l) => Array.from(document.querySelectorAll('body *')).filter((e) => {
        const b = e.getBoundingClientRect();
        if (b.width === 0 || b.right <= l + 0.5) return false;
        for (let p = e.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if ((o === 'auto' || o === 'scroll' || o === 'hidden') && p.getBoundingClientRect().right <= l + 0.5) return false;
        }
        return true;
      }).map((e) => `${e.tagName.toLowerCase()}[data-testid=${e.getAttribute('data-testid') ?? ''}] ${(e.textContent ?? '').trim().slice(0, 40)} → ${Math.round(e.getBoundingClientRect().right)} px`).slice(0, 6), LARGURA);
      expect.soft(sw, `rolagem lateral na página; passam da borda: ${largos.join(' | ')}`).toBeLessThanOrEqual(LARGURA);

      // 2) nenhum campo de data ou mês sai dos 390 px
      const campos = page.locator(DATAS);
      for (let i = 0; i < (await campos.count()); i++) {
        const b = await campos.nth(i).boundingBox();
        if (!b) throw new Error(`campo de data ${i} sem caixa`);
        expect.soft(dentro(b), `campo de data ${i}: x=${b.x} direita=${b.x + b.width}`).toBe(true);
      }

      // 3) sino, menu do usuário e a aba ativa do menu estreito inteiros na tela
      for (const id of ['cabecalho-bko.sino', 'menu-usuario.botao']) {
        const b = await page.getByTestId(id).boundingBox();
        if (!b) throw new Error(`sem caixa: ${id}`);
        expect.soft(dentro(b), `${id}: x=${b.x} direita=${b.x + b.width}`).toBe(true);
      }
      const aba = page.locator('a[aria-current="page"]:visible');
      if ((await aba.count()) > 0) {
        const b = await aba.first().boundingBox();
        if (!b) throw new Error('aba ativa sem caixa');
        expect.soft(dentro(b), `aba ativa: x=${b.x} direita=${b.x + b.width}`).toBe(true);
      } else {
        test.info().annotations.push({ type: 'sem aba ativa', description: `${tela.caminho} não tem item próprio no menu` });
      }

      // 4) abaixo de 640 px, o filtro de data da FilterBar ocupa a linha inteira
      const naBarra = page.locator(`${FILTER_BAR} input[type="date"]:visible, ${FILTER_BAR} input[type="month"]:visible`);
      expect.soft(await naBarra.count(), 'filtros de data numa FilterBar').toBe(tela.naBarra);
      for (let i = 0; i < tela.naBarra; i++) {
        const m = await naBarra.nth(i).evaluate((input) => {
          const barra = input.closest('div[class*="max-sm:[&>label:has("]') as HTMLElement;
          const rotulo = input.closest('label') as HTMLElement | null;
          return {
            barra: barra.getBoundingClientRect().width,
            rotulo: rotulo?.getBoundingClientRect().width ?? -1,
            campo: input.getBoundingClientRect().width,
            rotuloFilhoDaBarra: rotulo?.parentElement === barra,
          };
        });
        expect.soft(m.rotuloFilhoDaBarra, 'o rótulo do filtro de data é filho direto da FilterBar').toBe(true);
        expect.soft(Math.abs(m.rotulo - m.barra), `rótulo ${m.rotulo} × barra ${m.barra}`).toBeLessThanOrEqual(1);
        expect.soft(Math.abs(m.campo - m.rotulo), `campo ${m.campo} × rótulo ${m.rotulo}`).toBeLessThanOrEqual(1);
      }
      await ctx.close();
    });
  }
});
