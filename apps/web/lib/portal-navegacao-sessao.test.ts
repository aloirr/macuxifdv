import { describe, expect, it } from 'vitest';

import { navegacaoDaSessaoPortal } from './portal-plataforma';
import type { SessaoPortal } from './portal-sessao';

const equipe: SessaoPortal = {
  tipo: 'super_admin', empresas: [], empresa: null,
  token: 'x'.repeat(40), expira_em: '2026-12-02T15:00:00Z', sessao_expira_em: '2026-12-02T18:00:00Z',
};
const empresa = { id: '00000000-0000-4000-a000-000000000001', codigo: 'teste', nome: 'Empresa de teste' };
const cliente: SessaoPortal = { ...equipe, tipo: 'admin_cliente', empresas: [empresa], empresa };
const rotasEmpresa = ['/config/empresa/dados', '/config/empresa/integracao', '/config/empresa/licencas'];
const rotasPlataforma = ['/config/ia', '/config/comunicados', '/config/diagnosticos', '/config/empresas', '/config/frases-carga'];

describe('fonte de navegação do portal atual', () => {
  it('preserva os oito destinos, o seletor e a marca da equipe sem empresa selecionada', () => {
    const fonte = navegacaoDaSessaoPortal(equipe, '/config/diagnosticos/exemplo');
    expect(fonte.menu.map((g) => g.id)).toEqual(['empresa', 'plataforma']);
    expect(fonte.menu.flatMap((g) => g.itens.map((i) => i.href))).toEqual([...rotasEmpresa, ...rotasPlataforma]);
    expect(fonte).toMatchObject({ inicio: '/config/empresas', ativo: '/config/diagnosticos', exibeSeletor: true });
    expect(Object.keys(fonte).sort()).toEqual(['ativo', 'exibeSeletor', 'inicio', 'menu', 'trilha']);
  });

  it.each([cliente, { ...cliente, empresa: null }, null, undefined])(
    'restringe as entradas aos destinos de Empresa sem expor o seletor de equipe',
    (sessao) => {
      const fonte = navegacaoDaSessaoPortal(sessao, '/config/empresa/dados');
      expect(fonte.menu.flatMap((g) => g.itens.map((i) => i.href))).toEqual(rotasEmpresa);
      expect(fonte.exibeSeletor).toBe(false);
      expect(fonte.ativo).toBe('/config/empresa/dados');
    },
  );

  it('mantém a volta do cliente para sua ficha ou para a escolha de empresa', () => {
    expect(navegacaoDaSessaoPortal(cliente, '/config').inicio).toBe('/config/empresas/' + empresa.id);
    expect(navegacaoDaSessaoPortal({ ...cliente, empresa: null }, '/config').inicio).toBe('/config/escolher-empresa');
  });
});
