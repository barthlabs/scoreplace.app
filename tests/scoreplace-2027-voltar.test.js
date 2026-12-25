'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const store=fs.readFileSync(require.resolve('../js/store.js'),'utf8');
const start=store.indexOf('window._renderBackHeader = function(opts)');
const end=store.indexOf('\n};',start)+3;
assert.ok(start>=0 && end>start);
const win={location:{hash:'#notifications'}};
new Function('window',store.slice(start,end))(win);
const header=win._renderBackHeader({href:'#dashboard'});
const css=['paleta','style','components','layout','responsive'].map(n=>
  fs.readFileSync(require.resolve('../css/'+n+'.css'),'utf8')).join('\n');
(async()=>{
 const browser=await chromium.launch();
 try {
  const results=[];
  for (const width of [320,390,640,768,1440]) {
   const page=await browser.newPage({viewport:{width,height:800},reducedMotion:'reduce'});
   await page.setContent('<!doctype html><html lang="pt-BR"><body><header class="topbar">ScorePlace</header><main>'+header+'<section style="height:2400px">Notificações</section></main></body></html>');
   await page.addStyleTag({content:css});
   await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}'});
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   const back=page.locator('[data-back-nav]');
   assert.equal(await back.getAttribute('data-back-href'),'#dashboard');
   await page.keyboard.press('Tab');
   assert.equal(await back.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')),true,'foco '+width);
   const before=await back.boundingBox();
   await page.evaluate(()=>window.scrollTo(0,1000));
   await page.waitForFunction(()=>{
    const y=scrollY;
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(y>=900 && scrollY===y))));
   },null,{timeout:5000});
   assert.ok(await page.evaluate(()=>scrollY)>=900,'rolagem efetiva '+width);
   const after=await back.boundingBox();
   assert.ok(before && after && Math.abs(before.y-after.y)<2,'Voltar fixo '+width);
   const visible=await back.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   });
   assert.ok(visible,'Voltar clicável '+width);
   assert.ok(after.height>=(width<=640?44:32) && after.width>=24,'alvo mínimo '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'transbordamento '+width);
   results.push({width,targetHeight:after.height});
   await page.close();
  }
  console.log('✓ retorno fixo e teclado',JSON.stringify(results));
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
