/**
 * Kit do cadastro do BKO (T-0213 e T-0224 itens 4, 14 e P4b; docs/design/componentes.md §5.7 e §5.7.1; manual da marca
 * §4.2 e §4.3) medido no Chrome, a 1366 e a 390 px, sobre a página mínima de `pagina.ts` (sem shell, sem API). Critérios:
 * janela 640/960, tela cheia a 390, foco preso, Esc/X com "Descartar as alterações?", foco de volta ao "Editar", rodapé fixo
 * sem cobrir a última linha, coluna "Ações" (o "Ações ▾" em toda linha, na mesma posição e presa à direita; "Editar"
 * escrito ao lado só a partir de 768 px e com outra ação, e 1º item do menu; sozinho, só no menu), 1ª coluna presa,
 * "Abrir" do `aoAbrir`, sem resumo embaixo do nome, "Ações ▾" pelo teclado, P4b no rodapé, alvo ≥ 44 px a 390, aba ativa
 * com 3 px, ConfirmarExclusao com a ação à esquerda, aviso de salvo sem sombra e acima do rodapé.
 *
 * Rodar: `MACUXI_PW_CANAL=chrome pnpm test:e2e tests/e2e/kit-cadastro` (`MACUXI_KIT_RAIZ` = checkout do kit;
 * `E2E_PRINT_DIR` grava os prints).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { montarPagina } from './montar';

let url = '';
test.beforeAll(async () => {
  url = await montarPagina();
});

const VIEW = { largo: { width: 1366, height: 768 }, estreito: { width: 390, height: 844 } } as const;

async function abrirPagina(page: Page, tela: keyof typeof VIEW, tamanho: 'media' | 'grande' = 'media', aoAbrir = false) {
  await page.setViewportSize(VIEW[tela]);
  await page.goto(`${url}?tamanho=${tamanho}${aoAbrir ? '&abrir=1' : ''}`);
  await expect(page.getByTestId('tabela')).toBeVisible();
}

/**
 * Abre a edição da linha: a 1366 pelo "Editar" escrito; a 390 a escrita fica oculta e o caminho é o 1º item do "Ações ▾"
 * (`editar.<k>.menu`).
 */
async function editarLinha(page: Page, tela: keyof typeof VIEW, k: string) {
  if (tela === 'largo') return page.getByTestId(`editar.${k}`).click();
  await expect(page.getByTestId(`editar.${k}`)).toBeHidden();
  await page.getByTestId(`tabela.acoes.${k}`).click();
  const item = page.getByTestId(`editar.${k}.menu`);
  await expect(page.getByRole('menu').getByRole('menuitem').first()).toHaveText('Editar');
  await item.click();
}

const janela = (page: Page) => page.getByTestId('janela');
const caixa = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error('sem caixa');
  return b;
};
const estilo = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const focoDentroDaJanela = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[data-testid="janela"]'));

async function print(page: Page, nome: string) {
  if (process.env.E2E_PRINT_DIR) await page.screenshot({ path: path.join(process.env.E2E_PRINT_DIR, `${nome}.png`) });
}

test.describe('T-0213 — kit do cadastro', () => {
  test('janela média 640 px e grande 960 px a 1366, centrada, cabeçalho branco', async ({ page }) => {
    for (const [tamanho, largura] of [['media', 640], ['grande', 960]] as const) {
      await abrirPagina(page, 'largo', tamanho);
      await page.getByTestId('editar.t1').click();
      const b = await caixa(janela(page));
      expect(b.width).toBe(largura);
      expect(Math.abs(b.x + b.width / 2 - 683)).toBeLessThanOrEqual(1);
      expect(await estilo(janela(page).locator('> div').first(), 'background-color')).toBe('rgb(255, 255, 255)');
      await print(page, `janela-${tamanho}-1366`);
    }
  });

  test('tela cheia a 390 px, cabeçalho Azul noite, rodapé da janela à vista', async ({ page }) => {
    await abrirPagina(page, 'estreito');
    await editarLinha(page, 'estreito', 't1');
    const b = await caixa(janela(page));
    expect(b).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect(await estilo(janela(page).locator('> div').first(), 'background-color')).toBe('rgb(30, 51, 80)');
    const salvar = await caixa(page.getByTestId('janela.salvar'));
    expect(salvar.y + salvar.height).toBeLessThanOrEqual(844);
    await print(page, 'janela-390');
    // aberta pelo menu, o foco volta ao "Ações ▾" da linha ao fechar
    await page.keyboard.press('Escape');
    await expect(janela(page)).toHaveCount(0);
    await expect(page.getByTestId('tabela.acoes.t1')).toBeFocused();
  });

  test('foco: abre no 1º campo da aba ativa, Tab e Shift+Tab presos, volta ao "Editar" ao fechar', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await page.getByTestId('editar.t4').click();
    await expect(page.getByTestId('campo.nome')).toBeFocused();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await focoDentroDaJanela(page)).toBe(true);
    }
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await focoDentroDaJanela(page)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(janela(page)).toHaveCount(0);
    await expect(page.getByTestId('editar.t4')).toBeFocused();
  });

  test('Esc e X: sem alteração fecham; com alteração pedem "Descartar as alterações?"', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await page.getByTestId('editar.t1').click();
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(janela(page)).toHaveCount(0);

    await page.getByTestId('editar.t1').click();
    await page.getByTestId('campo.nome').fill('Novo nome');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Descartar as alterações?' })).toBeVisible();
    await expect(janela(page)).toBeVisible();
    // Descartar à esquerda, Cancelar ao lado (F12)
    const desc = await caixa(page.getByTestId('janela.descartar'));
    const cont = await caixa(page.getByTestId('janela.continuar'));
    expect(desc.x).toBeLessThan(cont.x);
    await page.getByTestId('janela.continuar').click();
    await expect(page.getByTestId('campo.nome')).toBeFocused();
    await expect(page.getByTestId('campo.nome')).toHaveValue('Novo nome');

    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByRole('dialog', { name: 'Descartar as alterações?' })).toBeVisible();
    await page.getByTestId('janela.descartar').click();
    await expect(janela(page)).toHaveCount(0);
    await expect(page.getByTestId('editar.t1')).toBeFocused();
  });

  for (const tela of ['largo', 'estreito'] as const) {
    test(`rodapé fixo (${tela}): não cobre a última linha, sem sombra; aviso de salvo acima dele, borda sem sombra`, async ({ page }) => {
      await abrirPagina(page, tela);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const rodape = page.getByTestId('cadastro.rodape');
      const r = await caixa(rodape);
      expect(r.y + r.height).toBeCloseTo(VIEW[tela].height, 0);
      const ultima = await caixa(page.getByTestId('linha.t40'));
      expect(ultima.y + ultima.height).toBeLessThanOrEqual(r.y);
      expect(await estilo(rodape, 'box-shadow')).toBe('none');
      await print(page, `lista-fim-${tela}`);

      await editarLinha(page, tela, 't40');
      await page.getByTestId('janela.salvar').click();
      const aviso = page.getByText('Transportadora salva');
      await expect(aviso).toBeVisible();
      const quadro = aviso.locator('xpath=ancestor::div[contains(@class,"pointer-events-auto")]');
      const a = await caixa(quadro);
      expect(a.y + a.height).toBeLessThanOrEqual(r.y);
      expect(await estilo(quadro, 'box-shadow')).toBe('none');
      expect(await estilo(quadro, 'border-top-width')).toBe('1px');
      expect(await estilo(quadro, 'border-top-color')).toBe('rgb(29, 107, 79)');
      await print(page, `aviso-salvo-${tela}`);
    });
  }

  test('coluna "Ações": "Ações ▾" em toda linha, na mesma posição; "Editar" ao lado só a partir de 768 px e só com outra ação (1 ação, sem Editar, só Editar, nome longo)', async ({ page }) => {
    const comMenu = ['t1', 't2', 't3', 't4', 't5', 't40'];
    for (const tela of ['largo', 'estreito'] as const) {
      await abrirPagina(page, tela);
      await expect(page.locator('th[data-coluna="acoes"]')).toHaveText('Ações');
      // "Ações ▾" em toda linha, inclusive com 1 só outra ação (t2), sem "Editar" (t3) e só com "Editar" (t5; decisão 13)
      const acoes = await Promise.all(comMenu.map((k) => caixa(page.getByTestId(`tabela.acoes.${k}`))));
      for (const a of acoes) expect(a.x, `${tela}: "Ações ▾" fora do lugar`).toBeCloseTo(acoes[0]!.x, 0);
      await expect(page.getByTestId('editar.t3')).toHaveCount(0);
      // só com "Editar" (t5): nada escrito ao lado; o "Editar" é o item único do "Ações ▾" e abre a janela
      await expect(page.getByTestId('editar.t5')).toHaveCount(0);
      await expect(page.getByTestId('editar.t5.menu')).toHaveCount(0);
      await page.getByTestId('tabela.acoes.t5').click();
      const itens = page.getByRole('menu').getByRole('menuitem');
      await expect(itens).toHaveCount(1);
      await expect(itens.first()).toHaveText('Editar');
      await page.getByTestId('editar.t5').click();
      await expect(janela(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(janela(page)).toHaveCount(0);
      if (tela === 'largo') {
        const editar = await Promise.all(['t1', 't2', 't4', 't40'].map((k) => caixa(page.getByTestId(`editar.${k}`))));
        for (const e of editar) expect(e.x).toBeCloseTo(editar[0]!.x, 0);
        // escrito ao lado do "Ações ▾", na mesma altura
        expect(editar[0]!.x + editar[0]!.width).toBeLessThanOrEqual(acoes[0]!.x);
        expect(editar[0]!.y + editar[0]!.height / 2).toBeCloseTo(acoes[0]!.y + acoes[0]!.height / 2, 0);
      } else {
        for (const k of ['t1', 't2', 't4', 't40']) await expect(page.getByTestId(`editar.${k}`)).toBeHidden();
      }
      // sem resumo embaixo do nome (decisão 1 do item 4): o CNPJ aparece uma vez só, na coluna dele
      const linha = (await page.getByTestId('linha.t1').innerText()).split('12.345.678/0001-00');
      expect(linha).toHaveLength(2);
    }
  });

  test('rolagem lateral a 390: 1ª coluna e "Ações" presas, as do meio rolam; a 1366 "Ações" presa à direita', async ({ page }) => {
    for (const tela of ['largo', 'estreito'] as const) {
      await abrirPagina(page, tela);
      const celulaAcoes = page.getByTestId('linha.t4').locator('td[data-coluna="acoes"]');
      expect(await estilo(celulaAcoes, 'position')).toBe('sticky');
      expect(await estilo(page.getByTestId('linha.t4').locator('td').first(), 'position')).toBe('sticky');
      const quadro = page.locator('[data-rolagem]');
      const q = await caixa(quadro);
      const a = await caixa(celulaAcoes);
      expect(a.x + a.width).toBeCloseTo(q.x + q.width, 0);
      if (tela === 'largo') continue;
      const medidas = await quadro.evaluate((el) => ({ largura: el.scrollWidth, visivel: el.clientWidth }));
      expect(medidas.largura, JSON.stringify(medidas)).toBeGreaterThan(medidas.visivel);
      const nome = page.getByTestId('linha.t4').locator('td').first();
      const cnpj = page.getByTestId('linha.t4').locator('td').nth(1);
      const antes = { nome: await caixa(nome), cnpj: await caixa(cnpj), acoes: a };
      await quadro.evaluate((el) => el.scrollTo({ left: 120 }));
      await expect.poll(() => quadro.evaluate((el) => el.scrollLeft)).toBe(120);
      expect((await caixa(nome)).x).toBeCloseTo(antes.nome.x, 0);
      expect((await caixa(celulaAcoes)).x).toBeCloseTo(antes.acoes.x, 0);
      expect((await caixa(cnpj)).x).toBeCloseTo(antes.cnpj.x - 120, 0);
      await print(page, 'rolagem-lateral-390');
    }
  });

  test('`aoAbrir` com outras ações: "Abrir" escrito a 1366 e 1º item do "Ações ▾" (teclado chega; WCAG 2.1.1)', async ({ page }) => {
    await abrirPagina(page, 'largo', 'media', true);
    const abrirEscrito = page.getByTestId('tabela.abrir.t3');
    await expect(abrirEscrito).toHaveText('Abrir');
    await abrirEscrito.focus();
    await page.keyboard.press('Enter');
    await expect(janela(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(janela(page)).toHaveCount(0);
    // com "Editar" (acaoPrincipal), o "Abrir" não aparece: o aoAbrir fica no clique da linha
    await expect(page.getByTestId('tabela.abrir.t1')).toHaveCount(0);

    await abrirPagina(page, 'estreito', 'media', true);
    await expect(page.getByTestId('tabela.abrir.t3')).toBeHidden();
    await page.getByTestId('tabela.acoes.t3').click();
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Abrir', 'Duplicar', 'Excluir']);
    await page.getByTestId('tabela.abrir.t3.menu').click();
    await expect(janela(page)).toBeVisible();
  });

  test('"Ações ▾": abre pelo teclado, ↑ ↓ Home End, Esc fecha e o foco volta ao botão', async ({ page }) => {
    await abrirPagina(page, 'largo');
    const botao = page.getByTestId('tabela.acoes.t4');
    await expect(botao).toHaveAccessibleName('Ações de Transportadora 4');
    await botao.focus();
    await page.keyboard.press('Enter');
    await expect(botao).toHaveAttribute('aria-expanded', 'true');
    // "Editar" (a principal) é o 1º item; o perigo, por último
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Editar', 'Duplicar', 'Excluir']);
    await expect(page.getByTestId('editar.t4.menu')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('duplicar.t4')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('editar.t4.menu')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('editar.t4.menu')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(botao).toBeFocused();
    // Enter no item escolhe: o "Editar" do menu abre a janela
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(janela(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(janela(page)).toHaveCount(0);
    // Com 1 outra ação só, "Ações ▾" do mesmo jeito (decisão 13): Editar e Excluir, este em vermelho; nada escrito fora do menu
    await expect(page.getByTestId('excluir.t2')).toHaveCount(0);
    await page.getByTestId('tabela.acoes.t2').click();
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Editar', 'Excluir']);
    expect(await estilo(page.getByTestId('excluir.t2'), 'color')).toBe('rgb(168, 38, 27)');
    await page.keyboard.press('Escape');
    // P4b: as linhas têm "Ações ▾", então as 2 ações da página vão no "Ações ▾" do rodapé
    await expect(page.getByTestId('cadastro.rodape.acoes')).toHaveAttribute('aria-haspopup', 'menu');
    await expect(page.getByTestId('cadastro.rodape.acoes.csv')).toHaveCount(0);
  });

  test('ConfirmarExclusao: título com a ação e o nome; Excluir à esquerda e Cancelar ao lado', async ({ page }) => {
    for (const tela of ['largo', 'estreito'] as const) {
      await abrirPagina(page, tela);
      await page.getByTestId('tabela.acoes.t4').click();
      await page.getByTestId('excluir.t4').click();
      await expect(page.getByRole('dialog', { name: 'Excluir a transportadora Transportadora 4?' })).toBeVisible();
      const ok = await caixa(page.getByTestId('confirmar-exclusao.confirmar'));
      const cancelar = await caixa(page.getByTestId('confirmar-exclusao.cancelar'));
      expect(ok.x + ok.width).toBeLessThanOrEqual(cancelar.x);
      expect(ok.y).toBeCloseTo(cancelar.y, 0);
      await print(page, `confirmar-exclusao-${tela}`);
    }
  });

  test('aba ativa: indicador Azul noite de 3 px reais, peso 600', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await page.getByTestId('editar.t1').click();
    const aba = page.getByTestId('janela.abas.dados');
    expect(await estilo(aba, 'font-weight')).toBe('600');
    await page.getByTestId('campo.nome').focus(); // sem o anel de foco sobre a aba
    const png = await aba.screenshot({ animations: 'disabled' });
    const linhas = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      // Coluna de 2 px da borda esquerda (fora do texto); conta as linhas Azul noite (#1E3350, tolerância 3) de baixo para cima.
      const x = 2;
      const azul = (y: number) => {
        const [r = 0, g = 0, b = 0] = ctx.getImageData(x, y, 1, 1).data;
        return Math.abs(r - 30) <= 3 && Math.abs(g - 51) <= 3 && Math.abs(b - 80) <= 3;
      };
      let n = 0;
      for (let y = img.height - 1; y >= 0; y--) if (azul(y)) n++;
      const amostra = Array.from({ length: 6 }, (_, k) => Array.from(ctx.getImageData(x, img.height - 1 - k, 1, 1).data.slice(0, 3)).join(','));
      return { n, dpr: window.devicePixelRatio, amostra };
    }, png.toString('base64'));
    expect(linhas.n / linhas.dpr, JSON.stringify(linhas)).toBe(3);
  });

  test('alvo ≥ 44 px a 390 (linha, menu, rodapé, janela, abas, diálogos, aviso)', async ({ page }) => {
    await abrirPagina(page, 'estreito');
    const alturas: Record<string, number> = {};
    const medir = async (nome: string, l: Locator) => {
      alturas[nome] = Math.round((await caixa(l)).height);
    };
    await medir('Ações ▾ só com Editar (linha)', page.getByTestId('tabela.acoes.t5'));
    await medir('Ações ▾ (linha)', page.getByTestId('tabela.acoes.t1'));
    await medir('Ações ▾ com 1 outra ação (linha)', page.getByTestId('tabela.acoes.t2'));
    await medir('+ Novo', page.getByTestId('cadastro.rodape.novo'));
    await medir('Ações ▾ (rodapé)', page.getByTestId('cadastro.rodape.acoes'));
    await page.getByTestId('tabela.acoes.t1').click();
    await medir('Editar (item do menu)', page.getByTestId('editar.t1.menu'));
    await medir('item do menu', page.getByTestId('duplicar.t1'));
    await page.getByTestId('excluir.t1').click();
    await medir('Excluir (ConfirmarExclusao)', page.getByTestId('confirmar-exclusao.confirmar'));
    await medir('Cancelar (ConfirmarExclusao)', page.getByTestId('confirmar-exclusao.cancelar'));
    await page.getByTestId('confirmar-exclusao.cancelar').click();
    await editarLinha(page, 'estreito', 't1');
    await medir('X da janela', page.getByRole('button', { name: 'Fechar' }));
    await medir('aba', page.getByTestId('janela.abas.dados'));
    await medir('Salvar', page.getByTestId('janela.salvar'));
    await medir('Cancelar (janela)', page.getByTestId('janela.cancelar'));
    await page.getByTestId('campo.nome').fill('x');
    await page.keyboard.press('Escape');
    await medir('Descartar', page.getByTestId('janela.descartar'));
    await medir('Cancelar (Descartar)', page.getByTestId('janela.continuar'));
    await page.getByTestId('janela.descartar').click();
    await editarLinha(page, 'estreito', 't1');
    await page.getByTestId('janela.salvar').click();
    await medir('Fechar do aviso de salvo', page.getByRole('button', { name: 'Fechar aviso' }));
    test.info().annotations.push({ type: 'alturas-390', description: JSON.stringify(alturas) });
    const baixos = Object.entries(alturas).filter(([, a]) => a < 44);
    expect(baixos, JSON.stringify(alturas)).toEqual([]);
  });

  test('medidas do corretor: margens da janela e sombra do menu', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await page.getByTestId('editar.t1').click();
    const j = janela(page);
    const margens = {
      cabecalho: await estilo(j.locator('> div').first(), 'padding-left'),
      abas: await estilo(page.getByTestId('janela.abas'), 'padding-left'),
      corpo: await estilo(j.locator('[data-corpo]'), 'padding-left'),
      rodape: await estilo(j.locator('[data-rodape]'), 'padding-left'),
      textoDaAba: Math.round((await caixa(page.getByTestId('janela.abas.dados'))).x - (await caixa(j)).x) + 16,
    };
    test.info().annotations.push({ type: 'margens-1366', description: JSON.stringify(margens) });
    expect(margens.cabecalho).toBe('24px');
    expect(margens.corpo).toBe('24px');
    expect(margens.rodape).toBe('24px');
    await page.keyboard.press('Escape');
    await page.getByTestId('tabela.acoes.t1').click();
    const sombra = await estilo(page.getByRole('menu'), 'box-shadow');
    test.info().annotations.push({ type: 'sombra-menu', description: sombra });
  });
});
