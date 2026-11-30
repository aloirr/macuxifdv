// Simulação T-0214: menu Empresa / Parâmetros / Acesso, portal Plataforma e hierarquia de usuários no BKO (spec: README.md desta pasta).
// Uso: node docs/design/T-0214/gerar.mjs → grava os HTML e os PNG (1366 e 390 px, escala 1) nesta pasta.
// Falha se, a 390 px, algo passar da borda direita (rolagem lateral) ou se um botão visível tiver menos de 44 px de altura.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { abrirNavegador } from '../_comum/navegador.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const LOGO = '../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-grafite.svg';

/* ---------- peças (as da T-0213) ---------- */
const svgBusca = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4A5562" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const svgDesce = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const svgX = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const svgErro = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>';

const pri = (t) => `<button class="btn pri">${t}</button>`;
const sec = (t) => `<button class="btn sec">${t}</button>`;
const perigo = (t) => `<button class="btn perigo">${t}</button>`;
const acoes = (id, aberto = false) => `<button class="btn sec btn-acoes${aberto ? ' aberto' : ''}" data-menu="${id}" aria-haspopup="menu" aria-expanded="${aberto}">Ações ${svgDesce}</button>`;
const badge = (tom, t) => `<span class="badge b-${tom}">${t}</span>`;
const busca = (rot, valor = '') => `<div class="busca${valor ? ' digitada' : ''}" role="search" aria-label="${rot}">${svgBusca}${valor || rot}</div>`;
const sel = (rot, valor, w = '') => `<label class="rot">${rot}<span class="campo sel" style="${w ? `width:${w}` : ''}">${valor}</span></label>`;
const abas = (itens, ativa, cls = '') => `<div class="abas ${cls}" role="tablist">${itens.map((a, i) => `<span class="aba${i === ativa ? ' ativa' : ''}" role="tab" aria-selected="${i === ativa}">${a}</span>`).join('')}</div>`;
const cab = (titulo, sub = '') => `<div class="cab"><div><h1>${titulo}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div></div>`;
const painel = (titulo, corpo) => `<section class="painel">${titulo ? `<h2>${titulo}</h2>` : ''}${corpo}</section>`;
const cx = (on) => `<i class="cx${on ? ' on' : ''}" aria-hidden="true"></i>`;
const seg = (itens, on, cls = '') => `<span class="seg ${cls}" role="radiogroup">${itens.map((t, i) => `<span class="${i === on ? 'on' : ''}" role="radio" aria-checked="${i === on}">${t}</span>`).join('')}</span>`;
/** Campo do formulário. o: { sel, op, leitura, erro, ajuda, html } */
function cf(rot, valor, o = {}) {
  const ctl = o.html ?? `<span class="in${o.leitura ? ' leitura' : ''}${o.erro ? ' invalido' : ''}${o.sel ? ' campo sel' : ''}" style="${o.sel ? 'width:100%;height:42px' : ''}">${valor}</span>`;
  return `<label class="cf">${rot}${o.op ? ' <span class="op">(opcional)</span>' : ''}${ctl}${o.ajuda ? `<span class="ajuda">${o.ajuda}</span>` : ''}${o.erro ? `<span class="erro">${o.erro}</span>` : ''}</label>`;
}
const grade = (...c) => `<div class="grade">${c.join('')}</div>`;
const link = (t, cls = '') => `<button class="link-linha ${cls}">${t}</button>`;

/** Tabela do padrão T-0213 (`table.nova`): cols [{t, p, n}], linhas [{c, p, x, s}] (p = ação principal, x = extra, s = resumo a 390 px). */
function tabela(cols, linhas, { acoesCol = true } = {}) {
  const th = cols.map((c, i) => `<th class="${c.p === 2 ? 'p2' : c.p === 3 ? 'p3' : ''}${i === 0 ? ' principal' : ''}${c.n ? ' n' : ''}">${c.t}</th>`).join('');
  const tha = acoesCol ? '<th class="col-acoes" colspan="2"><span style="position:absolute;left:-9999px">Ações</span></th>' : '';
  const tb = linhas
    .map((l) => {
      const tds = l.c.map((v, i) => `<td class="${cols[i].p === 2 ? 'p2' : cols[i].p === 3 ? 'p3' : ''}${i === 0 ? ' principal' : ''}${cols[i].n ? ' n' : ''}${cols[i].nq ? ' nq' : ''}">${v}${i === 0 && l.s ? `<div class="sub-movel">${l.s}</div>` : ''}</td>`).join('');
      const ac = acoesCol ? `<td class="acoes acao-p">${l.p ? `<div class="acoes-linha">${l.p}</div>` : ''}</td><td class="acoes acao-x">${l.x ? `<div class="acoes-linha">${l.x}</div>` : ''}</td>` : '';
      return `<tr>${tds}${ac}</tr>`;
    })
    .join('');
  return `<table class="nova"><thead><tr>${th}${tha}</tr></thead><tbody>${tb}</tbody></table>`;
}

/* ---------- menu (README §2) ---------- */
const OPERACAO = {
  Análise: ['Indicadores', 'Metas', 'Painel da equipe', 'Ranking', 'Trajeto do dia'],
  Cadastros: ['Clientes', 'Coordenadas sugeridas', 'Filiais', 'Formas de pagamento e prazos', 'Transportadoras'],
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
/* Portal /config (só o time Macuxi, desenho do engenheiro §8): Empresa da empresa escolhida no seletor + Plataforma. */
const PORTAL = {
  Empresa: ['Dados cadastrais', 'Licenças', 'Integração'],
  Plataforma: ['Empresas', 'Diagnósticos', 'Frases da carga'],
};
const EMPRESA_ATUAL = 'Distribuidora Exemplo';

function documento({ grupo, item, corpo, rodape = '', sobre = '', macuxi = false, script = '', quem = ['AS', 'Ana Souza'], soAdmin = null }) {
  const admin = macuxi ? PORTAL : soAdmin ?? ADMIN;
  if (macuxi) quem = ['LM', 'Lucas Moura'];
  const blocoGrupo = (g, itens) => {
    const aberto = g === grupo;
    const lista = aberto ? itens.map((i) => `<div class="item${i === item ? ' atual' : ''}">${i}</div>`).join('') : '';
    return `<div class="grupo"><span>${g}</span><span class="seta">${aberto ? '▾' : '▸'}</span></div>${lista}`;
  };
  const lateral = (macuxi ? '' : Object.entries(OPERACAO).map(([g, i]) => blocoGrupo(g, i)).join('') + '<div class="divisa-menu" role="separator"></div>') + Object.entries(admin).map(([g, i]) => blocoGrupo(g, i)).join('');
  const empresa = macuxi
    ? `<button class="seletor-empresa" data-menu="empresa" aria-haspopup="listbox"><span>${EMPRESA_ATUAL}<small class="mono">AM4821</small></span>${svgDesce}</button>`
    : `<div class="empresa">${EMPRESA_ATUAL}</div>`;
  const itensDoGrupo = (macuxi ? admin[grupo] : OPERACAO[grupo] ?? admin[grupo]) ?? [];
  const chips = itensDoGrupo.map((i) => `<span class="chip${i === item ? ' atual' : ''}">${i}</span>`).join('');
  const empMovel = macuxi ? `<span class="emp">${EMPRESA_ATUAL} ${svgDesce}</span>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${item}</title><link rel="stylesheet" href="base.css"><link rel="stylesheet" href="t0214.css"></head>
<body class="${rodape ? 'com-rodape' : ''}"><div class="shell">
<nav class="lateral" aria-label="Menu do backoffice"><div class="logo"><img src="${LOGO}" alt="Macuxi Força de Vendas">${empresa}</div>${lateral}</nav>
<nav class="topo-movel" aria-label="Menu do backoffice"><div class="l1"><img src="${LOGO}" alt="Macuxi Força de Vendas">${empMovel}<span class="avatar" style="width:32px;height:32px;border-radius:99px;background:#2B3743;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">${quem[0]}</span></div><div class="l2"><span class="gsel">${grupo} ▾</span>${chips}</div></nav>
<main><div class="usuario"><span class="avatar">${quem[0]}</span>${quem[1]}</div><div class="pagina">${corpo}</div></main>
</div>${rodape ? `<footer class="rodape-fixo" aria-label="Ações da página"><div class="dentro">${rodape}</div></footer>` : ''}${sobre}
<script>${script}</script></body></html>`;
}

/** Janela de cadastro da T-0213: média 640 / grande 960; a 390 px, tela cheia. `pe` = botões do rodapé (padrão Salvar e Cancelar). */
function janela({ titulo, sub = '', tam = 'media', abas: itens = [], ativa = 0, corpo, pe = pri('Salvar') + sec('Cancelar'), aviso = '' }) {
  const av = aviso ? `<p class="aviso-obr" role="alert">${svgErro}${aviso}</p>` : '';
  return `<div class="veu veu-janela"><div class="janela ${tam}" role="dialog" aria-modal="true" aria-labelledby="jan-t"><div class="topo"><div><h2 id="jan-t">${titulo}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="fechar" aria-label="Fechar">${svgX}</button></div>${itens.length ? abas(itens, ativa, 'abas-j') : ''}<div class="corpo">${corpo}</div><div class="pe">${pe}${av}</div></div></div>`;
}
function menuAberto(itens, alvo) {
  const html = itens.map((t) => `<div class="mi${t.startsWith('!') ? ' perigo' : ''}" role="menuitem">${t.replace(/^!/, '')}</div>`).join('');
  return `<div class="menu" role="menu" id="menu-aberto" data-alvo="${alvo}">${html}</div>`;
}
const SCRIPT_MENU = `const m=document.getElementById('menu-aberto');if(m){const b=[...document.querySelectorAll('[data-menu="'+m.dataset.alvo+'"]')].find(e=>e.offsetParent);b.classList.add('aberto');b.setAttribute('aria-expanded','true');const r=b.getBoundingClientRect();const h=m.offsetHeight;const w=Math.max(m.offsetWidth,r.width);let top=r.bottom+4;if(top+h>innerHeight-8)top=r.top-h-4;m.style.top=top+'px';m.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';}`;

/* ---------- dados ---------- */
const USUARIOS = [
  // nome, perfil, superior, acessa, código ERP, carteira (clientes)
  ['Ana Souza', 'Administrador', '—', true, '—'],
  ['Helena Castro', 'Gerente', '—', true, '0007'],
  ['Rafael Prado', 'Supervisor', 'Helena Castro', true, '0031'],
  ['Carlos Lima', 'Vendedor', 'Rafael Prado', true, '0142'],
  ['Júlia Nunes', 'Vendedor', 'Rafael Prado', true, '0188'],
  ['Otávio Reis', 'Vendedor', 'Rafael Prado', false, '0203'],
  ['Marta Ribeiro', 'Promotor', 'Rafael Prado', true, '—'],
  ['Diego Alves', 'Vendedor', 'Helena Castro', true, '0215'],
  ['Paula Dias', 'Administrativo', 'Helena Castro', true, '—'],
];
const temCarteira = (perfil) => perfil === 'Vendedor' || perfil === 'Promotor';
const nomeAv = (n, acessa = true) => `<span style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="nome-linha">${n}</span>${acessa ? '' : badge('neutral', 'Sem acesso')}</span>`;
const MENUS = {};
function acoesUsuario(u, i) {
  const itens = [...(temCarteira(u[1]) ? ['Transferir carteira'] : []), ...(u[3] ? ['Redefinir senha'] : []), '!Inativar'];
  MENUS[`u${i}`] = itens;
  return { p: link('Editar'), x: acoes(`u${i}`) };
}
const CLIENTES = [
  ['Mercadinho Bom Preço', 'Boa Vista', 'Semanal', 'Segunda'],
  ['Supermercado Caimbé', 'Boa Vista', 'Semanal', 'Terça'],
  ['Comercial Pricumã', 'Boa Vista', 'Quinzenal', 'Quarta'],
  ['Atacadão do Lavrado', 'Mucajaí', 'Mensal', 'Quinta'],
  ['Padaria Monte Roraima', 'Boa Vista', 'Semanal', 'Sexta'],
  ['Mercearia São Vicente', 'Cantá', 'Quinzenal', 'Segunda'],
];

/* ---------- telas ---------- */
const telas = {};

/* Empresa › Dados cadastrais */
telas['empresa-dados-cadastrais'] = documento({
  grupo: 'Empresa',
  item: 'Dados cadastrais',
  corpo:
    cab('Dados cadastrais') +
    `<div class="duas-col">${painel('', `<dl class="ficha"><dt>Razão social</dt><dd>Distribuidora Exemplo Ltda.</dd><dt>Nome fantasia</dt><dd>Distribuidora Exemplo</dd><dt>CNPJ</dt><dd class="num">12.345.678/0001-90</dd><dt>Endereço</dt><dd>Av. Ville Roy, 1200, Centro, Boa Vista, RR</dd><dt>Telefone</dt><dd>(95) 3623-0000</dd><dt>Fuso horário</dt><dd>Boa Vista (UTC−4)</dd><dt>Código</dt><dd class="mono">AM4821</dd></dl>`)}${painel('Logo', `<div style="height:96px;border:1px dashed #7A8593;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:20px;color:#1E3350">DISTRIBUIDORA EXEMPLO</div>`)}</div>`,
  rodape: pri('Editar'),
});

/* Empresa › Licenças */
const licencasCorpo =
  cab('Licenças') +
  `<div class="duas-col">${painel('Plano Profissional', `<dl class="ficha"><dt>Licenças em uso</dt><dd><b>23 de 25</b></dd><dt>Módulos</dt><dd><div class="chips">${['Vendedor', 'Catálogo', 'Gestor', 'Promotor', 'Integração'].map((m) => `<span class="chip-m">${m}</span>`).join('')}</div></dd></dl>`)}${painel('Apps', `<div class="nav-botoes">${sec('Baixar o Macuxi Campo')}${sec('Baixar o Macuxi Gestão')}</div>`)}</div>` +
  painel(
    'Módulos por usuário',
    tabela(
      [{ t: 'Usuário' }, { t: 'Vendedor', p: 2 }, { t: 'Catálogo', p: 2 }, { t: 'Gestor', p: 2 }, { t: 'Promotor', p: 2 }],
      USUARIOS.filter((u) => u[3]).map((u) => {
        const m = [['Vendedor', 'Supervisor', 'Gerente', 'Administrador'].includes(u[1]), true, ['Gerente', 'Supervisor', 'Administrador'].includes(u[1]), u[1] === 'Promotor' || u[1] === 'Administrador'];
        return { c: [nomeAv(u[0]), ...m.map(cx)], s: `<span>${['Vendedor', 'Catálogo', 'Gestor', 'Promotor'].filter((_, k) => m[k]).join(', ')}</span>`, p: '', x: '' };
      }),
      { acoesCol: false },
    ),
  );
telas['empresa-licencas'] = documento({ grupo: 'Empresa', item: 'Licenças', corpo: licencasCorpo, rodape: pri('Salvar') });

/* Empresa › Integração (abas API | Conector) */
const BASES = [
  ['Clientes', true, '30/11 15:40', ''],
  ['Produtos', true, '30/11 15:40', ''],
  ['Preços', true, '30/11 15:40', ''],
  ['Estoque', 'api', '30/11 15:52', ''],
  ['Títulos', true, '30/11 15:40', 'Com falha'],
  ['Vendedores', true, '30/11 15:40', ''],
  ['Formas de pagamento', false, '—', ''],
  ['Pedidos para o ERP', true, '30/11 15:47', ''],
];
function integracao(aba) {
  const conector = painel(
    'Conector',
    tabela([{ t: 'Identificador' }, { t: 'Versão', p: 3 }, { t: 'Último sinal', p: 2 }, { t: 'Fila', p: 3, n: 1 }], [{ c: ['<span class="mono">erp-01</span>', '2.4.1', '30/11/2026 15:52', '0'], s: '<span>Último sinal 30/11 15:52</span>', p: '', x: acoes('conector') }]),
  );
  MENUS.conector = ['Gerar nova chave', '!Desativar'];
  const enviar = (v) => (v === 'api' ? `<span class="enviar">${cx(false).replace('cx', 'cx" style="background:#ECEEF1;border-color:#C9CED5')}<span class="nota">Pela API</span></span>` : `<span class="enviar">${cx(v)}</span>`);
  const bases = painel(
    'Bases',
    tabela(
      [{ t: 'Base' }, ...(aba === 'conector' ? [{ t: 'Enviar' }] : [{ t: 'Credencial', p: 2 }]), { t: 'Última carga', p: 2 }, { t: 'Situação' }],
      BASES.filter((b) => (aba === 'conector' ? true : b[1] === 'api')).map((b, i) => {
        MENUS[`b${i}`] = ['Ver erros', 'Reprocessar', 'Histórico'];
        const meio = aba === 'conector' ? enviar(b[1]) : '<span class="mono">loja-web</span>';
        if (aba === 'conector' && b[1] === 'api') return { c: [b[0], meio, '', ''], s: '<span>Pela API</span>', p: '', x: '' };
        return { c: [b[0], meio, b[2], b[3] ? badge('danger', b[3]) : ''], s: aba === 'conector' ? (b[1] === 'api' ? '<span>Pela API</span>' : `<span class="enviar">${cx(b[1])}Enviar</span>`) + (b[3] ? badge('danger', b[3]) : '') : '', p: '', x: b[1] === false ? '' : b[3] ? acoes(`b${i}`) : link('Histórico') };
      }),
    ),
  );
  MENUS.cred = ['Bases', 'Gerar nova chave', '!Desativar'];
  const credenciais = painel('Credenciais', tabela([{ t: 'Identificador' }, { t: 'Pedidos', p: 2 }, { t: 'Último uso', p: 2 }], [{ c: ['<span class="mono">loja-web</span>', 'Não', '30/11/2026 15:52'], p: '', x: acoes('cred') }]));
  const guia = painel('Guia', `<div class="nav-botoes">${sec('Baixar o guia em PDF')}${link('OpenAPI 3.1')}</div>`);
  const corpo = cab('Integração') + abas(['API', 'Conector'], aba === 'api' ? 0 : 1) + (aba === 'conector' ? conector + bases : credenciais + bases + guia);
  return documento({ grupo: 'Empresa', item: 'Integração', corpo, rodape: aba === 'api' ? sec('Gerar credencial') : '' });
}
telas['empresa-integracao-conector'] = integracao('conector');
telas['empresa-integracao-api'] = integracao('api');

/* Acesso › Usuários: lista */
const usuariosCorpo =
  cab('Usuários') +
  `<div class="filtros">${busca('Buscar nome ou e-mail')}${sel('Perfil', 'Todos')}${sel('Acesso', 'Todos')}${sel('Situação', 'Ativos')}</div>` +
  tabela(
    [{ t: 'Nome' }, { t: 'Perfil' }, { t: 'Superior imediato', p: 2 }, { t: 'Código no ERP', p: 3 }],
    USUARIOS.map((u, i) => ({ c: [nomeAv(u[0], u[3]), u[1], u[2], u[4]], s: `<span>${u[1]}${u[2] !== '—' ? ` · ${u[2]}` : ''}</span>`, ...acoesUsuario(u, i) })),
  );
const rodapeUsuarios = `<button class="btn pri novo">+ Novo</button>`;
telas['usuarios-lista'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios });
telas['usuarios-acoes-aberto'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: menuAberto(MENUS.u3, 'u3'), script: SCRIPT_MENU });

/* Janela do usuário */
const ABAS_USUARIO = ['Dados', 'Equipe e expediente', 'Endereço', 'Módulos', 'Carteira'];
const dadosUsuario = ({ acessa = 0, erro = '' } = {}) =>
  grade(
    cf('Nome', 'Carlos Lima'),
    cf('E-mail', 'carlos.lima@exemplo.com.br', { op: acessa === 1 }),
    cf('Perfil', 'Vendedor', { sel: 1 }),
    cf('Acessa o sistema', '', { html: seg(['Sim', 'Não'], acessa, erro ? 'invalido' : ''), erro }),
    cf('Filial de cadastro', 'Boa Vista', { sel: 1 }),
    cf('Código no ERP', '0142', { op: 1 }),
  );
telas['usuario-janela-dados'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: janela({ titulo: 'Editar usuário', tam: 'grande', abas: ABAS_USUARIO, corpo: dadosUsuario() }) });
telas['usuario-janela-sem-licenca'] = documento({
  grupo: 'Acesso',
  item: 'Usuários',
  corpo: usuariosCorpo,
  rodape: rodapeUsuarios,
  sobre: janela({ titulo: 'Editar usuário', tam: 'grande', abas: ABAS_USUARIO, corpo: dadosUsuario({ acessa: 0, erro: 'Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças.' }).replace('Carlos Lima', 'Otávio Reis').replace('carlos.lima', 'otavio.reis').replace('0142', '0203'), aviso: 'Corrija o campo marcado e salve novamente' }),
});
const equipe = grade(
  cf('Superior imediato', 'Rafael Prado · Supervisor', { sel: 1 }),
  cf('Gerente', 'Helena Castro', { leitura: 1 }),
) +
  `<div class="bloco"><h3>Filiais de venda</h3><div class="grade"><span class="marcar">${cx(true)}Boa Vista</span><span class="marcar">${cx(false)}Rorainópolis</span></div></div>` +
  `<div class="bloco"><h3>Horário de almoço</h3><span class="marcar">${cx(true)}Padrão da empresa (12h às 13h)</span></div>`;
telas['usuario-janela-equipe'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: janela({ titulo: 'Editar usuário', tam: 'grande', abas: ABAS_USUARIO, ativa: 1, corpo: equipe }) });
const carteiraAba = `<div class="linha-topo"><span style="font-size:15px">212 clientes</span>${sec('Abrir a carteira')}</div>`;
telas['usuario-janela-carteira'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: janela({ titulo: 'Editar usuário', tam: 'grande', abas: ABAS_USUARIO, ativa: 4, corpo: carteiraAba }) });

/* Transferir carteira (janela média) */
const radio = (t, on, nota = '') => `<span class="radio"><i class="${on ? 'on' : ''}"></i>${t}${nota ? ` <span class="nota">${nota}</span>` : ''}</span>`;
const transferir = janela({
  titulo: 'Transferir carteira',
  sub: 'Carlos Lima',
  corpo:
    cf('O que fazer', '', { html: seg(['Transferir', 'Acrescentar', 'Retirar'], 0) }) +
    `<div class="cf">Clientes${radio('Todos (212)', true)}${radio('Escolher', false)}</div>` +
    cf('Para', 'Júlia Nunes · Vendedor', { sel: 1 }),
  pe: pri('Transferir 212 clientes') + sec('Cancelar'),
});
telas['transferir-carteira'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: transferir });
const acrescentar = janela({
  titulo: 'Transferir carteira',
  sub: 'Carlos Lima',
  corpo:
    cf('O que fazer', '', { html: seg(['Transferir', 'Acrescentar', 'Retirar'], 1) }) +
    busca('Buscar cliente', 'merc') +
    `<div class="escolha">${[
      ['Mercado Nova Cidade', true, 'Sem vendedor'],
      ['Mercantil Paricarana', true, 'Júlia Nunes'],
      ['Mercearia Sol Nascente', false, 'Otávio Reis'],
      ['Mercadão Caçari', true, 'Sem vendedor'],
    ]
      .map(([n, on, v]) => `<span class="op-c">${cx(on)}${n}<small>${v}</small></span>`)
      .join('')}</div>`,
  pe: pri('Acrescentar 3 clientes') + sec('Cancelar'),
});
/* Seletor "Para" aberto, com o supervisor logado (H5): só os vendedores da equipe dele, menos a origem. */
const transferirPara = janela({
  titulo: 'Transferir carteira',
  sub: 'Carlos Lima',
  corpo:
    cf('O que fazer', '', { html: seg(['Transferir', 'Acrescentar', 'Retirar'], 0) }) +
    `<div class="cf">Clientes${radio('Todos (212)', true)}${radio('Escolher', false)}</div>` +
    `<label class="cf">Para<span class="in campo sel" style="width:100%;height:42px">Escolha</span></label>` +
    `<div class="escolha" role="listbox" aria-label="Para">${['Júlia Nunes · Vendedor', 'Otávio Reis · Vendedor'].map((n) => `<span class="op-c" role="option">${n}</span>`).join('')}</div>`,
  pe: `<button class="btn pri" disabled style="opacity:.45">Transferir 212 clientes</button>` + sec('Cancelar'),
});
telas['transferir-carteira-acrescentar'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: acrescentar });

/* Parâmetros › Carteira */
const carteiraParam = (aba) => {
  if (aba === 0) {
    const corpo =
      cab('Carteira') +
      abas(['Clientes', 'Histórico'], 0) +
      `<div class="filtros">${sel('Vendedor ou promotor', 'Carlos Lima', '220px')}${busca('Buscar cliente')}</div>` +
      `<span class="contagem">212 clientes</span>` +
      tabela(
        [{ t: 'Cliente' }, { t: 'Cidade', p: 2 }, { t: 'Frequência', p: 2 }, { t: 'Dia', p: 2 }],
        CLIENTES.map((c) => ({
          c: [c[0], c[1], `<span class="sel-linha">${c[2]}</span>`, `<span class="sel-linha">${c[3]}</span>`],
          s: `<div class="sub-selects"><span class="sel-linha">${c[2]}</span><span class="sel-linha">${c[3]}</span></div>`,
          p: '',
          x: link('Retirar', 'perigo'),
        })),
      );
    return (o = {}) => documento({ grupo: 'Parâmetros', item: 'Carteira', corpo, rodape: sec('Exportar CSV') + pri('Transferir carteira'), ...o });
  }
  const H = [
    // quando, cliente, operação, outro vendedor ("de"/"para"; vazio = nenhum), por
    ['30/11/2026 14:10', 'Mercantil Paricarana', 'Acrescentado', 'de Júlia Nunes', 'Ana Souza'],
    ['28/11/2026 09:32', 'Comercial Pricumã', 'Transferido', 'de Otávio Reis', 'Ana Souza'],
    ['28/11/2026 09:32', 'Atacadão do Lavrado', 'Transferido', 'de Otávio Reis', 'Ana Souza'],
    ['21/11/2026 16:05', 'Mercearia Sol Nascente', 'Retirado', '', 'Paula Dias'],
    ['03/11/2026 08:00', 'Supermercado Caimbé', 'Acrescentado', '', 'Integração'],
  ];
  const corpo =
    cab('Carteira') +
    abas(['Clientes', 'Histórico'], 1) +
    `<div class="filtros">${sel('Vendedor ou promotor', 'Carlos Lima', '220px')}${sel('Período', 'Últimos 30 dias')}${busca('Buscar cliente')}</div>` +
    tabela(
      [{ t: 'Cliente' }, { t: 'Quando', nq: 1, p: 2 }, { t: 'Operação', p: 2 }, { t: 'Outro vendedor', p: 2 }, { t: 'Por', p: 3 }],
      H.map((h) => ({ c: [h[1], h[0], h[2], h[3] || '—', h[4]], s: `<span>${[h[0].slice(0, 10), h[2], h[3]].filter(Boolean).join(' · ')}</span>` })),
      { acoesCol: false },
    );
  return documento({ grupo: 'Parâmetros', item: 'Carteira', corpo, rodape: sec('Exportar CSV') });
};
const carteiraClientes = carteiraParam(0);
telas['parametros-carteira'] = carteiraClientes();
telas['parametros-carteira-historico'] = carteiraParam(1);
telas['transferir-carteira-para-aberto'] = carteiraClientes({ sobre: transferirPara, quem: ['RP', 'Rafael Prado'], soAdmin: { Parâmetros: ['Carteira'] } });

/* Plataforma (só o time Macuxi), com o seletor de empresa */
const EMPRESAS = [
  ['Distribuidora Exemplo', 'AM4821', 'Profissional', ''],
  ['Comercial Norte Peças', 'RR1093', 'Essencial', ''],
  ['Atacado Rio Branco', 'AC2210', 'Profissional', 'Em implantação'],
  ['Mercantil Solimões', 'AM5530', 'Essencial', 'Suspensa'],
];
const empresasCorpo =
  cab('Empresas') +
  `<div class="filtros">${busca('Buscar empresa ou código')}${sel('Situação', 'Todas')}</div>` +
  tabela(
    [{ t: 'Empresa' }, { t: 'Código', p: 2 }, { t: 'Plano', p: 2 }, { t: 'Situação' }],
    EMPRESAS.map((e, i) => {
      MENUS[`e${i}`] = e[3] === 'Suspensa' ? ['Reativar'] : ['Zerar dados', '!Suspender'];
      return { c: [`<span class="nome-linha">${e[0]}</span>`, `<span class="mono">${e[1]}</span>`, e[2], e[3] ? badge(e[3] === 'Suspensa' ? 'danger' : 'warning', e[3]) : ''], s: `<span class="mono">${e[1]}</span>`, p: link('Abrir'), x: e[3] === 'Suspensa' ? link('Reativar') : acoes(`e${i}`) };
    }),
  );
telas['plataforma-empresas'] = documento({ grupo: 'Plataforma', item: 'Empresas', corpo: empresasCorpo, rodape: '<button class="btn pri novo">+ Novo</button>', macuxi: true });
const listaEmpresas = `<div class="lista-empresas" role="listbox" aria-label="Empresa">${busca('Buscar empresa ou código')}${EMPRESAS.map((e, i) => `<div class="mi${i === 0 ? ' atual' : ''}" role="option" aria-selected="${i === 0}">${e[0]}<small class="mono">${e[1]}</small></div>`).join('')}</div>`;
telas['seletor-empresa-aberto'] = documento({ grupo: 'Empresa', item: 'Integração', corpo: integracao('conector').match(/<div class="pagina">([\s\S]*?)<\/div><\/main>/)[1], macuxi: true, sobre: listaEmpresas });

/* Menu a 390 px: folha com os grupos (o seletor "Grupo ▾" do topo) */
const folhaGrupos = (macuxi) => {
  const g = (n, atual) => `<div class="g${atual ? ' atual' : ''}">${n}<span>›</span></div>`;
  const adm = Object.keys(ADMIN).filter((n) => macuxi || n !== 'Plataforma');
  return `<div class="grupos-movel"><div class="folha" role="dialog" aria-label="Menu"><h2>Menu</h2>${Object.keys(OPERACAO).map((n) => g(n, false)).join('')}<div class="div" role="separator"></div>${adm.map((n) => g(n, n === 'Acesso')).join('')}</div></div>`;
};
telas['menu-390-grupos'] = documento({ grupo: 'Acesso', item: 'Usuários', corpo: usuariosCorpo, rodape: rodapeUsuarios, sobre: folhaGrupos(false) });

/* ---------- gravação e capturas ---------- */
for (const [nome, html] of Object.entries(telas)) writeFileSync(join(AQUI, `${nome}.html`), html);
const SO_390 = new Set(['menu-390-grupos']);
const navegador = await abrirNavegador();
const problemas = [];
for (const nome of Object.keys(telas)) {
  for (const largura of SO_390.has(nome) ? [390] : [1366, 390]) {
    const p = await navegador.newPage({ viewport: { width: largura, height: largura < 700 ? 844 : 768 }, deviceScaleFactor: 1 });
    await p.goto(pathToFileURL(join(AQUI, `${nome}.html`)).href);
    await p.waitForLoadState('load');
    await p.evaluate(SCRIPT_MENU);
    if (largura === 390) {
      const r = await p.evaluate(() => {
        const larg = document.documentElement.scrollWidth;
        const baixos = [...document.querySelectorAll('button, .seg span, .radio, .op-c, .gsel, .chip, .emp')]
          .filter((e) => e.offsetParent && !e.closest('.lateral') && !e.closest('.janela .topo') && !e.matches('.link-linha'))
          .map((e) => [e.textContent.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)])
          .filter(([, h]) => h < 44);
        return { larg, baixos };
      });
      if (r.larg > 390) problemas.push(`${nome} @390: largura ${r.larg} px (rolagem lateral)`);
      if (r.baixos.length) problemas.push(`${nome} @390: alvo abaixo de 44 px: ${JSON.stringify(r.baixos)}`);
    }
    // página sem nada aberto por cima: a janela do navegador cresce até o fim da página, e o rodapé fixo fica no fim, como ao rolar
    if (!(await p.$('.veu, .menu, .lista-empresas, .grupos-movel'))) {
      const h = await p.evaluate(() => document.documentElement.scrollHeight);
      await p.setViewportSize({ width: largura, height: Math.max(h, largura < 700 ? 844 : 768) });
    }
    await p.screenshot({ path: join(AQUI, `${nome}-${largura}.png`) });
    await p.close();
  }
}
await navegador.close();
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`ok: ${Object.keys(telas).length} telas`);
