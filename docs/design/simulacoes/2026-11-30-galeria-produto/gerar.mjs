// Simulação da T-0205 (galeria de fotos do produto, v1.0.45; RF-CAT-03, RF-CAT-07, RF-CAT-08): ficha do produto no app (390)
// e gaveta "Editar produto" do BKO (1366 e 390). Spec: docs/design/galeria-produto-v1045.md. Dados fictícios.
// Uso, a partir da raiz do repositório: node docs/design/simulacoes/2026-11-30-galeria-produto/gerar.mjs
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gerarPranchas } from '../../_comum/navegador.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PRONTO = `<script>document.fonts.ready.then(()=>{document.body.dataset.info='{"conflitos":[]}';document.body.dataset.pronto='1'})</script>`;
const NOME = 'Pastilha de freio dianteira Gol G5';
const COD = '980';
const COD_PROD = 'PAF.1434';
const LOGO = '../../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-grafite.svg';

// ---------- fotos fictícias do produto (SVG, fundo claro de estúdio) ----------
const svg = (corpo, fundo = '#FFFFFF') => `<svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="400" fill="${fundo}"/>${corpo}</svg>`;
const FOTOS = [
  // 1. caixa
  svg(`<polygon points="90,130 250,100 330,140 170,170" fill="#C9D3DE"/><polygon points="90,130 170,170 170,310 90,270" fill="#2E4A6B"/><polygon points="170,170 330,140 330,280 170,310" fill="#3F6390"/><text x="250" y="222" font-family="system-ui,sans-serif" font-size="26" font-weight="800" fill="#fff" text-anchor="middle" transform="rotate(-10 250 222)">TRAVEX</text><text x="250" y="252" font-family="system-ui,sans-serif" font-size="14" fill="#DDE6F0" text-anchor="middle" transform="rotate(-10 250 252)">${COD}</text><ellipse cx="210" cy="330" rx="140" ry="12" fill="#000" opacity=".08"/>`),
  // 2. par de pastilhas
  svg(`<g><path d="M70 150 q80-50 160 0 v90 q-80-30-160 0z" fill="#5B6673"/><path d="M80 165 q70-40 140 0 v62 q-70-24-140 0z" fill="#2B2F33"/></g><g transform="translate(110 70)"><path d="M70 150 q80-50 160 0 v90 q-80-30-160 0z" fill="#6E7883"/><path d="M80 165 q70-40 140 0 v62 q-70-24-140 0z" fill="#33383D"/></g><ellipse cx="220" cy="345" rx="150" ry="10" fill="#000" opacity=".08"/>`),
  // 3. lateral
  svg(`<rect x="70" y="170" width="260" height="22" rx="4" fill="#7A8593"/><rect x="80" y="192" width="240" height="40" rx="6" fill="#2B2F33"/><rect x="150" y="150" width="16" height="22" fill="#7A8593"/><rect x="234" y="150" width="16" height="22" fill="#7A8593"/><ellipse cx="200" cy="262" rx="140" ry="9" fill="#000" opacity=".08"/>`),
  // 4. etiqueta
  svg(`<rect x="70" y="110" width="260" height="180" rx="8" fill="#fff" stroke="#C9CED5" stroke-width="2"/><text x="92" y="150" font-family="system-ui,sans-serif" font-size="20" font-weight="700" fill="#16202A">TRAVEX ${COD}</text><text x="92" y="176" font-family="system-ui,sans-serif" font-size="13" fill="#4A5562">Pastilha dianteira · 1 jogo</text>${Array.from({ length: 34 }, (_, i) => `<rect x="${92 + i * 6.5}" y="196" width="${i % 3 ? 2.5 : 4}" height="60" fill="#16202A"/>`).join('')}<text x="200" y="276" font-family="ui-monospace,monospace" font-size="12" fill="#16202A" text-anchor="middle">7891234500980</text>`),
  // 5. aplicada no freio
  svg(`<circle cx="190" cy="210" r="130" fill="#9AA3AD"/><circle cx="190" cy="210" r="110" fill="#B7BEC6"/><circle cx="190" cy="210" r="42" fill="#7A8593"/>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(190 + 22 * Math.cos((a * Math.PI) / 180)).toFixed(1)}" cy="${(210 + 22 * Math.sin((a * Math.PI) / 180)).toFixed(1)}" r="6" fill="#4A5562"/>`).join('')}<path d="M250 90 q90 40 90 120 q0 80 -90 120 l-20 -40 q60 -30 60 -80 q0 -50 -60 -80z" fill="#A8261B"/>`, '#E9EAE6'),
];

// ícones no traço do kit (foto/galeria, fechar, setas, mais, lixeira, voltar)
const I = {
  foto: (c = '#5B6673', t = 28) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 8"/></svg>`,
  fechar: (c = '#fff', t = 22) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  esq: (c = '#fff') => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`,
  dir: (c = '#fff') => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`,
  mais: (c = '#16202A') => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  lixo: (c = '#A8261B') => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`,
  voltar: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#C9CED5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`,
};

// ---------- App (390): ficha do produto ----------
const CSS_APP = `*{box-sizing:border-box;margin:0}
body{font-family:system-ui,'Segoe UI',Roboto,-apple-system,sans-serif;background:#F8F6F1;color:#16202A;width:390px;height:844px;display:flex;flex-direction:column;overflow:hidden;font-variant-numeric:tabular-nums}
.st{height:28px;background:#1E3350;color:#fff;font-size:12px;font-weight:600;display:flex;justify-content:space-between;align-items:center;padding:0 16px;flex:none}
.fx{background:#1E3350;padding:4px 16px 14px;display:flex;flex-direction:column;gap:2px;flex:none}
.fx .v{color:#C9CED5;font-size:14px;height:40px;display:flex;align-items:center;gap:4px}
.fx h1{color:#fff;font-size:22px;line-height:28px;font-weight:700}
.fx .s{color:#C9CED5;font-size:14px;margin-top:4px}.fx .s b{color:#fff;font-size:16px}
.corpo{flex:1;overflow:hidden;padding:14px 16px 0;display:flex;flex-direction:column;gap:12px}
.gal{position:relative;width:100%;aspect-ratio:4/3;border-radius:16px;overflow:hidden;background:#fff;border:1px solid #DFE2E6;flex:none}
.gal svg{display:block;width:100%;height:100%}
.gal.vazia{background:#ECEEF1;display:flex;align-items:center;justify-content:center}
.gal.vazia svg{width:40px;height:40px}
.pos{position:absolute;right:10px;bottom:10px;height:28px;padding:0 10px;border-radius:999px;background:rgba(22,32,42,.78);color:#fff;font-size:14px;font-weight:600;display:flex;align-items:center}
.cx{background:#fff;border:1px solid #DFE2E6;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px;flex:none}
.rot{font-size:14px;font-weight:600;color:#4A5562}
.preco{font-size:22px;font-weight:600}
.est{display:flex;justify-content:space-between;align-items:center;border-top:1px solid #ECEEF1;padding-top:10px}
.ce{display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:999px;font-size:14px;font-weight:600;background:#E2F1EA;color:#1D6B4F}
.sec{height:48px;padding:0 16px;border-radius:12px;border:1px solid #C9CED5;background:#fff;display:flex;align-items:center;font-weight:600;font-size:16px}
.btn{height:52px;border-radius:14px;background:#1E3350;color:#fff;font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center;flex:none}
.barra{height:64px;background:#fff;border-top:1px solid #DFE2E6;display:flex;flex:none}
.barra span{flex:1;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:500;color:#4A5562}
.barra span.on{color:#1E3350;font-weight:700}`;

function ficha(titulo, galeria) {
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>T-0205 · App · ${titulo}</title><style>${CSS_APP}</style><body>
<div class="st"><span>09:40</span><span>4G 80%</span></div>
<div class="fx"><span class="v">${I.voltar} Catálogo</span><h1>${NOME}</h1><span class="s">980 · Travex · <b>${COD_PROD}</b></span><span class="s">PC · EAN 7891234500980</span></div>
<div class="corpo">
${galeria}
<div class="cx"><div><div class="rot">Preço</div><div class="preco">R$ 86,40</div></div><div class="est"><span class="ce">Estoque: 17</span><span class="sec">Por filial</span></div></div>
<div class="btn">Adicionar ao orçamento</div>
</div>
<div class="barra"><span>Início</span><span>Rota</span><span>Clientes</span><span>Pedidos</span><span class="on">Mais</span></div>
${PRONTO}</body></html>`;
  return [html, 390, 844];
}

function visorApp() {
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>T-0205 · App · ampliar</title><style>*{box-sizing:border-box;margin:0}
body{font-family:system-ui,'Segoe UI',Roboto,-apple-system,sans-serif;background:#16202A;color:#fff;width:390px;height:844px;display:flex;flex-direction:column;font-variant-numeric:tabular-nums}
.st{height:28px;color:#fff;font-size:12px;font-weight:600;display:flex;justify-content:space-between;align-items:center;padding:0 16px}
.topo{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 20px}
.n{font-size:14px;font-weight:600;color:#fff;flex:none}
.meio{flex:1;display:flex;align-items:center}.meio svg{display:block;width:390px;height:390px}
</style><body>
<div class="st"><span>09:41</span><span>4G 80%</span></div>
<div class="topo"><span aria-label="Fechar" style="width:44px;height:44px;display:flex;align-items:center;justify-content:center;margin-left:-11px">${I.fechar()}</span><span class="n">2 de 5</span></div>
<div class="meio">${FOTOS[1]}</div>
${PRONTO}</body></html>`;
  return [html, 390, 844];
}

// ---------- BKO: gaveta "Editar produto" (Drawer de 560 px; tela toda no celular) ----------
const CSS_BKO = `*{box-sizing:border-box;margin:0}
body{font-family:system-ui,'Segoe UI',Roboto,-apple-system,sans-serif;background:#F8F6F1;color:#16202A;display:flex;position:relative;overflow:hidden;font-variant-numeric:tabular-nums}
.menu{width:240px;background:#16202A;color:#C9CED5;padding:20px 12px;display:flex;flex-direction:column;gap:4px;font-size:15px;flex-shrink:0}
.brand{display:flex;flex-direction:column;align-items:flex-start;padding:0 8px 16px}.brand img{display:block;height:28px;width:auto}.brand span{font-size:12px;line-height:16px;color:#C9CED5;margin-top:18px;padding:0;border-radius:0}
.menu .g{color:#F59A52;font-size:12px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;padding:10px 10px 4px}
.menu span{padding:6px 10px 6px 20px;border-radius:8px}.menu span.on{background:#2B3743;color:#fff;font-weight:600}
main{flex:1;padding:28px 32px;display:flex;flex-direction:column;gap:16px}
main h1{font-size:24px;font-weight:700}
.abas{display:flex;gap:8px}.aba{height:36px;padding:0 14px;border-radius:10px;border:1px solid #C9CED5;background:#fff;font-size:14px;font-weight:600;display:flex;align-items:center}.aba.on{background:#1E3350;color:#fff;border-color:#1E3350}
.tab{background:#fff;border:1px solid #DFE2E6;border-radius:16px;overflow:hidden}
.tab div{display:grid;grid-template-columns:110px 1fr 140px 120px;gap:12px;padding:0 16px;height:48px;align-items:center;border-bottom:1px solid #ECEEF1;font-size:14px}
.tab div:first-child{font-weight:600;color:#4A5562;font-size:13px}
.veu{position:absolute;inset:0;background:rgba(22,32,42,.35);display:flex;justify-content:flex-end}
.gav{width:560px;max-width:100%;height:100%;background:#F8F6F1;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.25)}
.gcab{display:flex;align-items:center;justify-content:space-between;padding:16px 24px;border-bottom:1px solid #DFE2E6;background:#fff}
.gcab h2{font-size:18px;font-weight:700}
.x{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center}
.gcorpo{flex:1;overflow:hidden;padding:20px 24px;display:flex;flex-direction:column;gap:20px;position:relative}
.idt{font-size:15px;font-weight:600}.idt code{font-family:ui-monospace,monospace}
h3{font-size:15px;font-weight:600}
.sec{display:flex;flex-direction:column;gap:12px;position:relative}
.grade{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.ft{position:relative;aspect-ratio:1/1;border-radius:12px;border:1px solid #DFE2E6;background:#fff;overflow:hidden;cursor:grab}
.ft svg{display:block;width:100%;height:100%}
.selo{position:absolute;left:8px;top:8px;height:24px;padding:0 8px;border-radius:8px;background:#DFE2E6;color:#1E3350;font-size:12px;font-weight:600;display:flex;align-items:center}
.add{aspect-ratio:1/1;border-radius:12px;border:1.5px dashed #7A8593;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:14px;font-weight:600;color:#16202A}
.ft.vaga{border:2px dashed #1E3350;background:#ECEEF1}
.ft.erguida{position:absolute;transform:rotate(-3deg);box-shadow:0 12px 28px rgba(22,32,42,.3);border:2px solid #1E3350;cursor:grabbing;z-index:3}
.campo{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}
.campo div{height:76px;border:1px solid #C9CED5;border-radius:10px;background:#fff;padding:10px 12px;font-size:15px;font-weight:400;line-height:20px}
.grod{display:flex;justify-content:flex-end;gap:8px;padding:14px 24px;border-top:1px solid #DFE2E6;background:#fff}
.btn{height:44px;border-radius:10px;padding:0 20px;font-size:15px;font-weight:600;display:inline-flex;align-items:center;gap:8px;border:1px solid #C9CED5;background:#fff;color:#16202A;white-space:nowrap}
.btn.p{background:#1E3350;color:#fff;border-color:#1E3350}
.btn.d{color:#A8261B}
.amp{position:absolute;inset:0;background:rgba(22,32,42,.94);z-index:5;display:flex;flex-direction:column;color:#fff}
.acab{display:flex;align-items:center;justify-content:flex-end;gap:16px;padding:16px 24px}
.adir{display:flex;align-items:center;gap:16px;font-size:15px;font-weight:600;color:#fff;flex:none}
.adir span{color:#fff}
.afechar{width:44px;height:44px;border-radius:10px;border:1px solid #C9CED5;display:flex;align-items:center;justify-content:center}
.ameio{flex:1;display:flex;align-items:center;justify-content:center;gap:24px;min-height:0}
.palco{border-radius:8px;overflow:hidden;background:#fff;flex:none}.palco svg{display:block;width:100%;height:100%}
.lado{width:48px;height:48px;border-radius:24px;background:rgba(255,255,255,.14);border:1px solid #C9CED5;display:flex;align-items:center;justify-content:center;flex:none}
.arod{display:flex;justify-content:center;gap:8px;padding:16px 24px 28px}
.arod .btn{border-color:#fff}`;

function menuELista() {
  const linhas = [
    ['980', NOME, 'Travex', 'R$ 86,40'],
    ['981', 'Pastilha de freio traseira Gol G5', 'Travex', 'R$ 74,90'],
    ['1022', 'Disco de freio ventilado Gol G5', 'Freiomax', 'R$ 189,00'],
    ['1107', 'Fluido de freio DOT 4 500 ml', 'Rodaflex', 'R$ 32,50'],
    ['1210', 'Sapata de freio Uno 1.0', 'Pastec', 'R$ 58,00'],
    ['1318', 'Cilindro mestre de freio Palio', 'Travex', 'R$ 312,00'],
    ['1402', 'Flexível de freio dianteiro Fox', 'Freiomax', 'R$ 44,70'],
  ];
  return `<nav class="menu"><div class="brand"><img src="${LOGO}" height="28" alt="Macuxi Força de Vendas"><span>Distribuidora Exemplo</span></div><span class="g">Vendas</span><span>Pedidos</span><span>Clientes</span><span class="g">Produtos</span><span class="on">Catálogo</span><span>Marcas</span><span>Tabelas de preço</span><span>Fotos em lote</span></nav>
<main><h1>Catálogo</h1><div class="abas"><span class="aba on">Produtos</span><span class="aba">Sinônimos</span><span class="aba">Buscas sem resultado</span></div>
<div class="tab"><div><span>Código</span><span>Produto</span><span>Marca</span><span>Preço</span></div>
${linhas.map((r) => `<div><span>${r[0]}</span><span>${r[1]}</span><span>${r[2]}</span><span>${r[3]}</span></div>`).join('')}</div></main>`;
}

function gaveta({ estreita = false, ordenando = false } = {}) {
  // ordenando: a 4ª foto (etiqueta) erguida a caminho da 2ª posição; a vaga marca onde ela cai
  const ordem = ordenando ? [0, 'vaga', 1, 2, 4] : [0, 1, 2, 3, 4];
  const tiles = ordem
    .map((i, k) => (i === 'vaga' ? `<div class="ft vaga" aria-hidden="true"></div>` : `<div class="ft" role="button" aria-label="Foto ${k + 1} de 5">${FOTOS[i]}${k === 0 ? '<span class="selo">Principal</span>' : ''}</div>`))
    .join('');
  const lado = estreita ? 104 : 150;
  const erguida = ordenando ? `<div class="ft erguida" role="button" aria-label="Foto 4 de 5, arrastando" style="width:${lado}px;height:${lado}px;left:${estreita ? 150 : 210}px;top:${estreita ? 60 : 90}px">${FOTOS[3]}</div>` : '';
  return `<div class="veu"><div class="gav">
<div class="gcab"><h2>Editar produto</h2><span class="x" aria-label="Fechar">${I.fechar('#16202A')}</span></div>
<div class="gcorpo">
<p class="idt"><code>980</code> · ${NOME}</p>
<section class="sec" aria-label="Fotos"><h3>Fotos</h3><div class="grade">${tiles}<div class="add" role="button">${I.mais()}Adicionar</div></div>${erguida}</section>
<section class="sec"><h3>Conteúdo da ficha</h3><label class="campo">Descrição <div>Jogo com 4 pastilhas de cerâmica para o eixo dianteiro.</div></label><label class="campo">Argumentos de venda (um por linha, até 10)<div>Baixo ruído<br>Menos pó nas rodas</div></label></section>
</div>
<div class="grod"><span class="btn">Cancelar</span><span class="btn p">Salvar</span></div>
</div></div>`;
}

function bkoGaleria(w, h, opc = {}) {
  const estreita = w < 600;
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>T-0205 · BKO · ${opc.ordenando ? 'ordenar' : 'fotos do produto'}</title><style>${CSS_BKO}body{width:${w}px;height:${h}px}${estreita ? '.gcorpo{padding:16px}.grade{gap:8px}.grod{padding:12px 16px}.gcab{padding:12px 16px}' : ''}</style><body>
${estreita ? '' : menuELista()}${gaveta({ estreita, ...opc })}
${PRONTO}</body></html>`;
  return [html, w, h];
}

function bkoAmpliar(w, h) {
  const estreita = w < 600;
  const lado = estreita ? 358 : 560;
  const meio = estreita
    ? `<div style="display:flex;flex-direction:column;align-items:center;gap:16px"><div class="palco" style="width:${lado}px;height:${lado}px">${FOTOS[1]}</div><div style="display:flex;gap:16px"><span class="lado" aria-label="Foto anterior">${I.esq()}</span><span class="lado" aria-label="Próxima foto">${I.dir()}</span></div></div>`
    : `<span class="lado" aria-label="Foto anterior">${I.esq()}</span><div class="palco" style="width:${lado}px;height:${lado}px">${FOTOS[1]}</div><span class="lado" aria-label="Próxima foto">${I.dir()}</span>`;
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>T-0205 · BKO · ampliar</title><style>${CSS_BKO}body{width:${w}px;height:${h}px}${estreita ? '.acab{padding:12px 16px}.arod{padding:16px}.arod .btn{flex:1;justify-content:center}' : ''}</style><body>
${estreita ? '' : menuELista()}${gaveta({ estreita })}
<div class="amp" role="dialog" aria-label="Foto 2 de 5"><div class="acab"><div class="adir"><span>2 de 5</span><span class="afechar" aria-label="Fechar">${I.fechar()}</span></div></div>
<div class="ameio">${meio}</div>
<div class="arod"><span class="btn d">${I.lixo()}Remover</span><span class="btn">Tornar principal</span></div></div>
${PRONTO}</body></html>`;
  return [html, w, h];
}

await gerarPranchas(AQUI, {
  '01-app-ficha-galeria': ficha('galeria', `<div class="gal" role="button" aria-label="Foto 1 de 5. Ampliar">${FOTOS[0]}<span class="pos">1 de 5</span></div>`),
  '02-app-ampliar': visorApp(),
  '03-bko-fotos-produto': bkoGaleria(1366, 820),
  '03-bko-fotos-produto-390': bkoGaleria(390, 844),
  '04-bko-ampliar': bkoAmpliar(1366, 820),
  '04-bko-ampliar-390': bkoAmpliar(390, 844),
  '05-app-foto-nao-baixada': ficha('foto não baixada', `<div class="gal vazia" role="img" aria-label="Foto 2 de 5">${I.foto('#5B6673', 40)}<span class="pos">2 de 5</span></div>`),
  '06-bko-ordenar': bkoGaleria(1366, 820, { ordenando: true }),
  '06-bko-ordenar-390': bkoGaleria(390, 844, { ordenando: true }),
});
