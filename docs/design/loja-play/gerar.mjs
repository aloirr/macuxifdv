// T-0221 (Play Store, PS1): imagens da ficha da loja do Macuxi Campo e do Macuxi Gestão. Dados fictícios.
// Gera, nesta pasta: ícone 512×512 de cada app (a partir de docs/marca/ativos/2026-11-12-v1/icone-*-1024.png, o mesmo
// arquivo de apps/mobile/assets/images/icone-*.png), banner 1024×500 de cada app e 4 capturas 1080×1920 de cada app
// (viewport 405×720 em escala 8/3; 405 dp é perto dos 412 dp do aparelho do dono), com o HTML-fonte ao lado de cada PNG. Cores e medidas: packages/ui/src/mobile/tokens.ts
// (marca v1, docs/marca/manual.md). Uso, a partir da raiz do repositório: node docs/design/loja-play/gerar.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { abrirNavegador } from '../_comum/navegador.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const ATIVOS = '../../marca/ativos/2026-11-12-v1';
const CAP = join(AQUI, 'capturas');
mkdirSync(CAP, { recursive: true });

// ---------- tokens (packages/ui/src/mobile/tokens.ts) ----------
const CSS = `:root{--ground:#F8F6F1;--surface:#fff;--ink:#16202A;--ink2:#4A5562;--ink3:#5B6673;--line:#DFE2E6;--lineSoft:#ECEEF1;
--accent:#1E3350;--accentSoft:#DFE2E6;--grafico:#C2540A;--faixa:#1E3350;--faixaSub:#C9CED5;--solClaro:#F59A52;
--success:#1D6B4F;--successBg:#E2F1EA;--warning:#7A4F00;--warningInk:#5C3B00;--warningBg:#FFF1D6;--danger:#A8261B;--dangerBg:#FDE8E6;
--neutralBg:#ECEEF1;--neutralInk:#34404D}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:405px;height:720px;overflow:hidden}
body{font-family:system-ui,'Segoe UI',Roboto,-apple-system,sans-serif;color:var(--ink);background:var(--ground);display:flex;flex-direction:column;font-variant-numeric:tabular-nums}
.faixa-loja{height:84px;flex:none;background:var(--ground);display:flex;align-items:center;justify-content:center;padding:0 20px;text-align:center;border-bottom:1px solid var(--line)}
.faixa-loja b{font-size:20px;line-height:26px;font-weight:700;color:var(--ink)}
.app{flex:1;display:flex;flex-direction:column;overflow:hidden;background:var(--ground)}
.st{height:24px;flex:none;background:var(--faixa);color:#fff;font-size:12px;font-weight:600;display:flex;justify-content:space-between;align-items:center;padding:0 16px}
.fx{background:var(--faixa);padding:6px 20px 14px;flex:none;display:flex;align-items:center;gap:8px}
.fx>div{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0}
.fx .v{color:var(--faixaSub);font-size:14px;font-weight:500;height:28px;display:flex;align-items:center}
.fx .t{color:#fff;font-size:22px;line-height:28px;font-weight:700}
.fx .s{color:var(--faixaSub);font-size:14px}
.fx .fr{color:var(--solClaro);font-size:14px;font-weight:700;font-style:italic;margin-top:4px}
.selo{height:32px;padding:0 12px;border-radius:999px;border:1px solid #3A4D68;color:var(--faixaSub);font-size:14px;display:flex;align-items:center;gap:6px;flex:none}
.corpo{flex:1;overflow:hidden;padding:14px 20px 0;display:flex;flex-direction:column;gap:12px}
.cartao{background:var(--surface);border:1px solid var(--line);border-radius:14px}
.pad{padding:14px;display:flex;flex-direction:column;gap:8px}
.h2{font-size:18px;font-weight:700}
.rot{font-size:12px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;color:var(--ink2)}
.sub{font-size:14px;color:var(--ink2)}.small{font-size:12px;color:var(--ink2)}
.forte{font-size:16px;font-weight:600}
.barra{height:6px;border-radius:3px;background:var(--lineSoft);overflow:hidden}.barra i{display:block;height:100%;background:var(--grafico)}
.tres{display:flex}.tres>div{flex:1;display:flex;flex-direction:column;gap:2px}.tres b{font-size:18px;font-weight:600}
.lin{display:flex;align-items:center;gap:10px;min-height:56px;padding:8px 14px;border-bottom:1px solid var(--lineSoft)}
.lin:last-child{border-bottom:0}.lin>.m{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.lin .n{font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip{height:24px;border-radius:999px;padding:0 10px;font-size:12px;font-weight:600;display:inline-flex;align-items:center;flex:none;white-space:nowrap}
.ok{background:var(--successBg);color:var(--success)}.av{background:var(--warningBg);color:var(--warningInk)}.ac{background:var(--accentSoft);color:var(--accent)}.ne{background:var(--neutralBg);color:var(--neutralInk)}.er{background:var(--dangerBg);color:var(--danger)}
.btn{height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;gap:10px;font-size:16px;font-weight:600}
.btn.sync{background:var(--ink);color:#fff}
.abas{height:64px;flex:none;background:#fff;border-top:1px solid var(--line);display:flex}
.abas span{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:12px;font-weight:500;color:var(--ink2);white-space:nowrap}
.abas span.on{color:var(--accent);font-weight:600}
.abas svg{width:22px;height:22px}
svg{flex:none}`;

// ícones de traço (mesmo desenho do kit: 2 px, cantos redondos)
const P = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  doc: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 3.5h6v3H9zM8.5 11h7M8.5 15h7"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  sync: '<path d="M20 12a8 8 0 0 1-14 5.3M4 12A8 8 0 0 1 18 6.7"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  busca: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  filtro: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  seta: '<path d="M9 5l7 7-7 7"/>',
  nav: '<path d="M3 11l18-8-8 18-2-8z"/>',
  voltar: '<path d="M15 5l-7 7 7 7"/>',
};
const ic = (n, cor = 'currentColor', t = 22) =>
  `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${cor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;

const status = (h) => `<div class="st"><span>${h}</span><span>4G ▮▮▮ 86%</span></div>`;
const ABAS_CAMPO = [['home', 'Início'], ['pin', 'Rota'], ['users', 'Clientes'], ['doc', 'Pedidos'], ['target', 'Performance'], ['menu', 'Mais']];
const ABAS_GESTAO = [['home', 'Início'], ['users', 'Equipe'], ['check', 'Aprovações'], ['bell', 'Alertas']];
const abas = (lista, on) => `<div class="abas">${lista.map(([i, r]) => `<span class="${r === on ? 'on' : ''}">${ic(i)}${r}</span>`).join('')}</div>`;
const pagina = (titulo, faixa, app) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title><style>${CSS}</style><body>
${faixa ? `<div class="faixa-loja"><b>${faixa}</b></div>` : ''}<div class="app">${app}</div></body></html>`;

// ---------- Campo ----------
const campo1 = pagina('Campo · Início', 'Sua meta e seus pedidos logo ao abrir', `${status('07:30')}
<div class="fx"><div><span class="s">Segunda, 7 de dezembro</span><span class="t">Bom dia, Ana</span><span class="fr">Cada visita é uma chance de vender.</span></div>${ic('bell', '#fff', 24)}</div>
<div class="corpo">
 <div class="cartao pad"><span class="h2">Recados</span><div><div class="forte">Prioridade da semana</div><div class="sub">Foco na linha de cafés.</div></div></div>
 <div class="cartao pad"><span class="h2">Meta do mês · 46%</span><div class="barra"><i style="width:46%"></i></div>
  <div class="tres"><div><b>5 de 15</b><span class="small">Positivação</span></div><div><b>3 de 8</b><span class="small">Visitas</span></div><div><b>38%</b><span class="small">Cobertura</span></div></div></div>
 <div class="cartao pad"><span class="h2">Pedidos</span>
  <div style="display:flex;justify-content:space-between" class="sub"><span style="color:var(--ink)">Orçamentos</span><b style="color:var(--ink)">1 · R$ 310</b></div>
  <div style="display:flex;justify-content:space-between" class="sub"><span style="color:var(--ink)">A faturar</span><b style="color:var(--ink)">4 · R$ 2.846</b></div></div>
 <div style="flex:1"></div>
 <div style="display:flex;flex-direction:column;gap:6px;padding-bottom:10px"><div class="btn sync">${ic('sync', '#fff')}Sincronizar</div><span class="small" style="text-align:center">Última sincronização 07:28 · 0 na fila</span></div>
</div>${abas(ABAS_CAMPO, 'Início')}`);

const parada = (n, nome, meta, dir, estado) => {
  const marca =
    estado === 'feita'
      ? `<span style="width:28px;height:28px;border-radius:50%;background:var(--successBg);display:flex;align-items:center;justify-content:center">${ic('check', '#1D6B4F', 16)}</span>`
      : `<span style="width:28px;height:28px;border-radius:50%;${estado === 'prox' ? 'background:var(--ink);color:#fff' : 'border:2px solid var(--ink2);color:var(--ink)'};display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600">${n}</span>`;
  return `<div class="lin">${marca}<div class="m"><span class="n">${nome}</span><span class="small">${meta}</span></div>${dir}</div>`;
};
const MAPA = `<div class="cartao" style="height:180px;position:relative;overflow:hidden;background:#ECEEF1;border-color:#C9CED5">
<svg width="100%" height="180" viewBox="0 0 365 180" preserveAspectRatio="none" style="position:absolute;inset:0"><g stroke="#fff" stroke-width="10" fill="none"><path d="M0 120 L320 90"/><path d="M90 0 L120 170"/><path d="M220 0 L240 170"/><path d="M0 40 L320 55"/></g>
<polyline points="40,100 100,50 170,90 230,30 290,80 335,28" fill="none" stroke="#1E3350" stroke-width="3" stroke-dasharray="0" stroke-linejoin="round"/>
<g font-family="system-ui,Roboto,sans-serif" font-size="12" font-weight="600" text-anchor="middle">
<circle cx="40" cy="100" r="11" fill="#1D6B4F"/><text x="40" y="104" fill="#fff">1</text>
<circle cx="100" cy="50" r="11" fill="#1D6B4F"/><text x="100" y="54" fill="#fff">2</text>
<circle cx="170" cy="90" r="12" fill="#16202A"/><text x="170" y="94" fill="#fff">3</text>
<circle cx="230" cy="30" r="11" fill="#fff" stroke="#16202A" stroke-width="2"/><text x="230" y="34" fill="#16202A">4</text>
<circle cx="290" cy="80" r="11" fill="#fff" stroke="#16202A" stroke-width="2"/><text x="290" y="84" fill="#16202A">5</text>
<circle cx="335" cy="28" r="11" fill="#fff" stroke="#16202A" stroke-width="2"/><text x="335" y="32" fill="#16202A">6</text></g></svg>
<span style="position:absolute;left:10px;bottom:10px;height:40px;padding:0 14px;border-radius:12px;background:#fff;border:1px solid #7A8593;display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600">${ic('nav', '#16202A', 16)}Ir para a parada 3</span></div>`;
const checkin = `<span style="font-size:14px;font-weight:600;color:var(--accent)">Check-in</span>`;
const campo2 = pagina('Campo · Rota', 'A rota do dia, com check-in em cada cliente', `${status('09:05')}
<div class="fx"><div><span class="t">Rota de hoje</span><span class="s">6 visitas · 2 feitas · 38 km</span></div></div>
<div class="corpo">${MAPA}
 <div class="cartao" style="overflow:hidden">
 ${parada(1, 'Mercado Exemplo', 'Nº 000015 · R$ 812 · 07:40', ic('seta', '#4A5562', 18), 'feita')}
 ${parada(2, 'Padaria Exemplo', 'Sem pedido · Preço alto', ic('seta', '#4A5562', 18), 'feita')}
 ${parada(3, 'Atacado Modelo', 'Próxima · 09:30 · 2,4 km', checkin, 'prox')}
 ${parada(4, 'Mercearia Fictícia', '10:30 · Nunca comprou', checkin, '')}
 ${parada(5, 'Supermercado Demonstração', '11:30 · Curva A', checkin, '')}
 </div></div>${abas(ABAS_CAMPO, 'Rota')}`);

const PROD = (n, cod, sku, preco, est, tom, cor) => `<div class="cartao" style="padding:10px;display:flex;flex-direction:column;gap:6px">
<div style="height:76px;border-radius:10px;background:#ECEEF1;display:flex;align-items:center;justify-content:center"><span style="width:44px;height:44px;border-radius:10px;background:${cor}"></span></div>
<span style="font-size:14px;font-weight:600;line-height:18px;height:36px;overflow:hidden">${n}</span>
<span class="small">${cod} · Marca Exemplo</span>
<span style="font-family:ui-monospace,'Roboto Mono',monospace;font-size:12px;color:var(--ink)">${sku}</span>
<span style="font-size:18px;font-weight:600">${preco}</span><span class="chip ${tom}" style="align-self:flex-start">Estoque: ${est}</span></div>`;
const campo3 = pagina('Campo · Catálogo', 'Catálogo com preço e estoque na mão', `${status('09:40')}
<div class="fx"><div><span class="t">Catálogo</span><span class="s">Sua filial: Centro · 1.284 produtos</span></div><span class="selo">${ic('sync', '#C9CED5', 16)}09:38</span></div>
<div class="corpo">
 <div style="display:flex;gap:8px"><div class="cartao" style="flex:1;height:48px;display:flex;align-items:center;gap:8px;padding:0 12px;border-color:#7A8593">${ic('busca', '#4A5562', 20)}<span style="color:var(--ink3);font-size:16px">Código, marca, descrição…</span></div><div class="cartao" style="width:48px;height:48px;display:flex;align-items:center;justify-content:center">${ic('filtro', '#16202A', 22)}</div></div>
 <div style="display:flex;gap:6px;white-space:nowrap;overflow:hidden;margin-right:-20px">${['Todos', 'Mercearia', 'Bebidas', 'Limpeza', 'Higiene'].map((c, i) => `<span style="height:36px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;font-size:14px;font-weight:${i ? 500 : 600};${i ? 'border:1px solid #7A8593;background:#fff' : 'background:var(--accentSoft);color:var(--accent)'}">${c}</span>`).join('')}</div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
 ${PROD('Café torrado e moído 500 g', '1020', 'CAF.0500', 'R$ 18,90', 42, 'ok', '#8B5E3C')}
 ${PROD('Arroz tipo 1 5 kg', '2011', 'ARZ.5000', 'R$ 27,40', 0, 'er', '#E8E1CF')}
 ${PROD('Detergente neutro 500 ml', '3105', 'DET.0500', 'R$ 2,79', 120, 'ok', '#9FC5A8')}
 ${PROD('Biscoito recheado 140 g', '4033', 'BIS.0140', 'R$ 3,15', 64, 'ok', '#C9A27A')}
 </div></div>${abas(ABAS_CAMPO, 'Mais')}`);

const etapa = (nome, s) => {
  const m =
    s === 'feita'
      ? `<span style="width:20px;height:20px;border-radius:50%;background:#7FD1A8;display:flex;align-items:center;justify-content:center">${ic('check', '#1E3350', 13)}</span>`
      : s === 'atual'
        ? `<span style="width:20px;height:20px;border-radius:50%;border:2px solid #F59A52;display:flex;align-items:center;justify-content:center"><i style="width:8px;height:8px;border-radius:50%;background:#F59A52"></i></span>`
        : `<span style="width:20px;height:20px;border-radius:50%;border:2px solid #3A4D68"></span>`;
  return `<div style="display:flex;align-items:center;gap:10px;height:32px;font-size:14px;color:${s === 'falta' ? '#C9CED5' : '#fff'};font-weight:${s === 'atual' ? 600 : 400}">${m}${nome}</div>`;
};
const campo4 = pagina('Campo · Sincronização', 'Funciona sem internet e sincroniza depois', `<div class="st" style="background:#1E3350">${'<span>06:30</span><span>4G ▮▮▮ 90%</span>'}</div>
<div style="flex:1;background:#1E3350;display:flex;flex-direction:column;align-items:center;padding:56px 32px 0">
 <img src="${ATIVOS}/macuxi-logo-empilhado-negativo.svg" style="width:136px" alt="Macuxi">
 <span style="color:#C9CED5;font-size:16px;margin-top:18px">Olá, Ana</span>
 <div style="flex:1"></div>
 <div style="width:100%;display:flex;flex-direction:column;gap:8px;padding-bottom:28px">
  <div style="display:flex;justify-content:space-between;color:#fff;font-size:14px"><span>Etapa 4 de 5 · Pedidos e metas</span><b>82%</b></div>
  <div style="height:6px;border-radius:3px;background:#3A4D68;overflow:hidden"><i style="display:block;width:82%;height:100%;background:#F59A52"></i></div>
  <div style="margin-top:8px">${etapa('Envio do que ficou no aparelho', 'feita')}${etapa('Clientes e rota', 'feita')}${etapa('Catálogo e preços', 'feita')}${etapa('Pedidos e metas', 'atual')}${etapa('Fotos e materiais', 'falta')}</div>
 </div></div>`);

// ---------- Gestão ----------
const SELO_G = `<span class="selo">${ic('sync', '#C9CED5', 16)}10:12</span>`;
const membro = (nome, det, chip, tom) => `<div class="lin"><div class="m"><span class="n">${nome}</span><span class="small">${det}</span></div><span class="chip ${tom}">${chip}</span></div>`;
const ind = (v, r, cor) => `<div><b style="font-size:18px;font-weight:700;${cor ? `color:${cor}` : ''}">${v}</b><span class="small">${r}</span></div>`;
const gestao1 = pagina('Gestão · Equipe', 'Quem está em visita, em rota ou sem check-in', `${status('10:14')}
<div class="fx"><div><span class="t">Equipe</span></div>${SELO_G}</div>
<div class="corpo">
 <div style="display:flex;justify-content:flex-end"><span style="height:44px;padding:0 14px;border-radius:12px;border:1px solid #7A8593;background:#fff;display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600">${ic('target', '#16202A', 18)}Ranking</span></div>
 <div class="cartao pad" style="gap:10px">
  <div class="tres">${ind('3', 'Em visita', '#1D6B4F')}${ind('2', 'Em rota', '#1E3350')}${ind('1', 'Sem check-in', '#5C3B00')}</div>
  <div class="tres">${ind('R$ 9.480', 'Vendas hoje')}${ind('14/30', 'Visitas')}${ind('47%', 'Cobertura')}</div>
  <span class="small">Meta do mês: 52% atingido</span></div>
 <div class="cartao" style="overflow:hidden">
 ${membro('Ana Exemplo', '3/8 visitas', 'Em visita', 'ok')}
 ${membro('Bruno Exemplo', '2/6 visitas', 'Em rota', 'ac')}
 ${membro('Carla Exemplo', '4/7 visitas', 'Em visita', 'ok')}
 ${membro('Davi Exemplo', '0/5 visitas', 'Sem check-in', 'av')}
 ${membro('Elisa Exemplo', '6 lojas', 'Em visita', 'ok')}
 </div></div>${abas(ABAS_GESTAO, 'Equipe')}`);

const rk = (p, n, v) => `<div class="lin" style="min-height:48px"><span style="width:28px;text-align:center;font-size:18px;font-weight:700">${p}</span><span class="n" style="flex:1">${n}</span><span class="forte">${v}</span></div>`;
const chipR = (t, on) => `<span style="height:36px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;font-size:14px;font-weight:${on ? 600 : 500};${on ? 'background:var(--accentSoft);color:var(--accent)' : 'border:1px solid #7A8593;background:#fff'}">${t}</span>`;
const gestao2 = pagina('Gestão · Ranking', 'Ranking da equipe por indicador e período', `${status('10:20')}
<div class="fx"><div><span class="v">${ic('voltar', '#C9CED5', 16)} Equipe</span><span class="t">Ranking</span></div>${SELO_G}</div>
<div class="corpo">
 <div style="display:flex;gap:6px">${chipR('Hoje')}${chipR('Semana')}${chipR('Mês', true)}</div>
 <div style="display:flex;gap:6px;white-space:nowrap;overflow:hidden;margin-right:-20px">${chipR('Vendas', true)}${chipR('Pedidos')}${chipR('Positivados')}${chipR('Ticket médio')}</div>
 <span class="small">Base: pedidos aprovados</span>
 <div class="cartao" style="overflow:hidden">
 ${rk(1, 'Carla Exemplo', 'R$ 48.900')}${rk(2, 'Ana Exemplo', 'R$ 41.250')}${rk(3, 'Bruno Exemplo', 'R$ 36.700')}${rk(4, 'Davi Exemplo', 'R$ 29.180')}${rk(5, 'Fábio Exemplo', 'R$ 22.430')}${rk(6, 'Gabi Exemplo', 'R$ 18.060')}
 </div></div>${abas(ABAS_GESTAO, 'Equipe')}`);

const tl = (a, b) => `<div style="display:flex;justify-content:space-between;font-size:14px"><span>${a}</span><b style="font-weight:600">${b}</b></div>`;
const gestao3 = pagina('Gestão · Trajeto do dia', 'O trajeto do dia de quem está em campo', `${status('10:24')}
<div class="fx"><div><span class="v">${ic('voltar', '#C9CED5', 16)} Equipe</span><span class="t">Ana Exemplo</span><span class="s">Vendedor</span></div></div>
<div class="corpo">
 <div class="cartao pad">${tl('Vendido no mês', 'R$ 41.250')}${tl('Meta', 'R$ 84.000')}${tl('Atingido', '49%')}</div>
 <div class="cartao pad"><span class="h2">Trajeto do dia</span>
  <div style="border-radius:18px;overflow:hidden;background:#ECEEF1;border:1px solid #C9CED5;height:200px">
  <svg width="100%" height="200" viewBox="0 0 320 200"><polyline points="24,170 40,140 36,110 80,94 120,84 158,92 196,70 226,36 254,56 290,88" fill="none" stroke="#1E3350" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="170" r="7" fill="#fff" stroke="#1E3350" stroke-width="3"/><circle cx="290" cy="88" r="8" fill="#1E3350"/></svg></div>
  ${tl('Primeiro ponto', '07:38')}${tl('Último ponto', '10:21')}${tl('Percorrido', '18,6 km')}</div>
</div>${abas(ABAS_GESTAO, 'Equipe')}`);

const ap = (cli, valor, det, chip, tom) => `<div style="padding:14px 16px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--line);background:#fff">
<div style="display:flex;justify-content:space-between;gap:8px"><span class="forte">${cli}</span><span class="forte">${valor}</span></div><span class="sub">${det}</span>
<div style="display:flex;justify-content:space-between;align-items:center;min-height:44px"><span class="chip ${tom}">${chip}</span><span style="font-size:14px;font-weight:600;color:var(--accent)">Decidir</span></div></div>`;
const gestao4 = pagina('Gestão · Aprovações', 'Pedidos para aprovar, com o motivo', `${status('10:30')}
<div class="fx"><div><span class="t">Aprovações</span><span class="s">3 aguardando</span></div>${SELO_G}</div>
<div style="flex:1;overflow:hidden;padding-top:12px">
 ${ap('Mercado Exemplo', 'R$ 2.480,00', 'Nº 000021 · Crédito disponível R$ 1.880,00', 'Vence hoje', 'av')}
 ${ap('Padaria Exemplo', 'R$ 1.150,00', 'Nº 000020 · Desconto 12%', '1 dia útil', 'ne')}
 ${ap('Atacado Modelo', 'R$ 3.720,00', 'Nº 000019 · Inadimplente há 12 dias', '2 dias úteis', 'ne')}
</div>${abas(ABAS_GESTAO, 'Aprovações')}`);

// ---------- banners 1024×500 (sem transparência) ----------
const banner = (app, fundo, logo, cor, sub, linha) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Banner ${app}</title><style>
*{margin:0;box-sizing:border-box}html,body{width:1024px;height:500px;overflow:hidden}
body{background:${fundo};font-family:system-ui,'Segoe UI',Roboto,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px}
.marca{display:flex;align-items:center;gap:56px}.marca img{height:92px}.div{width:2px;height:72px;background:${linha}}
.app{font-size:56px;font-weight:700;color:${cor}}p{font-size:28px;font-weight:400;color:${sub}}</style><body>
<div class="marca"><img src="${ATIVOS}/${logo}" alt="Macuxi Força de Vendas"><span class="div"></span><span class="app">${app}</span></div>
<p>${app === 'Campo' ? 'Pedido, rota e check-in na rua, mesmo sem internet' : 'A equipe de vendas na palma da mão'}</p></body></html>`;

// ---------- ícone 512 a partir do 1024 do manual ----------
const icone = (arq) => `<!doctype html><html><style>*{margin:0}html,body{width:512px;height:512px;overflow:hidden}img{display:block;width:512px;height:512px}</style><body><img src="${ATIVOS}/${arq}"></body></html>`;

const browser = await abrirNavegador();
async function foto(arqHtml, html, w, h, escala, png) {
  writeFileSync(arqHtml, html);
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: escala });
  await page.goto(pathToFileURL(arqHtml).href);
  await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = r))))));
  await page.screenshot({ path: png, omitBackground: false });
  await page.close();
  console.log(png.replace(AQUI + '/', ''));
}
const CAPTURAS = { 'campo-1-inicio': campo1, 'campo-2-rota': campo2, 'campo-3-catalogo': campo3, 'campo-4-sincronizacao': campo4, 'gestao-1-equipe': gestao1, 'gestao-2-ranking': gestao2, 'gestao-3-trajeto': gestao3, 'gestao-4-aprovacoes': gestao4 };
for (const [nome, html] of Object.entries(CAPTURAS)) {
  // as capturas ficam em capturas/: o caminho dos ativos sobe um nível a mais
  await foto(join(CAP, `${nome}.html`), html.replaceAll(`${ATIVOS}/`, `../${ATIVOS}/`), 405, 720, 1080 / 405, join(CAP, `${nome}.png`));
}
await foto(join(AQUI, 'banner-campo.html'), banner('Campo', '#1E3350', 'macuxi-logo-negativo-azul-noite.svg', '#fff', '#C9CED5', '#3A4D68'), 1024, 500, 1, join(AQUI, 'banner-campo-1024x500.png'));
await foto(join(AQUI, 'banner-gestao.html'), banner('Gestão', '#F8F6F1', 'macuxi-logo-positivo.svg', '#16202A', '#4A5562', '#DFE2E6'), 1024, 500, 1, join(AQUI, 'banner-gestao-1024x500.png'));
await foto(join(AQUI, 'icone-campo.html'), icone('icone-campo-1024.png'), 512, 512, 1, join(AQUI, 'icone-campo-512.png'));
await foto(join(AQUI, 'icone-gestao.html'), icone('icone-gestao-1024.png'), 512, 512, 1, join(AQUI, 'icone-gestao-512.png'));
await browser.close();
