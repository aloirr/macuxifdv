// Simulação T-0225-eq1 (T-0224 itens 6, 11 e 14 e T-0225 BM2 num desenho só): a mesma casca do BKO para a equipe Macuxi e para o
// admin do cliente, com o menu montado por perfil × empresa (padrão do ERP, TST-0016 "EQ1 macuxifdv"; spec: componentes.md §5.9 e
// README.md desta pasta). Tabelas, Integração (item 11) e Empresas (item 14) vêm de ../T-0224/gerar.mjs; a gaveta, de ../T-0225/gerar.mjs.
// Uso: NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0225-eq1/gerar.mjs → grava os HTML e os PNG (1366×768 e 390×844,
// escala 2, página inteira) nesta pasta. Falha se, a 390 px, a página passar da borda direita (só a tabela rola de lado) ou se um
// alvo de toque visível tiver menos de 44 px.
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

/* ---------- casca única (padrão do ERP, EQ1): o mesmo cabeçalho, o mesmo menu do usuário e o menu por perfil × empresa ---------- */
const svgFecha = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const SIMBOLO = '../../../marca/ativos/2026-11-12-v1/macuxi-simbolo-negativo.svg';
/* Admin do cliente: o menu do BKO (S4): Início no topo e os grupos do tenant em ordem alfabética, com Integração em Empresa. */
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
/* Equipe Macuxi: só o grupo Plataforma, sem Início, sem seletor de empresa. */
const PLATAFORMA = { Plataforma: ['Comunicados', 'Diagnósticos', 'Empresas', 'Frases da carga'] };
const EMPRESA = 'Distribuidora Exemplo';
const PERFIS = {
  macuxi: { grupos: PLATAFORMA, inicio: false, iniciais: 'LM', nome: 'Lucas Moura', linhas: ['Equipe Macuxi'] },
  cliente: { grupos: BKO, inicio: true, iniciais: 'AS', nome: 'Ana Souza', linhas: [EMPRESA, 'Administrador'] },
};
const porNome = (a, b) => a.localeCompare(b, 'pt-BR');

/* Um menu só, no lateral (≥ 768 px) e na gaveta (< 768 px): o grupo da tela atual aberto, um item ativo só. */
function menu(perfil, grupo, item, gaveta) {
  const { grupos, inicio } = PERFIS[perfil];
  const tag = gaveta ? 'button' : 'div';
  const blocos = Object.keys(grupos)
    .sort(porNome)
    .map((g) => {
      const aberto = g === grupo;
      const itens = aberto ? [...grupos[g]].sort(porNome).map((i) => `<a class="item${i === item ? ' atual" aria-current="page' : ''}" href="#">${i}</a>`).join('') : '';
      return `<${tag} class="grupo"${gaveta ? ` aria-expanded="${aberto}"` : ''}><span>${g}</span>${aberto ? svgDesce : svgLado}</${tag}>${itens}`;
    })
    .join('');
  return (inicio ? '<a class="item inicio" href="#">Início</a>' : '') + blocos;
}

/* Gaveta (§5.9): faixa Azul noite com o logo e o X; no cliente, o nome da empresa; depois o mesmo menu do lateral. */
const gaveta = (perfil, grupo, item) => `<div class="veu"></div>
<aside class="gaveta" id="menu-gaveta" role="dialog" aria-modal="true" aria-label="Menu">
<div class="topo"><a href="#" aria-label="Início"><img class="logo" src="${LOGO}" alt="Macuxi Força de Vendas"></a><button class="icone-faixa" aria-label="Fechar menu">${svgFecha}</button></div>
${perfil === 'cliente' ? `<div class="empresa">${EMPRESA}</div>` : ''}
<nav class="lista" aria-label="Menu">${menu(perfil, grupo, item, true)}</nav>
</aside>`;

/* Menu do usuário: o mesmo para todos, sem página de perfil (menu-usuario.tsx: Dados cadastrais e Trocar a senha em gaveta, Sair). */
const menuUsuario = (p) => `<div class="menu-usuario" role="menu" aria-label="Menu do usuário"><div class="quem-menu" role="presentation"><b>${p.nome}</b>${p.linhas.join('<br>')}</div><button role="menuitem">Dados cadastrais</button><button role="menuitem">Trocar a senha</button><button role="menuitem" class="sair">Sair</button></div>`;

function documento({ perfil, grupo, item, corpo, rodape = '', usuarioAberto = false, gavetaAberta = false }) {
  const p = PERFIS[perfil];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${item}</title><link rel="stylesheet" href="../T-0224/t0224.css"><link rel="stylesheet" href="eq1.css"></head>
<body class="${rodape ? 'com-rodape' : ''}">
<header class="cabecalho"><button class="icone-faixa abre-menu" aria-label="Abrir menu" aria-expanded="${gavetaAberta}" aria-controls="menu-gaveta"><span aria-hidden="true">☰</span></button>
<a class="marca" href="#" aria-label="Início"><img class="logo" src="${LOGO}" alt="Macuxi Força de Vendas"><img class="simbolo" src="${SIMBOLO}" alt=""></a>
<div class="quando"><div class="data"><span class="longa">Terça, 1 de dezembro de 2026 - 06:40</span><span class="curta">Ter., 1 dez. - 06:40</span></div><div class="trilha">${grupo} › <b>${item}</b></div></div>
<button class="sino" aria-label="Notificações">${svgSino}</button>
<button class="usuario${usuarioAberto ? ' aberto' : ''}" aria-haspopup="menu" aria-expanded="${usuarioAberto}" aria-label="Menu do usuário: ${[p.nome, ...p.linhas].join(', ')}"><span class="avatar">${p.iniciais}</span><span class="quem"><b>${p.nome}</b>${p.linhas.join('<br>')}</span>${svgDesce}</button></header>
<div class="shell">
<nav class="lateral" aria-label="Menu">${menu(perfil, grupo, item, false)}</nav>
<main>${corpo}</main>
</div>${rodape ? `<footer class="rodape-fixo" aria-label="Ações da página">${rodape}</footer>` : ''}${usuarioAberto ? menuUsuario(p) : ''}${gavetaAberta ? gaveta(perfil, grupo, item) : ''}
<script>${SCRIPT_FIXAS}</script></body></html>`;
}
const novo = '<button class="btn pri">+ Novo</button>';
const telas = {};

/* ---------- itens 5 e 14: Empresa › Integração, situação por cadastro ---------- */
/* Item 14: "Última carga · N lotes" vira Última carga | Lotes; o "Ver" da coluna Log e o "Reprocessar" solto vão para o "Ações ▾"
   da linha (Ver log sempre; Reprocessar só com falha que reprocessar resolve, RN-INT-15). Ação sugerida fica só texto. */
const SITUACAO = [
  // cadastro, tom, situação, última carga, lotes, falha, ação sugerida, reprocessa
  ['Títulos', 'danger', 'Com falha', '30/11/2026 15:40', 3, '12 linhas com cliente que não existe', 'Enviar os clientes e reprocessar', true],
  ['Preços', 'danger', 'Com falha', '30/11/2026 15:41', 1, 'O envio parou na metade', 'Reprocessar', true],
  ['Endereços de clientes', 'danger', 'Com falha', '29/11/2026 23:10', 2, '3 linhas com cidade sem código IBGE', 'Corrigir a cidade no ERP', false],
  ['Notas fiscais', 'pending', 'Recebendo', '30/11/2026 15:52', 4, '', '', false],
  ['Clientes', 'success', 'Em dia', '30/11/2026 15:40', 4, '', '', false],
  ['Estoque', 'success', 'Em dia', '30/11/2026 15:52', 12, '', '', false],
  ['Filiais', 'success', 'Em dia', '30/11/2026 06:00', 1, '', '', false],
  ['Formas de pagamento', 'success', 'Em dia', '30/11/2026 06:00', 1, '', '', false],
  ['Produtos', 'success', 'Em dia', '30/11/2026 15:40', 4, '', '', false],
  ['Vendedores', 'success', 'Em dia', '30/11/2026 06:00', 1, '', '', false],
];
const situacaoPainel = painel(
  'Situação por cadastro',
  tabela(
    [{ t: 'Cadastro', fe: 1, nome: 1, q: 1 }, { t: 'Situação' }, { t: 'Última carga' }, { t: 'Lotes', n: 1 }, { t: 'Falha', qq: 1 }, { t: 'Ação sugerida', qq: 1 }],
    SITUACAO.map((s) => ({ c: [s[0], selo(s[1], s[2]), s[3], s[4], s[5] || TRACO, s[6] || TRACO], a: s[0] })),
    { acoes: true, rotulo: 'Situação por cadastro' },
  ),
);
const atualizar = '<button class="btn sec">Atualizar</button>';

/* ---------- item 14: Plataforma › Empresas ("Abrir" escrito e "Ações ▾": Pedir backup, Inativar/Reativar, Zerar e Excluir) ---------- */
const EMPRESAS = [
  // código, empresa, CNPJ, plano, situação, criada em, último backup
  ['AM4821', 'Distribuidora Exemplo', '12.345.678/0001-90', 'Profissional', '', '02/03/2026', '30/11/2026'],
  ['RR1093', 'Comercial Norte Peças', '23.456.789/0001-01', 'Essencial', '', '14/05/2026', '30/11/2026'],
  ['AC2210', 'Atacado Rio Branco', '34.567.890/0001-12', 'Profissional', 'Em implantação', '20/11/2026', ''],
  ['AM5530', 'Mercantil Solimões', '45.678.901/0001-23', 'Essencial', 'Suspensa', '08/01/2026', '15/10/2026'],
];
/* tela-empresas.tsx: o nome era link e o "⋯" tinha Pedir backup, Inativar/Reativar, Zerar e Excluir. Agora "Abrir" escrito e "Ações ▾". */
const empresasCorpo =
  cab('Empresas', `${busca('Buscar')}${sel('Situação', 'Todas')}`) +
  painel(
    '',
    tabela(
      [{ t: 'Código', fe: 1, soLargo: 1 }, { t: 'Empresa', fe: 1, q: 1 }, { t: 'CNPJ' }, { t: 'Plano' }, { t: 'Situação' }, { t: 'Criada em' }, { t: 'Último backup' }],
      EMPRESAS.map((e) => ({ c: [mono(e[0]), e[1], e[2], e[3], e[4] ? selo(e[4] === 'Suspensa' ? 'danger' : 'warning', e[4]) : selo('success', 'Ativa'), e[5], e[6] || TRACO], p: link('Abrir'), a: e[1] })),
      { acoes: true, rotulo: 'Empresas' },
    ),
  );

/* ---------- item 11: Empresa › Integração do BKO (/empresa/integracao), 3 blocos ---------- */
const svgBaixar = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>';
const BASES = ['Vendedores do ERP', 'Árvore do catálogo', 'Formas de pagamento', 'Prazos de pagamento', 'Filiais', 'Produtos', 'Unidades', 'Tabelas de preço', 'Tabela escalonada', 'Estoque', 'Clientes', 'Endereços', 'Transportadoras', 'Rotas e carteira', 'Títulos', 'Notas e histórico'];
const caixa = (t, marcada = true) => `<label class="caixa"><input type="checkbox"${marcada ? ' checked' : ''}>${t}</label>`;
const campoTexto = (rot, valor, exemplo = '', cls = '') => `<label class="rot ${cls}">${rot}<input class="campo texto" ${valor ? `value="${valor}"` : `placeholder="${exemplo}"`}></label>`;
/* conector: id, tipo, [tom, situação], versão, último sinal, lotes, linhas, pedidos, chave, ativo */
const CONECTORES = [
  ['erp', 'Conector', ['success', 'Em dia'], '3.4.2', '30/11/2026 15:52', 2, 380, 'Sim', 'mcx_7Hk2', true],
  ['erp-api', 'API', ['success', 'Ativo'], null, null, null, null, 'Não', 'mcx_Q9vd', true],
  ['planilha', 'Arquivo', ['neutral', 'Desativado'], null, '12/11/2026 08:00', null, null, 'Não', null, false],
];
const ou = (v, f = (x) => x) => (v === null ? TRACO : f(v));
/* Colunas pelo código da v1.0.45: no portal, Último sinal e Fila vêm do detalhe do monitor (`GET /v1/integracao/monitor/detalhes`,
   só do time Macuxi) e Versão também só aparece para ele (`TabelaConectores`, `timeMacuxi`). No BKO, a rota do monitor
   (`GET /v1/integracao/monitor`, `MonitorResumo.conectores`) traz só o identificador e a versão: o Administrador vê a Versão (na v1.0.45,
   no subtítulo), sem Último sinal nem Fila. */
const chaveStatus = (timeMacuxi) =>
  painel(
    'Chave da API e status',
    tabela(
      [{ t: 'Identificador', fe: 1 }, { t: 'Tipo' }, { t: 'Situação' }, { t: 'Versão' }, ...(timeMacuxi ? [{ t: 'Último sinal' }, { t: 'Lotes na fila', n: 1 }, { t: 'Linhas na fila', n: 1 }] : []), { t: 'Pedidos' }, { t: 'Chave' }],
      /* Item 14: "Abrir" (painel da credencial) escrito e "Ações ▾" (Abrir, Bases; desativada: Abrir, Reativar) no lugar do "⋯". */
      CONECTORES.map((c) => ({
        c: [mono(c[0]), c[1], selo(c[2][0], c[2][1]), ou(c[3]), ...(timeMacuxi ? [ou(c[4]), ou(c[5]), ou(c[6], (x) => x.toLocaleString('pt-BR'))] : []), c[7], ou(c[8], (x) => mono(`${x}••••`))],
        p: link('Abrir'),
        a: c[0],
        esm: !c[9],
      })),
      { acoes: true, rotulo: 'Chave da API e status' },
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
const integracaoDepois = (timeMacuxi) => cab('Integração') + chaveStatus(timeMacuxi) + novaCredencial + conectorGuia;

/* ---------- prints ---------- */
/* (a) Equipe Macuxi em Plataforma › Empresas; (b) o mesmo, com o menu do usuário aberto. */
const empresas = (o = {}) => documento({ perfil: 'macuxi', grupo: 'Plataforma', item: 'Empresas', corpo: empresasCorpo, rodape: novo, ...o });
telas['a-macuxi-empresas'] = empresas();
telas['b-macuxi-menu-usuario'] = empresas({ usuarioAberto: true });
/* (c) Admin do cliente em Empresa › Integração: os 3 blocos do item 11 e a Situação por cadastro (item 5). */
telas['c-cliente-integracao'] = documento({ perfil: 'cliente', grupo: 'Empresa', item: 'Integração', corpo: integracaoDepois(false) + situacaoPainel, rodape: atualizar });
/* (d) Admin do cliente em Cadastros › Clientes: "Editar" escrito e "Ações ▾" em toda linha (item 14). */
const CLIENTES = [
  ['004127', 'Mercadinho Bom Preço', '12.401.233/0001-07', 'Boa Vista', 'Carlos Lima', true],
  ['004133', 'Supermercado Caçari', '08.552.910/0001-44', 'Boa Vista', 'Júlia Nunes', true],
  ['004158', 'Panificadora Pricumã', '27.118.406/0001-90', 'Boa Vista', 'Carlos Lima', true],
  ['004162', 'Comercial Mecejana', '19.774.025/0001-31', 'Boa Vista', 'Júlia Nunes', true],
  ['004175', 'Atacarejo Aeroporto', '33.906.587/0001-12', 'Boa Vista', 'Diego Alves', true],
  ['004189', 'Mercearia Buritis', '41.230.118/0001-65', 'Rorainópolis', 'Otávio Reis', false],
];
const clientesCorpo =
  cab('Clientes', `${busca('Buscar')}${sel('Situação', 'Todos')}${sel('Filial', 'Todas')}`) +
  painel(
    '',
    tabela(
      [{ t: 'Código', fe: 1, soLargo: 1 }, { t: 'Cliente', fe: 1, q: 1 }, { t: 'CNPJ' }, { t: 'Cidade' }, { t: 'Vendedor' }, { t: 'Situação' }],
      CLIENTES.map((c) => ({ c: [mono(c[0]), c[1], c[2], c[3], c[4], c[5] ? selo('success', 'Ativo') : selo('neutral', 'Inativo')], p: link('Editar'), a: c[1], esm: !c[5] })),
      { acoes: true, rotulo: 'Clientes' },
    ),
  );
const clientes = (o = {}) => documento({ perfil: 'cliente', grupo: 'Cadastros', item: 'Clientes', corpo: clientesCorpo, rodape: novo, ...o });
telas['d-cliente-clientes'] = clientes();
/* (e) A 390 px, a gaveta aberta (só no celular). */
telas['e-macuxi-gaveta'] = empresas({ gavetaAberta: true });
telas['e-cliente-gaveta'] = clientes({ gavetaAberta: true });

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
      const gav = document.querySelector('.gaveta');
      const dentro = gav ? [...gav.querySelectorAll('button, a')] : [...document.querySelectorAll('button, a, .campo, .aba')];
      return {
        larg: document.documentElement.scrollWidth,
        baixos: dentro
          .filter((e) => e.getClientRects().length && !e.closest('.lateral, .topo > a, a.marca') && getComputedStyle(e).visibility !== 'hidden')
          .map((e) => [e.textContent.trim().slice(0, 30) || e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])
          .filter(([, h, w]) => h < 44 || w < 44),
      };
    });
    if (r.larg > 390) problemas.push(`${nome} @390: página com ${r.larg} px (rolagem lateral fora da tabela)`);
    if (r.baixos.length) problemas.push(`${nome} @390: alvo abaixo de 44 px: ${JSON.stringify(r.baixos)}`);
  }
  const h = await p.evaluate(() => Math.max(document.documentElement.scrollHeight, document.querySelector('.gaveta')?.scrollHeight ?? 0));
  await p.setViewportSize({ width: largura, height: Math.max(h, altura) });
  await p.evaluate(SCRIPT_FIXAS);
  await p.screenshot({ path: join(AQUI, `${nome}-${largura}.png`), fullPage: true });
  await p.close();
}
for (const nome of Object.keys(telas)) for (const largura of nome.startsWith('e-') ? [390] : [1366, 390]) await capturar(nome, largura);
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${Object.keys(telas).length} telas`);
