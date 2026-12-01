/**
 * e2e do "Zerar dados" (ADR 0068; RN-PLA-12) no portal config., modo falso: o item no menu "⋯" ao lado do Excluir, o diálogo com a
 * prévia calculando (o worker conta) e depois por grupo, o código e a senha, o andamento e o concluído; e (desenho §6.4, R-20261124-090510)
 * a tabela "Conectores" no topo de Empresa › Integração e, abaixo (T-0214), a tabela por entidade com "Reprocessar" e "Zerar dados" no "⋯", o
 * "Leva junto:" da cascata e o resultado com o lote e os comandos de reenvio. Prints em
 * docs/prints/zerar-dados, 1280 e 390 px (escala 2). E (T-0215) o "Visualizar log" no "⋯" da aba Dados: o histórico de lotes da
 * entidade e o "Ver erros" de um lote, sem outra tabela de lotes na aba; prints em docs/prints/t0215-visualizar-log, 1366 e 390 px.
 * Roda contra o `next dev` com `NEXT_PUBLIC_PORTAL_FALSO=1`, no `config.localhost` e no `fdv.localhost/config` (projetos do
 * `playwright.config.mjs`; ADR 0071).
 */
import { expect, test } from '@playwright/test';

import { urlDoPortal, pastaDosPrints } from './enderecos';

/** Prints com `E2E_PRINTS=1` (ver `enderecos.ts`). */
const prints = () => pastaDosPrints('zerar-dados');

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`Zerar dados: menu, prévia, andamento e concluído (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(urlDoPortal('/entrar'));
    await page.getByTestId('entrar.email').fill('time@macuxi.com.br');
    await page.getByTestId('entrar.senha').fill('certa-123');
    await page.getByTestId('entrar.entrar').click();
    await expect(page).toHaveURL(/\/empresas/, { timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    // o primeiro clique pode chegar antes da hidratação: repete até o menu abrir
    const abrirMenu = () =>
      expect(async () => {
        // a rolagem até o botão fecha o menu (MenuAcoes sai no scroll): rola antes, depois clica
        await page.getByTestId('empresas.acoes-AM2290').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        if (await page.getByTestId('empresas.zerar-AM2290').isVisible()) return;
        await page.getByTestId('empresas.acoes-AM2290').click();
        await expect(page.getByTestId('empresas.zerar-AM2290')).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 30000 });

    await abrirMenu();
    await page.screenshot({ animations: 'disabled', path: `${prints()}/01-menu${nome}.png` });

    await page.getByTestId('empresas.zerar-AM2290').click();
    // a prévia é do worker: o giro até ficar pronta, sem campos nem confirmar
    await expect(page.getByTestId('empresa-zerar.calculando')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('empresa-zerar.codigo')).toHaveCount(0);
    await expect(page.getByTestId('empresa-acao.confirmar')).toHaveCount(0);
    await page.screenshot({ animations: 'disabled', path: `${prints()}/02-calculando${nome}.png` });
    await expect(page.getByTestId('empresa-zerar.previa')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('empresa-zerar.grupo-usuarios')).toHaveText('Usuários não administradores18');
    await expect(page.getByRole('dialog')).toContainText('Mantém: empresa, plano, administradores, perfis, parâmetros e conectores.');
    await expect(page.getByTestId('empresa-acao.confirmar')).toBeDisabled();
    await page.getByTestId('empresa-zerar.codigo').fill('am2290');
    await page.getByTestId('empresa-zerar.senha').fill('certa-123');
    await expect(page.getByTestId('empresa-acao.confirmar')).toBeEnabled();
    await page.screenshot({ animations: 'disabled', path: `${prints()}/02-previa${nome}.png` });

    await page.getByTestId('empresa-acao.confirmar').click();
    await expect(page.getByTestId('empresa-zerar.andamento')).toContainText('Em andamento…');
    await page.screenshot({ animations: 'disabled', path: `${prints()}/03-andamento${nome}.png` });

    await expect(page.getByTestId('empresa-zerar.concluido')).toHaveText('20.137 linhas apagadas.', { timeout: 20000 });
    await page.screenshot({ animations: 'disabled', path: `${prints()}/04-concluido${nome}.png` });

    // a empresa sem dados: só a linha e "Fechar"
    await page.getByTestId('empresa-acao.cancelar').click();
    await abrirMenu();
    await page.getByTestId('empresas.zerar-AM2290').click();
    await expect(page.getByTestId('empresa-zerar.vazio')).toHaveText('Não há dados para zerar.');
    await expect(page.getByTestId('empresa-acao.confirmar')).toHaveCount(0);
    await expect(page.getByTestId('empresa-acao.cancelar')).toHaveText('Fechar');
    await ctx.close();
  });
}

const UMA = '0b6f1a52-5c1e-4c4e-9a43-000000000001';

for (const [nome, largura] of [['', 1280], ['-celular', 390]] as const) {
  test(`Conectores no topo da Integração; aba Dados com Reprocessar e Zerar dados por entidade (${largura} px)`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(urlDoPortal('/entrar'));
    await page.getByTestId('entrar.email').fill('time@macuxi.com.br');
    await page.getByTestId('entrar.senha').fill('certa-123');
    await page.getByTestId('entrar.entrar').click();
    await expect(page).toHaveURL(/\/empresas/, { timeout: 60000 });
    // T-0214: a ficha antiga leva a Empresa › Integração da empresa (com a tabela por entidade abaixo das conexões)
    await page.goto(urlDoPortal(`/empresas/${UMA}#dados`));
    await expect(page).toHaveURL(/\/empresa\/integracao$/, { timeout: 60000 });
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });

    // Integração: "Conectores" no topo, antes das seções Conector e API, uma tabela só (RD-3550); nada por entidade nesta aba
    const integracao = page.getByTestId('integracao.aba');
    const topo = integracao.getByTestId('integracao.topo');
    await expect(topo.getByText('Nenhum Conector.')).toBeVisible({ timeout: 60000 });
    await page.getByTestId('integracao.gerar').click();
    await page.getByTestId('integracao.ja-copiei').click();
    const erp = topo.getByTestId('integracao.conector.erp');
    await expect(erp).toContainText('Nunca conectou');
    const yTopo = (await topo.boundingBox())!.y;
    const yConector = (await page.locator('#integracao-conector').boundingBox())!.y;
    expect(yTopo).toBeLessThan(yConector);
    await expect(integracao.locator('table[data-testid="integracao.conectores"]')).toHaveCount(1);
    // o time da Macuxi vê o Último sinal em toda largura (no quadro estreito, a tabela rola de lado); "Monitor" não aparece mais
    await expect(topo.getByText('Último sinal', { exact: true })).toBeVisible();
    for (const fora of ['Monitor', 'Cargas recentes', 'Dados no Hub']) await expect(integracao.getByText(fora, { exact: true })).toHaveCount(0);
    await expect(integracao.getByTestId('dados.entidades')).toHaveCount(0);
    await topo.screenshot({ animations: 'disabled', path: `${prints()}/05-conectores${nome}.png` });

    // Dados por entidade: uma tabela só, abaixo das conexões, na mesma tela
    await expect(page.getByTestId('dados.entidades')).toBeVisible({ timeout: 60000 });
    const dados = page.getByTestId('dados.aba');
    await expect(dados.getByTestId('dados.entidade.estoque')).toBeVisible({ timeout: 60000 });
    await expect(dados.locator('table')).toHaveCount(1);
    // todas as colunas em toda largura ("Corrigir no ERP" inclusive): no quadro estreito, a tabela rola de lado em vez de esconder
    await expect(dados.getByText('Corrigir no ERP', { exact: true })).toBeVisible();
    // a página não passa da tela: a área de rolagem da tabela cabe nela e só ela rola de lado (no celular, rola; no largo, não precisa)
    const rolagem = await dados.getByTestId('dados.entidades').evaluate((tabela) => {
      let el: HTMLElement | null = tabela.parentElement;
      while (el && !['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) el = el.parentElement;
      const area = (el ?? tabela).getBoundingClientRect();
      return {
        direita: area.right,
        rola: el ? el.scrollWidth - el.clientWidth : 0,
        pagina: document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth,
      };
    });
    expect(rolagem.direita).toBeLessThanOrEqual(largura);
    expect(rolagem.pagina).toBeLessThanOrEqual(0);
    if (largura < 500) expect(rolagem.rola).toBeGreaterThan(0);
    // os nomes mais largos saem inteiros na célula da Entidade: o texto (não o bloco que quebra por palavra) sem corte e com folga ≥ 4 px da borda útil
    for (const nomeEntidade of ['Endereços de clientes', 'Formas de pagamento']) {
      const celula = dados.getByTestId('dados.entidades').locator('td', { hasText: new RegExp(`^${nomeEntidade}$`) }).first();
      await expect(celula).toBeVisible();
      const { folga, esquerda, corte } = await celula.evaluate((td) => {
        const r = document.createRange();
        const textos = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        let primeiro: Node | null = null;
        let ultimo: Node | null = null;
        for (let n = textos.nextNode(); n; n = textos.nextNode()) {
          if (!n.textContent?.trim()) continue;
          primeiro ??= n;
          ultimo = n;
        }
        r.setStart(primeiro!, 0);
        r.setEnd(ultimo!, ultimo!.textContent!.length);
        const t = r.getBoundingClientRect();
        const c = td.getBoundingClientRect();
        const st = getComputedStyle(td);
        let corte = 0;
        for (let el: Element | null = primeiro!.parentElement; el && el !== td.parentElement; el = el.parentElement) corte = Math.max(corte, el.scrollWidth - el.clientWidth);
        return { folga: c.right - parseFloat(st.paddingRight) - t.right, esquerda: t.left - (c.left + parseFloat(st.paddingLeft)), corte };
      });
      expect(corte).toBe(0);
      expect(esquerda).toBeGreaterThanOrEqual(0);
      expect(folga).toBeGreaterThanOrEqual(4);
    }
    // os selos mais largos da Situação ("Com falha" e "Sem dados") saem inteiros: texto sem corte e ≥ 4 px da borda direita da célula
    const selos = dados.getByText(/^(Com falha|Sem dados)$/);
    await expect(selos.first()).toBeVisible();
    for (const selo of await selos.all()) {
      const { corte, esquerda, direita } = await selo.evaluate((el) => {
        const s = el.getBoundingClientRect();
        const c = el.closest('td')!.getBoundingClientRect();
        return { corte: el.scrollWidth - el.clientWidth, esquerda: s.left - c.left, direita: c.right - s.right };
      });
      expect(corte).toBe(0);
      expect(esquerda).toBeGreaterThanOrEqual(0);
      expect(direita).toBeGreaterThanOrEqual(4);
    }
    // "⋯" em toda entidade com o que fazer (com ou sem lote recente); RD-2678: a linha sem dados diz "Sem dados" uma vez só, no selo da Situação (visível em toda largura)
    for (const e of ['produto', 'estoque', 'cliente']) await expect(dados.getByTestId(`dados.entidades.acoes.${e}`)).toBeVisible();
    await expect(dados.getByTestId('dados.entidades.acoes.filial')).toHaveCount(0);
    await expect(dados.getByTestId('dados.entidade.filial')).toContainText('Sem dados');
    await expect(dados.getByTestId('dados.entidade.filial')).not.toContainText('—');
    await page.screenshot({ animations: 'disabled', fullPage: true, path: `${prints()}/05-dados${nome}.png` });

    // a tabela fica abaixo das conexões: rola antes de abrir o "⋯" (rolar fecha o menu) e repete até ele abrir
    const abrirAcoes = (entidade: string) =>
      expect(async () => {
        await dados.getByTestId(`dados.entidades.acoes.${entidade}`).scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        if (!(await page.getByTestId(`dados.entidade.zerar.${entidade}`).isVisible())) await dados.getByTestId(`dados.entidades.acoes.${entidade}`).click();
        await expect(page.getByTestId(`dados.entidade.zerar.${entidade}`)).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 30000 });

    // Reprocessar (Produtos com falha): o menu tem Reprocessar e Zerar dados; depois, a linha fica "Em dia" e o menu só com Zerar
    await abrirAcoes('produto');
    await page.getByTestId('dados.entidade.reprocessar.produto').click();
    await expect(page.getByText('Reprocessamento iniciado.')).toBeVisible({ timeout: 20000 });
    await expect(dados.getByTestId('dados.entidade.produto')).toContainText('Em dia', { timeout: 20000 });
    await expect(dados.getByTestId('dados.entidade.produto')).not.toContainText('Com falha');
    await abrirAcoes('produto');
    await expect(page.getByTestId('dados.entidade.reprocessar.produto')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Zerar dados de Clientes: o diálogo leva junto os Endereços
    await expect(async () => {
      if (!(await page.getByTestId('empresa-zerar.dialogo').isVisible())) {
        if (!(await page.getByTestId('dados.entidade.zerar.cliente').isVisible())) await dados.getByTestId('dados.entidades.acoes.cliente').click();
        await page.getByTestId('dados.entidade.zerar.cliente').click({ timeout: 2000 });
      }
      await expect(page.getByTestId('empresa-zerar.previa')).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 30000 });
    await expect(page.getByRole('dialog')).toContainText('Zerar Clientes de Distribuidora Uma Ltda?');
    await expect(page.getByTestId('empresa-zerar.entidades')).toHaveText('Leva junto:Endereços de clientes');
    await page.getByTestId('empresa-zerar.codigo').fill('distribuidora-uma');
    await page.getByTestId('empresa-zerar.senha').fill('certa-123');
    await expect(page.getByTestId('empresa-acao.confirmar')).toBeEnabled();
    await page.screenshot({ animations: 'disabled', path: `${prints()}/06-entidade${nome}.png` });

    await page.getByTestId('empresa-acao.confirmar').click();
    await expect(page.getByTestId('empresa-zerar.concluido')).toHaveText('5.030 linhas apagadas.', { timeout: 20000 });
    await expect(page.getByTestId('empresa-zerar.reenvio')).toContainText('conector carga-completa cliente');
    await expect(page.getByTestId('empresa-zerar.reenvio')).toContainText('conector carga-completa cliente_endereco');
    await expect(page.getByTestId('empresa-zerar.lote')).toContainText(/Lote \d{8}T\d{6}Z-[0-9a-f]{8}/);
    await page.screenshot({ animations: 'disabled', path: `${prints()}/07-resultado${nome}.png` });

    // a tabela recarrega: Clientes e Endereços saem (sem lote nem registro) e ficam sem "⋯"
    await page.getByTestId('empresa-acao.cancelar').click();
    await expect(dados.getByTestId('dados.entidades.acoes.cliente')).toHaveCount(0, { timeout: 20000 });
    await expect(dados.getByTestId('dados.entidades.acoes.cliente_endereco')).toHaveCount(0);
    await expect(dados.getByTestId('dados.entidade.cliente')).toContainText('Sem dados');
    await expect(dados.getByTestId('dados.entidades.acoes.produto')).toHaveCount(1);
    await ctx.close();
  });
}

for (const largura of [1366, 390] as const) {
  test(`Visualizar log na aba Dados: histórico da entidade e Ver erros, uma tabela só na aba (${largura} px)`, async ({ browser }) => {
    const pasta = pastaDosPrints('t0215-visualizar-log');
    const ctx = await browser.newContext({ viewport: { width: largura, height: largura > 500 ? 900 : 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(urlDoPortal('/entrar'));
    await page.getByTestId('entrar.email').fill('time@macuxi.com.br');
    await page.getByTestId('entrar.senha').fill('certa-123');
    await page.getByTestId('entrar.entrar').click();
    await expect(page).toHaveURL(/\/empresas/, { timeout: 60000 });
    await page.goto(urlDoPortal(`/empresas/${UMA}`));
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    await expect(async () => {
      await page.getByTestId('empresa-pagina.aba-dados').click();
      await expect(page.getByTestId('dados.entidades')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });
    const dados = page.getByTestId('dados.aba');
    // a tabela da aba (fora do diálogo do log): uma só
    const tabelasDaAba = dados.locator('table:not([role="dialog"] table)');
    await expect(dados.getByTestId('dados.entidade.produto')).toContainText('Com falha', { timeout: 60000 });
    await expect(tabelasDaAba).toHaveCount(1);
    for (const fora of ['Lotes da entidade', 'Histórico']) await expect(dados.getByText(fora, { exact: true })).toHaveCount(0);
    await page.screenshot({ animations: 'disabled', fullPage: true, path: `${pasta}/01-aba-dados-${largura}.png` });

    // sem lote recebido (Estoque: só dados no Hub), o "⋯" não traz "Visualizar log"
    await dados.getByTestId('dados.entidades.acoes.estoque').click();
    await expect(page.getByTestId('dados.entidade.zerar.estoque')).toBeVisible();
    await expect(page.getByTestId('dados.entidade.log.estoque')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Produtos: "Visualizar log" é a primeira ação, antes de Reprocessar e Zerar dados
    await expect(async () => {
      if (!(await page.getByTestId('dados.entidade.log.produto').isVisible())) await dados.getByTestId('dados.entidades.acoes.produto').click();
      await expect(page.getByTestId('dados.entidade.log.produto')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });
    const itens = page.getByRole('menuitem');
    await expect(itens).toHaveText(['Visualizar log', 'Reprocessar', 'Zerar dados']);
    await page.getByTestId('dados.entidade.log.produto').click();

    // o log: título da entidade, os 2 lotes (o que falhou e o concluído), Com erro e "Ver erros" só no que falhou
    const log = page.getByRole('dialog');
    await expect(log).toContainText('Log — Produtos');
    const historico = page.getByTestId('integracao.historico.lotes');
    await expect(historico.locator('tbody tr')).toHaveCount(2);
    await expect(historico).toContainText('Falhou');
    await expect(page.getByTestId('integracao.lote.ver-erros.0b6f0c3e-0001-4a00-8000-000000000001')).toBeVisible();
    await expect(page.getByTestId('integracao.lote.ver-erros.0b6f0c3e-0001-4a00-8000-000000000002')).toHaveCount(0);
    await expect(page.getByTestId('integracao.historico.reprocessar')).toHaveText('Reprocessar o lote');
    await expect(tabelasDaAba).toHaveCount(1);
    await page.screenshot({ animations: 'disabled', path: `${pasta}/02-log-${largura}.png` });

    // Ver erros: código do registro e motivo legível por linha, sem dado pessoal; fechar volta ao log
    await page.getByTestId('integracao.lote.ver-erros.0b6f0c3e-0001-4a00-8000-000000000001').click();
    const detalhe = page.getByTestId('integracao.lote-detalhe');
    await expect(detalhe).toContainText('Nó do catálogo ainda não chegou.', { timeout: 20000 });
    await expect(detalhe).toContainText('P1000 · catalogo_no · referencia_ausente');
    await expect(detalhe).not.toContainText(/\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
    await page.screenshot({ animations: 'disabled', path: `${pasta}/03-erros-${largura}.png` });
    await page.keyboard.press('Escape');
    await expect(detalhe).toHaveCount(0);
    await expect(page.getByText('Log — Produtos')).toBeVisible();

    // em andamento (Vendedores): o log traz o lote recebido agora, sem linhas, com "Cancelar"
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await dados.getByTestId('dados.entidades.acoes.vendedor').click();
    await page.getByTestId('dados.entidade.log.vendedor').click();
    await expect(page.getByRole('dialog')).toContainText('Log — Vendedores');
    await expect(page.getByTestId('integracao.lote.cancelar.0b6f0c3e-0001-4a00-8000-000000000008')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tabelasDaAba).toHaveCount(1);
    await ctx.close();
  });
}
