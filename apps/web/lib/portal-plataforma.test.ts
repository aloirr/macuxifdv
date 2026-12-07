/** T-0214 (desenho §8.3; spec docs/design/T-0214/README.md §1, §3 e §7): regras puras do portal Plataforma. */
import { describe, expect, it } from 'vitest';

import {
  buscaSemEmpresa,
  CHAVE_EMPRESA_ATUAL,
  clienteVaiAoBko,
  comEmpresa,
  destinoDaFichaAntiga,
  destinoDoClienteNoBko,
  ehTelaDaEmpresa,
  empresaDaTela,
  empresaDoEndereco,
  empresaDoSeletor,
  enderecoDoBko,
  filtrarEmpresas,
  grupoDaPlataforma,
  guardarEmpresaAtual,
  itemAtivoDaPlataforma,
  lerEmpresaAtual,
  MENU_PLATAFORMA,
  menuDaSessao,
  paginaNoRegistro,
  trilhaDaPlataforma,
} from './portal-plataforma';
import { paginaDoBkoExiste } from './portal-paginas-bko';

const UMA = '0b6f1a52-5c1e-4c4e-9a43-000000000001';

function memoria(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('admin do cliente no /config vai ao BKO (desenho §8.3)', () => {
  it('raiz, entrada e escolha da empresa → Dados cadastrais, com e sem o /config', () => {
    for (const c of [
      '/config',
      '/config/',
      '/config/entrar',
      '/config/escolher-empresa',
      '/',
      '/entrar',
      '/escolher-empresa',
      '/config/empresas',
      '/config/qualquer',
    ]) {
      expect(destinoDoClienteNoBko(c)).toBe('/empresa/dados');
    }
  });
  it('ficha antiga: #empresa e sem # → Dados cadastrais; #integracao e #dados → Integração', () => {
    expect(destinoDoClienteNoBko(`/config/empresas/${UMA}`, '#empresa')).toBe('/empresa/dados');
    expect(destinoDoClienteNoBko(`/config/empresas/${UMA}`, '')).toBe('/empresa/dados');
    expect(destinoDoClienteNoBko(`/config/empresas/${UMA}`, '#integracao')).toBe('/empresa/integracao');
    expect(destinoDoClienteNoBko(`/empresas/${UMA}`, '#dados')).toBe('/empresa/integracao');
    // `#integracao` fora da ficha não muda o destino
    expect(destinoDoClienteNoBko('/config/escolher-empresa', '#integracao')).toBe('/empresa/dados');
  });
  it('telas novas do grupo Empresa → as mesmas do BKO', () => {
    expect(destinoDoClienteNoBko('/config/empresa/dados')).toBe('/empresa/dados');
    expect(destinoDoClienteNoBko('/config/empresa/licencas')).toBe('/empresa/licencas');
    expect(destinoDoClienteNoBko('/empresa/integracao')).toBe('/empresa/integracao');
  });
  it('na entrada, a página de onde a guarda mandou decide; fora da entrada, não', () => {
    expect(destinoDoClienteNoBko('/config/entrar', '', `/config/empresas/${UMA}#integracao`)).toBe(
      '/empresa/integracao',
    );
    expect(destinoDoClienteNoBko('/entrar', '', `/config/empresas/${UMA}#empresa`)).toBe('/empresa/dados');
    expect(destinoDoClienteNoBko('/config/escolher-empresa', '', `/config/empresas/${UMA}#integracao`)).toBe(
      '/empresa/dados',
    );
    // a entrada já navegou para o retorno, e o `#` ainda não chegou ao endereço
    expect(destinoDoClienteNoBko(`/config/empresas/${UMA}`, '', `/config/empresas/${UMA}#integracao`)).toBe(
      '/empresa/integracao',
    );
  });
  it('endereço do BKO: caminho no fdv. e nos outros hosts; no config. antigo, o fdv. do mesmo domínio', () => {
    expect(enderecoDoBko('/empresa/dados', { protocol: 'https:', hostname: 'fdv.macuxifdv.com.br' })).toBe(
      '/empresa/dados',
    );
    expect(enderecoDoBko('/empresa/dados', { protocol: 'http:', hostname: 'localhost', port: '3000' })).toBe(
      '/empresa/dados',
    );
    expect(
      enderecoDoBko('/empresa/integracao', {
        protocol: 'https:',
        hostname: 'config.macuxifdv.com.br',
        port: '',
      }),
    ).toBe('https://fdv.macuxifdv.com.br/empresa/integracao');
    expect(
      enderecoDoBko('/empresa/dados', { protocol: 'http:', hostname: 'config.localhost', port: '3311' }),
    ).toBe('http://fdv.localhost:3311/empresa/dados');
  });
});

describe('admin do cliente só vai ao BKO quando a página existe no registro (🔴 do lote B)', () => {
  const pagina = (caminho: string, apps?: readonly string[]) => ({ caminho, ...(apps ? { apps } : {}) });
  it('registro: só as páginas declaradas que valem para o web', () => {
    const existe = paginaNoRegistro([
      { paginas: [pagina('empresa/dados'), pagina('empresa/licencas', ['campo'])] },
      {},
      { paginas: [pagina('empresa/integracao', ['web', 'gestao'])] },
    ]);
    expect(existe('empresa/dados')).toBe(true);
    expect(existe('empresa/licencas')).toBe(false);
    expect(existe('empresa/integracao')).toBe(true);
    expect(existe('/empresa/dados')).toBe(false);
  });
  it('sem as páginas no registro: fica no portal (null), em qualquer caminho', () => {
    const nenhuma = paginaNoRegistro([{ paginas: [pagina('clientes')] }]);
    for (const [c, h] of [
      ['/config/entrar', ''],
      ['/config/empresa/dados', ''],
      ['/config/empresa/licencas', ''],
      ['/config/empresa/integracao', ''],
      [`/config/empresas/${UMA}`, '#integracao'],
    ] as const) {
      expect(clienteVaiAoBko(c, h, null, nenhuma)).toBeNull();
    }
  });
  it('com as três páginas no registro: vai ao destino equivalente do BKO', () => {
    const todas = paginaNoRegistro([
      { paginas: [pagina('empresa/dados'), pagina('empresa/licencas')] },
      { paginas: [pagina('empresa/integracao')] },
    ]);
    expect(clienteVaiAoBko('/config/entrar', '', null, todas)).toBe('/empresa/dados');
    expect(clienteVaiAoBko('/config/empresa/licencas', '', null, todas)).toBe('/empresa/licencas');
    expect(clienteVaiAoBko(`/config/empresas/${UMA}`, '#integracao', null, todas)).toBe('/empresa/integracao');
    expect(clienteVaiAoBko('/config/entrar', '', `/config/empresas/${UMA}#dados`, todas)).toBe('/empresa/integracao');
  });
  it('só uma página no registro: vai só para ela; nas outras, fica', () => {
    const soDados = paginaNoRegistro([{ paginas: [pagina('empresa/dados')] }]);
    expect(clienteVaiAoBko('/config/empresa/dados', '', null, soDados)).toBe('/empresa/dados');
    expect(clienteVaiAoBko('/config/empresa/integracao', '', null, soDados)).toBeNull();
  });
  it('o registro real do BKO é o dos módulos instalados (as páginas deles entram sem mudar o portal)', () => {
    expect(paginaDoBkoExiste('clientes')).toBe(true);
    expect(paginaDoBkoExiste('empresa/integracao')).toBe(true);
    expect(paginaDoBkoExiste('nao-existe')).toBe(false);
  });
  it('no portal, o admin do cliente vê só o grupo Empresa e só a empresa da sessão', () => {
    expect(menuDaSessao(true)).toBe(MENU_PLATAFORMA);
    expect(menuDaSessao(false).map((g) => g.id)).toEqual(['empresa']);
    const lista = [{ id: 'a' }, { id: UMA }];
    expect(empresaDaTela(lista, 'a', { timeMacuxi: false, empresa: UMA })?.id).toBe(UMA);
    expect(empresaDaTela(lista, 'a', { timeMacuxi: false, empresa: 'outra' })).toBeNull();
    expect(empresaDaTela(lista, 'a', { timeMacuxi: false, empresa: null })).toBeNull();
    expect(empresaDaTela(lista, UMA, { timeMacuxi: true, empresa: null })?.id).toBe(UMA);
    expect(empresaDaTela(lista, null, { timeMacuxi: true, empresa: null })?.id).toBe('a');
  });
});

describe('ficha antiga do time Macuxi', () => {
  it('/config/empresas/<id> → a tela nova com a empresa no endereço', () => {
    expect(destinoDaFichaAntiga(UMA, '#empresa')).toBe(`/config/empresa/dados?empresa=${UMA}`);
    expect(destinoDaFichaAntiga(UMA, '')).toBe(`/config/empresa/dados?empresa=${UMA}`);
    expect(destinoDaFichaAntiga(UMA, '#integracao')).toBe(`/config/empresa/integracao?empresa=${UMA}`);
    expect(destinoDaFichaAntiga(UMA, '#dados')).toBe(`/config/empresa/integracao?empresa=${UMA}`);
    expect(destinoDaFichaAntiga(UMA, '#bases')).toBe(`/config/empresa/dados?empresa=${UMA}`);
    expect(comEmpresa('/config/empresa/licencas', 'a b')).toBe('/config/empresa/licencas?empresa=a%20b');
  });
});

describe('menu do portal (T-0234: ordem alfabética + trilha em paridade com ERP)', () => {
  it('Empresa (Dados cadastrais · Integração · Licenças) e Plataforma (Assistente IA · Comunicados · Diagnósticos · Empresas · Frases da carga)', () => {
    expect(MENU_PLATAFORMA.map((g) => [g.titulo, g.itens.map((i) => i.rotulo)])).toEqual([
      ['Empresa', ['Dados cadastrais', 'Integração', 'Licenças']],
      ['Plataforma', ['Assistente IA', 'Comunicados', 'Diagnósticos', 'Empresas', 'Frases da carga']],
    ]);
    expect(MENU_PLATAFORMA[0]?.itens.map((i) => i.href)).toEqual([
      '/config/empresa/dados',
      '/config/empresa/integracao',
      '/config/empresa/licencas',
    ]);
  });
  it('item ativo, grupo e trilha pelo caminho; Empresas não confunde com Empresa', () => {
    expect(itemAtivoDaPlataforma('/config/inicio')).toBe('/config/inicio');
    expect(itemAtivoDaPlataforma('/inicio')).toBe('/config/inicio');
    expect(itemAtivoDaPlataforma('/config/empresa/licencas')).toBe('/config/empresa/licencas');
    expect(itemAtivoDaPlataforma('/empresa/integracao')).toBe('/config/empresa/integracao');
    expect(itemAtivoDaPlataforma('/config/empresas')).toBe('/config/empresas');
    expect(itemAtivoDaPlataforma('/config/empresas/nova')).toBe('/config/empresas');
    expect(itemAtivoDaPlataforma('/config/entrar')).toBeNull();
    expect(grupoDaPlataforma('/config/empresa/dados')).toBe('empresa');
    expect(grupoDaPlataforma('/config/diagnosticos')).toBe('plataforma');
    expect(grupoDaPlataforma(null)).toBe('plataforma');
    expect(ehTelaDaEmpresa('/config/empresa/dados')).toBe(true);
    expect(ehTelaDaEmpresa('/config/empresas')).toBe(false);
    expect(trilhaDaPlataforma('/config/inicio', '/config/inicio')).toEqual([{ rotulo: 'Início' }]);
    expect(trilhaDaPlataforma('/config/empresas', '/config/empresas')).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Empresas' },
    ]);
    expect(trilhaDaPlataforma('/config/empresas', '/config/empresas/nova')).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Empresas', href: '/config/empresas' },
      { rotulo: 'Nova empresa' },
    ]);
    expect(trilhaDaPlataforma('/config/perfis', '/config/perfis')).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Perfis' },
    ]);
  });
});

describe('empresa do seletor', () => {
  const lista = [
    { id: 'a', razao_social: 'Distribuidora Uma Ltda', codigo: 'distribuidora-uma' },
    { id: 'b', razao_social: 'Atacado Norte S.A.', codigo: 'am4821' },
    { id: 'c', razao_social: 'Comércio São José', codigo: 'sj01' },
  ];
  it('a guardada, se está na lista; senão a primeira; lista vazia = nenhuma', () => {
    expect(empresaDoSeletor(lista, 'b')?.id).toBe('b');
    expect(empresaDoSeletor(lista, 'x')?.id).toBe('a');
    expect(empresaDoSeletor(lista, null)?.id).toBe('a');
    expect(empresaDoSeletor([], 'a')).toBeNull();
  });
  it('guarda no sessionStorage com a chave da tarefa; id inválido não entra', () => {
    const st = memoria();
    expect(lerEmpresaAtual(st)).toBeNull();
    guardarEmpresaAtual(UMA, st);
    expect(st.getItem(CHAVE_EMPRESA_ATUAL)).toBe(JSON.stringify(UMA));
    expect(CHAVE_EMPRESA_ATUAL).toBe('macuxi.portal.empresa-atual');
    guardarEmpresaAtual('../fora', st);
    expect(lerEmpresaAtual(st)).toBe(UMA);
  });
  it('?empresa= do endereço: lido e retirado da busca', () => {
    expect(empresaDoEndereco(`?empresa=${UMA}`)).toBe(UMA);
    expect(empresaDoEndereco('?empresa=%2F%2Fx')).toBeNull();
    expect(empresaDoEndereco('')).toBeNull();
    expect(buscaSemEmpresa(`?empresa=${UMA}`)).toBe('');
    expect(buscaSemEmpresa(`?pagina=2&empresa=${UMA}`)).toBe('?pagina=2');
  });
  it('busca "Buscar empresa ou código": nome ou código, sem maiúsculas e acentos', () => {
    expect(filtrarEmpresas(lista, '').map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(filtrarEmpresas(lista, 'AM48').map((e) => e.id)).toEqual(['b']);
    expect(filtrarEmpresas(lista, 'comercio sao').map((e) => e.id)).toEqual(['c']);
    expect(filtrarEmpresas(lista, 'zzz')).toEqual([]);
  });
});
