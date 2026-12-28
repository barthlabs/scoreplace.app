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
  const at = clock => day+'T'+clock+':00.000Z';
  const makeGame = (id, groupNumber, clock, court, overrides = {}) => ({
    id, groupNumber, groupIdx:groupNumber-1, phaseIndex:0, round:1, category:'Feminino',
    scheduledAt:at(clock), scheduledCourt:court, p1:'Atleta '+id, p2:'Adversário '+id,
    p1Uid:'p1-'+id,p2Uid:'p2-'+id,...overrides
  });
  const a = makeGame('a',1,'12:00','Quadra 1');
  const b = makeGame('b',2,'12:30','Quadra 2');
  let operation = 100;
  async function occupancyFixture(key, matches, extra = {}) {
    const id = tid+'-'+key, ref = db.doc('tournaments/'+id);
    await ref.set({
      creatorUid:'distribution-org',name:'Ocupação de teste',status:'active',timeZone:'America/Sao_Paulo',
      sport:'Beach Tennis',gameDuration:20,callTime:5,warmupTime:5,courtCount:2,courtNames:['Quadra 1','Quadra 2'],
      scheduleWindow:{mode:'organizer',days:[{day}],interleavedPlan:{schema:2}},matches,...extra
    });
    function move(match, clock, court) {
      const key = effectiveSlots.reservationKey(match);
      const groups = new Map();
      for (const game of matches) {
        const group = effectiveSlots.reservationKey(game);
        if (!groups.has(group) || game.scheduledAt < groups.get(group).scheduledAt) groups.set(group,game);
      }
      return Array.from(groups, ([group, first], order) => ({
        key:group, order, baseStartAt:first.scheduledAt, startAt:group===key?at(clock):first.scheduledAt,
        court:group===key?court:first.scheduledCourt
      }));
    }
    async function save(expectedRevision, blocks, restore = false) {
      return call('setOrganizerDistribution',{tournamentId:id,sandbox:false,
        operationId:'018f47e0-0000-4000-8000-'+String(operation++).padStart(12,'0'),
        expectedRevision,restore,...(restore?{}:{blocks})});
    }
    async function rejectWithoutWrites(expectedRevision, blocks, message, restore = false) {
      const before = (await ref.get()).data();
      const receipts = (await ref.collection('operationReceipts').get()).docs.map(doc=>doc.id);
      await assert.rejects(save(expectedRevision,blocks,restore), error =>
        error.code==='functions/failed-precondition' && message.test(error.message));
      assert.deepEqual((await ref.get()).data(),before,'o conflito não muda a grade nem a revisão');
      assert.deepEqual((await ref.collection('operationReceipts').get()).docs.map(doc=>doc.id),receipts,
        'o conflito não gera recibo');
    }
    return {save,move,rejectWithoutWrites};
  }

  const courts = await occupancyFixture('court',[a,b]);
  await courts.rejectWithoutWrites(0,courts.move(b,'12:10','Quadra 1'),/quadra/);
  assert.equal((await courts.save(0,courts.move(b,'12:20','Quadra 1'))).revision,1,
    'o fim de um intervalo pode coincidir com o início do próximo sem inventar preparação');
  const shared = {...b,p1:'Nome atualizado',p1Uid:a.p1Uid};
  const players = await occupancyFixture('player',[a,shared]);
  await players.rejectWithoutWrites(0,players.move(shared,'12:10','Quadra 2'),/atleta/);
  const homonym = {...b,p1:a.p1};
  const distinct = await occupancyFixture('homonym',[a,homonym]);
  assert.equal((await distinct.save(0,distinct.move(homonym,'12:00','Quadra 2'))).revision,1,
    'homônimos com identidades completas diferentes podem jogar em paralelo');

  const noIds = {...b,p1:a.p1,p1Uid:null,p2Uid:null};
  const historicalIdentity = await occupancyFixture('historical-identity',[a,noIds],{gameDuration:0});
  await historicalIdentity.rejectWithoutWrites(0,historicalIdentity.move(noIds,'12:00','Quadra 2'),/atleta/);
  await historicalIdentity.rejectWithoutWrites(0,historicalIdentity.move(noIds,'12:00','Quadra 1'),/quadra/);
  assert.equal((await historicalIdentity.save(0,historicalIdentity.move(noIds,'12:10','Quadra 1'))).revision,1,
    'sem duração comprovada, a validação não cria uma ocupação teórica');

  const fixed = {...a,scheduleLocked:true};
  const original = {...b,scheduledAt:at('12:10'),scheduledCourt:'Quadra 1'};
  const restoration = await occupancyFixture('restore',[fixed,original],{organizerDistributionRevision:1,
    organizerDistributionOverride:{schema:1,blocks:[{key:effectiveSlots.reservationKey(original),order:1,
      startAt:original.scheduledAt,baseStartAt:original.scheduledAt,court:'Quadra 2'}]}});
  await restoration.rejectWithoutWrites(1,undefined,/quadra/,true);
  const existing = await occupancyFixture('existing',[a,original]);
  assert.equal((await existing.save(0,existing.move(original,'12:15','Quadra 1'))).revision,1,
    'o mesmo par e tipo de conflito legado não bloqueiam a edição');

  const drawWindow = require('../functions-autodraw/draw-core')._window;
  const quartet = [
    [['u1','u2'],['u3','u4']], [['u1','u3'],['u2','u4']], [['u1','u4'],['u2','u3']]
  ].map(([team1Uids,team2Uids],i)=>makeGame('r'+i,1,['12:00','12:30','12:50'][i],'Quadra 1',
    {isMonarch:true,rotationSeries:true,team1Uids,team2Uids}));
  const neighbor = makeGame('r3',2,'13:00','Quadra 2',{category:'Outra'});
  const plannedMatches = [...quartet,neighbor];
  const phase = {kind:'classification',classification:{partnerRotation:'groups'},scoring:{setsToWin:1}};
  const days = [{day,startTime:'08:00',endTime:'12:00'}];
  const withPlan = {
    sport:'Beach Tennis',phases:[phase],startDate:day+'T08:00',endDate:day+'T12:00',
    gameDuration:20,callTime:5,warmupTime:5,courtCount:2,courtNames:['Quadra 1','Quadra 2'],matches:plannedMatches
  };
  const positions = drawWindow.ScoreplacePhaseGridPlan.technicalPositions(withPlan,plannedMatches,drawWindow);
  assert.deepEqual(positions.map(job=>job.games),[3,1]);
  withPlan.scheduleWindow = {mode:'organizer',days,interleavedPlan:{schema:2,timingVersion:2,day,days,courts:2,
    blocks:positions.map(({matchIds,display,...job},i)=>({...job,day,startTime:i?'10:00':'09:00',courts:[i+1]}))}};
  const grade = drawWindow._schGradeEstimada(withPlan);
  assert.equal(grade?.cabe,true,grade?.reason);
  assert.deepEqual(grade.slots.map(slot=>slot.durationMs / 60000),[30,20,20,30],
    'chamada e aquecimento ocupam tempo só no início do quarteto');
  const canonical = await occupancyFixture('canonical',plannedMatches,withPlan);
  await canonical.rejectWithoutWrites(0,canonical.move(neighbor,'11:35','Quadra 1'),/quadra/);
  assert.equal((await canonical.save(0,canonical.move(neighbor,'11:30','Quadra 1'))).revision,1,
    'a fronteira oficial da primeira partida coincide com o fim do bloco vizinho');
  console.log('ORGANIZER_DISTRIBUTION_OK');process.exit(0);
}
if(process.argv.includes('--driver'))driver().catch(error=>{console.error(error.stack||error);process.exit(1);});
else{
  const config=path.join(ROOT,'functions-autodraw/firebase.emulator.json');
  const output=rodarNoEmulador(['emulators:exec','--only','firestore,auth,functions','--config',config,
    '--project','demo-scoreplace','node tests/organizer-distribution-emulator.test.js --driver'],{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','pipe'],
    maxBuffer:64*1024*1024,env:{...process.env,PATH:'/opt/homebrew/opt/openjdk/bin:'+process.env.PATH}});
  assert(output.includes('ORGANIZER_DISTRIBUTION_OK'),output.slice(-5000));
  console.log('✓ distribuição do organizador: ordem, revisão CAS, numeração, restauração e conflitos de intervalos validados no emulador');
}
