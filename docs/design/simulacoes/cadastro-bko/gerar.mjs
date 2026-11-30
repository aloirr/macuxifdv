// Simulação T-0213: telas de cadastro do BKO, antes e depois do padrão (manual da marca §4.1).
// Uso: node docs/design/simulacoes/cadastro-bko/gerar.mjs  → grava os HTML e os PNG (1366 e 390 px, escala 1) nesta pasta.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { abrirNavegador } from '../../_comum/navegador.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const LOGO = '../../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-grafite.svg';

/* ---------- peças ---------- */
const svgBusca = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A5562" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const svgDesce = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const svgMais = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const svgX = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

const pri = (t, cls = '') => `<button class="btn pri ${cls}">${t}</button>`;
const sec = (t, cls = '') => `<button class="btn sec ${cls}">${t}</button>`;
const perigo = (t) => `<button class="btn perigo">${t}</button>`;
const mais = (rot = 'Mais ações') => `<button class="btn-mais" aria-label="${rot}">${svgMais}</button>`;
const acoes = (id = '', aberto = false) => `<button class="btn sec btn-acoes${aberto ? ' aberto' : ''}" data-menu="${id}" aria-haspopup="menu" aria-expanded="${aberto}">Ações ${svgDesce}</button>`;
const novo = () => `<button class="btn pri novo">+ Novo</button>`;
const badge = (tom, t) => `<span class="badge b-${tom}">${t}</span>`;
/** Selo só na exceção (RD-3766, RD-3779): o estado normal ("success:...") fica sem selo. */
const seloExc = (v) => (v.startsWith('success:') ? '' : badge(...v.split(':')));
const busca = (rot, valor = '') => `<div class="busca${valor ? ' digitada' : ''}" role="search" aria-label="${rot}">${svgBusca}${valor || rot}</div>`;
const sel = (rot, valor, w = '') => `<label class="rot">${rot}<span class="campo sel" style="${w ? `width:${w}` : ''}">${valor}</span></label>`;
const inp = (rot, valor, w = '') => `<label class="rot">${rot}<span class="campo" style="${w ? `width:${w}` : ''}">${valor}</span></label>`;
const abas = (itens, ativa, cls = '') => `<div class="abas ${cls}" role="tablist">${itens.map((a, i) => `<span class="aba${i === ativa ? ' ativa' : ''}" role="tab" aria-selected="${i === ativa}">${a}</span>`).join('')}</div>`;
const navBotoes = (itens, ativa) => `<nav class="nav-botoes">${itens.map((a, i) => (i === ativa ? pri(a, 'sm') : sec(a, 'sm'))).join('')}</nav>`;
const cab = (titulo, { sub = '', topo = '' } = {}) => `<div class="cab"><div><h1>${titulo}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${topo ? `<div class="acoes-topo">${topo}</div>` : ''}</div>`;
const painel = (titulo, corpo) => `<section class="painel">${titulo ? `<h2>${titulo}</h2>` : ''}${corpo}</section>`;
const cor = (c) => ({ verde: '<span class="cor"><i style="background:#1D6B4F"></i>Verde</span>', amarelo: '<span class="cor"><i style="background:#7A4F00"></i>Amarelo</span>', vermelho: '<span class="cor"><i style="background:#A8261B"></i>Vermelho</span>' })[c];

/**
 * Tabela. cols: [{t, p, n, w, pr}] (p = prioridade 1/2/3; n = número; pr = coluna principal, senão a 1ª de prioridade 1);
 * linhas: [{c: [...células], a: html das ações, s: resumo da linha a 390 px, cls}].
 * acoesW: largura da coluna de ações nas tabelas de "antes" (null = sem coluna). antiga = <table> à mão (13 px, rola de lado).
 * nova = tabela do padrão: largura pelo conteúdo, texto quebra por palavra, coluna de ações do tamanho dos botões;
 * a 390 px fica só a coluna principal (com o resumo `s` embaixo do nome) e as ações.
 */
function tabela(cols, linhas, { acoesW = null, antiga = false, minW = 0, nova = false } = {}) {
  const ip = cols.findIndex((c) => c.pr);
  const principal = ip >= 0 ? ip : cols.findIndex((c) => !c.p || c.p === 1);
  const pc = (c) => (c.p === 2 ? 'p2' : c.p === 3 ? 'p3' : '') + (cols.indexOf(c) === principal ? ' principal' : '');
  const th = cols.map((c) => `<th class="${pc(c)}${c.n ? ' n' : ''}" style="${c.w ? `width:${c.w};` : ''}">${c.t}</th>`).join('');
  const comAcoes = nova || acoesW;
  const tha = comAcoes ? `<th class="col-acoes"${nova ? ' colspan="2"' : ''} style="${acoesW ? `width:${acoesW}` : ''}"><span style="position:absolute;left:-9999px">Ações</span></th>` : '';
  // padrão (nova): a ação principal e a extra ficam em duas células, para o "Editar" ficar na mesma posição em todas as linhas
  const tda = (a) => (nova ? `<td class="acoes acao-p">${a?.p ?? ''}</td><td class="acoes acao-x">${a?.x ?? a ?? ''}</td>` : `<td class="acoes">${a ?? ''}</td>`);
  const tb = linhas
    .map((l) => `<tr class="${l.cls ?? ''}">${l.c.map((v, i) => `<td class="${pc(cols[i])}${cols[i].n ? ' n' : ''}${cols[i].nq ? ' nq' : ''}">${v}${i === principal && l.s ? `<div class="sub-movel">${l.s}</div>` : ''}</td>`).join('')}${comAcoes ? tda(l.a) : ''}</tr>`)
    .join('');
  const t = `<table class="${antiga ? 'antiga' : ''}${nova ? 'nova' : ''}" style="${minW ? `min-width:${minW}px` : ''}"><thead><tr>${th}${tha}</tr></thead><tbody>${tb}</tbody></table>`;
  return antiga ? `<div class="rolagem">${t}</div>` : t;
}
/** Menus da simulação: id do botão → itens ("!" = perigo). Preenchido por `linhaDepois` e `rodapePadrao`. */
const MENUS = {};
/** Ação escrita no lugar do menu (decisão 8: com 1 ação, ela fica à vista; perigo em vermelho, com diálogo). */
const direta = (t) => `<button class="link-linha${t.startsWith('!') ? ' perigo' : ''}">${t.replace(/^!/, '')}</button>`;
/** Fim da linha: "Editar" (ou outro principal) à vista; 1 ação = escrita; 2 ou mais = "Ações ▾".
 *  Devolve as duas células: `p` (principal, coluna própria) e `x` (ação extra, coluna à direita, alinhada à esquerda). */
function linhaDepois(principal, itens = [], id = '') {
  if (itens.length > 1) MENUS[id] = itens;
  const resto = itens.length === 1 ? direta(itens[0]) : itens.length > 1 ? acoes(id) : '';
  return { p: principal ? `<div class="acoes-linha"><button class="link-linha">${principal}</button></div>` : '', x: resto ? `<div class="acoes-linha">${resto}</div>` : '' };
}

/* ---------- shell ---------- */
const MENU = {
  Acesso: ['Aparelhos', 'Módulos', 'Perfis de acesso', 'Usuários'],
  Cadastros: ['Carteira', 'Clientes', 'Coordenadas sugeridas', 'Filiais'],
  Comercial: ['Formas de pagamento', 'Plano de RV', 'Transportadoras'],
  Pesquisa: ['Pesquisas', 'Resultados'],
  Produtos: ['Catálogo', 'Marcas concorrentes', 'Preço e custo', 'Tabelas de preço'],
  Trade: ['Cadastros', 'Trade'],
  Treinamento: ['Treinamento'],
  Parâmetros: ['Integração', 'Pedidos', 'Visitas'],
};
const GRUPOS = ['Acesso', 'Análise', 'Cadastros', 'Comercial', 'Comunicação', 'Operação', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento', 'Parâmetros', 'Sistema'];

function documento({ grupo, item, corpo, rodape = '', sobre = '', script = '' }) {
  const lateral = GRUPOS.map((g) => {
    const aberto = g === grupo;
    const itens = aberto ? (MENU[g] ?? []).map((i) => `<div class="item${i === item ? ' atual' : ''}">${i}</div>`).join('') : '';
    return `<div class="grupo"><span>${g}</span><span class="seta">${aberto ? '▾' : '▸'}</span></div>${itens}`;
  }).join('');
  const chips = (MENU[grupo] ?? []).map((i) => `<span class="chip${i === item ? ' atual' : ''}">${i}</span>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${item}</title><link rel="stylesheet" href="base.css"></head>
<body class="${rodape ? 'com-rodape' : ''}"><div class="shell">
<nav class="lateral" aria-label="Menu do backoffice"><div class="logo"><img src="${LOGO}" alt="Macuxi Força de Vendas"><div class="empresa">Distribuidora Exemplo</div></div>${lateral}</nav>
<nav class="topo-movel" aria-label="Menu do backoffice"><div class="l1"><img src="${LOGO}" alt="Macuxi Força de Vendas"><span class="avatar" style="width:32px;height:32px;border-radius:99px;background:#2B3743;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">AS</span></div><div class="l2"><span class="gsel">${grupo} ▾</span>${chips}</div></nav>
<main><div class="usuario"><span class="avatar">AS</span>Ana Souza</div><div class="pagina">${corpo}</div></main>
</div>${rodape ? `<footer class="rodape-fixo" aria-label="Ações da página"><div class="dentro">${rodape}</div></footer>` : ''}${sobre}
<script>${script}</script></body></html>`;
}
/** Rodapé fixo: ações da página (1 = botão escrito; 2 ou mais = "Ações ▾") e "+ Novo". */
function rodapePadrao(id, { novo: comNovo = true, pagina = [] } = {}) {
  if (pagina.length > 1) MENUS[`pg-${id}`] = pagina;
  const acoesPagina = pagina.length === 1 ? sec(pagina[0]) : pagina.length > 1 ? acoes(`pg-${id}`) : '';
  return `${acoesPagina}${comNovo ? novo() : ''}`;
}

/* ---------- telas ---------- */
const T = {};

/* Clientes (core) */
{
  const linhas = [
    ['Mercadinho Bom Preço', '12.345.678/0001-90', 'Carlos Lima', '28/11/2026', '2', 'Sim', 'verde'],
    ['Supermercado Caimbé', '23.456.789/0001-01', 'Carlos Lima', '21/11/2026', '9', 'Sim', 'verde'],
    ['Comercial Pricumã', '34.567.890/0001-12', 'Júlia Nunes', '04/11/2026', '26', 'Sim', 'amarelo'],
    ['Atacadão do Lavrado', '45.678.901/0001-23', 'Júlia Nunes', '12/10/2026', '49', 'Não', 'vermelho'],
    ['Padaria Monte Roraima', '56.789.012/0001-34', 'Carlos Lima', '25/11/2026', '5', 'Sim', 'verde'],
    ['Mercearia São Vicente', '67.890.123/0001-45', 'Rafael Prado', '30/10/2026', '31', 'Não', 'amarelo'],
    ['Distribuidora Tepequém', '78.901.234/0001-56', 'Rafael Prado', '—', '—', 'Não', 'vermelho'],
  ];
  const kpis = `<div class="kpis"><div class="kpi"><span>Verdes</span><b>412</b></div><div class="kpi"><span>Amarelos</span><b>96</b></div><div class="kpi"><span>Vermelhos</span><b>51</b></div><div class="kpi"><span>Positivação</span><b>71%</b></div></div>`;
  const ab = abas(['Farol', 'Pré-cadastros recusados (2)'], 0, 'kit-atual');
  const antes = [
    cab('Clientes', { topo: sec('Parâmetros do farol') + sec('Atualizar') + sec('Exportar CSV (8+)') }),
    ab,
    `<div class="filtros">${inp('Mês', 'novembro de 2026', '170px')}${sel('Vendedor', 'Todos os vendedores')}${sel('Farol', 'Todas as cores')}${inp('Cliente ou CNPJ', '<span style="color:#4A5562">Nome ou CNPJ e Enter</span>', '220px')}</div>`,
    kpis,
    painel('Clientes (8+)', tabela([{ t: 'Cliente' }, { t: 'Documento' }, { t: 'Vendedor' }, { t: 'Última compra' }, { t: 'Dias sem compra', n: 1 }, { t: 'Positivado no mês' }, { t: 'Farol' }], linhas.map((l) => ({ c: [`<a class="nome">${l[0]}</a>`, l[1], l[2], l[3], l[4], l[5], cor(l[6])] })), { antiga: true, minW: 860 })),
  ].join('');
  const dias = (d) => (d === '—' ? 'sem compra' : `${d} dias sem compra`);
  const linhasD = [
    ...linhas.slice(0, 6).map((l) => ({ c: [`<a class="nome">${l[0]}</a>`, l[1], l[2], l[4], cor(l[6])], s: `${cor(l[6])}<span>${dias(l[4])}</span>` })),
    { c: ['<a class="nome">Distribuidora Tepequém</a> ' + badge('pending', 'Pré-cadastro'), '78.901.234/0001-56', 'Rafael Prado', '—', '—'], a: linhaDepois('Editar', ['Ver histórico']), s: `<span>${dias('—')}</span>` },
  ];
  const depois = [
    cab('Clientes'),
    abas(['Farol', 'Pré-cadastros recusados (2)'], 0),
    `<div class="filtros">${busca('Buscar cliente ou CNPJ')}${inp('Mês', 'novembro de 2026', '170px')}${sel('Vendedor', 'Todos os vendedores')}${sel('Farol', 'Todas as cores')}</div>`,
    kpis,
    tabela([{ t: 'Cliente', w: '34%' }, { t: 'Documento', p: 2, nq: 1 }, { t: 'Vendedor', p: 3 }, { t: 'Dias sem compra', n: 1, p: 2 }, { t: 'Farol' }], linhasD, { nova: true }),
  ].join('');
  const janelaC = janela({
    titulo: 'Novo cliente',
    tam: 'grande',
    abas: ['Dados', 'Endereço'],
    corpo: grade(cf('Razão social', 'Comercial Boa Vista Ltda'), cf('Nome fantasia', 'Boa Vista Atacarejo', { op: 1 }), cf('CPF ou CNPJ', '89.012.345/0001-67'), cf('Inscrição estadual', '', { op: 1 }), cf('Telefone', '(95) 3224-0000', { op: 1 }), cf('E-mail', '', { op: 1 }), cf('Filial', 'Boa Vista', { sel: 1 })),
  });
  T.clientes = { nome: 'Clientes', grupo: 'Cadastros', item: 'Clientes', antes, depois, rodape: rodapePadrao('clientes', { pagina: ['Parâmetros do farol', 'Atualizar', 'Exportar CSV'] }), janela: janelaC };
}

/* Filiais (core) */
{
  const sub = 'Unidades de onde saem as entregas. O cliente tem uma filial; sem informação, fica na padrão. Estoque e preço do pedido saem da filial do cliente.';
  // [código, nome, cidade, CNPJ, clientes, selos do antes, selo do depois (só a exceção), ações do depois]
  const fs = [
    ['BV01', 'Boa Vista', 'Boa Vista/RR', '01.234.567/0001-89', '1.204', ['success:Padrão', 'neutral:Ativa'], 'success:Padrão', []],
    ['RO02', 'Rorainópolis', 'Rorainópolis/RR', '01.234.567/0002-60', '212', ['neutral:Ativa'], '', ['Tornar padrão', '!Inativar']],
    ['CA03', 'Caracaraí', 'Caracaraí/RR', '01.234.567/0003-40', '0', ['warning:Incompleta', 'neutral:Ativa'], 'warning:Incompleta', ['Tornar padrão', '!Excluir']],
    ['PA04', 'Pacaraima', 'Pacaraima/RR', '—', '0', ['warning:Inativa'], 'neutral:Inativa', ['Reativar']],
  ];
  const selos = (s) => `<div class="selos">${s.map((x) => badge(...x.split(':'))).join('')}</div>`;
  const antes = [
    cab('Filiais', { sub, topo: pri('Nova filial') }),
    painel('4 filiais', tabela([{ t: 'Código' }, { t: 'Nome' }, { t: 'Cidade/UF' }, { t: 'CNPJ' }, { t: 'Clientes', n: 1 }, { t: 'Situação' }, { t: 'Ações' }], fs.map((f, i) => ({ c: [`<span class="mono">${f[0]}</span>`, f[1] + (i === 0 ? '<span class="de-erp">do ERP</span>' : ''), f[2], f[3], f[4], selos(f[5]), `<div style="display:flex;gap:8px;flex-wrap:wrap">${sec('Editar')}${i > 0 && i < 3 ? sec('Tornar padrão') : ''}${i > 0 ? sec('Apagar') : ''}</div>`] })), { antiga: true, minW: 860 })),
  ].join('');
  const depois = [
    cab('Filiais (4)'),
    `<div class="filtros">${busca('Buscar filial, código ou CNPJ')}</div>`,
    tabela([{ t: 'Código', p: 2 }, { t: 'Nome' }, { t: 'Cidade/UF', p: 3 }, { t: 'CNPJ', p: 3, nq: 1 }, { t: 'Clientes', n: 1, p: 2 }], fs.map((f, i) => ({ c: [`<span class="mono">${f[0]}</span>`, `<span class="nome-linha">${f[1]}</span>${f[6] ? ' ' + badge(...f[6].split(':')) : ''}`, f[2], f[3], f[4]], a: linhaDepois('Editar', f[7], `f${i}`), s: `<span class="mono">${f[0]}</span><span>${f[4]} clientes</span>`, cls: i === 3 ? 'inativa' : '' })), { nova: true }),
  ].join('');
  T.filiais = { nome: 'Filiais', grupo: 'Cadastros', item: 'Filiais', antes, depois, rodape: rodapePadrao('filiais'), janela: janela({ titulo: 'Editar filial', tam: 'media', corpo: duas(cf('Código', 'RO02'), cf('Nome', 'Rorainópolis')) + cf('CNPJ', '01.234.567/0002-60') + duas(cf('Cidade', 'Rorainópolis'), cf('UF', 'RR', { sel: 1 })) }) };
}

/* Usuários (core) */
{
  const us = [
    ['Ana Souza', 'ana.souza@exemplo.com.br', 'Administrador', 'Boa Vista', '—', 'AS01'],
    ['Carlos Lima', 'carlos.lima@exemplo.com.br', 'Vendedor', 'Boa Vista', '0142', 'CL07'],
    ['Júlia Nunes', 'julia.nunes@exemplo.com.br', 'Vendedor', 'Rorainópolis', '0188', 'JN11'],
    ['Rafael Prado', 'rafael.prado@exemplo.com.br', 'Supervisor', 'Boa Vista', '0031', 'RP03'],
    ['Marta Ribeiro', 'marta.ribeiro@exemplo.com.br', 'Promotor', 'Boa Vista', '—', 'MR05'],
    ['Tiago Melo', 'tiago.melo@exemplo.com.br', 'Analista comercial', 'Boa Vista', '—', 'TM02'],
  ];
  const mods = '<span style="display:inline-flex;gap:4px">' + ['V', 'P', 'T'].map((m) => `<span style="width:24px;height:24px;border-radius:6px;background:#ECEEF1;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">${m}</span>`).join('') + '</span>';
  const nomeAv = (n) => `<span style="display:inline-flex;align-items:center;gap:8px"><span style="width:32px;height:32px;border-radius:8px;background:#F8F6F1;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">${n.split(' ').map((p) => p[0]).join('')}</span><span class="nome-linha">${n}</span></span>`;
  const filtros = (b) => `<div class="filtros">${b}${sel('Perfil', 'Todos')}${sel('Situação', 'Ativos')}${sel('Provisórios', 'Todos')}${sel('Filial de cadastro', 'Todas')}</div>`;
  const antes = [
    cab('Usuários', { topo: pri('Novo usuário') }),
    filtros(inp('<span style="font-size:13px;color:#16202A">Buscar</span>', '', '220px')),
    painel('', tabela([{ t: 'Nome' }, { t: 'E-mail' }, { t: 'Perfil' }, { t: 'Filial' }, { t: 'Código ERP' }, { t: 'Código FDV' }, { t: 'Módulos' }], us.map((u) => ({ c: [nomeAv(u[0]), u[1], u[2], u[3], u[4], `<span class="mono">${u[5]}</span>`, mods], a: mais(`Ações de ${u[0]}`) })), { antiga: true, minW: 980, acoesW: '52px' })),
  ].join('');
  const depois = [
    cab('Usuários'),
    filtros(busca('Buscar nome ou e-mail')),
    tabela([{ t: 'Nome' }, { t: 'E-mail', p: 2 }, { t: 'Perfil' }, { t: 'Filial', p: 3 }, { t: 'Código ERP', p: 3 }, { t: 'Código FDV', p: 3 }, { t: 'Módulos', p: 3 }], us.map((u, i) => ({ c: [nomeAv(u[0]), u[1], u[2], u[3], u[4], `<span class="mono">${u[5]}</span>`, mods], a: linhaDepois('Editar', ['Redefinir senha', '!Inativar'], `u${i}`), s: `<span>${u[2]}</span>` })), { nova: true }),
  ].join('');
  T.usuarios = { nome: 'Usuários', grupo: 'Acesso', item: 'Usuários', antes, depois, rodape: rodapePadrao('usuarios'), janela: janela({ titulo: 'Editar usuário', sub: '<span class="mono">CL07</span>', tam: 'grande', abas: ['Dados', 'Equipe e expediente', 'Endereço', 'Módulos'], corpo: grade(cf('Nome', 'Carlos Lima'), cf('E-mail', 'carlos.lima@exemplo.com.br'), cf('Perfil', 'Vendedor', { sel: 1 }), cf('Filial de cadastro', 'Boa Vista', { sel: 1 }), cf('Código no ERP', '0142', { op: 1 }), cf('Telefone', '(95) 99123-4567', { op: 1 })) }) };
}

/* Carteira (core) */
{
  const sub = 'Clientes de cada vendedor ou promotor, com a frequência e o dia da visita. A frequência gera a rota da semana.';
  const cs = [
    ['Mercadinho Bom Preço', 'C1042', 'Boa Vista', 'Toda semana', 'Segunda'],
    ['Supermercado Caimbé', 'C1077', 'Boa Vista', 'A cada 2 semanas', 'Terça'],
    ['Padaria Monte Roraima', 'C1103', 'Boa Vista', 'Toda semana', 'Quarta'],
    ['Mercearia São Vicente', 'C1140', 'Boa Vista', 'A cada 4 semanas', 'Quinta'],
    ['Comercial Pricumã', 'C1188', 'Boa Vista', 'Sem frequência', '—'],
  ];
  const s = (v) => `<span class="sel-linha">${v}</span>`;
  const antes = [
    cab('Carteira', { sub, topo: sec('Exportar CSV') }),
    `<div class="filtros">${sel('Vendedor ou promotor', 'Carlos Lima', '240px')}</div>`,
    painel('Vincular cliente', `<label class="cf">Buscar cliente por nome, código ou CNPJ<span class="in"></span></label>`),
    painel('5 clientes vigentes', tabela([{ t: 'Cliente' }, { t: 'Código' }, { t: 'Cidade' }, { t: 'Frequência' }, { t: 'Dia da visita' }, { t: 'Situação' }, { t: 'Ações' }], cs.map((c, i) => ({ c: [`<a class="nome">${c[0]}</a>`, `<span class="mono">${c[1]}</span>`, c[2], s(c[3]), s(c[4]), i === 4 ? badge('warning', 'Sem coordenada') : '', sec('Desvincular')] })), { antiga: true, minW: 860 })),
  ].join('');
  const depois = [
    cab('Carteira (5)'),
    `<div class="filtros">${busca('Buscar cliente na carteira')}${sel('Vendedor ou promotor', 'Carlos Lima', '240px')}</div>`,
    tabela([{ t: 'Cliente' }, { t: 'Código', p: 3 }, { t: 'Cidade', p: 3 }, { t: 'Frequência', p: 2 }, { t: 'Dia da visita', p: 2 }], cs.map((c, i) => ({ c: [`<a class="nome">${c[0]}</a>${i === 4 ? ' ' + badge('warning', 'Sem coordenada') : ''}`, `<span class="mono">${c[1]}</span>`, c[2], s(c[3]), s(c[4])], a: linhaDepois(null, ['!Desvincular']), s: `<div class="sub-selects" aria-label="Frequência e dia da visita">${s(c[3])}${s(c[4])}</div>` })), { nova: true }),
  ].join('');
  T.carteira = { nome: 'Carteira', grupo: 'Cadastros', item: 'Carteira', antes, depois, rodape: rodapePadrao('carteira', { pagina: ['Exportar CSV'] }), janela: janela({ titulo: 'Vincular cliente', sub: 'Carteira de Carlos Lima', tam: 'media', corpo: cf('Cliente', 'Supermercado Pérola do Branco', { busca: 1 }) + duas(cf('Frequência', 'Toda semana', { sel: 1 }), cf('Dia da visita', 'Sexta', { sel: 1 })) }) };
}

/* Plano de RV (core) */
{
  const ps = [
    ['dezembro de 2026', 'Plano 2027', 'Todos os vendedores', 'R$ 1.800,00', 'Faturamento 50% · Positivação 30% · Mix 20%', 'Tiago Melo', true, ''],
    ['julho de 2026', 'Plano 2º semestre', 'Todos os vendedores', 'R$ 1.500,00', 'Faturamento 60% · Positivação 40%', 'Tiago Melo', false, 'Vigente'],
    ['janeiro de 2026', 'Plano 1º semestre', 'Equipe Capital', 'R$ 1.400,00', 'Faturamento 70% · Positivação 30%', 'Ana Souza', false, ''],
  ];
  const vig = (p) => p[0] + (p[7] ? ' ' + badge('success', p[7]) : '');
  const rvPessoa = painel('RV por pessoa', `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><span class="trilha">Meta × realizado de cada pessoa no mês, pelo plano vigente.</span>${sec('Exportar CSV', 'sm')}</div>`);
  const antes = [
    cab('Plano de RV', { topo: pri('Novo plano') }),
    tabela([{ t: 'Vigência a partir de' }, { t: 'Plano' }, { t: 'Vale para' }, { t: 'Valor com 100%', n: 1 }, { t: 'Indicadores' }, { t: 'Última edição' }, { t: 'Ações' }], ps.map((p) => ({ c: [vig(p), p[1], p[2], p[3], p[4], p[5], `<div style="display:flex;gap:8px;flex-wrap:wrap">${p[6] ? sec('Editar') + sec('Excluir') : sec('Ver')}${sec('Nova versão')}</div>`] })), { antiga: true, minW: 1000 }),
    rvPessoa,
  ].join('');
  const depois = [
    cab('Plano de RV'),
    `<div class="filtros">${busca('Buscar plano')}</div>`,
    tabela([{ t: 'Plano', pr: 1 }, { t: 'Vigência a partir de', p: 2 }, { t: 'Vale para', p: 3 }, { t: 'Valor com 100%', n: 1, p: 2 }, { t: 'Indicadores', p: 3 }, { t: 'Última edição', p: 3 }], ps.map((p, i) => ({ c: [`<span class="nome-linha">${p[1]}</span>${p[7] ? ' ' + badge('success', p[7]) : ''}`, p[0], p[2], p[3], p[4], p[5]], a: linhaDepois(p[6] ? 'Editar' : 'Ver', p[6] ? ['Duplicar', '!Excluir'] : ['Duplicar'], `p${i}`), s: `<span>desde ${p[0]}</span><span>${p[3]}</span>` })), { nova: true }),
  ].join('');
  T['plano-rv'] = { nome: 'Plano de RV', grupo: 'Comercial', item: 'Plano de RV', antes, depois, rodape: rodapePadrao('plano-rv', { pagina: ['Exportar RV por pessoa'] }), janela: janela({ titulo: 'Editar plano', tam: 'grande', corpo: grade(cf('Nome', 'Plano 2027'), cf('Vigência a partir de', 'dezembro de 2026', { sel: 1 }), cf('Vale para', 'Todos os vendedores', { sel: 1 }), cf('Valor com 100%', 'R$ 1.800,00')) + indicadores([['Faturamento', '50'], ['Positivação', '30'], ['Mix', '20']]) }) };
}

/* Catálogo › Produtos (catalogo) */
{
  const ps = [
    ['Arroz Tipo 1 Serra Verde 5 kg', '100231', 'Serra Verde', 'Mercearia', true],
    ['Feijão Carioca Buritizal 1 kg', '100245', 'Buritizal', 'Mercearia', false],
    ['Óleo de Soja Campo Claro 900 ml', '100310', 'Campo Claro', 'Mercearia', false],
    ['Café Torrado Lavrado 500 g', '100377', 'Lavrado', 'Matinais', true],
    ['Leite em Pó Malacacheta 400 g', '100402', 'Malacacheta', 'Matinais', false],
    ['Açúcar Cristal Cauamé 1 kg', '100415', 'Cauamé', 'Mercearia', false],
    ['Biscoito Cream Cracker Tacutu 400 g', '100488', 'Tacutu', 'Biscoitos', false],
  ];
  const nomeAntes = (p) => `<span style="display:flex;align-items:center;gap:8px;min-width:0"><span style="overflow:hidden;text-overflow:ellipsis">${p[0]}</span>${p[4] ? badge('pending', 'Destaque') : ''}</span>`;
  const unid = (t) => t.replace(/ (kg|g|ml)\b/g, '&nbsp;$1');
  const nome = (p) => `${unid(p[0])}${p[4] ? ' ' + badge('pending', 'Destaque') : ''}`;
  const cols = [{ t: 'Produto' }, { t: 'Código', p: 2, w: '120px' }, { t: 'Marca', p: 2 }, { t: 'Categoria', p: 3 }];
  const antes = [
    cab('Catálogo', { topo: mais() }),
    navBotoes(['Produtos (1.248)', 'Sinônimos', 'Buscas sem resultado'], 0),
    `<div class="filtros">${busca('Buscar produto, código ou EAN')}</div>`,
    '<div class="trilha">Catálogo › Alimentos › Mercearia e matinais</div>',
    tabela(cols, ps.map((p) => ({ c: [nomeAntes(p), `<span class="mono">${p[1]}</span>`, p[2], p[3]], a: `<div class="acoes-linha">${mais(`Ações de ${p[0]}`)}</div>` })), { acoesW: '52px' }),
  ].join('');
  const depois = [
    cab('Catálogo'),
    abas(['Produtos (1.248)', 'Sinônimos', 'Buscas sem resultado'], 0),
    `<div class="filtros">${busca('Buscar produto, código ou EAN')}</div>`,
    '<div class="trilha">Alimentos › Mercearia e matinais</div>',
    tabela(cols.map(({ w, ...c }) => c), ps.map((p) => ({ c: [nome(p), `<span class="mono">${p[1]}</span>`, p[2], p[3]], a: linhaDepois('Editar', [p[4] ? 'Tirar destaque' : 'Destacar']), s: `<span class="mono">${p[1]}</span>` })), { nova: true }),
  ].join('');
  const janelaP = (laranja = false) =>
    janela({
      titulo: 'Editar produto',
      sub: '<span class="mono">100231</span> · Arroz Tipo 1 Serra Verde 5&nbsp;kg',
      tam: 'grande',
      abas: ['Ficha', 'Relacionados'],
      laranja,
      corpo: grade(cf('Descrição', 'Arroz agulhinha tipo 1, grãos longos e soltos.', { area: 1, op: 1 }), cf('Argumentos de venda', 'Marca mais pedida da região; giro alto.', { area: 1, op: 1 }), cf('Perguntas frequentes', '', { area: 1, op: 1 }), cf('Ficha técnica', 'Peso 5 kg · Validade 12 meses', { area: 1, op: 1 }), cf('Aplicação', 'Uso diário', { op: 1 }), cf('Etiquetas', 'cesta básica, mais vendido', { op: 1, ajuda: 'Até 10, separadas por vírgula.' })),
    });
  T.catalogo = { nome: 'Catálogo (produto)', grupo: 'Produtos', item: 'Catálogo', antes, depois, rodape: rodapePadrao('catalogo', { novo: false, pagina: ['Exportar CSV', 'Exportar catálogo em PDF', 'Atualizar'] }), janela: janelaP(), janelaLaranja: janelaP(true) };
}

/* Tabelas de preço › Escalonada (catalogo) */
{
  const fs = [
    ['Arroz Tipo 1 Serra Verde 5 kg', '100231', '10 FD', 'R$ 27,90', 'Varejo', 'até 31/12/2026', 'success:Vigente'],
    ['Arroz Tipo 1 Serra Verde 5 kg', '100231', '30 FD', 'R$ 26,50', 'Varejo', 'até 31/12/2026', 'success:Vigente'],
    ['Óleo de Soja Campo Claro 900 ml', '100310', '24 UN', 'R$ 7,19', 'Todas', 'de 01/12 a 31/12/2026', 'pending:Agendada'],
    ['Café Torrado Lavrado 500 g', '100377', '12 UN', 'R$ 16,80', 'Atacado', 'até 30/11/2026', 'success:Vigente'],
    ['Açúcar Cristal Cauamé 1 kg', '100415', '50 UN', 'R$ 4,35', 'Todas', 'até 31/10/2026', 'neutral:Encerrada'],
  ];
  const cols = [{ t: 'Produto' }, { t: 'Código', p: 2, w: '100px' }, { t: 'Qtd. mínima', n: 1, w: '110px' }, { t: 'Preço da unidade', n: 1, w: '140px' }, { t: 'Tabela', p: 3, w: '110px' }, { t: 'Vigência', p: 3, w: '180px' }, { t: 'Situação', w: '120px' }];
  const colsD = [{ t: 'Produto' }, { t: 'Código', p: 2 }, { t: 'Qtd. mínima', n: 1, p: 2 }, { t: 'Preço da unidade', n: 1, p: 2 }, { t: 'Tabela', p: 3 }, { t: 'Vigência', p: 3 }, { t: 'Situação', p: 2 }];
  const cel = (f) => [f[0].replace(/ (kg|g|ml)\b/g, '&nbsp;$1'), f[1], f[2], f[3], f[4], f[5], badge(...f[6].split(':'))];
  const antes = [
    cab('Tabelas de preço', { topo: pri('Nova faixa') + mais() }),
    navBotoes(['Preço da UN', 'Escalonada (5)'], 1),
    `<div class="filtros">${busca('Buscar produto ou código')}</div>`,
    tabela(cols, fs.map((f) => ({ c: cel(f), a: `<div class="acoes-linha">${mais()}</div>` })), { acoesW: '52px' }),
  ].join('');
  const depois = [
    cab('Tabelas de preço'),
    abas(['Preço da UN', 'Escalonada (5)'], 1),
    `<div class="filtros">${busca('Buscar produto ou código')}</div>`,
    tabela(colsD, fs.map((f, i) => ({ c: [...cel(f).slice(0, 6), seloExc(f[6])], a: linhaDepois('Editar', ['Duplicar', '!Excluir'], `e${i}`), s: `<span>${f[2]} · ${f[3]}</span>${seloExc(f[6])}` })), { nova: true }),
  ].join('');
  T['tabelas-preco'] = { nome: 'Tabelas de preço (Escalonada)', grupo: 'Produtos', item: 'Tabelas de preço', antes, depois, rodape: rodapePadrao('tabelas-preco', { pagina: ['Exportar CSV', 'Atualizar'] }), janela: janela({ titulo: 'Editar faixa', sub: '<span class="mono">100231</span> · Arroz Tipo 1 Serra Verde 5&nbsp;kg', tam: 'media', corpo: cf('Tabela', 'Varejo', { sel: 1 }) + duas(cf('Qtd. mínima', '10 FD'), cf('Preço da unidade', 'R$ 27,90')) + duas(cf('Vale de', '01/11/2026'), cf('Vale até', '31/12/2026', { op: 1 })) }) };
}

/* Marcas concorrentes (catalogo) */
{
  const ms = [['Anauá', '14', 'AN-01'], ['Buritizal Premium', '6', '—'], ['Surumu', '9', 'SU-03'], ['Ajarani', '4', 'AJ-08'], ['Tacutu Mais', '0', '—', true]];
  const cols = [{ t: 'Marca' }, { t: 'Referências', n: 1, w: '130px' }, { t: 'Código no ERP', p: 2, w: '180px' }];
  const nome = (m) => `<span class="nome-linha">${m[0]}</span>${m[3] ? ' ' + badge('neutral', 'Inativa') : ''}`;
  const antes = [
    cab('Marcas concorrentes (5)', { topo: pri('Nova marca') + mais() }),
    `<div class="filtros">${busca('Buscar marca')}${sel('Situação', 'Todas')}</div>`,
    tabela(cols, ms.map((m) => ({ c: [nome(m), m[1], m[2]], a: `<div class="acoes-linha">${mais()}</div>`, cls: m[3] ? 'inativa' : '' })), { acoesW: '52px' }),
  ].join('');
  const depois = [
    cab('Marcas concorrentes (5)'),
    `<div class="filtros">${busca('Buscar marca')}${sel('Situação', 'Todas')}</div>`,
    tabela(cols.map(({ w, ...c }) => c), ms.map((m) => ({ c: [nome(m), m[1], m[2]], a: linhaDepois('Editar', [m[3] ? 'Reativar' : '!Inativar']), s: `<span>${m[1]} referências</span>`, cls: m[3] ? 'inativa' : '' })), { nova: true }),
  ].join('');
  T.marcas = { nome: 'Marcas concorrentes', grupo: 'Produtos', item: 'Marcas concorrentes', antes, depois, rodape: rodapePadrao('marcas', { pagina: ['Exportar CSV', 'Atualizar'] }), janela: janela({ titulo: 'Editar marca', tam: 'media', corpo: cf('Nome', 'Anauá') + cf('Código no ERP', 'AN-01', { op: 1 }) }) };
}

/* Transportadoras (vendedor) */
{
  const ts = [
    ['Rodoviária Norte Cargas', '11.222.333/0001-81', '(95) 3623-1100', true, 'ERP'],
    ['Transportes Uraricoera', '22.333.444/0001-92', '(95) 3224-8800', true, 'BKO'],
    ['Expresso Mucajaí', '33.444.555/0001-03', '(95) 3621-4040', true, 'ERP'],
    ['Frete Rápido Caracaraí', '44.555.666/0001-14', '—', false, 'BKO'],
    ['Logística Serra Grande', '55.666.777/0001-25', '(95) 3626-2020', true, 'ERP'],
    ['Translavrado', '66.777.888/0001-36', '(95) 3625-7070', true, 'BKO'],
  ];
  const cols = [{ t: 'Nome', w: '30%' }, { t: 'CNPJ', p: 2 }, { t: 'Telefone', p: 3 }, { t: 'Situação', w: '110px' }, { t: 'Origem', p: 3, w: '80px' }];
  const cel = (t) => [`<span class="nome-linha">${t[0]}</span>`, t[1], t[2], t[3] ? badge('success', 'Ativa') : badge('neutral', 'Inativa'), t[4]];
  const dig = [['Transportes Amajari', '77.888.999/0001-47', '(95) 99111-2233', '3'], ['Frete do Cantá', '88.999.000/0001-58', '—', '1']];
  const colsD = [{ t: 'Nome', w: '30%' }, { t: 'CNPJ', p: 2 }, { t: 'Telefone', p: 3 }, { t: 'Pedidos', n: 1, w: '90px' }];
  const antes = [
    cab('Transportadoras e frete (6)', { topo: pri('Nova transportadora') + mais() }),
    `<div class="filtros">${busca('Buscar nome ou CNPJ')}</div>`,
    tabela(cols, ts.map((t) => ({ c: cel(t), a: `<div class="acoes-linha">${mais(`Ações de ${t[0]}`)}</div>`, cls: t[3] ? '' : 'inativa' })), { acoesW: '52px' }),
    painel('Digitadas pelos vendedores (2)', tabela(colsD, dig.map((d) => ({ c: [d[0], d[1], d[2], d[3]], a: `<div class="acoes-linha">${mais()}</div>` })), { acoesW: '52px' })),
  ].join('');
  const colsN = [{ t: 'Nome' }, { t: 'CNPJ', p: 2, nq: 1 }, { t: 'Telefone', p: 3, nq: 1 }, { t: 'Origem', p: 3 }];
  const celN = (t) => [`<span class="nome-linha">${t[0]}</span>${t[3] ? '' : ' ' + badge('neutral', 'Inativa')}`, t[1], t[2], t[4]];
  const depois = [
    cab('Transportadoras e frete (6)'),
    `<div class="filtros">${busca('Buscar nome ou CNPJ')}</div>`,
    tabela(colsN, ts.map((t) => ({ c: celN(t), a: linhaDepois('Editar', [t[3] ? '!Inativar' : 'Reativar']), s: `<span>${t[1]}</span>`, cls: t[3] ? '' : 'inativa' })), { nova: true }),
    painel('Digitadas pelos vendedores (2)', tabela(colsD.map(({ w, ...c }) => c), dig.map((d) => ({ c: [`<span class="nome-linha">${d[0]}</span>`, d[1], d[2], d[3]], a: linhaDepois('Cadastrar'), s: `<span>${d[1]}</span>` })), { nova: true })),
  ].join('');
  T.transportadoras = { nome: 'Transportadoras', grupo: 'Comercial', item: 'Transportadoras', antes, depois, rodape: rodapePadrao('transportadoras', { pagina: ['Exportar CSV'] }), janela: janelaT() };
}

/* Questionários (pesquisa) */
{
  const qs = [
    ['Satisfação do cliente — dezembro', 'success:Publicado', 'Avulsa', '3', '128', '27/11/2026 16:40'],
    ['Ruptura no checkout', 'success:Publicado', 'Obrigatória no checkout', '2', '1.904', '20/11/2026 09:12'],
    ['Pesquisa de preço — óleo', 'pending:Rascunho', 'Avulsa', '—', '0', '29/11/2026 11:05'],
    ['Exposição de Natal', 'success:Publicado', 'Avulsa', '1', '64', '18/11/2026 14:30'],
    ['Pesquisa de preço — café', 'neutral:Arquivado', 'Avulsa', '4', '512', '02/10/2026 10:00'],
  ];
  const cols = [{ t: 'Título' }, { t: 'Situação', w: '130px' }, { t: 'Modo', p: 2, w: '200px' }, { t: 'Versão', p: 3, n: 1, w: '84px' }, { t: 'Respostas', p: 2, n: 1, w: '104px' }, { t: 'Atualizado', p: 3, n: 1, w: '150px' }];
  const cel = (q) => [`<span class="nome-linha">${q[0]}</span>`, badge(...q[1].split(':')), q[2], q[3], q[4], q[5]];
  const situacaoD = (q) => (q[1] === 'neutral:Arquivado' ? 'neutral:Inativo' : q[1]);
  const antes = [
    cab('Pesquisas (5)', { topo: pri('Novo questionário') }),
    `<div class="filtros">${busca('Buscar título')}${sel('Situação', 'Todas')}</div>`,
    tabela(cols, qs.map((q, i) => ({ c: cel(q), a: i === 2 ? '' : `<div class="acoes-linha">${mais()}</div>`, cls: i === 4 ? 'inativa' : '' })), { acoesW: '52px' }),
  ].join('');
  const acoesQ = (i) => (i === 4 ? ['Ver resultados', 'Duplicar', 'Reativar'] : i === 2 ? ['Duplicar', '!Excluir'] : ['Ver resultados', 'Duplicar', '!Inativar']);
  const depois = [
    cab('Pesquisas (5)'),
    `<div class="filtros">${busca('Buscar título')}${sel('Situação', 'Todas')}</div>`,
    tabela(cols.map(({ w, ...c }, i) => (i === 1 ? { ...c, p: 2 } : c)), qs.map((q, i) => ({ c: [...cel(q).slice(0, 1), seloExc(situacaoD(q)), ...cel(q).slice(2)], a: linhaDepois(i === 4 ? null : 'Editar', acoesQ(i), `q${i}`), s: `${seloExc(situacaoD(q))}<span>${q[4]} respostas</span>`, cls: i === 4 ? 'inativa' : '' })), { nova: true }),
  ].join('');
  T.questionarios = { nome: 'Questionários', grupo: 'Pesquisa', item: 'Pesquisas', antes, depois, rodape: rodapePadrao('questionarios') };
}

/* Trilhas (treinamento) */
{
  const ts = [
    ['Boas-vindas ao Macuxi Campo', 'success:Publicada', '42', '27/11/2026 10:20', '6', '2'],
    ['Técnicas de negociação', 'success:Publicada', '18', '21/11/2026 15:00', '8', '3'],
    ['Mix obrigatório 2027', 'pending:Rascunho', '0', '29/11/2026 17:45', '4', '1'],
    ['Segurança na rota', 'success:Publicada', '42', '10/11/2026 08:30', '3', '1'],
    ['Campanha de Páscoa 2026', 'neutral:Arquivada', '35', '15/04/2026 09:00', '5', '2'],
  ];
  const cols = [{ t: 'Trilha' }, { t: 'Situação', w: '120px' }, { t: 'Público', p: 2, n: 1, w: '90px' }, { t: 'Atualizada', p: 2, n: 1, w: '150px' }, { t: 'Lições', p: 3, n: 1, w: '80px' }, { t: 'Quizzes', p: 3, n: 1, w: '80px' }];
  const cel = (t) => [`<span class="nome-linha">${t[0]}</span>`, badge(...t[1].split(':')), t[2], t[3], t[4], t[5]];
  const ab = (d) => abas(['Trilhas (5)', 'Pessoas'], 0, d ? '' : 'kit-atual');
  const antes = [
    cab('Treinamento', { topo: pri('+ Nova trilha') + mais() }),
    ab(false),
    `<div class="filtros">${busca('Buscar trilha')}</div>`,
    tabela(cols, ts.map((t, i) => ({ c: cel(t), a: i === 4 ? '' : `<div class="acoes-linha">${mais()}</div>`, cls: i === 4 ? 'inativa' : '' })), { acoesW: '52px' }),
  ].join('');
  const situacaoD = (t) => (t[1] === 'neutral:Arquivada' ? 'neutral:Inativa' : t[1]);
  const acoesR = (i) => (i === 2 ? ['Publicar', 'Duplicar', '!Excluir'] : i === 4 ? ['Duplicar', 'Reativar'] : ['Duplicar', '!Inativar']);
  const depois = [
    cab('Treinamento'),
    ab(true),
    `<div class="filtros">${busca('Buscar trilha')}</div>`,
    tabela(cols.map(({ w, ...c }, i) => (i === 1 ? { ...c, p: 2 } : c)), ts.map((t, i) => ({ c: [...cel(t).slice(0, 1), seloExc(situacaoD(t)), ...cel(t).slice(2)], a: linhaDepois(i === 2 ? 'Editar' : null, acoesR(i), `r${i}`), s: `${seloExc(situacaoD(t))}<span>${t[2]} pessoas</span>`, cls: i === 4 ? 'inativa' : '' })), { nova: true }),
  ].join('');
  T.trilhas = { nome: 'Trilhas', grupo: 'Treinamento', item: 'Treinamento', antes, depois, rodape: rodapePadrao('trilhas', { pagina: ['Exportar CSV', 'Atualizar'] }), janela: janela({ titulo: 'Editar trilha', tam: 'grande', abas: ['Dados e público', 'Conteúdo'], corpo: grade(cf('Título', 'Mix obrigatório 2027'), cf('Prazo para concluir', '31/01/2027', { op: 1 }), cf('Descrição', 'Os itens do mix de 2027 e como apresentar cada um.', { area: 1, op: 1 }), cf('Capa', 'mix-2027.jpg', { op: 1 }), cf('Obrigatória', 'Sim', { sel: 1 }), cf('Perfis', 'Vendedor, Promotor', { sel: 1 }), cf('Equipes', 'Todas', { sel: 1 })) }) };
}

/* Cadastros do trade (promotor) */
{
  const cs = [
    ['Checklist padrão de loja', 'Todas as lojas', 'desde 01/11/2026', '8', '5'],
    ['Checklist de Natal', 'Rede Caimbé', '01/12 a 31/12/2026', '6', '3'],
    ['Abertura de loja nova', 'Lojas novas', 'desde 15/10/2026', '10', '4'],
    ['Checklist de ruptura', 'Todas as lojas', 'desde 01/09/2026', '5', '5'],
  ];
  const cols = [{ t: 'Nome' }, { t: 'Vale para' }, { t: 'Vigência', p: 2 }, { t: 'Etapas', n: 1, w: '90px' }, { t: 'Obrigatórias', n: 1, p: 2, w: '120px' }, { t: 'Situação', w: '110px' }];
  const cel = (c) => [`<span class="nome-linha">${c[0]}</span>`, c[1], c[2], c[3], c[4], badge('success', 'Ativo')];
  const lista = ['Checklists (4)', 'Categorias', 'Metas de share', 'Mix obrigatório', 'Produtos concorrentes'];
  const antes = [
    cab('Cadastros de trade', { topo: pri('Novo checklist') + mais() }),
    `<div class="abas kit-atual" role="tablist">${lista.map((a, i) => `<span class="aba${i === 0 ? ' ativa' : ''}" style="${i === 0 ? 'color:#16202A' : ''}">${a}</span>`).join('')}</div>`,
    tabela(cols, cs.map((c) => ({ c: cel(c), a: `<div class="acoes-linha">${mais()}</div>` })), { acoesW: '52px' }),
  ].join('');
  // depois: todos ativos (os inativos só aparecem com "Mostrar inativos"), então a coluna Situação sai
  const colsD = [{ t: 'Nome' }, { t: 'Vale para', p: 2 }, { t: 'Vigência', p: 2 }, { t: 'Etapas', n: 1, p: 2 }, { t: 'Obrigatórias', n: 1, p: 3 }];
  const depois = [
    cab('Cadastros de trade'),
    abas(lista, 0),
    `<div class="filtros">${busca('Buscar checklist')}</div>`,
    tabela(colsD, cs.map((c, i) => ({ c: cel(c).slice(0, 5), a: linhaDepois('Editar', ['Duplicar', '!Inativar'], `d${i}`), s: `<span>${c[1]} · ${c[3]} etapas</span>` })), { nova: true }),
  ].join('');
  T.trade = { nome: 'Cadastros do trade', grupo: 'Trade', item: 'Cadastros', antes, depois, rodape: rodapePadrao('trade', { pagina: ['Exportar CSV', 'Mostrar inativos', 'Atualizar'] }), janela: janela({ titulo: 'Editar checklist', tam: 'media', corpo: cf('Nome', 'Checklist de Natal') + cf('Vale para', 'Rede Caimbé', { sel: 1 }) + duas(cf('Vale de', '01/12/2026'), cf('Vale até', '31/12/2026', { op: 1 })) + etapas(['Foto da fachada', 'Vitrine de Natal montada', 'Ponta de gôndola', 'Preço do panetone', 'Ruptura de chocolates', 'Material de ponto de venda']) }) };
}

/* De-para (integracao) */
{
  const ds = [
    ['Condição de pagamento', '30/60 dias', '0060', true],
    ['Condição de pagamento', 'À vista', '0001', true],
    ['Forma de pagamento', 'Boleto', 'BOL', true],
    ['Tabela de preço', 'Varejo', 'TP01', true],
    ['Tabela de preço', 'Atacado antigo', 'TP09', false],
  ];
  const cols = [{ t: 'Entidade', w: '28%' }, { t: 'No Macuxi' }, { t: 'No ERP', w: '20%' }, { t: 'Situação', w: '14%' }];
  const cel = (d) => [d[0], `<span class="nome-linha">${d[1]}</span>`, `<span class="mono">${d[2]}</span>`, d[3] ? badge('success', 'Ativo') : badge('neutral', 'Inativo')];
  const alertas = painel('Alertas', `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><span>Condição "28/56 dias" sem código do ERP.</span>${sec('Preencher', 'sm')}</div>`);
  const antes = [
    cab('De-para de códigos', { topo: pri('Novo de-para') }),
    alertas,
    tabela(cols, ds.map((d) => ({ c: cel(d), a: `<div class="acoes-linha">${mais()}</div>`, cls: d[3] ? '' : 'inativa' })), { acoesW: '52px' }),
  ].join('');
  const depois = [
    cab('De-para de códigos'),
    alertas,
    `<div class="filtros">${busca('Buscar código')}${sel('Entidade', 'Todas')}</div>`,
    tabela([{ t: 'Entidade', p: 2 }, { t: 'No Macuxi', pr: 1 }, { t: 'No ERP', p: 2 }], ds.map((d, i) => ({ c: [d[0], `<span class="nome-linha">${d[1]}</span>${d[3] ? '' : ' ' + badge('neutral', 'Inativo')}`, `<span class="mono">${d[2]}</span>`], a: linhaDepois('Editar', [d[3] ? 'Inativar' : 'Reativar', '!Excluir'], `x${i}`), s: `<span>${d[0]}</span><span>ERP <span class="mono">${d[2]}</span></span>`, cls: d[3] ? '' : 'inativa' })), { nova: true }),
  ].join('');
  T['de-para'] = { nome: 'De-para', grupo: 'Parâmetros', item: 'Integração', antes, depois, rodape: rodapePadrao('de-para'), janela: janela({ titulo: 'Editar de-para', tam: 'media', corpo: cf('Entidade', 'Condição de pagamento', { sel: 1 }) + cf('No Macuxi', '30/60 dias', { sel: 1 }) + cf('No ERP', '0060') }) };
}

/* ---------- formulário na janela de cadastro (manual da marca §4.2) ---------- */
function cf(rot, valor, { op = 0, area = 0, sel: s = 0, busca: b = 0, leitura = 0, ajuda = '', erro = '' } = {}) {
  const cls = `in${area ? ' area' : ''}${leitura ? ' leitura' : ''}${s ? ' campo sel' : ''}${b ? ' com-busca' : ''}${erro ? ' invalido' : ''}`;
  return `<label class="cf"><span>${rot}${op ? '<span class="op"> (opcional)</span>' : ''}</span><span class="${cls}" style="${s ? 'width:100%;height:42px' : ''}"${erro ? ' aria-invalid="true"' : ''}>${b ? svgBusca : ''}${valor}</span>${erro ? `<span class="erro">${erro}</span>` : ''}${ajuda ? `<span class="ajuda">${ajuda}</span>` : ''}</label>`;
}
/** Campos em duas colunas na janela grande (uma coluna a 390 px). */
function grade(...campos) {
  return `<div class="grade">${campos.join('')}</div>`;
}
function duas(...campos) {
  return `<div class="duas">${campos.join('')}</div>`;
}
function indicadores(itens) {
  return `<div class="bloco"><h3>Indicadores</h3>${itens.map(([n, p]) => `<div class="linha-ind"><span>${n}</span><span class="in peso">${p}%</span><button class="link-linha perigo">Excluir</button></div>`).join('')}<div><button class="link-linha">+ Indicador</button></div></div>`;
}
function etapas(itens) {
  return `<div class="bloco"><h3>Etapas (${itens.length})</h3>${itens.map((n, i) => `<div class="linha-ind"><span class="in">${n}</span><span class="marcar"><i class="caixa${i < 3 ? ' on' : ''}"></i>Obrigatória</span></div>`).join('')}<div><button class="link-linha">+ Etapa</button></div></div>`;
}
/**
 * Janela de cadastro: média (640 px) ou grande (960 px) sobre a lista; a 390 px, tela cheia com o cabeçalho Azul noite.
 * Abas dentro; rodapé com Salvar à esquerda e Cancelar, igual em todas as abas. `aviso` = aviso de obrigatório (§5.6).
 * `foco` = anel de foco no X (o Tab saiu do Cancelar, último, e voltou ao primeiro: foco preso).
 */
function janela({ titulo, sub = '', tam = 'media', abas: itens = [], corpo, laranja = false, aviso = false, foco = false }) {
  const avisoHtml = aviso ? `<p class="aviso-obr" role="alert"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>Campos obrigatórios não preenchido. Preencha e salve novamente</p>` : '';
  return `<div class="veu veu-janela"><div class="janela ${tam}" role="dialog" aria-modal="true" aria-labelledby="jan-t"><div class="topo"><div><h2 id="jan-t">${titulo}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="fechar${foco ? ' foco' : ''}" aria-label="Fechar">${svgX}</button></div>${itens.length ? abas(itens, 0, `abas-j${laranja ? ' laranja' : ''}`) : ''}<div class="corpo">${corpo}</div><div class="pe">${pri('Salvar')}${sec('Cancelar')}${avisoHtml}</div></div></div>`;
}
/** Transportadoras: a janela média de exemplo (normal, com o aviso de obrigatório e com o foco preso no X). */
function janelaT({ aviso = false, foco = false } = {}) {
  return janela({ titulo: 'Editar transportadora', tam: 'media', aviso, foco, corpo: cf('Nome', 'Rodoviária Norte Cargas') + cf('CNPJ', aviso ? '' : '11.222.333/0001-81', { erro: aviso ? 'Informe o CNPJ' : '' }) + duas(cf('Telefone', '(95) 3623-1100', { op: 1 }), cf('E-mail', '', { op: 1 })) });
}
/** Aviso ao salvar: a janela fecha e o aviso aparece acima do rodapé fixo, sem cobrir o "+ Novo". */
function avisoSalvoHtml() {
  return `<div class="toast" role="status"><span>Transportadora salva</span><button class="fechar-toast" aria-label="Fechar aviso">${svgX}</button></div>`;
}

/* ---------- menu aberto e diálogo ---------- */
function menuAberto(itens, alvo, foco = 0) {
  const html = itens.map((t, i) => `<div class="mi${t.startsWith('!') ? ' perigo' : ''}${i === foco ? ' foco' : ''}" role="menuitem">${t.replace(/^!/, '')}</div>`).join('');
  return `<div class="menu" role="menu" id="menu-aberto" data-alvo="${alvo}">${html}</div>`;
}
const SCRIPT_MENU = `const m=document.getElementById('menu-aberto');if(m){const b=document.querySelector('[data-menu="'+m.dataset.alvo+'"]');b.classList.add('aberto');b.setAttribute('aria-expanded','true');const r=b.getBoundingClientRect();const h=m.offsetHeight;const w=Math.max(m.offsetWidth,r.width);let top=r.bottom+4;if(top+h>innerHeight-8)top=r.top-h-4;m.style.top=top+'px';m.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';}`;
const dialogoInativar = `<div class="veu"><div class="dialogo" role="alertdialog" aria-labelledby="dlg-t"><h2 id="dlg-t">Inativar a transportadora Rodoviária Norte Cargas?</h2><div class="pe">${perigo('Inativar')}${sec('Cancelar')}</div></div></div>`;

/* ---------- gravação ---------- */
const arquivos = [];
function grava(nome, html) {
  writeFileSync(join(AQUI, `${nome}.html`), html);
  arquivos.push(nome);
}
for (const [id, t] of Object.entries(T)) {
  grava(`${id}-antes`, documento({ grupo: t.grupo, item: t.item, corpo: t.antes, rodape: '' }));
  grava(`${id}-depois`, documento({ grupo: t.grupo, item: t.item, corpo: t.depois, rodape: t.rodape }));
  if (t.janela) grava(`${id}-janela`, documento({ grupo: t.grupo, item: t.item, corpo: t.depois, rodape: t.rodape, sobre: t.janela }));
  if (t.janelaLaranja) grava(`${id}-janela-aba-laranja`, documento({ grupo: t.grupo, item: t.item, corpo: t.depois, rodape: t.rodape, sobre: t.janelaLaranja }));
}
// diálogo de Inativar (Transportadoras)
const tr = T.transportadoras;
grava('transportadoras-inativar', documento({ grupo: tr.grupo, item: tr.item, corpo: tr.depois, rodape: tr.rodape, sobre: dialogoInativar }));
// janela: aviso de obrigatório ao salvar, foco preso no X e aviso de salvo
grava('transportadoras-janela-obrigatorio', documento({ grupo: tr.grupo, item: tr.item, corpo: tr.depois, rodape: tr.rodape, sobre: janelaT({ aviso: true }) }));
grava('transportadoras-janela-foco', documento({ grupo: tr.grupo, item: tr.item, corpo: tr.depois, rodape: tr.rodape, sobre: janelaT({ foco: true }) }));
grava('transportadoras-salva', documento({ grupo: tr.grupo, item: tr.item, corpo: tr.depois, rodape: tr.rodape, sobre: avisoSalvoHtml() }));
// menu da linha com Duplicar e Excluir (Tabelas de preço › Escalonada)
const tp = T['tabelas-preco'];
grava('tabelas-preco-menu-linha-aberto', documento({ grupo: tp.grupo, item: tp.item, corpo: tp.depois, rodape: tp.rodape, sobre: menuAberto(MENUS.e0, 'e0'), script: SCRIPT_MENU }));
// menu da página no rodapé (Clientes: 3 ações)
const cl = T.clientes;
grava('clientes-menu-pagina-aberto', documento({ grupo: cl.grupo, item: cl.item, corpo: cl.depois, rodape: cl.rodape, sobre: menuAberto(MENUS['pg-clientes'], 'pg-clientes'), script: SCRIPT_MENU }));

/* ---------- capturas ---------- */
const navegador = await abrirNavegador();
const problemas = [];
async function foto(nome, largura, { cheia = false, altura, fim = false, saida } = {}) {
  const pagina = await navegador.newPage({ viewport: { width: largura, height: altura ?? (largura < 700 ? 844 : 768) }, deviceScaleFactor: 1 });
  await pagina.goto(pathToFileURL(join(AQUI, `${nome}.html`)).href);
  await pagina.waitForLoadState('load');
  if (fim) await pagina.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  // menu aberto: recalcula a posição depois da rolagem
  await pagina.evaluate(() => {
    const m = document.getElementById('menu-aberto');
    if (!m) return;
    const b = document.querySelector(`[data-menu="${m.dataset.alvo}"]`);
    const r = b.getBoundingClientRect();
    const w = Math.max(m.offsetWidth, r.width);
    let top = r.bottom + 4;
    if (top + m.offsetHeight > innerHeight - 8) top = r.top - m.offsetHeight - 4;
    m.style.top = `${top}px`;
    m.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
  });
  // conferência: o rodapé fixo não cobre a última linha quando a página está no fim
  const conf = await pagina.evaluate(() => {
    const r = document.querySelector('.rodape-fixo');
    if (!r) return null;
    window.scrollTo(0, document.body.scrollHeight);
    const linhas = [...document.querySelectorAll('main tbody tr')];
    const ultima = linhas.at(-1)?.getBoundingClientRect();
    return { cobre: ultima ? ultima.bottom > r.getBoundingClientRect().top : false };
  });
  // conferência das tabelas do padrão (table.nova): linha alta, palavra partida, texto cortado e botão fora da tela
  const erros = await pagina.evaluate(() => {
    const out = [];
    const larguraTela = document.documentElement.clientWidth;
    for (const [ti, t] of [...document.querySelectorAll('main table.nova')].entries()) {
      const pai = t.parentElement.getBoundingClientRect();
      if (t.getBoundingClientRect().right > pai.right + 1) out.push(`tabela ${ti + 1} mais larga que a área`);
      const alturas = [...t.querySelectorAll('tbody tr')].map((tr) => tr.getBoundingClientRect().height).sort((a, b) => a - b);
      const mediana = alturas[Math.floor(alturas.length / 2)];
      if (alturas.at(-1) > 2 * mediana) out.push(`tabela ${ti + 1}: linha de ${Math.round(alturas.at(-1))} px passa de 2× a mediana (${Math.round(mediana)} px)`);
      for (const td of t.querySelectorAll('tbody td')) {
        if (getComputedStyle(td).display === 'none') continue;
        if (td.scrollWidth > td.clientWidth + 1) out.push(`texto cortado: "${td.textContent.trim().slice(0, 30)}"`);
        const andar = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n = andar.nextNode(); n; n = andar.nextNode()) {
          if (n.parentElement.closest('[style*="display:none"]') || !n.parentElement.getClientRects().length) continue;
          const re = /\S+/g;
          for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
            const r = document.createRange();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
            if (tops.size > 1) out.push(`palavra partida: "${m[0]}"`);
          }
        }
      }
      const xs = new Set([...t.querySelectorAll('td.acao-p .link-linha')].map((b) => Math.round(b.getBoundingClientRect().left)));
      if (xs.size > 1) out.push(`tabela ${ti + 1}: a ação principal muda de posição entre as linhas`);
      for (const b of t.querySelectorAll('.acoes-linha > *')) if (b.getBoundingClientRect().right > larguraTela - 8) out.push(`botão "${b.textContent.trim()}" sai da borda`);
    }
    return out;
  });
  // conferência da janela (manual da marca §4.2): largura, tela cheia a 390 px com cabeçalho Azul noite,
  // Salvar à esquerda e Cancelar à vista sem rolar, contraste ≥ 4,5:1, borda dos campos em #7A8593, sombra só na janela
  const errosJanela = await pagina.evaluate(() => {
    const j = document.querySelector('.janela');
    if (!j) return [];
    const out = [];
    const rgb = (c) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = (c) => {
      const [r, g, b] = rgb(c).map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contraste = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    const r = j.getBoundingClientRect();
    const tela = { w: document.documentElement.clientWidth, h: innerHeight };
    if (tela.w < 640) {
      if (Math.round(r.width) !== tela.w || Math.round(r.height) !== tela.h) out.push('a 390 px a janela não ocupa a tela cheia');
      if (getComputedStyle(j.querySelector('.topo')).backgroundColor !== 'rgb(30, 51, 80)') out.push('a 390 px o cabeçalho não é Azul noite');
    } else {
      const esperado = j.classList.contains('grande') ? 960 : 640;
      if (Math.round(r.width) !== esperado) out.push(`janela com ${Math.round(r.width)} px, esperado ${esperado}`);
      if (getComputedStyle(j).boxShadow.includes('gradient')) out.push('sombra com degradê');
    }
    const botoes = [...j.querySelectorAll('.pe .btn')];
    if (botoes[0]?.textContent.trim() !== 'Salvar' || botoes[1]?.textContent.trim() !== 'Cancelar') out.push('o rodapé não é Salvar à esquerda e Cancelar');
    for (const b of botoes) {
      const br = b.getBoundingClientRect();
      if (br.bottom > tela.h || br.top < 0) out.push(`"${b.textContent.trim()}" fora da área visível`);
      const cs = getComputedStyle(b);
      const k = contraste(cs.color, cs.backgroundColor);
      if (k < 4.5) out.push(`"${b.textContent.trim()}" com contraste ${k.toFixed(1)}:1`);
    }
    for (const c of j.querySelectorAll('.cf .in:not(.leitura):not(.invalido)')) if (getComputedStyle(c).borderTopColor !== 'rgb(122, 133, 147)') out.push('campo com borda fora de #7A8593');
    for (const el of document.querySelectorAll('main *, .rodape-fixo')) if (getComputedStyle(el).boxShadow !== 'none' && !el.closest('.janela')) {
      if (!el.matches('.aba, .menu, .menu *')) out.push(`sombra fora da janela: ${el.className}`);
    }
    return out;
  });
  erros.push(...errosJanela);
  if (erros.length) problemas.push(`${nome}-${largura}: ${[...new Set(erros)].join('; ')}`);
  if (!fim) await pagina.evaluate(() => window.scrollTo(0, 0));
  // página inteira: a janela cresce até a altura do documento, para o rodapé fixo ficar no fim, como na rolagem até o fim
  if (cheia) {
    const h = await pagina.evaluate(() => document.documentElement.scrollHeight);
    await pagina.setViewportSize({ width: largura, height: Math.max(h, altura ?? 844) });
  }
  const arq = `${saida ?? nome}-${largura}.png`;
  await pagina.screenshot({ path: join(AQUI, arq) });
  await pagina.close();
  if (conf?.cobre) problemas.push(`${arq}: o rodapé cobre a última linha`);
  return arq;
}

const ids = Object.keys(T);
for (const id of ids) {
  for (const estado of ['antes', 'depois']) {
    await foto(`${id}-${estado}`, 1366);
    await foto(`${id}-${estado}`, 390, { cheia: true });
  }
  if (T[id].janela) {
    await foto(`${id}-janela`, 1366);
    await foto(`${id}-janela`, 390);
  }
  if (T[id].janelaLaranja) await foto(`${id}-janela-aba-laranja`, 1366);
}
await foto('clientes-menu-pagina-aberto', 1366);
await foto('clientes-menu-pagina-aberto', 390, { fim: true });
await foto('transportadoras-inativar', 1366);
await foto('transportadoras-inativar', 390);
await foto('tabelas-preco-menu-linha-aberto', 1366);
await foto('tabelas-preco-menu-linha-aberto', 390);
await foto('transportadoras-depois', 390, { fim: true, saida: 'transportadoras-rodape-fim' });
for (const n of ['transportadoras-janela-obrigatorio', 'transportadoras-janela-foco', 'transportadoras-salva']) {
  await foto(n, 1366);
  await foto(n, 390);
}

/* ---------- folha "antes e depois" por tela ---------- */
for (const id of ids) {
  const t = T[id];
  const img = (a, w) => `<figure style="margin:0"><figcaption style="font:600 13px system-ui;color:#4A5562;margin-bottom:4px">${a.includes('antes') ? 'Antes' : 'Depois'} · ${a.endsWith('1366.png') ? '1366 px' : '390 px'}</figcaption><img src="${a}" style="width:${w}px;border:1px solid #DFE2E6;display:block"></figure>`;
  const extra = t.janela ? `<div style="display:flex;gap:16px;align-items:flex-start">${img(`${id}-janela-1366.png`, 683).replace('Depois', 'Depois, com a janela')}${img(`${id}-janela-390.png`, 260).replace('Depois', 'Depois, com a janela')}</div>` : '';
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${t.nome}</title></head><body style="margin:0;padding:20px;background:#F8F6F1;font-family:system-ui;color:#16202A;width:1440px">
<h1 style="font-size:20px;margin:0 0 12px">${t.nome} — antes e depois (T-0213)</h1>
<div style="display:flex;gap:16px;align-items:flex-start">${img(`${id}-antes-1366.png`, 683)}${img(`${id}-depois-1366.png`, 683)}</div>
<div style="display:flex;gap:16px;align-items:flex-start;margin-top:16px">${img(`${id}-antes-390.png`, 260)}${img(`${id}-depois-390.png`, 260)}</div>
${extra ? `<div style="margin-top:16px">${extra}</div>` : ''}</body></html>`;
  writeFileSync(join(AQUI, `folha-${id}.html`), html);
  const p = await navegador.newPage({ viewport: { width: 1480, height: 900 }, deviceScaleFactor: 1 });
  await p.goto(pathToFileURL(join(AQUI, `folha-${id}.html`)).href);
  await p.waitForLoadState('load');
  await p.screenshot({ path: join(AQUI, `folha-${id}.png`), fullPage: true });
  await p.close();
}
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${ids.length} telas, ${arquivos.length} HTML`);
