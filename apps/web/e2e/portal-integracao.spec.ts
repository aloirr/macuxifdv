/**
 * e2e do portal config. no modo falso (spec portal-config-enxuto §10.2 e §11): aba Integração com "Conectores" no topo (ações no
 * "⋯") e dois lados (Conector | API), o caso do ERP (Bases do Conector e credencial de API), "Envia os pedidos" no diálogo "Bases",
 * "Reativar" com a chave nova, o guia da API em PDF, Licenças com plano, o "Trocar de plano" no Dialog do kit (RD-2616), a empresa sem plano só com o "Acrescentar módulos" no
 * cartão "Módulos licenciados" (RD-2613), o Catálogo opcional (RD-2617), a Nova empresa preenchida e a marca com área de proteção
 * em Entrar (MC-0022); T-0214: só o time Macuxi, nas telas do grupo Empresa; refaz os prints 01, 03b, 05b, 05c, 05d, 05e, 06a, 06b e 06d em
 * 1280 e 390 px (escala 2). Roda contra o `next dev` com `NEXT_PUBLIC_PORTAL_FALSO=1`, no `config.localhost` e no `fdv.localhost/config` (projetos do
 * `playwright.config.mjs`; ADR 0071).
 */
import { expect, test, type Page } from '@playwright/test';

import { json, tokenFalsoBko } from './bko-falso';
import { simularEntrada } from './entrada-falsa';
import { urlDoPortal, pastaDosPrints } from './enderecos';

/** Prints com `E2E_PRINTS=1` (ver `enderecos.ts`). */
const prints = () => pastaDosPrints('portal-config-enxuto');
const SEM_FORMA = ['filial', 'vendedor', 'catalogo_no', 'prazo_pagamento', 'produto', 'produto_unidade', 'preco', 'tabela_escalonada', 'estoque', 'cliente', 'cliente_endereco', 'transportadora', 'rota', 'titulo', 'nota'];

/** Entra como o time da Macuxi, sem o indicador do next dev nos prints. */
async function entrarComoTime(page: Page) {
  await simularEntrada(page);
  await page.goto(urlDoPortal('/entrar'));
  await page.getByTestId('login.email').fill('time@macuxi.com.br');
  await page.getByTestId('login.senha').fill('certa-123');
  await page.getByTestId('login.entrar').click();
  await expect(page).toHaveURL(/\/empresas/, { timeout: 60000 });
}
/** Tabela "Credenciais" do lado da API. */
const API = 'integracao.api-credenciais';

/** Abre o "⋯" da linha (por padrão na tabela "Conectores") até a ação aparecer (o primeiro clique pode vir antes da hidratação; rolar fecha o menu). */
async function acaoDoConector(page: Page, id: string, acao: 'bases' | 'reativar', tabela = 'integracao.conectores') {
  const botao = page.getByTestId(`${tabela}.acoes.${id}`);
  const item = page.getByTestId(`integracao.${acao}-${id}`);
  await expect(async () => {
    await botao.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    if (!(await item.isVisible())) await botao.click();
    await expect(item).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  return item;
}
/** T-0212: o identificador abre o painel da credencial (Conector na tabela "Conectores"; credencial de API em "Credenciais"). */
async function abrirPainel(page: Page, id: string, api = false) {
  const painel = page.getByTestId('integracao.painel');
  await expect(async () => {
    if (!(await painel.isVisible())) await page.getByTestId(`integracao.${api ? 'api-credencial' : 'conector'}.${id}`).getByRole('button').first().click();
    await expect(painel).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30000 });
  return painel;
}
const semIndicador = (page: Page) => page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });

async function estado(page: Page) {
  return page.evaluate(() => {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i) ?? '';
      const v = JSON.parse(sessionStorage.getItem(k) ?? 'null') as { conectores?: Record<string, { conector_id: string; tipo: string; recebe_pedidos: boolean; entidades: string[] }[]> } | null;
      if (v && v.conectores) return Object.values(v.conectores).flat().map((c) => [c.conector_id, c.tipo, c.recebe_pedidos, c.entidades]);
    }
    return null;
  });
}

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`ERP: Bases do Conector e credencial de API (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    // T-0214: o portal é só do time Macuxi; a Integração é a do grupo Empresa, na empresa do seletor
    await entrarComoTime(page);
    await page.goto(urlDoPortal('/empresa/integracao?empresa=0b6f1a52-5c1e-4c4e-9a43-000000000001'));
    await expect(page.getByTestId('integracao.aba')).toBeVisible({ timeout: 60000 });
    await semIndicador(page);
    await expect(page.getByText('Nenhum Conector.')).toBeVisible();

    // começo: o Conector com todas as bases e os pedidos
    await page.getByTestId('integracao.identificador').fill('erp');
    await page.getByTestId('integracao.gerar').click();
    await expect(page.getByTestId('integracao.credencial')).toBeVisible();
    await page.getByTestId('integracao.ja-copiei').click();
    await expect(page.getByTestId('integracao.api-sem-bases')).toBeVisible();
    await expect(page.getByTestId('integracao.api-gerar')).toBeDisabled();

    // Guia: o PDF (rota pública, sem sessão) ao lado do OpenAPI
    await expect(page.getByTestId('integracao.guia')).toHaveText('Baixar o guia (PDF)');
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('integracao.guia').click()]);
    expect(pdf.suggestedFilename()).toBe('macuxi-guia-api-v1.pdf');
    await expect(page.getByTestId('integracao.openapi')).toBeVisible();

    // Conector > Bases > desmarca Formas de pagamento > Gravar
    await (await acaoDoConector(page, 'erp', 'bases')).click();
    const dialogo = page.getByRole('dialog', { name: 'Bases do Conector erp' });
    await expect(dialogo).toBeVisible();
    const marcadas = dialogo.locator('[data-testid^="integracao.bases."]:checked');
    await expect(marcadas).toHaveCount(16);
    await dialogo.getByTestId('integracao.bases.forma_pagamento').uncheck();
    await expect(marcadas).toHaveCount(15);
    await expect(dialogo.getByTestId('integracao.bases-recebe-pedidos')).toBeChecked();
    await expect(dialogo.getByTestId('integracao.bases-recebe-pedidos')).toBeEnabled();
    await expect(dialogo).toContainText('Envia os pedidos aprovados ao ERP');
    await page.screenshot({ path: `${prints()}/05c-dialogo-bases${nome}.png` });
    await dialogo.getByTestId('integracao.bases-gravar').click();
    await expect(dialogo).toBeHidden();

    // lado da API: só "Formas de pagamento", marcada; pedidos desmarcados
    const bases = page.locator('[data-testid^="integracao.api-bases."]');
    await expect(bases).toHaveCount(1);
    await expect(page.getByTestId('integracao.api-bases.forma_pagamento')).toBeChecked();
    await expect(page.getByTestId('integracao.api-recebe-pedidos')).not.toBeChecked();
    await expect(page.locator('fieldset[data-testid="integracao.api-bases"] > legend')).toHaveText('Bases');

    // no diálogo de novo: Formas de pagamento desmarcada; Gravar sem nenhuma base fica desabilitado
    await (await acaoDoConector(page, 'erp', 'bases')).click();
    await expect(dialogo.getByTestId('integracao.bases.forma_pagamento')).not.toBeChecked();
    for (const e of SEM_FORMA) await dialogo.getByTestId(`integracao.bases.${e}`).uncheck();
    await expect(dialogo.getByTestId('integracao.bases-gravar')).toBeDisabled();
    await dialogo.getByTestId('integracao.bases-cancelar').click();

    // API > Gerar a credencial
    await page.getByTestId('integracao.api-identificador').fill('erp-api');
    await page.getByTestId('integracao.api-nome').fill('ERP pela API');
    await page.getByTestId('integracao.api-gerar').click();
    await expect(page.getByTestId('integracao.api-chave')).toHaveText(/^mx_falso_/);
    await expect(page.getByTestId('integracao.api-copiar')).toHaveText('Copiar');
    await expect(page.getByTestId('integracao.api-credenciais')).toContainText('erp-api');
    await page.getByTestId('integracao.api-chave').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${prints()}/05d-gerar-credencial-api${nome}.png`, fullPage: true });

    expect(await estado(page)).toEqual([
      ['erp', 'conector', true, SEM_FORMA],
      ['erp-api', 'nuvem', false, ['forma_pagamento']],
    ]);

    // lado da API: nenhum texto do Conector; nova chave e desativar no texto da credencial
    const api = page.locator('section[aria-labelledby="integracao-api"]');
    for (const velho of ['Conector instalado', 'arquivo de configuração', 'Credencial da API do Conector', 'Conector do ERP']) await expect(api).not.toContainText(velho);
    await expect(page.locator('legend', { hasText: 'Bases' })).toHaveCount(0);
    await page.getByTestId('integracao.api-ja-copiei').click();
    await expect(page.getByTestId('integracao.api-sem-bases')).toBeVisible();
    await abrirPainel(page, 'erp-api', true);
    await page.getByTestId('integracao.nova-chave-erp-api').click();
    await expect(page.getByRole('dialog', { name: 'Gerar nova chave para a credencial erp-api?' })).toContainText('Troque a chave no sistema que chama a API.');
    await page.getByTestId('integracao.acao-cancelar').click();
    await page.getByTestId('integracao.desativar-erp-api').click();
    await expect(page.getByRole('dialog', { name: 'Desativar a credencial erp-api?' })).toContainText('As chamadas com esta chave passam a ser recusadas.');
    await page.getByTestId('integracao.acao-cancelar').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('integracao.painel')).toBeHidden();

    // RD-2609: o diálogo do erp lista só as livres para ele (sem Formas de pagamento, que é da erp-api) e nada desabilitado
    await (await acaoDoConector(page, 'erp', 'bases')).click();
    await expect(dialogo.locator('[data-testid^="integracao.bases."]')).toHaveCount(15);
    await expect(dialogo.locator('input[type=checkbox]:disabled')).toHaveCount(0);
    await expect(dialogo.getByTestId('integracao.bases.forma_pagamento')).toHaveCount(0);
    await expect(dialogo).not.toContainText('erp-api');
    await expect(dialogo.locator('fieldset > legend')).toHaveText('Bases');
    await dialogo.getByTestId('integracao.bases-cancelar').click();
    await (await acaoDoConector(page, 'erp-api', 'bases', API)).click();
    const dialogoApi = page.getByRole('dialog', { name: 'Bases da credencial erp-api' });
    await expect(dialogoApi.locator('[data-testid^="integracao.bases."]')).toHaveCount(1);
    await expect(dialogoApi.getByTestId('integracao.bases.forma_pagamento')).toBeChecked();
    // os pedidos já vão pelo erp: a caixa da credencial fica bloqueada
    await expect(dialogoApi.getByTestId('integracao.bases-recebe-pedidos')).toBeDisabled();
    await dialogoApi.getByTestId('integracao.bases-cancelar').click();

    // "Envia os pedidos" editável no diálogo: o erp deixa de enviar (PATCH { entidades, recebe_pedidos }) e a caixa da credencial abre
    await (await acaoDoConector(page, 'erp', 'bases')).click();
    await dialogo.getByTestId('integracao.bases-recebe-pedidos').uncheck();
    await dialogo.getByTestId('integracao.bases-gravar').click();
    await expect(dialogo).toBeHidden();
    expect(await estado(page)).toEqual([
      ['erp', 'conector', false, SEM_FORMA],
      ['erp-api', 'nuvem', false, ['forma_pagamento']],
    ]);
    await (await acaoDoConector(page, 'erp-api', 'bases', API)).click();
    await expect(dialogoApi.getByTestId('integracao.bases-recebe-pedidos')).toBeEnabled();
    await dialogoApi.getByTestId('integracao.bases-cancelar').click();

    // Desativar o erp: a linha fica só com "Reativar"
    await abrirPainel(page, 'erp');
    await page.getByTestId('integracao.desativar-erp').click();
    await page.getByTestId('integracao.acao-confirmar-desativar').click();
    await expect(page.getByTestId('integracao.painel')).toBeHidden();
    await expect(page.getByTestId('integracao.conector.erp')).toContainText('Desativado');
    await expect(await acaoDoConector(page, 'erp', 'reativar')).toHaveText('Reativar');
    await expect(page.getByTestId('integracao.bases-erp')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.screenshot({ path: `${prints()}/05b-integracao${nome}.png`, fullPage: true });

    // Reativar (caso da thathyany): as livres marcadas (sem Formas de pagamento, da erp-api); o erp volta enviando os pedidos; a chave nova uma vez
    await (await acaoDoConector(page, 'erp', 'reativar')).click();
    const reativar = page.getByRole('dialog', { name: 'Reativar o Conector erp?' });
    await expect(reativar.locator('[data-testid^="integracao.bases."]:checked')).toHaveCount(15);
    await expect(reativar.getByTestId('integracao.bases.forma_pagamento')).toHaveCount(0);
    await expect(reativar.getByTestId('integracao.bases-recebe-pedidos')).not.toBeChecked();
    await reativar.getByTestId('integracao.bases-recebe-pedidos').check();
    await expect(reativar.getByTestId('integracao.bases-gravar')).toHaveText('Reativar');
    await reativar.getByTestId('integracao.bases-gravar').click();
    await expect(reativar).toBeHidden();
    const chave = page.getByTestId('integracao.nova-chave-erp.chave');
    await expect(chave).toHaveText(/^mx_falso_/);
    await expect(page.getByTestId('integracao.nova-chave-erp.copiar')).toHaveText('Copiar');
    await expect(page.getByTestId('integracao.conector.erp')).toContainText('Nunca conectou');
    await chave.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${prints()}/05e-reativar${nome}.png`, fullPage: true });
    expect(await estado(page)).toEqual([
      ['erp', 'conector', true, SEM_FORMA],
      ['erp-api', 'nuvem', false, ['forma_pagamento']],
    ]);
    await ctx.close();
  });
}

/** Credencial de API só com a base `fica` (as outras livres desmarcadas). */
async function credencialApi(page: Page, id: string, fica: string, antesDeEsconder?: () => Promise<void>) {
  await page.getByTestId('integracao.api-identificador').fill(id);
  await page.getByTestId('integracao.api-nome').fill(id);
  await expect(page.getByTestId(`integracao.api-bases.${fica}`)).toBeChecked();
  const ids = await page.locator('[data-testid^="integracao.api-bases."]:checked').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-testid') ?? ''));
  for (const t of ids) if (t !== `integracao.api-bases.${fica}`) await page.getByTestId(t).uncheck();
  await expect(page.locator('[data-testid^="integracao.api-bases."]:checked')).toHaveCount(1);
  await page.getByTestId('integracao.api-gerar').click();
  await expect(page.getByTestId('integracao.api-chave')).toHaveText(/^mx_falso_/);
  await antesDeEsconder?.();
  await page.getByTestId('integracao.api-ja-copiei').click();
  // a lista volta do servidor: a base fica ocupada
  await expect(page.getByTestId(`integracao.api-bases.${fica}`)).toHaveCount(0);
}

/**
 * API do BKO para os testes do admin do cliente em `/empresa/integracao` (`EmpresaIntegracaoPage` via `servicoIntegracaoDaEmpresa`):
 * mantém a lista de conectores em memória, gera chaves `mx_falso_<32hex>` (`antiga-api` nasce com `chave_copiavel: false`) e
 * valida senha na cópia (`errada` → 422, `bloqueada` → 429, `certa-123` → 200 `{ chave, prefixo }`).
 */
async function mockBkoIntegracao(page: Page) {
  type Item = {
    id: string;
    conector_id: string;
    nome: string;
    tipo: 'conector' | 'nuvem';
    ativo: boolean;
    recebe_pedidos: boolean;
    aceita_cancelamento: boolean;
    entidades: string[];
    ips_permitidos: string[];
    versao_conector: null;
    situacao_versao: 'sem_politica';
    ultimo_sinal_em: null;
    saude: 'nunca_conectou';
    chave: { prefixo: string; criada_em: string; anterior_prefixo: null; anterior_valida_ate: null; expira_em: null };
    chave_copiavel: boolean;
    criado_em: string;
    chaveEmClaro: string;
  };
  let seq = 0;
  const lista: Item[] = [];
  const modulos = ['core', 'integracao'];
  const novaChave = (conector_id: string) => {
    seq += 1;
    const hex = seq.toString(16).padStart(32, '0');
    return {
      conector_id,
      escopo: 'integracao.v1' as const,
      chave: `mx_falso_${hex}`,
      prefixo: 'mx_falso',
      criada_em: new Date().toISOString(),
      anterior_valida_ate: null,
    };
  };
  const resumo = ({ chaveEmClaro: _segredo, ...r }: Item) => r;

  await page.route('**/api-proxy/**', async (route) => {
    const req = route.request();
    const caminho = new URL(req.url()).pathname.replace(/^\/api-proxy/, '');
    const metodo = req.method();
    if (caminho === '/auth/entrar') return route.fallback();
    if (caminho === '/auth/refresh') return json(route, 200, { access_token: tokenFalsoBko(), token_type: 'Bearer', expires_in: 900 });
    if (caminho === '/me/modulos') {
      return json(route, 200, {
        modulos: modulos.map((id) => ({ id, versao: '1.0.0', parametros: {} })),
        versao_licencas: 'v1',
        calculado_em: new Date().toISOString(),
        modulos_contratados: modulos,
      });
    }
    if (caminho === '/integracao/conectores' && metodo === 'GET') return json(route, 200, { itens: lista.map(resumo) });
    if (caminho === '/integracao/monitor' && metodo === 'GET') {
      return json(route, 200, {
        conectores: [],
        lotes_recentes: [],
        reconciliacoes_pendentes: [],
        fila_pedidos_erp: { pendentes: 0, entregues: 0, confirmados: 0, falhas: 0 },
      });
    }
    if (caminho === '/integracao/conectores' && metodo === 'POST') {
      const body = req.postDataJSON() as { conector_id: string; nome: string; tipo?: 'conector' | 'nuvem'; recebe_pedidos?: boolean; entidades?: string[] };
      const agora = new Date().toISOString();
      const ch = novaChave(body.conector_id);
      const id = `0b6f1a52-5c1e-4c4e-9a43-${String(seq).padStart(12, '0')}`;
      const item: Item = {
        id,
        conector_id: body.conector_id,
        nome: body.nome,
        tipo: body.tipo ?? 'conector',
        ativo: true,
        recebe_pedidos: body.recebe_pedidos ?? true,
        aceita_cancelamento: false,
        entidades: body.entidades ?? [],
        ips_permitidos: [],
        versao_conector: null,
        situacao_versao: 'sem_politica',
        ultimo_sinal_em: null,
        saude: 'nunca_conectou',
        chave: { prefixo: ch.prefixo, criada_em: agora, anterior_prefixo: null, anterior_valida_ate: null, expira_em: null },
        chave_copiavel: body.conector_id !== 'antiga-api',
        criado_em: agora,
        chaveEmClaro: ch.chave,
      };
      lista.push(item);
      return json(route, 201, { conector: resumo(item), chave: ch });
    }
    const mPatch = /^\/integracao\/conectores\/([^/]+)$/.exec(caminho);
    if (mPatch && metodo === 'PATCH') {
      const item = lista.find((x) => x.id === mPatch[1]);
      if (!item) return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Conector não encontrado.' });
      const body = req.postDataJSON() as { entidades?: string[]; recebe_pedidos?: boolean; ativo?: boolean };
      if (body.entidades) item.entidades = body.entidades;
      if (body.recebe_pedidos !== undefined) item.recebe_pedidos = body.recebe_pedidos;
      if (body.ativo !== undefined) item.ativo = body.ativo;
      return json(route, 200, resumo(item));
    }
    const mChave = /^\/integracao\/conectores\/([^/]+)\/chave$/.exec(caminho);
    if (mChave && metodo === 'POST') {
      const item = lista.find((x) => x.id === mChave[1]);
      if (!item) return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Conector não encontrado.' });
      const ch = novaChave(item.conector_id);
      item.chaveEmClaro = ch.chave;
      item.chave_copiavel = true;
      item.chave = { prefixo: ch.prefixo, criada_em: ch.criada_em, anterior_prefixo: null, anterior_valida_ate: null, expira_em: null };
      return json(route, 200, ch);
    }
    const mCopia = /^\/integracao\/conectores\/([^/]+)\/chave\/copia$/.exec(caminho);
    if (mCopia && metodo === 'POST') {
      const item = lista.find((x) => x.id === mCopia[1]);
      if (!item) return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Conector não encontrado.' });
      const { senha } = req.postDataJSON() as { senha: string };
      if (senha === 'errada') return json(route, 422, { codigo: 'SENHA_INCORRETA', mensagem: 'Senha incorreta.' });
      if (senha === 'bloqueada') return json(route, 429, { codigo: 'MUITAS_TENTATIVAS', mensagem: 'Muitas tentativas. Tente de novo em alguns minutos.' });
      if (!item.chave_copiavel) return json(route, 409, { codigo: 'CHAVE_NAO_COPIAVEL', mensagem: 'Sem cifra.' });
      return json(route, 200, { chave: item.chaveEmClaro, prefixo: item.chave.prefixo });
    }
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
}

/**
 * T-0212 (RN-INT-23; spec docs/design/v1044-copiar-chave.md): o painel da credencial com a barra [Copiar chave | Gerar nova chave,
 * Desativar], a senha errada, o bloqueio, a chave copiada (área de transferência) e a chave antiga sem cópia — agora no BKO
 * (`/empresa/integracao`) para `admin@uma.com.br`. Prints 1366 e 390 (escala 1).
 */
for (const [nome, largura] of [['-1366', 1366], ['-390', 390]] as const) {
  test(`copiar a chave no painel da credencial (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 768 : 844 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await mockBkoIntegracao(page);
    await simularEntrada(page);
    await page.goto(urlDoPortal('/entrar'));
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.getByTestId('login.email').fill('admin@uma.com.br');
    await page.getByTestId('login.senha').fill('certa-123');
    await page.getByTestId('login.entrar').click();
    await page.waitForURL(/\/bko$/);
    await page.goto(urlDoPortal('/empresa/integracao'));
    await expect(page).toHaveURL(/^(?!.*\/config).*\/empresa\/integracao$/, { timeout: 60000 });
    await expect(page.getByTestId('integracao.aba')).toBeVisible({ timeout: 60000 });
    await semIndicador(page);
    const shot = (n: string) => page.screenshot({ path: `${prints()}/${n}${nome}.png` });

    // antiga-api: chave sem cifra (modo falso); erp-api: copiável; erp: o Conector com o resto das bases
    // 09: ao gerar, o aviso de copiar agora só na chave sem cópia (RD-3827)
    const aviso = page.getByTestId('integracao.api-credencial').getByText('Copie a chave agora: ela não aparece de novo.');
    await credencialApi(page, 'antiga-api', 'estoque', async () => {
      await expect(aviso).toBeVisible();
      await shot('09-gerar-sem-copia');
    });
    await credencialApi(page, 'erp-api', 'preco', async () => {
      await expect(page.getByTestId('integracao.api-credencial')).toBeVisible();
      await expect(aviso).toHaveCount(0);
      await shot('09-gerar-copiavel');
    });
    await page.getByTestId('integracao.gerar').click();
    await page.getByTestId('integracao.ja-copiei').click();

    // "⋯" só com "Bases"
    await (await acaoDoConector(page, 'erp-api', 'bases', API)).click();
    await page.getByTestId('integracao.bases-cancelar').click();
    await expect(page.getByTestId('integracao.nova-chave-erp-api')).toHaveCount(0);

    // 01: copiável (API)
    const painel = await abrirPainel(page, 'erp-api', true);
    await expect(painel).toContainText('mx_falso••••••••');
    const copiar = page.getByTestId('integracao.api-chave-copiavel.copiar');
    await expect(copiar).toHaveText('Copiar chave');
    const [bCopiar, bGerar, bDesativar] = await Promise.all([copiar.boundingBox(), page.getByTestId('integracao.nova-chave-erp-api').boundingBox(), page.getByTestId('integracao.desativar-erp-api').boundingBox()]);
    expect(bCopiar && bGerar && bDesativar && bCopiar.x < bGerar.x && bGerar.x < bDesativar.x).toBe(true);
    await shot('01-api-copiavel');

    // 04 e 05: senha errada fica no diálogo, no campo, com a senha limpa
    await copiar.click();
    const senha = page.getByTestId('integracao.api-chave-copiavel.dialogo.senha');
    const confirmar = page.getByTestId('integracao.api-chave-copiavel.dialogo.confirmar');
    await expect(confirmar).toBeDisabled();
    await senha.fill('errada');
    await shot('04-confirmar-senha');
    await confirmar.click();
    await expect(page.getByRole('dialog', { name: 'Confirme sua senha' })).toContainText('Senha incorreta.');
    await expect(senha).toHaveValue('');
    await shot('05-senha-incorreta');

    // 06: bloqueado trava o campo e o "Copiar", sem toast (antes da cópia certa: o toast "Chave copiada." dura 6 s e sujava o print)
    await senha.fill('bloqueada');
    await confirmar.click();
    await expect(page.getByRole('dialog', { name: 'Confirme sua senha' })).toContainText('Muitas tentativas. Tente de novo em alguns minutos.');
    await expect(senha).toBeDisabled();
    await expect(confirmar).toBeDisabled();
    await expect(page.getByText('Chave copiada.')).toHaveCount(0);
    await shot('06-bloqueado');
    await page.getByTestId('integracao.api-chave-copiavel.dialogo.cancelar').click();

    // 07: a chave vai para a área de transferência, sem aparecer na tela
    await copiar.click();
    await senha.fill('certa-123');
    await senha.press('Enter');
    await expect(page.getByText('Chave copiada.')).toBeVisible();
    const copiada = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiada).toMatch(/^mx_falso_[0-9a-f]{32}$/);
    await expect(page.locator('body')).not.toContainText(copiada);
    await shot('07-copiada');
    // fecha o toast (dura 6 s): os prints seguintes (08, 02, 03) não podem mostrar "Chave copiada." de sobra
    await page.locator('[aria-live="polite"] > div', { hasText: 'Chave copiada.' }).getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByText('Chave copiada.')).toHaveCount(0);

    // 08: gerar nova chave pela barra
    await page.getByTestId('integracao.nova-chave-erp-api').click();
    await expect(page.getByRole('dialog', { name: 'Gerar nova chave para a credencial erp-api?' })).toBeVisible();
    await shot('08-gerar-nova-chave');
    await page.getByTestId('integracao.acao-cancelar').click();
    await page.keyboard.press('Escape');
    await expect(painel).toBeHidden();

    // 02: o Conector
    await abrirPainel(page, 'erp');
    await expect(page.getByTestId('integracao.chave-copiavel.copiar')).toHaveText('Copiar chave');
    await shot('02-conector-copiavel');
    await page.keyboard.press('Escape');
    await expect(painel).toBeHidden();

    // 03: chave antiga, sem "Copiar chave"; gerar uma vez deixa copiável
    await abrirPainel(page, 'antiga-api', true);
    await expect(painel).toContainText('Gere uma vez para poder copiar depois.');
    await expect(page.getByTestId('integracao.api-chave-copiavel.copiar')).toHaveCount(0);
    await expect(page.getByText('Chave copiada.')).toHaveCount(0);
    await shot('03-nao-copiavel');
    await page.getByTestId('integracao.nova-chave-antiga-api').click();
    await page.getByTestId('integracao.acao-confirmar-chave').click();
    await expect(page.getByTestId('integracao.nova-chave-antiga-api.credencial')).toBeVisible();
    await abrirPainel(page, 'antiga-api', true);
    await expect(page.getByTestId('integracao.api-chave-copiavel.copiar')).toBeEnabled();
    await ctx.close();
  });
}

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`Licenças com plano, time da Macuxi (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await entrarComoTime(page);
    await page.goto(urlDoPortal('/empresa/licencas?empresa=0b6f1a52-5c1e-4c4e-9a43-000000000001'));
    await semIndicador(page);
    const conteudo = page.getByTestId('empresa-pagina.licencas');
    await expect(conteudo).toBeVisible({ timeout: 60000 });
    await expect(conteudo).not.toHaveAttribute('data-sem-plano', 'sim');
    await expect(conteudo).toContainText('Promotor Avulso');
    await page.screenshot({ path: `${prints()}/06b-aba-empresa${nome}.png`, fullPage: true });
    await ctx.close();
  });
}

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`Trocar de plano no Dialog do kit (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await entrarComoTime(page);
    await page.goto(urlDoPortal('/empresa/licencas?empresa=0b6f1a52-5c1e-4c4e-9a43-000000000001'));
    await semIndicador(page);
    await page.getByTestId('empresa-plano.trocar').click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo.getByTestId('empresa-plano.dialogo')).toBeVisible({ timeout: 60000 });
    await expect(dialogo.getByTestId('empresa-plano.confirmar')).toBeDisabled();
    await dialogo.getByTestId('empresa.plano-enterprise').click();
    await expect(dialogo.getByTestId('empresa-plano.confirmar')).toHaveText('Trocar para Enterprise');
    await expect(dialogo.getByTestId('empresa-plano.confirmar')).toBeEnabled();
    // o fim da transição de cor do principal (de desabilitado para habilitado) antes do print
    await page.waitForTimeout(400);
    await expect(dialogo.getByTestId('empresa-plano.total')).toContainText('Total:');
    await page.screenshot({ path: `${prints()}/06d-trocar-plano${nome}.png` });
    if (!nome) {
      // RN-PLA-05: Light abaixo do uso, a frase do contrato embaixo dos planos e o principal desabilitado
      await dialogo.getByTestId('empresa.plano-light').click();
      await expect(dialogo.getByTestId('empresa-plano.erro')).toContainText('Inative');
      await expect(dialogo.getByTestId('empresa-plano.confirmar')).toBeDisabled();
      // o fim da transição de cor do principal (de habilitado para o desabilitado do kit) antes do print
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${prints()}/06d-trocar-plano-abaixo-do-uso.png` });
    }
    // Esc fecha sem gravar
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('empresa-plano.nome')).toHaveText('Plano PME');
    await ctx.close();
  });

  test(`empresa sem plano: só o Acrescentar módulos no cartão (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await entrarComoTime(page);
    await page.goto(urlDoPortal('/empresa/licencas?empresa=0b6f1a52-5c1e-4c4e-9a43-000000000011'));
    await semIndicador(page);
    const conteudo = page.getByTestId('empresa-pagina.licencas');
    await expect(conteudo).toHaveAttribute('data-sem-plano', 'sim', { timeout: 60000 });
    await expect(page.getByTestId('empresa-pagina.modulos')).toHaveText('Vendedor · 10 licenças');
    // o Catálogo é opcional: entra na lista, desmarcado; Core e Integração não aparecem (RD-2617)
    for (const m of ['catalogo', 'gestor', 'pesquisa', 'promotor', 'treinamento']) await expect(page.getByTestId(`empresa.modulo-${m}`)).toBeVisible();
    await expect(page.getByTestId('empresa.modulo-catalogo')).not.toBeChecked();
    await expect(page.getByTestId('empresa.gravar')).toHaveText('Acrescentar módulos');
    for (const t of ['empresa.razao-social', 'empresa.admin', 'empresa.conferir', 'empresa.modulo-vendedor', 'empresa.modulo-core', 'empresa.modulo-integracao']) await expect(page.getByTestId(t)).toHaveCount(0);
    await expect(conteudo).not.toContainText('Administrador da empresa');
    // T-0218: o time da Macuxi não tem o link Baixar os apps (o download dos apps fica na página do BKO)
    await expect(page.getByTestId('empresa-pagina.apps')).toHaveCount(0);
    await page.screenshot({ path: `${prints()}/06a-aba-empresa-sem-plano${nome}.png`, fullPage: true });
    await ctx.close();
  });

  test(`Nova empresa preenchida (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await entrarComoTime(page);
    await page.goto(urlDoPortal('/empresas/nova'));
    await semIndicador(page);
    await page.getByTestId('empresa.cnpj').fill('11.222.333/0001-81');
    await page.getByTestId('empresa.cnpj').blur();
    await expect(page.getByTestId('empresa.cnpj')).toHaveAttribute('data-estado', 'encontrado', { timeout: 60000 });
    await page.getByTestId('empresa.plano-pme').click();
    await page.getByTestId('empresa.adicional-promotor').check();
    await page.getByTestId('empresa.adicional-promotor-qtd').fill('3');
    await page.getByTestId('empresa.adicional-pesquisa').check();
    await page.getByTestId('empresa.adicional-pesquisa-qtd').fill('10');
    await page.getByTestId('empresa.admin-nome').fill('Ana Souza');
    await page.getByTestId('empresa.admin-email').fill('ana@uma.com.br');
    await page.getByTestId('empresa.admin-senha').fill('Norte#2026');
    await expect(page.getByTestId('empresa.total')).toHaveText('Total: R$ 1.537,00/mês');
    await page.screenshot({ path: `${prints()}/03b-nova-empresa${nome}.png`, fullPage: true });
    if (!nome) {
      await page.getByTestId('empresa.ciclo-anual').click();
      await expect(page.getByTestId('empresa.total')).toContainText('/ano');
      await page.screenshot({ path: `${prints()}/03b-nova-empresa-anual.png`, fullPage: true });
    }
    await ctx.close();
  });
}

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`Entrar: logo a 104 px com 14 px de folga (MC-0022) (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 800 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await simularEntrada(page);
    await page.goto(urlDoPortal('/entrar'));
    await semIndicador(page);
    const logo = page.getByAltText('Macuxi Força de Vendas');
    await expect(logo).toBeVisible({ timeout: 60000 });
    expect((await logo.boundingBox())?.width).toBe(104);
    await page.screenshot({ path: `${prints()}/01-entrar${nome}.png` });
    await ctx.close();
  });
}
