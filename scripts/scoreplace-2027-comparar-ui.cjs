'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const esbuild=require('esbuild'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),pilot=path.join(root,'prototypes/scoreplace-2027/react-pilot');
const fixture={p1:'Renata Esberard / Adriana Xu',p2:'Mariana Ciocci / Arnaldo Menezes',
 sets:[{p1:6,p2:5},{p1:4,p2:6},{p1:8,p2:10,superTiebreak:true}]};
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
(async()=>{
 const bundles={};
 for(const name of ['vanilla','react']){
  const b=await esbuild.build({entryPoints:[path.join(pilot,name+'-entry.js')],bundle:true,minify:true,
   platform:'browser',format:'iife',target:'es2020',write:false,define:{'process.env.NODE_ENV':'"production"'}});
  bundles[name]=b.outputFiles[0].contents;
 }
 const browser=await chromium.launch();
 try{
  const results={},markup={};
  for(const name of ['vanilla','react']){
   const page=await browser.newPage({viewport:{width:390,height:850}});
   await page.route('**/*',r=>r.abort());
   await page.setContent('<!doctype html><html lang="pt-BR"><body><main id="root"></main></body></html>');
   await page.addStyleTag({path:path.join(root,'css/components.css')});
   await page.addScriptTag({content:Buffer.from(bundles[name]).toString()});
   const measured=await page.evaluate(board=>{
    const api=window.ScorePlacePilot,el=document.querySelector('#root');
    const times=[];
    for(let batch=0;batch<7;batch++){
     const start=performance.now();
     for(let i=0;i<100;i++){api.mount(el);api.render(board,1);void el.offsetHeight;api.unmount();}
     times.push((performance.now()-start)/100);
    }
    api.mount(el);api.render(board,1);
    return {times,html:el.innerHTML,players:el.querySelectorAll('.sp-notif-player').length};
   },fixture);
   assert.equal(measured.players,4);
   markup[name]=measured.html;
   results[name]={bundleBytes:bundles[name].length,gzipBytes:zlib.gzipSync(bundles[name]).length,
    medianMountRenderUnmountMs:Math.round(median(measured.times)*1000)/1000,samplesMs:measured.times};
   await page.close();
  }
  assert.equal(markup.vanilla,markup.react,'DOM deve ser equivalente');
  console.log(JSON.stringify({scope:'Chromium local, produção minificada, placar sintético, 7 lotes de 100 montagens com layout. Bundles isolados sem cache ou app completo.',
   equivalentDom:true,reactVersion:require(path.join(pilot,'node_modules/react/package.json')).version,results},null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
