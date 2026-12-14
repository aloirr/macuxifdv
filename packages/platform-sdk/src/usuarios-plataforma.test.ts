import { describe, expect, it } from 'vitest';
import {
  CriarUsuarioPlataformaEntradaSchema,
  EditarUsuarioPlataformaEntradaSchema,
  ListaUsuariosPlataformaSchema,
  RedefinirSenhaUsuarioPlataformaEntradaSchema,
  ROTA_PORTAL_USUARIOS,
  SituacaoUsuarioPlataformaEntradaSchema,
} from './usuarios-plataforma';

describe('T-0161: contratos Zod de usuários da plataforma', () => {
  it('normaliza e-mail e valida criação apenas para perfis editáveis', () => {
    expect(ROTA_PORTAL_USUARIOS).toBe('/v1/plataforma/usuarios');
    const ok = CriarUsuarioPlataformaEntradaSchema.parse({
      nome: '  Ana Operadora  ',
      email: '  Ana.Op@Macuxi.Test ',
      perfil: 'consulta_equipe',
      senha: 'SenhaForte123!',
    });
    expect(ok).toEqual({
      nome: 'Ana Operadora',
      email: 'ana.op@macuxi.test',
      perfil: 'consulta_equipe',
      senha: 'SenhaForte123!',
    });
    expect(
      CriarUsuarioPlataformaEntradaSchema.safeParse({
        nome: 'Master Fake',
        email: 'master@macuxi.test',
        perfil: 'superadmin',
        senha: 'SenhaForte123!',
      }).success,
    ).toBe(false);
    expect(
      CriarUsuarioPlataformaEntradaSchema.safeParse({
        nome: 'Ana',
        email: 'ana@macuxi.test',
        perfil: 'administrador',
        senha: 'curta',
      }).success,
    ).toBe(false);
  });

  it.each(['SemSimbolo8', '1234567!', 'Abcdefg ', 'Árvore!', ' SenhaLonga!', 'a      !', 'a   b  !', 'A!'.padEnd(129, 'a')])(
    'recusa senha fora da política na criação e na redefinição (%#)',
    (senha) => {
      const operador = { nome: 'Ana', email: 'ana@macuxi.test', perfil: 'administrador', senha };
      expect(CriarUsuarioPlataformaEntradaSchema.safeParse(operador).success).toBe(false);
      expect(RedefinirSenhaUsuarioPlataformaEntradaSchema.safeParse({ senha }).success).toBe(false);
    },
  );

  it('aceita letras acentuadas e especial sem exigir número', () => {
    expect(RedefinirSenhaUsuarioPlataformaEntradaSchema.parse({ senha: 'Árvores!' }).senha).toBe('Árvores!');
  });

  it('edição exige ao menos um campo e situação/senha validam estritamente', () => {
    expect(EditarUsuarioPlataformaEntradaSchema.safeParse({}).success).toBe(false);
    expect(EditarUsuarioPlataformaEntradaSchema.safeParse({ nome: 'Novo Nome' }).success).toBe(true);
    expect(SituacaoUsuarioPlataformaEntradaSchema.safeParse({ ativo: false }).success).toBe(true);
    expect(RedefinirSenhaUsuarioPlataformaEntradaSchema.safeParse({ senha: 'NovaSenha123!' }).success).toBe(true);
    expect(
      ListaUsuariosPlataformaSchema.safeParse({
        ator_id: '00000000-0000-4000-8000-000000000001',
        ator_perfil: 'superadmin',
        usuarios: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            nome: 'Master',
            email: 'master@macuxi.test',
            perfil: 'superadmin',
            ativo: true,
            ultimo_acesso_em: null,
            created_at: '2026-12-06T12:00:00.000000Z',
          },
        ],
      }).success,
    ).toBe(true);
  });
});
