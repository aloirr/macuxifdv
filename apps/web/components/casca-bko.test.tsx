import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CascaBko, type FonteDaCasca } from './casca-bko';

// A fonte do portal não possui sessão de tenant. Uma leitura do tenant pela casca é um erro de integração.
vi.mock('@/lib/session', () => { throw new Error('A casca tentou carregar a sessão de tenant'); });
vi.mock('@/lib/queries', () => { throw new Error('A casca tentou carregar o cliente de consultas de tenant'); });

it('desenha os grupos, a trilha, o destino e as ações recebidos da fonte', () => {
  for (const tipo of ['equipe', 'tenant'] as const) {
    const equipe = tipo === 'equipe';
    const id = equipe ? 'plataforma' : 'cadastros';
    const titulo = equipe ? 'Plataforma' : 'Cadastros';
    const label = equipe ? 'Empresas' : 'Clientes';
    const href = equipe ? '/config/empresas' : '/clientes';
    const fonte: FonteDaCasca = {
      empresa: equipe ? '' : 'Matriz de teste',
      inicio: equipe ? '/inicio-do-ensaio' : '/bko',
      ativo: href,
      grupos: [{ id, titulo, testId: 'nav-grupo-' + id, itens: [{ href, label, testId: 'nav-item' }], bloqueado: false }],
      trilha: [{rotulo: titulo}, {rotulo: label}],
      menuUsuario: <button>Conta de teste</button>,
      sino: <span>Notificações de teste</span>,
    };
    const html = renderToStaticMarkup(<CascaBko fonte={fonte}><p>Conteúdo da fonte</p></CascaBko>);
    expect(html).toContain('data-testid="menu-bko-lista"');
    expect(html).toContain(`data-testid="nav-grupo-${id}"`);
    expect(html).not.toContain(equipe ? 'nav-grupo-cadastros' : 'nav-grupo-plataforma');
    expect(html).toContain(`href="${fonte.inicio}"`);
    expect(html).toContain('aria-label="Ir para o Início"');
    expect(html).toContain('Conta de teste');
    expect(html).toContain('Notificações de teste');
    expect(html).toContain('Conteúdo da fonte');
    expect(html).toContain('data-testid="rodape-legal"');
    expect(html).toContain('data-testid="rodape-legal-baixar-app"');
    expect(html).toContain('Baixar app oficial');
    expect(html).toContain('data-testid="trilha-bko"');
    if (!equipe) expect(html).toContain('data-testid="menu-bko.empresa"');
    expect(html.indexOf('data-testid="trilha-bko"')).toBeGreaterThan(html.indexOf('<main'));
    expect(html.indexOf('data-testid="rodape-legal"')).toBeGreaterThan(html.indexOf('</main>'));
    expect(html).toMatch(/class="relative z-30 hidden[^"]*bg-ink/);
    expect(html).toMatch(/data-testid="menu-bko" class="sticky top-16 z-30/);
  }
});

it('aceita seletorEmpresa e selo opcionais para o modo super_admin sem duplicar o seletor estático', () => {
  const fonte: FonteDaCasca = {
    empresa: 'Distribuidora Uma Ltda',
    codigoEmpresa: 'AM4821',
    inicio: '/bko',
    ativo: '/bko',
    grupos: [],
    trilha: [{ rotulo: 'Início' }],
    menuUsuario: <button>Time Macuxi</button>,
  };
  const html = renderToStaticMarkup(
    <CascaBko
      fonte={fonte}
      seletorEmpresa={<button data-testid="seletor-custom">Trocar empresa</button>}
      selo={<span data-testid="selo-custom">Plataforma</span>}
    >
      <p>Conteúdo</p>
    </CascaBko>,
  );
  expect(html).toContain('data-testid="seletor-custom"');
  expect(html).toContain('data-testid="selo-custom"');
  expect(html).not.toContain('data-testid="menu-bko.empresa"');
});

it('ACH-3B-19: nav desktop ocupa altura disponível da janela (h-[calc(...)], sem max-h) para não forçar densidade compacta em 1366×900', () => {
  const fonte: FonteDaCasca = {
    empresa: 'Matriz de teste',
    inicio: '/bko',
    ativo: '/bko',
    grupos: [],
    trilha: [{ rotulo: 'Início' }],
    menuUsuario: <button>Conta</button>,
  };
  const html = renderToStaticMarkup(<CascaBko fonte={fonte}><p>Ok</p></CascaBko>);
  expect(html).toContain('h-[calc(100vh-4rem-var(--faixa-rodape-altura,0px))]');
  expect(html).not.toContain('max-h-[calc(100vh-4rem-var(--faixa-rodape-altura,0px))]');
});
