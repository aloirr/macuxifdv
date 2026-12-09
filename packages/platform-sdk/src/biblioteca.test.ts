import { describe, expect, it } from 'vitest';
import {
  BibliotecaLoginEntrada,
  EMAIL_SUPORTE_TECNICO,
  filtrarManuaisPorPermissao,
  montarEmailSuporteTecnico,
  perfilPodeEntrarNaBiblioteca,
  perfilPodeVerTecnicoNaBiblioteca,
  sintetizarRespostaBiblioteca,
} from './biblioteca';

describe('Biblioteca de Conhecimento e Suporte Técnico (T-0251)', () => {
  it('RN-BIB-01: permite acesso à Biblioteca para todo usuário ativo do Time (vendedor, promotor, supervisor, gerente, admin, analista, consulta_equipe, superadmin)', () => {
    for (const perfil of ['vendedor', 'promotor', 'supervisor', 'gerente', 'assistente', 'analista', 'consulta_equipe', 'admin', 'superadmin']) {
      expect(perfilPodeEntrarNaBiblioteca(perfil)).toBe(true);
    }
    expect(perfilPodeEntrarNaBiblioteca('')).toBe(false);
    expect(perfilPodeEntrarNaBiblioteca('desconhecido')).toBe(false);
  });

  it('RN-BIB-02: libera grupo Técnico apenas para analista, consulta_equipe, admin, administrador e superadmin', () => {
    expect(perfilPodeVerTecnicoNaBiblioteca('analista')).toBe(true);
    expect(perfilPodeVerTecnicoNaBiblioteca('consulta_equipe')).toBe(true);
    expect(perfilPodeVerTecnicoNaBiblioteca('admin')).toBe(true);
    expect(perfilPodeVerTecnicoNaBiblioteca('administrador')).toBe(true);
    expect(perfilPodeVerTecnicoNaBiblioteca('superadmin')).toBe(true);

    for (const perfil of ['vendedor', 'promotor', 'supervisor', 'gerente', 'assistente', 'operador']) {
      expect(perfilPodeVerTecnicoNaBiblioteca(perfil)).toBe(false);
    }
  });

  it('RN-BIB-02: filtra manuais técnicos antes de qualquer listagem, ranking ou síntese (zero vazamento)', () => {
    const candidatos = [
      {
        id: '1',
        slug: 'tecnico-troca-banco-dados',
        grupo: 'tecnico' as const,
        categoria: 'Técnico' as const,
        titulo: 'Troca de banco de dados',
        resumo: 'Fluxo via dbctl.',
        conteudo: 'Execute Testar conexão, Copiar banco e Ativar banco pelo dbctl.',
        pontuacao: 15,
      },
      {
        id: '2',
        slug: 'fdv-app-campo-pedidos',
        grupo: 'sistemas' as const,
        categoria: 'FDV' as const,
        titulo: 'Macuxi Campo: catálogo, cliente e envio de pedidos',
        resumo: 'Uso do app em campo.',
        conteudo: 'Faça login apenas com e-mail corporativo e senha e envie pedidos offline.',
        pontuacao: 8,
      },
    ];

    expect(filtrarManuaisPorPermissao(candidatos, false)).toHaveLength(1);
    const sinteseVendedor = sintetizarRespostaBiblioteca('dbctl banco', candidatos, false);
    expect(sinteseVendedor.resultados.every((r) => r.grupo === 'sistemas')).toBe(true);
    expect(sinteseVendedor.resposta).not.toContain('dbctl');
    expect(sinteseVendedor.manual_principal?.slug).toBe('fdv-app-campo-pedidos');

    const sinteseAdmin = sintetizarRespostaBiblioteca('dbctl banco', candidatos, true);
    expect(sinteseAdmin.manual_principal?.slug).toBe('tecnico-troca-banco-dados');
    expect(sinteseAdmin.resposta).toContain('dbctl');
  });

  it('rejeita campo codigo_empresa no login da Biblioteca (strict)', () => {
    expect(BibliotecaLoginEntrada.safeParse({ email: 'ana@thathyany.macuxifdv.com.br', senha: 'Macuxi@2026' }).success).toBe(true);
    expect(
      BibliotecaLoginEntrada.safeParse({
        email: 'ana@thathyany.macuxifdv.com.br',
        senha: 'Macuxi@2026',
        codigo_empresa: 'THATHYANY',
      }).success,
    ).toBe(false);
  });

  it('monta e-mail interno para suporte@macuxifdv.com.br com dados cadastrais do solicitante e empresa', () => {
    const mail = montarEmailSuporteTecnico({
      protocolo: 'SUP-20261209-ABCDEF',
      usuario_nome: 'Carlos Vendedor',
      usuario_email: 'carlos@thathyany.macuxifdv.com.br',
      empresa_nome: 'Thathyany Distribuidora',
      perfil: 'vendedor',
      sistema: 'FDV',
      categoria: 'Dúvida operacional',
      urgencia: 'alta',
      assunto: 'Sincronização de fotos',
      descricao: 'As fotos da visita ficaram pendentes ao sair da loja.',
    });
    expect(mail.para).toBe(EMAIL_SUPORTE_TECNICO);
    expect(mail.assunto).toContain('SUP-20261209-ABCDEF');
    expect(mail.texto).toContain('carlos@thathyany.macuxifdv.com.br');
    expect(mail.texto).toContain('Thathyany Distribuidora');
    expect(mail.html).toContain('Carlos Vendedor');
  });
});
