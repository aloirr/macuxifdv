/**
 * R-20261115-071000 (dono do produto, 15/11/2026: "Padrão da senha é o olho para mostrar e ocultar"): os campos de senha do shell
 * web usam o `CampoSenha` do kit (spec docs/design/campo-senha/spec.md). Renderizado com `react-dom/server`:
 * - login do BKO, "Crie sua senha" e Entrar do portal têm o olho só em ícone, com "Mostrar senha" no leitor de tela;
 * - "Crie sua senha": um olho só (no "Senha nova") para os dois campos, ambos `new-password`;
 * - nenhum texto "Esconder senha" sobra na tela.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/login',
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ clear: () => undefined }),
  useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
  useMutation: () => ({ mutate: () => undefined, isPending: false }),
}));
vi.mock('@macuxi/platform-sdk/web', async (original) => ({
  ...(await original<typeof import('@macuxi/platform-sdk/web')>()),
  MODO_API: 'real',
}));
vi.mock('@macuxi/ui/web', async (original) => ({
  ...(await original<typeof import('@macuxi/ui/web')>()),
  useToast: () => () => undefined,
}));

import { CrieSuaSenha, EsqueciSenha } from './ciclo-senha';
import { LoginScreen, safeNext } from './login-screen';
import { MolduraEstreita } from './portal/base';
import { TelaEntrar } from './portal/tela-entrar';

const contar = (html: string, trecho: string) => html.split(trecho).length - 1;

describe('campo de senha com olho (CampoSenha do kit)', () => {
  it('login do BKO: campos e "Entrar" só depois da hidratação (sem envio nativo que recarrega a tela sem o erro; defeito 7)', () => {
    const html = renderToStaticMarkup(<LoginScreen />);
    expect(html).toMatch(/<button[^>]*data-testid="login\.entrar"[^>]*disabled=""|<button[^>]*disabled=""[^>]*data-testid="login\.entrar"/);
    // o que se digitasse antes de hidratar sumiria: os campos só aceitam texto com o React no ar
    for (const t of ['login.email', 'login.senha']) expect(html).toMatch(new RegExp(`<input[^>]*(data-testid="${t}"[^>]*readOnly=""|readOnly=""[^>]*data-testid="${t}")`));
  });
  it('login do BKO: senha oculta, olho "Mostrar senha" e current-password', () => {
    const html = renderToStaticMarkup(<LoginScreen />);
    expect(html).toContain('data-testid="login.senha"');
    expect(html).toContain('data-testid="login.senha.olho"');
    expect(html).toContain('aria-label="Mostrar senha"');
    expect(html).toMatch(/<input[^>]*type="password"[^>]*autoComplete="current-password"|<input[^>]*autoComplete="current-password"[^>]*type="password"/);
    expect(html).not.toContain('Esconder senha');
  });

  it('"Crie sua senha": um olho só, no "Senha nova", e os dois campos new-password', () => {
    const html = renderToStaticMarkup(<CrieSuaSenha email="ana@empresa.com.br" motivo="primeiro_acesso" onSalvar={async () => undefined} onVoltarAoLogin={() => undefined} />);
    expect(html).toContain('data-testid="crie-senha.nova.olho"');
    expect(html).not.toContain('crie-senha.repita.olho');
    expect(contar(html, 'aria-label="Mostrar senha"')).toBe(1);
    expect(contar(html, 'type="password"')).toBe(2);
    expect(contar(html, 'autoComplete="new-password"')).toBe(2);
    expect(html).not.toContain('Esconder senha');
  });

  it('portal, Entrar: o olho do kit no campo de senha', () => {
    const html = renderToStaticMarkup(<TelaEntrar />);
    expect(html).toContain('data-testid="entrar.senha.olho"');
    expect(html).toContain('aria-label="Mostrar senha"');
    expect(html).not.toContain('Esconder senha');
  });

  it('T-0185: a senha do login do BKO e do Entrar do portal vai sem maiúscula automática nem corretor', () => {
    for (const [html, id] of [
      [renderToStaticMarkup(<LoginScreen />), 'login.senha'],
      [renderToStaticMarkup(<TelaEntrar />), 'entrar.senha'],
    ] as const) {
      const input = html.match(new RegExp(`<input[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? '';
      expect(input).toContain('autoCapitalize="none"');
      expect(input).toContain('autoCorrect="off"');
      expect(input).toContain('spellCheck="false"');
    }
  });
});

describe('T-0209, T-0204 e T-0220: entrada só com e-mail e senha, com o rodapé legal no Entrar', () => {
  const semEmpresa = (html: string) => {
    expect(html).not.toMatch(/[Cc]ódigo da empresa|codigo-empresa|código da sua empresa/);
  };
  it('BKO, Entrar: sem o campo e sem o subtítulo do código; rodapé legal depois do formulário', () => {
    const html = renderToStaticMarkup(<LoginScreen />);
    semEmpresa(html);
    expect(html).toContain('data-testid="login.email"');
    expect(html).toContain('data-testid="rodape-legal"');
    expect(html).not.toContain('Backoffice');
    expect(html).not.toContain('Vendedores e promotores');
    expect(html.indexOf('data-testid="rodape-legal"')).toBeGreaterThan(html.indexOf('data-testid="login.tela"'));
    // T-0220: os dois links levam às páginas legais públicas
    expect(html).toMatch(/© \d{4}/);
    expect(html).toContain('Macuxi FDV');
    expect(html).toMatch(/data-testid="rodape-legal-termos"[^>]*>Termos de uso</);
    expect(html).toMatch(/href="\/termos"[^>]*data-testid="rodape-legal-termos"/);
    expect(html).toMatch(/href="\/privacidade"[^>]*data-testid="rodape-legal-privacidade"/);
  });
  it('BKO, Crie sua senha: só o e-mail de quem entra, sem rodapé legal', () => {
    const html = renderToStaticMarkup(<CrieSuaSenha email="ana@empresa.com.br" motivo="primeiro_acesso" onSalvar={async () => undefined} onVoltarAoLogin={() => undefined} />);
    semEmpresa(html);
    expect(html).toMatch(/data-testid="crie-senha.quem"[^>]*>ana@empresa.com.br</);
    expect(html).not.toContain('rodape-legal');
  });
  it('BKO, Esqueci a senha: só o e-mail, sem a instrução de cima e sem rodapé legal', () => {
    const html = renderToStaticMarkup(<EsqueciSenha email="ana@empresa.com.br" onPedir={async () => undefined} onVoltarAoLogin={() => undefined} />);
    semEmpresa(html);
    expect(html).toContain('data-testid="esqueci.email"');
    expect(html).not.toContain('rodape-legal');
  });
  it('portal, Entrar: rodapé legal no pé da moldura', () => {
    const html = renderToStaticMarkup(<TelaEntrar />);
    semEmpresa(html);
    expect(html).toContain('data-testid="rodape-legal"');
    expect(html.indexOf('data-testid="rodape-legal"')).toBeGreaterThan(html.indexOf('data-testid="entrar.entrar"'));
    // T-0220: sem o prefixo /config (as páginas legais abrem iguais em todo host)
    expect(html).toMatch(/href="\/termos"[^>]*data-testid="rodape-legal-termos"/);
    expect(html).toMatch(/href="\/privacidade"[^>]*data-testid="rodape-legal-privacidade"/);
    expect(html).toContain('acesso-publico');
    // ACH-3B-11: botão Entrar em /config/entrar nasce habilitado (paridade 1:1 com /login e ERP)
    expect(html).toMatch(/<button[^>]*data-testid="entrar\.entrar"[^>]*>/);
    const btnEntrar = html.match(/<button[^>]*data-testid="entrar\.entrar"[^>]*>/)?.[0] ?? '';
    expect(btnEntrar).not.toMatch(/\sdisabled(?:=|\s|>)/);
  });

  it('ACH-3B-11: build web resolve NEXT_PUBLIC_VERSAO a partir de MACUXI_VERSAO ou tag git quando não definida', async () => {
    const { versaoDoBuildFdv } = await import('../next.config');
    expect(versaoDoBuildFdv({ MACUXI_VERSAO: 'v1.0.87' })).toBe('1.0.87');
    expect(versaoDoBuildFdv({ NEXT_PUBLIC_VERSAO: '1.0.88', MACUXI_VERSAO: 'v1.0.87' })).toBe('1.0.88');
  });
});

describe('Regra 12: botões na barra fixa do pé, principal à esquerda (docs/design/v1044-entrada-sem-empresa.md §6)', () => {
  /** testIds dos botões da barra, na ordem do DOM. */
  const barra = (html: string) => {
    const i = html.indexOf('data-testid="barra-de-acoes"');
    expect(i).toBeGreaterThan(-1);
    return [...html.slice(i).matchAll(/<button[^>]*data-testid="([^"]+)"/g)].map((m) => m[1]);
  };
  it('Esqueci (BKO): [Enviar instruções | Voltar ao login] dentro do form, submit no principal, coluna de 400 px', () => {
    const html = renderToStaticMarkup(<EsqueciSenha email="ana@empresa.com.br" onPedir={async () => undefined} onVoltarAoLogin={() => undefined} />);
    expect(barra(html)).toEqual(['esqueci.enviar', 'esqueci.voltar']);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*data-testid="esqueci.enviar"/);
    expect(html.indexOf('data-testid="barra-de-acoes"')).toBeLessThan(html.indexOf('</form>'));
    expect(html).toContain('max-w-[400px]');
    expect(html).toContain('pb-[72px]');
  });
  it('recupera a senha no cartão público com as ações agrupadas', () => {
    const html = renderToStaticMarkup(<EsqueciSenha noCartaoDeLogin email="" onPedir={async () => undefined} onVoltarAoLogin={() => undefined} />);
    expect(html).toContain('Recuperar a senha');
    expect(html).toContain('Enviar senha temporária');
    expect(html).toContain('Voltar para entrar');
    expect(html).not.toContain('data-barra-fixa');
    expect(barra(html)).toEqual(['esqueci.enviar', 'esqueci.voltar']);
  });
  it('Esqueci no portal: a barra segue a coluna de 440 px e a reserva fica na página, fora do cartão', () => {
    const html = renderToStaticMarkup(
      <EsqueciSenha
        larguraConteudo="max-w-[440px]"
        reservaNoConteudo={false}
        email="ana@empresa.com.br"
        onPedir={async () => undefined}
        onVoltarAoLogin={() => undefined}
      />,
    );
    expect(html).toContain('max-w-[440px]');
    expect(html).not.toContain('max-w-[400px]');
    expect(html).not.toContain('pb-[72px]');
    const pagina = renderToStaticMarkup(
      <MolduraEstreita testId="t" comBarraDeAcoes>
        <span />
      </MolduraEstreita>,
    );
    expect(pagina).toMatch(/data-testid="t"[^>]*pb-\[72px\]/);
  });
  it('Crie sua senha: [Salvar e entrar | Voltar ao login] dentro do form, depois das regras', () => {
    const html = renderToStaticMarkup(<CrieSuaSenha email="ana@empresa.com.br" motivo="primeiro_acesso" onSalvar={async () => undefined} onVoltarAoLogin={() => undefined} />);
    expect(barra(html)).toEqual(['crie-senha.salvar', 'crie-senha.voltar']);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*data-testid="crie-senha.salvar"/);
    expect(html.indexOf('data-testid="barra-de-acoes"')).toBeGreaterThan(html.indexOf('data-testid="crie-senha.regras"'));
    expect(html.indexOf('data-testid="barra-de-acoes"')).toBeLessThan(html.indexOf('</form>'));
  });
});

describe('safeNext: só destino interno', () => {
  it('recusa //, /\\, \\ e caractere de controle no destino; aceita caminho interno', () => {
    for (const fora of ['//evil.com', '/\\evil.com', '/a\\b', 'https://evil.com', '/\t/evil.com', '/\n/evil.com', '/\r/evil.com', null]) expect(safeNext(fora)).toBe('/bko');
    expect(safeNext('/bko/pedidos')).toBe('/bko/pedidos');
  });
});
