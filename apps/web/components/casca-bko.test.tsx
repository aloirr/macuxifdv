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
