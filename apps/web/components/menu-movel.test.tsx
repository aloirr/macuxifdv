import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SRC_LOGO_NEGATIVO_HORIZONTAL, SRC_SIMBOLO_NEGATIVO } from '@/lib/logo-marca';
import { CabecalhoBko } from './cabecalho-bko';
import { BotaoMenuMovel, GavetaMenuMovel, MarcaMenuMovel } from './menu-movel';

it('liga o acionador de 44 px à gaveta com nome, estado, ícone decorativo e token da faixa', () => {
  for (const aberto of [false, true]) {
    const html = renderToStaticMarkup(
      <BotaoMenuMovel aberto={aberto} idGaveta="navegacao" aoAbrir={() => {}} />,
    );
    expect(html).toContain('aria-label="Abrir menu"');
    expect(html).toContain(`aria-expanded="${aberto}"`);
    expect(html).toContain('aria-controls="navegacao"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('border-faixa-texto');
    expect(html).toContain('☰');
  }
});

it('usa símbolo centralizado no cabeçalho e marca horizontal na gaveta, respeitando a marca própria sem duplicar testId', () => {
  for (const local of ['cabecalho', 'gaveta'] as const) {
    const props = { local, empresa: 'Empresa de teste', inicio: '/config/empresas' };
    const shell = renderToStaticMarkup(<MarcaMenuMovel {...props} />);
    expect(shell).toContain('href="/config/empresas"');
    expect(shell).toContain(local === 'cabecalho' ? SRC_SIMBOLO_NEGATIVO : SRC_LOGO_NEGATIVO_HORIZONTAL);
    expect(shell).not.toContain(local === 'cabecalho' ? SRC_LOGO_NEGATIVO_HORIZONTAL : SRC_SIMBOLO_NEGATIVO);
    const cliente = renderToStaticMarkup(<MarcaMenuMovel {...props} logoCliente="/logo-cliente.png" />);
    expect(cliente).toContain('src="/logo-cliente.png"');
    expect(cliente).toContain(`data-testid="${local === 'gaveta' ? 'menu-bko.gaveta-logo-cliente' : 'menu-bko.logo-cliente'}"`);
    expect(cliente).not.toContain('Macuxi Força de Vendas');
    expect(cliente).not.toContain('data:image/svg+xml');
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
    if (empresa) {
      expect(html).toContain('data-testid="menu-bko.empresa"');
      expect(html).toContain('bg-nav-active');
    }
  }
});

it('não duplica data-testid="menu-bko.logo-cliente" quando cabeçalho e gaveta estão montados com logo própria', () => {
  const html = renderToStaticMarkup(
    <>
      <CabecalhoBko
        empresa="Empresa de teste"
        inicio="/bko"
        logoCliente="/logo-cliente.png"
        trilha={[{ rotulo: 'Início' }]}
        menuUsuario={<span />}
        marcaEstreita={<MarcaMenuMovel local="cabecalho" empresa="Empresa de teste" inicio="/bko" logoCliente="/logo-cliente.png" />}
      />
      <GavetaMenuMovel aberta idGaveta="menu-do-shell" aoFechar={() => {}} empresa="Empresa de teste" inicio="/bko" logoCliente="/logo-cliente.png">
        <nav aria-label="Menu do shell" />
      </GavetaMenuMovel>
    </>,
  );
  expect(html.match(/data-testid="menu-bko\.logo-cliente"/g)).toHaveLength(1);
  expect(html.match(/data-testid="menu-bko\.gaveta-logo-cliente"/g)).toHaveLength(1);
});
