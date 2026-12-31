'use strict';
const assert = require('assert/strict'), fs = require('fs'), vm = require('vm'), crypto = require('crypto');
const { makeCreateTournament, WINDOW_MS } = require('../functions-autodraw/tournament-create');
const { makeSaveTournamentReplay } = require('../functions-autodraw/tournament-replay');
const win = require('../functions-autodraw/draw-core')._window;
const mirror = require('../functions-autodraw/vendor/match-roster');
const server = fs.readFileSync('functions-autodraw/index.js','utf8');
class HttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
const configSource = server.slice(server.indexOf('const _CAMPOS_CONFIG_TORNEIO'), server.indexOf('function _fasesDeConfiguracaoAtualizaveis'));
const config = new Function('HttpsError', configSource + '\nreturn {fields:_CAMPOS_CONFIG_TORNEIO,cloneConfig:_clonaConfigDeclarativa};')(HttpsError);
const boundarySource = server.slice(server.indexOf('function _applyWriteBoundary('),server.indexOf('\n// Re-sorteio:',server.indexOf('function _applyWriteBoundary(')));
const boundary = new Function('drawWindow','_agenda','HttpsError','ScoreplaceRefereeRoster',boundarySource+'\nreturn _applyWriteBoundary;')(win,require('../functions-autodraw/agenda-core'),HttpsError,require('../functions-autodraw/vendor/referee-roster.js'));
const copy = x => JSON.parse(JSON.stringify(x));
function fakeDB() {
  const docs = new Map(); let queue = Promise.resolve(), writes=0;
  function ref(path) { return {path,collection:n=>({doc:id=>ref(path+'/'+n+'/'+id)})}; }
  const db={docs,collection:n=>({doc:id=>ref(n+'/'+id)}),get writes(){return writes;},runTransaction(fn){
    const task=queue.then(async()=>{
      let pending=[];
      const tx={get:async r=>({exists:docs.has(r.path),data:()=>copy(docs.get(r.path))}),create:(r,x)=>{assert(!docs.has(r.path),'create-only');pending.push([r.path,copy(x)]);},update:(r,x)=>{assert(docs.has(r.path));const next=copy(docs.get(r.path));for(const [key,value] of Object.entries(x)){const parts=key.split('.');let at=next;while(parts.length>1){const part=parts.shift();at=at[part]||(at[part]={});}at[parts[0]]=copy(value);}pending.push([r.path,next]);},set:(r,x)=>{if(r.path.endsWith('/resultVisibilityFence/state'))pending.push([r.path,{revision:(docs.get(r.path)?.revision||0)+1}]);else pending.push([r.path,copy(x)]);}};
      // Exercita retry do callback sem efetivar a tentativa abortada.
      await fn(tx); pending=[];
      const result=await fn(tx);
      pending.forEach(([p,d])=>docs.set(p,d)); writes+=pending.length; return result;
    });queue=task.catch(()=>{});return task;
  }};return db;
}
let count=0;
async function test(label,fn){await fn();console.log('✓ '+label);count++;}
const clock=Date.now(), id='tour_'+clock+'_'+'a'.repeat(32);
const payload={tournamentId:id,config:{name:'Copa',sport:'Tênis',format:'Eliminatórias Simples',isPublic:true}};
const auth={uid:'owner',token:{email:'org@example.com',email_verified:true}};
const read=async(tx,ref,id)=>{const snap=await tx.get(ref);if(!snap.exists)return null;await tx.get(ref.collection('resultVisibilityFence').doc('state'));return {...snap.data(),id};};
const summaryCore=require('../functions-autodraw/tournament-summary-core');
function creator(db,time=clock,helpers=()=>summaryCore.helpersDe(win),gates={}){return makeCreateTournament({db,HttpsError,FieldValue:{serverTimestamp:()=> 'server-time'},...config,...gates,validatePolicy:require('../functions-autodraw/elimination-policy-config-core').validateAndCanonicalizeExplicitPolicy,validateIntent:require('../functions-autodraw/format-intent-validation-core').validateNewFormatIntent,compile:(c,x)=>win.FORMAT2.compileToPhases(c,x),boundary,readTournament:read,summaryCore,summaryHelpers:helpers,now:()=>time});}
(async()=>{
 await test('Modo Quadra bloqueia nova criação sem revogar recibos de criação anteriores', async () => {
   const db = fakeDB(), fn = creator(db);
   assert.equal((await fn({auth,data:payload})).changed, true);
   db.docs.set('offlineOrganizerLocks/owner', { tournamentId: payload.tournamentId, schema: 1 });
   assert.equal((await fn({auth,data:payload})).changed, false);
   const writesBefore = db.writes;
   await assert.rejects(fn({auth,data:{...payload,tournamentId:'tour_'+clock+'_'+'b'.repeat(32)}}),
     {code:'failed-precondition'});
   assert.equal(db.writes, writesBefore);
 });

 await test('criação preserva torneio não listado e recusa visibilidades incompatíveis', async () => {
  const variants = [
   { isPublic:false, membersOnly:false, organizerOnly:false },
   { isPublic:false },
   { isPublic:false, membersOnly:true, organizerOnly:false }
  ];
  for (const flags of variants) {
   const db = fakeDB(), fn = creator(db);
   const result = await fn({auth,data:{...payload,config:{...payload.config,...flags}}});
   assert.equal(result.ok,true);
   const saved = db.docs.get('tournaments/'+payload.tournamentId);
   for (const [field,value] of Object.entries(flags)) assert.equal(saved[field],value);
  }
  const conflicts = [
   { isPublic:true, membersOnly:true, organizerOnly:false },
   { isPublic:true, membersOnly:true, organizerOnly:true },
   { isPublic:false, membersOnly:'false', organizerOnly:false }
  ];
  const db = fakeDB(), fn = creator(db);
  for (const flags of conflicts) {
   await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,...flags}}}), {code:'invalid-argument'});
  }
  assert.equal(db.writes,0);
 });
 await test('templates Super 8 passam por whitelist e gates antes de qualquer gravação',async()=>{
  const req=(preset,offset)=>({auth,data:{tournamentId:'tour_'+(clock+offset)+'_'+'f'.repeat(32),config:{...payload.config},templatePresetId:preset}});
  const closed=fakeDB(),closedFn=creator(closed,clock,undefined,{super8TemplatesEnabled:false});
  await assert.rejects(closedFn(req('super8_individual',101)),{code:'failed-precondition'});
  await assert.rejects(closedFn(req('unknown',102)),{code:'invalid-argument'});
  assert.equal(closed.writes,0);
  const paid=fakeDB(),paidFn=creator(paid,clock,undefined,{super8TemplatesEnabled:true});
  await assert.rejects(paidFn(req('super8_individual_elimination',103)),{code:'failed-precondition'});
  assert.equal(paid.writes,0);
  const free=fakeDB(),freeFn=creator(free,clock,undefined,{super8TemplatesEnabled:true});
  const freeReq=req('super8_individual',104); await freeFn(freeReq);
  const saved=free.docs.get('tournaments/'+freeReq.data.tournamentId);
  assert.deepEqual(saved.creationTemplate,{id:'super8_individual',version:1});
  await assert.rejects(freeFn({auth,data:{...req('super8_individual',105).data,config:{...payload.config,creationTemplate:{id:'super8_individual',version:1}}}}),{code:'invalid-argument'});
 });
 await test('política explícita inválida falha antes de criar recibo ou torneio',async()=>{
  const db=fakeDB(),fn=creator(db);
  for (const configPatch of [{politicaDaChave:'lixo'},{fmt2:{eliminatoria:{politicaDaChave:'lixo'}}}]) {
   await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,...configPatch}}}),{code:'invalid-argument'});
  }
  await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,politicaDaChave:'bye',fmt2:{eliminatoria:{ativa:true,politicaDaChave:'repescagem'}}}}}),{code:'invalid-argument'});
  assert.equal(db.writes,0);
  assert.equal(db.docs.size,0);
 });
 await test('intenção com enum inválido não cria recibo nem torneio',async()=>{
  const db=fakeDB(),fn=creator(db);
  await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,fmt2:{
    disputa:'dupla',classificationSchedule:{gamesPerUnit:3,mode:'structred'}
  }}}}),{code:'invalid-argument'});
  assert.equal(db.writes,0);
  assert.equal(db.docs.size,0);
 });
 await test('alias legado de política nasce canônico sem alterar o pedido',async()=>{
  const db=fakeDB(),tournamentId='tour_'+(clock+2)+'_'+'c'.repeat(32);
  const request={auth,data:{tournamentId,config:{...payload.config,politicaDaChave:'playin'}}};
  await creator(db)(request);
  assert.equal(request.data.config.politicaDaChave,'playin');
  assert.equal(db.docs.get('tournaments/'+tournamentId).politicaDaChave,'repescagem');
 });
 await test('criação canonicaliza sorteio prévio sem reordenar critérios esportivos',async()=>{
  const db=fakeDB(),tournamentId='tour_'+(clock+3)+'_'+'d'.repeat(32),fmt2=copy(win.FORMAT2.defaultConfig());
  fmt2.tieResolution='singles_draw_two';
  const request={auth,data:{tournamentId,config:{name:'Copa',sport:'Tênis',fmt2,
    tiebreakers:['vitorias','saldo_games','sorteio'],tiebreakersExcluded:[]}}};
  await creator(db)(request);
  const saved=db.docs.get('tournaments/'+tournamentId);
  assert.deepEqual(saved.tiebreakers,['vitorias','saldo_games'],
   'na criação, vitórias e saldo seguem como critérios; sorteio vem só antes da simples');
  assert.deepEqual(saved.tiebreakersExcluded,['sorteio'],
   'sorteio prévio não é critério esportivo nem desempata antes da simples');
  assert.deepEqual(request.data.config.tiebreakers,['vitorias','saldo_games','sorteio'],
   'canonicalização não altera o payload do cliente');
 });
 await test('validador aceita categorias nomeadas só nos seis mapas de agenda declarados',async()=>{
  const maps=['pairsPerTeamByCategory','gamesPerPairByCategory'];
  for (const map of maps) {
   const schedule={ [map]: { 'Fem Light': 2 } };
   const variants=[
    ['teamCompetition',{schedule}],
    ['fmt2',{teamCompetition:{schedule}}],
    ['phases',[{teamCompetition:{schedule}}]]
   ];
   for (const [key,value] of variants) {
    const cloned=config.cloneConfig(value,0,[key]);
    const result=key==='teamCompetition'?cloned.schedule[map]:key==='fmt2'?cloned.teamCompetition.schedule[map]:cloned[0].teamCompetition.schedule[map];
    assert.equal(result['Fem Light'],2,key+' / '+map);
    const bad=JSON.parse('{"__proto__":2}');
    const unsafeSchedule={ [map]: bad };
    const unsafeValue=key==='teamCompetition'?{schedule:unsafeSchedule}:key==='fmt2'?{teamCompetition:{schedule:unsafeSchedule}}:[{teamCompetition:{schedule:unsafeSchedule}}];
    assert.throws(()=>config.cloneConfig(unsafeValue,0,[key]),{code:'invalid-argument'});
   }
  }
  assert.throws(()=>config.cloneConfig({'Campo inválido':1},0,['fmt2']),{code:'invalid-argument'});
 });
 await test('criação preserva rodadas por categoria com nomes reais',async()=>{
  const db=fakeDB();
  const tournamentId='tour_'+(clock+1)+'_'+'b'.repeat(32);
  const teamCompetition={enabled:false,schedule:{enabled:true,gamesPerPair:3,
    pairsPerTeamByCategory:{'Fem Light':2},gamesPerPairByCategory:{'Fem Light':3}}};
  await creator(db)({auth,data:{tournamentId,config:{...payload.config,teamCompetition}}});
  const saved=db.docs.get('tournaments/'+tournamentId);
  assert.equal(saved.teamCompetition.schedule.gamesPerPairByCategory['Fem Light'],3);
  assert.equal(saved.teamCompetition.schedule.pairsPerTeamByCategory['Fem Light'],2);
 });
 await test('criação concorrente/retry grava uma vez e identidade vem do servidor',async()=>{
  const db=fakeDB();db.docs.set('users/owner',{displayName:'Organizador real'});
  const fn=creator(db), request={auth,data:copy(payload)};
  const result=await Promise.all([fn(request),fn(request)]);
  assert.equal(db.writes,3);assert.equal(result.filter(x=>x.changed).length,1);
  const t=db.docs.get('tournaments/'+id);assert.equal(t.creatorUid,'owner');assert.equal(Object.prototype.hasOwnProperty.call(t,'organizerName'),false);assert.equal(t.status,'open');assert.equal(t._nascidoEm,'server-time');assert.deepEqual(t.participants,[]);
  const summary=db.docs.get('tournaments_summary/'+id);assert.equal(summary._resumo,true);assert.equal(summary.sourceVersionMicros,clock*1000);assert.deepEqual(summary.memberUids,['owner']);assert.equal(summary.participantsCount,0);assert.equal(summary.competitorsCount,0);assert.equal(summary.matchesTotal,0);
  /* ⛔⛔ CONTRATO NOVO (27/set/2026, ordem do dono): o torneio NASCE DIVIDIDO. Esta linha exigia o
   * contrário — `assert(!t._semPesados)` — porque até aqui ele nascia inteiro e era dividido em voo.
   * Dividir em voo cria DUAS formas do mesmo torneio e quem só acerta uma falha em silêncio.
   * ⚠️ O contador junto com o marcador não é detalhe: zero tem de significar "vazio de verdade",
   * senão o leitor cai na heurística e sai buscando parte que não existe.
   * [[project_torneio_nasce_dividido]] */
  assert(Array.isArray(t._semPesados)&&t._semPesados.length,'nasce dividido');
  ['matches','participants','opponentHistory'].forEach(n=>{
    assert(t._semPesados.includes(n),'parte '+n+' nasce fora');
    assert.equal(t._nPartes&&t._nPartes[n],0,'contador de '+n+' nasce em zero');
  });
  assert(t.memberUids.includes('owner'));
  t.matches=[{id:'new-game',winner:'A'}];db.docs.set('tournaments/'+id,t);
  const retry=await fn(request);assert.deepEqual(retry.tournament.matches,t.matches);assert.equal(db.writes,3);
 });
 await test('resumo inicial exige os helpers oficiais antes de gravar raiz ou recibo',async()=>{
  const db=fakeDB(),tournamentId='tour_'+(clock+4)+'_'+'e'.repeat(32);
  await assert.rejects(creator(db,clock,()=>({}))({auth,data:{tournamentId,config:{...payload.config}}}),
    {code:'internal',message:'Não foi possível preparar o resumo inicial do torneio.'});
  assert.equal(db.writes,0);assert.equal(db.docs.size,0);
 });
 await test('auth, colisão, injeção de estado e payload grande são recusados sem escrita',async()=>{
  const db=fakeDB(),fn=creator(db);
  await assert.rejects(fn({data:payload}),{code:'unauthenticated'});
  for(const extra of [{creatorUid:'other'},{participants:[{uid:'x'}]},{phases:[{matches:[]}]},{fmt2:{participants:[]}},JSON.parse('{"scoring":{"__proto__":{"adminUids":["x"]}}}'),{name:'x'.repeat(241)}]) {
   await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,...extra}}}));
  }
  await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,fmt2:{rounds:[]}}}}),err=>err.code==='invalid-argument'&&/fmt2\.rounds/.test(err.message));
  assert.equal(db.writes,0);
  await fn({auth,data:payload});
  await assert.rejects(fn({auth:{uid:'intruder'},data:payload}),{code:'already-exists'});
  await assert.rejects(fn({auth,data:{...payload,config:{...payload.config,name:'Outra'}}}),{code:'already-exists'});
  assert.equal(db.writes,3);
 });
 await test('exclusão seguida de retry nunca recria, mesmo após limpar recibo expirado',async()=>{
  const db=fakeDB();await creator(db)({auth,data:payload});db.docs.delete('tournaments/'+id);
  await assert.rejects(creator(db)({auth,data:payload}),{code:'not-found'});
  db.docs.delete('tournamentCreationRequests/'+id);
  await assert.rejects(creator(db,clock+WINDOW_MS+60001)({auth,data:payload}),{code:'invalid-argument'});
  assert(!db.docs.has('tournaments/'+id));
 });
 await test('Personalizado opt-in mantém controles na criação real e compilador vendorizado',async()=>{
  const db=fakeDB(),cfg=win.FORMAT2.defaultConfig();
  const scoring={type:'sets',customRulesVersion:1,setsToWin:1,gamesPerSet:7,fixedSet:true,fixedSetGames:7,
   tieRule:'extend',tiebreakEnabled:false,tiebreakAt:'4',tiebreakPoints:7,tiebreakMargin:1,
   setTwoPointAdvantage:false,tiebreakTwoPointAdvantage:false,superTiebreak:false,superTiebreakPoints:10};
  cfg.eliminatoria.scoring={...scoring};
  const out=await creator(db)({auth,data:{...payload,config:{name:'Synthetic custom',sport:'Tênis',fmt2:cfg,scoring}}});
  assert.equal(out.tournament.scoring.customRulesVersion,1);
  assert.equal(out.tournament.fmt2.eliminatoria.scoring.customRulesVersion,1);
  assert.equal(out.tournament.fmt2.eliminatoria.scoring.tiebreakAt,'4');
  assert.equal(out.tournament.fmt2.eliminatoria.scoring.setTwoPointAdvantage,false);
  assert(out.tournament.phases.some(p=>p.scoring && p.scoring.customRulesVersion===1));
  const sc=out.tournament.scoring;
  assert.equal(win._validateCustomSetScore(sc,'Tênis',4,3).ok,true);
  assert.equal(win._validateCustomSetScore({...sc,setTwoPointAdvantage:true},'Tênis',4,3).ok,false);
  assert.equal(win._validateCustomSetScore({...sc,setTwoPointAdvantage:true},'Tênis',5,3).ok,true);
 });
 await test('compilador real cria fases vazias a partir de Format2 declarativo',async()=>{
  const db=fakeDB();const cfg=win.FORMAT2.defaultConfig();
  const declarative={...payload.config,fmt2:cfg};delete declarative.format;
  const out=await creator(db)({auth,data:{...payload,config:declarative}});
  assert(out.tournament.phases.length);assert.deepEqual(out.tournament.matches,[]);assert(out.tournament.fmt2);
  assert.equal(out.tournament.rulesContractVersion,2,'somente criação nova com configurador recebe contrato de títulos');
 });
 await test('marcador transitório aninhado é descartado pela fronteira do servidor',async()=>{
  const db=fakeDB(),cfg=win.FORMAT2.defaultConfig();
  cfg._renderTick=17;cfg.rodadas._draftOnly=true;
  const declarative={name:'Copa limpa',sport:'Tênis',fmt2:cfg};
  const request={auth,data:{tournamentId:'tour_'+clock+'_'+'b'.repeat(32),config:declarative}};
  const out=await creator(db)(request);
  assert(out.ok);assert(!('_renderTick' in out.tournament.fmt2));assert(!('_draftOnly' in out.tournament.fmt2.rodadas));
 });
 await test('exigir histórico no rigor é configuração, não histórico interno do torneio',async()=>{
  const db=fakeDB(),request={auth,data:{tournamentId:'tour_'+clock+'_'+'c'.repeat(32),config:{...payload.config,rigorRequire:{history:true,gender:false,category:false,age:false}}}};
  const out=await creator(db)(request);
  assert(out.ok);assert.equal(out.tournament.rigorRequire.history,true);
 });
 const replay={v:2,totalPoints:1,points:[{w:1,a:0,b:0}],scoring:{setsToWin:1},truncated:false};
 await test('jogo físico com replay remonta idêntico ao original',async()=>{
  const split=require('../js/views/tournament-split-core.js');
  const jogo={id:'m',p1:'A',p2:'B',scoreP1:6,replay};
  const parts=split.dividir({matches:[jogo],rounds:[]},['matches']);
  const mounted=split.remontar(parts);
  assert.equal(mirror.canonicalJson(mounted.matches[0]),mirror.canonicalJson(parts.matches[0].jogo));
  assert.equal(mirror.canonicalJson(mounted.matches[0]),mirror.canonicalJson(jogo));
 });
 function replayHandler(db){return makeSaveTournamentReplay({db,HttpsError,readTournament:async(tx,ref,id)=>{const t=await read(tx,ref,id);if(!t)return null;const m=await tx.get(ref.collection('matches').doc('m'));if(m.exists)t.matches=[m.data().jogo];return t;},findMatch:(t,id)=>t.matches.find(m=>m.id===id),isAdmin:(t,uid)=>t.creatorUid===uid,playerUids:m=>[m.p1Uid,m.p2Uid].filter(Boolean)});}
 await test('replay usa UID canônico e não altera placar/proposta/roster concorrentes',async()=>{
  const db=fakeDB(),fn=replayHandler(db);
  const t={creatorUid:'owner',matches:[{id:'m',p1Uid:'player',p2Uid:'opponent',p1:'A',p2:'B',winner:'A',scoreP1:6,scoreP2:3}]};
  db.docs.set('tournaments/t',t);const before={_chave:'m',_loc:{tipo:'matches',mi:0},playerUids:['player','opponent'],jogo:{...t.matches[0],pendingResult:{scoreP1:7}}};db.docs.set('tournaments/t/matches/m',before);
  const data={tournamentId:'t',matchId:'m',replay};
  await assert.rejects(fn({auth:{uid:'stranger'},data}),{code:'permission-denied'});
  assert.equal(db.writes,0);
  const first=await fn({auth:{uid:'player'},data});
  assert.equal(first.changed,true,'jogo físico sem replay recebe a primeira gravação');
  const reordered={points:[{b:0,a:0,w:1}],scoring:{setsToWin:1},truncated:false,totalPoints:1,v:2};
  const retry=await fn({auth:{uid:'player'},data:{...data,replay:reordered}});
  assert.equal(retry.changed,false,'ordem de chaves não cria novo replay');
  assert.equal(db.writes,1,'retry equivalente não escreve');
  assert(!db.docs.has('tournaments/t/resultVisibilityFence/state'));
  assert.deepEqual(db.docs.get('tournaments/t/matches/m'),{...before,jogo:{...before.jogo,replay}});assert.deepEqual(db.docs.get('tournaments/t'),t);
  const changedReplay={...replay,points:[{w:2,a:0,b:0}]};
  const changed=await fn({auth:{uid:'player'},data:{...data,replay:changedReplay}});
  assert.equal(changed.changed,true,'ponto diferente ainda é gravado');
  assert(!db.docs.has('tournaments/t/resultVisibilityFence/state'));
  assert.equal(db.writes,2);
  await assert.rejects(fn({auth,data:{...data,replay:{...replay,points:Array(601).fill({w:1})}}}),{code:'invalid-argument'});
  await assert.rejects(fn({auth,data:{...data,replay:{...replay,points:[{w:1,a:{text:'inválido'}}]}}}),{code:'invalid-argument'});
  db.docs.set('sandboxes/s',{...t,sandboxOwnerUid:'dev'});
  await assert.rejects(fn({auth:{uid:'player'},data:{...data,tournamentId:'s',sandbox:true}}),{code:'permission-denied'});
  db.docs.set('sandboxes/s/matches/m',before);
  await fn({auth:{uid:'dev'},data:{...data,tournamentId:'s',sandbox:true}});assert(db.docs.get('sandboxes/s/matches/m').jogo.replay);assert(!db.docs.has('sandboxes/s/resultsSandbox/m'));
 });
 await test('replay de torneio restrito não cria índice global de resultados',async()=>{
  const db=fakeDB(),fn=replayHandler(db);
  const jogo={id:'m',p1Uid:'player',p2Uid:'opponent',p1:'A',p2:'B'};
  db.docs.set('tournaments/oculto',{creatorUid:'owner',organizerOnly:true,matches:[jogo]});
  db.docs.set('tournaments/oculto/matches/m',{_chave:'m',_loc:{tipo:'matches',mi:0},jogo});
  await fn({auth:{uid:'owner'},data:{tournamentId:'oculto',matchId:'m',replay}});
  assert.deepEqual(db.docs.get('tournaments/oculto/matches/m').jogo.replay,replay);
  assert(!db.docs.has('tournaments/oculto/results/m'));
 });
 await test('replay sem jogo físico ou acima do teto recusa sem escrita',async()=>{
  const db=fakeDB(),fn=replayHandler(db);
  const jogo={id:'m',p1Uid:'player',p2Uid:'other'};
  db.docs.set('tournaments/sem',{creatorUid:'owner',matches:[jogo]});
  await assert.rejects(fn({auth:{uid:'owner'},data:{tournamentId:'sem',matchId:'m',replay}}),
    {code:'failed-precondition'});
  const grande={...jogo,filler:'x'.repeat(600*1024)};
  db.docs.set('tournaments/grande',{creatorUid:'owner',matches:[grande]});
  db.docs.set('tournaments/grande/matches/m',{_chave:'m',_loc:{tipo:'matches',mi:0},jogo:grande});
  const pontos=Array.from({length:600},()=>({w:1,t:'x'.repeat(250)}));
  const replayGrande={v:2,totalPoints:600,points:pontos};
  await assert.rejects(fn({auth:{uid:'owner'},data:{tournamentId:'grande',matchId:'m',replay:replayGrande}}),
    {code:'failed-precondition'});
  assert.equal(db.writes,0);
  assert(!db.docs.has('tournaments/sem/results/m'));
 });
 const source=fs.readFileSync('js/store.js','utf8');
 await test('cliente guarda replay confirmado no jogo canônico em memória',async()=>{
  const start=source.indexOf('  async saveMatchReplay(');
  const end=source.indexOf('\n  // Start real-time listener',start);
  assert(start>0&&end>start);
  const torneio={id:'t',matches:[{id:'m',p1:'A',p2:'B'}]};
  const context={window:{_torneios:[torneio],_saves:0,
    _collectAllMatches:t=>t.matches,
    FirestoreDB:{_callFn:async()=>({ok:true,replay})}}};
  vm.createContext(context);
  vm.runInContext('window.Store={tournaments:window._torneios,_saveToCache:function(){window._saves++},'+
    source.slice(start,end)+'};',context);
  assert.equal(await context.window.Store.saveMatchReplay('t','m',replay),true);
  assert.equal(torneio.matches[0].replay,replay);
  assert.equal(torneio._results,undefined);
  assert.equal(context.window._saves,1);
 });
 function browser(){
  let saves=0, calls=[], uploads=0;const context={window:{},console,Uint8Array};const w=context.window;
  w.crypto=crypto.webcrypto;w._error=()=>{};w._warn=()=>{};
  w._subirImagemTorneio=async()=>{uploads++;return 'https://image.example/'+uploads;};
  vm.createContext(context);
  const a=source.indexOf('  addTournament(data) {'),b=source.indexOf('\n  logAction(',a);
  vm.runInContext('window.AppStore={tournaments:[],currentUser:{uid:"owner"},_saveToCache(){},'+source.slice(a,b)+'};',context);
  w.AppStore._saveToCache=()=>saves++;
  w.FirestoreDB={_callFn:async(name,data)=>{calls.push({name,data});throw new Error('rede caiu');}};
  return {w,get calls(){return calls;},get uploads(){return uploads;},get saves(){return saves;}};
 }
 await test('cliente cria antes do upload e recupera ID/URL após falha sem cache antecipado',async()=>{
  const b=browser(), data={name:'Copa',sport:'Tênis',format:'Liga',logoData:'data:image/png;base64,AA'};
  let original,commandNames=[];
  b.w.FirestoreDB._callFn=async(name,request)=>{
   commandNames.push(name);
   if(name==='createTournament'){original=request;assert.equal(b.uploads,0);return {ok:true,tournament:{id:request.tournamentId,name:'Servidor'}};}
   throw new Error('resposta da imagem perdida');
  };
  await assert.rejects(b.w.AppStore.addTournament(data));assert.equal(b.w.AppStore.tournaments.length,0);assert.equal(b.saves,0);assert.equal(b.uploads,1);
  assert.deepEqual(commandNames,['createTournament','updateTournamentConfiguration']);
  let release; b.w.FirestoreDB._callFn=async(name,request)=>{
   if(name==='createTournament'){assert.deepEqual(request,original);await new Promise(r=>release=r);}
   else assert.equal(request.patch.logoUrl,'https://image.example/1');
   return {ok:true,tournament:{id:request.tournamentId,name:'Servidor'}};
  };
  const p=b.w.AppStore.addTournament(data),q=b.w.AppStore.addTournament(data);assert.equal(p,q);
  await new Promise(r=>setImmediate(r));assert.equal(b.w.AppStore.tournaments.length,0);release();const id=await p;await q;
  assert.equal(id,original.tournamentId);assert.equal(b.uploads,1);assert.equal(b.w.AppStore.tournaments.length,1);assert.equal(b.w.AppStore.tournaments[0].name,'Servidor');assert.equal(b.saves,1);
 });
 await test('estado transitório do formulário não atravessa a criação',async()=>{
  const b=browser(),data={name:'Copa',sport:'Tênis',format:'Liga',_allowConfigReset:true,_previewOnly:'x',fmt2:{grupos:1,_previewOnly:'x',rodadas:{_intervalAuto:true,_renderTick:7}}};let request;
  b.w.FirestoreDB._callFn=async(name,payload)=>{request=payload;return {ok:true,tournament:{id:payload.tournamentId,name:'Copa'}};};
  await b.w.AppStore.addTournament(data);
  const hasRuntimeKey=value=>Array.isArray(value)?value.some(hasRuntimeKey):value&&typeof value==='object'?Object.keys(value).some(k=>k.startsWith('_')||hasRuntimeKey(value[k])):false;
  assert(!hasRuntimeKey(request.config));
 });
 await test('edição faz upload da imagem original e envia somente URL',async()=>{
  const b=browser();b.w.AppStore.tournaments.push({id:'e',name:'Antigo'});let patch;
  b.w._callCF=async(name,data)=>{patch=data.patch;return {data:{tournament:{id:'e',name:'Novo',logoUrl:data.patch.logoUrl}}};};
  await b.w.AppStore.addTournament({id:'e',name:'Novo',logoData:'data:image/png;base64,AA'});
  assert.equal(b.uploads,1);assert.equal(patch.logoUrl,'https://image.example/1');assert(!('logoData' in patch));
 });
 await test('proporção só muda após resposta; erro preserva snapshot concorrente',async()=>{
  const src=fs.readFileSync('js/views/bracket-ui.js','utf8');const a=src.indexOf('window._toggleWlBalance =');
  let reject;const t={wlGroupBalance:'livre'},w={AppStore:{currentUser:{uid:'owner'},_saveToCache(){}},_findTournamentById:()=>t,_isUserOrgOrCoHost:()=>true,FirestoreDB:{_callFn:(name,data)=>{assert.equal(name,'updateTournamentConfiguration');assert.equal(data.patch.wlGroupBalance,'equilibrado');return new Promise((_,r)=>reject=r);}}};
  vm.runInNewContext(src.slice(a),{window:w});w._toggleWlBalance('t');assert.equal(t.wlGroupBalance,'livre');t.wlGroupBalance='equilibrado';reject(new Error('falha'));
  await new Promise(r=>setImmediate(r));assert.equal(t.wlGroupBalance,'equilibrado');
 });
 console.log(count+' cenários comportamentais passaram');
})().catch(err=>{console.error(err);process.exitCode=1;});
