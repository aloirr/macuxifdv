import { describe, expect, it } from 'vitest';
import {
  ASSUNTOS_PLATAFORMA,
  EditarPerfilPlataformaEntradaSchema,
  ListaPerfisPlataformaSchema,
  PERFIS_PLATAFORMA,
  PERFIS_PLATAFORMA_EDITAVEIS,
  ROTULO_PERFIL_PLATAFORMA,
  SessaoAtivaPortalSchema,
  VERBOS_PLATAFORMA,
  verboPlataformaSeAplica,
} from './index';

const MATRIZ = {
  auditoria: { ver: true, criar: false, editar: false, inativar: false },
  empresas: { ver: true, criar: false, editar: false, inativar: false },
  integracao: { ver: true, criar: false, editar: true, inativar: false },
  notificacoes: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_plataforma: { ver: true, criar: false, editar: false, inativar: false },
  usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
};

describe('P1-2: contratos de Perfis da plataforma no platform-sdk', () => {
  it('define os 3 perfis fixos, 2 editáveis, 6 assuntos e 4 verbos com rótulos em pt-BR', () => {
    expect(PERFIS_PLATAFORMA).toEqual(['superadmin', 'administrador', 'consulta_equipe']);
    expect(PERFIS_PLATAFORMA_EDITAVEIS).toEqual(['administrador', 'consulta_equipe']);
    expect(ROTULO_PERFIL_PLATAFORMA).toEqual({
      superadmin: 'Master',
      administrador: 'Administrador',
      consulta_equipe: 'Analista',
    });
    expect(ASSUNTOS_PLATAFORMA).toHaveLength(6);
    expect(VERBOS_PLATAFORMA).toEqual(['ver', 'criar', 'editar', 'inativar']);
    expect(verboPlataformaSeAplica('auditoria', 'ver')).toBe(true);
    expect(verboPlataformaSeAplica('auditoria', 'criar')).toBe(false);
    expect(verboPlataformaSeAplica('integracao', 'editar')).toBe(true);
    expect(verboPlataformaSeAplica('integracao', 'inativar')).toBe(false);
    expect(verboPlataformaSeAplica('notificacoes', 'inativar')).toBe(false);
  });

  it('valida ListaPerfisPlataformaSchema e EditarPerfilPlataformaEntradaSchema', () => {
    const lista = ListaPerfisPlataformaSchema.parse({
      contagens: { superadmin: 1, administrador: 2, consulta_equipe: 3 },
      perfis: [
        { perfil: 'administrador', permissoes: MATRIZ, travados: [] },
        { perfil: 'consulta_equipe', permissoes: MATRIZ, travados: ['usuarios_plataforma.criar'] },
      ],
    });
    expect(lista.perfis).toHaveLength(2);
    expect(EditarPerfilPlataformaEntradaSchema.safeParse({ permissoes: { empresas: { editar: true } } }).success).toBe(true);
    expect(EditarPerfilPlataformaEntradaSchema.safeParse({ permissoes: { perfis: { ver: true } } }).success).toBe(false);
    expect(EditarPerfilPlataformaEntradaSchema.safeParse({ permissoes: { empresas: { deletar: true } } }).success).toBe(false);
  });

  it('SessaoAtivaPortalSchema aceita formato aditivo com perfil_plataforma e matriz_plataforma e permanece retrocompatível', () => {
    expect(SessaoAtivaPortalSchema.safeParse({ tipo: 'super_admin', empresa: null, empresas: [] }).success).toBe(true);
    const comPerfil = SessaoAtivaPortalSchema.parse({
      tipo: 'super_admin',
      empresa: null,
      empresas: [],
      perfil_plataforma: 'superadmin',
      matriz_plataforma: MATRIZ,
    });
    expect(comPerfil.perfil_plataforma).toBe('superadmin');
    expect(comPerfil.matriz_plataforma?.usuarios_clientes.editar).toBe(true);
  });
});
