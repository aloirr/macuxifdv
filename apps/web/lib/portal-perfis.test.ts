import { describe, expect, it } from 'vitest';
import type { MatrizPerfisPlataforma } from '@macuxi/platform-sdk';
import {
  alternarPermissaoPlataforma,
  assuntoComFixoPlataforma,
  CAMINHO_PERFIS,
  clonarMatrizPlataforma,
  diferencaMatrizPlataforma,
  ehMasterNaSessao,
  LINHAS_MATRIZ_PLATAFORMA,
  parTravadoPlataforma,
  rotuloUsuariosPerfil,
  tituloDialogoPerfil,
} from './portal-perfis';
import { grupoDaPlataforma, itemAtivoDaPlataforma, menuDaSessao } from './portal-plataforma';

const MATRIZ: MatrizPerfisPlataforma = {
  auditoria: { ver: true, criar: false, editar: false, inativar: false },
  empresas: { ver: true, criar: false, editar: false, inativar: false },
  integracao: { ver: true, criar: false, editar: true, inativar: false },
  notificacoes: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_plataforma: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
};

const TRAVADOS_ANALISTA = {
  travados: ['usuarios_plataforma.criar', 'usuarios_plataforma.editar', 'usuarios_plataforma.inativar'],
};

describe('P1-3: portal-perfis — regras puras, matriz 7 linhas, trava D3 e menu só do Master', () => {
  it('as 7 linhas da matriz seguem ordem alfabética pt-BR com Perfis no meio', () => {
    expect(LINHAS_MATRIZ_PLATAFORMA.map((l) => l.rotulo)).toEqual([
      'Auditoria',
      'Empresas',
      'Integração',
      'Notificações',
      'Perfis',
      'Usuários da plataforma',
      'Usuários dos clientes',
    ]);
  });

  it('menuDaSessao exibe Perfis somente para o Master e reconhece o caminho ativo', () => {
    const platNormal = menuDaSessao(true, false).find((g) => g.id === 'plataforma')?.itens.map((i) => i.rotulo) ?? [];
    expect(platNormal).not.toContain('Perfis');

    const platMaster = menuDaSessao(true, true).find((g) => g.id === 'plataforma')?.itens.map((i) => i.rotulo) ?? [];
    expect(platMaster).toContain('Perfis');

    expect(itemAtivoDaPlataforma('/config/perfis')).toBe(CAMINHO_PERFIS);
    expect(grupoDaPlataforma(CAMINHO_PERFIS)).toBe('plataforma');
    expect(ehMasterNaSessao({ tipo: 'super_admin', empresa: null, empresas: [], perfil_plataforma: 'superadmin' })).toBe(true);
    expect(ehMasterNaSessao({ tipo: 'super_admin', empresa: null, empresas: [], perfil_plataforma: 'administrador' })).toBe(false);
    expect(ehMasterNaSessao({ tipo: 'admin_cliente', empresa: null, empresas: [], perfil_plataforma: null })).toBe(false);
  });

  it('trava D3 impede alterar pares travados e mantém selo Fixo só em Usuários da plataforma do Analista', () => {
    expect(assuntoComFixoPlataforma(TRAVADOS_ANALISTA, 'usuarios_plataforma')).toBe(true);
    expect(assuntoComFixoPlataforma(TRAVADOS_ANALISTA, 'empresas')).toBe(false);
    expect(parTravadoPlataforma(TRAVADOS_ANALISTA, 'usuarios_plataforma', 'criar')).toBe(true);
    expect(parTravadoPlataforma(TRAVADOS_ANALISTA, 'usuarios_plataforma', 'ver')).toBe(false);

    const mesma = alternarPermissaoPlataforma(MATRIZ, TRAVADOS_ANALISTA, 'usuarios_plataforma', 'criar', true);
    expect(mesma).toBe(MATRIZ);
  });

  it('alternarPermissaoPlataforma liga ver ao marcar escrita, desliga escrita ao desmarcar ver e ignora verbo não aplicável', () => {
    const semEmpresas = alternarPermissaoPlataforma(MATRIZ, { travados: [] }, 'empresas', 'ver', false);
    expect(semEmpresas.empresas).toEqual({ ver: false, criar: false, editar: false, inativar: false });

    const comEditar = alternarPermissaoPlataforma(semEmpresas, { travados: [] }, 'empresas', 'editar', true);
    expect(comEditar.empresas).toEqual({ ver: true, criar: false, editar: true, inativar: false });

    // Auditoria não aplica criar
    expect(alternarPermissaoPlataforma(MATRIZ, { travados: [] }, 'auditoria', 'criar', true)).toBe(MATRIZ);
  });

  it('diferencaMatrizPlataforma devolve null quando nada mudou e só os pares alterados quando mudou', () => {
    const copia = clonarMatrizPlataforma(MATRIZ);
    expect(diferencaMatrizPlataforma(MATRIZ, copia)).toBeNull();

    const alterada = alternarPermissaoPlataforma(MATRIZ, TRAVADOS_ANALISTA, 'empresas', 'editar', true);
    expect(diferencaMatrizPlataforma(MATRIZ, alterada)).toEqual({ empresas: { editar: true } });
  });

  it('formata rótulos de contagem e título do modal em pt-BR', () => {
    expect(rotuloUsuariosPerfil(1)).toBe('1 usuário');
    expect(rotuloUsuariosPerfil(3)).toBe('3 usuários');
    expect(tituloDialogoPerfil('administrador')).toBe('Editar perfil · Administrador');
    expect(tituloDialogoPerfil('consulta_equipe')).toBe('Editar perfil · Analista');
  });
});
