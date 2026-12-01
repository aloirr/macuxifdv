// Simulação T-0226: login único em /login e a casca igual à do ERP para o super-admin (Plataforma), com o menu MN1–MN3,
// Dados cadastrais com a barra no rodapé (P4b) e Integração no modelo da T-0166 do ERP. Peças (tabela, "Ações ▾", colunas presas)
// copiadas de ../T-0225-eq1/gerar.mjs (branch nuvem/T-0225-designer-ux-bm1-menu @ 922c9beb3); estilos: ../T-0224/t0224.css + t0226.css.
// Uso: NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0226/gerar.mjs → grava os HTML e os PNG (1366×768 e 390×844,
// escala 2, página inteira). Falha se, a 390 px, a página passar da borda direita ou se um alvo de toque visível tiver menos de 44 px.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const abrirNavegador = () => require('playwright').chromium.launch({ args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8', LANGUAGE: 'pt_BR' } });

const AQUI = dirname(fileURLToPath(import.meta.url));
const LOGO = '../../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-azul-noite.svg';

/* ---------- ícones ---------- */
const svgDesce = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const svgLado = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const svgSino = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
const svgBusca = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A5562" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

/* ---------- peças do kit ---------- */
const selo = (tom, t) => `<span class="selo s-${tom}">${t}</span>`;
const TRACO = '<span class="traco">—</span>';
const link = (t) => `<button class="link-linha">${t}</button>`;
/* Item 14 (regra de 30/11/2026, componentes.md §5.7.1): toda tabela com ação tem o botão "Ações ▾", com texto, na última coluna "Ações". */
const acoesBtn = (nome = '') => `<button class="btn sec btn-acoes" aria-haspopup="menu"${nome ? ` aria-label="Ações de ${nome}"` : ''}>Ações ${svgDesce}</button>`;
const sel = (rot, valor, largo = false) => `<label class="rot${largo ? ' largo' : ''}">${rot}<span class="campo sel">${valor}</span></label>`;
/* ENXUTO E CONFORTÁVEL: a lupa e o texto de exemplo dispensam o rótulo visível (fica para o leitor de tela). */
const busca = (rot) => `<label class="rot rot-busca"><span class="sr">${rot}</span><span class="campo busca">${svgBusca}Nome ou código</span></label>`;
const cab = (titulo, filtros = '') => `<div class="cab"><h1>${titulo}</h1>${filtros ? `<div class="filtros">${filtros}</div>` : ''}</div>`;
const painel = (titulo, corpo) => `<section class="painel">${titulo ? `<h2>${titulo}</h2>` : ''}${corpo}</section>`;
const mono = (t) => `<span class="mono">${t}</span>`;


/**
 * Tabela com colunas fixas. cols: [{ t, n (número), q (quebra), qq (quebra larga: texto de frase), fe (presa à esquerda; com soLargo, só a partir de 768 px), fd (presa à direita a partir de 768 px) }].
 * linhas: [{ c: [células], p (ação principal escrita, atalho a partir de 768 px), a (nome da linha: botão "Ações ▾"), esm (esmaecida) }].
 * Com `acoes` (item 14): última coluna "Ações" com título visível, presa à direita (com `acoesPresaMovel: false`, só a partir de
 * 768 px: Pedidos, decisão 16); a partir de 768 px a principal escrita (Editar, Abrir) fica ao lado do "Ações ▾"; a 390 px só o
 * "Ações ▾" (o menu traz todas as ações, a principal primeiro).
 */
function tabela(cols, linhas, { acoes = false, acoesPresaMovel = true, rotulo = '', densa = false, sombras = false } = {}) {
  const cls = (c) => [c.n ? 'n' : '', c.q ? 'q' : '', c.qq ? 'qq' : '', c.fe ? 'fe' : '', c.soLargo ? 'so-largo' : '', c.fd ? 'fd' : '', c.nome ? 'nome' : '', c.sd ? 'so-desk' : ''].filter(Boolean).join(' ');
  const th = cols.map((c) => `<th class="${cls(c)}" scope="col">${c.t}</th>`).join('');
  const presa = acoesPresaMovel ? 'acoes fd fdm' : 'acoes fd';
  const tha = acoes ? `<th class="${presa}" scope="col">Ações</th>` : '';
  const tb = linhas
    .map((l) => {
      const tds = l.c.map((v, i) => `<td class="${cls(cols[i])}">${v}</td>`).join('');
      const ac = acoes ? `<td class="${presa}"><div class="acoes-linha">${l.p ? `<span class="acao-atalho">${l.p}</span>` : ''}${l.a ? acoesBtn(l.a) : ''}</div></td>` : '';
      return `<tr${l.esm ? ' class="esmaecida"' : ''}>${tds}${ac}</tr>`;
    })
    .join('');
  const t = `<div class="rolagem${sombras ? ' sombras' : ''}"><table class="t${densa ? ' densa' : ''}"><caption style="position:absolute;left:-9999px">${rotulo}</caption><thead><tr>${th}${tha}</tr></thead><tbody>${tb}</tbody></table></div>`;
  return sombras ? `<div class="moldura-rolagem${acoes ? ' com-acoes' : ''}${acoes && !acoesPresaMovel ? ' acoes-so-largo' : ''}">${t}</div>` : t;
}

/* Prende as colunas: `fe` sempre à esquerda; `fd` à direita a partir de 768 px; `fdm` à direita só abaixo de 768 px. */
/* Com `sombras` (Pedidos, S2 aprovado com rolagem): as `fe` ficam presas mesmo sem ser vizinhas (Cliente encosta em Número ao rolar),
   a sombra fica na borda direita da área presa quando a tabela foi rolada e na borda direita da tabela enquanto há colunas à direita. */
const SCRIPT_FIXAS = `(()=>{const movel=innerWidth<768;for(const t of document.querySelectorAll('table.t')){const r=t.parentElement;const so=r.classList.contains('sombras');r.classList.toggle('rola',r.scrollWidth>r.clientWidth);for(const tr of t.rows){const cs=[...tr.cells];let x=0,ult=null;for(const c of cs){if(!c.classList.contains('fe')){if(so)continue;break;}if(movel&&c.classList.contains('so-largo')){c.classList.remove('fx');c.style.left='';continue;}c.classList.add('fx');c.style.left=x+'px';x+=c.offsetWidth;ult=c;}if(ult&&!so)ult.classList.add('fx-borda');let y=0,pri=null;for(const c of cs.reverse()){const d=movel?c.classList.contains('fdm'):c.classList.contains('fd');if(!d){if(c.offsetWidth===0)continue;break;}c.classList.add('fx');c.style.right=y+'px';y+=c.offsetWidth;pri=c;}if(pri)pri.classList.add('fx-dir');}if(so){const sombra=()=>{const L=r.getBoundingClientRect().left;r.classList.toggle('rolada',r.scrollLeft>0);r.parentElement.classList.toggle('mais-dir',r.scrollLeft+r.clientWidth<r.scrollWidth-1);for(const tr of t.rows){let b=null;for(const c of tr.cells){if(!c.classList.contains('fx'))continue;c.classList.remove('fx-borda');if(Math.abs(c.getBoundingClientRect().left-L-parseFloat(c.style.left))<1)b=c;}if(b)b.classList.add('fx-borda');}};r.addEventListener('scroll',sombra);r.__sombra=sombra;sombra();}}})();`;

/* ---------- casca do ERP ---------- */
const svgFecha = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const SIMBOLO = '../../../marca/ativos/2026-11-12-v1/macuxi-simbolo-negativo.svg';
/* MN1–MN3 (decididas): Plataforma em ordem alfabética; Comunicados → Notificações; Diagnósticos dentro de Integração; Perfis só para o Master. */
const PLATAFORMA = ['Auditoria', 'Empresas', 'Frases da carga', 'Integração', 'Notificações', 'Perfis', 'Usuários'];
const EMPRESA = 'Distribuidora Exemplo';
const PERFIS = {
  master: { iniciais: 'LM', nome: 'Lucas Moura', perfil: 'Master' },
  cliente: { iniciais: 'AS', nome: 'Ana Souza', perfil: 'Administradora' },
};
/* Admin do cliente: o menu do BKO (S4 da T-0225): Início no topo e os grupos do tenant em ordem alfabética. */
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
const porNome = (a, b) => a.localeCompare(b, 'pt-BR');

/* Um menu só (lateral ≥ 768 px, gaveta < 768 px): Início no topo, depois os grupos em ordem alfabética; um item ativo só. */
function menu(item, gaveta, grupos = { Plataforma: PLATAFORMA }, grupoAberto = 'Plataforma') {
  const tag = gaveta ? 'button' : 'div';
  const blocos = Object.keys(grupos)
    .sort(porNome)
    .map((g) => {
      const aberto = g === grupoAberto;
      const itens = aberto ? [...grupos[g]].sort(porNome).map((i) => `<a class="item${i === item ? ' atual" aria-current="page' : ''}" href="#">${i}</a>`).join('') : '';
      return `<${tag} class="grupo"${gaveta ? ` aria-expanded="${aberto}"` : ''}><span>${g}</span>${aberto ? svgDesce : svgLado}</${tag}>${itens}`;
    })
    .join('');
  return `<a class="item inicio${item === 'Início' ? ' atual" aria-current="page' : ''}" href="#">Início</a>${blocos}`;
}

/* trilha: só quando a página fica abaixo de um item do menu (RD-4097); cada nível é link, o último é texto. Página que é item
   do menu não tem trilha: o menu já marca onde a pessoa está e o chip diz o contexto. */
const trilha = (niveis) => `<nav class="trilha-pag" aria-label="Você está em">${niveis.map((n, i) => (i < niveis.length - 1 ? `<a href="#">${n}</a><span class="sep" aria-hidden="true">›</span>` : `<span class="atual" aria-current="page">${n}</span>`)).join('')}</nav>`;

/* chip do contexto (RD-4096, RD-4097): "Plataforma" em toda página do super-admin, mesmo com empresa escolhida (a empresa fica
   no seletor ou na trilha); o nome da empresa só para o usuário do cliente. */
function documento({ item, titulo, niveis, corpo, rodape = '', empresa = '', janela = '', perfil = 'master', grupos, grupoAberto }) {
  const EU = PERFIS[perfil];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titulo}</title><link rel="stylesheet" href="../T-0224/t0224.css"><link rel="stylesheet" href="t0226.css"></head>
<body class="${rodape ? 'com-rodape' : ''}">
<header class="cabecalho"><button class="icone-faixa abre-menu" aria-label="Abrir menu" aria-expanded="false" aria-controls="menu-gaveta"><span aria-hidden="true">☰</span></button>
<a class="marca" href="#" aria-label="Início"><img class="logo" src="${LOGO}" alt="Macuxi Força de Vendas"><img class="simbolo" src="${SIMBOLO}" alt=""></a>
<div class="contexto"><span class="chip-ctx${empresa ? ' empresa' : ''}" title="Contexto">${empresa || 'Plataforma'}</span><div class="data">Terça, 1 de dezembro de 2026 - 08:30</div></div>
<button class="usuario" aria-haspopup="menu" aria-expanded="false" aria-label="Menu do usuário: ${EU.nome}, ${EU.perfil}"><span class="avatar">${EU.iniciais}</span><span class="quem"><b>${EU.nome}</b>${EU.perfil}</span>${svgDesce}</button></header>
<div class="shell">
<nav class="lateral" aria-label="Menu">${menu(item, false, grupos, grupoAberto)}</nav>
<main>${niveis ? trilha(niveis) : ''}${corpo}</main>
</div>${rodape ? `<footer class="rodape-fixo" aria-label="Ações da página">${rodape}</footer>` : ''}${janela}
<script>${SCRIPT_FIXAS}</script></body></html>`;
}
const telas = {};

/* (1) login único: uma tela, sem texto sobre outro endereço nem sobre o tipo de conta */
telas.login = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Entrar</title><link rel="stylesheet" href="../T-0224/t0224.css"><link rel="stylesheet" href="t0226.css"></head>
<body><div class="login-pag"><header class="login-topo"><img src="${LOGO}" alt="Macuxi Força de Vendas"></header>
<div class="login-centro"><form class="cartao-login" aria-labelledby="t-entrar"><h1 id="t-entrar">Entrar</h1>
<label class="rot">E-mail<input class="campo texto" type="email" autocomplete="username" value="lucas.moura@macuxi.com.br"></label>
<label class="rot senha">Senha<input class="campo texto" type="password" autocomplete="current-password" value="senhaexemplo"><button type="button" class="mostrar" aria-label="Mostrar a senha">Mostrar</button></label>
<button class="btn pri" type="submit">Entrar</button><a class="esqueci" href="#">Esqueci a senha</a></form></div></div></body></html>`;

/* (2) Início da Plataforma: só "Precisa de atenção" (contadores repetiriam a lista), cada linha com a ação que resolve */
const atencao = (titulo, detalhe, acao) => `<li><div class="o-que"><b>${titulo}</b><span>${detalhe}</span></div><button class="btn sec">${acao}</button></li>`;
telas['plataforma-inicio'] = documento({
  item: 'Início',
  titulo: 'Início',
  corpo:
    cab('Início') +
    painel(
      'Precisa de atenção',
      `<ul class="atencao">${atencao('Distribuidora Exemplo', 'Envio parado em Preços desde 30/11/2026 15:41', 'Abrir a integração')}${atencao('Atacado Rio Branco', 'Em implantação, sem administrador', 'Abrir a empresa')}${atencao('Mercantil Solimões', 'Suspensa desde 15/10/2026', 'Abrir a empresa')}</ul>`,
    ),
});

/* (4) Plataforma › Empresas: "Abrir" escrito e "Ações ▾"; + Novo na barra do rodapé (abre janela) */
const EMPRESAS = [
  ['AM4821', 'Distribuidora Exemplo', '12.345.678/0001-90', 'Profissional', '', '02/03/2026', '30/11/2026'],
  ['RR1093', 'Comercial Norte Peças', '23.456.789/0001-01', 'Essencial', '', '14/05/2026', '30/11/2026'],
  ['AC2210', 'Atacado Rio Branco', '34.567.890/0001-12', 'Profissional', 'Em implantação', '20/11/2026', ''],
  ['AM5530', 'Mercantil Solimões', '45.678.901/0001-23', 'Essencial', 'Suspensa', '08/01/2026', '15/10/2026'],
  ['RO3317', 'Distribuidora Madeira', '56.789.012/0001-34', 'Profissional', '', '11/07/2026', '30/11/2026'],
  ['AM6042', 'Atacadão Tarumã', '67.890.123/0001-45', 'Essencial', '', '19/09/2026', '30/11/2026'],
];
telas.empresas = documento({
  item: 'Empresas',
  titulo: 'Empresas',
  corpo:
    cab('Empresas', `${busca('Buscar')}${sel('Situação', 'Todas')}`) +
    painel(
      '',
      tabela(
        [{ t: 'Código', fe: 1, soLargo: 1 }, { t: 'Empresa', fe: 1, q: 1 }, { t: 'CNPJ' }, { t: 'Plano' }, { t: 'Situação' }, { t: 'Criada em' }, { t: 'Último backup' }],
        EMPRESAS.map((e) => ({ c: [mono(e[0]), e[1], e[2], e[3], e[4] ? selo(e[4] === 'Suspensa' ? 'danger' : 'warning', e[4]) : 'Ativa', e[5], e[6] || TRACO], p: link('Abrir'), a: e[1] })),
        { acoes: true, rotulo: 'Empresas' },
      ),
    ),
  rodape: '<button class="btn pri">+ Novo</button>',
});

/* (3) Plataforma › Empresas › Distribuidora Exemplo › Dados cadastrais: nenhum botão nos cartões; Redefinir senha, Enviar logo e
   Editar na barra do rodapé (regra 12 e P4b); Editar é o principal e abre janela. */
/* MC-2429 (§4.4): rótulo em cima do valor e campos curtos lado a lado, 3 colunas a partir de 768 px; Endereço ocupa 2. */
const ficha = [
  ['Razão social', 'Distribuidora Exemplo Ltda.'], ['Nome fantasia', 'Distribuidora Exemplo'], ['Código', mono('AM4821')],
  ['CNPJ', '12.345.678/0001-90'], ['Inscrição estadual', '24.008.123-4'], ['Telefone', '(95) 3623-0000'],
  ['Endereço', 'Av. Ville Roy, 1200, Centro, Boa Vista, RR, 69301-000', 'dois'], ['E-mail', 'contato@distribuidoraexemplo.com.br'],
];
/* RD-4100: cada administrador em 2 linhas (nome · situação; e-mail embaixo), sem rolagem lateral a 390. MC-2427: "Ativa" sem selo. */
const ADMINS = [['Ana Souza', 'ana.souza@distribuidoraexemplo.com.br', '<span class="sit">Ativa</span>'], ['Rafael Prado', 'rafael.prado@distribuidoraexemplo.com.br', selo('warning', 'Senha temporária até 02/12/2026')]];
telas['dados-cadastrais'] = documento({
  item: 'Empresas',
  titulo: 'Dados cadastrais',
  niveis: ['Empresas', EMPRESA, 'Dados cadastrais'],
  corpo:
    cab('Dados cadastrais') +
    `<div class="duas-col">${painel('', `<dl class="ficha">${ficha.map(([t, d, c]) => `<div${c ? ` class="${c}"` : ''}><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`)}${painel('Logo', '<div class="logo-cli">Sem logo</div>')}</div>` +
    painel('Administradores', `<ul class="admins">${ADMINS.map(([n, e, s]) => `<li><span class="a-nome"><b>${n}</b>${s}</span><span class="a-email">${e}</span></li>`).join('')}</ul>`),
  rodape: '<button class="btn sec">Redefinir senha</button><button class="btn sec">Enviar logo</button><button class="btn pri">Editar</button>',
});

/* (5) Plataforma › Integração (modelo T-0166 do ERP): um bloco por integração, com Entidades e Visualizar log; Atualizar e + Nova
   integração na barra do rodapé. "Diagnósticos" mora aqui (MN3): janela Entidades e Visualizar log. Chave só com o final. */
const fato = (t, d) => `<div><dt>${t}</dt><dd>${d}</dd></div>`;
const blocoInt = ({ id, tipo, selos, fatos, aviso = '', botoes = true, esm = false }) =>
  `<section class="painel bloco-int${esm ? ' esmaecido' : ''}"><div class="b-cab"><h2 class="mono">${id}</h2><span class="tipo">${tipo}</span>${selos}${botoes ? `<div class="linha-botoes"><button class="btn sec">Visualizar log</button><button class="btn sec">Entidades</button>${acoesBtn(id)}</div>` : `<div class="linha-botoes">${acoesBtn(id)}</div>`}</div>${aviso ? `<div class="aviso-bloco">${aviso}</div>` : ''}<dl class="fatos">${fatos.map(([t, d]) => fato(t, d)).join('')}</dl></section>`;
const INTEGRACOES =
  blocoInt({
    id: 'erp', tipo: 'Conector', selos: selo('danger', 'Envio parado'),
    aviso: 'Preços, 30/11/2026 15:41: reprocesse em Entidades.',
    fatos: [['Versão', '3.4.2'], ['Último sinal', '30/11/2026 15:52'], ['Lotes na fila', '2'], ['Linhas na fila', '380'], ['Envia pedidos', 'Sim'], ['Chave', mono('mcx_7Hk2••••')]],
  }) +
  blocoInt({ id: 'erp-api', tipo: 'API', selos: '', fatos: [['Último uso', '30/11/2026 15:47'], ['Lotes hoje', '14'], ['Envia pedidos', 'Não'], ['Chave', mono('mcx_Q9vd••••')]] }) +
  blocoInt({ id: 'planilha', tipo: 'Arquivo', selos: selo('neutral', 'Inativa'), botoes: false, esm: true, fatos: [['Última carga', '12/11/2026 08:00'], ['Envia pedidos', 'Não']] });
const integracao = (janela = '') =>
  documento({
    item: 'Integração',
    titulo: 'Integração',
    corpo: cab('Integração', sel('Empresa', EMPRESA, true)) + INTEGRACOES,
    rodape: '<button class="btn sec">Atualizar</button><button class="btn pri">+ Nova integração</button>',
    janela,
  });
telas.integracao = integracao();

/* (6) janela Entidades da integração "erp": coluna Lotes, "Ações ▾" por linha (Visualizar log, Reprocessar, Zerar por último em
   vermelho); o menu da linha Preços aberto. Atualizar e Fechar na barra da janela. */
const ENT = [
  ['Preços', 'danger', 'Envio parado', '30/11/2026 15:41', 1, '6.480', 'Lote incompleto'],
  ['Títulos', 'danger', 'Com falha', '30/11/2026 15:40', 3, '1.216', '12 linhas com cliente que não existe'],
  ['Notas fiscais', 'pending', 'Recebendo', '30/11/2026 15:52', 4, '8.302', ''],
  ['Clientes', 'success', 'Em dia', '30/11/2026 15:40', 4, '2.413', ''],
  ['Estoque', 'success', 'Em dia', '30/11/2026 15:52', 12, '6.480', ''],
  ['Filiais', 'success', 'Em dia', '30/11/2026 06:00', 1, '3', ''],
  ['Produtos', 'success', 'Em dia', '30/11/2026 15:40', 4, '6.480', ''],
  ['Rotas e carteira', 'neutral', 'Sem dados', '', '', '', ''],
];
const janelaEntidades = `<div class="veu-janela"></div><section class="janela" role="dialog" aria-modal="true" aria-labelledby="j-ent">
<div class="j-cab"><div><h2 id="j-ent">Entidades</h2><div class="sub">erp · Conector</div></div><button class="fecha" aria-label="Fechar">${svgFecha}</button></div>
<div class="j-corpo">${tabela(
  [{ t: 'Entidade', fe: 1, nome: 1, q: 1 }, { t: 'Situação' }, { t: 'Última carga' }, { t: 'Lotes', n: 1 }, { t: 'Registros', n: 1 }, { t: 'Falha', qq: 1 }],
  ENT.map((e) => ({ c: [e[0], (e[1] === 'success' ? e[2] : selo(e[1], e[2])), e[3] || TRACO, e[4] === '' ? TRACO : e[4], e[5] || TRACO, e[6] || TRACO], a: e[2] === 'Sem dados' ? '' : e[0] })),
  { acoes: true, rotulo: 'Entidades' },
)}<div class="menu-acoes" role="menu" aria-label="Ações de Preços"><button role="menuitem">Visualizar log</button><button role="menuitem">Reprocessar</button><button role="menuitem" class="perigo">Zerar</button></div></div>
<div class="j-rodape"><button class="btn pri">Atualizar</button><button class="btn sec">Fechar</button></div></section>
<script>window.__menu=()=>{const b=document.querySelector('.janela .btn-acoes');const m=document.querySelector('.menu-acoes');const c=m.parentElement.getBoundingClientRect();const r=b.getBoundingClientRect();m.style.top=(r.bottom-c.top+m.parentElement.scrollTop+4)+'px';m.style.left=Math.min(c.width-208,Math.max(8,r.right-c.left-200))+'px';b.setAttribute('aria-expanded','true');};addEventListener('load',()=>window.__menu());</script>`;
telas['integracao-entidades'] = integracao(janelaEntidades);

/* (7) admin do cliente no BKO depois do login único: Cadastros › Clientes na mesma casca; chip com a empresa (o contexto dele),
   menu do tenant, sem trilha (a página é item do menu). "Ativo" sem selo (MC-2427); "Inativo" com selo (exceção). */
const CLIENTES = [
  ['004127', 'Mercadinho Bom Preço', '12.401.233/0001-07', 'Boa Vista', 'Carlos Lima', true],
  ['004133', 'Supermercado Caçari', '08.552.910/0001-44', 'Boa Vista', 'Júlia Nunes', true],
  ['004158', 'Panificadora Pricumã', '27.118.406/0001-90', 'Boa Vista', 'Carlos Lima', true],
  ['004162', 'Comercial Mecejana', '19.774.025/0001-31', 'Boa Vista', 'Júlia Nunes', true],
  ['004175', 'Atacarejo Aeroporto', '33.906.587/0001-12', 'Boa Vista', 'Diego Alves', true],
  ['004189', 'Mercearia Buritis', '41.230.118/0001-65', 'Rorainópolis', 'Otávio Reis', false],
];
telas['cliente-bko'] = documento({
  perfil: 'cliente',
  grupos: BKO,
  grupoAberto: 'Cadastros',
  item: 'Clientes',
  titulo: 'Clientes',
  empresa: EMPRESA,
  corpo:
    cab('Clientes', `${busca('Buscar')}${sel('Situação', 'Todos')}${sel('Filial', 'Todas')}`) +
    painel(
      '',
      tabela(
        [{ t: 'Código', fe: 1, soLargo: 1 }, { t: 'Cliente', fe: 1, q: 1 }, { t: 'CNPJ' }, { t: 'Cidade' }, { t: 'Vendedor' }, { t: 'Situação' }],
        CLIENTES.map((c) => ({ c: [mono(c[0]), c[1], c[2], c[3], c[4], c[5] ? 'Ativo' : selo('neutral', 'Inativo')], p: link('Editar'), a: c[1] })),
        { acoes: true, rotulo: 'Clientes' },
      ),
    ),
  rodape: '<button class="btn pri">+ Novo</button>',
});

/* ---------- gravação e capturas ---------- */
for (const [nome, html] of Object.entries(telas)) writeFileSync(join(AQUI, `${nome}.html`), html);
const navegador = await abrirNavegador();
const problemas = [];
async function capturar(nome, largura) {
  const altura = largura < 700 ? 844 : 768;
  const p = await navegador.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Manaus' });
  await p.goto(pathToFileURL(join(AQUI, `${nome}.html`)).href);
  await p.waitForLoadState('load');
  if (largura === 390) {
    const r = await p.evaluate(() => {
      const jan = document.querySelector('.janela');
      const dentro = jan ? [...jan.querySelectorAll('button, a')] : [...document.querySelectorAll('button, a, .campo')];
      return {
        larg: document.documentElement.scrollWidth,
        baixos: dentro
          .filter((e) => e.getClientRects().length && !e.closest('.lateral, a.marca') && getComputedStyle(e).visibility !== 'hidden')
          .map((e) => [e.textContent.trim().slice(0, 30) || e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])
          .filter(([, h, w]) => h < 44 || w < 44),
      };
    });
    if (r.larg > 390) problemas.push(`${nome} @390: página com ${r.larg} px`);
    if (r.baixos.length) problemas.push(`${nome} @390: alvo abaixo de 44 px: ${JSON.stringify(r.baixos)}`);
  }
  /* página inteira; com janela aberta, a captura fica na altura da tela (a janela é fixa) */
  if (!nome.includes('entidades')) {
    const h = await p.evaluate(() => document.documentElement.scrollHeight);
    await p.setViewportSize({ width: largura, height: Math.max(h, altura) });
  }
  await p.evaluate(SCRIPT_FIXAS);
  await p.evaluate(() => window.__menu && window.__menu());
  await p.screenshot({ path: join(AQUI, `${nome}-${largura}.png`), fullPage: !nome.includes('entidades') });
  await p.close();
}
for (const nome of Object.keys(telas)) for (const largura of [1366, 390]) await capturar(nome, largura);
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${Object.keys(telas).length} telas`);
