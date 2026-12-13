'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),nodeCrypto=require('node:crypto');const {chromium}=require('@playwright/test');
const root=process.env.SP_ARTIFACT_ROOT||path.resolve(__dirname,'..');
(async()=>{const browser=await chromium.launch();try{const page=await browser.newPage({viewport:{width:390,height:850}});await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.href==='https://scoreplace.test/')return r.fulfill({contentType:'text/html',body:'<main id="view"></main>'});if(u.pathname.startsWith('/assets/vendor/pdfjs/'))return r.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(root,u.pathname))});return r.abort();});await page.goto('https://scoreplace.test/');await page.addScriptTag({path:root+'/js/domain/regulation-upload-policy.js'});await page.addScriptTag({path:root+'/js/views/rules.js'});
 const pdf=fs.readFileSync(path.resolve(__dirname,'../docs/regulamentos/cult-2026/regulamento-cult-2026.pdf'));
 const jpeg=Buffer.from((await page.evaluate(()=>{const c=document.createElement('canvas');c.width=8;c.height=4;c.getContext('2d').fillRect(0,0,8,4);return c.toDataURL('image/jpeg');})).split(',')[1],'base64');
 await page.evaluate(()=>{window.t={id:'tour_1790000000000_0123456789abcdef0123456789abcdef',name:'Synthetic',sport:'Beach Tennis',format:'Liga'};window.active=null;window.files={};window.org=true;window._souOrganizador=()=>org;window._findTournamentById=()=>t;window.AppStore={currentUser:{uid:'owner'}};window._renderBackHeader=()=>'<a href="#back">Voltar</a>';window._safeHtml=String;window._t=k=>k;window.FirestoreDB={loadTournamentRegulation:async()=>active,loadTournamentRegulationFile:async(_id,revision)=>{if(!active||active.revision!==revision)throw Error('Updated');return{regulation:active,base64:files[revision]};}};window.calls=[];window._callCF=async(name,data)=>{calls.push({name,data});if(window.rejectUpload)throw new Error('O regulamento mudou em outra janela.');const base64=data.dataUrl.split(',')[1],bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),ext=data.dataUrl.startsWith('data:application/pdf')?'pdf':'jpg',sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');active={version:1,revision:data.requestId,contentType:ext==='pdf'?'application/pdf':'image/jpeg',fileName:data.fileName,sizeBytes:bytes.length,sha256,storagePath:'tournamentRegulations/'+t.id+'/'+data.requestId+'.'+ext};files[data.requestId]=base64;return{data:{ok:true,regulation:active}};};window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{revoked.push(url);revoke(url);};renderRules(document.querySelector('#view'),t.id);});
 // Falha de metadados não pode ser confundida com ausência de anexo.
 await page.evaluate(()=>{window.readMetadata=FirestoreDB.loadTournamentRegulation;FirestoreDB.loadTournamentRegulation=async()=>{throw Error('offline')};renderRules(document.querySelector('#view'),t.id);});
 await page.locator('[data-regulation-retry]').waitFor();
 assert(await page.locator('[data-regulation-upload]').isDisabled());
 assert(await page.locator('[data-regulation-input]').isDisabled());
 assert.equal(await page.evaluate(()=>calls.length),0);
 await page.evaluate(()=>{org=false;renderRules(document.querySelector('#view'),t.id);});
 await page.locator('[data-regulation-retry]').waitFor();
 assert.equal(await page.locator('[data-regulation-upload]').count(),0);
 await page.evaluate(()=>{org=true;FirestoreDB.loadTournamentRegulation=readMetadata;});
 await page.locator('[data-regulation-retry]').click();
 await page.waitForFunction(()=>document.querySelector('[data-regulation-upload]')&&!document.querySelector('[data-regulation-upload]').disabled);
 const input=page.locator('[data-regulation-input]');await page.locator('[data-regulation-upload]').waitFor();await input.setInputFiles({name:'wrong.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});assert.equal(await page.evaluate(()=>calls.length),0);
 await input.setInputFiles({name:'Regulamento.pdf',mimeType:'application/pdf',buffer:pdf});await page.locator('canvas[data-regulation-document]').first().waitFor();
 await page.evaluate(()=>{FirestoreDB.loadTournamentRegulation=async()=>{throw Error('offline')};renderRules(document.querySelector('#view'),t.id);});
 await page.locator('[data-regulation-retry]').waitFor();assert(await page.locator('[data-regulation-upload]').isDisabled());
 assert.equal(await page.evaluate(()=>calls.length),1);
 await page.evaluate(()=>{FirestoreDB.loadTournamentRegulation=readMetadata;});await page.locator('[data-regulation-retry]').click();
 await page.locator('canvas[data-regulation-document]').first().waitFor();
 const first=await page.evaluate(()=>active.revision),pdfUrl=await page.locator('a[download]').getAttribute('href');assert(pdfUrl.startsWith('blob:'));assert.equal(await page.locator('iframe[data-regulation-document]').count(),0);assert.equal(await page.locator('[data-regulation-page]').count(),4);assert.equal(await page.evaluate(()=>calls[0].data.expectedRevision),'');assert.equal(await page.locator('a[download]').getAttribute('download'),'Regulamento.pdf');
 await input.setInputFiles({name:'Correção.jpg',mimeType:'image/jpeg',buffer:jpeg});await page.waitForFunction(()=>document.querySelector('img[data-regulation-document]')?.naturalWidth===8);assert.equal(await page.evaluate(()=>calls[1].data.expectedRevision),first);assert(await page.evaluate(url=>revoked.includes(url),pdfUrl));
 const previous=await page.evaluate(()=>active.revision);await page.evaluate(()=>window.rejectUpload=true);await input.setInputFiles({name:'Falha.pdf',mimeType:'application/pdf',buffer:pdf});await page.waitForFunction(()=>document.querySelector('[data-regulation-status]').textContent.includes('outra janela'));assert.equal(await page.evaluate(()=>active.revision),previous);assert.equal(await page.locator('img').count(),1);
 await page.evaluate(()=>{rejectUpload=false;renderRules(document.querySelector('#view'),t.id);});await page.waitForFunction(()=>document.querySelector('img')?.naturalWidth===8);assert.equal(await page.evaluate(()=>active.revision),previous);
 await page.evaluate(()=>{org=false;renderRules(document.querySelector('#view'),t.id);});await page.waitForFunction(()=>document.querySelector('img')?.naturalWidth===8);assert.equal(await page.locator('[data-regulation-upload]').count(),0);
 for(const patch of [{url:'https://example.com/x.pdf'},{storagePath:'tournamentRegulations/foreign/file.pdf'},{revision:'forjado'},{sizeBytes:999999999},{contentType:'text/html'}])assert.equal(await page.evaluate(p=>!!_validRegulationAttachment(t,{...active,...p}),patch),false);
 // Sem WebCrypto, a leitura do anexo falha fechada e mostra o motivo.
 await page.evaluate(()=>{window.testSubtle=crypto.subtle;Object.defineProperty(crypto,'subtle',{value:undefined,configurable:true});renderRules(document.querySelector('#view'),t.id);});await page.locator('[data-regulation-reader][role=alert]').waitFor();assert.match(await page.locator('[data-regulation-reader]').innerText(),/conferir o arquivo/);await page.evaluate(()=>Object.defineProperty(crypto,'subtle',{value:testSubtle,configurable:true}));
 await page.evaluate(()=>{org=true;const send=_callCF;let once=true;_callCF=async(...args)=>{const result=await send(...args);if(once){once=false;throw new TypeError('Failed to fetch');}return result;};renderRules(document.querySelector('#view'),t.id);});await page.locator('[data-regulation-upload]').waitFor();await page.locator('[data-regulation-input]').setInputFiles({name:'Retry.pdf',mimeType:'application/pdf',buffer:pdf});await page.locator('canvas[data-regulation-document]').first().waitFor();assert.equal(await page.evaluate(()=>calls.at(-1).data.requestId),await page.evaluate(()=>calls.at(-2).data.requestId));
 // A leitura binária atrasada não sequestra a página para a qual o usuário navegou.
 await page.evaluate(()=>{FirestoreDB.loadTournamentRegulationFile=()=>new Promise(r=>window.finishRead=r);renderRules(document.querySelector('#view'),t.id,{regulation:active});document.querySelector('#view').innerHTML='<h1>Outra página</h1>';finishRead({regulation:active,base64:files[active.revision]});});await page.waitForTimeout(20);assert.equal(await page.locator('h1').innerText(),'Outra página');
 for (const broken of ['', 'pdf.mjs','pdf.worker.mjs']) {
   const failing=await browser.newPage({viewport:{width:1200,height:900}});
   await failing.route('**/*',route=>{
     const url=new URL(route.request().url());
     if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main id="view"></main>'});
     if(broken && url.pathname.endsWith('/'+broken))return route.abort();
     if(url.pathname.startsWith('/assets/vendor/pdfjs/'))return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(root,url.pathname))});
     return route.abort();
   });
   await failing.goto('https://scoreplace.test/');
   await failing.addScriptTag({path:root+'/js/views/rules.js'});
   await failing.evaluate(({base64,sha256,sizeBytes})=>{
     const t={id:'tour_1790000000000_0123456789abcdef0123456789abcdef'};
     const regulation={version:1,revision:'123e4567-e89b-42d3-a456-426614174000',contentType:'application/pdf',fileName:'Regulamento.pdf',sizeBytes,sha256,storagePath:'tournamentRegulations/'+t.id+'/123e4567-e89b-42d3-a456-426614174000.pdf'};
     window._renderBackHeader=()=>'';
     window._bindRegulationUpload=()=>{};
     window.FirestoreDB={loadTournamentRegulationFile:async()=>({regulation,base64})};
     _renderRegulationAttachment(document.querySelector('#view'),t,regulation,'');
   },{base64:pdf.toString('base64'),sha256:nodeCrypto.createHash('sha256').update(pdf).digest('hex'),sizeBytes:pdf.length});
   if (broken) await failing.locator('[data-regulation-pages][role=alert]').waitFor({timeout:15000});
   else {
     await failing.locator('canvas[data-regulation-document]').first().waitFor({timeout:15000});
     assert.equal(await failing.locator('[data-regulation-page]').count(),4);
     const box=await failing.locator('canvas[data-regulation-document]').first().boundingBox();
     assert(box.width>500 && box.width<=1100 && box.height>700,'página proporcional no desktop');
   }
   assert.equal(await failing.locator('a[download]').count(),1,'falha do PDF.js conserva o original');
   assert.equal(await failing.locator('iframe').count(),0);
   await failing.close();
 }
 console.log('PASS regulamento browser: páginas PDF sem toolbar, Blob PDF/JPEG original, tamanho/hash, falhas de módulo/worker, substituição/CAS, retry, participante, cleanup e navegação.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
