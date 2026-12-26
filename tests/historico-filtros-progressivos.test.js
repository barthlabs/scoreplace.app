'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const src=read('js/views/match-history.js');
assert.match(src, /<details class="sp-filter-options"[^>]*>/);
assert.match(src, /id="hist-filter-label">Filtros<\/summary>/);
assert.match(src, /<label for="' \+ id \+ '/);
assert.match(src, /<select id="' \+ id \+ '/);
for(const key of ['sport','venue','comp']) assert.ok(src.includes("_histSetFilter") && src.includes("'"+key+"'"));
assert.match(src, /label\.textContent = 'Filtros'/);
console.log('✓ histórico: filtros secundários acessíveis e contador de seleção');

if(process.env.SP_HIST_BROWSER==='1') (async()=>{
 const {chromium}=require('playwright');
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [390,1440]) for(const theme of ['dark','light']){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.setContent('<html data-theme="'+theme+'"><head><style>'+read('css/paleta.css')+read('css/style.css')+read('css/components.css')+'</style></head><body><main id="host"></main></body></html>');
   await page.evaluate(()=>{
    window.AppStore={currentUser:{uid:'fixture',displayName:'Atleta Teste',letzplayImport:{games:[
      {sport:'Tênis',club:'quadra-norte',tourneyName:'Copa A',partnerName:'Parceiro A',oppNames:['Oponente A'],myScore:6,oppScore:4,won:true},
      {sport:'Beach Tennis',club:'quadra-sul',tourneyName:'Copa B',partnerName:'Parceiro B',oppNames:['Oponente B'],myScore:4,oppScore:6,won:false}
    ]}}};
    window.FirestoreDB={loadScoreplaceMatchHistory:async()=>[]};
   });
   await page.addScriptTag({path:path.join(root,'js/views/match-history.js')});
   await page.evaluate(()=>window._renderHistoricoPage(document.querySelector('#host')));
   const panel=page.locator('.sp-filter-options');
   assert.equal(await panel.getAttribute('open'),null);
   assert.equal(await page.locator('#hist-count').innerText(),'2 jogos');
   await panel.locator('summary').focus();
   await page.keyboard.press('Enter');
   assert.equal(await panel.getAttribute('open'),'');
   await page.getByLabel('Modalidade').selectOption('Tênis');
   assert.equal(await page.locator('#hist-filter-label').innerText(),'Filtros (1)');
   assert.equal(await page.locator('#hist-count').innerText(),'1 jogo');
   await page.getByLabel('Local').selectOption('Quadra SUL');
   assert.equal(await page.locator('#hist-count').innerText(),'0 jogos');
   assert.equal(await page.locator('#hist-filter-label').innerText(),'Filtros (2)');
   assert.equal(await panel.getAttribute('open'),'');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.getByLabel('Local').selectOption('');
   await page.getByLabel('Modalidade').selectOption('');
   await panel.locator('summary').focus();await page.keyboard.press('Space');
   assert.equal(await panel.getAttribute('open'),null);
   await page.locator('#hist-src-scoreplace').click();
   assert.equal(await page.locator('#hist-src-scoreplace').getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#hist-count').innerText(),'0 jogos');
   await page.close();
  }
  console.log('✓ histórico: teclado, filtros, vazio e temas em Chromium');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
