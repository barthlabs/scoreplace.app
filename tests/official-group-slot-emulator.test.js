'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {rodarNoEmulador}=require('./emulador');
const ROOT=path.join(__dirname,'..');

async function driver(){
  process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8093';
  process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9092';
  const admin=require('../functions/node_modules/firebase-admin');
  const fb=require('firebase/compat/app');require('firebase/compat/auth');require('firebase/compat/functions');
  admin.initializeApp({projectId:'demo-scoreplace'});
  const db=admin.firestore();
  await admin.auth().createUser({uid:'official-org',email:'official-org@test.test',password:'senha123'});
  await admin.auth().createUser({uid:'official-new',email:'official-new@test.test',password:'senha123'});
  await db.doc('usersPublic/official-new').set({displayName:'Nova conta'});
  const app=(fb.default||fb).initializeApp({apiKey:'fake',projectId:'demo-scoreplace',authDomain:'localhost'});
  app.auth().useEmulator('http://127.0.0.1:9092',{disableWarnings:true});
  app.functions('us-central1').useEmulator('127.0.0.1',5011);
  await app.auth().signInWithEmailAndPassword('official-org@test.test','senha123');
  const call=(name,data)=>app.functions('us-central1').httpsCallable(name)(data).then(r=>r.data);
  const cat='Fem A',tid='tour-official-slot-test',ref=db.doc('tournaments/'+tid);
  const groups=[['Ana','Bia','Cris','A definir 1'],['Dora','Eva','Fabi','Gabi']];
  const encodedGroups=groups.map(players=>({players}));
  const game={id:'future-1',category:cat,categoryId:'fem-a',team1:['Ana','A definir 1'],team2:['Bia','Cris'],
    team1Uids:[null,null],team2Uids:[null,null],team1SlotIds:[null,null],team2SlotIds:[null,null],
    p1:'Ana / A definir 1',p2:'Bia / Cris',scoreP1:0,scoreP2:0,winner:null};
  await ref.set({creatorUid:'official-org',adminUids:['official-org'],name:'Teste oficial',status:'active',
    categoryDefinitions:[{id:'fem-a',label:cat}],combinedCategories:[cat],
    canonicalRegistrationMigration:{fingerprint:'official-test',registrationCount:0},participants:[],
    officialGroupsByCategory:{[cat]:encodedGroups},camisOfficialGroups:{[cat]:encodedGroups},
    officialGroupNamesByCategory:{[cat]:['Grupo 1','Grupo 2']},
    rounds:[{round:1,category:cat,monarchGroups:[{name:'Grupo 1',category:cat,players:groups[0],playersUids:[null,null,null,null],playersSlotIds:[null,null,null,null],matches:[game]}],matches:[game]}],
    matches:[game]});
  await ref.collection('matches').doc('future-1').set({jogo:game});
  const payload={tournamentId:tid,category:cat,groupIndex:0,slotIndex:3,expectedName:'A definir 1',newName:'Nome manual',targetUid:''};
  const filled=await call('fillOfficialGroupSlot',payload);
  assert.equal(filled.ok,true);
  const after=(await ref.get()).data();
  assert.equal(after.officialGroupsByCategory[cat][0].players[3],'Nome manual');
  assert.equal(after.camisOfficialGroups[cat][0].players[3],'Nome manual');
  assert.equal(after.rounds[0].monarchGroups[0].players[3],'Nome manual');
  assert.equal(after.matches[0].team1[1],'Nome manual');
  assert.equal((await ref.collection('matches').doc('future-1').get()).data().jogo.team1[1],'Nome manual');
  assert.equal((await ref.collection('registrations').get()).size,1);
  await assert.rejects(call('fillOfficialGroupSlot',payload),/failed-precondition|posição|vaga/i);
  await ref.collection('matches').doc('unrelated-finished').set({jogo:{id:'unrelated-finished',category:cat,
    team1:['Dora','Eva'],team2:['Fabi','Gabi'],winner:'Dora / Eva',scoreP1:6,scoreP2:3}});
  await ref.collection('matches').doc('future-1').update({'jogo.startedAt':'now'});
  await assert.rejects(call('fillOfficialGroupSlot',{...payload,expectedName:'Nome manual',newName:'Outra pessoa'}),
    /failed-precondition|iniciado|inscrição canônica/i);
  const unchanged=(await ref.get()).data();
  assert.equal(unchanged.officialGroupsByCategory[cat][0].players[3],'Nome manual');
  const reservedRef=db.doc('tournaments/tour-reserved-slot-test');
  await reservedRef.set({
    id:reservedRef.id,creatorUid:'official-org',status:'active',categoryDefinitions:[{id:'fem-a',label:cat}],
    combinedCategories:[cat],canonicalRegistrationMigration:{fingerprint:'reserved-test',registrationCount:0},
    placeholderReservations:[
      {manualParticipantId:'reserve-02',name:'Jogador 02',isPlaceholder:true},
      {manualParticipantId:'reserve-03',name:'Jogador 03',categoryId:'fem-a',isPlaceholder:true}
    ]
  });
  const reservedMatch = {
    id:'reserve-game',team1:['Jogador 02','Jogador 03'],team2:['Ana','Bia'],
    team1SlotIds:['manual:reserve-02','manual:reserve-03'],team1Uids:[null,null],playerUids:[],
    p1:'Jogador 02 / Jogador 03',p2:'Ana / Bia',
    groupLetterAssignments:['Jogador 02','Jogador 03','Ana','Bia'].map((name,index)=>
      ({letter:'ABCD'[index],name,uid:null}))
  };
  const reservedGameRef=reservedRef.collection('matches').doc(reservedMatch.id);
  const homonymRef=reservedRef.collection('matches').doc('homonym');
  const sameNameMatch={...reservedMatch,id:'homonym',team1SlotIds:['manual:other-02','manual:other-03']};
  const reservedRoot=(await reservedRef.get()).data();
  const split=require('../functions/vendor/tournament-split-core').dividir({
    ...reservedRoot,matches:[reservedMatch,sameNameMatch]
  },['matches']);
  await reservedRef.set(split.config);
  for (const match of split.matches) await reservedRef.collection('matches').doc(match._chave).set(match);
  const homonym=(await homonymRef.get()).data();
  const replaceReserved={operation:'fillReservation',tournamentId:reservedRef.id,manualParticipantId:'reserve-02',
    categoryId:'__uncategorized__',expectedName:'Jogador 02',newName:'Kelly',targetUid:''};
  const { randomUUID } = require('node:crypto');
  const session = require('../functions/tournament-contingency-session');
  const sessionId=randomUUID(),deviceId=randomUUID(),sessionProof='7'.repeat(64);
  const offlineLock=db.doc('offlineTournamentLocks/'+reservedRef.id);
  const ownerLock=db.doc('offlineOrganizerLocks/official-org');
  await db.doc('_meta/tournamentContingency').set({enabled:true});
  await offlineLock.set({ schema:1, tournamentId:reservedRef.id, ownerUid:'official-org',
    sessionId, deviceId, cursor:0, handoffUntil:null, proofHash:session.digest(sessionProof) });
  await ownerLock.set({schema:1,tournamentId:reservedRef.id,sessionId});
  const offline = (fields,seq) => ({
    tournamentId:reservedRef.id,sessionProof,
    contingencyEnvelope:{schemaVersion:1,sessionId,deviceId,seq,operationId:randomUUID(),
      type:'roster-slot',matchId:'manual:'+fields.manualParticipantId,
      precondition:{uid:null,manualParticipantId:fields.manualParticipantId,categoryId:fields.categoryId,
        expectedName:fields.expectedName},
      payload:{operation:'fillReservation',newName:fields.newName,targetUid:fields.targetUid,provisionalId:'manual:local_'+seq}}
  });
  await assert.rejects(call('editCanonicalTournamentSlot',replaceReserved),
    error=>error.code==='functions/failed-precondition' && error.details?.reason==='device-reserved');
  const offlineManual=offline(replaceReserved,1);
  const attempts=await Promise.all([call('editCanonicalTournamentSlot',offlineManual),
    call('editCanonicalTournamentSlot',offlineManual)]);
  assert.equal(attempts.filter(result=>result.replayed).length,1);
  for (const result of attempts) assert.deepEqual(result.slotMapping,{from:'manual:local_1',to:'manual:reserve-02'});
  assert.equal((await offlineLock.get()).data().cursor,1);
  const manualRoster=await call('getCanonicalTournamentRoster',{tournamentId:reservedRef.id});
  assert.equal(manualRoster.registrationCount,1);
  assert.equal(manualRoster.participants[0].displayName || manualRoster.participants[0].name,'Kelly');
  assert.equal(manualRoster.participants[0].manualParticipantId,'reserve-02');
  assert.equal(manualRoster.placeholderReservations.length,1);
  assert.equal((await reservedGameRef.get()).data().jogo.team1[0],'Kelly');
  assert.deepEqual((await homonymRef.get()).data(),homonym);
  const accountPayload={...replaceReserved,manualParticipantId:'reserve-03',
    categoryId:'fem-a',expectedName:'Jogador 03',newName:'',targetUid:'official-new'};
  await reservedGameRef.update({'jogo.startedAt':'now'});
  const offlineAccount=offline(accountPayload,2);
  await assert.rejects(call('editCanonicalTournamentSlot',offlineAccount), /jogo com atividade/);
  assert.equal((await reservedRef.collection('registrations').get()).size,1);
  await reservedGameRef.update({'jogo.startedAt':admin.firestore.FieldValue.delete()});
  const account=await call('editCanonicalTournamentSlot',offlineAccount);
  assert.deepEqual(account.slotMapping,{from:'manual:local_2',to:'uid:official-new'});
  assert.equal((await offlineLock.get()).data().cursor,2);
  assert.equal((await call('editCanonicalTournamentSlot',offlineAccount)).replayed,true);
  await offlineLock.delete();
  await ownerLock.delete();
  await db.doc('_meta/tournamentContingency').delete();
  assert.equal(account.ok,true);
  const fullRoster=await call('getCanonicalTournamentRoster',{tournamentId:reservedRef.id});
  assert.equal(fullRoster.registrationCount,2);
  assert.equal(fullRoster.placeholderReservations.length,0);
  assert.equal(fullRoster.participants.find(entry=>entry.uid)?.uid,'official-new');
  const updatedGame=(await reservedGameRef.get()).data().jogo;
  assert.deepEqual(updatedGame.team1,['Kelly','Nova conta']);
  assert.deepEqual(updatedGame.team1SlotIds,['manual:reserve-02','uid:official-new']);
  assert.deepEqual(updatedGame.playerUids,['official-new']);
  assert.deepEqual((await homonymRef.get()).data(),homonym);
  assert.deepEqual(updatedGame.groupLetterAssignments.slice(0,2).map(e=>e.name),['Kelly','Nova conta']);

  const reopen = {operation:'replace',tournamentId:reservedRef.id,categoryId:'__uncategorized__',
    manualParticipantId:'reserve-02',uid:'',expectedName:'Kelly',newName:'Marina',targetUid:'',pointsPolicy:'inherit'};
  assert.equal((await call('editCanonicalTournamentSlot',reopen)).ok,true);
  let current = await call('getCanonicalTournamentRoster',{tournamentId:reservedRef.id});
  const newManualId = current.participants.find(row=>row.name==='Marina').manualParticipantId;
  assert.notEqual(newManualId,'reserve-02');
  const secondAccountUid='official-other';
  await admin.auth().createUser({uid:secondAccountUid,email:'official-other@test.test'});
  await db.collection('usersPublic').doc(secondAccountUid).set({displayName:'Atleta de Teste'});
  assert.equal((await call('editCanonicalTournamentSlot',{...reopen,manualParticipantId:newManualId,
    expectedName:'Marina',newName:'',targetUid:secondAccountUid})).ok,true);
  assert.equal((await call('editCanonicalTournamentSlot',{...reopen,manualParticipantId:'',
    uid:secondAccountUid,expectedName:'Atleta de Teste',newName:'Rita'})).ok,true);
  current = await call('getCanonicalTournamentRoster',{tournamentId:reservedRef.id});
  const finalManualId = current.participants.find(row=>row.name==='Rita').manualParticipantId;
  const finalGame = (await reservedGameRef.get()).data().jogo;
  assert.deepEqual(finalGame.team1,['Rita','Nova conta']);
  assert.deepEqual(finalGame.team1SlotIds,['manual:'+finalManualId,'uid:official-new']);
  assert.equal(finalGame.groupLetterAssignments[0].name,'Rita');
  assert.equal(finalGame.groupLetterAssignments[0].manualParticipantId,finalManualId);
  assert.deepEqual((await homonymRef.get()).data(),homonym);
  const pairing = await reservedRef.collection('inscritos').add({categoryId:'wrong-cat',manualParticipantId:finalManualId,name:'Rita'});
  await assert.rejects(call('editCanonicalTournamentSlot',{...reopen,manualParticipantId:finalManualId,
    expectedName:'Rita',newName:'Vera'}), /espelho/i);
  await pairing.delete();
  const pairRef = db.doc('tournaments/tour-canonical-pair-without-mirror');
  const {registrationId} = require('../functions/registration-core');
  const {canonicalPairId} = require('../functions/registration-mutations-core');
  const memberIds=['pair-first','pair-second'];
  const pairRegistrationIds=memberIds.map(id=>registrationId('manual:'+id,'fem-a'));
  const pairId=canonicalPairId(pairRef.id,'fem-a',pairRegistrationIds);
  const pairFingerprint='pair-no-legacy-mirror';
  await pairRef.set({id:pairRef.id,creatorUid:'official-org',status:'active',
    canonicalRegistrationMigration:{fingerprint:pairFingerprint,registrationCount:2},
    categoryDefinitions:[{id:'fem-a',label:cat}],combinedCategories:[cat]});
  for (const [i, id] of memberIds.entries()) {
    await pairRef.collection('registrations').doc(pairRegistrationIds[i]).set({
      registrationId:pairRegistrationIds[i],tournamentId:pairRef.id,categoryId:'fem-a',
      participantKey:'manual:'+id,participantKind:'manual',manualParticipantId:id,
      manualDisplayName:['Lia','Cora'][i],fixedPairId:pairId,enrollSeq:i+1,
      status:'confirmed',validationState:'approved',migrationFingerprint:pairFingerprint});
  }
  const pairGame={id:'pair-game',categoryId:'fem-a',category:cat,p1:'Lia / Cora',p2:'Eva / Liz',
    team1:['Lia','Cora'],team1SlotIds:memberIds.map(id=>'manual:'+id),team2:['Eva','Liz']};
  const pairSplit=require('../functions/vendor/tournament-split-core').dividir({
    ...(await pairRef.get()).data(),matches:[pairGame]},['matches']);
  await pairRef.set(pairSplit.config);
  for (const match of pairSplit.matches) await pairRef.collection('matches').doc(match._chave).set(match);
  assert.equal((await call('editCanonicalTournamentSlot',{...reopen,tournamentId:pairRef.id,
    categoryId:'fem-a',manualParticipantId:'pair-first',expectedName:'Lia',newName:'Inês'})).ok,true);
  const nextPair=await call('getCanonicalTournamentRoster',{tournamentId:pairRef.id});
  assert.equal(nextPair.participants[0].fixedPairId,pairId);
  assert.deepEqual((await pairRef.collection('matches').doc(pairGame.id).get()).data().jogo.team1,['Inês','Cora']);
  console.log('OFFICIAL_GROUP_SLOT_OK');process.exit(0);
}
if(process.argv.includes('--driver'))driver().catch(error=>{console.error(error.stack||error);process.exit(1);});
else{
  const output=rodarNoEmulador(['emulators:exec','--only','firestore,auth,functions','--config',
    path.join(ROOT,'firebase.sandbox.json'),'--project','demo-scoreplace',
    'node tests/official-group-slot-emulator.test.js --driver'],{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','pipe'],
    maxBuffer:64*1024*1024,env:{...process.env,PATH:'/opt/homebrew/opt/openjdk/bin:'+process.env.PATH}});
  assert(output.includes('OFFICIAL_GROUP_SLOT_OK'),output.slice(-5000));
  console.log('✓ preenchimento de vaga oficial no Firebase Emulator');
}
