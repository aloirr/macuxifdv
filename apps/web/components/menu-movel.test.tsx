import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { BotaoMenuMovel, GavetaMenuMovel, MarcaMenuMovel } from './menu-movel';

it('liga o acionador de 44 px à gaveta com nome, estado e ícone decorativo', () => {
  for (const aberto of [false, true]) {
    const html = renderToStaticMarkup(
      <BotaoMenuMovel aberto={aberto} idGaveta="navegacao" aoAbrir={() => {}} />,
    );
    expect(html).toContain('aria-label="Abrir menu"');
    expect(html).toContain(`aria-expanded="${aberto}"`);
    expect(html).toContain('aria-controls="navegacao"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('☰');
  }
});

it('usa símbolo no cabeçalho e marca horizontal na gaveta e respeita a marca própria nos dois', () => {
  for (const local of ['cabecalho', 'gaveta'] as const) {
    const props = { local, empresa: 'Empresa de teste', inicio: '/config/empresas' };
    const shell = renderToStaticMarkup(<MarcaMenuMovel {...props} />);
    expect(shell).toContain('href="/config/empresas"');
    expect(shell).toContain(
      local === 'cabecalho' ? '/marca/macuxi-simbolo-negativo.svg' : 'data:image/svg+xml',
    );
    const cliente = renderToStaticMarkup(<MarcaMenuMovel {...props} logoCliente="/logo-cliente.png" />);
    expect(cliente).toContain('src="/logo-cliente.png"');
    expect(cliente).not.toContain('Macuxi Força de Vendas');
    expect(cliente).not.toContain('macuxi-simbolo');
  }
});

it('associa o ID controlado ao diálogo e só mostra a empresa quando fornecida pela casca', () => {
  for (const empresa of ['', 'Empresa de teste']) {
    const html = renderToStaticMarkup(
      <GavetaMenuMovel aberta idGaveta="menu-do-shell" aoFechar={() => {}} empresa={empresa} inicio="/bko">
        <nav aria-label="Menu do shell" />
      </GavetaMenuMovel>,
    );
    expect(html.match(/<aside[^>]+>/)?.[0]).toContain('id="menu-do-shell"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Fechar menu"');
    expect(html).toContain('aria-label="Menu do shell"');
    expect(html.includes('Empresa de teste')).toBe(Boolean(empresa));
  }
});
