'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const {buildViews}=require('./scoreplace-2027-fixtures.cjs');
const {summarizeRows}=require('./scoreplace-2027-lab-summary.cjs');
const root=path.resolve(__dirname,'..');
const css=['paleta','style','components','layout','bracket','phase-grid-editor','responsive','trophies']
 .map(n=>fs.readFileSync(path.join(root,'css',n+'.css'),'utf8')).join('\n');
(async()=>{
 const views=await buildViews();
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:");
  if(url.pathname==='/styles.css'){
   res.writeHead(200,{'Content-Type':'text/css; charset=utf-8','Cache-Control':'public, max-age=3600','ETag':'"scoreplace-lab-css"'});
   return res.end(css);
  }
  const name=url.pathname.slice(1);
  if (!Object.hasOwn(views,name)) {res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end('<!doctype html><html lang="pt-BR"><head><title>ScorePlace</title><link rel="stylesheet" href="/styles.css"></head><body><main style="max-width:1100px;margin:auto;padding:12px">'+views[name]+'</main></body></html>');
 });
 let browser;
 try {
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
  const rows=[];
  for (const width of [390,1440]) for (const name of Object.keys(views)) {
   const cold=[],warm=[];
   for(let i=0;i<5;i++){
    const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
    let blocked=0,errors=0;
    try{
     await context.addInitScript(()=>{
      window.__lab={lcp:null,cls:null,violations:0};
      addEventListener('securitypolicyviolation',()=>window.__lab.violations++);
      try {new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lab.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
      try {window.__lab.cls=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__lab.cls+=e.value;}).observe({type:'layout-shift',buffered:true});}catch{window.__lab.cls=null;}
     });
     context.on('request',r=>{if(!r.url().startsWith(origin+'/'))blocked++;});
     context.on('requestfailed',r=>{if(r.url().startsWith(origin+'/'))errors++;else blocked++;});
     const page=await context.newPage();
     page.on('pageerror',()=>errors++);
     for(const samples of [cold,warm]){
      const priorErrors=errors,priorBlocked=blocked;
      await page.goto(origin+'/'+name,{waitUntil:'load',timeout:30000});
      await page.waitForTimeout(300);
      const sample=await page.evaluate(()=>{
       const nav=performance.getEntriesByType('navigation')[0];
       const resources=performance.getEntriesByType('resource').map(r=>({path:new URL(r.name).pathname,transferSize:r.transferSize}));
       return {navigationMs:nav?.loadEventEnd||null,lcpMs:window.__lab.lcp,cls:window.__lab.cls,
        transferBytes:(nav?.transferSize||0)+resources.reduce((n,r)=>n+r.transferSize,0),
        resources,violations:window.__lab.violations};
      });
      samples.push({...sample,errors:errors-priorErrors,blocked:blocked-priorBlocked+sample.violations});
     }
    }finally{await context.close();}
   }
   rows.push({key:name+'@'+width+'-cold',samples:cold},{key:name+'@'+width+'-warm',samples:warm});
  }
  console.log(JSON.stringify({scope:'Views sintéticas locais, sem autenticação. LCP/CLS de laboratório, sem INP de campo.',
   environment:{chromium:browser.version(),playwright:require('playwright/package.json').version,os:os.platform(),samples:5},
   method:'Frio em contexto novo, quente segunda navegação no mesmo contexto. p95 nearest-rank com n=5 equivale ao máximo.',
   summary:summarizeRows(rows),rows},null,2));
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(()=>{console.error('Ensaio local indisponível.');process.exitCode=1;});
