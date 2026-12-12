import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListaUsuariosPlataforma, UsuarioPlataforma } from '@macuxi/platform-sdk';

import { ErroPortal } from '@/lib/portal-api';

const sessaoSim = vi.hoisted(() => ({ timeMacuxi: true as boolean | null }));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    useSessaoPortal: () => null,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso time Macuxi</div>,
  };
});

const {
  CHAVE_USUARIOS_PLATAFORMA,
  ConteudoUsuarios,
  ModalRedefinirSenhaUsuario,
  ModalSituacaoUsuario,
  ModalUsuarioPlataforma,
  TelaUsuarios,
} = await import('@/components/portal/tela-usuarios');

const MASTER: UsuarioPlataforma = {
  id: '11111111-1111-4111-8111-111111111111',
  nome: 'Alexandre Master',
  email: 'master@macuxi.com.br',
  perfil: 'superadmin',
  ativo: true,
  ultimo_acesso_em: '2026-12-06T16:00:00.000Z',
  created_at: '2026-11-01T12:00:00.000Z',
};

const ADMIN: UsuarioPlataforma = {
  id: '22222222-2222-4222-8222-222222222222',
  nome: 'Carla Administradora',
  email: 'carla@macuxi.com.br',
  perfil: 'administrador',
  ativo: true,
  ultimo_acesso_em: null,
  created_at: '2026-11-10T12:00:00.000Z',
};

const DADOS: ListaUsuariosPlataforma = {
  ator_id: MASTER.id,
  ator_perfil: 'superadmin',
  usuarios: [MASTER, ADMIN],
};

describe('T-0161: TelaUsuarios e modais (/config/usuarios, MENOS É MAIS + Botões juntos no rodapé)', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
  });

  it('renderiza tabela desktop, cartões mobile, barra de filtros horizontal, Ações ▾ na linha gerenciável, Somente leitura no Master e + Novo usuário no RodapeFixo', () => {
    const qc = new QueryClient();
    qc.setQueryData(CHAVE_USUARIOS_PLATAFORMA, DADOS);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaUsuarios />
      </QueryClientProvider>,
    );

    expect(html).toContain('Usuários da plataforma');
    expect(html).toContain('usuarios-plataforma.busca');
    expect(html).toContain('usuarios-plataforma.filtro-perfil');
    expect(html).toContain('usuarios-plataforma.filtro-situacao');
    expect(html).toContain('usuarios-plataforma.tabela');
    expect(html).toContain('usuarios-plataforma.cartoes');
    expect(html).toContain('Alexandre Master');
    expect(html).toContain('Somente leitura');
    expect(html).toContain('Carla Administradora');
    expect(html).toContain(`usuarios-plataforma.acoes.${ADMIN.id}`);
    expect(html).not.toContain(`usuarios-plataforma.acoes.${MASTER.id}`);
    expect(html).toContain('usuarios-plataforma.rodape');
    expect(html).toContain('usuarios-plataforma.novo');
    expect(html).toContain('+ Novo usuário');
    const rodape = html.slice(html.indexOf('data-testid="usuarios-plataforma.rodape"'));
    const fora = html.slice(0, html.indexOf('data-testid="usuarios-plataforma.rodape"'));
    expect(rodape).toContain('data-testid="usuarios-plataforma.atualizar"');
    expect(rodape.indexOf('usuarios-plataforma.novo')).toBeLessThan(rodape.indexOf('usuarios-plataforma.atualizar'));
    expect([...rodape.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...fora.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
  });

  it('exibe Atualizando… desabilitado no RodapeFixo enquanto refetch() executa e mantém Atualizar mesmo em perfil somente leitura', () => {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoUsuarios
          consulta={{
            data: { ...DADOS, ator_perfil: 'consulta_equipe' },
            isPending: false,
            isFetching: true,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    const rodape = html.slice(html.indexOf('data-testid="usuarios-plataforma.rodape"'));
    expect(rodape).not.toContain('usuarios-plataforma.novo');
    expect(rodape).toMatch(/data-testid="usuarios-plataforma\.atualizar"[^>]*disabled=""|disabled=""[^>]*data-testid="usuarios-plataforma\.atualizar"/);
    expect(rodape).toContain('>Atualizando…</button>');
  });

  it('renderiza ModalUsuarioPlataforma (novo e editar) com botões juntos no rodapé à esquerda (Salvar antes de Cancelar)', () => {
    const htmlNovo = renderToStaticMarkup(
      <ModalUsuarioPlataforma
        usuario={null}
        perfisPermitidos={['administrador', 'consulta_equipe']}
        onClose={() => undefined}
        onSalvo={() => undefined}
      />,
    );
    expect(htmlNovo).toContain('Novo usuário da plataforma');
    expect(htmlNovo).toContain('usuarios-plataforma.campo.senha');
    expect(htmlNovo).toContain('aria-describedby="usuarios-plataforma.campo.senha-regras"');
    expect(htmlNovo).toMatch(/autocomplete="new-password"/i);
    expect(htmlNovo).toContain('Mostrar senha');
    expect(htmlNovo).toContain('justify-start');
    expect(htmlNovo.indexOf('usuarios-plataforma.modal.salvar')).toBeLessThan(
      htmlNovo.indexOf('usuarios-plataforma.modal.cancelar'),
    );

    const htmlEditar = renderToStaticMarkup(
      <ModalUsuarioPlataforma
        usuario={ADMIN}
        perfisPermitidos={['administrador', 'consulta_equipe']}
        onClose={() => undefined}
        onSalvo={() => undefined}
      />,
    );
    expect(htmlEditar).toContain('Editar usuário · Carla Administradora');
    expect(htmlEditar).not.toContain('usuarios-plataforma.campo.senha');
  });

  it('renderiza ModalRedefinirSenhaUsuario e ModalSituacaoUsuario com barra de ações única no rodapé', () => {
    const htmlSenha = renderToStaticMarkup(
      <ModalRedefinirSenhaUsuario usuario={ADMIN} onClose={() => undefined} onSalvo={() => undefined} />,
    );
    expect(htmlSenha).toContain('Redefinir senha · Carla Administradora');
    expect(htmlSenha).toContain('usuarios-plataforma.senha-modal.campo');
    expect(htmlSenha).toContain('aria-describedby="usuarios-plataforma.senha-modal.campo-regras"');
    expect(htmlSenha).toMatch(/autocomplete="new-password"/i);
    expect(htmlSenha).toContain('Mostrar senha');
    expect(htmlSenha.indexOf('usuarios-plataforma.senha-modal.salvar')).toBeLessThan(
      htmlSenha.indexOf('usuarios-plataforma.senha-modal.cancelar'),
    );

    const htmlSit = renderToStaticMarkup(
      <ModalSituacaoUsuario usuario={ADMIN} onClose={() => undefined} onSalvo={() => undefined} />,
    );
    expect(htmlSit).toContain('Inativar Carla Administradora?');
    expect(htmlSit.indexOf('usuarios-plataforma.situacao-modal.confirmar')).toBeLessThan(
      htmlSit.indexOf('usuarios-plataforma.situacao-modal.cancelar'),
    );
  });

  it('exibe aviso claro quando a API devolve 403', () => {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoUsuarios
          consulta={{
            data: undefined,
            isPending: false,
            isError: true,
            error: new ErroPortal(403, 'PERFIL_SEM_ACESSO', 'Sem permissão'),
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('usuarios-plataforma.sem-permissao');
    expect(html).not.toContain('usuarios-plataforma.novo');
  });
});
