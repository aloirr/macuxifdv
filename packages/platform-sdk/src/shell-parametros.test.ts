/**
 * ADR 0060 (R-20261115-113500, -121000, -122000; spec docs/design/menu-parametros/spec.md): página Parâmetros montada
 * pelas seções declaradas pelos módulos, transição das páginas de parâmetro e módulos de vitrine desativados sem a
 * licença da empresa (a API continua revalidando: RN-CORE-01).
 */
import { describe, expect, it } from 'vitest';
import { defineModule } from './manifesto';
import { criarShell, definirModuloShell } from './shell';

const core = definirModuloShell({
  manifesto: defineModule({
    id: 'core',
    versao: '1.0.0',
    perfis: ['admin', 'analista', 'supervisor'],
    apps: { web: { menus: ['Clientes', 'Perfis de acesso', 'Motivos', 'Plano de RV'] } },
    acoes: { 'acesso.gerir_perfis': { perfis: ['admin'] }, 'parametro.farol': { perfis: ['admin', 'analista'] } },
  }),
  paginas: [
    { id: 'clientes', caminho: 'clientes', titulo: 'Clientes', navegacao: 'Clientes', grupo: 'cadastros', componente: 'Clientes' },
    { id: 'perfis', caminho: 'perfis', titulo: 'Perfis de acesso', navegacao: 'Perfis de acesso', grupo: 'acesso', acao: 'acesso.gerir_perfis', componente: 'Perfis' },
    { id: 'motivos', caminho: 'motivos', titulo: 'Motivos de não venda', navegacao: 'Motivos', grupo: 'cadastros', componente: 'Motivos' },
    { id: 'plano-rv', caminho: 'plano-rv', titulo: 'Plano de RV', navegacao: 'Plano de RV', grupo: 'comercial', componente: 'PlanoRv' },
  ],
  paineisParametros: [
    { id: 'farol', secao: 'clientes', titulo: 'Farol', ordem: 10, acao: 'parametro.farol', componente: 'Farol' },
    { id: 'curvas-abc', secao: 'clientes', titulo: 'Curvas ABC', ordem: 20, componente: 'Curvas' },
    { id: 'desconto', secao: 'produtos', titulo: 'Desconto máximo padrão', ordem: 10, componente: 'Desconto' },
    // painel declarado com o id da página em transição: substitui a página inteira
    { id: 'motivos', secao: 'visitas', titulo: 'Motivos de não venda', ordem: 10, caminhosAntigos: ['motivos-antigo'], componente: 'PainelMotivos' },
  ],
});

const catalogo = definirModuloShell({
  manifesto: defineModule({ id: 'catalogo', versao: '1.0.0', depende: ['core'], perfis: ['admin', 'analista'], apps: { web: { menus: [] } } }),
  paineisParametros: [{ id: 'catalogo', secao: 'produtos', titulo: 'Catálogo', componente: 'Catalogo' }],
});

const promotor = definirModuloShell({
  manifesto: defineModule({ id: 'promotor', versao: '1.0.0', depende: ['core'], perfis: ['admin', 'analista', 'promotor'], apps: { web: { menus: ['Trade', 'Trade marketing'] } } }),
  paginas: [
    { id: 'cadastros', caminho: 'trade-cadastros', titulo: 'Cadastros de trade', navegacao: 'Trade', grupo: 'conteudo_campo', componente: 'TradeCad' },
    { id: 'trade', caminho: 'trade', titulo: 'Trade marketing', navegacao: 'Trade marketing', grupo: 'analise', componente: 'TradeInd' },
  ],
  paineisParametros: [{ id: 'validade', secao: 'trade', titulo: 'Validade', componente: 'Validade' }],
});

const pesquisa = definirModuloShell({
  manifesto: defineModule({ id: 'pesquisa', versao: '1.0.0', depende: ['core'], perfis: ['admin', 'analista'], apps: { web: { menus: ['Pesquisas'] } } }),
  paginas: [{ id: 'pesquisas', caminho: 'pesquisas', titulo: 'Pesquisas', navegacao: 'Pesquisas', grupo: 'cadastros', componente: 'Pesquisas' }],
});

const shell = criarShell('web', [core, catalogo, promotor, pesquisa]);
const TODOS = ['core', 'catalogo', 'promotor', 'pesquisa'] as const;

describe('página Parâmetros (ADR 0060)', () => {
  const visao = shell.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: [...TODOS], modulosContratados: [...TODOS] });
  const secao = (s: string) => visao.parametros.find((x) => x.secao === s);

  it('seções com painel visível, em ordem alfabética do rótulo; caminho parametros/<secao>', () => {
    expect(visao.parametros.map((s) => s.rotulo)).toEqual(['Clientes', 'Metas e RV', 'Perfis de acesso', 'Produtos', 'Trade', 'Visitas']);
    expect(secao('acesso')).toMatchObject({ rotulo: 'Perfis de acesso', caminho: 'parametros/acesso' });
    expect(secao('clientes')).toMatchObject({ caminho: 'parametros/clientes', bloqueado: false });
  });

  it('painéis empilhados por `ordem`, depois pela ordem de dependência do módulo (core antes do catálogo)', () => {
    expect(secao('clientes')?.paineis.map((p) => p.titulo)).toEqual(['Farol', 'Curvas ABC']);
    expect(secao('produtos')?.paineis.map((p) => `${p.modulo}:${p.titulo}`)).toEqual(['core:Desconto máximo padrão', 'catalogo:Catálogo']);
    expect(secao('produtos')?.paineis[1]).toMatchObject({ ancora: 'catalogo-catalogo', testID: 'parametros-catalogo-catalogo', origem: 'painel' });
  });

  it('transição: a página de parâmetro vira painel (origem "pagina") e sai do menu', () => {
    expect(secao('acesso')?.paineis).toEqual([expect.objectContaining({ modulo: 'core', id: 'perfis', titulo: 'Perfis de acesso', origem: 'pagina', componente: 'Perfis' })]);
    expect(secao('metas-e-rv')?.paineis.map((p) => p.id)).toEqual(['plano-rv']);
    const ids = visao.navegacao.map((n) => n.testID);
    expect(ids).not.toContain('nav-core-perfis');
    expect(ids).not.toContain('nav-core-plano-rv');
    expect(ids).not.toContain('nav-core-motivos');
    expect(visao.navegacao.some((n) => n.grupoMenu === 'parametros')).toBe(false);
  });

  it('painel declarado com o id da página em transição substitui a página', () => {
    expect(secao('visitas')?.paineis).toEqual([expect.objectContaining({ id: 'motivos', origem: 'painel', componente: 'PainelMotivos' })]);
  });

  it('links antigos levam à seção com a âncora do painel', () => {
    expect(visao.destinoParametros('/perfis')).toBe('/parametros/acesso#core-perfis');
    expect(visao.destinoParametros('plano-rv')).toBe('/parametros/metas-e-rv#core-plano-rv');
    expect(visao.destinoParametros('motivos')).toBe('/parametros/visitas#core-motivos');
    expect(visao.destinoParametros('motivos-antigo')).toBe('/parametros/visitas#core-motivos');
    expect(visao.destinoParametros('clientes')).toBeNull();
  });

  it('página que foi para Parâmetros não abre pelo endereço; o redirecionamento é o `destinoParametros`', () => {
    for (const c of ['perfis', '/perfis', 'motivos', 'plano-rv']) expect(visao.pagina(c), c).toBeNull();
    expect(visao.pagina('clientes')).toMatchObject({ modulo: 'core', id: 'clientes' });
  });

  it('painel que substitui a página e está oculto pela ação: sem destino (nada aponta para painel invisível)', () => {
    const m = definirModuloShell({
      ...core,
      paineisParametros: [{ id: 'perfis', secao: 'acesso', titulo: 'Perfis de acesso', acao: 'acesso.gerir_perfis', componente: 'PainelPerfis' }],
    });
    const s = criarShell('web', [m]);
    expect(s.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core'] }).destinoParametros('perfis')).toBe('/parametros/acesso#core-perfis');
    const sup = s.montar({ menuParametros: true, perfil: 'supervisor', modulosAtivos: ['core'] });
    expect(sup.destinoParametros('perfis')).toBeNull();
    expect(sup.pagina('perfis')).toBeNull();
  });

  it('página tirada de `paginas` e painel com `caminhosAntigos` (fim da transição): mesmo destino, página null', () => {
    const m = definirModuloShell({
      ...core,
      paginas: core.paginas?.filter((p) => p.id !== 'perfis' && p.id !== 'motivos'),
      paineisParametros: [
        { id: 'perfis', secao: 'acesso', titulo: 'Perfis de acesso', ordem: 10, acao: 'acesso.gerir_perfis', caminhosAntigos: ['perfis'], componente: 'PainelPerfis' },
        { id: 'motivos', secao: 'visitas', titulo: 'Motivos de não venda', ordem: 10, caminhosAntigos: ['motivos'], componente: 'PainelMotivos' },
      ],
    });
    const v = criarShell('web', [m]).montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core'] });
    expect(v.destinoParametros('/perfis')).toBe('/parametros/acesso#core-perfis');
    expect(v.destinoParametros('motivos')).toBe('/parametros/visitas#core-motivos');
    expect(v.pagina('perfis')).toBeNull();
    expect(v.pagina('motivos')).toBeNull();
    expect(v.parametros.find((x) => x.secao === 'acesso')?.paineis).toEqual([expect.objectContaining({ id: 'perfis', origem: 'painel' })]);
  });

  it('painel e página respeitam a ação do perfil; seção sem painel visível some', () => {
    const sup = shell.montar({ menuParametros: true, perfil: 'supervisor', modulosAtivos: ['core'], modulosContratados: ['core'] });
    expect(sup.parametros.find((s) => s.secao === 'clientes')?.paineis.map((p) => p.titulo)).toEqual(['Curvas ABC']);
    expect(sup.parametros.some((s) => s.secao === 'acesso')).toBe(false);
    expect(sup.destinoParametros('perfis')).toBeNull();
  });

  it('D8: o grupo Trade com Cadastros e Indicadores (rótulo da transição)', () => {
    expect(visao.navegacao.filter((n) => n.grupoMenu === 'trade').map((n) => n.rotulo)).toEqual(['Cadastros', 'Indicadores']);
    expect(visao.navegacao.find((n) => n.id === 'pesquisas')).toMatchObject({ grupoMenu: 'pesquisa', rotuloGrupo: 'Pesquisa' });
  });

  it('o app ignora os painéis de Parâmetros', () => {
    const app = criarShell('campo', [definirModuloShell({ ...core, manifesto: defineModule({ id: 'core', versao: '1.0.0', perfis: ['vendedor'], apps: { campo: { abas: [] } } }), paginas: [] })]);
    expect(app.montar({ menuParametros: true, perfil: 'vendedor', modulosAtivos: ['core'] }).parametros).toEqual([]);
  });
});

describe('módulo de vitrine sem a licença da empresa (ADR 0060)', () => {
  const semTrade = shell.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core', 'catalogo'], modulosContratados: ['core', 'catalogo'] });

  it('itens aparecem bloqueados, no grupo final, e a página não abre', () => {
    const bloqueados = semTrade.navegacao.filter((n) => n.bloqueado).map((n) => `${n.rotuloGrupo}:${n.rotulo}`);
    expect(bloqueados).toEqual(['Pesquisa:Pesquisas', 'Trade:Cadastros', 'Trade:Indicadores']);
    expect(semTrade.pagina('trade')).toBeNull();
    expect(semTrade.pagina('pesquisas')).toBeNull();
    expect(semTrade.navegacao.find((n) => n.id === 'clientes')?.bloqueado).toBeUndefined();
  });

  it('a seção de Parâmetros do módulo aparece bloqueada e sem painéis', () => {
    expect(semTrade.parametros.find((s) => s.secao === 'trade')).toMatchObject({ bloqueado: true, paineis: [] });
    expect(semTrade.parametros.find((s) => s.secao === 'pesquisa')).toMatchObject({ bloqueado: true, paineis: [] });
  });

  it('empresa contratou e o perfil não tem o módulo: some, como antes (RN-CORE-01)', () => {
    const v = shell.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core'], modulosContratados: [...TODOS] });
    expect(v.navegacao.some((n) => n.modulo === 'promotor' || n.modulo === 'pesquisa')).toBe(false);
    expect(v.parametros.some((s) => s.secao === 'trade' || s.secao === 'pesquisa')).toBe(false);
  });

  it('módulo fora da vitrine (catálogo) some sem licença, como antes', () => {
    const v = shell.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core'], modulosContratados: ['core'] });
    expect(v.parametros.find((s) => s.secao === 'produtos')?.paineis.map((p) => p.modulo)).toEqual(['core']);
  });

  it('perfil que o módulo não atende não vê o cadeado', () => {
    const v = shell.montar({ menuParametros: true, perfil: 'supervisor', modulosAtivos: ['core'], modulosContratados: ['core'] });
    expect(v.navegacao.some((n) => n.bloqueado)).toBe(false);
    expect(v.parametros.some((s) => s.bloqueado)).toBe(false);
  });

  it('sem modulosContratados nada fica bloqueado (compatível)', () => {
    const v = shell.montar({ menuParametros: true, perfil: 'admin', modulosAtivos: ['core'] });
    expect(v.navegacao.some((n) => n.bloqueado)).toBe(false);
    expect(v.parametros.some((s) => s.bloqueado)).toBe(false);
  });
});

describe('shell web sem menuParametros: menu de antes (ADR 0050), compatível com o shell em produção', () => {
  const v = shell.montar({ perfil: 'admin', modulosAtivos: [...TODOS], modulosContratados: ['core'] });
  const item = (id: string) => v.navegacao.find((n) => n.id === id);

  it('páginas em transição seguem no menu e abrem; nada em Parâmetros nem desativado', () => {
    expect(item('perfis')?.grupoMenu).toBe('acesso');
    expect(item('plano-rv')?.grupoMenu).toBe('comercial');
    expect(v.pagina('perfis')).not.toBeNull();
    expect(v.parametros).toEqual([]);
    expect(v.destinoParametros('perfis')).toBeNull();
    expect(v.navegacao.some((n) => n.bloqueado)).toBe(false);
  });

  it('grupos de antes: Trade em Conteúdo de campo', () => {
    expect(item('cadastros')?.grupoMenu).toBe('conteudo_campo');
  });
});

describe('validação dos painéis (ADR 0060)', () => {
  it('painel repetido e ação desconhecida estouram na montagem', () => {
    const ruim = definirModuloShell({
      manifesto: defineModule({ id: 'core', versao: '1.0.0', perfis: ['admin'], apps: { web: { menus: [] } } }),
      paineisParametros: [
        { id: 'x', secao: 'acesso', titulo: 'X', componente: 'X' },
        { id: 'x', secao: 'acesso', titulo: 'X', acao: 'nao.existe', caminhosAntigos: ['/barra'], componente: 'X' },
      ],
    });
    expect(() => criarShell('web', [ruim])).toThrow(/painel de parâmetros core\/x repetido.*ação nao\.existe.*caminho antigo sem barra inicial/);
  });

  it('endereço antigo ambíguo estoura na montagem: dois painéis, painel × página em transição, painel × página viva', () => {
    const outro = definirModuloShell({
      manifesto: defineModule({ id: 'catalogo', versao: '1.0.0', depende: ['core'], perfis: ['admin'], apps: { web: { menus: [] } } }),
      paineisParametros: [{ id: 'y', secao: 'produtos', titulo: 'Y', caminhosAntigos: ['motivos-antigo', 'perfis', 'clientes'], componente: 'Y' }],
    });
    expect(() => criarShell('web', [core, outro])).toThrow(/caminho antigo motivos-antigo leva a core\/motivos e a catalogo\/y/);
    expect(() => criarShell('web', [core, outro])).toThrow(/caminho antigo perfis leva a core\/perfis e a catalogo\/y/);
    expect(() => criarShell('web', [core, outro])).toThrow(/caminho antigo clientes \(catalogo\/y\) é a página core\/clientes/);
  });

  it('página em transição e o painel que a substitui com o mesmo endereço antigo: um só destino, sem erro', () => {
    const m = definirModuloShell({ ...core, paineisParametros: [{ id: 'perfis', secao: 'acesso', titulo: 'Perfis', caminhosAntigos: ['perfis'], componente: 'P' }] });
    expect(() => criarShell('web', [m])).not.toThrow();
  });
});
