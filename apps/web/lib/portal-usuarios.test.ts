import { describe, expect, it } from 'vitest';
import type { SessaoAtivaPortal, UsuarioPlataforma } from '@macuxi/platform-sdk';

import {
  filtrarUsuariosPlataforma,
  formatarUltimoAcesso,
  perfisDisponiveisParaAtor,
  permissoesUsuariosPlataforma,
  podeGerirAlvoPlataforma,
  podeVerUsuariosPlataforma,
} from './portal-usuarios';
import { grupoDaPlataforma, itemAtivoDaPlataforma, menuDaSessao, trilhaDaPlataforma } from './portal-plataforma';

const USUARIOS: UsuarioPlataforma[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    nome: 'Alexandre Master',
    email: 'master@macuxi.com.br',
    perfil: 'superadmin',
    ativo: true,
    ultimo_acesso_em: '2026-12-06T16:00:00.000Z',
    created_at: '2026-11-01T12:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    nome: 'Carla Administradora',
    email: 'carla@macuxi.com.br',
    perfil: 'administrador',
    ativo: true,
    ultimo_acesso_em: null,
    created_at: '2026-11-10T12:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    nome: 'João Analista',
    email: 'joao@macuxi.com.br',
    perfil: 'consulta_equipe',
    ativo: false,
    ultimo_acesso_em: '2026-12-01T14:30:00.000Z',
    created_at: '2026-11-15T12:00:00.000Z',
  },
];

describe('T-0161: regras puras de Usuários da plataforma (/config/usuarios)', () => {
  it('resolve permissões da sessão: Master tem tudo; Administrador e Analista seguem a matriz; cliente não acessa', () => {
    const base: SessaoAtivaPortal = {
      tipo: 'super_admin',
      empresa: null,
      empresas: [],
      usuario: { nome: 'Op', perfil: 'superadmin', cargo: null },
      perfil_plataforma: 'superadmin',
      matriz_plataforma: null,
    };
    expect(permissoesUsuariosPlataforma(base)).toEqual({ ver: true, criar: true, editar: true, inativar: true });
    expect(podeVerUsuariosPlataforma(base)).toBe(true);

    const analista: SessaoAtivaPortal = {
      ...base,
      perfil_plataforma: 'consulta_equipe',
      matriz_plataforma: {
        auditoria: { ver: true, criar: false, editar: false, inativar: false },
        empresas: { ver: true, criar: false, editar: false, inativar: false },
        integracao: { ver: true, criar: false, editar: false, inativar: false },
        notificacoes: { ver: true, criar: false, editar: false, inativar: false },
        usuarios_plataforma: { ver: true, criar: false, editar: false, inativar: false },
        usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
      },
    };
    expect(permissoesUsuariosPlataforma(analista)).toEqual({ ver: true, criar: false, editar: false, inativar: false });

    const cliente: SessaoAtivaPortal = { ...base, tipo: 'admin_cliente', perfil_plataforma: null };
    expect(podeVerUsuariosPlataforma(cliente)).toBe(false);
  });

  it('aplica hierarquia estrita: nunca gere Master nem a si mesmo; Administrador gere apenas Analista', () => {
    const [master, admin, analista] = USUARIOS as [UsuarioPlataforma, UsuarioPlataforma, UsuarioPlataforma];
    expect(podeGerirAlvoPlataforma(master.id, 'superadmin', master)).toBe(false);
    expect(podeGerirAlvoPlataforma(master.id, 'superadmin', admin)).toBe(true);
    expect(podeGerirAlvoPlataforma(master.id, 'superadmin', analista)).toBe(true);

    expect(podeGerirAlvoPlataforma(admin.id, 'administrador', master)).toBe(false);
    expect(podeGerirAlvoPlataforma(admin.id, 'administrador', admin)).toBe(false);
    expect(podeGerirAlvoPlataforma(admin.id, 'administrador', analista)).toBe(true);

    expect(podeGerirAlvoPlataforma(analista.id, 'consulta_equipe', admin)).toBe(false);
    expect(
      podeGerirAlvoPlataforma(master.id, 'superadmin', {
        id: '99999999-9999-4999-8999-999999999999',
        perfil: 'administrador',
        email: 'superadmin@macuxifdv.com.br',
      }),
    ).toBe(false);
    expect(perfisDisponiveisParaAtor('superadmin')).toEqual(['administrador', 'consulta_equipe']);
    expect(perfisDisponiveisParaAtor('administrador')).toEqual(['consulta_equipe']);
    expect(perfisDisponiveisParaAtor('consulta_equipe')).toEqual([]);
  });

  it('filtra por nome/e-mail sem acento, por perfil e por situação; formata último acesso em Manaus', () => {
    expect(filtrarUsuariosPlataforma(USUARIOS, 'joao', 'todos', 'todas').map((u) => u.id)).toEqual([USUARIOS[2]!.id]);
    expect(filtrarUsuariosPlataforma(USUARIOS, 'carla@', 'administrador', 'ativo').map((u) => u.id)).toEqual([
      USUARIOS[1]!.id,
    ]);
    expect(filtrarUsuariosPlataforma(USUARIOS, '', 'todos', 'inativo').map((u) => u.id)).toEqual([USUARIOS[2]!.id]);
    expect(formatarUltimoAcesso(null)).toBe('Nunca acessou');
    expect(formatarUltimoAcesso('2026-12-06T16:00:00.000Z')).toMatch(/06\/12\/2026/);
  });

  it('integra /config/usuarios no menu da Plataforma em ordem alfabética e na trilha', () => {
    const menuMaster = menuDaSessao(true, true).find((g) => g.id === 'plataforma')!.itens.map((i) => i.rotulo);
    expect(menuMaster).toEqual([
      'Assistente IA',
      'Banco de Dados',
      'Comunicados',
      'Contas',
      'Diagnósticos',
      'E-mail',
      'Empresas',
      'Frases da carga',
      'Perfis',
      'Usuários',
    ]);
    const menuComVer = menuDaSessao(true, false, true).find((g) => g.id === 'plataforma')!.itens.map((i) => i.rotulo);
    expect(menuComVer).toContain('Usuários');
    expect(menuComVer).not.toContain('Perfis');
    expect(itemAtivoDaPlataforma('/config/usuarios')).toBe('/config/usuarios');
    expect(grupoDaPlataforma('/config/usuarios')).toBe('plataforma');
    expect(trilhaDaPlataforma('/config/usuarios', '/config/usuarios')).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Usuários' },
    ]);
  });
});
