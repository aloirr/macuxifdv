/**
 * Kit do cadastro do BKO (T-0213; docs/design/componentes.md §5.7; manual da marca §4.2 e §4.3) medido no Chrome, a 1366 e
 * a 390 px, sobre a página mínima de `pagina.ts` (sem shell, sem API). Critérios: janela 640/960, tela cheia a 390, foco
 * preso, Esc/X com "Descartar as alterações?", foco de volta a "Ações", rodapé fixo sem cobrir a última linha, "Ações"
 * na mesma posição, "Ações ▾" pelo teclado, alvo ≥ 44 px a 390, aba ativa com 3 px, ConfirmarExclusao com a ação à
 * esquerda, aviso de salvo sem sombra e acima do rodapé.
 *
 * Rodar: `MACUXI_PW_CANAL=chrome pnpm test:e2e tests/e2e/kit-cadastro` (`MACUXI_KIT_RAIZ` = checkout do kit;
 * `E2E_PRINT_DIR` grava os prints).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import { montarPagina } from './montar';

let pasta = '';
test.beforeAll(async () => {
  pasta = await montarPagina();
});

// Atende só os três arquivos da montagem. Não abre porta nem depende de file://.
const url = 'http://localhost/index.html';
test.beforeEach(async ({ page }) => {
  for (const arquivo of ['index.html', 'pagina.js', 'pagina.css']) {
    await page.route((u) => u.origin === 'http://localhost' && u.pathname === '/' + arquivo, (rota) => rota.fulfill({ path: path.join(pasta, arquivo) }));
  }
});

async function editar(page: Page, linha: string) {
  await page.getByTestId(`tabela.acoes.${linha}`).click();
  await page.getByTestId(`editar.${linha}`).click();
}

const VIEW = { largo: { width: 1366, height: 768 }, estreito: { width: 390, height: 844 } } as const;

async function abrirPagina(page: Page, tela: keyof typeof VIEW, tamanho: 'media' | 'grande' = 'media') {
  await page.setViewportSize(VIEW[tela]);
  await page.goto(`${url}?tamanho=${tamanho}`);
  await expect(page.getByTestId('tabela')).toBeVisible();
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
      await editar(page, 't1');
      const b = await caixa(janela(page));
      expect(b.width).toBe(largura);
      expect(Math.abs(b.x + b.width / 2 - 683)).toBeLessThanOrEqual(1);
      expect(await estilo(janela(page).locator('> div').first(), 'background-color')).toBe('rgb(255, 255, 255)');
      await print(page, `janela-${tamanho}-1366`);
    }
  });

  test('tela cheia a 390 px, cabeçalho Azul noite, rodapé da janela à vista', async ({ page }) => {
    await abrirPagina(page, 'estreito');
    await editar(page, 't1');
    const b = await caixa(janela(page));
    expect(b).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect(await estilo(janela(page).locator('> div').first(), 'background-color')).toBe('rgb(30, 51, 80)');
    const salvar = await caixa(page.getByTestId('janela.salvar'));
    expect(salvar.y + salvar.height).toBeLessThanOrEqual(844);
    await print(page, 'janela-390');
  });

  test('a 640 px a janela ainda ocupa a tela inteira e Voltar preserva a busca', async ({ page }) => {
    await abrirPagina(page, 'estreito');
    await page.setViewportSize({ width: 640, height: 844 });
    const busca = page.getByTestId('cadastro.busca');
    await busca.fill('Transportadora');
    const novo = page.getByTestId('cadastro.rodape.novo');
    await novo.click();
    expect(await caixa(janela(page))).toEqual({ x: 0, y: 0, width: 640, height: 844 });
    const voltar = page.getByRole('button', { name: '← Voltar' });
    expect((await caixa(voltar)).height).toBeGreaterThanOrEqual(44);
    await voltar.click();
    await expect(novo).toBeFocused();
    await expect(busca).toHaveValue('Transportadora');
  });

  test('foco: abre no 1º campo da aba ativa, Tab e Shift+Tab presos, volta a "Ações" ao fechar', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await editar(page, 't4');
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
    await expect(page.getByTestId('tabela.acoes.t4')).toBeFocused();
  });

  test('Esc e X: sem alteração fecham; com alteração pedem "Descartar as alterações?"', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await editar(page, 't1');
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(janela(page)).toHaveCount(0);

    await editar(page, 't1');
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
    await expect(page.getByTestId('tabela.acoes.t1')).toBeFocused();
  });

  for (const tela of ['largo', 'estreito'] as const) {
    test(`rodapé fixo (${tela}): não cobre a última linha, sem sombra; aviso de salvo acima dele, borda sem sombra`, async ({ page }) => {
      await abrirPagina(page, tela);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const rodape = page.getByTestId('cadastro.rodape');
      const r = await caixa(rodape);
      const legal = await caixa(page.getByTestId('rodape-legal'));
      expect(legal.height).toBe(tela === 'largo' ? 58 : 80);
      expect(r.y + r.height).toBeLessThanOrEqual(legal.y);
      expect(legal.y - r.y - r.height).toBeLessThan(1); // subpixel sem sobreposição
      const ultima = await caixa(page.getByTestId('tabela').locator('tbody tr').last());
      expect(ultima.y + ultima.height).toBeLessThanOrEqual(r.y);
      expect(await estilo(rodape, 'box-shadow')).toBe('none');
      await print(page, `lista-fim-${tela}`);

      await editar(page, 't40');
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

  test('"Ações ▾" na mesma posição em todas as linhas (com 1 ação, sem Editar, nome longo)', async ({ page }) => {
    for (const tela of ['largo', 'estreito'] as const) {
      await abrirPagina(page, tela);
      await page.getByTestId('tabela.acoes.t3').click();
      await expect(page.getByTestId('editar.t3')).toHaveCount(0);
      await expect(page.getByTestId('duplicar.t3')).toBeVisible();
      await page.keyboard.press('Escape');
      const acoes = await Promise.all(['t1', 't3', 't4'].map((k) => caixa(page.getByTestId(`tabela.acoes.${k}`))));
      for (const a of acoes) expect(a.x).toBeCloseTo(acoes[0]!.x, 0);
    }
  });

  test('"Ações ▾": abre pelo teclado, ↑ ↓ Home End, Esc fecha e o foco volta ao botão', async ({ page }) => {
    await abrirPagina(page, 'largo');
    const botao = page.getByTestId('tabela.acoes.t4');
    await expect(botao).toHaveAccessibleName('Ações de Transportadora 4');
    await botao.focus();
    await page.keyboard.press('Enter');
    await expect(botao).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('editar.t4')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('duplicar.t4')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('editar.t4')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('editar.t4')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('excluir.t4')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(botao).toBeFocused();
    // Uma única ação extra também faz parte do menu.
    await page.getByTestId('tabela.acoes.t2').click();
    await expect(page.getByTestId('editar.t2')).toBeFocused();
    await expect(page.getByTestId('excluir.t2')).toHaveText('Excluir');
    expect(await page.getByTestId('excluir.t2').getAttribute('aria-haspopup')).toBeNull();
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
    await editar(page, 't1');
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
    await medir('Ações ▾ (linha)', page.getByTestId('tabela.acoes.t1'));
    await medir('+ Novo', page.getByTestId('cadastro.rodape.novo'));
    await medir('Ações ▾ (rodapé)', page.getByTestId('cadastro.rodape.acoes'));
    await page.getByTestId('tabela.acoes.t1').click();
    await medir('Editar', page.getByTestId('editar.t1'));
    await medir('item do menu', page.getByTestId('duplicar.t1'));
    await page.getByTestId('excluir.t1').click();
    await medir('Excluir (ConfirmarExclusao)', page.getByTestId('confirmar-exclusao.confirmar'));
    await medir('Cancelar (ConfirmarExclusao)', page.getByTestId('confirmar-exclusao.cancelar'));
    await page.getByTestId('confirmar-exclusao.cancelar').click();
    await editar(page, 't1');
    await medir('Voltar', page.getByRole('button', { name: '← Voltar' }));
    await medir('aba', page.getByTestId('janela.abas.dados'));
    await medir('Salvar', page.getByTestId('janela.salvar'));
    await medir('Cancelar (janela)', page.getByTestId('janela.cancelar'));
    await page.getByTestId('campo.nome').fill('x');
    await page.keyboard.press('Escape');
    await medir('Descartar', page.getByTestId('janela.descartar'));
    await medir('Cancelar (Descartar)', page.getByTestId('janela.continuar'));
    await page.getByTestId('janela.descartar').click();
    await editar(page, 't1');
    await page.getByTestId('janela.salvar').click();
    await medir('Fechar do aviso de salvo', page.getByRole('button', { name: 'Fechar aviso' }));
    test.info().annotations.push({ type: 'alturas-390', description: JSON.stringify(alturas) });
    const baixos = Object.entries(alturas).filter(([, a]) => a < 44);
    expect(baixos, JSON.stringify(alturas)).toEqual([]);
  });

  test('medidas do corretor: margens da janela e sombra do menu', async ({ page }) => {
    await abrirPagina(page, 'largo');
    await editar(page, 't1');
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
