'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const effectiveSlots=require('../js/domain/effective-schedule-slot');
const {rodarNoEmulador}=require('./emulador');
const ROOT=path.join(__dirname,'..');

async function driver(){
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
  const admin=require('../functions-autodraw/node_modules/firebase-admin');
  const fb=require('firebase/compat/app');require('firebase/compat/auth');require('firebase/compat/functions');
  admin.initializeApp({projectId:'demo-scoreplace'});
  const db=admin.firestore();
  await admin.auth().createUser({uid:'distribution-org',email:'distribution-org@test.test',password:'senha123'});
  const app=(fb.default||fb).initializeApp({apiKey:'fake',projectId:'demo-scoreplace',authDomain:'localhost'});
  app.auth().useEmulator('http://127.0.0.1:9099',{disableWarnings:true});
  app.functions('us-central1').useEmulator('127.0.0.1',5001);
  await app.auth().signInWithEmailAndPassword('distribution-org@test.test','senha123');
  const call=(name,data)=>app.functions('us-central1').httpsCallable(name)(data).then(r=>r.data);
  const tid='tour-organizer-distribution-test',ref=db.doc('tournaments/'+tid),day='2026-12-19';
  const games=[];
  for(const [group,base,court,number] of [[1,'09:00','Quadra 1',1],[2,'10:00','Quadra 2',4]]){
    for(let i=0;i<3;i++)games.push({id:'g'+group+'-'+i,phaseIndex:0,category:'Fem B+ A',groupNumber:group,
      round:i+1,scheduledGameNumber:number+i,scheduledAt:new Date(day+'T'+String(Number(base.slice(0,2))+Math.floor((Number(base.slice(3))+i*30)/60)).padStart(2,'0')+':'+String((Number(base.slice(3))+i*30)%60).padStart(2,'0')+':00.000Z').toISOString(),
      scheduledCourt:court,court,team1:['A'+group+i,'B'+group+i],team2:['C'+group+i,'D'+group+i],p1:'A'+group+i,p2:'C'+group+i});
  }
  games[0].courtCalledAt=day+'T08:59:00.000Z';games[0].winner='p1';games[0].resultAt=day+'T09:20:00.000Z';
  await ref.set({creatorUid:'distribution-org',name:'Grade teste',status:'active',timeZone:'America/Sao_Paulo',courtCount:2,courtNames:['Quadra 1','Quadra 2'],
    scheduleWindow:{mode:'organizer',days:[{day}],interleavedPlan:{schema:2}},matches:games});
  const key1=JSON.stringify([0,'groups','Fem B+ A',1]),key2=JSON.stringify([0,'groups','Fem B+ A',2]);
  const blocks=[{key:key2,order:0,startAt:'2026-12-20T01:00:00.000Z',baseStartAt:day+'T10:00:00.000Z',court:'Quadra 2'},
    {key:key1,order:1,startAt:day+'T10:30:00.000Z',baseStartAt:day+'T09:00:00.000Z',court:'Quadra 1'}];
  const saved=await call('setOrganizerDistribution',{tournamentId:tid,sandbox:false,operationId:'018f47e0-0000-4000-8000-000000000001',expectedRevision:0,restore:false,blocks});
  assert.equal(saved.ok,true);assert.equal(saved.revision,1);
  const after=(await ref.get()).data();
  const frozen=after.matches.find(game=>game.id==='g1-0'),future=after.matches.find(game=>game.id==='g1-1');
  assert.equal(frozen.scheduledGameNumber,1,'o número oficial do sorteio não muda');
  assert.equal(frozen.scheduledAt,day+'T09:00:00.000Z','partida chamada e com placar permanece intacta');
  assert.equal(effectiveSlots.resolveOperationalSlot(after,frozen).scheduledAt,day+'T09:00:00.000Z',
    'a resolução operacional também preserva o horário do jogo imutável');
  assert.equal(effectiveSlots.resolveOperationalSlot(after,frozen).court,'Quadra 1',
    'a resolução operacional também preserva a quadra do jogo imutável');
  assert.equal(after.organizerDistributionOverride.matches['g1-0'],undefined,'o servidor não cria override para partida já realizada');
  assert.equal(after.organizerDistributionOverride.matches['g1-1'].scheduledAt,day+'T11:00:00.000Z',
    'o servidor grava a nova agenda apenas para a partida futura');
  assert.equal(effectiveSlots.resolveOperationalSlot(after,future).scheduledAt,day+'T11:00:00.000Z',
    'partidas futuras do mesmo grupo acompanham a nova grade operacional');
  assert.equal(after.organizerDistributionOverride.blocks[0].key,key2,'a ordem nova fica separada no documento pai');
  assert.equal(after.organizerDistributionRevision,1);
  await assert.rejects(call('setOrganizerDistribution',{tournamentId:tid,sandbox:false,operationId:'018f47e0-0000-4000-8000-000000000002',expectedRevision:0,restore:false,blocks}),/aborted|alterada/i);
  const restored=await call('setOrganizerDistribution',{tournamentId:tid,sandbox:false,operationId:'018f47e0-0000-4000-8000-000000000003',expectedRevision:1,restore:true});
  assert.equal(restored.restored,true);assert.equal(restored.revision,2);
  const final=(await ref.get()).data();assert.equal(final.organizerDistributionOverride,undefined,'restaurar remove o override e volta à grade original');
  assert.equal(final.organizerDistributionRevision,2);
  const newOperationId='018f47e0-0000-4000-8000-000000000004';
  for (const closedState of [{status:'finished',_finished:false}, {status:'active',_finished:true}]) {
    await ref.update(closedState);
    const baseline=(await ref.get()).data();
    const beforeReceipts=(await ref.collection('operationReceipts').get()).docs.map(doc=>doc.id);
    const replay=await call('setOrganizerDistribution',{tournamentId:tid,sandbox:false,
      operationId:'018f47e0-0000-4000-8000-000000000003',expectedRevision:1,restore:true});
    assert.equal(replay.revision,2,'a operação concluída antes do encerramento ainda pode ser repetida');
    for (const restore of [false,true]) {
      await assert.rejects(call('setOrganizerDistribution',{tournamentId:tid,sandbox:false,
        operationId:newOperationId,expectedRevision:2,restore,...(restore?{}:{blocks})}), error =>
        error.code==='functions/failed-precondition' && /encerrado/i.test(error.message));
    }
    assert.deepEqual((await ref.get()).data(),baseline);
    assert.deepEqual((await ref.collection('operationReceipts').get()).docs.map(doc=>doc.id),beforeReceipts);
  }
  console.log('ORGANIZER_DISTRIBUTION_OK');process.exit(0);
}
if(process.argv.includes('--driver'))driver().catch(error=>{console.error(error.stack||error);process.exit(1);});
else{
  const config=path.join(ROOT,'functions-autodraw/firebase.emulator.json');
  const output=rodarNoEmulador(['emulators:exec','--only','firestore,auth,functions','--config',config,
    '--project','demo-scoreplace','node tests/organizer-distribution-emulator.test.js --driver'],{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','pipe'],
    maxBuffer:64*1024*1024,env:{...process.env,PATH:'/opt/homebrew/opt/openjdk/bin:'+process.env.PATH}});
  assert(output.includes('ORGANIZER_DISTRIBUTION_OK'),output.slice(-5000));
  console.log('✓ distribuição do organizador: ordem, revisão CAS, numeração e restauração validadas no emulador');
}
