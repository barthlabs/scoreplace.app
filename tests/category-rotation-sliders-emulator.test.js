'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { createRequire } = require('node:module');
const project = 'demo-scoreplace';

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    const fs = require('node:fs'), os = require('node:os'), net = require('node:net');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-category-sliders-'));
    try {
      const port = await new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject).listen(0, '127.0.0.1', () => {
          const value = server.address().port;
          server.close(() => resolve(value));
        });
      });
      const config = path.join(temp, 'firebase.json');
      fs.writeFileSync(config, JSON.stringify({ emulators: { firestore: { host:'127.0.0.1',port },ui:{enabled:false} } }));
      const output = require('./emulador').rodarNoEmulador(['emulators:exec','--only','firestore','--project',project,
        '--config',config,'node tests/category-rotation-sliders-emulator.test.js'], {
        cwd:path.resolve(__dirname,'..'),env:{...process.env,PATH:'/opt/homebrew/opt/openjdk/bin:'+process.env.PATH},
        timeout:180000,stdio:['ignore','pipe','pipe']
      });
      assert.match(output,/category sliders physical: OK/);
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
    return;
  }
  assert.match(process.env.FIRESTORE_EMULATOR_HOST,/^127\.0\.0\.1:\d+$/);
  process.env.GCLOUD_PROJECT=project;
  process.env.FIREBASE_CONFIG=JSON.stringify({projectId:project});
  const api=require('../functions-autodraw/index.js');
  const backend=createRequire(require.resolve('../functions-autodraw/index.js'));
  const db=backend('firebase-admin/firestore').getFirestore();
  const format=backend('./draw-core.js')._window.FORMAT2;
  const owner='B17n7JCXYOfqahlcLZ0fKxGGyUu1';
  const invoke=(name,data,uid=owner)=>api[name].run({auth:{uid,token:{uid}},data,rawRequest:{headers:{}}});
  const id='tour_'+Date.now()+'_'+randomBytes(16).toString('hex');
  const categories=['Alpha','Beta','Gamma'];
  const cfg=format.defaultConfig('Beach Tennis');
  Object.assign(cfg,{disputa:'dupla',parceria:'rotation_groups',classifAtiva:true,grupos:1,classificados:2,classifScope:'per_group',classificationSliderMode:'category'});
  cfg.eliminatoria.ativa=false;
  cfg.rotationCategoryRules=[
    {category:'Alpha',groupFormation:{mode:'size',value:4},rounds:3,allowRepeatPartners:false,destination:'ranking'},
    {category:'Beta',groupFormation:{mode:'size',value:8},rounds:7,allowRepeatPartners:false,destination:'ranking'},
    {category:'Gamma',groupFormation:{mode:'size',value:12},rounds:3,allowRepeatPartners:false,destination:'ranking'}
  ];
  const compiled=format.compileToPhases(cfg,{sport:'Beach Tennis',categories});
  const created=await invoke('createTournament',{tournamentId:id,config:{...compiled.topLevel,
    name:'Sliders sintéticos',sport:'Beach Tennis',fmt2:cfg,combinedCategories:categories}});
  assert.equal(created.ok,true,JSON.stringify(created));
  const ref=db.collection('tournaments').doc(id);
  const fresh=()=>ref.get().then(s=>s.data());
  assert.deepEqual((await fresh()).fmt2.rotationCategoryRules,cfg.rotationCategoryRules);
  assert.equal((await fresh()).fmt2.classificationSliderMode,'category');
  await ref.update({testModeEnabled:true});
  const repeated=structuredClone(cfg);repeated.rotationCategoryRules[1].rounds=14;repeated.rotationCategoryRules[1].allowRepeatPartners=true;
  const repeatedCompiled=format.compileToPhases(repeated,{sport:'Beach Tennis',categories});
  await invoke('updateTournamentConfiguration',{tournamentId:id,patch:{...repeatedCompiled.topLevel,fmt2:repeated,phases:repeatedCompiled.phases}});
  assert.deepEqual((await fresh()).phases[0].classification.rotationCategoryRules,repeated.rotationCategoryRules);
  assert.equal((await fresh()).testModeEnabled,true);
  for (const mutate of [c=>{c.rotationCategoryRules[0].category='Não declarada';},
    c=>{c.rotationCategoryRules[0].rounds=7;},c=>{c.rotationCategoryRules[0].groupFormation.value=3;}]) {
    const invalid=structuredClone(repeated);mutate(invalid);
    await assert.rejects(invoke('updateTournamentConfiguration',{tournamentId:id,patch:{name:'Não salvar',fmt2:invalid}}),{code:'invalid-argument'});
    assert.deepEqual((await fresh()).fmt2.rotationCategoryRules,repeated.rotationCategoryRules);
  }
  const twoPhases=structuredClone(cfg);
  twoPhases.eliminatoria.ativa=true;twoPhases.eliminatoria.openReiRainha=true;twoPhases.eliminatoria.qualifyAll=true;
  twoPhases.rotationCategoryRules.forEach(r=>{r.destination='elimination';});
  twoPhases.eliminatoria.formationCategoryRules=twoPhases.rotationCategoryRules.map(r=>({...r,
    groupFormation:{mode:'size',value:4},rounds:3}));
  const secondCompiled=format.compileToPhases(twoPhases,{sport:'Beach Tennis',categories});
  await invoke('updateTournamentConfiguration',{tournamentId:id,patch:{...secondCompiled.topLevel,fmt2:twoPhases,phases:secondCompiled.phases}});
  assert.deepEqual((await fresh()).phases[1].classification.rotationCategoryRules,twoPhases.eliminatoria.formationCategoryRules);
  assert.deepEqual((await fresh()).phases[0].classification.rotationCategoryRules,twoPhases.rotationCategoryRules);
  const diverged=structuredClone(secondCompiled.phases);diverged[1].classification.rotationCategoryRules[0].rounds=7;
  await assert.rejects(invoke('updateTournamentConfiguration',{tournamentId:id,patch:{fmt2:twoPhases,phases:diverged}}),{code:'invalid-argument'});
  cfg.eliminatoria.formationCategoryRules=null; // remoção explícita da fase, nunca omissão de cliente antigo
  const common=structuredClone(cfg);common.classificationSliderMode='common';
  common.rotationCategoryRules=cfg.rotationCategoryRules.map(r=>({...r,groupFormation:{mode:'size',value:4},rounds:3}));
  await invoke('updateTournamentConfiguration',{tournamentId:id,patch:{fmt2:common}});
  assert.equal((await fresh()).fmt2.classificationSliderMode,'common');
  assert((await fresh()).fmt2.rotationCategoryRules.every(r=>r.groupFormation.value===4&&r.rounds===3));
  await invoke('updateTournamentConfiguration',{tournamentId:id,patch:{fmt2:cfg}});
  const restored=await fresh();
  assert.deepEqual(restored.phases[0].classification.rotationCategoryRules,cfg.rotationCategoryRules);
  const sbId='sb_'+id+'_sliders',sb=db.collection('sandboxes').doc(sbId);
  const batch=db.batch();
  batch.set(sb,{...restored,id:sbId,status:'closed',isSandbox:true,sbState:'ready',sandboxOf:id,
    sandboxOwnerUid:owner,notificationsMuted:true,participants:[],matches:[],groups:[],rounds:[],
    courtNames:['Quadra 1','Quadra 2','Quadra 3'],resultEntry:['organizer'],
    canonicalRegistrationMigration:{...restored.canonicalRegistrationMigration,registrationCount:28}});
  let sequence=0;
  for(const [i,category] of categories.entries()) {
    const categoryId=restored.categoryDefinitions.find(d=>d.label===category).id;
    for(let n=0;n<(i===2?12:8);n++) {
      const uid='sliders-'+category+'-'+n;
      batch.set(db.collection('users').doc(uid),{displayName:category+' Atleta '+n});
      batch.set(sb.collection('registrations').doc(uid),{registrationId:uid,participantKind:'account',
        participantUid:uid,participantKey:'uid:'+uid,categoryId,status:'confirmed',enrollSeq:++sequence});
    }
  }
  await batch.commit();
  const attempts=await Promise.allSettled(Array.from({length:2},()=>invoke('drawRound',{
    tournamentId:sbId,sandbox:true,operationId:randomUUID()})));
  assert.equal(attempts.filter(r=>r.status==='fulfilled'&&r.value.ok).length,1,JSON.stringify(attempts));
  assert.equal(attempts.find(r=>r.status==='rejected').reason.code,'failed-precondition');
  const readMatches=async()=> (await sb.collection('matches').get()).docs.map(s=>s.data().jogo);
  const matches=await readMatches();
  assert.equal(matches.length,29,'cada pessoa recebe exatamente os jogos pedidos');
  for(const [i,category] of categories.entries()) {
    const games=matches.filter(m=>m.category===category),counts=new Map();
    for(const game of games)for(const uid of [...game.team1Uids,...game.team2Uids])counts.set(uid,(counts.get(uid)||0)+1);
    assert.equal(counts.size,i===2?12:8);
    assert([...counts.values()].every(n=>n===cfg.rotationCategoryRules[i].rounds));
  }
  const call=(name,data)=>invoke(name,{tournamentId:sbId,sandbox:true,operationId:randomUUID(),...data});
  const physical=mid=>sb.collection('matches').doc(mid).get().then(s=>s.data().jogo);
  const alpha=matches.filter(m=>m.category==='Alpha');
  const first=alpha[0],series=alpha.filter(m=>String(m.monarchGroup)===String(first.monarchGroup));
  assert.equal(series.length,3);
  const capability=backend('./court-capability-digest.js').digestFor(path.dirname(backend.resolve('./index.js')));
  await db.doc('operationRuntimeCapabilities/endMatchOnCourt').set({ready:true,sourceDigest:'a'.repeat(64),centralSourceDigest:capability});
  assert.equal((await call('assignMatchCourt',{matchId:first.id,court:'Quadra 1',confirmCall:true})).ok,true);
  const scored=await call('applyMatchResult',{matchId:first.id,payload:{s1:4,s2:3,useSets:false}});
  assert.equal(scored.ok,true,JSON.stringify(scored));
  const beforeScore=await physical(first.id);
  assert(beforeScore.winner);
  const released=await call('endMatchOnCourt',{matchId:first.id,action:'release',monarchEndWholeBlock:true});
  assert.deepEqual(new Set(released.releasedMatchIds),new Set(series.filter(m=>m.id!==first.id).map(m=>m.id)));
  assert.deepEqual(await physical(first.id),beforeScore,'placar confirmado nas chaves físicas não muda ao encerrar restante');
  for(const mid of released.releasedMatchIds)assert.equal((await physical(mid)).court,null);
  const gamma=matches.filter(m=>m.category==='Gamma'&&m.round===1);
  assert.equal(gamma.length,3,'três partidas da mesma rodada são quartetos independentes');
  for(let i=0;i<2;i++)assert.equal((await call('assignMatchCourt',{matchId:gamma[i].id,court:'Quadra '+(i+2),confirmCall:true})).ok,true);
  const other=await physical(gamma[1].id);
  const endOne=await call('endMatchOnCourt',{matchId:gamma[0].id,action:'release',monarchEndWholeBlock:true});
  assert.deepEqual(endOne.releasedMatchIds,[gamma[0].id]);
  assert.deepEqual(await physical(gamma[1].id),other,'outra quadra mantém jogo e relógio');
  const beta=matches.filter(m=>m.category==='Beta'&&m.round===1);
  assert.equal(beta.length,2,'Super 8 começa com duas partidas para duas quadras');
  assert.equal(new Set(beta.flatMap(m=>m.team1Uids.concat(m.team2Uids))).size,8);
  for(let i=0;i<2;i++)assert.equal((await call('assignMatchCourt',{matchId:beta[i].id,court:'Quadra '+(i+1),confirmCall:true})).ok,true);
  const secondBeta=await physical(beta[1].id);
  const endBeta=await call('endMatchOnCourt',{matchId:beta[0].id,action:'release',monarchEndWholeBlock:true});
  assert.deepEqual(endBeta.releasedMatchIds,[beta[0].id]);
  assert.deepEqual(await physical(beta[1].id),secondBeta,'Super 8 não trata o outro quarteto como parte de um bloco');
  const changed=structuredClone(cfg);changed.rotationCategoryRules[1].rounds=5;
  await assert.rejects(invoke('updateTournamentConfiguration',{tournamentId:sbId,sandbox:true,patch:{fmt2:changed}}),{code:'failed-precondition'});
  assert.equal((await sb.get()).data().testModeEnabled,true);
  assert.equal((await fresh()).testModeEnabled,true);

  // Prova o ciclo de produção do template individual: sorteio único materializa as sete
  // rodadas; a próxima só pode ser encerrada quando os dois placares da atual existem.
  const super8Id='tour_'+Date.now()+'_'+randomBytes(16).toString('hex');
  const super8Owner='super8-synthetic-organizer';
  const super8Call=(name,data)=>invoke(name,data,super8Owner);
  const super8Cfg=format.defaultConfig('Beach Tennis');
  Object.assign(super8Cfg,{disputa:'dupla',parceria:'super_eight',superEightDrawMode:'single',
    grupos:1,classifAtiva:true,rotationAllowRepeatPartners:false});
  super8Cfg.rodadas=Object.assign({},super8Cfg.rodadas,{modo:'fixo',turnos:'ida',n:7});
  super8Cfg.eliminatoria=Object.assign({},super8Cfg.eliminatoria,{ativa:false});
  const super8Compiled=format.compileToPhases(super8Cfg,{sport:'Beach Tennis',categories:['Geral']});
  const super8Created=await super8Call('createTournament',{tournamentId:super8Id,templatePresetId:'super8_individual',
    config:{...super8Compiled.topLevel,name:'Super 8 ciclo sintético',sport:'Beach Tennis',fmt2:super8Cfg,
      maxParticipants:8,maxParticipantsPerCategory:8,combinedCategories:['Geral'],customCategories:['Geral'],
      registrationSettings:{source:'scoreplace',pricing:{mode:'single',cents:0},passServiceFeeToParticipant:false},
      isPublic:false,membersOnly:false,organizerOnly:true,enrollmentMode:'individual'}});
  assert.equal(super8Created.ok,true,JSON.stringify(super8Created));
  const super8Ref=db.collection('tournaments').doc(super8Id);
  const super8Filled=await super8Call('addTournamentPlaceholders',{tournamentId:super8Id,fillToCapacity:true});
  assert.equal(super8Filled.added,8,JSON.stringify(super8Filled));
  assert.equal(super8Filled.complete,true);
  assert.equal((await super8Ref.get()).data().placeholderReservations.length,8);
  assert.equal((await super8Call('setTournamentEnrollmentStatus',{tournamentId:super8Id,action:'close'})).changed,true);
  const super8Draw=await super8Call('drawRound',{tournamentId:super8Id,operationId:randomUUID()});
  assert.equal(super8Draw.ok,true,JSON.stringify(super8Draw));
  const super8MatchesRef=super8Ref.collection('matches');
  const super8Games=async()=> (await super8MatchesRef.get()).docs.map(doc=>doc.data().jogo);
  let super8GamesNow=await super8Games();
  assert.equal(super8GamesNow.length,14,'o sorteio cria sete rodadas de dois jogos');
  const partnerPairs=new Map(),opponentPairs=new Map();
  for(let round=1;round<=7;round++) {
    const roundGames=super8GamesNow.filter(game=>Number(game.round)===round);
    assert.equal(roundGames.length,2,'dois jogos acontecem em paralelo na rodada '+round);
    assert.equal(new Set(roundGames.flatMap(game=>game.team1.concat(game.team2))).size,8,
      'os oito atletas jogam na rodada '+round);
    const tooEarly=await super8Call('closeRound',{tournamentId:super8Id,roundIdx:round-1});
    assert.equal(tooEarly.ok,false,'não fecha antes de lançar placares da rodada '+round);
    for(let i=0;i<roundGames.length;i++) {
      const game=roundGames[i];
      for(const side of [game.team1,game.team2]) {
        const key=side.slice().sort().join('|');partnerPairs.set(key,(partnerPairs.get(key)||0)+1);
      }
      for(const a of game.team1)for(const b of game.team2) {
        const key=[a,b].sort().join('|');opponentPairs.set(key,(opponentPairs.get(key)||0)+1);
      }
      const result=await super8Call('applyMatchResult',{tournamentId:super8Id,matchId:game.id,
        payload:{s1:i===0?6:7,s2:i===0?3:5,useSets:true,isFixedSet:true},operationId:randomUUID()});
      assert.equal(result.ok,true,JSON.stringify(result));
      if(i===0) {
        const onePending=await super8Call('closeRound',{tournamentId:super8Id,roundIdx:round-1});
        assert.equal(onePending.ok,false,'espera os dois placares da rodada '+round);
      }
    }
    const closedRound=await super8Call('closeRound',{tournamentId:super8Id,roundIdx:round-1});
    assert.equal(closedRound.ok,true,JSON.stringify(closedRound));
    assert.equal(closedRound.branch,round===7?'classificationFinished':'nextRound');
    super8GamesNow=await super8Games();
    assert.equal(super8GamesNow.length,14,'avançar não duplica jogos já materializados');
  }
  assert.equal(partnerPairs.size,28);
  assert([...partnerPairs.values()].every(count=>count===1),'parceiros não se repetem');
  assert.equal(opponentPairs.size,28);
  assert([...opponentPairs.values()].every(count=>count===2),'cada par de adversários se enfrenta duas vezes');
  assert.equal((await super8Ref.get()).data().status,'finished');
  console.log('Super 8 callable physical: 8 vagas, sete rodadas, 14 placares, parceiros 1x, adversários 2x');
  const drawWindow=backend('./draw-core.js')._window;
  const grid=drawWindow.ScoreplacePhaseGridPlan;
  const reviewCategories=['Alpha','Beta'];
  const reviewId='tour_'+Date.now()+'_'+randomBytes(16).toString('hex');
  const reviewCfg=format.defaultConfig('Beach Tennis');
  Object.assign(reviewCfg,{classifAtiva:false,disputa:'dupla',parceria:'fixa'});
  Object.assign(reviewCfg.eliminatoria,{
    ativa:true,openReiRainha:true,openingGroupSource:'formed',reiRainhaCut:2,
    formacao:'performance',linhas:1,dupla:false,terceiro:true,
    formationQualificationCategoryRules:[{category:'Alpha',perGroup:2},{category:'Beta',perGroup:4}]
  });
  const reviewDays=[{day:'2030-07-13',startTime:'09:00',endTime:'19:00'}];
  const compiledReview=format.compileToPhases(reviewCfg,{categories:reviewCategories,sport:'Beach Tennis'});
  const reviewTournament={...compiledReview.topLevel,id:reviewId,creatorUid:owner,isPublic:true,status:'closed',
    sport:'Beach Tennis',fmt2:reviewCfg,phases:compiledReview.phases,rulesContractVersion:2,storageCanonico:true,
    combinedCategories:reviewCategories,teamSize:2,maxParticipantsByCategory:{Alpha:16,Beta:8},
    participants:reviewCategories.flatMap((category,index)=>Array.from({length:index?8:16},(_,number)=>({
      uid:'review-'+index+'-'+number,displayName:category+' '+number,category,categories:[category],ligaActive:true
    }))), courtCount:6,gameDuration:25,startDate:'2030-07-13',endDate:'2030-07-13',
    scheduleWindow:{mode:'organizer',days:reviewDays},matches:[],rounds:[],groups:[]};
  reviewTournament.officialGroupsByCategory=Object.fromEntries(reviewCategories.map(category=>{
    const people=reviewTournament.participants.filter(person=>person.category===category);
    return [category,Array.from({length:people.length/4},(_,index)=>
      ({players:people.slice(index*4,index*4+4).map(person=>person.displayName)}))];
  }));
  const proposed=grid.suggestProjected(reviewTournament,reviewDays,drawWindow);
  assert(!proposed.error,proposed.error);
  reviewTournament.scheduleWindow.interleavedPlan=proposed.plan;
  const reviewStamp=grid.categoryCutReviewStamp(reviewTournament,proposed.plan,drawWindow);
  assert(reviewStamp);
  const reviewRef=db.collection('tournaments').doc(reviewId);
  for (const applyChange of [
    t=>{t.fmt2.eliminatoria.formationQualificationCategoryRules[1].perGroup=2;},
    t=>{t.scheduleWindow.interleavedPlan.blocks[0].startTime='09:01';},
    t=>{t.participants[0].uid='review-replacement';}
  ]) {
    const changed=structuredClone(reviewTournament);
    applyChange(changed);
    await reviewRef.set(changed);
    await assert.rejects(invoke('drawRound',{tournamentId:reviewId,operationId:randomUUID(),preDrawReview:reviewStamp}),
      error=>error.code==='failed-precondition' && /elenco ou a grade mudou/.test(error.message) &&
        error.details?.i18nKey==='phaseGrid.categoryCutReviewRequired');
    assert.equal((await reviewRef.collection('matches').get()).size,0,'revisão vencida não cria partidas');
  }
  await reviewRef.set(reviewTournament);
  const savedBeforeInvalidReview=(await reviewRef.get()).data();
  const privateMarker='synthetic-private-review-payload';
  for (const preDrawReview of [{value:privateMarker},privateMarker.repeat(12000)]) {
    await assert.rejects(invoke('drawRound',{tournamentId:reviewId,operationId:randomUUID(),preDrawReview}),
      error=>error.code==='invalid-argument' && error.message==='Revisão de classificados inválida.');
    assert.deepEqual((await reviewRef.get()).data(),savedBeforeInvalidReview);
    assert.equal((await reviewRef.collection('matches').get()).size,0);
  }
  const previousReviewFlag=process.env.SP_REQUIRE_CATEGORY_CUT_REVIEW;
  process.env.SP_REQUIRE_CATEGORY_CUT_REVIEW='1';
  try {
    await assert.rejects(invoke('drawRound',{tournamentId:reviewId,operationId:randomUUID()}),
      error=>error.code==='failed-precondition' && /Confira os classificados por categoria/.test(error.message) &&
        error.details?.i18nKey==='phaseGrid.categoryCutReviewRequired');
    assert.deepEqual((await reviewRef.get()).data(),savedBeforeInvalidReview);
    assert.equal((await reviewRef.collection('matches').get()).size,0);
  } finally {
    if (previousReviewFlag===undefined) delete process.env.SP_REQUIRE_CATEGORY_CUT_REVIEW;
    else process.env.SP_REQUIRE_CATEGORY_CUT_REVIEW=previousReviewFlag;
  }
  const previousMixedFlag = process.env.SP_ENABLE_MIXED_PHASE_BRACKET;
  async function withMixedBracketFlag(value, call) {
    if (value === undefined) delete process.env.SP_ENABLE_MIXED_PHASE_BRACKET;
    else process.env.SP_ENABLE_MIXED_PHASE_BRACKET = value;
    try {
      return await call();
    } finally {
      if (previousMixedFlag === undefined) delete process.env.SP_ENABLE_MIXED_PHASE_BRACKET;
      else process.env.SP_ENABLE_MIXED_PHASE_BRACKET = previousMixedFlag;
    }
  }
  const queueBeforeMixedDraw = (await reviewRef.collection('notificationOutbox').get()).size;
  await withMixedBracketFlag(undefined, () => assert.rejects(invoke('drawRound', {
    tournamentId:reviewId,operationId:randomUUID(),preDrawReview:reviewStamp
  }), {code:'failed-precondition',message:'O sorteio com corte misto está temporariamente indisponível.'}));
  assert.deepEqual((await reviewRef.get()).data(),savedBeforeInvalidReview);
  assert.equal((await reviewRef.collection('matches').get()).size,0);
  assert.equal((await reviewRef.collection('notificationOutbox').get()).size,queueBeforeMixedDraw);
  const reviewedAttempts = await withMixedBracketFlag('1', () => Promise.allSettled(Array.from({length:2},()=>invoke('drawRound',{
    tournamentId:reviewId,operationId:randomUUID(),preDrawReview:reviewStamp
  }))));
  assert.equal(reviewedAttempts.filter(result=>result.status==='fulfilled' && result.value.ok).length,1,
    reviewedAttempts.map(result=>result.status==='rejected'?result.reason.message:JSON.stringify(result.value)).join(' · ').slice(0,350));
  const reviewedGames=(await reviewRef.collection('matches').get()).docs.map(doc=>doc.data().jogo);
  assert.equal(reviewedGames.filter(game=>game.phaseIndex===0).length,18);
  assert.equal(new Set(reviewedGames.map(game=>game.id)).size,reviewedGames.length);
  const mixedOpening=reviewedGames.filter(game=>Number(game.phaseIndex || 0)===0);
  for (const category of ['Beta','Alpha']) {
    const games=mixedOpening.filter(game=>game.category===category);
    assert(games.length>0);
    for(const game of games) {
      const result=await invoke('applyMatchResult',{tournamentId:reviewId,matchId:game.id,operationId:randomUUID(),
        payload:{s1:6,s2:4,useSets:false}});
      assert.equal(result.ok,true,JSON.stringify(result));
    }
    if(category==='Beta') {
      const partial=(await reviewRef.get()).data();
      const games=(await reviewRef.collection('matches').get()).docs.map(doc=>doc.data().jogo);
      assert.equal(games.filter(game=>game.category==='Beta' && game.phaseIndex===1).length,4);
      assert.equal(partial.currentPhaseIndex || 0,0,'Alpha ainda está em disputa');
      assert.equal(partial.phaseCategoryMaterialized.Beta.count,4);
    }
  }
  const mixedFinishedGroups=(await reviewRef.get()).data();
  assert.equal(mixedFinishedGroups.phaseCategoryMaterialized.Alpha.count,4);
  assert.equal(mixedFinishedGroups.phaseCategoryMaterialized.Beta.count,4);
  assert.equal(mixedFinishedGroups.currentPhaseIndex,1,
    'o último resultado na categoria oficial promove todas as chaves da grade mista');
  const concurrentId='tour_'+Date.now()+'_'+randomBytes(16).toString('hex');
  const concurrentRef=db.collection('tournaments').doc(concurrentId);
  await concurrentRef.set({...structuredClone(reviewTournament),id:concurrentId});
  assert((await withMixedBracketFlag('1', () => invoke('drawRound',{
    tournamentId:concurrentId,operationId:randomUUID()
  }))).ok);
  const concurrentRead=async()=>(await concurrentRef.collection('matches').get()).docs.map(doc=>doc.data().jogo);
  const concurrentOpening=(await concurrentRead()).filter(game=>Number(game.phaseIndex || 0)===0);
  const concurrentLast=reviewCategories.map(category=>concurrentOpening.filter(game=>game.category===category).at(-1));
  assert(concurrentLast.every(Boolean));
  const concurrentScore=async game=>{
    const result=await invoke('applyMatchResult',{tournamentId:concurrentId,matchId:game.id,
      operationId:randomUUID(),payload:{s1:6,s2:4,useSets:false}});
    assert.equal(result.ok,true,JSON.stringify(result));
  };
  for (const game of concurrentOpening.filter(game=>!concurrentLast.includes(game))) await concurrentScore(game);
  assert.equal((await concurrentRef.get()).data().currentPhaseIndex || 0,0);
  await Promise.all(concurrentLast.map(concurrentScore));
  const concurrentAdvanced=(await concurrentRef.get()).data();
  assert.equal(concurrentAdvanced.currentPhaseIndex,1);
  const afterMixedRace=await concurrentRead();
  const expectedCount=proposed.plan.blocks.reduce((count,block)=>count+block.games,0);
  assert.equal(afterMixedRace.length,expectedCount);
  assert.equal(new Set(afterMixedRace.map(game=>game.id)).size,expectedCount);
  const mixedResults=afterMixedRace.filter(game=>game.phaseIndex===1).sort((a,b)=>a.round-b.round);
  for(const game of mixedResults) await concurrentScore(game);
  const completedMixed=(await concurrentRef.get()).data();
  const completedGames=await concurrentRead();
  assert(completedGames.every(game=>game.winner || game.isBye || game.isSitOut));
  const replayMixed=await invoke('advanceTournamentPhase',{tournamentId:concurrentId});
  assert.equal(replayMixed.reason,'no-next-phase');
  assert.equal((await concurrentRef.get()).data().phaseStartedAt['1'],completedMixed.phaseStartedAt['1']);
  assert.deepEqual(await concurrentRead(),completedGames);
  // O torneio antigo tem jogos e marcadores corretos, mas seu índice não acompanhou a chave.
  await concurrentRef.update({status:'active',finishedAt:null,titleAwards:null,currentPhaseIndex:0,_phaseMaterialized:0});
  const beforeFinish=(await concurrentRef.get()).data();
  assert.equal(beforeFinish.currentPhaseIndex,0);
  assert(reviewCategories.every(category=>beforeFinish.phaseCategoryMaterialized[category]));
  await assert.rejects(invoke('finishTournament',{tournamentId:concurrentId},'intruso'),{code:'permission-denied'});
  assert.deepEqual((await concurrentRef.get()).data(),beforeFinish);
  const requestFinish=()=>invoke('finishTournament',{tournamentId:concurrentId,operationId:randomUUID()});
  async function verifyRefusal(message) {
    const before=(await concurrentRef.get()).data();
    const games=await concurrentRead();
    await assert.rejects(requestFinish(),error=>error.code==='failed-precondition' && message.test(error.message));
    assert.deepEqual((await concurrentRef.get()).data(),before);
    assert.deepEqual(await concurrentRead(),games);
    assert.equal((await concurrentRef.collection('notificationOutbox').doc('manual-finished').get()).exists,false);
  }
  const finalGame=completedGames.find(game=>game.phaseIndex===1 && !game.isBye && !game.isSitOut);
  const finalRef=concurrentRef.collection('matches').doc(finalGame.id);
  const originalFinal=(await finalRef.get()).data();
  const localPending=structuredClone(originalFinal);
  delete localPending.jogo.winner;
  await finalRef.set(localPending);
  await verifyRefusal(/jogos ou rodadas pendentes/);
  await finalRef.set(originalFinal);

  await concurrentRef.update({phaseCategoryMaterialized:{Alpha:beforeFinish.phaseCategoryMaterialized.Alpha}});
  await verifyRefusal(/Ainda há uma fase por disputar/);
  await concurrentRef.update({phaseCategoryMaterialized:beforeFinish.phaseCategoryMaterialized});
  await concurrentRef.update({phaseTieDecisions:{'0':{synthetic:{status:'pending'}}}});
  await verifyRefusal(/Ainda há uma fase por disputar/);
  await concurrentRef.update({phaseTieDecisions:beforeFinish.phaseTieDecisions || {}});
  const [finishAttempts, legacyAdvance]=await Promise.all([
    Promise.allSettled([requestFinish(),requestFinish()]),
    invoke('advanceTournamentPhase',{tournamentId:concurrentId})
  ]);
  assert.equal(legacyAdvance.ok,false);
  assert(['prepared-phase-advances-on-calls','no-next-phase'].includes(legacyAdvance.reason));

  assert(finishAttempts.every(result=>result.status==='fulfilled'&&result.value.ok),
    'o encerramento recupera a fase antiga: '+finishAttempts.map(result=>result.status==='rejected'?result.reason.message:result.value.ok).join(' | '));
  assert.equal(finishAttempts.filter(result=>result.value.changed).length,1);
  const finished=(await concurrentRef.get()).data();
  assert.equal(finished.status,'finished');
  assert.equal(finished.currentPhaseIndex,1);
  assert.equal(finished._phaseMaterialized,1);
  assert.equal(finished.phaseStartedAt['1'],beforeFinish.phaseStartedAt['1']);
  assert.equal(finished.titleAwards?.length,2);
  assert.deepEqual(await concurrentRead(),completedGames);
  const outbox=(await concurrentRef.collection('notificationOutbox').get()).docs.filter(doc=>doc.id==='manual-finished');
  assert.equal(outbox.length,1);

  // Chave oficial completa, como na fotografia do Paineiras. O teste de corte misto acima
  // mantém uma categoria de classificação normal, sem suas partidas no plano oficial inicial.
  const phaseId='tour_'+Date.now()+'_'+randomBytes(16).toString('hex');
  const phaseFixture=structuredClone(reviewTournament);
  phaseFixture.id=phaseId;
  phaseFixture.fmt2.eliminatoria.formationQualificationCategoryRules[1].perGroup=2;
  const phaseCompiled=format.compileToPhases(phaseFixture.fmt2,{categories:reviewCategories,sport:'Beach Tennis'});
  Object.assign(phaseFixture,phaseCompiled.topLevel,{phases:phaseCompiled.phases});
  const phaseSchedule=grid.suggestProjected(phaseFixture,reviewDays,drawWindow);
  assert(!phaseSchedule.error,phaseSchedule.error);
  phaseFixture.scheduleWindow.interleavedPlan=phaseSchedule.plan;
  const phaseRef=db.collection('tournaments').doc(phaseId);
  await phaseRef.set(phaseFixture);
  const phaseDraw=await invoke('drawRound',{tournamentId:phaseId,operationId:randomUUID()});
  assert(phaseDraw.ok,JSON.stringify(phaseDraw));
  const physicalGames=(await phaseRef.collection('matches').get()).docs.map(doc=>doc.data().jogo);
  const opening=physicalGames.filter(game=>Number(game.phaseIndex || 0)===0);
  const seededBracket=(await phaseRef.get()).data().phaseBracketPlanV1;
  const phaseOne=physicalGames.filter(game=>game.phaseIndex===1 && !game.isBye && !game.isSitOut);
  assert(seededBracket?.matches?.length && phaseOne.length>0,'drawRound instala o plano e a chave física');
  assert(reviewCategories.every(category=>phaseOne.some(game=>game.category===category)),
    'a prova tem chave oficial instalada para todas as categorias');
  const ids=games=>games.map(game=>game.id).sort();
  assert.deepEqual(ids(phaseOne),ids(seededBracket.matches.filter(game=>!game.isBye && !game.isSitOut)));
  const lastTwo=reviewCategories.map(category=>opening.filter(game=>game.category===category).at(-1));
  assert(lastTwo.every(Boolean));
  const submit=game=>invoke('applyMatchResult',{tournamentId:phaseId,matchId:game.id,operationId:randomUUID(),
    payload:{s1:6,s2:4,useSets:false}});
  for(const game of opening.filter(game=>!lastTwo.includes(game))) {
    const result=await submit(game);
    assert.equal(result.ok,true,JSON.stringify(result));
  }
  // Reproduz o legado com chaves que já existem e marcadores gravados antes do avanço geral.
  const storedMarkerTime='2030-07-13T12:00:00.000Z';
  const materialized=Object.fromEntries(reviewCategories.map(category=>[category,{
    at:storedMarkerTime,count:phaseOne.filter(game=>game.category===category).length
  }]));
  await phaseRef.update({phaseCategoryMaterialized:materialized,
    'phaseStartedAt.1':storedMarkerTime});
  assert.equal((await phaseRef.get()).data().currentPhaseIndex || 0,0);
  const parallel=await Promise.all(lastTwo.map(submit));
  assert(parallel.every(result=>result.ok),JSON.stringify(parallel));
  const advanced=(await phaseRef.get()).data();
  assert.equal(advanced.currentPhaseIndex,1,'placares classificatórios completos promovem a chave existente');
  assert.equal(advanced._phaseMaterialized,1);
  assert.equal(advanced.phaseStartedAt['1'],storedMarkerTime,'avanço não sobrescreve início publicado');
  const after=(await phaseRef.collection('matches').get()).docs.map(doc=>doc.data().jogo);
  assert.deepEqual(ids(after),ids(physicalGames));
  assert(lastTwo.every(game=>after.find(persisted=>persisted.id===game.id)?.winner));
  assert(after.some(game=>game.phaseIndex===1&&!game.winner && !game.isBye),'placares da nova fase continuam pendentes');
  const replay=await invoke('advanceTournamentPhase',{tournamentId:phaseId});
  assert.equal(replay.ok,false);
  assert.equal(replay.reason,'phase-incomplete','a chamada antiga lê os jogos ainda pendentes da fase 1');
  const afterReplay=(await phaseRef.get()).data();
  assert.equal(afterReplay.currentPhaseIndex,1);
  assert.equal(afterReplay._phaseMaterialized,advanced._phaseMaterialized);
  assert.equal(afterReplay.phaseStartedAt['1'],storedMarkerTime);
  assert.deepEqual(ids((await phaseRef.collection('matches').get()).docs.map(doc=>doc.data().jogo)),ids(after));
  console.log('Revisão de corte em transação: cotas, agenda e elenco antigos recusados; sorteio concorrente instala uma única chave.');
  console.log('category sliders physical: OK');
}
run().then(()=>console.log('✓ Firestore demo: salvar/reabrir, sorteio canônico, jogos por pessoa, bloco, placar e quadras independentes'))
  .catch(error=>{console.error(error.stdout?.toString()||'',error.stderr?.toString()||'',error);process.exitCode=1;});
