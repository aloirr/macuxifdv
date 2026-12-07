import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InicioBkoPage } from './inicio-bko-page';
import { SRC_LOGO_MACUXI_FDV_POSITIVO } from './logo-macuxi-fdv-positivo';

describe('InicioBkoPage (Tela de Início padrão do Macuxi FDV)', () => {
  it('renderiza a logomarca oficial positiva do Macuxi FDV centralizada e a mensagem "Seja bem vindo!"', () => {
    const html = renderToStaticMarkup(createElement(InicioBkoPage));
    expect(html).toContain('data-testid="inicio-bko"');
    expect(html).toContain('<h1 id="inicio-bko-titulo" class="sr-only">Início</h1>');
    expect(html).toContain('alt="Macuxi Força de Vendas"');
    expect(html).toContain(SRC_LOGO_MACUXI_FDV_POSITIVO);
    expect(html).toContain('Seja bem vindo!');
    expect(html).toContain('text-accent-ink');
    expect(html).not.toMatch(/\btext-accent(?=["'\s])/);
    expect(html).not.toContain('Precisa de você');
    expect(html).not.toContain('Equipe no mês');
    expect(html).not.toContain('inicio-bko.atualizar');
  });
});
