// Simulação T-0224 (paridade com o ERP, itens 4, 5, 6, 9 e 11, com a regra ENXUTO E CONFORTÁVEL; spec: README.md desta pasta).
// Uso: node docs/design/simulacoes/T-0224/gerar.mjs → grava os HTML e os PNG (1366×768 e 390×844, escala 2, página inteira) nesta pasta.
// Falha se, a 390 px, a página passar da borda direita (só a tabela rola de lado) ou se um alvo de toque visível tiver menos de 44 px.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
/* Chromium em português: o campo de data mostra dd/mm/aaaa, como no navegador do cliente. */
const abrirNavegador = () => require('playwright').chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });

const AQUI = dirname(fileURLToPath(import.meta.url));
const LOGO = '../../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-azul-noite.svg';

/* ---------- ícones ---------- */
const svgDesce = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const svgLado = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const svgSino = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
const svgBusca = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A5562" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const svgMais = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

/* ---------- peças do kit ---------- */
const selo = (tom, t) => `<span class="selo s-${tom}">${t}</span>`;
const TRACO = '<span class="traco">—</span>';
const link = (t) => `<button class="link-linha">${t}</button>`;
const acoesBtn = () => `<button class="btn sec btn-acoes">Ações ${svgDesce}</button>`;
const mais = (rot) => `<button class="mais" aria-label="${rot}">${svgMais}</button>`;
const sel = (rot, valor, largo = false) => `<label class="rot${largo ? ' largo' : ''}">${rot}<span class="campo sel">${valor}</span></label>`;
/* ENXUTO E CONFORTÁVEL: a lupa e o texto de exemplo dispensam o rótulo visível (fica para o leitor de tela). */
const busca = (rot) => `<label class="rot rot-busca"><span class="sr">${rot}</span><span class="campo busca">${svgBusca}Nome ou código</span></label>`;
const data = (rot, valor) => `<label class="rot data">${rot}<input class="campo" type="date" value="${valor}"></label>`;
/* ENXUTO E CONFORTÁVEL: os filtros sobem para a linha do título (ou das abas), sem faixa meio vazia; quebram para baixo se não couberem. */
const abas = (itens, ativa, filtros = '') => `<div class="abas-linha"><div class="abas" role="tablist">${itens.map((a, i) => `<span class="aba${i === ativa ? ' ativa' : ''}" role="tab" aria-selected="${i === ativa}">${a}</span>`).join('')}</div>${filtros ? `<div class="filtros">${filtros}</div>` : ''}</div>`;
const cab = (titulo, filtros = '') => `<div class="cab"><h1>${titulo}</h1>${filtros ? `<div class="filtros">${filtros}</div>` : ''}</div>`;
const painel = (titulo, corpo) => `<section class="painel">${titulo ? `<h2>${titulo}</h2>` : ''}${corpo}</section>`;
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace('-', '−');
const mono = (t) => `<span class="mono">${t}</span>`;
const forte = (t) => `<span class="forte">${t}</span>`;

/**
 * Tabela com colunas fixas. cols: [{ t, n (número), q (quebra), fe (presa à esquerda; com soLargo, só a partir de 768 px), fd (presa à direita a partir de 768 px) }].
 * linhas: [{ c: [células], p (ação principal), x (extra), m (menu "⋯" a 390 px), esm (esmaecida) }]. Com `cadastro`, as ações
 * do padrão T-0213 (Editar + Ações ▾) a partir de 768 px e o "⋯" preso à direita a 390 px.
 */
function tabela(cols, linhas, { cadastro = false, rotulo = '', densa = false, sombras = false } = {}) {
  const cls = (c) => [c.n ? 'n' : '', c.q ? 'q' : '', c.fe ? 'fe' : '', c.soLargo ? 'so-largo' : '', c.fd ? 'fd' : '', c.nome ? 'nome' : '', c.sd ? 'so-desk' : ''].filter(Boolean).join(' ');
  const th = cols.map((c) => `<th class="${cls(c)}" scope="col">${c.t}</th>`).join('');
  const tha = cadastro ? '<th class="acoes acao-p"><span style="position:absolute;left:-9999px">Ações</span></th><th class="acoes acao-x"></th><th class="acoes acao-m fdm"></th>' : '';
  const tb = linhas
    .map((l) => {
      const tds = l.c.map((v, i) => `<td class="${cls(cols[i])}">${v}</td>`).join('');
      const ac = cadastro ? `<td class="acoes acao-p">${l.p ?? ''}</td><td class="acoes acao-x">${l.x ?? ''}</td><td class="acoes acao-m fdm">${l.m ?? ''}</td>` : '';
      return `<tr${l.esm ? ' class="esmaecida"' : ''}>${tds}${ac}</tr>`;
    })
    .join('');
  const t = `<div class="rolagem${sombras ? ' sombras' : ''}"><table class="t${densa ? ' densa' : ''}"><caption style="position:absolute;left:-9999px">${rotulo}</caption><thead><tr>${th}${tha}</tr></thead><tbody>${tb}</tbody></table></div>`;
  return sombras ? `<div class="moldura-rolagem">${t}</div>` : t;
}

/* Prende as colunas: `fe` sempre à esquerda; `fd` à direita a partir de 768 px; `fdm` à direita só abaixo de 768 px. */
/* Com `sombras` (Pedidos, S2 aprovado com rolagem): as `fe` ficam presas mesmo sem ser vizinhas (Cliente encosta em Número ao rolar),
   a sombra fica na borda direita da área presa quando a tabela foi rolada e na borda direita da tabela enquanto há colunas à direita. */
const SCRIPT_FIXAS = `(()=>{const movel=innerWidth<768;for(const t of document.querySelectorAll('table.t')){const r=t.parentElement;const so=r.classList.contains('sombras');r.classList.toggle('rola',r.scrollWidth>r.clientWidth);for(const tr of t.rows){const cs=[...tr.cells];let x=0,ult=null;for(const c of cs){if(!c.classList.contains('fe')){if(so)continue;break;}if(movel&&c.classList.contains('so-largo')){c.classList.remove('fx');c.style.left='';continue;}c.classList.add('fx');c.style.left=x+'px';x+=c.offsetWidth;ult=c;}if(ult&&!so)ult.classList.add('fx-borda');let y=0,pri=null;for(const c of cs.reverse()){const d=movel?c.classList.contains('fdm'):c.classList.contains('fd');if(!d){if(c.offsetWidth===0)continue;break;}c.classList.add('fx');c.style.right=y+'px';y+=c.offsetWidth;pri=c;}if(pri)pri.classList.add('fx-dir');}if(so){const sombra=()=>{const L=r.getBoundingClientRect().left;r.classList.toggle('rolada',r.scrollLeft>0);r.parentElement.classList.toggle('mais-dir',r.scrollLeft+r.clientWidth<r.scrollWidth-1);for(const tr of t.rows){let b=null;for(const c of tr.cells){if(!c.classList.contains('fx'))continue;c.classList.remove('fx-borda');if(Math.abs(c.getBoundingClientRect().left-L-parseFloat(c.style.left))<1)b=c;}if(b)b.classList.add('fx-borda');}};r.addEventListener('scroll',sombra);r.__sombra=sombra;sombra();}}})();`;

/* ---------- menu do BKO (T-0214) ---------- */
const OPERACAO = {
  Análise: ['Indicadores', 'Metas', 'Painel da equipe', 'Ranking', 'Trajeto do dia'],
  Cadastros: ['Carteira', 'Clientes', 'Coordenadas sugeridas', 'Filiais', 'Formas de pagamento e prazos', 'Transportadoras'],
  Comunicação: ['Alertas', 'Recados'],
  Operação: ['Aprovações', 'Pedidos', 'Rotas', 'Visitas'],
  Pesquisa: ['Pesquisas'],
  Produtos: ['Catálogo', 'Fotos em lote', 'Marcas concorrentes', 'Preço e custo', 'Tabelas de preço'],
  Trade: ['Cadastros', 'Indicadores'],
  Treinamento: ['Trilhas'],
};
const ADMIN = {
  Empresa: ['Dados cadastrais', 'Licenças', 'Integração'],
  Parâmetros: ['Alertas', 'Calendário', 'Carteira', 'Clientes', 'De-para', 'Início', 'Metas e RV', 'Pedidos', 'Perfis de acesso', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento', 'Visitas'],
  Acesso: ['Usuários', 'Aparelhos', 'Auditoria'],
};
/* Item 6: no portal, o mesmo menu e, só para o time Macuxi, o grupo Plataforma depois de Acesso (itens em ordem alfabética, T-0223). */
const PLATAFORMA = { Plataforma: ['Comunicados', 'Diagnósticos', 'Empresas', 'Frases da carga'] };
const EMPRESA = 'Distribuidora Exemplo';

function documento({ grupo, item, corpo, rodape = '', portal = false, soPortal = false, sobre = '', usuarioAberto = false }) {
  /* Proposta A (decisão 9, RD-4019): Plataforma em cima, divisa e, abaixo, o menu do BKO sem mudança. Sino oculto no portal (D6.3). */
  const admin = soPortal ? { Empresa: ADMIN.Empresa } : ADMIN;
  const operacao = soPortal ? PLATAFORMA : OPERACAO;
  const bloco = (g, itens) => {
    const aberto = g === grupo;
    const lista = aberto ? itens.map((i) => `<div class="item${i === item ? ' atual' : ''}">${i}</div>`).join('') : '';
    return `<div class="grupo"><span>${g}</span>${aberto ? svgDesce : svgLado}</div>${lista}`;
  };
  const seletor = soPortal ? `<button class="seletor-empresa"><span class="t">${EMPRESA}</span>${svgDesce}</button>` : '';
  const topo = portal && !soPortal ? bloco('Plataforma', PLATAFORMA.Plataforma) + '<div class="divisa" role="separator"></div>' : '';
  const lateral = seletor + topo + Object.entries(operacao).map(([g, i]) => bloco(g, i)).join('') + '<div class="divisa" role="separator"></div>' + Object.entries(admin).map(([g, i]) => bloco(g, i)).join('');
  const chips = ({ ...PLATAFORMA, ...operacao, ...admin })[grupo].map((i) => `<span class="chip${i === item ? ' atual' : ''}">${i}</span>`).join('');
  const quem = portal ? ['LM', 'Lucas Moura', 'Time Macuxi'] : ['AS', 'Ana Souza', 'Administrador'];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${item}</title><link rel="stylesheet" href="t0224.css"></head>
<body class="${rodape ? 'com-rodape' : ''}">
<header class="cabecalho"><img src="${LOGO}" alt="Macuxi Força de Vendas"><div class="quando"><div class="data"><span class="longa">Segunda, 30 de novembro de 2026 - 20:10</span><span class="curta">Seg., 30 nov. 2026 - 20:10</span></div><div class="trilha">${grupo} › <b>${item}</b></div></div>
${portal ? '' : `<button class="sino" aria-label="Notificações">${svgSino}</button>`}
<div class="usuario${usuarioAberto ? ' aberto' : ''}"><span class="avatar">${quem[0]}</span><span class="quem"><b>${quem[1]}</b>${soPortal ? '' : `${EMPRESA}<br>`}${quem[2]}</span>${svgDesce}</div></header>
<div class="shell">
<nav class="lateral" aria-label="Menu">${lateral}</nav>
<nav class="topo-movel" aria-label="Menu">${seletor}<span class="gsel">${grupo} ${svgDesce}</span>${chips}</nav>
<main>${corpo}</main>
</div>${rodape ? `<footer class="rodape-fixo" aria-label="Ações da página">${rodape}</footer>` : ''}${sobre}
<script>${SCRIPT_FIXAS}</script></body></html>`;
}
const novo = '<button class="btn pri">+ Novo</button>';
const acoesPagina = `<button class="btn sec">Ações ${svgDesce}</button>`;
const linhaCadastro = (c, o = {}) => ({ c, p: link('Editar'), x: o.x ?? acoesBtn(), m: mais('Ações da linha'), esm: o.esm });

const telas = {};

/* ---------- item 4: Produtos › Tabelas de preço, aba Preço da UN (Código antes de Produto) ---------- */
const PRECOS = [
  ['000142', 'Arroz Tio João tipo 1 5 kg', 2790, '01/11/2026', ''],
  ['000188', 'Feijão carioca Kicaldo 1 kg', 879, '01/11/2026', ''],
  ['000203', 'Açúcar cristal União 1 kg', 529, '01/11/2026', ''],
  ['000215', 'Óleo de soja Liza 900 ml', 749, '01/11/2026', '31/12/2026'],
  ['000231', 'Café Três Corações tradicional 500 g', 1890, '15/11/2026', ''],
  ['000247', 'Leite em pó Ninho integral 400 g', 2249, '01/11/2026', ''],
  ['000260', 'Macarrão espaguete Renata 500 g', 459, '01/11/2026', ''],
  ['000274', 'Farinha de mandioca Yoki 1 kg', 899, '01/11/2026', ''],
];
telas['item4-tabelas-preco'] = documento({
  grupo: 'Produtos',
  item: 'Tabelas de preço',
  corpo:
    cab('Tabelas de preço') +
    abas(['Tabelas', 'Preço da UN <span class="cont">8</span>', 'Escalonada'], 1, `${busca('Buscar produto')}${sel('Tabela', 'Varejo Boa Vista', true)}${sel('Filial', 'Boa Vista (padrão)', true)}`) +
    painel('', tabela([{ t: 'Código', fe: 1 }, { t: 'Produto', fe: 1, q: 1 }, { t: 'Preço', n: 1 }, { t: 'Início' }, { t: 'Fim' }], PRECOS.map((p) => ({ c: [mono(p[0]), p[1], brl(p[2]), p[3], p[4] || TRACO] })), { rotulo: 'Preço da unidade por tabela' })),
  rodape: acoesPagina,
});

/* ---------- item 4: Parâmetros › De-para (Código e Descrição em colunas próprias) ---------- */
const DEPARA = [
  ['28D', '28 dias', 'Condição de pagamento', '005', true],
  ['28-42', '28/42 dias', 'Condição de pagamento', '011', true],
  ['AVISTA', 'À vista', 'Condição de pagamento', '001', true],
  ['BV01', 'Depósito Boa Vista', 'Depósito', '01', true],
  ['RN01', 'Depósito Rorainópolis', 'Depósito', '04', false],
  ['MERC', 'Mercearia', 'Canal do cliente', 'C3', true],
  ['SUPER', 'Supermercado', 'Canal do cliente', 'C1', true],
];
telas['item4-de-para'] = documento({
  grupo: 'Parâmetros',
  item: 'De-para',
  corpo:
    cab('De-para', `${busca('Buscar')}${sel('Entidade', 'Todas')}`) +
    painel(
      '',
      tabela(
        [{ t: 'Código no Macuxi', fe: 1 }, { t: 'Descrição', fe: 1, q: 1 }, { t: 'Entidade' }, { t: 'Código no ERP' }, { t: 'Situação' }],
        DEPARA.map((d) => linhaCadastro([mono(d[0]), d[1], d[2], mono(d[3]), d[4] ? '' : selo('neutral', 'Inativo')], { esm: !d[4] })),
        { cadastro: true, rotulo: 'De-para de códigos' },
      ),
    ),
  rodape: novo,
});

/* ---------- item 4: Acesso › Usuários (Código no ERP | Nome; carteira em coluna própria) ---------- */
const USUARIOS = [
  ['0007', 'Helena Castro', 'Gerente', '—', 'Boa Vista', null, true],
  ['0031', 'Rafael Prado', 'Supervisor', 'Helena Castro', 'Boa Vista', null, true],
  ['0142', 'Carlos Lima', 'Vendedor', 'Rafael Prado', 'Boa Vista', 212, true],
  ['0188', 'Júlia Nunes', 'Vendedor', 'Rafael Prado', 'Boa Vista', 187, true],
  ['0203', 'Otávio Reis', 'Vendedor', 'Rafael Prado', 'Rorainópolis', 96, false],
  ['0215', 'Diego Alves', 'Vendedor', 'Helena Castro', 'Rorainópolis', 141, true],
  ['—', 'Marta Ribeiro', 'Promotor', 'Rafael Prado', 'Boa Vista', 38, true],
  ['—', 'Ana Souza', 'Administrador', '—', 'Boa Vista', null, true],
  ['—', 'Paula Dias', 'Administrativo', 'Helena Castro', 'Boa Vista', null, true],
];
const usuariosCorpo =
  cab('Usuários', `${busca('Buscar')}${sel('Perfil', 'Todos')}${sel('Acesso', 'Todos')}${sel('Situação', 'Ativos')}`) +
  painel(
    '',
    tabela(
      [{ t: 'Código no ERP', fe: 1 }, { t: 'Nome', fe: 1, q: 1 }, { t: 'Perfil' }, { t: 'Superior imediato' }, { t: 'Filial' }, { t: 'Clientes na carteira', n: 1 }, { t: 'Acesso' }],
      USUARIOS.map((u) =>
        linhaCadastro([u[0] === '—' ? TRACO : mono(u[0]), u[1], u[2], u[3] === '—' ? TRACO : u[3], u[4], u[5] === null ? TRACO : u[5].toLocaleString('pt-BR'), u[6] ? '' : selo('neutral', 'Sem acesso')]),
      ),
      { cadastro: true, rotulo: 'Usuários' },
    ),
  );
telas['item4-usuarios'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: novo });

/* ---------- item 4: Trade › Cadastros, aba Mix de ruptura (Código | Produto no lugar do id) ---------- */
const MIX = [
  ['000142', 'Arroz Tio João tipo 1 5 kg', 'Mercearia seca', 'Todas as lojas', '01/11/2026', '', '28/11/2026 09:32'],
  ['000188', 'Feijão carioca Kicaldo 1 kg', 'Mercearia seca', 'Todas as lojas', '01/11/2026', '', '28/11/2026 09:32'],
  ['000231', 'Café Três Corações tradicional 500 g', 'Matinais', 'Canal Supermercado', '01/11/2026', '31/12/2026', '21/11/2026 16:05'],
  ['000247', 'Leite em pó Ninho integral 400 g', 'Matinais', 'Supermercado Caimbé', '15/11/2026', '', '15/11/2026 10:12'],
  ['000215', 'Óleo de soja Liza 900 ml', 'Mercearia seca', 'Todas as lojas', '01/11/2026', '', '03/11/2026 08:00'],
];
telas['item4-trade-mix'] = documento({
  grupo: 'Trade',
  item: 'Cadastros',
  corpo:
    cab('Cadastros de trade') +
    abas(['Checklists de visita', 'Categorias', 'Metas de share', 'Mix de ruptura', 'Produtos do concorrente'], 3, busca('Buscar')) +
    painel('', tabela([{ t: 'Código', fe: 1 }, { t: 'Produto', fe: 1, q: 1 }, { t: 'Categoria' }, { t: 'Vale para', q: 1 }, { t: 'Início' }, { t: 'Fim' }, { t: 'Atualizado em' }], MIX.map((m) => linhaCadastro([mono(m[0]), m[1], m[2], m[3], m[4], m[5] || TRACO, m[6]])), { cadastro: true, rotulo: 'Mix de ruptura' })),
  rodape: acoesPagina + novo,
});

/* ---------- item 5: Empresa › Integração, situação por cadastro (6 colunas) ---------- */
const reprocessar = '<button class="btn sec peq">Reprocessar</button>';
const SITUACAO = [
  // cadastro, tom, situação, último envio, falha, ação sugerida
  ['Títulos', 'danger', 'Com falha', '30/11/2026 15:40', '12 linhas com cliente que não existe', 'Enviar os clientes e reprocessar'],
  ['Preços', 'danger', 'Com falha', '30/11/2026 15:41', 'O envio parou na metade', reprocessar],
  ['Endereços de clientes', 'danger', 'Com falha', '29/11/2026 23:10', '3 linhas com cidade sem código IBGE', 'Corrigir a cidade no ERP'],
  ['Notas fiscais', 'pending', 'Recebendo', '30/11/2026 15:52', TRACO, TRACO],
  ['Clientes', 'success', 'Em dia', '30/11/2026 15:40', TRACO, TRACO],
  ['Estoque', 'success', 'Em dia', '30/11/2026 15:52', TRACO, TRACO],
  ['Filiais', 'success', 'Em dia', '30/11/2026 06:00', TRACO, TRACO],
  ['Formas de pagamento', 'success', 'Em dia', '30/11/2026 06:00', TRACO, TRACO],
  ['Produtos', 'success', 'Em dia', '30/11/2026 15:40', TRACO, TRACO],
  ['Vendedores', 'success', 'Em dia', '30/11/2026 06:00', TRACO, TRACO],
];
telas['item5-integracao'] = documento({
  grupo: 'Empresa',
  item: 'Integração',
  corpo:
    cab('Integração') +
    painel(
      'Situação por cadastro',
      tabela(
        [{ t: 'Cadastro', fe: 1, nome: 1 }, { t: 'Situação' }, { t: 'Último envio' }, { t: 'Falha', q: 1 }, { t: 'Ação sugerida', q: 1 }, { t: 'Log' }],
        SITUACAO.map((s) => ({ c: [s[0], selo(s[1], s[2]), s[3], s[4], s[5], `<button class="link-linha" aria-label="Ver log de ${s[0]}">Ver</button>`] })),
        { rotulo: 'Situação por cadastro' },
      ),
    ),
});

/* ---------- item 6: portal /config com o menu e o cabeçalho do BKO ---------- */
const EMPRESAS = [
  ['AM4821', 'Distribuidora Exemplo', 'Profissional', 25, ''],
  ['RR1093', 'Comercial Norte Peças', 'Essencial', 10, ''],
  ['AC2210', 'Atacado Rio Branco', 'Profissional', 40, 'Em implantação'],
  ['AM5530', 'Mercantil Solimões', 'Essencial', 8, 'Suspensa'],
];
const empresasCorpo =
  cab('Empresas', `${busca('Buscar')}${sel('Situação', 'Todas')}`) +
  painel(
    '',
    tabela(
      [{ t: 'Código', fe: 1 }, { t: 'Empresa', fe: 1, q: 1 }, { t: 'Plano' }, { t: 'Licenças', n: 1 }, { t: 'Situação' }],
      EMPRESAS.map((e) => ({ c: [mono(e[0]), e[1], e[2], e[3], e[4] ? selo(e[4] === 'Suspensa' ? 'danger' : 'warning', e[4]) : ''], p: link('Abrir'), x: e[4] === 'Suspensa' ? link('Reativar') : acoesBtn(), m: mais('Ações da linha') })),
      { cadastro: true, rotulo: 'Empresas' },
    ),
  );
telas['item6-portal-empresas'] = documento({ grupo: 'Plataforma', item: 'Empresas', corpo: empresasCorpo, rodape: novo, portal: true });
/* Trocar a empresa: no menu do usuário (o cabeçalho do BKO já mostra a empresa nele); sem seletor no menu lateral. */
/* Alternativa do desenho do engenheiro (docs/desenho/T-0224.md, D6.2 a D6.4): mesma moldura, menu só com Plataforma e Empresa,
   seletor de empresa no topo do menu lateral, sem sino. */
telas['item6-portal-alternativa'] = documento({ grupo: 'Plataforma', item: 'Empresas', corpo: empresasCorpo, rodape: novo, portal: true, soPortal: true });
const menuUsuario = `<div class="menu-usuario" role="menu"><div class="emp">Empresa<b>${EMPRESA}</b></div><div class="titulo">Trocar empresa</div>${EMPRESAS.slice(1, 4)
  .map((e) => `<div class="mi lista" role="menuitem">${e[1]}<small class="mono">${e[0]}</small></div>`)
  .join('')}<div class="div"></div><div class="mi" role="menuitem">Trocar senha</div><div class="mi" role="menuitem">Sair</div></div>`;
telas['item6-portal-trocar-empresa'] = documento({ grupo: 'Plataforma', item: 'Empresas', corpo: empresasCorpo, rodape: novo, portal: true, sobre: menuUsuario, usuarioAberto: true });

/* ---------- item 9: Operação › Pedidos (18 colunas; regra D9.2 do desenho: Vlr. tabela + Financ. − Desc. + Acrésc. = Total) ---------- */
const PEDIDOS = [
  // filial, nº, data, cód. cliente, cliente, cód. vendedor, vendedor, vlr. tabela (cheia), % do prazo (bp), desc. R$, acrésc. R$, condição, [tom, situação], pendente
  ['0001', '10482', '30/11/2026', '004512', 'Mercadinho Bom Preço', '0142', 'Carlos Lima', 184590, 200, 9414, 0, '28 dias', ['pending', 'Aguardando aprovação'], true],
  ['0001', '10481', '30/11/2026', '004833', 'Supermercado Caimbé', '0188', 'Júlia Nunes', 412300, 300, 8493, 0, '28/42 dias', ['success', 'Enviado ao ERP']],
  ['0002', '10480', '30/11/2026', '005120', 'Atacadão do Lavrado', '0215', 'Diego Alves', 968000, 450, 50578, 0, '28/42/56 dias', ['success', 'Integrado']],
  ['0001', '10479', '29/11/2026', '004701', 'Comercial Pricumã', '0142', 'Carlos Lima', 73480, -150, 0, 0, 'À vista', ['success', 'Faturado']],
  ['0001', '10478', '29/11/2026', '004930', 'Padaria Monte Roraima', '0188', 'Júlia Nunes', 25670, 0, 0, 770, '7 dias', ['success', 'Faturado']],
  ['0002', '10477', '29/11/2026', '005214', 'Mercearia São Vicente', '0203', 'Otávio Reis', 51200, 200, 5222, 0, '28 dias', ['danger', 'Rejeitado']],
  ['0001', '10476', '28/11/2026', '004588', 'Mercado Nova Cidade', '0142', 'Carlos Lima', 132900, 200, 6778, 1000, '28 dias', ['pending', 'Aguardando aprovação'], true],
  ['0001', '10475', '28/11/2026', '004610', 'Mercantil Paricarana', '0188', 'Júlia Nunes', 298740, 300, 0, 0, '28/42 dias', ['success', 'Faturado']],
];
/* Centavos inteiros e meia para cima (D9.2). Financ. R$ = tabela ajustada pelo % do prazo − tabela cheia; % de Desc. e Acrésc. sobre a tabela ajustada. */
const meiaCima = (num, den) => Math.sign(num) * Math.floor((2 * Math.abs(num) + den) / (2 * den));
const num2 = (c) => (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const comSinal = (c) => (c > 0 ? '+' : c < 0 ? '−' : '') + num2(c);
const pctSobre = (valor, base) => (base === 0 ? 0 : meiaCima(valor * 10000, base));
const composicao = (p) => {
  const tabela = p[7];
  const financ = meiaCima(tabela * p[8], 10000);
  const ajustada = tabela + financ;
  const total = tabela + financ - p[9] + p[10];
  return { tabela, financ, financPct: p[8], desc: p[9], descPct: pctSobre(p[9], ajustada), acresc: p[10], acrescPct: pctSobre(p[10], ajustada), total };
};
for (const p of PEDIDOS) {
  const k = composicao(p);
  if (k.tabela + k.financ - k.desc + k.acresc !== k.total) throw new Error(`pedido ${p[1]} não fecha`);
}
const pedidosCorpo =
  cab('Pedidos', `<div class="duas-datas">${data('De', '2026-11-28')}${data('Até', '2026-11-30')}</div>${sel('Filial', 'Todas')}${sel('Vendedor', 'Todos')}${sel('Situação', 'Todas')}${busca('Buscar')}`) +
  painel(
    '',
    tabela(
      [
        { t: 'Filial', fe: 1 },
        { t: 'Número', fe: 1 },
        { t: 'Data' },
        { t: 'Cód. cliente' },
        { t: 'Cliente', q: 1, fe: 1 },
        { t: 'Cód. vendedor' },
        { t: 'Vendedor', q: 1 },
        { t: 'Vlr. tabela', n: 1 },
        { t: 'Financ. %', n: 1 },
        { t: 'Financ. R$', n: 1 },
        { t: 'Desc. %', n: 1 },
        { t: 'Desc. R$', n: 1 },
        { t: 'Acrésc. %', n: 1 },
        { t: 'Acrésc. R$', n: 1 },
        { t: 'Total', n: 1 },
        { t: 'Condição', q: 1 },
        { t: 'Situação' },
        { t: '<span style="position:absolute;left:-9999px">Ações</span>' },
      ],
      PEDIDOS.map((p) => {
        const k = composicao(p);
        return {
          c: [mono(p[0]), p[1], p[2], mono(p[3]), p[4], mono(p[5]), p[6], brl(k.tabela), comSinal(k.financPct), comSinal(k.financ), num2(k.descPct), num2(k.desc), num2(k.acrescPct), num2(k.acresc), forte(brl(k.total)), p[11], selo(p[12][0], p[12][1]), p[13] ? mais(`Ações do pedido ${p[1]}`) : ''],
        };
      }),
      { rotulo: 'Pedidos', densa: true, sombras: true },
    ),
  );
telas['item9-pedidos'] = documento({ grupo: 'Operação', item: 'Pedidos', corpo: pedidosCorpo, rodape: '<button class="btn sec">Exportar CSV</button>' });

/* ---------- item 11: Empresa › Integração do portal (/config/empresa/integracao) e do BKO (/empresa/integracao), antes e depois ---------- */
/* Antes: a `AbaIntegracao` da v1.0.45 (apps/web/components/portal/aba-integracao.tsx), redesenhada a partir do código. Depois: ENXUTO E CONFORTÁVEL. */
const svgBaixar = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>';
const BASES = ['Vendedores do ERP', 'Árvore do catálogo', 'Formas de pagamento', 'Prazos de pagamento', 'Filiais', 'Produtos', 'Unidades', 'Tabelas de preço', 'Tabela escalonada', 'Estoque', 'Clientes', 'Endereços', 'Transportadoras', 'Rotas e carteira', 'Títulos', 'Notas e histórico'];
const caixa = (t, marcada = true) => `<label class="caixa"><input type="checkbox"${marcada ? ' checked' : ''}>${t}</label>`;
const campoTexto = (rot, valor, exemplo = '', cls = '') => `<label class="rot ${cls}">${rot}<input class="campo texto" ${valor ? `value="${valor}"` : `placeholder="${exemplo}"`}></label>`;
const passo = (n, t) => `<span class="passo"><span class="n" aria-hidden="true">${n}</span>${t}</span>`;
const idLink = (t) => `<button class="link-linha mono">${t}</button>`;
/* conector: id, tipo, [tom, situação], versão, último sinal, lotes, linhas, pedidos, chave, ativo */
const CONECTORES = [
  ['erp', 'Conector', ['success', 'Em dia'], '3.4.2', '30/11/2026 15:52', 2, 380, 'Sim', 'mcx_7Hk2', true],
  ['erp-api', 'API', ['success', 'Ativo'], null, null, null, null, 'Não', 'mcx_Q9vd', true],
  ['planilha', 'Arquivo', ['neutral', 'Desativado'], null, '12/11/2026 08:00', null, null, 'Não', null, false],
];
const ou = (v, f = (x) => x) => (v === null ? TRACO : f(v));
const integracaoAntes =
  cab('Integração') +
  `<div class="i11-antes"><div class="topo">${painel(
    'Conectores',
    tabela(
      [{ t: 'Identificador' }, { t: 'Situação' }, { t: 'Versão', sd: 1 }, { t: 'Último sinal', n: 1, sd: 1 }, { t: 'Fila', n: 1, sd: 1 }, { t: 'Pedidos', sd: 1 }, { t: '<span class="sr">Ações</span>' }],
      CONECTORES.filter((c) => c[1] !== 'API').map((c) => ({ c: [idLink(c[0]), selo(c[2][0], c[2][1]), ou(c[3]), ou(c[4]), c[5] === null ? TRACO : `${c[5]} lotes · ${c[6]} linhas`, c[7], c[1] === 'Arquivo' ? '' : mais('Ações')], esm: !c[9] })),
      { rotulo: 'Conectores' },
    ),
  )}</div>
  <div class="lados"><section class="lado"><h2 class="h2g">Integração via Conector</h2>
  ${painel(passo(1, 'Baixar o Conector'), `<div><button class="link-linha">${svgBaixar} Gerar o link do Conector</button></div>`)}
  ${painel(passo(2, 'Gerar a credencial'), `<div class="grade2">${campoTexto('Identificador', 'erp')}${campoTexto('Nome', 'Conector do ERP')}</div>${caixa('Envia os pedidos aprovados ao ERP')}<div><button class="btn pri">Gerar credencial</button></div>`)}
  ${painel(passo(3, 'Instalar o Conector'), '<ol class="passos-antes"><li>Instale o Conector no servidor do ERP.</li><li>Cole o identificador e a chave na configuração.</li><li>Inicie o serviço.</li></ol>')}
  </section><section class="lado"><h2 class="h2g">Integração via API</h2>
  ${painel('Gerar a credencial', `<div class="grade2">${campoTexto('Identificador', '', 'ex.: erp-api')}${campoTexto('Nome', '', 'ex.: ERP do cliente')}</div><fieldset class="bases antes"><legend>Bases</legend>${BASES.map((b) => caixa(b)).join('')}</fieldset>${caixa('Envia os pedidos aprovados ao ERP', false)}<div><button class="btn sec">Gerar credencial</button></div>`)}
  ${painel('Guia', '<div class="linha-botoes"><button class="btn sec">Baixar o guia (PDF)</button><button class="link-linha">Documentação (OpenAPI 3.1)</button></div>')}
  ${painel('Credenciais', tabela([{ t: 'Identificador' }, { t: 'Situação' }, { t: 'Pedidos' }, { t: '<span class="sr">Ações</span>' }], CONECTORES.filter((c) => c[1] === 'API').map((c) => ({ c: [idLink(c[0]), selo(c[2][0], c[2][1]), c[7], mais('Ações')] })), { rotulo: 'Credenciais' }))}
  </section></div></div>`;
/* Depois: 3 blocos da altura do conteúdo, um embaixo do outro. 1) "Chave da API e status": Conectores e credenciais de API numa
   tabela só (Tipo em coluna), Fila em 2 colunas, Chave pelo prefixo; o identificador abre o painel da credencial (Copiar chave,
   Gerar nova chave, Desativar), o "⋯" fica com Bases e Reativar. 2) "Nova credencial": um formulário só, com o Tipo. 3) "Conector
   e guia": passos numa linha e os 3 downloads numa barra só. */
const chaveStatus = painel(
  'Chave da API e status',
  tabela(
    [{ t: 'Identificador', fe: 1 }, { t: 'Tipo' }, { t: 'Situação' }, { t: 'Versão' }, { t: 'Último sinal' }, { t: 'Lotes na fila', n: 1 }, { t: 'Linhas na fila', n: 1 }, { t: 'Pedidos' }, { t: 'Chave' }, { t: '<span class="sr">Ações</span>' }],
    CONECTORES.map((c) => ({ c: [idLink(c[0]), c[1], selo(c[2][0], c[2][1]), ou(c[3]), ou(c[4]), ou(c[5]), ou(c[6], (x) => x.toLocaleString('pt-BR')), c[7], ou(c[8], (x) => mono(`${x}••••`)), c[1] === 'Arquivo' ? '' : mais(`Ações de ${c[0]}`)], esm: !c[9] })),
    { rotulo: 'Chave da API e status' },
  ),
);
const novaCredencial = painel(
  'Nova credencial',
  `<div class="form-linha"><div class="rot">Tipo<div class="segmentado" role="radiogroup" aria-label="Tipo"><span role="radio" aria-checked="false">Conector</span><span role="radio" aria-checked="true" class="ativo">API</span></div></div>${campoTexto('Identificador', '', 'ex.: erp-api', 'curto')}${campoTexto('Nome', '', 'ex.: ERP do cliente', 'medio')}</div>
  <fieldset class="bases"><legend>Bases</legend>${BASES.map((b) => caixa(b)).join('')}</fieldset>
  <div class="barra-bloco">${caixa('Envia os pedidos aprovados ao ERP', false)}<button class="btn pri">Gerar credencial</button></div>`,
);
const conectorGuia = painel(
  'Conector e guia',
  `<div class="conector-guia"><ol class="passos"><li>Instale o Conector no servidor do ERP.</li><li>Cole o identificador e a chave na configuração.</li><li>Inicie o serviço.</li></ol><div class="linha-botoes"><button class="btn sec">${svgBaixar} Gerar o link do Conector</button><button class="btn sec">Guia (PDF)</button><button class="btn sec">OpenAPI 3.1</button></div></div>`,
);
const integracaoDepois = cab('Integração') + chaveStatus + novaCredencial + conectorGuia;
telas['item11-integracao-portal-antes'] = documento({ grupo: 'Empresa', item: 'Integração', corpo: integracaoAntes, portal: true });
telas['item11-integracao-portal-depois'] = documento({ grupo: 'Empresa', item: 'Integração', corpo: integracaoDepois, portal: true });
/* No BKO (Empresa › Integração, `/empresa/integracao`): os mesmos 3 blocos e, embaixo, a "Situação por cadastro" do item 5. */
telas['item11-integracao-bko-depois'] = documento({ grupo: 'Empresa', item: 'Integração', corpo: integracaoDepois + telas['item5-integracao'].match(/<section class="painel"><h2>Situação por cadastro[\s\S]*?<\/section>/)[0] });

/* ---------- gravação e capturas ---------- */
for (const [nome, html] of Object.entries(telas)) writeFileSync(join(AQUI, `${nome}.html`), html);
/* A 390 px, também a lista rolada de lado: as colunas presas ficam, o resto passa por baixo (Pedidos também a 1366). */
const ROLADAS = new Set(['item4-usuarios', 'item9-pedidos']);
const navegador = await abrirNavegador();
const problemas = [];
async function capturar(nome, largura, rolada = false) {
  const altura = largura < 700 ? 844 : 768;
  const p = await navegador.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Manaus' });
  await p.goto(pathToFileURL(join(AQUI, `${nome}.html`)).href);
  await p.waitForLoadState('load');
  if (largura === 390 && !rolada) {
    const r = await p.evaluate(() => ({
      larg: document.documentElement.scrollWidth,
      baixos: [...document.querySelectorAll('button, .chip, .gsel, .campo, .aba, .menu-usuario .mi')]
        .filter((e) => e.getClientRects().length && !e.closest('.lateral'))
        .map((e) => [e.textContent.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)])
        .filter(([, h]) => h < 44),
    }));
    if (r.larg > 390) problemas.push(`${nome} @390: página com ${r.larg} px (rolagem lateral fora da tabela)`);
    if (r.baixos.length) problemas.push(`${nome} @390: alvo abaixo de 44 px: ${JSON.stringify(r.baixos)}`);
  }
  if (!(await p.$('.menu-usuario'))) {
    const h = await p.evaluate(() => document.documentElement.scrollHeight);
    await p.setViewportSize({ width: largura, height: Math.max(h, altura) });
    await p.evaluate(SCRIPT_FIXAS_RECALC);
  }
  // rola até a 2ª coluna solta encostar nas presas (a 1ª solta passa por baixo delas)
  if (rolada)
    await p.evaluate(() =>
      document.querySelectorAll('.rolagem').forEach((r) => {
        const ths = [...r.querySelectorAll('thead th')];
        const presa = ths.filter((t) => t.classList.contains('fx') && t.style.left !== '').pop();
        const alvo = ths.slice(ths.indexOf(presa) + 1).filter((t) => !t.classList.contains('fx'))[1];
        for (let i = 0; i < 4; i++) r.scrollLeft += alvo.getBoundingClientRect().left - presa.getBoundingClientRect().right;
        r.__sombra?.();
      }),
    );
  await p.screenshot({ path: join(AQUI, `${nome}${rolada ? '-rolada' : ''}-${largura}.png`), fullPage: true });
  await p.close();
}
const SCRIPT_FIXAS_RECALC = SCRIPT_FIXAS;
for (const nome of Object.keys(telas)) {
  for (const largura of [1366, 390]) await capturar(nome, largura);
  if (ROLADAS.has(nome)) await capturar(nome, 390, true);
  if (nome === 'item9-pedidos') await capturar(nome, 1366, true);
}
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${Object.keys(telas).length} telas`);
