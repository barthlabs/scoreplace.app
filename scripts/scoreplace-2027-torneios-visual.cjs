#!/usr/bin/env node
'use strict';
// Render sintético da lista real. Não acessa Firebase nem a rede.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('playwright');
process.chdir(path.resolve(__dirname, '..'));
const data = [
  {id:'t1',name:'Campeonato Regional de Beach Tennis com Nome Muito Comprido para Verificação',sport:'Beach Tennis',venueName:'Arena Central de São José dos Campos',startDate:'2026-12-28',format:'Liga',status:'active',isPublic:true,competitorsCount:16,competitorsCountVersion:2},
  {id:'t2',name:'TorneioSemEspacosMuitoCompridoParaVerificarQuebraDeLinha',sport:'Tênis',isPublic:true,status:'finished'},
  {id:'t3',name:'Torneio sem detalhes',isPublic:true}
];
const query = {
  where() { return this; },
  limit() { return this; },
  async get() { return {size:data.length,forEach:f=>data.forEach(d=>f({id:d.id,data:()=>({...d})}))}; }
};
const window = {
  location:{hash:'#todos-torneios'}, _spCor:x=>x,
  _safeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'),
  _t:k=>({'status.finished':'Encerrado','status.open':'Inscrições abertas','status.active':'Em andamento','status.closed':'Inscrições encerradas'}[k]||k),
  _enrollmentOpenState:t=>({open:t.status!=='finished'}),
  FirestoreDB:{db:{collection(){return query;}}}, AppStore:{currentUser:null}
};
vm.runInNewContext(fs.readFileSync('js/views/todos-torneios.js','utf8'), {
  window, localStorage:{setItem(){}}, Date, document:{getElementById(){return null;}}
});
const box = {innerHTML:''};
window.renderAllTournamentsPage(box);
setImmediate(async()=>{
  const browser = await chromium.launch({headless:true, executablePath: process.env.SP_CHROMIUM_EXECUTABLE || undefined});
  try {
    const css = ['css/style.css','css/components.css'].map(p=>fs.readFileSync(p,'utf8')).join('\n');
    for (const theme of ['dark','light']) for (const width of [320,390,1440]) {
      const page = await browser.newPage({viewport:{width,height:800}});
      try {
        await page.setContent('<html data-theme="'+theme+'"><style>'+css+'</style><body><main style="padding:12px">'+box.innerHTML+'</main></body></html>');
        const result = await page.evaluate(()=>{
          const rgb=s=>s.match(/[\d.]+/g).map(Number);
          const lum=a=>{const x=a.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*x[0]+.7152*x[1]+.0722*x[2];};
          const contrast=(a,b)=>{const x=lum(rgb(a)),y=lum(rgb(b));return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
          const row=document.querySelector('.sp-tournament-list-row');
          const meta=row.querySelector('.sp-tournament-list-meta'),status=row.querySelector('.sp-tournament-list-status');
          return {scroll:document.documentElement.scrollWidth,meta:contrast(getComputedStyle(meta).color,getComputedStyle(row).backgroundColor),
            status:contrast(getComputedStyle(status).color,getComputedStyle(status).backgroundColor),
            wrap:getComputedStyle(row.querySelector('.sp-tournament-list-name')).overflowWrap};
        });
        console.log(JSON.stringify({theme,width,...result}));
        if (result.scroll>width || result.meta<4.5 || result.status<4.5 || result.wrap!=='anywhere') throw Error('Contraste ou largura inválidos');
        if (process.argv.includes('--screenshots')) {
          const dir='tmp/torneios-legibilidade'; fs.mkdirSync(dir,{recursive:true});
          await page.screenshot({path:dir+'/'+theme+'-'+width+'.png'});
        }
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
