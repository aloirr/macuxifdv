const fs=require('fs'),path=require('path');const {chromium}=require('playwright');
const L='/home/user/macuxifdv/docs/legal/';
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const inl=s=>esc(s).replace(/\*\*(.+?)\*\*/g,(m,a)=>a.startsWith('[PREENCHER')?`<mark>${a}</mark>`:`<strong>${a}</strong>`).replace(/\[(.+?)\]\((.+?)\)/g,'<a href="$2">$1</a>');
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
function md(src){const ln=src.split('\n');let h='',toc=[],title='',meta='',i=0;
 while(i<ln.length){let l=ln[i];
  if(l.startsWith('# ')){title=l.slice(2);i++;continue}
  if(l.startsWith('**Versão')){meta=inl(l);i++;continue}
  if(l.startsWith('> ')){i++;continue} // nota de modelo: fica só no PR/MD
  if(l.startsWith('## ')){const t=l.slice(3);const id=slug(t);toc.push([id,t]);h+=`<h2 id="${id}">${inl(t)}</h2>`;i++;continue}
  if(l.startsWith('### ')){h+=`<h3>${inl(l.slice(4))}</h3>`;i++;continue}
  if(l.startsWith('|')){const rows=[];while(i<ln.length&&ln[i].startsWith('|')){rows.push(ln[i]);i++}
   const cells=r=>r.split('|').slice(1,-1).map(c=>c.trim());let t='<div class="tb"><table><thead><tr>'+cells(rows[0]).map(c=>`<th>${inl(c)}</th>`).join('')+'</tr></thead><tbody>';
   for(const r of rows.slice(2))t+='<tr>'+cells(r).map(c=>`<td>${inl(c)}</td>`).join('')+'</tr>';h+=t+'</tbody></table></div>';continue}
  if(/^\s*- /.test(l)){h+='<ul>';while(i<ln.length&&/^\s*- /.test(ln[i])){let it=ln[i].replace(/^- /,'');i++;let sub='';while(i<ln.length&&/^  - /.test(ln[i])){sub+=`<li>${inl(ln[i].replace(/^  - /,''))}</li>`;i++}h+=`<li>${inl(it)}${sub?'<ul>'+sub+'</ul>':''}</li>`}h+='</ul>';continue}
  if(l.trim()===''){i++;continue}
  let p=l;i++;while(i<ln.length&&ln[i].trim()&&!/^(#|\||- |> )/.test(ln[i])){p+=' '+ln[i];i++}h+=`<p>${inl(p)}</p>`}
 return {h,toc,title,meta}}
const css=`*{box-sizing:border-box}body{margin:0;background:#f8f6f1;color:#16202a;font:16px/1.65 system-ui,'Segoe UI',Roboto,sans-serif}
header.topo{background:#fff;border-bottom:1px solid #dfe2e6}header .in{max-width:1120px;margin:0 auto;padding:14px 24px;display:flex;align-items:center;justify-content:space-between}
header img{height:32px}header nav a{color:#1e3350;font-weight:600;font-size:14px;margin-left:20px;text-decoration:none;padding:12px 0;display:inline-block}header nav a.on{text-decoration:underline;text-underline-offset:6px;text-decoration-color:#f59a52;text-decoration-thickness:2px}
.grade{max-width:1120px;margin:0 auto;padding:40px 24px 64px;display:grid;grid-template-columns:260px minmax(0,72ch);gap:56px;justify-content:center}
aside{position:sticky;top:24px;align-self:start;font-size:14px;line-height:1.4}aside p{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#4a5562;margin:0 0 10px}
aside ol{list-style:none;margin:0;padding:0;border-left:2px solid #dfe2e6}aside li a{display:block;padding:7px 12px;color:#34404d;text-decoration:none;margin-left:-2px;border-left:2px solid transparent}aside li a.on{color:#1e3350;font-weight:600;border-left-color:#f59a52}
h1{font-size:32px;line-height:1.2;margin:0 0 8px;color:#1e3350}.meta{color:#4a5562;font-size:14px;margin:0 0 32px}.meta strong{font-weight:600}
h2{font-size:20px;line-height:1.3;margin:40px 0 12px;color:#1e3350;scroll-margin-top:24px}h3{font-size:17px;margin:28px 0 8px}p,li{margin:0 0 12px}ul{padding-left:22px}
a{color:#1e3350;font-weight:600}mark{background:#fff1d6;color:#7a4f00;padding:0 3px;border-radius:3px;font-weight:600}
.tb{overflow-x:auto;margin:0 0 16px}table{border-collapse:collapse;width:100%;font-size:14px;line-height:1.45;background:#fff}th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid #dfe2e6}th{background:#eceef1;font-weight:600}
footer.rp{border-top:1px solid #dfe2e6;text-align:center;font-size:12px;color:#4a5562;padding:16px}footer.rp a{display:inline-flex;min-height:44px;align-items:center}
details{display:none}
@media(max-width:900px){.grade{grid-template-columns:minmax(0,1fr);padding:24px 16px 48px;gap:0}aside{display:none}h1{font-size:26px}
 details{display:block;background:#fff;border:1px solid #dfe2e6;border-radius:8px;margin:0 0 24px;font-size:15px}details summary{padding:12px 16px;min-height:44px;font-weight:600;color:#1e3350;cursor:pointer}
 header .in{padding:10px 16px}header img{height:26px}header nav a{margin-left:14px;font-size:13px}}`;
function pagina(prod,doc,ativa){const {h,toc,title,meta}=md(fs.readFileSync(L+`${prod}-${doc}.md`,'utf8'));
 const logo=prod==='fdv'?'/home/user/macuxifdv/docs/marca/ativos/2026-11-12-v1/macuxi-logo-positivo.svg':'/home/user/macuxierp/docs/marca/ativos/2026-11-22-v1/macuxi-erp-a-positivo.svg';
 const lg='data:image/svg+xml;base64,'+fs.readFileSync(logo).toString('base64');
 const lis=toc.map(([id,t],k)=>`<li><a href="#${id}"${k===0?' class="on"':''}>${esc(t)}</a></li>`).join('');
 return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body>
<header class="topo"><div class="in"><img src="${lg}" alt="Macuxi"><nav><a href="/termos" class="${ativa==='termos'?'on':''}">Termos de uso</a><a href="/privacidade" class="${ativa==='priv'?'on':''}">Privacidade</a></nav></div></header>
<div class="grade"><aside><p>Nesta página</p><ol>${lis}</ol></aside><main><h1>${esc(title.split(' — ')[0])}</h1><p class="meta">${meta}</p>
<details><summary>Nesta página</summary></details>${h}</main></div>
<footer class="rp">© 2026 Macuxi · <a href="/termos">Termos de uso</a> · <a href="/privacidade">Política de privacidade</a></footer></body></html>`}
(async()=>{const b=await chromium.launch();
 for(const prod of ['fdv','erp'])for(const [doc,at,nome] of [['politica-de-privacidade','priv','privacidade'],['termos-de-uso','termos','termos']]){
  const html=pagina(prod,doc,at);fs.writeFileSync(`${prod}-${nome}.html`,html);
  for(const w of [1366,390]){const p=await b.newPage({viewport:{width:w,height:w===1366?900:844},deviceScaleFactor:1});
   await p.setContent(html);await p.screenshot({path:`${prod}-${nome}-${w}.png`});
   await p.screenshot({path:`${prod}-${nome}-${w}-inteira.png`,fullPage:true});await p.close()}}
 await b.close()})();
