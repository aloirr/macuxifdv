// Simulação do aviso de sessão por inatividade (T-0211, ADR 0079, RN-CORE-82). designer-ux, 30/11/2026.
// Spec: docs/design/v1044-sessao-inatividade.md. Tokens iguais a docs/design/telas/telas.css (packages/ui, marca v1).
// Uso: node docs/design/simulacoes/v1044-sessao/gerar.mjs (CHROMIUM=<caminho> troca o navegador). Saída: os PNGs nesta pasta
// (escala 2). Só dados fictícios.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..', '..', '..', '..');
const LOGO = readFileSync(join(RAIZ, 'docs/marca/ativos/2026-11-12-v1/macuxi-logo-negativo-azul-noite.svg'), 'utf8').replace('<svg ', '<svg class="logo" ');

// textos (os mesmos de packages/ui/src/comum/aviso-de-sessao.ts e do SDK, ADR 0079 D5)
const T = {
  titulo: 'Sua sessão vai expirar',
  inatividade: (r) => `Ela termina em <b>${r}</b> por falta de uso.`,
  teto: (r) => `Ela termina em <b>${r}</b> pelo limite de tempo. Salve o que estiver fazendo.`,
  continuar: 'Continuar',
  entendi: 'Entendi',
  expirouInatividade: 'Sua sessão expirou por inatividade.',
  expirouTeto: 'Sua sessão chegou ao limite de tempo. Entre novamente.',
};
const EMAIL = 'ana.souza@exemplo.com.br';

const ic = {
  relogio: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  alerta: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/></svg>',
  olho: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

const CSS = `
:root{--ground:#F8F6F1;--surface:#FFFFFF;--ink:#16202A;--ink2:#4A5562;--ink3:#5B6673;--line:#DFE2E6;--field:#7A8593;
--accent:#1E3350;--accentInk:#1E3350;--faixa:#1E3350;--faixaTexto:#C9CED5;--warning:#7A4F00;--warningBg:#FFF1D6;}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--ground);color:var(--ink);font-family:system-ui,"Segoe UI",Roboto,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
/* fundo: uma tela do BKO qualquer (Pedidos), só para dar contexto ao véu */
.bko{display:flex;height:100vh}
.menu{width:232px;background:var(--faixa);padding:16px 14px;display:flex;flex-direction:column;gap:6px;flex:none}
.menu svg.logo{width:110px;height:auto;margin:4px 6px 18px}
.menu .item{height:36px;border-radius:8px;background:rgba(255,255,255,.06)}
.menu .item.ativo{background:rgba(255,255,255,.16)}
.conteudo{flex:1;padding:28px 32px;display:flex;flex-direction:column;gap:16px;min-width:0}
.conteudo h1{margin:0;font-size:24px}
.linha{height:44px;border-bottom:1px solid var(--line);background:var(--surface)}
.tabela{border:1px solid var(--line);border-radius:12px;overflow:hidden}
.topo390{height:56px;background:var(--faixa);display:flex;align-items:center;padding:0 16px}
.topo390 svg.logo{width:96px;height:auto}
.estreita{display:flex;flex-direction:column;height:100vh}
.estreita .conteudo{padding:20px 16px}
/* aviso de sessão */
.veu{position:fixed;inset:0;background:rgba(22,32,42,.45);display:flex;align-items:center;justify-content:center;padding:16px}
.veu.folha{align-items:flex-end;padding:32px 0 0}
.dialogo{width:100%;max-width:400px;background:var(--surface);border-radius:16px;box-shadow:0 20px 40px rgba(22,32,42,.25)}
.folha .dialogo{max-width:none;border-radius:16px 16px 0 0}
.dialogo .cab{display:flex;gap:12px;align-items:flex-start;padding:20px 20px 4px}
.dialogo .cab svg{flex:none;margin-top:3px;color:var(--warning)}
.dialogo h2{margin:0;font-size:20px;line-height:28px;font-weight:700}
.dialogo p{margin:6px 0 0;font-size:15px;line-height:22px}
.dialogo p b{font-variant-numeric:tabular-nums;font-weight:600}
.dialogo .acoes{display:flex;padding:16px 20px 20px}
.btn{height:42px;border-radius:12px;background:var(--accent);color:#fff;font-weight:600;font-size:15px;display:flex;align-items:center;justify-content:center;padding:0 18px;min-width:160px}
.folha .btn{width:100%;height:44px}
/* Entrar (BKO e portal) */
.web{padding:64px 16px 0;display:flex;flex-direction:column;align-items:center;min-height:100vh}
.web.estreito{padding-top:40px}
.col{width:100%;max-width:400px;display:flex;flex-direction:column;gap:20px}
.col.portal{max-width:440px}
.marca{display:flex;align-items:center;gap:14px;background:var(--faixa);border-radius:12px;padding:14px}
.marca svg.logo{width:104px;height:auto;display:block}
.marca .sep{width:1px;height:24px;background:rgba(201,206,213,.4)}
.marca .area{font-size:15px;font-weight:700;color:var(--faixaTexto)}
.cartao{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px}
.form{display:flex;flex-direction:column;gap:20px}
.cartao .form{gap:16px}
.form h1{margin:0;font-size:24px}
.campo{display:flex;flex-direction:column;gap:4px}
.campo .rot{font-size:13px;font-weight:600}
.campo .inp{height:44px;border:1px solid var(--field);border-radius:12px;background:var(--surface);display:flex;align-items:center;padding:0 12px;font-size:15px}
.campo .inp.foco{outline:2px solid var(--accent);outline-offset:1px}
.campo .inp .olho{margin-left:auto;color:var(--ink2);display:flex}
.notice{display:flex;gap:8px;align-items:flex-start;border-radius:10px;padding:10px 12px;font-size:15px;line-height:21px;background:var(--warningBg);color:var(--warning)}
.notice svg{flex:none;margin-top:3px}
.grupo{display:flex;flex-direction:column;gap:4px}
.grupo .btn{width:100%}
.link{min-height:44px;display:flex;align-items:center;font-size:15px;font-weight:600;color:var(--accentInk)}
.pequeno{font-size:12px;line-height:17px;color:var(--ink2)}
.rodape{display:flex;justify-content:center;gap:6px;font-size:12px;color:var(--ink2);padding:24px 16px 12px;min-height:44px}
`;

const fundoBko = (estreito) =>
  estreito
    ? `<div class="estreita"><div class="topo390">${LOGO}</div><div class="conteudo"><h1>Pedidos</h1><div class="tabela">${'<div class="linha"></div>'.repeat(9)}</div></div></div>`
    : `<div class="bko"><div class="menu">${LOGO}${'<div class="item"></div>'.repeat(3)}<div class="item ativo"></div>${'<div class="item"></div>'.repeat(5)}</div>
       <div class="conteudo"><h1>Pedidos</h1><div class="tabela">${'<div class="linha"></div>'.repeat(12)}</div></div></div>`;

const aviso = (motivo, relogio, estreito) => `<div class="veu${estreito ? ' folha' : ''}"><div class="dialogo" role="alertdialog">
  <div class="cab">${ic.relogio}<div><h2>${T.titulo}</h2><p>${motivo === 'teto' ? T.teto(relogio) : T.inatividade(relogio)}</p></div></div>
  <div class="acoes"><div class="btn">${motivo === 'teto' ? T.entendi : T.continuar}</div></div>
</div></div>`;

const entrar = (area, texto, { portal = false, estreito = false } = {}) => {
  const form = `<div class="form">
    <h1>Entrar</h1>
    <div class="notice">${ic.alerta}<span>${texto}</span></div>
    <div class="campo"><span class="rot">E-mail</span><div class="inp">${EMAIL}</div></div>
    <div class="campo"><span class="rot">Senha</span><div class="inp foco"><span class="olho">${ic.olho}</span></div></div>
    <div class="grupo"><div class="btn">Entrar</div><div class="link">Esqueci a senha</div></div>
    ${portal ? '' : '<span class="pequeno">Vendedores e promotores usam o app Macuxi Campo; supervisores, o Macuxi Gestão.</span>'}
  </div>`;
  return `<div class="web${estreito ? ' estreito' : ''}"><div class="col${portal ? ' portal' : ''}">
    <div class="marca">${LOGO.replace('class="logo"', 'class="logo"')}<span class="sep"></span><span class="area">${area}</span></div>
    ${portal ? `<div class="cartao">${form}</div>` : form}
  </div><div class="rodape"><span>© 2026 Macuxi</span></div></div>`;
};

const M = { w: 390, h: 844 };
const D = { w: 1366, h: 768 };
const TELAS = [
  ['bko-aviso-inatividade-1366', D, fundoBko(false) + aviso('inatividade', '1:59', false)],
  ['bko-aviso-inatividade-390', M, fundoBko(true) + aviso('inatividade', '1:59', true)],
  ['bko-aviso-teto-1366', D, fundoBko(false) + aviso('teto', '1:59', false)],
  ['bko-entrar-inatividade-1366', D, entrar('Backoffice', T.expirouInatividade)],
  ['bko-entrar-inatividade-390', M, entrar('Backoffice', T.expirouInatividade, { estreito: true })],
  ['bko-entrar-teto-1366', D, entrar('Backoffice', T.expirouTeto)],
  ['config-entrar-teto-1366', D, entrar('Portal de implantação', T.expirouTeto, { portal: true })],
];

const pagina = (corpo) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${corpo}</body></html>`;

const navegador = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [nome, tam, corpo] of TELAS) {
  const ctx = await navegador.newContext({ viewport: { width: tam.w, height: tam.h }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.setContent(pagina(corpo), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: join(AQUI, `${nome}.png`) });
  await ctx.close();
  console.log(nome);
}
await navegador.close();
