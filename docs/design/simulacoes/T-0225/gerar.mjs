// Simulação T-0225 (BM2): menu do BKO e do portal no celular com o botão ☰ e a gaveta (spec: componentes.md §5.9 e README.md desta pasta).
// Uso: NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0225/gerar.mjs → grava os HTML e os PNG (390×844, escala 2, página inteira) nesta pasta.
// Falha se a página passar da borda direita ou se um alvo de toque visível tiver menos de 44 px.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const ATIVOS = '../../../marca/ativos/2026-11-12-v1';
const LOGO = `${ATIVOS}/macuxi-logo-negativo-azul-noite.svg`;
const SIMBOLO = `${ATIVOS}/macuxi-simbolo-negativo.svg`;

const svgDesce = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const svgLado = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const svgSino = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
const svgFecha = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const svgBusca = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

/* Menu S4 (docs/desenho/T-0224.md, item 12): Início no topo; grupos e itens em ordem alfabética pt-BR. */
const BKO = {
  Acesso: ['Aparelhos', 'Auditoria', 'Usuários'],
  Análise: ['Indicadores', 'Metas', 'Painel da equipe', 'Ranking', 'Trajeto do dia'],
  Cadastros: ['Carteira', 'Clientes', 'Coordenadas sugeridas', 'Filiais', 'Formas de pagamento e prazos', 'Transportadoras'],
  Comunicação: ['Alertas', 'Recados'],
  Empresa: ['Dados cadastrais', 'Integração', 'Licenças'],
  Operação: ['Aprovações', 'Pedidos', 'Rotas', 'Visitas'],
  Parâmetros: ['Alertas', 'Calendário', 'Carteira', 'Clientes', 'De-para', 'Início', 'Metas e RV', 'Pedidos', 'Perfis de acesso', 'Pesquisa', 'Produtos', 'Trade', 'Treinamento', 'Visitas'],
  Pesquisa: ['Pesquisas'],
  Produtos: ['Catálogo', 'Fotos em lote', 'Marcas concorrentes', 'Preço e custo', 'Tabelas de preço'],
  Trade: ['Cadastros', 'Indicadores'],
  Treinamento: ['Trilhas'],
};
const PORTAL = { Empresa: ['Dados cadastrais', 'Integração', 'Licenças'], Plataforma: ['Comunicados', 'Diagnósticos', 'Empresas', 'Frases da carga'] };
const EMPRESA = 'Distribuidora Exemplo';
const porNome = (a, b) => a.localeCompare(b, 'pt-BR');

/* Gaveta: um grupo aberto (o da tela atual), um item ativo só; o menu é o mesmo em toda rota. */
function gaveta(grupos, grupo, item, portal) {
  const blocos = Object.keys(grupos)
    .sort(porNome)
    .map((g) => {
      const aberto = g === grupo;
      const itens = aberto ? [...grupos[g]].sort(porNome).map((i) => `<a class="item" href="#"${i === item ? ' aria-current="page"' : ''}>${i}</a>`).join('') : '';
      return `<button class="grupo" aria-expanded="${aberto}"><span>${g}</span>${aberto ? svgDesce : svgLado}</button>${itens}`;
    })
    .join('');
  const empresa = portal
    ? `<button class="empresa seletor" aria-haspopup="listbox" aria-label="Empresa: ${EMPRESA}">${EMPRESA}${svgDesce}</button>`
    : `<div class="empresa">${EMPRESA}</div>`;
  return `<div class="veu"></div>
<aside class="gaveta" id="menu-gaveta" role="dialog" aria-modal="true" aria-label="Menu">
<div class="topo"><a href="#" aria-label="Início"><img class="logo" src="${LOGO}" alt="Macuxi Força de Vendas"></a><button class="icone-faixa fecha" aria-label="Fechar menu">${svgFecha}</button></div>
${empresa}
<nav class="lista" aria-label="Menu do backoffice"><a class="item inicio" href="#">Início</a>${blocos}</nav>
</aside>`;
}

/* Cabeçalho abaixo de 640 px (decisão 4 do README): A = logo inteiro e data sem o dia da semana (logo a 8 px do ☰, MC-2416);
   C = símbolo do logo com 16 px de cada lado (área de proteção, manual §2.3) e a data curta do MC-2410 ("Ter., 1 dez."). */
function documento({ titulo, grupo, item, corpo, rodape, portal, aberta, opcao = 'a' }) {
  const marca = opcao === 'c' ? `<img class="simbolo" src="${SIMBOLO}" alt="Macuxi Força de Vendas">` : `<img class="logo" src="${LOGO}" alt="Macuxi Força de Vendas">`;
  const dia = opcao === 'c' ? 'Ter., 1 dez.' : '1 dez.';
  const sino = portal ? '' : `<button class="icone-faixa" aria-label="Notificações">${svgSino}</button>`;
  const iniciais = portal ? 'LM' : 'AS';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titulo}</title><link rel="stylesheet" href="t0225.css"></head>
<body>
<header class="cabecalho${opcao === 'c' ? ' c' : ''}"><button class="icone-faixa abre-menu" aria-label="Abrir menu" aria-expanded="${aberta}" aria-controls="menu-gaveta"><span aria-hidden="true">☰</span></button>
<a href="#" aria-label="Início">${marca}</a>
<div class="quando"><div class="data"><span class="dia">${dia}</span><span> - 05:45</span></div><div class="trilha">${grupo}</div></div>
${sino}<button class="usuario" aria-label="Menu do usuário"><span class="avatar">${iniciais}</span></button></header>
<main>${corpo}</main>
<footer class="rodape-fixo" aria-label="Ações da página">${rodape}</footer>
${aberta ? gaveta(portal ? PORTAL : BKO, grupo, item, portal) : ''}
</body></html>`;
}

const busca = '<label class="rot busca"><span class="sr">Buscar</span><span class="campo exemplo">' + svgBusca + 'Nome ou código</span></label>';
const sel = (rot, valor) => `<label class="rot">${rot}<span class="campo sel">${valor}</span></label>`;
const acoes = (nome) => `<button class="btn sec" aria-haspopup="menu" aria-label="Ações de ${nome}">Ações ${svgDesce}</button>`;
const selo = (ativa) => (ativa ? '<span class="selo s-success">Ativa</span>' : '<span class="selo s-neutral">Inativa</span>');
const tabela = (cab, linhas, rotulo) =>
  `<div class="painel"><table><caption class="sr">${rotulo}</caption><thead><tr>${cab.map((c) => `<th scope="col">${c}</th>`).join('')}<th scope="col">Ações</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>`;

const CLIENTES = [
  ['004127', 'Mercadinho Bom Preço'],
  ['004133', 'Supermercado Caçari'],
  ['004158', 'Panificadora Pricumã'],
  ['004162', 'Comercial Mecejana'],
  ['004175', 'Atacarejo Aeroporto'],
  ['004189', 'Mercearia Buritis'],
];
const bko = (aberta, opcao) =>
  documento({
    opcao,
    titulo: 'Clientes',
    grupo: 'Cadastros',
    item: 'Clientes',
    portal: false,
    aberta,
    corpo:
      '<h1>Clientes</h1>' +
      `<div class="filtros">${busca}${sel('Situação', 'Ativos')}${sel('Filial', 'Boa Vista')}</div>` +
      tabela(['Código', 'Cliente'], CLIENTES.map(([c, n]) => `<tr><td class="mono">${c}</td><td>${n}</td><td>${acoes(n)}</td></tr>`), 'Clientes'),
    rodape: '<button class="btn pri">+ Novo</button>',
  });

const EMPRESAS = [
  ['Distribuidora Exemplo', true],
  ['Comercial Norte Peças', true],
  ['Atacado Rio Branco', true],
  ['Mercantil Solimões', false],
];
const portal = (aberta) =>
  documento({
    titulo: 'Empresas',
    grupo: 'Plataforma',
    item: 'Empresas',
    portal: true,
    aberta,
    corpo:
      '<h1>Empresas</h1>' +
      `<div class="filtros">${busca}${sel('Situação', 'Todas')}</div>` +
      tabela(['Empresa', 'Situação'], EMPRESAS.map(([n, a]) => `<tr><td>${n}</td><td>${selo(a)}</td><td>${acoes(n)}</td></tr>`), 'Empresas'),
    rodape: '<button class="btn pri">+ Novo</button>',
  });

const telas = { 'bko-fechada': bko(false), 'bko-aberta': bko(true), 'portal-fechada': portal(false), 'portal-aberta': portal(true), 'bko-fechada-c': bko(false, 'c') };
for (const [nome, html] of Object.entries(telas)) writeFileSync(join(AQUI, `${nome}.html`), html);
const png = (nome) => (nome.endsWith('-c') ? `${nome.slice(0, -2)}-390-c.png` : `${nome}-390.png`);

const navegador = await require('playwright').chromium.launch({ args: ['--lang=pt-BR'] });
const problemas = [];
for (const nome of Object.keys(telas)) {
  const p = await navegador.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Manaus' });
  await p.goto(pathToFileURL(join(AQUI, `${nome}.html`)).href);
  await p.waitForLoadState('load');
  const r = await p.evaluate(() => {
    const aberta = !!document.querySelector('.gaveta');
    const alvos = [...document.querySelectorAll(aberta ? '.gaveta button, .gaveta a' : 'button, a')].filter((e) => e.getClientRects().length && !e.closest('.topo a, .cabecalho > a'));
    return {
      larg: document.documentElement.scrollWidth,
      baixos: alvos.map((e) => [e.textContent.trim().slice(0, 30) || e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)]).filter(([, h, w]) => h < 44 || w < 44),
      altura: Math.max(document.documentElement.scrollHeight, aberta ? document.querySelector('.gaveta').scrollHeight : 0),
    };
  });
  if (r.larg > 390) problemas.push(`${nome}: página com ${r.larg} px`);
  if (r.baixos.length) problemas.push(`${nome}: alvo abaixo de 44 px: ${JSON.stringify(r.baixos)}`);
  await p.setViewportSize({ width: 390, height: Math.max(844, r.altura) });
  await p.screenshot({ path: join(AQUI, png(nome)), fullPage: true });
  await p.close();
}
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${Object.keys(telas).length} telas`);
