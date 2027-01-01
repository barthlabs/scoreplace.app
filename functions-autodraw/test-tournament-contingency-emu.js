'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const admin = require('firebase-admin');
const { HttpsError } = require('firebase-functions/v2/https');
const service = require('./tournament-contingency-session');
const lifecycle = require('../functions/amizade-lock');
const splitCore = require('./vendor/tournament-split-core');
const { setAvailability } = require('../scripts/set-tournament-contingency-availability');

assert(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const PROJECT = 'demo-scoreplace';
admin.initializeApp({ projectId:PROJECT });
const db = admin.firestore();
const fnUrl = 'http://127.0.0.1:' + (process.env.FUNCTIONS_EMULATOR_PORT || '5001') + '/' + PROJECT + '/us-central1/';
const authUrl = 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST +
  '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake';
const uid = 'owner-quadra-fixture';
const tid = 'tour_contingency_' + randomUUID();
const match = { id:'j1', p1:'Primeira', p2:'Segunda', p1ManualId:'a', p2ManualId:'b' };
const woLineup = [['manual:a','manual:b'],['manual:c','manual:d']];
const woMatch = id => ({ id, p1:'Primeira / Segunda',p2:'Terceira / Quarta',
  team1:['Primeira','Segunda'], team2:['Terceira','Quarta'],
  team1SlotIds:woLineup[0], team2SlotIds:woLineup[1] });
const version = '1'.repeat(64);
const request = { auth:{ uid }, data:{ tournamentId:tid, baseVersion:version, sessionId:randomUUID(),
  deviceId:randomUUID(), sessionProof:'4'.repeat(64) } };
const tournament = db.doc('tournaments/' + tid);
const reserveRef = service.lockRef(db,tid);
const organizerRef = db.doc('offlineOrganizerLocks/' + uid);
const config = db.doc('_meta/tournamentContingency');
const now = Date.now();
const prepare = service.makePrepare({
  db, HttpsError, now:() => now,
  readTournament: async (tx, ref) => (await tx.get(ref)).data(),
  proveBase: () => version
});

function errorReason(code, reason) {
  return error => error.code === code && error.details?.reason === reason;
}

async function token() {
  const email = uid + '@example.test', password = 'senha-apenas-emulador';
  await admin.auth().createUser({ uid,email,password });
  const response = await fetch(authUrl,{ method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email,password,returnSecureToken:true}) });
  const body = await response.json();
  assert.ok(body.idToken);
  return body.idToken;
}

(async () => {
  const lifecycleRef = db.doc('userLifecycle/' + uid);
  const installed = splitCore.dividir({ id:tid, name:'Prova Modo Quadra', creatorUid:uid, organizerUid:uid,
    status:'active', sport:'Beach Tennis', format:'Pontos Corridos', matches:[match,woMatch('j2'),woMatch('j3')],
    participants:[{manualParticipantId:'a',name:'Primeira'},{manualParticipantId:'b',name:'Segunda'}],
    resultEntry:['organizer'] },['matches']);
  await tournament.set(installed.config);
  for (const game of installed.matches) await tournament.collection('matches').doc(game._chave).set(game);
  await assert.rejects(prepare(request),errorReason('failed-precondition','contingency-disabled'));
  await config.set({enabled:true});
  for (const kind of ['merging','deleting','deleted','merged']) {
    const state = {estado:kind,expiresAt:new Date(now+1000).toISOString()};
    await lifecycleRef.set(state);
    assert.equal(service.lifecycleState(state,now),lifecycle.estadoDe(state,now));
    await assert.rejects(prepare(request),errorReason('failed-precondition','organizer-unavailable'));
  }
  const staleLease = {estado:'deleting',expiresAt:new Date(now-1000).toISOString()};
  await lifecycleRef.set(staleLease);
  assert.equal(service.lifecycleState(staleLease,now),lifecycle.estadoDe(staleLease,now));
  const other = { ...request, data:{...request.data, sessionId:randomUUID(), deviceId:randomUUID(), sessionProof:'5'.repeat(64)} };
  const slots = await Promise.allSettled([prepare(request),prepare(other)]);
  assert.equal(slots.filter(result => result.status === 'fulfilled').length,1);
  const winner = slots[0].status === 'fulfilled' ? request : other;
  const second = winner === request ? other : request;
  const prior = await prepare(winner);
  assert.equal(prior.cursor,0);
  await assert.rejects(prepare(second),errorReason('failed-precondition','device-reserved'));
  assert(!JSON.stringify((await reserveRef.get()).data()).includes(winner.data.sessionProof));

  const auth = await token();
  const call = async (name,data) => {
    const response = await fetch(fnUrl+name,{method:'POST',headers:{'Content-Type':'application/json',
      Authorization:'Bearer '+auth},body:JSON.stringify({data})});
    return response.json();
  };
  const core = service.protocol;
  const envelopes = sid => {
    const operationId = randomUUID();
    return { tournamentId:tid, sessionProof:winner.data.sessionProof,
      envelope:{ schemaVersion:1, sessionId:winner.data.sessionId, deviceId:winner.data.deviceId, seq:sid,
        operationId,type:'score',matchId:match.id,
        precondition:core.projectPrecondition(match,[[{identity:'manual:a'}],[{identity:'manual:b'}]]),
        payload:{s1:6,s2:2,useSets:false} } };
  };
  const old = await call('applyMatchResult',{tournamentId:tid,matchId:match.id,payload:{s1:6,s2:2,useSets:false}});
  assert.equal(old.error?.details?.reason,'device-reserved',JSON.stringify(old));
  assert.equal((await call('replayTournamentOfflineScore',envelopes(2))).error?.details?.reason,'gap');
  const intent = envelopes(1);
  const unbound = await call('replayTournamentOfflineScore',{...intent,sessionProof:'9'.repeat(64)});
  assert.equal(unbound.error?.details?.reason,'invalid-session');
  assert.equal((await reserveRef.get()).data().cursor,0);
  const first = await call('replayTournamentOfflineScore',intent);
  assert.equal(first.result?.ok,true,JSON.stringify(first));
  const firstReceipt = await tournament.collection('operationReceipts').doc(intent.envelope.operationId).get();
  assert.equal(firstReceipt.data()?.contingency.seq,1);
  assert(!('expireAt' in firstReceipt.data()));
  const retry = await call('replayTournamentOfflineScore',intent);
  assert.equal(retry.result?.replayed,true,JSON.stringify(retry));
  assert.equal((await reserveRef.get()).data().cursor,1);
  assert.equal((await tournament.collection('scoreAudit').get()).size,1);
  const conflict = await call('replayTournamentOfflineScore',envelopes(2));
  assert.equal(conflict.error?.details?.reason,'match-conflict',JSON.stringify(conflict));
  assert.equal((await reserveRef.get()).data().cursor,1);
  assert.equal((await organizerRef.get()).data().sessionId,winner.data.sessionId);
  assert(!JSON.stringify(firstReceipt.data()).includes(winner.data.sessionProof));
  for (const [seq,member] of [[2,1],[3,null]]) {
    const game = woMatch('j'+seq);
    const matchDecision = { side:0, member, memberIdentity:member === null ? null : woLineup[0][member],
      rosterRev:0, lineup:woLineup };
    const command = {
      tournamentId:tid, sessionProof:winner.data.sessionProof,
      contingencyEnvelope:{ schemaVersion:1, sessionId:winner.data.sessionId, deviceId:winner.data.deviceId,
        seq, operationId:randomUUID(), type:'match-wo', matchId:game.id,
        payload:{matchDecision},
        precondition:core.projectPrecondition(game,woLineup.map(side=>side.map(identity=>({identity})))) }
    };
    const oldWo = await call('applyTournamentWO',{tournamentId:tid,matchId:game.id,matchDecision});
    assert.equal(oldWo.error?.details?.reason,'device-reserved',JSON.stringify(oldWo));
    const official = await call('applyTournamentWO',command);
    assert.equal(official.result?.ok,true,JSON.stringify(official));
    assert.equal((await call('applyTournamentWO',command)).result?.replayed,true);
    const wrongIntent = {...command,contingencyEnvelope:{...command.contingencyEnvelope,
      payload:{matchDecision:{...matchDecision,side:1}}}};
    assert.equal((await call('applyTournamentWO',wrongIntent)).error?.details?.reason,'receipt-mismatch');
    assert.equal((await reserveRef.get()).data().cursor,seq);
  }
  const beforeFinish = (await tournament.get()).data();
  const finish = {
    tournamentId:tid, sessionProof:winner.data.sessionProof,
    contingencyEnvelope:{schemaVersion:1, sessionId:winner.data.sessionId, deviceId:winner.data.deviceId,
      seq:4, operationId:randomUUID(), type:'finish', matchId:tid, payload:{},
      precondition:{status:beforeFinish.status,phaseIndex:Number(beforeFinish.currentPhaseIndex || 0)}}
  };
  const competingFinish = {...finish,contingencyEnvelope:{...finish.contingencyEnvelope,operationId:randomUUID()}};
  const closures = await Promise.all([call('finishTournament',finish),call('finishTournament',competingFinish)]);
  assert.equal(closures.filter(result=>result.result?.ok).length,1,JSON.stringify(closures));
  const committedFinish = closures[0].result?.ok ? finish : competingFinish;
  assert.equal((await call('finishTournament',committedFinish)).result?.replayed,true);
  assert.equal((await tournament.get()).data()?.status,'finished');
  assert.equal((await reserveRef.get()).exists,false);
  assert.equal((await organizerRef.get()).exists,false);
  assert.equal((await db.doc('offlineTournamentArchives/'+winner.data.sessionId).get()).data()?.cursor,4);
  const cleared = await call('deleteTournament',{tournamentId:tid});
  assert.equal(cleared.result?.deleted,true,JSON.stringify(cleared));
  assert.equal((await tournament.get()).exists,false);
  const preparedId = tid + '_prepared';
  const preparedRef = db.doc('tournaments/' + preparedId);
  await preparedRef.set({
    id:preparedId, creatorUid:uid, organizerUid:uid, adminUids:['other-organizer'],
    name:'Chave para baixar', sport:'Beach Tennis', format:'Pontos Corridos', status:'active', courtCount:2,
    canonicalRegistrationMigration:{ fingerprint:'fixture', registrationCount:2 },
    matches:[match], contact:'PRIVATE_FIXTURE', phone:'PRIVATE_FIXTURE'
  });
  for (const [manualParticipantId, manualDisplayName] of [['a','Primeira'],['b','Segunda']]) {
    await preparedRef.collection('registrations').doc(manualParticipantId).set({
      registrationId:manualParticipantId, status:'confirmed', participantKind:'manual',
      participantKey:'manual:' + manualParticipantId, manualParticipantId, manualDisplayName, categoryId:'geral',
      enrollSeq:manualParticipantId === 'a' ? 1 : 2, email:'PRIVATE_FIXTURE'
    });
  }
  const pack = await call('getTournamentContingencyPackage',{tournamentId:preparedId});
  assert.equal(pack.result?.tournament?.matches?.[0]?.id,match.id,JSON.stringify(pack));
  assert(!JSON.stringify(pack).includes('PRIVATE_FIXTURE'));
  await preparedRef.update({ phone:'IGNORED_FOR_PACKAGE' });
  const unchanged = await call('getTournamentContingencyPackage',{tournamentId:preparedId});
  assert.equal(unchanged.result?.baseVersion,pack.result.baseVersion);
  await preparedRef.update({ name:'Revisão online' });
  const refreshed = await call('getTournamentContingencyPackage',{tournamentId:preparedId});
  assert.equal(refreshed.result?.tournament?.name,'Revisão online');
  assert.notEqual(refreshed.result.baseVersion,pack.result.baseVersion);
  const sessionId = randomUUID(), deviceId = randomUUID(), sessionProof = 'a'.repeat(64);
  const preparation = await call('prepareTournamentContingency',{tournamentId:preparedId,
    sessionId,deviceId,sessionProof,baseVersion:refreshed.result.baseVersion});
  assert.equal(preparation.result?.ok,true,JSON.stringify(preparation));
  const makeCommand = (seq,type,matchId,precondition,payload) => ({
    tournamentId:preparedId,sessionProof,
    contingencyEnvelope:{schemaVersion:1,sessionId,deviceId,seq,operationId:randomUUID(),type,matchId,
      precondition,payload}
  });
  const ordinary = {tournamentId:preparedId,targetKey:'manual:b',action:'present',operationId:randomUUID()};
  assert.equal((await call('setTournamentPresence',ordinary)).error?.details?.reason,'device-reserved');
  const permit = {sessionId,deviceId,sessionProof,cursor:0};
  const stale = await call('setTournamentPresence',{...ordinary,contingencyOnline:{ ...permit,cursor:1 }});
  assert.equal(stale.error?.details?.reason,'gap',JSON.stringify(stale));
  const oldRegion = process.env.SP_OPERATION_REGION;
  try {
    process.env.SP_OPERATION_REGION = 'us-east1';
    await assert.rejects(db.runTransaction(tx => service.authorizeOnlineMutation(tx,db,preparedRef,
      {creatorUid:uid,organizerUid:uid}, uid,permit,HttpsError)),errorReason('failed-precondition','device-reserved'));
  } finally {
    if (oldRegion === undefined) delete process.env.SP_OPERATION_REGION;
    else process.env.SP_OPERATION_REGION = oldRegion;
  }
  const online = await call('setTournamentPresence',{...ordinary,contingencyOnline:permit});
  assert.equal(online.result?.ok,true,JSON.stringify(online));
  const pause = {enabled:false,operationId:randomUUID(),reason:'Ensaio da drenagem da fila no emulador'};
  assert.equal(await setAvailability(db,pause),'confirmed');
  assert.equal(await setAvailability(db,pause),'repeated');
  const paused = await call('prepareTournamentContingency',{tournamentId:preparedId,
    sessionId,deviceId,sessionProof,baseVersion:refreshed.result.baseVersion});
  assert.equal(paused.error?.details?.reason,'contingency-disabled');
  const presence = makeCommand(1,'presence','manual:a',{targetKey:'manual:a',status:'empty'},
    {action:'present',legacyKey:''});
  const mark = await call('setTournamentPresence',presence);
  assert.equal(mark.result?.ok,true,JSON.stringify(mark));
  assert.equal((await call('setTournamentPresence',presence)).result?.replayed,true);
  const game = core.projectPrecondition(match,[[{identity:'manual:a'}],[{identity:'manual:b'}]]);
  const setCourt = makeCommand(2,'court',match.id,{game,court:null,called:false,released:false},
    {writer:'assign',court:'Quadra 1'});
  const assigned = await call('assignMatchCourt',setCourt);
  assert.equal(assigned.result?.ok,true,JSON.stringify(assigned));
  assert.equal((await call('assignMatchCourt',setCourt)).result?.replayed,true);
  await config.set({enabled:true});
  const latest = await call('getTournamentContingencyPackage',{tournamentId:preparedId});
  assert.equal(latest.result?.tournament?.matches?.[0]?.court,'Quadra 1');
  assert.notEqual(latest.result?.baseVersion,refreshed.result.baseVersion);
  const administratorUid = 'admin-contingency-fixture';
  const recovery = service.makeRecovery({ db, HttpsError, administratorUid, now:() => now });
  const recoveryData = { tournamentId:preparedId,sessionId,reason:'Perda de aparelho no ensaio' };
  await assert.rejects(recovery({auth:{uid},data:recoveryData}),errorReason('permission-denied','administrator-required'));
  const freezeRequest = {auth:{uid:administratorUid},data:recoveryData};
  assert.equal((await recovery(freezeRequest)).frozenAt,now);
  assert.equal((await recovery(freezeRequest)).frozenAt,now);
  await assert.rejects(recovery({...freezeRequest,data:{...recoveryData,sessionId:randomUUID()}}),
    errorReason('failed-precondition','invalid-session'));
  const frozen = (await service.lockRef(db,preparedId).get()).data();
  assert.equal(frozen.proofHash,null);
  assert.equal(frozen.handoffUntil,now);
  const audit = await db.collection('offlineTournamentRecoveryAudit').where('tournamentId','==',preparedId).get();
  assert.equal(audit.size,1);
  assert.equal(audit.docs[0].data().action,'freeze');
  const credentials = {tournamentId:preparedId,sessionId,deviceId,sessionProof,baseVersion:latest.result.baseVersion};
  for (const device of [credentials,{...credentials,deviceId:randomUUID(),sessionProof:'6'.repeat(64)}]) {
    assert.equal((await call('prepareTournamentContingency',device)).error?.details?.reason,'device-reserved');
  }
  assert.equal((await call('setTournamentPresence',presence)).error?.details?.reason,'invalid-session');
  assert.equal((await organizerRef.get()).data()?.tournamentId,preparedId);
  await config.delete();
  const unavailable = await call('getTournamentContingencyPackage',{tournamentId:preparedId});
  assert.equal(unavailable.error?.details?.reason,'contingency-disabled');
  if (process.env.SP_WRITE_CONTINGENCY_EVIDENCE === '1') {
    const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
    assert.equal(git('status','--porcelain'),'','Registre o candidato antes de carimbar o ensaio.');
    writeFileSync('.claude/tmp/tournament-contingency-emu.json',
      JSON.stringify({commit:git('rev-parse','HEAD'),regionalDenied:true,drainAfterPause:true,freezeKeepsExclusiveDevice:true})+'\n',{mode:0o600});
  }
  console.log('✓ Modo Quadra: uma reserva, recusa regional, drenagem, liberação e repetição sem duplicação');
})().catch(error => { console.error(error); process.exitCode = 1; });
