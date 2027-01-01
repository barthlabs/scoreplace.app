'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('@playwright/test');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch();
 try {
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main id="view-container"></main>');
  await page.evaluate(()=>{
   window._t=key=>key;window.escapeHtml=s=>String(s||'');window._safeHtml=escapeHtml;
   window._renderBackHeader=o=>{window._testedEditorBack=o.onClickOverride;return '<header class="sticky-back-header"><button type="button" data-back-nav onclick="window._testedEditorBack()">Voltar</button>'+o.rightHtml+'</header>';};
   window._tourCoverSrc=()=>'';
   window.AppStore={tournaments:[],currentUser:{uid:'synthetic-org'},users:[],venues:[],customSports:[],_invitedTournamentIds:[]};
   window._canCreateTournament=()=>true;
   window._isUserOrgOrCoHost=(t,user)=>!!(t&&user&&t.creatorUid===user.uid);
   window.alerts=[];window.saves=[];window.draftSaves=[];window.notifications=[];window.showNotification=(...args)=>notifications.push(args);
  });
  for(const file of ['ui','domain/standings','domain/team-competition','domain/phase-grid-plan','domain/regulation-upload-policy','domain/tv-result-visibility'])
   await page.addScriptTag({path:path.join(root,'js/'+file+'.js')});
  await page.addStyleTag({content:'#form-create-tournament [data-sp-overview-hidden] { display:none !important; }'});
  await page.addScriptTag({path:path.join(root,'js/views/tournament-form-overview.js')});
  for(const file of ['gender-ratio-core','sport-rules','standings-core','super-eight-core','format2',
   'tournaments-categories','bracket-model','chaves','chaves-adapter','phases-engine','tournaments-utils',
   'bracket-logic','bracket-policy','tournaments-draw','schedule-poll','format2-ui','create-tournament'])
   await page.addScriptTag({path:path.join(root,'js/views/'+file+'.js')});
  await page.evaluate(()=>{
   window.showAlertDialog=(...args)=>alerts.push(args);
   window.showNotification=(...args)=>notifications.push(args);
   window._callCF=async(name,payload)=>{draftSaves.push({name,payload});return {data:{draft:{revision:'browser-rev-'+draftSaves.length,fields:payload.fields,fmt2:payload.fmt2,issues:payload.issues}}};};
   window._readTournamentBrandingPatch=()=>({});
   AppStore.addTournament=async value=>{saves.push(value);return value.id||'synthetic-new';};
   window.makeFixture=(id,names,sizes)=>{
    const cfg=FORMAT2.defaultConfig('Beach Tennis');
    Object.assign(cfg,{disputa:'dupla',parceria:'rotation_groups',classifAtiva:true,
     groupFormation:{mode:'size',value:8},classificationSliderMode:'category'});
    cfg.eliminatoria.ativa=false;
    cfg.rotationCategoryRules=names.map(category=>({category,groupFormation:{mode:'size',value:8},rounds:7,allowRepeatPartners:false,destination:'ranking'}));
    return {id,name:id,sport:'Beach Tennis',creatorUid:'synthetic-org',status:'open',
     format:'Fase de Grupos + Eliminatórias',customCategories:names,combinedCategories:names,
     genderCategories:[],skillCategories:[],ageCategories:[],excludedCategories:[],gameTypes:'duplas',
     maxParticipants:sizes.reduce((a,b)=>a+b),maxParticipantsByCategory:Object.fromEntries(names.map((n,i)=>[n,sizes[i]])),
     maxParticipantsPerCategory:null,fmt2:cfg,matches:[],rounds:[],groups:[],courtCount:6,
     gameDuration:15,callTime:2,warmupTime:3,
     scoring:{type:'simple',countingType:'numeric',setsToWin:1,gamesPerSet:6,fixedSet:false,fixedSetGames:6,tiebreakEnabled:true,tiebreakPoints:7}};
   };
   AppStore.tournaments=[makeFixture('synthetic-a',['Alpha · B','Beta · C'],[16,32]),makeFixture('synthetic-b',['Gamma · D','Delta · E'],[8,16])];
   window._findTournamentById=id=>AppStore.tournaments.find(t=>t.id===id);
   window._serverFixtures=Object.fromEntries(AppStore.tournaments.map(t=>[t.id,JSON.parse(JSON.stringify(t))]));
   window._ensureReadCount=0;
   window._ensureTournamentLoaded=(id,callback,forceFresh)=>{window._ensureReadCount++;setTimeout(()=>callback(window._serverFixtures[id]||null),0);};
   window._testEditId='';
   window.initRouter=()=>renderCreateTournamentPage(document.querySelector('#view-container'),window._testEditId||null);
  });
  async function open(id,fresh=true,serverSnapshot=null,simplified=false){
   await page.evaluate(({id,fresh,serverSnapshot})=>{
    window._testEditId=id||'';
    if(id&&fresh)window._serverFixtures[id]=serverSnapshot||JSON.parse(JSON.stringify(_findTournamentById(id)));
    if(id&&fresh){_editRouteFreshId='';_editRouteLoadedTournament=null;_activeEditRouteId='';location.hash='#novo-torneio/'+id;}
    else if(!id)location.hash='#novo-torneio';
    renderCreateTournamentPage(document.querySelector('#view-container'),id);
   },{id,fresh,serverSnapshot});
   if(id&&fresh){
    await page.waitForFunction(id=>_activeEditRouteId===id||(_editRouteFreshId===id&&_editRouteLoadedTournament?.id===id),id);
    await page.evaluate(id=>renderCreateTournamentPage(document.querySelector('#view-container'),id),id);
   }
   await page.waitForTimeout(80); // The route intentionally schedules its final placement/init.
   await page.evaluate(()=>{
    const form=document.getElementById('form-create-tournament');
    if (!form || form.querySelector('[data-test-extra]')) return;
    const extra=document.createElement('input');
    extra.dataset.testExtra='';
    extra.setAttribute('aria-label','Teste de configuração extra');
    const group=document.createElement('div');
    group.id='test-extra-unmapped';
    group.appendChild(extra);
    form.appendChild(group);
    ScoreplaceFormOverview.refresh(form);
   });
   if (!simplified) {
    // The remaining save scenarios exercise controls from several subjects in one draft.
    await page.evaluate(() => ScoreplaceFormOverview.reveal(document.getElementById('form-create-tournament'), 'test-extra-unmapped'));
   }
  }
  const active=()=>page.locator('#view-container .modal');
  const field=id=>active().locator('#'+id);
  async function save(){
   await page.evaluate(()=>{alerts.length=0;saves.length=0;draftSaves.length=0;notifications.length=0;});
   const pending=await active().locator('#btn-save-tournament').evaluate(button=>{
    if(document.activeElement&&document.activeElement!==document.body)document.activeElement.blur();
    button.click();
    return button.disabled;
   });
   if(pending)await page.waitForFunction(()=>{
    const button=document.querySelector('#view-container .modal #btn-save-tournament');
    return !!button&&!button.disabled;
   },null,{timeout:5000});
   return page.evaluate(()=>({alerts,saves,draftSaves,notifications}));
  }
  assert.equal(await page.evaluate(()=>_f2GetStructureProtection('synthetic-a')),null,'no protected format without a mounted form');
  await page.evaluate(async()=>{setupCreateTournamentModal();_f2MountInEditForm();const loaded=await new Promise(resolve=>_ensureTournamentLoaded('synthetic-a',resolve,true));openEditTournamentModal('synthetic-a',true,loaded);_f2MountInEditForm();});
  assert.equal(await page.locator('#category-capacity-section').count(),1,'opening an edit from a pre-mounted creation configurator keeps capacity fields');
  const canonicalA=await page.evaluate(()=>JSON.parse(JSON.stringify(_findTournamentById('synthetic-a'))));
  canonicalA.venue='Venue from canonical server';canonicalA.courtCount=9;
  canonicalA.maxParticipants=48;canonicalA.maxParticipantsByCategory={'Alpha · B':13,'Beta · C':35};
  await open('synthetic-a',true,canonicalA,true);
  const formatCard=()=>active().getByRole('button',{name:/Formato e fases/});
  assert.doesNotMatch(await formatCard().innerText(),/Formato protegido/,'before the draw the format is still editable');
  const drawn=structuredClone(canonicalA);
  drawn.fmt2.eliminatoria.ativa=true;
  drawn.matches=[{id:'synthetic-qualifying-match',phaseIndex:0}];
  await open('synthetic-a',true,drawn,true);
  assert.equal(await page.evaluate(()=>_f2GetStructureProtection('synthetic-b')),null,'format protection only applies to the current tournament');
  assert.match(await formatCard().innerText(),/Formato protegido.*eliminatória futura ainda pode ser ajustada/);
  await formatCard().click();
  assert.equal(await field('fase1-box').isVisible(),true,'protected format still opens the available controls');
  assert.equal(await active().getByText('Formato protegido. A eliminatória futura ainda pode ser ajustada.',{exact:true}).filter({visible:true}).count(),1);
  drawn.matches.push({id:'synthetic-elimination-match',phaseIndex:1});
  drawn.currentPhaseIndex=1;
  await open('synthetic-a',true,drawn,true);
  assert.match(await formatCard().innerText(),/Formato protegido.*duas fases/);
  assert.doesNotMatch(await formatCard().innerText(),/ainda pode ser ajustada/);
  await open('synthetic-a',true,canonicalA,true);
  await page.evaluate(()=>{const f=document.querySelector('#form-create-tournament');f.querySelector('#waitlist-enabled').checked=true;f.querySelector('#waitlist-capacity').value='0';});
  let incomplete=await save();
  assert.equal(incomplete.draftSaves.length,1,'fila inválida salva rascunho');
  assert.equal(await field('waitlist-config-section').isVisible(),true,'salvar revela a fila inválida');
  await open('synthetic-a',true,canonicalA,true);
  await page.evaluate(()=>{const f=document.querySelector('#form-create-tournament');f.querySelector('#tourn-reg-open-date').value='2030-01-02';f.querySelector('#tourn-reg-date').value='2030-01-01';f.querySelector('#tourn-start-date').value='';});
  incomplete=await save();
  assert.equal(incomplete.draftSaves.length,1,'janela inválida salva rascunho');
  assert.equal(await field('registration-settings').isVisible(),true,'salvar revela inscrições');
  assert.equal(await field('registration-settings').evaluate(el=>el.open),true,'inscrições abertas');
  await page.evaluate(()=>{delete _findTournamentById('synthetic-a').editorDraftV1;window._tournamentEditDraftState=null;});
  await open('synthetic-a',true,canonicalA,true);
  assert.equal(await field('registration-settings').isVisible(),false,'ficha abre simplificada');
  await active().getByRole('button',{name:/Inscrições/}).click();
  assert.equal(await field('registration-settings').isVisible(),true,'assunto abre sob demanda');
  assert.equal(await field('waitlist-config-section').isVisible(),true,'inscrições inclui lista de espera realocada');
  await active().locator('#create-tournament-header-host [data-back-nav]').click();
  await page.evaluate(()=>{if(document.getElementById('fase1-box').dataset.collapsed!=='1') _toggleFase1Collapse();});
  await active().getByRole('button',{name:/Agenda e quadras/}).click();
  assert.equal(await field('phase-dates-box').isVisible(),true,'datas realocadas continuam acessíveis');
  await page.evaluate(()=>ScoreplaceFormOverview.reveal(document.getElementById('form-create-tournament'),'waitlist-config-section'));
  assert.equal(await field('waitlist-config-section').isVisible(),true,'validação revela a seção realocada');
  await active().locator('#create-tournament-header-host [data-back-nav]').click();
  assert.equal(await active().getByRole('button',{name:'Outras configurações'}).count(),0);
  await active().getByRole('button',{name:/Identificação/}).click();
  assert.equal(await field('tourn-venue').isVisible(),true,'a identificação continua acessível pelo seu assunto');

  assert.equal(await field('tourn-venue').inputValue(),'Venue from canonical server','editor uses the fresh server document, not the stale summary');
  await page.evaluate(() => window._applySuper8Template('super8_individual'));
  assert.equal(await field('tourn-max-participants').inputValue(), '48', 'built-in shortcut cannot overwrite an edit');

  const dated={...canonicalA,startDate:'2026-12-23T17:00',endDate:'',drawManual:true, courtCount:2,
    customCategories:[],combinedCategories:[],maxParticipants:8,maxParticipantsByCategory:null,
    fmt2:await page.evaluate(()=>window._builtinTournamentPreset('super8_individual','Beach Tennis').fmt2),
    matches:[{id:'game-without-score',phaseIndex:0}],scheduleWindow:{mode:'participants',days:[]}};
  await open('synthetic-a',true,dated,true);
  await active().getByRole('button',{name:/Agenda e quadras.*23\/12\/2026.*2 quadras/}).click();
  assert.equal(await field('tourn-start-date').evaluate(input=>input.required),false);
  await active().getByRole('button',{name:'Limpar data de início'}).click();
  await active().locator('#create-tournament-header-host [data-back-nav]').click();
  await active().getByRole('button',{name:/Agenda e quadras.*Sem data definida.*2 quadras/}).waitFor();
  assert.equal(await page.evaluate(()=>location.hash),'#novo-torneio/synthetic-a');
  const withNoDate=await save();
  assert.equal(withNoDate.saves[0]?.startDate,'',JSON.stringify(withNoDate));
  assert.deepEqual(withNoDate.saves[0],{id:'synthetic-a',startDate:''});
  const simpleFormat=await page.evaluate(()=>{
    const cfg=FORMAT2.defaultConfig('Beach Tennis');
    cfg.rodadas.drawManual=true;
    cfg.eliminatoria.ativa=false;
    return cfg;
  });
  await open('synthetic-a',true,{...canonicalA,startDate:'2026-12-23T17:00',endDate:'',fmt2:simpleFormat},true);
  await active().getByRole('button',{name:/Agenda e quadras.*23\/12\/2026/}).click();
  await active().getByRole('button',{name:'Limpar data de início'}).click();
  await field('tourn-court-count').fill('8');
  const withCourts=await save();
  assert.equal(withCourts.saves[0]?.startDate,'',JSON.stringify(withCourts));
  assert.equal(withCourts.saves[0]?.courtCount,8);
  await open('synthetic-a',true,canonicalA,false);

  assert.equal(await field('tourn-court-count').inputValue(),'9','court count comes from the canonical document');
  assert.deepEqual(await active().locator('input[data-category]').evaluateAll(inputs=>inputs.map(input=>input.value)),['13','35'],'category capacities hydrate from the canonical document');
  await open('synthetic-a');
  assert.equal(await page.locator('#form-create-tournament').count(),1);
  await field('tourn-name').fill('Unsent draft A');
  await page.evaluate(()=>{_estimatedGameHoursState.touched=true;window.savedHoursState=_estimatedGameHoursState;setupCreateTournamentModal();});
  await open('synthetic-a',false);
  assert.equal(await field('tourn-name').inputValue(),'Unsent draft A');
  assert(await page.evaluate(()=>_estimatedGameHoursState===savedHoursState),'setup repeated preserves agenda state');
  assert.equal(await page.locator('#form-create-tournament').count(),1,'same route does not create a hidden editor');
  await field('f2-slider-common-0').uncheck();
  await field('f2-slider-common-0').check();
  await active().locator('#gsm-presets').locator('button').last().click({force:true});
  await page.locator('#gsm-config-overlay').getByRole('button',{name:'Aplicar',exact:true}).click({force:true});
  await active().locator('#gsm-tieat-inline').getByRole('button',{name:'Games disputados no total',exact:true}).click({force:true});
  await field('gsm-games-target').fill('7');
  let result=await save();
  assert.equal(result.alerts.length,0,JSON.stringify(result.alerts));
  assert.equal(result.saves.length,1,'one click produces one save after route/setup repetition');
  assert.deepEqual(result.saves[0].maxParticipantsByCategory,{'Alpha · B':16,'Beta · C':32});
  assert.equal(result.saves[0].maxParticipants,48);
  assert.equal(result.saves[0].scoring.fixedSet,true);
  assert.equal(result.saves[0].scoring.fixedSetGames,7);
  assert.equal(result.saves[0].scoring.customRulesVersion,1,'configuração explícita sobrevive ao salvamento real');
  await page.evaluate(()=>{
   const input=document.querySelector('#view-container input[data-category^="Alpha"]');
   window.capacitySlot=input.parentNode.parentNode;
   const outside=document.createElement('div');outside.dataset.sliderCapacity='';outside.id='outside-capacity';
   outside.appendChild(input.parentNode);document.querySelector('#view-container .modal').appendChild(outside);
  });
  assert.equal(await active().locator('form input[data-category]').count(),1,'one legitimate capacity is outside the form, inside its editor');
  // A stale hidden editor may precede or follow the route; it cannot participate.
  for(const before of [true,false]){
   await page.evaluate(before=>{
    const copy=document.createElement('aside');copy.id='stale-editor';copy.hidden=true;
    copy.appendChild(document.querySelector('#view-container .modal').cloneNode(true));
    copy.querySelector('#tourn-max-participants').value='400';
    copy.querySelector('#tourn-max-by-category').value=JSON.stringify({'Alpha · B':100,'Beta · C':300});
    for(const input of copy.querySelectorAll('input[data-category]'))input.value=input.dataset.category.startsWith('Alpha')?'100':'300';
    before?document.body.prepend(copy):document.body.appendChild(copy);
   },before);
   assert.equal(await page.evaluate(()=>_createTournamentEditorRoot().closest('#view-container')?.id),'view-container');
   await page.evaluate(()=>_renderPhaseEstimate());
   assert.match(await field('phase-estimate-ladder').innerText(),/48 participantes/,'estimate ignores stale capacities');
   result=await save();
   assert.equal(result.saves.length,1,JSON.stringify(result.alerts));
   assert.equal(result.saves[0].maxParticipants,48);
   assert.equal(result.saves[0].scoring.fixedSetGames,7);
   const first=active().locator('input[data-category^="Alpha"]');
   await first.fill('24');
   assert.equal(await field('tourn-max-by-category').inputValue(),JSON.stringify({'Alpha · B':24,'Beta · C':32}),'editing the active capacity updates its own hidden map');
   result=await save();assert.equal(result.saves.length,1,JSON.stringify(result.alerts));assert.equal(result.saves[0].maxParticipants,56);
   await first.fill('16');
   for(const value of ['', '-1', '1.5']){
    await first.fill(value);
    result=await save();
    assert.equal(result.saves.length,0,'invalid active input does not alter active configuration');
    assert.equal(result.draftSaves.length,1,'incomplete capacities are saved for later correction: '+JSON.stringify(result));
    assert.equal(result.alerts.length,0,'save does not interrupt with a readiness warning');
   }
   await first.fill('16');
   await page.evaluate(()=>{const root=_createTournamentEditorRoot();root.querySelector('#tourn-max-by-category').value=JSON.stringify({'Alpha · B':17,'Beta · C':32});});
   result=await save();assert.equal(result.saves.length,0);assert.equal(result.draftSaves.length,1,'map/input inconsistency is kept in the draft');
   await page.evaluate(()=>{const root=_createTournamentEditorRoot();root.querySelector('#tourn-max-by-category').value=JSON.stringify({'Alpha · B':16,'Beta · C':32});root.querySelector('#tourn-excluded-categories').value=JSON.stringify(['Beta · C']);});
   result=await save();assert.equal(result.saves.length,0);assert.equal(result.draftSaves.length,1,'excluded category inconsistency is kept in the draft');
   await page.evaluate(()=>{_createTournamentEditorRoot().querySelector('#tourn-excluded-categories').value='[]';document.querySelector('#stale-editor').remove();delete _findTournamentById('synthetic-a').editorDraftV1;});
  }
  await open('synthetic-b');
  assert.equal(await field('tourn-name').inputValue(),'synthetic-b');
  assert.equal(await field('tourn-max-participants').inputValue(),'24');
  assert.equal(await page.locator('#form-create-tournament').count(),1);
  await open('synthetic-a');
  assert.equal(await field('tourn-name').inputValue(),'synthetic-a','return loads saved A; unsent draft was discarded on context change');
  assert.equal(await field('tourn-max-participants').inputValue(),'48');
  await page.evaluate(()=>{
    location.hash='#novo-torneio/synthetic-a';
    window._legacyFormatLinkTarget='synthetic-a';
    window.legacyFormatScrolls=0;
    Element.prototype.scrollIntoView=function(){if(this.id==='f2-config-mount')legacyFormatScrolls++;};
  });
  await open('synthetic-a');
  await page.evaluate(()=>renderCreateTournamentPage(document.querySelector('#view-container'),'synthetic-a'));
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>legacyFormatScrolls),1,'link antigo leva aos controles de formato');
  await open('synthetic-a');
  assert.equal(await page.evaluate(()=>legacyFormatScrolls),1,'rolagem do link antigo é consumida uma vez');
  assert.equal(await field('regulation-upload-policy').count(),0,'envio do regulamento não é opção do editor');
  let regulationSave=await save();
  assert.equal(Object.hasOwn(regulationSave.saves[0] || {},'regulationUploadPolicy'),false,'salvar não envia permissão obsoleta');
  await page.evaluate(()=>{_findTournamentById('synthetic-a').regulationUploadPolicy='organization_referees';});
  await open('synthetic-a');
  assert.equal(await field('regulation-upload-policy').count(),0,'reabertura ignora escolha antiga');
  await page.evaluate(()=>{
   window._normalTournamentLoader=window._ensureTournamentLoaded;
   window._ensureTournamentLoaded=(id,callback)=>{window._delayedEditCallback=callback;};
   window._editRouteFreshId='';window._editRouteLoadedTournament=null;
   window._testEditId='synthetic-b';location.hash='#novo-torneio/synthetic-b';
   renderCreateTournamentPage(document.querySelector('#view-container'),'synthetic-b');
  });
  await page.waitForFunction(()=>typeof window._delayedEditCallback==='function');
  await page.evaluate(()=>{location.hash='#dashboard';});
  await page.waitForTimeout(20);
  await page.evaluate(()=>{
   const callback=window._delayedEditCallback;window._delayedEditCallback=null;
   callback(window._serverFixtures['synthetic-b']);
  });
  assert.equal(await page.evaluate(()=>location.hash),'#dashboard','late read does not navigate back after leaving the edit route');
  assert.equal(await page.evaluate(()=>_editRouteFreshId),'','leaving the route invalidates the pending marker');
  await page.evaluate(()=>{window._ensureTournamentLoaded=window._normalTournamentLoader;});
  await open('synthetic-b');
  assert.equal(await field('tourn-name').inputValue(),'synthetic-b','same tournament reopens through a new canonical read');
  await page.evaluate(()=>{_findTournamentById('synthetic-a').regulationUploadPolicy='invalid';});
  await open('synthetic-a');
  assert.equal(await field('regulation-upload-policy-warning').count(),0,'valor legado inválido não bloqueia envio nem edição');
  await page.evaluate(()=>{_findTournamentById('synthetic-a').regulationUploadPolicy='organization_referees';});
  await page.evaluate(async()=>{
    AppStore.currentUser={uid:'visitor'};
    const fresh=await new Promise(resolve=>_ensureTournamentLoaded('synthetic-a',resolve,true));
    _editRouteFreshId='synthetic-a';
    _editRouteLoadedTournament={id:'synthetic-a',tournament:fresh};
    renderCreateTournamentPage(document.querySelector('#view-container'),'synthetic-a');
  });
  assert.match(await page.locator('#view-container').innerText(),/Só a organização pode editar/);
  assert.equal(await page.locator('#view-container #form-create-tournament').count(),0,'visitante não recebe formulário editável');
  await page.evaluate(()=>{AppStore.currentUser={uid:'synthetic-org'};});
  // Falha da TV depois da confirmação da ficha e da personalização.
  await open('synthetic-a');
  await field('tourn-name').fill('Nome com recibo');
  await page.evaluate(() => {
    window._tournamentEditorHasOtherChanges = () => true;
    window._readTournamentBrandingPatch = () => ({ titleColor: '#123456' });
    window._tvEditorHasChanges = () => true;
    window._tvEditorSaveChanges = async () => { throw new Error('private server detail'); };
  });
  const partial = await save();
  assert.equal(partial.saves.length, 2, 'ficha e personalização foram enviadas antes da TV');
  const receipt = await active().locator('.sp-form-overview-receipt').innerText();
  assert.match(receipt, /create.receipt.form.*create.receipt.applied/s);
  assert.match(receipt, /create.receipt.tv.*create.receipt.failed/s);
  assert(!receipt.includes('private server detail'));
  assert.equal(await active().locator('#form-create-tournament').count(), 1, 'editor permanece aberto');
  await page.evaluate(() => {
    window._readTournamentBrandingPatch = () => ({});
    window._tvEditorHasChanges = () => false;
  });
  await open(null);
  assert.equal(await field('edit-tournament-id').inputValue(),'');
  assert.equal(await field('tourn-name').inputValue(),'','creation does not inherit edited name');
  assert.equal(await field('regulation-upload-policy').count(),0,'criação também não configura permissão');
  await page.evaluate(() => {
    window._applyBuiltInTemplateInCreate(window._builtinTournamentPreset('ranking', 'Beach Tennis'));
    window._f2SchedManual(true);
    window._drawBalanceConfirmed = true;
    document.getElementById('tourn-start-date').value = '2030-01-02';
    document.getElementById('tourn-end-date').value = '2030-01-02';
  });
  await page.evaluate(() => {
    window._error = (...args) => alerts.push(args.map(x => x?.stack || String(x)));
    window._warn = (...args) => alerts.push(args.map(String));
  });
  const ranked = await save();
  assert.equal(ranked.saves[0]?.format, 'Liga', JSON.stringify({ranked, errors}));
  assert.equal(ranked.saves[0]?.drawMode, 'sorteio');
  await open(null);
  await field('tourn-name').fill('Creation draft');
  await open(null,false);
  assert.equal(await field('tourn-name').inputValue(),'Creation draft');
  assert.equal(await page.locator('#form-create-tournament').count(),1);
  assert.deepEqual(errors,[],'complete real editor flow has no browser exceptions');
  await page.addScriptTag({path:path.join(root,'js/router.js')});
  await page.evaluate(()=>{window._log=()=>{};window._warn=()=>{};location.hash='#dashboard';initRouter();});
  const buttonReadStart=await page.evaluate(()=>_ensureReadCount);
  await page.evaluate(()=>{window._serverFixtures['synthetic-a']=JSON.parse(JSON.stringify(_findTournamentById('synthetic-a')));window.openEditModal('synthetic-a');});
  await page.waitForFunction(()=>_activeEditRouteId==='synthetic-a');
  assert.equal(await page.evaluate(reads=>_ensureReadCount-reads,buttonReadStart),1,'button entry with the production router reads the canonical document once');
  await page.evaluate(()=>{
   window._savedTournamentLoader=window._ensureTournamentLoaded;
   window._ensureTournamentLoaded=(id,callback)=>{window._delayedButtonCallback=callback;};
   location.hash='#dashboard';initRouter();window.openEditModal('synthetic-a');
  });
  await page.waitForFunction(()=>typeof window._delayedButtonCallback==='function');
  await page.evaluate(()=>{location.hash='#terms';initRouter();window._hashAfterLeavingEdit=location.hash;});
  await page.evaluate(()=>{const callback=window._delayedButtonCallback;window._delayedButtonCallback=null;callback(window._serverFixtures['synthetic-a']);});
  assert.equal(await page.evaluate(()=>location.hash),await page.evaluate(()=>window._hashAfterLeavingEdit),'button response does not navigate back after leaving during load');
  await page.evaluate(()=>{window._ensureTournamentLoaded=window._savedTournamentLoader;});
  console.log('✓ real editor: valid capacities save normally; incomplete capacities are kept in the draft without blocking the button');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
