import { describe, expect, it } from 'vitest';
import { novoPerfilAberto, perfilDosModulos, perfilEmEdicao, urlDaJanelaDePerfil } from './parametros-url';

const q = (s: string) => new URLSearchParams(s);

describe('parâmetros de URL dos painéis Perfis e Módulos (/parametros/acesso)', () => {
  it('filtrar o perfil em Módulos não abre a edição em Perfis', () => {
    const p = q('nivel=perfil&modulos_perfil=promotor');
    expect(perfilEmEdicao(p)).toBeNull();
    expect(novoPerfilAberto(p)).toBe(false);
    expect(perfilDosModulos(p)).toBe('promotor');
  });
  it('editar um perfil em Perfis (?editar_perfil= ou ?editar=) não muda o filtro de Módulos', () => {
    for (const s of ['editar_perfil=gerente', 'editar=gerente']) {
      const p = q(s);
      expect(perfilEmEdicao(p)).toBe('gerente');
      expect(perfilDosModulos(p)).toBeNull();
    }
  });
  it('?novo=1 abre a janela de criação sem colidir com Módulos', () => {
    expect(novoPerfilAberto(q('novo=1'))).toBe(true);
    expect(novoPerfilAberto(q('novo=0'))).toBe(false);
    expect(perfilEmEdicao(q('novo=1'))).toBeNull();
    expect(perfilDosModulos(q('novo=1&nivel=perfil&modulos_perfil=promotor'))).toBe('promotor');
  });
  it('link antigo /perfis?perfil=X abre a edição em Perfis e não filtra Módulos', () => {
    const p = q('perfil=supervisor');
    expect(perfilEmEdicao(p)).toBe('supervisor');
    expect(perfilDosModulos(p)).toBeNull();
  });
  it('link antigo de Módulos com nivel e perfil não abre a edição em Perfis', () => {
    expect(perfilEmEdicao(q('nivel=perfil&perfil=promotor'))).toBeNull();
  });
  it('link antigo /usuarios-e-modulos?nivel=perfil&perfil=X filtra Módulos pelo perfil', () => {
    expect(perfilDosModulos(q('nivel=perfil&perfil=promotor'))).toBe('promotor');
    expect(perfilDosModulos(q('nivel=perfil&perfil=promotor&editar_perfil=gerente'))).toBeNull();
    expect(perfilDosModulos(q('nivel=perfil&perfil=promotor&editar=gerente'))).toBeNull();
    expect(perfilDosModulos(q('perfil=supervisor'))).toBeNull();
  });
  it('urlDaJanelaDePerfil abre/fecha Perfis preservando o filtro de Módulos', () => {
    const base = q('nivel=perfil&modulos_perfil=promotor');
    expect(urlDaJanelaDePerfil('/parametros/acesso', base, { tipo: 'novo' })).toBe('/parametros/acesso?nivel=perfil&modulos_perfil=promotor&novo=1');
    expect(urlDaJanelaDePerfil('/parametros/acesso', q('novo=1&nivel=perfil&modulos_perfil=promotor'), { tipo: 'editar', codigo: 'analista_2' })).toBe(
      '/parametros/acesso?nivel=perfil&modulos_perfil=promotor&editar_perfil=analista_2',
    );
    expect(urlDaJanelaDePerfil('/parametros/acesso', q('editar=gerente&nivel=perfil&modulos_perfil=promotor'), { tipo: 'fechar' })).toBe(
      '/parametros/acesso?nivel=perfil&modulos_perfil=promotor',
    );
    expect(urlDaJanelaDePerfil('/parametros/acesso', q('perfil=supervisor'), { tipo: 'fechar' })).toBe('/parametros/acesso');
  });
});
