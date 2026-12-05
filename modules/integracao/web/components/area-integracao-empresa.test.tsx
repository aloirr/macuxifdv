import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AreaIntegracaoEmpresa } from './area-integracao-empresa';

describe('AreaIntegracaoEmpresa (T-0235)', () => {
  it('organiza em grade simétrica 2×4 em desktop e ordem lógica Conector → divisória → API no mobile, sem topo solto nem passos numerados', () => {
    const html = renderToStaticMarkup(
      <AreaIntegracaoEmpresa
        conectores={<div data-testid="slot-conectores">Tabela Conectores</div>}
        gerarCredencialConector={<div data-testid="slot-gerar-conector">Form Conector</div>}
        guiaConector={<div data-testid="slot-guia-conector">Guia Conector</div>}
        credenciais={<div data-testid="slot-credenciais">Tabela Credenciais</div>}
        gerarCredencialApi={<div data-testid="slot-gerar-api">Form API</div>}
        guia={<div data-testid="slot-guia-api">Guia API</div>}
        dialogos={<div data-testid="slot-dialogos" />}
      />,
    );

    expect(html).not.toContain('integracao.topo');
    expect(html).not.toContain('Baixar o Conector');
    expect(html).not.toContain('Instalar o Conector');
    expect(html).toContain('grid grid-cols-1 md:grid-cols-2');
    expect(html).toContain('md:col-start-1 md:row-start-1');
    expect(html).toContain('md:col-start-1 md:row-start-2');
    expect(html).toContain('md:col-start-1 md:row-start-3');
    expect(html).toContain('md:col-start-1 md:row-start-4');
    expect(html).toContain('md:col-start-2 md:row-start-1');
    expect(html).toContain('md:col-start-2 md:row-start-2');
    expect(html).toContain('md:col-start-2 md:row-start-3');
    expect(html).toContain('md:col-start-2 md:row-start-4');

    const ordem = [
      'Integração via Conector',
      'Tabela Conectores',
      'Form Conector',
      'Guia Conector',
      'Integração via API',
      'Tabela Credenciais',
      'Form API',
      'Guia API',
    ].map((x) => html.indexOf(x));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
  });
});
