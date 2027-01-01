const assert=require('assert/strict'),fs=require('fs'),path=require('path'),acorn=require('acorn'),{chromium}=require('@playwright/test');
const root=path.join(__dirname,'../');
const source=fs.readFileSync(root+'js/views/create-tournament.js','utf8');
const storeSource=fs.readFileSync(root+'js/store.js','utf8');
const storeMethod=storeSource.slice(storeSource.indexOf('  addTournament(data) {'),storeSource.indexOf('\n  logAction(',storeSource.indexOf('  addTournament(data) {'))).replace(/,\s*$/,'');
let testSettings,handler,branding,discard,askBalance,scoring,chooseCover,editorRoot,editorField,hasDraw;
function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id?.name==='editedTestSettings')testSettings=source.slice(n.start,n.end);if(n.type==='FunctionDeclaration'&&n.id&&n.id.name==='_perguntarEquilibrio')askBalance=source.slice(n.start,n.end);if(n.type==='AssignmentExpression'){const left=source.slice(n.left.start,n.left.end);if(left==='window._tournamentHasDraw')hasDraw=source.slice(n.start,n.end)+';';if(left==='window._createTournamentEditorRoot')editorRoot=source.slice(n.start,n.end)+';';if(left==='window._createTournamentEditorField')editorField=source.slice(n.start,n.end)+';';if(left==='window._saveTournamentClickHandler')handler=source.slice(n.start,n.end)+';';if(left==='window._readTournamentBrandingPatch')branding=source.slice(n.start,n.end)+';';if(left==='window._discardCreateTournament')discard=source.slice(n.start,n.end)+';';if(left==='window._maybeShowScoringReconcile')scoring=source.slice(n.start,n.end)+';';if(left==='window._chooseCoverMode')chooseCover=source.slice(n.start,n.end)+';';}for(const v of Object.values(n)){if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')visit(v);}}
const tree = acorn.parse(source, { ecmaVersion:'latest' });
visit(tree);
const closedEditorGuard = tree.body.find(node => node.type === 'FunctionDeclaration' &&
  node.id.name === '_isTournamentClosedForEditor');
assert.ok(closedEditorGuard, 'a guarda real de encerramento faz parte do script de edição');
const closedEditorSource = source.slice(closedEditorGuard.start, closedEditorGuard.end);
(async()=>{const b=await chromium.launch();try{const p=await b.newPage();await p.setContent('<form id="form-create-tournament"></form><button id="btn-save-tournament">Salvar</button>');
await p.addScriptTag({path:root+'js/domain/tv-result-visibility.js'});
await p.addScriptTag({path:root+'js/views/tournament-date-card.js'});
await p.addScriptTag({path:root+'js/views/tournament-form-overview.js'});
await p.evaluate((src)=>{
 const ids=[...src.matchAll(/(?:getElementById|capacityField)\(['"]([^'"]+)['"]\)/g)].map(x=>x[1]);
 for(const id of ids){if(document.getElementById(id))continue;const e=document.createElement('input');e.id=id;document.body.append(e);}
 for(const [id,v] of Object.entries({'edit-tournament-id':'e','tourn-name':'Nome editado','select-formato':'elim_simples','tourn-sport':'Tênis'})){const e=document.getElementById(id);if(e)e.value=v;}
 window._t=(k)=>k;window._autoDrawAgendadoNoForm=()=>false;window._sportBaseName=x=>x;window._gsmReadHidden=()=>({type:'simple'});
 window._readRegistrationSettings=()=>({source:'scoreplace',pricing:{mode:'single',cents:0}});
 window._allowSelfDeactEl=()=>null;window._f2GetConfig=()=>({classifAtiva:false,eliminatoria:{ativa:true}});
 window._readRegistrationSettings=()=>({source:'scoreplace',pricing:{mode:'single',cents:0,centsByCategory:{}}});
 window._spinButton=(btn,label)=>{btn.disabled=true;btn.innerHTML='<span class="btn-spinner"></span>'+label;};
 window._spinButtonDone=(btn)=>{btn.disabled=false;btn.innerHTML='Salvar';};
 window._canCreateTournament=()=>true;window._getCreateFormCategoryData=()=>({});window._readEstimatedGameHours=()=>null;window._readPhaseCallOrder=()=>null;window.closeModal=()=>{};
 window._readTournamentDateColors=()=>({background:'#216b96',text:'#ffffff',day:'#ffffff',month:'#ffc400',time:'#e5f4fc'});
 window._notes=[];window.showNotification=(...x)=>window._notes.push(x);window.showAlertDialog=(...x)=>window._notes.push(x);
 window._error=(...x)=>window._notes.push(x.map(y=>String(y)));
 window.AppStore={currentUser:{uid:'owner'},tournaments:[{id:'e',name:'Antigo',format:'Eliminatórias Simples'}],addTournament:async data=>{window._sent=data;return data.id||'CREATED';}};
},handler);
await p.addScriptTag({content:fs.readFileSync(root+'js/views/format2.js','utf8')});const coordination=source.slice(source.indexOf('window._tournamentEditorSnapshot ='),source.indexOf('window._saveTournamentClickHandler ='));
await p.addScriptTag({content:closedEditorSource+';'+hasDraw+editorRoot+editorField+testSettings+';'+askBalance+';'+scoring+branding+coordination+handler+discard+chooseCover});
await p.addScriptTag({content:'window._actualStoreAdd=({' + storeMethod + '}).addTournament;'});
await p.evaluate(()=>{window._realMaybeShowScoringReconcile=window._maybeShowScoringReconcile;window._maybeShowScoringReconcile=()=>false;});
await p.evaluate(()=>{
 window._tvEditorHasChanges=()=>true;
 window._tvEditorSaveChanges=async()=>{window._tvSaved=true;};
});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert(await p.evaluate(()=>window._tvSaved),'Salvar do topo publica a tela No ar editada');
assert.deepEqual(await p.evaluate(()=>window._sent),{id:'e',name:'Nome editado'},'salvar tela envia só o nome alterado, sem a grade publicada');
assert.equal(await p.evaluate(()=>window.AppStore.tournaments[0].name),'Antigo','o stub de persistência não altera a ficha local');
assert(await p.evaluate(()=>window._notes.some(n=>n[0]==='Personalização salva')));
await p.evaluate(()=>{
 document.getElementById('tourn-name').value='Antigo';
 window._tvEditorHasChanges=()=>false;window._sent=undefined;window._notes=[];
 window.AppStore.tournaments[0].logoUrl='https://storage.example/logo-old.png';
 const logo=document.getElementById('tourn-logo-data');logo.value='data:image/png;base64,AAAA';
});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert.deepEqual(await p.evaluate(()=>Object.keys(window._sent).sort()),['id','logoData'],
 'salvar novo logo envia só o logo, sem grade, jogos ou campos da ficha');
assert(await p.evaluate(()=>window._notes.some(n=>n[0]==='Personalização salva')));
await p.evaluate(()=>{
 const field=document.createElement('input');field.id='snapshot-test-field';field.value='old';
 document.querySelector('form').append(field);window._captureTournamentEditorBaseline();
 field.value='new';window._tvEditorHasChanges=()=>true;window._tvSaved=false;
 window._tvEditorSaveChanges=async()=>{window._tvSaved=true;};
 document.getElementById('tourn-logo-data').value='';
 window._writes=[];window.AppStore.addTournament=async data=>{window._writes.push(data);return data.id;};
});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert(await p.evaluate(()=>window._tvSaved),'edição conjunta publica TV depois da ficha');
assert(await p.evaluate(()=>window._writes.some(data=>Object.hasOwn(data,'format'))),'edição conjunta envia a configuração da ficha');
assert(await p.evaluate(()=>['dateCardColors','logoData','logoShape','coverColor','coverMode','titleColor','tvLayout','tvScreens','tvResultVisibility']
 .every(key=>!Object.hasOwn(window._writes[0],key))), 'a primeira escrita exclui marca e TV');
await p.evaluate(()=>{
 window._notes=[];
 window._readTournamentDateColors=()=>({...ScorePlaceDateCard.DEFAULTS,background:'#123456',typography:{...ScorePlaceDateCard.TYPOGRAPHY_DEFAULTS}});
 window._tvEditorSaveChanges=async()=>{throw new Error('rede indisponível');};
});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert(await p.evaluate(()=>window._notes.some(n=>n[0]==='create.receipt.title' && n[1].includes('create.receipt.form · create.receipt.applied') && n[1].includes('create.receipt.tv · create.receipt.failed'))),
 'falha da TV informa gravação parcial');
await p.evaluate(()=>{
 window._readTournamentDateColors=()=>({...ScorePlaceDateCard.DEFAULTS,background:'#123456',typography:{...ScorePlaceDateCard.TYPOGRAPHY_DEFAULTS}});
 window._writes=[];window._tournamentEditorBaseline=null;
});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert(await p.evaluate(()=>window._writes.some(p=>p.dateCardColors?.background==='#123456')),
 'cartão de datas com TV usa a escrita visual');
await p.evaluate(()=>{
 document.getElementById('snapshot-test-field').remove();document.getElementById('tourn-logo-data').value='';window._tournamentEditorBaseline=null;
 window._readTournamentDateColors=()=>({...ScorePlaceDateCard.DEFAULTS,typography:{...ScorePlaceDateCard.TYPOGRAPHY_DEFAULTS}});
 window._tvEditorHasChanges=()=>false;
 window.AppStore.addTournament=async data=>{window._sent=data;return data.id||'CREATED';};
});
await p.evaluate(()=>{document.getElementById('tourn-logo-data').value='';window._notes=[];window._sent=undefined;});
await p.evaluate(()=>window._saveTournamentClickHandler());
const edited=await p.evaluate(()=>({sent:window._sent,notes:window._notes}));
assert.equal(edited.sent.id,'e','edição envia ID: sem ele o store criava outro torneio');
assert(!Object.hasOwn(edited.sent,'logoData'),'logo vazio durante a carga não remove o logo existente');
assert(edited.notes.some(n=>n[0]==='create.tournamentUpdated'));
await p.evaluate(()=>{
 window.AppStore.tournaments[0].coverMode='photo';
 window.AppStore.tournaments[0].coverUrl='https://storage.example/cover-old.png';
 window.AppStore.tournaments[0].matches=[{id:'published-match-1',court:'Quadra 1'}];
 document.getElementById('tourn-cover-mode').value='photo';
 document.getElementById('tourn-cover-data').value='';
 window._editLogoHydrating='e';
 window._sent=undefined;
 return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverPhotoData'),'capa ainda hidratando não vira remoção');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverMode'),'a ficha não reenvia o modo da capa durante a hidratação');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverUrl'),'salvar ficha não apaga a URL publicada da capa');
await p.evaluate(()=>{
 document.getElementById('tourn-cover-mode').value='color';
 window._coverModeChosenByUser=false;window._sent=undefined;
 return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverMode'),
 'a ficha preserva o modo da capa durante a hidratação');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverPhotoData'),
 'formulário não envia remoção da capa sem escolha explícita');
assert(!Object.hasOwn(await p.evaluate(()=>window._readTournamentBrandingPatch('e')),'coverPhotoData'),
 'salvamento visual também preserva a capa durante a hidratação');
await p.evaluate(()=>{
 // O usuário experimentou Cor e voltou para Foto antes de salvar.
 window._setCoverMode=mode=>{document.getElementById('tourn-cover-mode').value=mode;if(mode==='color')document.getElementById('tourn-cover-data').value='';};
 for(const mode of ['color','photo']){
   const button=document.createElement('button');button.id='cover-mode-'+mode;
   button.setAttribute('onclick',`window._chooseCoverMode('${mode}')`);document.body.append(button);
 }
 document.getElementById('cover-mode-color').click();
 document.getElementById('cover-mode-photo').click();
 window._sent=undefined;return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverPhotoData'),
 'alternar Cor → Foto sem nova imagem preserva a capa publicada');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverUrl'));
await p.evaluate(()=>document.getElementById('cover-mode-color').click());
assert.equal(await p.evaluate(()=>window._readTournamentBrandingPatch('e').coverPhotoData),'',
 'troca explícita para cor pode remover a foto publicada');
assert.equal(await p.evaluate(()=>window._readTournamentBrandingPatch('e')._coverRemovalRequested),true);
await p.evaluate(()=>document.getElementById('cover-mode-photo').click());
await p.evaluate(()=>{
 window._editLogoHydrating='';document.getElementById('tourn-cover-data').value='data:image/png;base64,BBBB';
 return window._saveTournamentClickHandler();
});
assert.equal(await p.evaluate(()=>window._sent.coverPhotoData),'data:image/png;base64,BBBB',
 'foto nova continua editável com jogos publicados');
await p.evaluate(()=>{window._editLogoHydrating='e';document.getElementById('tourn-cover-data').value='';});
await p.evaluate(()=>{
 window._stubAddTournament=window.AppStore.addTournament;
 window.AppStore.addTournament=window._actualStoreAdd;
 const realAdd=window.AppStore.addTournament;
 window.AppStore.addTournament=function(data){window._tourDataAtStore=structuredClone(data);return realAdd.call(this,data);};
 window.AppStore._saveToCache=()=>{};
 window._remotePatch=undefined;
 window._callCF=async (_name,command)=>{window._remotePatch=command.patch;return {data:{tournament:{id:'e',coverMode:'photo',coverUrl:'https://storage.example/cover-old.png'}}};};
 return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._remotePatch),'coverUrl'),'com hidratação ativa, o comando real da store preserva a URL da capa');
assert(!Object.hasOwn(await p.evaluate(()=>window._tourDataAtStore),'coverPhotoData'),
 'com jogos publicados e hidratação ativa, tourData chega à store sem comando de remoção da capa');
assert.equal(await p.evaluate(()=>window.AppStore.tournaments[0].coverUrl),'https://storage.example/cover-old.png');
assert.deepEqual(await p.evaluate(()=>window.AppStore.tournaments[0].matches),[{id:'published-match-1',court:'Quadra 1'}],
 'salvar a ficha durante o torneio preserva os jogos publicados');
await p.evaluate(()=>{
 document.getElementById('cover-mode-color').click();
 document.getElementById('cover-mode-photo').click();
 window._remotePatch=undefined;
 return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._tourDataAtStore),'coverPhotoData'),
 'Cor → Foto chega à store real sem comando vazio para remover a capa');
assert(!Object.hasOwn(await p.evaluate(()=>window._remotePatch || {}),'coverUrl'),
 'Cor → Foto não apaga a URL publicada no comando remoto');
await p.evaluate(()=>{
 window._remotePatch=undefined;
 return window.AppStore.addTournament({id:'e',coverPhotoData:''});
});
assert(!Object.hasOwn(await p.evaluate(()=>window._remotePatch || {}),'coverUrl'),
 'payload vazio sem intenção explícita não apaga a URL da capa');
await p.evaluate(()=>{
 window._remotePatch=undefined;
 return window.AppStore.addTournament({id:'e',coverMode:'color',coverPhotoData:''});
});
assert(!Object.hasOwn(await p.evaluate(()=>window._remotePatch || {}),'coverMode'),
 'campo vazio acidental também não deixa modo cor com foto publicada');
await p.evaluate(()=>{
 window._remotePatch=undefined;
 return window.AppStore.addTournament({id:'e',coverMode:'color',coverPhotoData:'',_coverRemovalRequested:true});
});
assert.equal(await p.evaluate(()=>window._remotePatch.coverUrl),'',
 'clicar Cor preserva a opção de apagar a foto publicada');
assert(!Object.hasOwn(await p.evaluate(()=>window._remotePatch),'_coverRemovalRequested'),
 'marcador de intenção é local e não vai ao servidor');
await p.evaluate(()=>{window.AppStore.addTournament=window._stubAddTournament;});
await p.evaluate(()=>{window._editLogoHydrating='';window._sent=undefined;return window._saveTournamentClickHandler();});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverPhotoData'),'foto publicada sem base64 também é omitida depois da hidratação');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverMode'));
await p.evaluate(()=>{window._editLogoHydrating='';window.AppStore.tournaments[0].coverMode='color';window.AppStore.tournaments[0].coverUrl='';document.getElementById('tourn-cover-mode').value='color';});
await p.evaluate(()=>{window._logoRemovalRequested=true;window._sent=undefined;window._notes=[];});
await p.evaluate(()=>window._saveTournamentClickHandler());
assert.deepEqual(await p.evaluate(()=>window._sent),{id:'e',logoData:''},
 'somente remover o logo explicitamente envia o campo vazio');
await p.evaluate(()=>{
 window._logoRemovalRequested=true;
 window._discardCreateTournament();
 window.AppStore.tournaments.push({id:'outro',name:'Outro',logoUrl:'https://storage.example/outro.png',coverColor:'#000000'});
 document.getElementById('edit-tournament-id').value='outro';
 document.getElementById('tourn-cover-color').value='#123456';
 window._sent=undefined;
 return window._saveTournamentClickHandler();
});
assert.equal(await p.evaluate(()=>window._logoRemovalRequested),false,'descartar limpa intenção de remover logo');
assert.equal(await p.evaluate(()=>window._sent.coverColor),'#123456');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'logoData'),'salvar outro torneio após descartar não remove seu logo');
await p.evaluate(()=>{
 window._logoRemovalRequested=true;
 document.getElementById('tourn-logo-data').value='';
 window.AppStore.addTournament=async()=>{throw new Error('falha de rede');};
 return window._saveTournamentClickHandler();
});
assert.equal(await p.evaluate(()=>window._logoRemovalRequested),false,'erro de gravação limpa a intenção de remover logo');
await p.evaluate(()=>{
 window.AppStore.addTournament=async data=>{window._sent=data;return data.id;};
 window.AppStore.tournaments[0].logoUrl='';
 window.AppStore.tournaments[0].coverColor=document.getElementById('tourn-cover-color').value;
 document.getElementById('edit-tournament-id').value='e';
 document.getElementById('tourn-logo-data').value='';
 window._logoRemovalRequested=true;
 window._autoDrawAgendadoNoForm=()=>true;
 window._showDrawBalanceOverlay=opts=>{window._pendingBalance=opts;};
 return window._saveTournamentClickHandler();
});
assert.equal(await p.evaluate(()=>window._logoRemovalRequested),false,'aguardar decisão do sorteio não deixa remoção do logo pendente');
await p.evaluate(()=>{window._pendingBalance.onCancel();window._autoDrawAgendadoNoForm=()=>false;window.AppStore.tournaments[0].logoUrl='https://storage.example/logo-old.png';window._sent=undefined;return window._saveTournamentClickHandler();});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'logoData'),'Salvar após cancelar sorteio preserva o logo');
await p.evaluate(()=>{
 window.AppStore.tournaments[0].logoUrl='';
 window._logoRemovalRequested=true;
 window._maybeShowScoringReconcile=window._realMaybeShowScoringReconcile;
 window._readScoringFromForm=()=>({type:'sets'});
 window._scoringMeaningfullyChanged=()=>true;
 window._scoringReconcileImpact=()=>({playedCount:1});
 window._showScoringChangePreview=(...args)=>{window._pendingScoring=args;};
 return window._saveTournamentClickHandler();
});
assert.equal(await p.evaluate(()=>window._logoRemovalRequested),false,'aguardar decisão da pontuação não deixa remoção do logo pendente');
await p.evaluate(()=>{
 window.AppStore.tournaments[0].coverMode='photo';
 window.AppStore.tournaments[0].coverUrl='https://storage.example/cover-old.png';
 document.getElementById('tourn-cover-mode').value='color';
 document.getElementById('tourn-cover-data').value='';
 window._editLogoHydrating='e';window._coverModeChosenByUser=true;
 window._pendingScoring[6]();
 window._maybeShowScoringReconcile=()=>false;
 window.AppStore.tournaments[0].logoUrl='https://storage.example/logo-old.png';
 window._sent=undefined;return window._saveTournamentClickHandler();
});
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'logoData'),'Salvar após cancelar pontuação preserva o logo');
assert(!Object.hasOwn(await p.evaluate(()=>window._sent),'coverPhotoData'),
 'Salvar após cancelar pontuação preserva a capa publicada');
await p.evaluate(()=>{
 document.getElementById('edit-tournament-id').value=''; document.getElementById('tourn-name').value='Nova copa';
 window._notes=[];window._beforeHash=location.hash;
 window.AppStore.addTournament=data=>{window._firstRequest=data;return new Promise((resolve,reject)=>{window._resolveCreation=resolve;window._rejectCreation=reject;});};
 window._saveTournamentClickHandler();
});
assert(await p.evaluate(()=>document.getElementById('btn-save-tournament').disabled));
assert(await p.evaluate(()=>document.getElementById('btn-save-tournament').textContent.includes('Salvando…')),'o salvar pendente informa visualmente que está processando');
assert.equal(await p.evaluate(()=>window._notes.length),0,'não anuncia sucesso antes da confirmação');
assert(await p.evaluate(()=>location.hash===window._beforeHash));
await p.evaluate(()=>window._rejectCreation(new Error('falha de rede')));
await p.waitForFunction(()=>!document.getElementById('btn-save-tournament').disabled);
assert(await p.evaluate(()=>window._notes.some(n=>n[0]==='auth.error')));
assert(await p.evaluate(()=>location.hash===window._beforeHash));
await p.evaluate(()=>{
 window._notes=[];
 window.AppStore.addTournament=async data=>{window._sameRequest=data===window._firstRequest;return 'confirmed-id';};
 return window._saveTournamentClickHandler();
});
assert(await p.evaluate(()=>window._sameRequest),'retry recupera a mesma intenção');
assert.equal(await p.evaluate(()=>location.hash),'#tournaments/confirmed-id');
assert(await p.evaluate(()=>!document.getElementById('btn-save-tournament').disabled));
console.log('✓ formulário real em Chromium: ID de edição, espera, falha sem sucesso/navegação e recuperação do mesmo pedido');
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});
