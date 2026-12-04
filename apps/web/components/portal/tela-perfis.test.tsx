import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListaPerfisPlataforma } from '@macuxi/platform-sdk';

const sessaoSim = vi.hoisted(() => ({ timeMacuxi: true as boolean | null }));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso time Macuxi</div>,
  };
});

vi.mock('@/components/portal/moldura-plataforma', () => ({
  MolduraPlataforma: ({ children, titulo }: { children: React.ReactNode; titulo?: React.ReactNode }) => (
    <div>
      {titulo}
      {children}
    </div>
  ),
}));

const { CHAVE_PERFIS, ModalEditarPerfil, TelaPerfis } = await import('@/components/portal/tela-perfis');

const MATRIZ_ADMIN = {
  auditoria: { ver: true, criar: false, editar: false, inativar: false },
  empresas: { ver: true, criar: true, editar: true, inativar: true },
  integracao: { ver: true, criar: false, editar: true, inativar: false },
  notificacoes: { ver: true, criar: true, editar: true, inativar: false },
  usuarios_plataforma: { ver: true, criar: true, editar: true, inativar: true },
  usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
};

const MATRIZ_ANALISTA = {
  auditoria: { ver: true, criar: false, editar: false, inativar: false },
  empresas: { ver: true, criar: false, editar: false, inativar: false },
  integracao: { ver: true, criar: false, editar: true, inativar: false },
  notificacoes: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_plataforma: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
};

const DADOS: ListaPerfisPlataforma = {
  contagens: { superadmin: 1, administrador: 2, consulta_equipe: 3 },
  perfis: [
    { perfil: 'administrador', permissoes: MATRIZ_ADMIN, travados: [] },
    {
      perfil: 'consulta_equipe',
      permissoes: MATRIZ_ANALISTA,
      travados: ['usuarios_plataforma.criar', 'usuarios_plataforma.editar', 'usuarios_plataforma.inativar'],
    },
  ],
};

describe('P1-3: TelaPerfis e ModalEditarPerfil (Plataforma › Perfis, prints 01..03 e 07)', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
  });

  it('renderiza tabela desktop e cartões mobile com Master em Somente leitura, Administrador/Analista com Ações e sem + Novo', () => {
    const qc = new QueryClient();
    qc.setQueryData(CHAVE_PERFIS, DADOS);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaPerfis />
      </QueryClientProvider>,
    );

    expect(html).toContain('Perfis da plataforma');
    expect(html).toContain('3 perfis');
    expect(html).toContain('Master');
    expect(html).toContain('Tudo, sempre');
    expect(html).toContain('Somente leitura');
    expect(html).toContain('Administrador');
    expect(html).toContain('Gere a plataforma, menos perfis');
    expect(html).toContain('Analista');
    expect(html).toContain('Consulta; cuida dos usuários dos clientes');
    expect(html).toContain('perfis.tabela');
    expect(html).toContain('perfis.cartoes');
    expect(html).toContain('perfis.acoes.administrador');
    expect(html).toContain('perfis.acoes.consulta_equipe');
    expect(html).not.toContain('+ Novo');
    expect(html).not.toContain('Status');
  });

  it('renderiza ModalEditarPerfil do Analista com 7 linhas, selos Só o Master e Fixo, travas D3 desabilitadas e rodapé Salvar + Cancelar', () => {
    const html = renderToStaticMarkup(
      <ModalEditarPerfil
        item={DADOS.perfis[1]!}
        onClose={() => undefined}
        onSalvo={() => undefined}
      />,
    );

    expect(html).toContain('Editar perfil · Analista');
    for (const rotulo of ['Auditoria', 'Empresas', 'Integração', 'Notificações', 'Perfis', 'Usuários da plataforma', 'Usuários dos clientes']) {
      expect(html, rotulo).toContain(rotulo);
    }
    expect(html).toContain('Só o Master');
    expect(html).toContain('Fixo');
    expect(html).toContain('Não se aplica');
    expect(html).toContain('perfis.modal.salvar');
    expect(html).toContain('perfis.modal.cancelar');
    // Pares travados D3 do Analista saem desabilitados
    expect(html).toMatch(/disabled=""[^>]*data-testid="perfis\.check\.usuarios_plataforma\.criar"/);
  });

  it('exibe SemAcessoTimeMacuxi quando sessão é de admin_cliente', () => {
    sessaoSim.timeMacuxi = false;
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaPerfis />
      </QueryClientProvider>,
    );
    expect(html).toContain('perfis.sem-acesso');
    expect(html).not.toContain('perfis.tabela');
  });
});
