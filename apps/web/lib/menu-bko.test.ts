/**
 * Menu do BKO (R-20261114-192700; docs/design/telas/bko-revisao.md §M2–§M3; ADR 0060, spec docs/design/menu-parametros/spec.md
 * §2–§3; T-0214, spec docs/design/T-0214 §1–§3): ordem (alfabética, com o bloco Empresa, Parâmetros e Acesso fixo no fim, depois
 * da divisa), Empresa e Acesso na ordem de uso, todo grupo com seta (R-20261124-094002), Parâmetros com uma opção por seção,
 * vitrine sem licença (cadeado), Auditoria em Acesso, grupo "Mais", grupo vazio, tela atual pela rota mais longa, a altura que
 * decide entre "tudo aberto" e a sanfona e os endereços antigos (Parâmetros, Empresa e Parâmetros › Carteira).
 */
import { compararRotuloMenu, ROTULO_GRUPO_MENU, type GrupoMenu } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';

import {
  alturaDoMenu,
  cabeTudoAberto,
  densidadeDoMenu,
  destinoComBusca,
  destinoDeEnderecoAntigo,
  ESPACO_DA_DIVISA,
  existeNoShell,
  grupoDaTela,
  hrefAtivo,
  hrefsNavegaveis,
  indiceDaDivisa,
  montarGruposMenu,
  piorSanfona,
  telaNovaDoEndereco,
  type EntradaNavegacao,
  type GrupoMenuBko,
  type SecaoMenuParametros,
} from './menu-bko';
import { montarMenuAdmin, TODOS_MODULOS } from './menu-bko.fixture';

const n = (grupoMenu: GrupoMenu, caminho: string, rotulo: string, modulo = 'core', bloqueado = false): EntradaNavegacao => ({
  grupoMenu,
  rotuloGrupo: ROTULO_GRUPO_MENU[grupoMenu],
  caminho,
  rotulo,
  testID: `nav-${modulo}-${caminho.replace(/\//g, '-')}`,
  ...(bloqueado ? { bloqueado: true } : {}),
});

/**
 * Administrador com os 8 módulos e as telas novas da T-0214 (Empresa › Dados cadastrais, Licenças e Integração): 30 páginas de
 * módulo (+ Auditoria e Parâmetros, da plataforma). O monitor `/integracao` ainda cai em 'sistema' (transição do SDK).
 */
const ADMIN: EntradaNavegacao[] = [
  n('acesso', 'usuarios', 'Usuários'),
  n('acesso', 'aparelhos', 'Aparelhos'),
  n('analise', 'metas', 'Metas'),
  n('analise', 'indicadores', 'Indicadores'),
  n('analise', 'ranking', 'Ranking', 'gestor'),
  n('analise', 'equipe', 'Painel da equipe', 'gestor'),
  n('cadastros', 'clientes', 'Clientes'),
  n('cadastros', 'carteira', 'Carteira'),
  n('cadastros', 'filiais', 'Filiais'),
  n('cadastros', 'coordenadas-sugeridas', 'Coordenadas sugeridas'),
  n('cadastros', 'transportadoras', 'Transportadoras', 'vendedor'),
  n('cadastros', 'formas-pagamento', 'Formas de pagamento e prazos', 'vendedor'),
  n('comunicacao', 'recados', 'Recados'),
  n('comunicacao', 'alertas', 'Alertas', 'gestor'),
  n('empresa', 'empresa/integracao', 'Integração', 'integracao'),
  n('empresa', 'empresa/licencas', 'Licenças'),
  n('empresa', 'empresa/dados', 'Dados cadastrais'),
  n('operacao', 'visitas', 'Visitas'),
  n('operacao', 'pedidos', 'Pedidos', 'vendedor'),
  n('operacao', 'rotas', 'Rotas'),
  n('operacao', 'aprovacoes', 'Aprovações', 'gestor'),
  n('pesquisa', 'pesquisas', 'Pesquisas', 'pesquisa'),
  n('produtos', 'tabelas-preco', 'Tabelas de preço', 'catalogo'),
  n('produtos', 'catalogo', 'Catálogo', 'catalogo'),
  n('produtos', 'catalogo/marcas', 'Marcas concorrentes', 'catalogo'),
  n('produtos', 'produtos', 'Preço e custo'),
  n('trade', 'trade-cadastros', 'Cadastros', 'promotor'),
  n('trade', 'trade', 'Indicadores', 'promotor'),
  n('treinamento', 'trilhas', 'Trilhas', 'treinamento'),
  n('sistema', 'integracao', 'Integração ERP', 'integracao'),
];

/** Seções da página Parâmetros (as que o menu usa), na ordem de `secoesParametros`: alfabética do rótulo. */
const secao = (s: string, rotulo: string, bloqueado = false): SecaoMenuParametros => ({ secao: s, rotulo, caminho: `parametros/${s}`, bloqueado }) as SecaoMenuParametros;
const SECOES: SecaoMenuParametros[] = [secao('clientes', 'Clientes'), secao('acesso', 'Perfis de acesso')];
/** As 14 seções da spec T-0214 §1 (com Carteira, De-para e Perfis de acesso). */
const SECOES_14: SecaoMenuParametros[] = [
  secao('alertas', 'Alertas'),
  secao('calendario', 'Calendário'),
  secao('carteira', 'Carteira'),
  secao('clientes', 'Clientes'),
  secao('integracao', 'De-para'),
  secao('inicio', 'Início'),
  secao('metas-e-rv', 'Metas e RV'),
  secao('pedidos', 'Pedidos'),
  secao('acesso', 'Perfis de acesso'),
  secao('pesquisa', 'Pesquisa'),
  secao('produtos', 'Produtos'),
  secao('trade', 'Trade'),
  secao('treinamento', 'Treinamento'),
  secao('visitas', 'Visitas'),
];

/** As telas novas da T-0214 já no shell. */
const NOVAS = ['empresa/dados', 'empresa/licencas', 'empresa/integracao', 'parametros/carteira'];
const EXISTE = (c: string) => NOVAS.includes(c);
const NADA = () => false;

/** Assistente com Core + Vendedor: 9 páginas de módulo + Auditoria + Parâmetros. */
const ASSISTENTE: EntradaNavegacao[] = [
  n('operacao', 'pedidos', 'Pedidos', 'vendedor'),
  n('analise', 'indicadores', 'Indicadores'),
  n('analise', 'metas', 'Metas'),
  n('cadastros', 'carteira', 'Carteira'),
  n('cadastros', 'clientes', 'Clientes'),
  n('cadastros', 'filiais', 'Filiais'),
  n('cadastros', 'transportadoras', 'Transportadoras', 'vendedor'),
  n('operacao', 'rotas', 'Rotas'),
  n('operacao', 'visitas', 'Visitas'),
  n('produtos', 'catalogo', 'Catálogo', 'catalogo'),
];

/** Altura entre a marca e o rodapé no menu de 768 px (medida no BKO em 1366×768: 581 px; o shell mede a lista de verdade). */
const ALTURA_1366X768 = 581;
/** Notebook físico 1366×768: ~1366×650 úteis no navegador, ~470 px para a lista (v1.0.18). */
const ALTURA_1366X650 = 470;
/** A divisa ocupa 17 px no lugar dos 2 px entre grupos. */
const DIVISA = ESPACO_DA_DIVISA - 2;

const OPERACAO = ['Análise', 'Cadastros', 'Comunicação', 'Operação', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento'];
const ADMINISTRACAO = ['Empresa', 'Parâmetros', 'Acesso'];

const de = (grupos: readonly GrupoMenuBko[], id: string) => grupos.find((g) => g.id === id);
const rotulos = (grupos: readonly GrupoMenuBko[], id: string) => de(grupos, id)?.itens.map((i) => i.label);

describe('menu do BKO: entradas de 1º nível (spec T-0214 §1)', () => {
  const grupos = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES, existe: EXISTE });

  it('11 entradas: as de operação em ordem alfabética e, no fim, Empresa, Parâmetros e Acesso; sem Sistema', () => {
    expect(grupos.map((g) => g.titulo)).toEqual([...OPERACAO, ...ADMINISTRACAO]);
    expect(grupos.some((g) => g.id === 'sistema')).toBe(false);
    expect(grupos.flatMap((g) => g.itens)).toHaveLength(31);
  });

  it('Empresa e Acesso na ordem de uso, não alfabética', () => {
    expect(rotulos(grupos, 'empresa')).toEqual(['Dados cadastrais', 'Licenças', 'Integração']);
    expect(rotulos(grupos, 'acesso')).toEqual(['Usuários', 'Aparelhos', 'Auditoria']);
  });

  it('Auditoria fica em Acesso (mesma rota e testID), sem grupo "Plataforma"', () => {
    expect(de(grupos, 'acesso')?.itens[2]).toEqual({ href: '/auditoria', label: 'Auditoria', testId: 'nav-plataforma-auditoria' });
    expect(grupos.some((g) => g.titulo === 'Plataforma')).toBe(false);
  });

  it('sem acesso ao BKO não há Auditoria: Acesso fica só com as páginas do Core; grupo sem item não aparece', () => {
    expect(rotulos(montarGruposMenu({ navegacao: ADMIN, plataforma: false, existe: EXISTE }), 'acesso')).toEqual(['Usuários', 'Aparelhos']);
    const sem = montarGruposMenu({ navegacao: ADMIN.filter((e) => e.grupoMenu !== 'acesso'), plataforma: false });
    expect(sem.some((g) => g.id === 'acesso')).toBe(false);
    expect(montarGruposMenu({ navegacao: [], plataforma: false })).toEqual([]);
  });

  it('todo grupo tem a seta, mesmo com um item só (R-20261124-094002), testID nav-grupo-<id>', () => {
    expect(de(grupos, 'pesquisa')).toMatchObject({ titulo: 'Pesquisa', testId: 'nav-grupo-pesquisa', itens: [{ href: '/pesquisas' }] });
    expect(de(grupos, 'empresa')).toMatchObject({ titulo: 'Empresa', testId: 'nav-grupo-empresa' });
  });

  it('Parâmetros: uma opção por seção em /parametros/<secao>, em ordem alfabética; seção sem licença com cadeado (navega)', () => {
    expect(de(grupos, 'parametros')).toMatchObject({ titulo: 'Parâmetros', testId: 'nav-grupo-parametros', bloqueado: false });
    expect(de(grupos, 'parametros')?.itens).toEqual([
      { href: '/parametros/clientes', label: 'Clientes', testId: 'nav-parametros-clientes' },
      { href: '/parametros/acesso', label: 'Perfis de acesso', testId: 'nav-parametros-acesso' },
    ]);
    const com = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES_14, existe: EXISTE });
    expect(rotulos(com, 'parametros')).toEqual(SECOES_14.map((s) => s.rotulo));
    const comCadeado = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: [...SECOES, secao('pesquisa', 'Pesquisa', true)] });
    expect(de(comCadeado, 'parametros')?.itens.at(-1)).toEqual({ href: '/parametros/pesquisa', label: 'Pesquisa', testId: 'nav-parametros-pesquisa', cadeado: true });
    expect(hrefsNavegaveis(comCadeado)).toContain('/parametros/pesquisa');
  });

  it('itens dos grupos de operação em ordem alfabética pt-BR, sem diferenciar acento e caixa', () => {
    expect(rotulos(grupos, 'cadastros')).toEqual(['Clientes', 'Coordenadas sugeridas', 'Filiais', 'Formas de pagamento e prazos', 'Transportadoras']);
    expect(rotulos(grupos, 'operacao')).toEqual(['Aprovações', 'Pedidos', 'Rotas', 'Visitas']);
    expect(rotulos(grupos, 'produtos')).toEqual(['Catálogo', 'Marcas concorrentes', 'Preço e custo', 'Tabelas de preço']);
    expect(rotulos(grupos, 'trade')).toEqual(['Cadastros', 'Indicadores']);
  });

  it('sem seção de Parâmetros não há o grupo Parâmetros', () => {
    expect(de(montarGruposMenu({ navegacao: ADMIN, plataforma: true }), 'parametros')).toBeUndefined();
  });

  it('página de módulo no grupo Parâmetros em parametros/<secao> não vira item (é seção da página Parâmetros)', () => {
    const com = montarGruposMenu({ navegacao: [...ADMIN, n('parametros', 'parametros/integracao', 'De-para', 'integracao')], plataforma: true, parametros: SECOES });
    expect(de(com, 'parametros')?.itens.map((i) => i.href)).toEqual(['/parametros/clientes', '/parametros/acesso']);
  });

  it('página que ainda cai em Sistema entra em Empresa; sem as telas novas, Carteira e Integração ERP continuam no menu', () => {
    const antes = montarGruposMenu({ navegacao: ADMIN.filter((e) => e.grupoMenu !== 'empresa'), plataforma: true, existe: NADA });
    expect(antes.map((g) => g.titulo).slice(-2)).toEqual(['Empresa', 'Acesso']);
    expect(de(antes, 'empresa')?.itens).toEqual([{ href: '/integracao', label: 'Integração ERP', testId: 'nav-integracao-integracao' }]);
    expect(rotulos(antes, 'cadastros')).toContain('Carteira');
  });

  it('com a tela nova no shell, o endereço antigo sai do menu (Carteira de Cadastros, Integração ERP)', () => {
    const hrefs = grupos.flatMap((g) => g.itens.map((i) => i.href));
    expect(hrefs).not.toContain('/carteira');
    expect(hrefs).not.toContain('/integracao');
  });

  it('itens do slot menu.itens entram no grupo "Mais", na posição alfabética dele (antes do bloco de administração)', () => {
    const extra = [
      { caminho: '/extra', rotulo: 'Extra', testID: 'nav-x-extra' },
      { caminho: 'outro', rotulo: 'Outro', testID: 'nav-x-outro' },
    ];
    const com = montarGruposMenu({ navegacao: ADMIN, mais: extra, plataforma: true, parametros: SECOES, existe: EXISTE });
    expect(com.map((g) => g.titulo).slice(-5)).toEqual(['Trade', 'Treinamento', ...ADMINISTRACAO]);
    expect(com.map((g) => g.titulo).indexOf('Mais')).toBe(3);
    expect(de(com, 'mais')?.itens).toEqual([
      { href: '/extra', label: 'Extra', testId: 'nav-x-extra' },
      { href: '/outro', label: 'Outro', testId: 'nav-x-outro' },
    ]);
  });

  it('o título do grupo vem do rotuloGrupo do SDK', () => {
    expect(montarGruposMenu({ navegacao: [{ ...n('acesso', 'usuarios', 'Usuários'), rotuloGrupo: 'Acesso X' }], plataforma: false })[0]?.titulo).toBe('Acesso X');
  });
});

describe('menu do BKO: divisa entre os blocos (spec T-0214 §1)', () => {
  it('vem antes do 1º grupo do bloco de administração', () => {
    const grupos = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES, existe: EXISTE });
    expect(indiceDaDivisa(grupos)).toBe(8);
    expect(grupos[8]?.id).toBe('empresa');
    // sem Empresa (perfil sem a página), a divisa vem antes de Parâmetros
    const assistente = montarGruposMenu({ navegacao: ASSISTENTE, plataforma: true, parametros: SECOES });
    expect(assistente.map((g) => g.titulo)).toEqual(['Análise', 'Cadastros', 'Operação', 'Produtos', 'Parâmetros', 'Acesso']);
    expect(indiceDaDivisa(assistente)).toBe(4);
  });

  it('só aparece com os dois blocos', () => {
    expect(indiceDaDivisa(montarGruposMenu({ navegacao: ASSISTENTE.filter((e) => e.grupoMenu === 'operacao'), plataforma: false }))).toBeNull();
    const soAdministracao = montarGruposMenu({ navegacao: [n('acesso', 'usuarios', 'Usuários')], plataforma: true, parametros: SECOES });
    expect(soAdministracao.map((g) => g.id)).toEqual(['parametros', 'acesso']);
    expect(indiceDaDivisa(soAdministracao)).toBeNull();
    expect(alturaDoMenu(soAdministracao, new Set())).toBe(2 * 30 + 2);
    expect(indiceDaDivisa([])).toBeNull();
  });

  it('entra na conta da altura: 8 px + 1 px + 8 px no lugar dos 2 px entre grupos', () => {
    const grupos = montarGruposMenu({ navegacao: ASSISTENTE, plataforma: true, parametros: SECOES });
    expect(alturaDoMenu(grupos, new Set())).toBe(6 * 30 + 5 * 2 + 15);
  });
});

describe('menu do BKO: vitrine sem licença (ADR 0060, spec §3)', () => {
  const navegacao = [
    ...ADMIN.filter((e) => !['pesquisa', 'treinamento'].includes(e.grupoMenu)),
    n('pesquisa', 'pesquisas', 'Pesquisas', 'pesquisa', true),
    n('treinamento', 'trilhas', 'Trilhas', 'treinamento', true),
  ];
  const grupos = montarGruposMenu({ navegacao, plataforma: true, parametros: SECOES, existe: EXISTE });

  it('grupo com todos os itens bloqueados fica na posição dele, bloqueado; os outros não', () => {
    expect(grupos.filter((g) => g.bloqueado).map((g) => g.id)).toEqual(['pesquisa', 'treinamento']);
    expect(grupos.map((g) => g.id).indexOf('pesquisa')).toBe(4);
  });

  it('a tela atual nunca acende entrada bloqueada', () => {
    const hrefs = hrefsNavegaveis(grupos);
    expect(hrefs).not.toContain('/pesquisas');
    expect(hrefAtivo('/pesquisas', hrefs)).toBeNull();
    expect(grupoDaTela(grupos, '/pesquisas')).toBeNull();
  });

  it('grupo misto: o item bloqueado não aparece', () => {
    const misto = montarGruposMenu({ navegacao: [n('trade', 'trade', 'Indicadores', 'promotor'), n('trade', 'x', 'X', 'pesquisa', true)], plataforma: false });
    expect(misto).toEqual([{ id: 'trade', titulo: 'Trade', itens: [{ href: '/trade', label: 'Indicadores', testId: 'nav-promotor-trade' }], bloqueado: false, testId: 'nav-grupo-trade' }]);
  });

  it('o balão da entrada bloqueada fica fora da lista: a altura é a mesma de uma entrada só com o título', () => {
    const semBloqueio = grupos.map((g) => ({ ...g, bloqueado: false }));
    expect(alturaDoMenu(grupos, new Set())).toBe(alturaDoMenu(semBloqueio, new Set()));
  });
});

describe('menu do BKO: registro real dos 8 módulos com menuParametros (ADRs 0050 e 0060, T-0214)', () => {
  const { visao, secoes, existe, grupos } = montarMenuAdmin();
  const testIds = (id: GrupoMenu) => de(grupos, id)?.itens.map((i) => i.testId) ?? [];
  const total = grupos.length;
  const QUEBRA = 20;

  it('a árvore da spec T-0214 §1: operação em ordem alfabética, depois Empresa, Parâmetros e Acesso; sem Sistema', () => {
    expect(grupos.map((g) => g.titulo)).toEqual([...OPERACAO, ...ADMINISTRACAO]);
    expect(indiceDaDivisa(grupos)).toBe(OPERACAO.length);
  });

  it('Acesso = Usuários · Aparelhos · Auditoria · Pedidos de exclusão (T-0221); Empresa recebe a Integração ERP enquanto ela cai em Sistema', () => {
    expect(testIds('acesso')).toEqual(['nav-core-usuarios', 'nav-core-aparelhos', 'nav-plataforma-auditoria', 'nav-core-pedidos-exclusao']);
    expect(testIds('empresa')).toEqual(['nav-integracao-monitor']);
  });

  it('Alertas e Recados em Comunicação; Clientes, Formas de pagamento e Transportadoras em Cadastros; Trade com Cadastros e Indicadores', () => {
    expect(testIds('comunicacao')).toEqual(['nav-gestor-alertas', 'nav-core-recados']);
    expect(testIds('cadastros')).toEqual(expect.arrayContaining(['nav-core-clientes', 'nav-vendedor-formas-pagamento', 'nav-vendedor-transportadoras']));
    expect(rotulos(grupos, 'trade')).toEqual(['Cadastros', 'Indicadores']);
  });

  it('as páginas que viraram Parâmetros saem do menu e os endereços antigos têm destino', () => {
    const todos = grupos.flatMap((g) => g.itens.map((i) => i.testId));
    for (const t of ['nav-core-perfis', 'nav-core-motivos', 'nav-core-fotos-pdv', 'nav-core-plano-rv', 'nav-vendedor-alcadas', 'nav-integracao-de-para'])
      expect(todos).not.toContain(t);
    expect(visao.destinoParametros('/perfis')).toBe('/parametros/acesso#core-perfis');
    expect(visao.destinoParametros('motivos')).toBe('/parametros/visitas#core-motivos');
    expect(visao.destinoParametros('fotos-pdv')).toBe('/parametros/visitas#core-fotos-pdv');
    expect(visao.destinoParametros('plano-rv')).toBe('/parametros/metas-e-rv#core-plano-rv');
    expect(visao.destinoParametros('alcadas')).toBe('/parametros/pedidos#vendedor-alcadas');
    expect(visao.destinoParametros('/clientes')).toBeNull();
    expect(visao.destinoParametros('formas-pagamento')).toBeNull();
  });

  it('Parâmetros: seções em ordem alfabética, com Perfis de acesso e De-para (sem "Acesso" nem "Integração" repetidos)', () => {
    const r = secoes.map((s) => s.rotulo);
    expect(r).toEqual([...r].sort(compararRotuloMenu));
    expect(r).toEqual(expect.arrayContaining(['Perfis de acesso', 'De-para']));
    expect(r).not.toContain('Acesso');
    expect(r).not.toContain('Integração');
    expect(rotulos(grupos, 'parametros')).toEqual(r);
    const paineis = (s: string) => secoes.find((x) => x.secao === s)?.paineis.map((p) => `${p.ancora}:${p.origem}`);
    expect(paineis('integracao')).toEqual(['integracao-de-para:pagina']);
    expect(paineis('alertas')).toEqual(['gestor-regras-alerta:painel', 'gestor-produtividade:painel']);
  });

  it('sem modulosContratados nada fica bloqueado; com a empresa sem Pesquisa e Treinamento, os dois aparecem com cadeado', () => {
    expect(grupos.some((g) => g.bloqueado)).toBe(false);
    const ativos = TODOS_MODULOS.filter((m) => m !== 'pesquisa' && m !== 'treinamento');
    const r = montarMenuAdmin(ativos, ativos);
    expect(r.grupos.filter((x) => x.bloqueado).map((x) => x.id)).toEqual(['pesquisa', 'treinamento']);
    expect(r.secoes.filter((s) => s.bloqueado).map((s) => s.secao)).toEqual(['pesquisa', 'treinamento']);
    expect(r.visao.pagina('pesquisas')).toBeNull();
  });

  it('empresa com o módulo e o perfil sem ele: some (é permissão, não contratação)', () => {
    const r = montarMenuAdmin(
      TODOS_MODULOS.filter((m) => m !== 'pesquisa'),
      TODOS_MODULOS,
    );
    expect(de(r.grupos, 'pesquisa')).toBeUndefined();
    expect(r.secoes.some((s) => s.secao === 'pesquisa')).toBe(false);
  });

  it('sem barra de rolagem em 1366×768 (spec §3 e §5): fora Parâmetros, o maior grupo aberto cabe com a divisa e um rótulo em 2 linhas', () => {
    const maior = Math.max(...grupos.filter((g) => g.id !== 'parametros').map((g) => g.itens.length));
    const pior = piorSanfona(grupos);
    expect(pior).toBe(total * 30 + maior * 32 + (total - 1) * 2 + DIVISA);
    expect(pior + QUEBRA).toBeLessThanOrEqual(ALTURA_1366X768);
  });

  it('Parâmetros aberto passa de 1366×768: é o grupo que rola a lista (spec §3, revisão de 24/11)', () => {
    const secoesNoMenu = de(grupos, 'parametros')?.itens.length ?? 0;
    expect(alturaDoMenu(grupos, new Set(['parametros']))).toBe(total * 30 + secoesNoMenu * 32 + (total - 1) * 2 + DIVISA);
    expect(alturaDoMenu(grupos, new Set(['parametros']))).toBeGreaterThan(ALTURA_1366X768);
  });

  it('densidade compacta (v1.0.18): liga um pixel abaixo do pior caso na normal', () => {
    const pior = piorSanfona(grupos);
    expect(densidadeDoMenu(grupos, pior - 1)).toBe('compacta');
    expect(densidadeDoMenu(grupos, pior)).toBe('normal');
  });

  it('compacta em 1366×650: qualquer grupo aberto, fora Parâmetros, cabe em 470 com a divisa', () => {
    expect(densidadeDoMenu(grupos, ALTURA_1366X650)).toBe('compacta');
    for (const g of grupos.filter((x) => x.id !== 'parametros')) expect(alturaDoMenu(grupos, new Set([g.id]), 'compacta')).toBeLessThanOrEqual(ALTURA_1366X650);
  });

  it('"tudo aberto" continua medido em 30/32, com a divisa', () => {
    const itens = grupos.filter((g) => !g.bloqueado).reduce((soma, g) => soma + g.itens.length, 0);
    const tudo = alturaDoMenu(grupos, 'todos');
    expect(tudo).toBe(total * 30 + itens * 32 + (total - 1) * 2 + DIVISA);
    expect(cabeTudoAberto(grupos, tudo)).toBe(true);
    expect(cabeTudoAberto(grupos, tudo - 1)).toBe(false);
  });

  it('sem as telas novas no shell, nenhum endereço antigo da T-0214 redireciona (nunca cai no 404)', () => {
    expect(existe('integracao')).toBe(true);
    expect(existe('empresa/integracao')).toBe(false);
    for (const [caminho, hash] of [
      ['/carteira', ''],
      ['/integracao', ''],
      ['/parametros/acesso', '#usuarios-e-modulos'],
    ] as const)
      expect(destinoDeEnderecoAntigo(caminho, hash, visao, existe)).toBeNull();
  });
});

describe('menu do BKO: Parâmetros com as 14 seções e Empresa com 3 itens (spec T-0214 §1)', () => {
  const grupos = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES_14, existe: EXISTE });

  it('Parâmetros aberto (14) passa de 1366×768 e é o único que rola; o pior dos outros (Cadastros, 5) cabe', () => {
    expect(alturaDoMenu(grupos, new Set(['parametros']))).toBe(11 * 30 + 14 * 32 + 10 * 2 + DIVISA);
    expect(alturaDoMenu(grupos, new Set(['parametros']))).toBeGreaterThan(ALTURA_1366X768);
    expect(piorSanfona(grupos)).toBe(11 * 30 + 5 * 32 + 10 * 2 + DIVISA);
    expect(alturaDoMenu(grupos, new Set(['empresa']))).toBe(11 * 30 + 3 * 32 + 10 * 2 + DIVISA);
    expect(piorSanfona(grupos, 'compacta')).toBeLessThanOrEqual(ALTURA_1366X650);
  });
});

describe('menu do BKO: tela atual (§M3 item 4)', () => {
  const grupos = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES, existe: EXISTE });
  const hrefs = hrefsNavegaveis(grupos);

  it('vence a rota mais longa que casa', () => {
    expect(hrefAtivo('/catalogo/marcas', hrefs)).toBe('/catalogo/marcas');
    expect(hrefAtivo('/catalogo', hrefs)).toBe('/catalogo');
    expect(hrefAtivo('/catalogo/123', hrefs)).toBe('/catalogo');
    expect(hrefAtivo('/pedidos/abc', hrefs)).toBe('/pedidos');
    expect(hrefAtivo('/parametros/clientes', hrefs)).toBe('/parametros/clientes');
    expect(hrefAtivo('/parametros', hrefs)).toBeNull();
  });

  it('prefixo sem barra não casa; tela fora do menu não acende nada', () => {
    expect(hrefAtivo('/catalogos', hrefs)).toBeNull();
    expect(hrefAtivo('/usuarios-e-modulos', hrefs)).toBeNull();
    expect(grupoDaTela(grupos, null)).toBeNull();
  });

  it('o grupo da tela atual é o que contém o item', () => {
    expect(grupoDaTela(grupos, hrefAtivo('/catalogo/marcas', hrefs))).toBe('produtos');
    expect(grupoDaTela(grupos, hrefAtivo('/auditoria', hrefs))).toBe('acesso');
    expect(grupoDaTela(grupos, hrefAtivo('/empresa/licencas', hrefs))).toBe('empresa');
    expect(grupoDaTela(grupos, hrefAtivo('/parametros/acesso', hrefs))).toBe('parametros');
  });
});

describe('menu do BKO: altura e sanfona (§M3 itens 1–3)', () => {
  it('altura = 30 por entrada + 32 por item aberto (entrada bloqueada não abre) + 2 entre entradas + a divisa', () => {
    const grupos = montarGruposMenu({ navegacao: ASSISTENTE, plataforma: true, parametros: SECOES });
    expect(alturaDoMenu(grupos, 'todos')).toBe(6 * 30 + (2 + 4 + 3 + 1 + 2 + 1) * 32 + 5 * 2 + DIVISA);
    expect(alturaDoMenu(grupos, new Set(['operacao', 'parametros']))).toBe(6 * 30 + (3 + 2) * 32 + 5 * 2 + DIVISA);
    expect(alturaDoMenu([], 'todos')).toBe(0);
  });

  it('Assistente sem seção de Parâmetros cabe todo aberto em 1366×768', () => {
    expect(cabeTudoAberto(montarGruposMenu({ navegacao: ASSISTENTE, plataforma: true }), ALTURA_1366X768)).toBe(true);
  });

  it('Administrador não cabe todo aberto: sanfona; com o maior grupo (Cadastros, 5) aberto cabe', () => {
    const grupos = montarGruposMenu({ navegacao: ADMIN, plataforma: true, parametros: SECOES, existe: EXISTE });
    expect(alturaDoMenu(grupos, new Set())).toBe(11 * 30 + 10 * 2 + DIVISA);
    expect(cabeTudoAberto(grupos, ALTURA_1366X768)).toBe(false);
    expect(alturaDoMenu(grupos, new Set(['cadastros']))).toBeLessThanOrEqual(ALTURA_1366X768);
  });
});

describe('endereços antigos (ADR 0060; T-0214 §3)', () => {
  const visaoSemDestino = { destinoParametros: () => null };

  it('destinoComBusca: acrescenta a query atual antes da âncora e não mexe no destino sem query', () => {
    expect(destinoComBusca('/parametros/acesso#core-usuarios-e-modulos', '?modulos_perfil=promotor')).toBe('/parametros/acesso?modulos_perfil=promotor#core-usuarios-e-modulos');
    expect(destinoComBusca('/parametros/acesso', 'novo=1')).toBe('/parametros/acesso?novo=1');
    expect(destinoComBusca('/parametros/acesso?a=1#x', '?b=2')).toBe('/parametros/acesso?a=1&b=2#x');
    expect(destinoComBusca('/parametros/acesso#core-perfis', '')).toBe('/parametros/acesso#core-perfis');
    expect(destinoComBusca('/parametros/acesso#core-perfis', '?')).toBe('/parametros/acesso#core-perfis');
    expect(destinoComBusca('/empresa/licencas', '?modulos_perfil=promotor')).toBe('/empresa/licencas?modulos_perfil=promotor');
  });

  it('com a tela nova no shell: Carteira, Integração ERP e Módulos vão para Parâmetros › Carteira e Empresa', () => {
    expect(telaNovaDoEndereco('/carteira', '', EXISTE)).toBe('/parametros/carteira');
    expect(telaNovaDoEndereco('/carteira/', '', EXISTE)).toBe('/parametros/carteira');
    expect(telaNovaDoEndereco('/integracao', '', EXISTE)).toBe('/empresa/integracao');
    expect(telaNovaDoEndereco('/usuarios-e-modulos', '', EXISTE)).toBe('/empresa/licencas');
    expect(telaNovaDoEndereco('/parametros/acesso', '#usuarios-e-modulos', EXISTE)).toBe('/empresa/licencas');
    expect(telaNovaDoEndereco('/parametros/acesso', '#core-usuarios-e-modulos', EXISTE)).toBe('/empresa/licencas');
  });

  it('sem a tela nova, nada redireciona; Perfis de acesso (sem âncora ou com outra) fica onde está', () => {
    for (const c of ['/carteira', '/integracao', '/usuarios-e-modulos']) expect(telaNovaDoEndereco(c, '', NADA)).toBeNull();
    expect(telaNovaDoEndereco('/parametros/acesso', '#usuarios-e-modulos', NADA)).toBeNull();
    expect(telaNovaDoEndereco('/parametros/acesso', '', EXISTE)).toBeNull();
    expect(telaNovaDoEndereco('/parametros/acesso', '#core-perfis', EXISTE)).toBeNull();
    expect(telaNovaDoEndereco('/carteiras', '', EXISTE)).toBeNull();
    expect(telaNovaDoEndereco('/empresa/integracao', '', EXISTE)).toBeNull();
  });

  it('a âncora antiga de Módulos só vai para Licenças quando o painel já saiu de Perfis de acesso', () => {
    const comPainel = (c: string) => EXISTE(c) || c === 'parametros/acesso#core-usuarios-e-modulos';
    expect(telaNovaDoEndereco('/parametros/acesso', '#core-usuarios-e-modulos', comPainel)).toBeNull();
  });

  it('o caminho antigo do SDK (`caminhosAntigos`) vem antes e não se repete; rota /parametros/... nunca vai ao SDK', () => {
    const visao = { destinoParametros: (c: string) => (c === '/usuarios-e-modulos' ? '/parametros/acesso#core-usuarios-e-modulos' : null) };
    expect(destinoDeEnderecoAntigo('/usuarios-e-modulos', '', visao, EXISTE)).toBe('/parametros/acesso#core-usuarios-e-modulos');
    expect(destinoDeEnderecoAntigo('/usuarios-e-modulos', '', visaoSemDestino, EXISTE)).toBe('/empresa/licencas');
    expect(destinoDeEnderecoAntigo('/parametros/acesso', '#usuarios-e-modulos', { destinoParametros: () => '/x' }, EXISTE)).toBe('/empresa/licencas');
    expect(destinoDeEnderecoAntigo('/clientes', '', visaoSemDestino, EXISTE)).toBeNull();
  });

  it('existeNoShell: página do módulo, seção de Parâmetros sem cadeado e painel pela âncora', () => {
    const paineis = [{ ancora: 'core-perfis' }] as never;
    const existe = existeNoShell({ pagina: (c) => (c === 'empresa/dados' ? {} : null) }, [
      { caminho: 'parametros/acesso', bloqueado: false, paineis },
      { caminho: 'parametros/pesquisa', bloqueado: true, paineis: [] },
    ]);
    expect(existe('empresa/dados')).toBe(true);
    expect(existe('empresa/licencas')).toBe(false);
    expect(existe('parametros/acesso')).toBe(true);
    expect(existe('parametros/acesso#core-perfis')).toBe(true);
    expect(existe('parametros/acesso#core-usuarios-e-modulos')).toBe(false);
    expect(existe('parametros/pesquisa')).toBe(false);
  });
});
