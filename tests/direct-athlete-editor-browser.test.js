'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('@playwright/test');
const root=process.env.SP_ARTIFACT_ROOT || path.resolve(__dirname,'..');
(async()=>{const browser=await chromium.launch();try{
 const page=await browser.newPage();await page.route('**/*',r=>r.abort());
 await page.setContent('<body><main id="view-container"></main></body>');
 await page.addScriptTag({content:fs.readFileSync(root+'/js/notifications.js','utf8')});
 await page.evaluate(()=>{
  window.calls=[];window.notices=[];window.showNotification=(...a)=>notices.push(a);
  window.t={id:'synthetic',status:'active',canonicalRegistrationMigration:{fingerprint:'valid'}};
  window._findTournamentById=()=>t;window._souOrganizador=()=>true;
  window.roster=[];window.reservations=[];window.fail=false;window.failProfileLookup=false;window.failAccountGet=false;window.pendingSave=false;window.releaseSave=null;window.searchProfiles=[];
  window.FirestoreDB={loadCanonicalTournamentRoster:async()=>({participants:roster,placeholderReservations:reservations}),
   db:{collection:()=>({doc:uid=>({get:async()=>{if(failAccountGet)throw Error('Falha simulada ao validar conta');return {exists:true,data:()=>({displayName:'João Silva'})}}}),
    where(){return this},limit(){return this},get:async()=>{if(failProfileLookup)throw Error('Falha simulada na consulta de perfis');return {forEach(fn){searchProfiles.forEach(p=>fn({id:p.uid,data:()=>p}))}}}})}};
  window._callCF=async(name,data)=>{calls.push({name,data});if(pendingSave)await new Promise(resolve=>{releaseSave=resolve});if(fail)throw Error('Falha simulada');return {data:{ok:true}}};
  window._spinButton=(btn,label)=>{btn.disabled=true;btn.dataset.spinning='1';btn.innerHTML='<span class="btn-spinner" aria-hidden="true"></span>'+label;};
  window._spinButtonDone=btn=>{btn.disabled=false;btn.textContent='Confirmar';delete btn.dataset.spinning;};
 });
 await page.addScriptTag({path:root+'/js/views/tournaments-enrollment-report.js'});
 await page.evaluate(()=>window._refreshTournamentAthleteEdit=async()=>{});
 const uid='B'.repeat(28),target='A'.repeat(28);
 async function open(source='manual'){
  await page.evaluate(source=>{roster=[source==='uid'?{uid:'B'.repeat(28),displayName:'Nome inicial',categoryId:'cat'}:{manualParticipantId:'manual',name:'Nome inicial',categoryId:'cat'}];
   window._openTournamentAthleteEditor('synthetic',source==='uid'?'B'.repeat(28):'',source==='uid'?'':'manual','cat','Nome inicial');},source);
  await page.locator('#input-dialog-value').waitFor();
  assert.equal(await page.locator('#input-dialog-value').getAttribute('placeholder'),'Nome do atleta');
  assert.equal(await page.locator('#athlete-target-uid, #athlete-points').count(),0,'há somente o campo de nome');
 }
 // Um nome manual trocado mantém a vaga, sem pedir política de pontuação.
 await open();await page.locator('#input-dialog-value').fill('Nome corrigido');
 let count=await page.evaluate(()=>calls.length);await page.locator('#input-ok-btn').click();await page.waitForFunction(n=>calls.length===n+1,count);
 assert.equal((await page.evaluate(()=>calls.at(-1))).name,'editCanonicalTournamentSlot');
 assert.equal((await page.evaluate(()=>calls.at(-1))).data.pointsPolicy,'inherit');
 // Categoria de exibição antiga não invalida uma inscrição única por identidade.
 await open();await page.evaluate(()=>roster[0].categoryId='categoria-canonica');
 await page.locator('#input-dialog-value').fill('Kelly');
 count=await page.evaluate(()=>calls.length);await page.locator('#input-ok-btn').click();await page.waitForFunction(n=>calls.length===n+1,count);
 assert.equal((await page.evaluate(()=>calls.at(-1))).data.categoryId,'categoria-canonica');
 // Nome digitado continua manual mesmo quando há uma conta com nome igual.
 await page.evaluate(()=>searchProfiles=[{uid:'A'.repeat(28),displayName:'Kelly Barth'}]);
 await open();await page.locator('#input-dialog-value').fill('Kelly Barth');
 await page.locator('.sp-athlete-account-option').waitFor();
 let saved;count=await page.evaluate(()=>calls.length);await page.locator('#input-ok-btn').click();await page.waitForFunction(n=>calls.length===n+1,count);
 saved=await page.evaluate(()=>calls.at(-1));assert.equal(saved.data.targetUid,'');assert.equal(saved.data.newName,'Kelly Barth');
 // Selecionar explicitamente a sugestão vincula a conta.
 await open();await page.locator('#input-dialog-value').fill('Kelly');
 await page.locator('.sp-athlete-account-option').click();
 count=await page.evaluate(()=>calls.length);await page.locator('#input-ok-btn').click();await page.waitForFunction(n=>calls.length===n+1,count);
 saved=await page.evaluate(()=>calls.at(-1));assert.equal(saved.data.targetUid,target);
 // Substituição por nome sem conta: confirmação válida fica cinza, gira, bloqueia duplo clique e salva.
 await page.evaluate(()=>searchProfiles=[]);await open('uid');await page.locator('#input-dialog-value').fill('Fernando Bernacchi');
 await page.evaluate(()=>pendingSave=true);count=await page.evaluate(()=>calls.length);await page.locator('#input-ok-btn').click();await page.waitForFunction(()=>typeof releaseSave==='function');
 assert(await page.locator('#input-ok-btn').isDisabled());assert(await page.locator('#input-ok-btn .btn-spinner').count());assert.equal(await page.locator('#input-ok-btn').innerText(),'Salvando…');
 await page.locator('#input-ok-btn').evaluate(btn=>btn.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true})));
 assert.equal(await page.evaluate(()=>calls.length),count+1,'duplo clique não dispara segunda gravação');
 saved=await page.evaluate(()=>calls.at(-1));assert.equal(saved.data.newName,'Fernando Bernacchi');assert.equal(saved.data.pointsPolicy,'inherit');
 await page.evaluate(()=>{pendingSave=false;releaseSave();});await page.locator('#custom-input-dialog').waitFor({state:'detached'});
 // Falha de rede preserva o nome digitado, mostra o erro e devolve o botão.
 await open('uid');await page.locator('#input-dialog-value').fill('Nome para tentar');
 await page.evaluate(()=>fail=true);await page.locator('#input-ok-btn').click();await page.waitForFunction(()=>document.querySelector('#athlete-edit-error')?.textContent.includes('Falha simulada'));
 assert(await page.locator('#input-ok-btn').isEnabled());assert.equal(await page.locator('#input-dialog-value').inputValue(),'Nome para tentar');
 await page.locator('#input-cancel-btn').click();await page.evaluate(()=>fail=false);
 // A validação de conta é exigida somente quando uma conta é selecionada.
 await page.evaluate(()=>{searchProfiles=[{uid:'A'.repeat(28),displayName:'João Silva'}];failAccountGet=true;});
 await open();await page.locator('#input-dialog-value').fill('João');
 await page.locator('.sp-athlete-account-option').click();count=await page.evaluate(()=>calls.length);
 await page.locator('#input-ok-btn').click();await page.waitForFunction(()=>document.querySelector('#athlete-edit-error')?.textContent.includes('Não foi possível verificar'));
 assert.equal(await page.evaluate(()=>calls.length),count);
 await page.locator('#input-cancel-btn').click();await page.evaluate(()=>failAccountGet=false);
 // CAS do servidor/roster fresco: nome divergente não pode virar escrita.
 await open('uid');await page.locator('#input-dialog-value').fill('Concorrência');
 await page.evaluate(()=>{roster[0].displayName='Outra edição'});count=await page.evaluate(()=>calls.length);
 await page.locator('#input-ok-btn').click();assert.match(await page.locator('#athlete-edit-error').innerText(),/mudou/);assert.equal(await page.evaluate(()=>calls.length),count);
 await page.locator('#input-cancel-btn').click();
 // O elenco devolve Jogador 02 em reservas, separado das inscrições.
 for (const mode of ['manual','account']) {
  await page.evaluate(()=>{
   roster=[];reservations=[{manualParticipantId:'player-02',name:'Jogador 02',isPlaceholder:true}];
   searchProfiles=[{uid:'A'.repeat(28),displayName:'Kelly Barth'}];
   window._openTournamentAthleteEditor('synthetic','','player-02','','Jogador 02');
  });
  await page.locator('#input-dialog-value').fill('Kelly');
  await page.locator('.sp-athlete-account-option').waitFor();
  if(mode==='account')await page.locator('.sp-athlete-account-option').click();
  count=await page.evaluate(()=>calls.length);
  await page.locator('#input-ok-btn').click();
  await page.locator('#custom-input-dialog').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>calls.length),count+1);
  saved=await page.evaluate(()=>calls.at(-1));
  assert.equal(saved.data.operation,'fillReservation');
  assert.equal(saved.data.manualParticipantId,'player-02');
  assert.equal(saved.data.categoryId,'__uncategorized__');
  assert.equal(saved.data.newName,mode==='manual'?'Kelly':'');
  assert.equal(saved.data.targetUid,mode==='account'?target:'');
 }
 // Dois perfis com o mesmo nome nunca são associados automaticamente.
 await page.evaluate(()=>searchProfiles=[{uid:'A'.repeat(28),displayName:'Homônimo'},{uid:'C'.repeat(28),displayName:'Homônimo'}]);
 await open();await page.locator('#input-dialog-value').fill('Homônimo');await page.waitForFunction(()=>document.querySelector('#athlete-account-options').textContent.includes('mais de uma conta'));
 assert.equal(await page.locator('.sp-athlete-account-option').count(),0);assert(!/UID|uid:/.test(await page.locator('#athlete-account-options').innerText()));
 await page.locator('#input-cancel-btn').click();
 console.log('✓ editor de atleta: nome manual, conta selecionada, categoria canônica, CAS, spinner e homônimos');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
