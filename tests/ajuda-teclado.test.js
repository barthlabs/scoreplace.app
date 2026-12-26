'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'js/main.js'),'utf8');
const start=source.indexOf('function setupHelpModal()');
const end=source.indexOf('window.setupHelpModal = setupHelpModal;',start);
assert.ok(start>=0 && end>start);
const help=source.slice(start,end);
assert.match(help,/<button type="button" class="help-head" aria-expanded="false" aria-controls=/);
assert.match(help,/sections\.forEach\(syncHelpSection\)/);
assert.match(help,/notas-versoes"\] \.help-head/);
console.log('✓ ajuda: controles e sincronização presentes');
if(process.env.SP_HELP_BROWSER==='1') (async()=>{
 const {chromium}=require('playwright');
 const browser=await chromium.launch();
 try{
  for(const width of [390,1440]) for(const theme of ['light','dark']){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.setContent('<html data-theme="'+theme+'"><head></head><body></body></html>');
   await page.addScriptTag({content:help+'; setupHelpModal();'});
   const head=page.locator('.help-head').first();
   await head.focus();
   const before=await head.getAttribute('aria-expanded');
   await page.keyboard.press('Enter');
   assert.notEqual(await head.getAttribute('aria-expanded'),before);
   await page.keyboard.press('Space');
   assert.equal(await head.getAttribute('aria-expanded'),before);
   const notes=page.locator('[data-help-id="notas-versoes"] .help-head');
   assert.equal(await notes.count(),1);
   await page.evaluate(()=>{window._loadReleaseNotes=()=>{window.__notesRequested=true};});
   await notes.click();
   await page.waitForFunction(()=>window.__notesRequested===true);
   await page.evaluate(()=>window._filterHelpSections('instalar'));
   const visible=page.locator('.help-section:visible .help-head');
   assert.ok(await visible.count()>0);
   for(const value of await visible.evaluateAll(es=>es.map(e=>e.getAttribute('aria-expanded')))) assert.equal(value,'true');
   await page.close();
  }
  console.log('✓ ajuda: teclado, busca e notas em Chromium');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
