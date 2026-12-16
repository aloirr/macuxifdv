/**
 * FDV-2D: testes da casca unificada (`AppShell` + `CascaBko`), controle de acesso em `/config/*`
 * e redirects limpos de `/config/empresa/*` e `/config/empresas/[id]` para `/empresa/*`.
 */
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolverRedirectEmpresaLegado } from './portal/redirecionar-empresa-bko';

const TENANT_A = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const TENANT_B = '0b6f1a52-5c1e-4c4e-9a43-000000000002';

const estado = vi.hoisted(() => ({
  pathname: '/bko',
  sessaoBko: {
    status: 'anonymous',
    token: null,
    user: null,
  } as Record<string, unknown>,
  sessaoPortal: null as null | Record<string, unknown>,
  empresaAtual: {
    id: '0b6f1a52-5c1e-4c4e-9a43-000000000001',
    codigo: 'am4821',
    razao_social: 'Distribuidora Uma Ltda',
    fuso: 'America/Manaus',
  } as null | { id: string; codigo: string; razao_social: string; fuso: string },
  ehMaster: true,
  modulosAtivos: ['core', 'catalogo', 'vendedor', 'integracao'] as string[],
  chamadasModulos: [] as Array<{ perfil: unknown; opcoes: unknown }>,
  chamadasMeuPerfil: [] as boolean[],
  portasVigia: [] as unknown[],
  encerrarBko: vi.fn(() => Promise.resolve()),
  registrarContexto: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: estado.replace, push: estado.push }),
  usePathname: () => estado.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (opts: { queryKey?: readonly unknown[] }) => {
    if (opts?.queryKey?.[0] === 'portal' && opts?.queryKey?.[1] === 'sessao-ativa') {
      return {
        data: estado.sessaoPortal
          ? {
              tipo: 'super_admin',
              perfil_plataforma: estado.ehMaster ? 'superadmin' : 'administrador',
              matriz_plataforma: {
                usuarios_plataforma: { ver: true, criar: true, editar: true, inativar: true },
              },
            }
          : null,
        isError: false,
        isPending: false,
      };
    }
    return { data: undefined, isError: false, isPending: false };
  },
  useQueryClient: () => ({
    clear: vi.fn(),
    invalidateQueries: vi.fn(),
    resetQueries: vi.fn(() => Promise.resolve()),
    removeQueries: vi.fn(),
    fetchQuery: vi.fn(),
  }),
}));
vi.mock('@macuxi/platform-sdk/web', async (original) => ({
  ...(await original<typeof import('@macuxi/platform-sdk/web')>()),
  registrarContextoPlataforma: estado.registrarContexto,
}));
vi.mock('@/lib/queries', () => ({
  qk: { modulos: ['me', 'modulos'] },
  useMe: () => ({ data: undefined, isError: false }),
  useModulosEfetivos: (perfil: unknown, opcoes: unknown) => {
    estado.chamadasModulos.push({ perfil, opcoes });
    return { data: estado.modulosAtivos, isError: false, refetch: vi.fn() };
  },
  useModulosContratados: () => estado.modulosAtivos,
  useParametrosDosModulos: () => ({}),
  useLogoQueSubstituiAMarca: () => null,
  consultaMeusModulos: vi.fn(),
  consultaLogoDaEmpresa: vi.fn(),
}));
vi.mock('@/lib/perfil-eu', () => ({
  ROTA_MEU_PERFIL: '/perfil',
  useMeuPerfil: (habilitado = true) => {
    estado.chamadasMeuPerfil.push(habilitado);
    return { data: habilitado ? { avatar: { tipo: 'iniciais' }, empresa: { codigo: 'AM4821' } } : undefined };
  },
  useFotoPerfilBlob: () => null,
}));
vi.mock('@/lib/session', () => ({
  useSessao: () => estado.sessaoBko,
  encerrarSessao: estado.encerrarBko,
  encerrarPortalAuxiliar: () => Promise.resolve(),
  lembrarEmailDaSessao: () => undefined,
  pedirTrocaDeSenha: vi.fn(),
  salvarSessaoReal: vi.fn(),
  PORTA_DA_SESSAO_BKO: { nome: 'bko', expiracoes: () => null, assinar: () => () => undefined, conferir: vi.fn(), continuar: vi.fn(), encerrar: vi.fn() },
}));
vi.mock('@/lib/portal-api', async (original) => {
  const real = await original<typeof import('@/lib/portal-api')>();
  return {
    ...real,
    PORTA_DA_SESSAO_PORTAL: { nome: 'portal', expiracoes: () => null, assinar: () => () => undefined, conferir: vi.fn(), continuar: vi.fn(), encerrar: vi.fn() },
  };
});
vi.mock('./portal/base', () => ({
  useSessaoPortal: () => estado.sessaoPortal,
  AvisoModoFalso: () => null,
}));
vi.mock('./portal/seletor-empresa', () => ({
  useEmpresaDoPortal: () => ({
    empresas: {
      isPending: false,
      isError: false,
      data: estado.empresaAtual ? [estado.empresaAtual] : [],
      refetch: vi.fn(),
    },
    empresa: estado.empresaAtual,
    timeMacuxi: Boolean(estado.sessaoPortal),
  }),
  SeletorEmpresa: () => <button data-testid="seletor-empresa.botao">{estado.empresaAtual?.razao_social}</button>,
}));
vi.mock('./notificacoes-bko', () => ({
  SinoBko: () => <button data-testid="sino-bko-tenant">Sino</button>,
}));
vi.mock('./vigia-sessao', () => ({
  VigiaDeSessao: ({ porta }: { porta: unknown }) => {
    estado.portasVigia.push(porta);
    return null;
  },
}));

const { AppShell } = await import('./app-shell');

beforeEach(() => {
  estado.pathname = '/bko';
  estado.sessaoBko = { status: 'anonymous', token: null, user: null };
  estado.sessaoPortal = null;
  estado.empresaAtual = {
    id: TENANT_A,
    codigo: 'am4821',
    razao_social: 'Distribuidora Uma Ltda',
    fuso: 'America/Manaus',
  };
  estado.ehMaster = true;
  estado.modulosAtivos = ['core', 'catalogo', 'vendedor', 'integracao'];
  estado.chamadasModulos = [];
  estado.chamadasMeuPerfil = [];
  estado.portasVigia = [];
  estado.encerrarBko.mockClear();
  estado.registrarContexto.mockClear();
  estado.replace.mockClear();
  estado.push.mockClear();
});

describe('FDV-2D: AppShell unificado (super_admin × usuário comum do BKO)', () => {
  it('super_admin renderiza CascaBko única com módulos da empresa ativa + grupo Plataforma + SeletorEmpresa, sem SinoBko e sem useMeuPerfil', () => {
    estado.sessaoPortal = {
      tipo: 'super_admin',
      token: 't'.repeat(40),
      expira_em: '2099-01-01T00:00:00.000Z',
      sessao_expira_em: '2099-01-01T08:00:00.000Z',
      usuario: { nome: 'Alexandre', email: 'alexandre@macuxi.com.br' },
      empresa: null,
      empresas: [],
    };

    estado.pathname = '/empresa/dados';
    const htmlEmpresa = renderToStaticMarkup(
      <AppShell>
        <p data-testid="conteudo-bko">Tela BKO</p>
      </AppShell>,
    );

    // Casca única com SeletorEmpresa, selo Plataforma e conteúdo da empresa ativa
    expect(htmlEmpresa).toContain('data-testid="menu-bko"');
    expect(htmlEmpresa).toContain('data-testid="seletor-empresa.botao"');
    expect(htmlEmpresa).toContain('Distribuidora Uma Ltda');
    expect(htmlEmpresa).toContain('data-testid="portal.selo-plataforma"');
    expect(htmlEmpresa).toContain('data-testid="conteudo-bko"');

    // Módulos licenciados da empresa ativa + grupo Plataforma (sem /config/empresa/* duplicados)
    expect(htmlEmpresa).toContain('data-testid="nav-grupo-empresa"');
    expect(htmlEmpresa).toContain('data-testid="nav-grupo-plataforma"');
    expect(htmlEmpresa).toContain('href="/empresa/dados"');
    expect(htmlEmpresa).toContain('href="/empresa/licencas"');
    expect(htmlEmpresa).toContain('href="/empresa/integracao"');
    expect(htmlEmpresa).not.toContain('href="/config/empresa/');

    // Ao navegar em /config/empresas, o grupo Plataforma abre com todos os 8 itens exclusivos de plataforma (Master)
    estado.pathname = '/config/empresas';
    const htmlPlataforma = renderToStaticMarkup(
      <AppShell modoPlataforma>
        <p data-testid="conteudo-plataforma">Tela Plataforma</p>
      </AppShell>,
    );
    expect(htmlPlataforma).toContain('data-testid="conteudo-plataforma"');
    expect(htmlPlataforma).toContain('href="/config/empresas"');
    expect(htmlPlataforma).toContain('href="/config/usuarios"');
    expect(htmlPlataforma).toContain('href="/config/perfis"');
    expect(htmlPlataforma).toContain('href="/config/banco-dados"');
    expect(htmlPlataforma).toContain('href="/config/ia"');
    expect(htmlPlataforma).toContain('href="/config/diagnosticos"');
    expect(htmlPlataforma).toContain('href="/config/comunicados"');
    expect(htmlPlataforma).toContain('href="/config/frases-carga"');
    expect(htmlPlataforma).not.toContain('href="/config/empresa/');

    for (const pagina of [htmlEmpresa, htmlPlataforma]) {
      expect(pagina).toMatch(/<a[^>]*href="\/config\/comunicados"[^>]*aria-label="Comunicados da plataforma"/);
      expect(pagina).not.toContain('data-ponto-sino');
    }
    // Não renderiza SinoBko de tenant e desabilita useMeuPerfil
    expect(htmlEmpresa).not.toContain('data-testid="sino-bko-tenant"');
    expect(htmlPlataforma).not.toContain('data-testid="sino-bko-tenant"');
    expect(estado.chamadasMeuPerfil).toEqual([false, false]);

    // Carrega módulos efetivos com perfil 'admin' e tenantId da empresa ativa
    expect(estado.chamadasModulos[0]).toEqual({
      perfil: 'admin',
      opcoes: { tenantId: TENANT_A, habilitado: true },
    });

    // VigiaDeSessao usa PORTA_DA_SESSAO_PORTAL
    expect(estado.portasVigia[0]).toMatchObject({ nome: 'portal' });
  });

  it('usuário comum do BKO NÃO vê o grupo Plataforma e recebe tela 403 limpa em /config/* sem derrubar a sessão', () => {
    estado.pathname = '/config/empresas';
    estado.sessaoBko = {
      status: 'authenticated',
      token: 'jwt-bko',
      user: {
        id: '0b8f3c1e-6a1d-4f3a-9a52-1f0f3d6b2c11',
        name: 'Ana Souza',
        email: 'ana@empresa.com.br',
        perfil: 'admin',
        tenant_id: TENANT_A,
        empresa: 'Distribuidora Uma Ltda',
        fuso: 'America/Manaus',
      },
    };

    const html = renderToStaticMarkup(
      <AppShell modoPlataforma>
        <p data-testid="tela-exclusiva-plataforma">Segredo Plataforma</p>
      </AppShell>,
    );

    // Dentro da própria CascaBko, sem grupo Plataforma e sem SeletorEmpresa do portal
    expect(html).toContain('data-testid="menu-bko"');
    expect(html).toContain('data-testid="menu-bko.empresa"');
    expect(html).toContain('data-testid="sino-bko-tenant"');
    expect(html).not.toContain('aria-label="Comunicados da plataforma"');
    expect(html).not.toContain('data-testid="nav-grupo-plataforma"');
    expect(html).not.toContain('data-testid="seletor-empresa.botao"');
    expect(html).not.toContain('data-testid="portal.selo-plataforma"');

    // Exibe 403 limpo ("Acesso restrito") no lugar da tela protegida, preservando a sessão BKO
    expect(html).toContain('data-testid="acesso-restrito-plataforma"');
    expect(html).toContain('Acesso restrito');
    expect(html).toContain('href="/bko"');
    expect(html).not.toContain('data-testid="tela-exclusiva-plataforma"');
    expect(estado.encerrarBko).not.toHaveBeenCalled();
    expect(estado.portasVigia[0]).toMatchObject({ nome: 'bko' });
  });
});

describe('FDV-2D: redirects de /config/empresa/* e /config/empresas/[id] para /empresa/*', () => {
  it('aplica ?empresa=<id> e preserva filtros/âncoras ao redirecionar para /empresa/dados, /empresa/licencas e /empresa/integracao', () => {
    expect(
      resolverRedirectEmpresaLegado({
        destino: '/empresa/dados',
        search: `?empresa=${TENANT_B}`,
        hash: '',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_B, urlDestino: '/empresa/dados' });

    expect(
      resolverRedirectEmpresaLegado({
        destino: '/empresa/licencas',
        search: `?empresa=${TENANT_B}&aba=planos`,
        hash: '#detalhes',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_B, urlDestino: '/empresa/licencas?aba=planos#detalhes' });

    expect(
      resolverRedirectEmpresaLegado({
        destino: '/empresa/integracao',
        search: `?empresa=${TENANT_A}`,
        hash: '',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_A, urlDestino: '/empresa/integracao' });
  });

  it('ficha antiga /config/empresas/[id] aplica o [id] e redireciona para /empresa/integracao (#integracao/#dados) ou /empresa/dados', () => {
    expect(
      resolverRedirectEmpresaLegado({
        destino: 'ficha',
        empresaId: TENANT_B,
        search: '',
        hash: '#integracao',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_B, urlDestino: '/empresa/integracao' });

    expect(
      resolverRedirectEmpresaLegado({
        destino: 'ficha',
        empresaId: TENANT_B,
        search: '',
        hash: '#dados',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_B, urlDestino: '/empresa/integracao' });

    expect(
      resolverRedirectEmpresaLegado({
        destino: 'ficha',
        empresaId: TENANT_B,
        search: '',
        hash: '#empresa',
      }),
    ).toEqual({ empresaParaGuardar: TENANT_B, urlDestino: '/empresa/dados' });
  });
});
