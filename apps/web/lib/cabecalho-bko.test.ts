/** Cabeçalho do BKO (T-0216, CAB-F1): data e hora no fuso do tenant e a trilha da tela a partir do menu. */
import { describe, expect, it } from 'vitest';

import { dataHoraDoCabecalho, msAteOProximoMinuto, trilhaDoMenu } from './cabecalho-bko';
import type { GrupoMenuBko } from './menu-bko';

const grupo = (id: string, titulo: string, itens: [string, string][], bloqueado = false): GrupoMenuBko => ({
  id,
  titulo,
  itens: itens.map(([href, label]) => ({ href, label, testId: `nav-${id}-${label}` })),
  bloqueado,
  testId: `nav-grupo-${id}`,
});

const GRUPOS: GrupoMenuBko[] = [
  grupo('cadastros', 'Cadastros', [
    ['/clientes', 'Clientes'],
    ['/vendedores', 'Vendedores'],
  ]),
  grupo('trade', 'Trade', [['/trade', 'Trade']]),
  grupo('pesquisa', 'Pesquisa', [['/pesquisa', 'Pesquisas']], true),
  grupo('mais', 'Mais', [['/extra', 'Extra']]),
  grupo('parametros', 'Parâmetros', [
    ['/parametros/acesso', 'Acesso'],
    ['/parametros/pedidos', 'Pedidos'],
  ]),
  grupo('sistema', 'Sistema', [['/auditoria', 'Auditoria']]),
];

describe('dataHoraDoCabecalho', () => {
  it('Manaus (UTC−4): longa, dia curto sem o ano (MC-2410) e hora de 24 h', () => {
    expect(dataHoraDoCabecalho(new Date('2026-11-30T19:45:00Z'), 'America/Manaus')).toEqual({
      longa: 'Segunda, 30 de novembro de 2026 - 15:45',
      diaCurto: 'Seg., 30 nov.',
      hora: '15:45',
    });
  });

  it('a virada do dia segue o fuso do tenant, não o UTC', () => {
    const agora = new Date('2026-12-01T02:30:00Z');
    expect(dataHoraDoCabecalho(agora, 'America/Manaus').longa).toBe('Segunda, 30 de novembro de 2026 - 22:30');
    expect(dataHoraDoCabecalho(agora, 'America/Sao_Paulo').longa).toBe('Segunda, 30 de novembro de 2026 - 23:30');
    expect(dataHoraDoCabecalho(agora, 'UTC').longa).toBe('Terça, 1 de dezembro de 2026 - 02:30');
  });

  it('meia-noite e cinco é 00:05 (nunca 24:05)', () => {
    expect(dataHoraDoCabecalho(new Date('2026-11-30T04:05:00Z'), 'America/Manaus').hora).toBe('00:05');
  });

  it('fuso inválido, vazio ou ausente cai em America/Manaus', () => {
    const agora = new Date('2026-11-30T19:45:00Z');
    for (const fuso of ['Nao/Existe', '', null, undefined]) expect(dataHoraDoCabecalho(agora, fuso).longa).toBe('Segunda, 30 de novembro de 2026 - 15:45');
  });

  it('o relógio espera a virada do minuto', () => {
    expect(msAteOProximoMinuto(new Date('2026-11-30T19:45:00.000Z'))).toBe(60_000);
    expect(msAteOProximoMinuto(new Date('2026-11-30T19:45:59.250Z'))).toBe(750);
  });
});

describe('trilhaDoMenu', () => {
  it('2 níveis: o grupo leva à 1ª tela dele; a tela atual sem link', () => {
    expect(trilhaDoMenu(GRUPOS, '/vendedores', '/vendedores')).toEqual([{ rotulo: 'Cadastros', href: '/clientes' }, { rotulo: 'Vendedores' }]);
  });

  it('a 1ª tela do grupo é a atual: o grupo fica sem link', () => {
    expect(trilhaDoMenu(GRUPOS, '/clientes', '/clientes/123')).toEqual([{ rotulo: 'Cadastros' }, { rotulo: 'Clientes' }]);
  });

  it('Início do BKO, Meu perfil e Notificações (fora do menu)', () => {
    expect(trilhaDoMenu(GRUPOS, null, '/bko')).toEqual([{ rotulo: 'Início' }]);
    expect(trilhaDoMenu(GRUPOS, null, '/perfil')).toEqual([{ rotulo: 'Início', href: '/bko' }, { rotulo: 'Meu perfil' }]);
    expect(trilhaDoMenu(GRUPOS, null, '/bko/notificacoes')).toEqual([{ rotulo: 'Notificações' }]);
  });

  it('grupo de 1 item com o mesmo nome = 1 nível', () => {
    expect(trilhaDoMenu(GRUPOS, '/trade', '/trade')).toEqual([{ rotulo: 'Trade' }]);
  });

  it('tela fora do menu ou de grupo bloqueado: sem trilha', () => {
    expect(trilhaDoMenu(GRUPOS, null, '/apps')).toEqual([]);
    expect(trilhaDoMenu(GRUPOS, '/pesquisa', '/pesquisa')).toEqual([]);
  });

  it('Parâmetros, Sistema e Mais seguem a mesma regra', () => {
    expect(trilhaDoMenu(GRUPOS, '/parametros/pedidos', '/parametros/pedidos')).toEqual([{ rotulo: 'Parâmetros', href: '/parametros/acesso' }, { rotulo: 'Pedidos' }]);
    expect(trilhaDoMenu(GRUPOS, '/auditoria', '/auditoria')).toEqual([{ rotulo: 'Sistema' }, { rotulo: 'Auditoria' }]);
    expect(trilhaDoMenu(GRUPOS, '/extra', '/extra')).toEqual([{ rotulo: 'Mais' }, { rotulo: 'Extra' }]);
  });
});
