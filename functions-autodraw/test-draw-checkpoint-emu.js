'use strict';

const assert = require('node:assert/strict');
const admin = require('./node_modules/firebase-admin');
const checkpoint = require('./tournament-draw-checkpoint');
const tournamentSplit = require('./vendor/tournament-split-core');

const UID = 'B17n7JCXYOfqahlcLZ0fKxGGyUu1';
admin.initializeApp({ projectId:'demo-scoreplace-draw-checkpoint' });
const db = admin.firestore();
const HttpsError = class extends Error { constructor(code, message) { super(message); this.code = code; } };
const service = checkpoint.makeService({ db, HttpsError });
const id = `tour_checkpoint_${Date.now()}_${Math.random().toString(16).slice(2)}`;
const manifestRef = tournamentId => db.collection('tournamentDrawCheckpoints').doc(tournamentId);
const fixtures = [];
function captureWithLateWrite(write) {
  let injected = false;
  // A entrega atrasada de tournamentMirror é representada pela mesma escrita
  // canônica em history/*, logo após a primeira persistência das entries.
  const adapter = {
    collection: (...args) => db.collection(...args),
    doc: (...args) => db.doc(...args),
    runTransaction: (...args) => db.runTransaction(...args),
    batch: () => {
      const batch = db.batch();
      const commit = batch.commit.bind(batch);
      batch.commit = async () => {
        const result = await commit();
        if (!injected) { injected = true; await write(); }
        return result;
      };
      return batch;
    }
  };
  return checkpoint.makeService({ db:adapter, HttpsError });
}
async function deleteRecursively(docRef) {
  for (const collection of await docRef.listCollections()) {
    const snapshot = await collection.get();
    for (const doc of snapshot.docs) await deleteRecursively(doc.ref);
  }
  await docRef.delete().catch(() => {});
}
const seed = async (name) => {
  const tournamentId = `${id}_${name}`;
  const tournamentRef = db.collection('tournaments').doc(tournamentId);
  fixtures.push({ tournamentRef, tournamentId });
  const epoch = checkpoint.prepareDraw({ testModeEnabled:true, preserveDrawOnTestReset:true, isSandbox:false });
  const tournament = {
    id:tournamentId, name, creatorUid:UID, testModeEnabled:true, preserveDrawOnTestReset:true,
    isSandbox:false, isPublic:false, organizerOnly:true, status:'closed', participants:['A','B','C','D'],
    rounds:[{ round:1, matches:['A1 x B1'] }], groups:[{ id:'A1', players:['A','B'] }, { id:'B1', players:['C','D'] }],
    matches:[{ id:'final-1', team1:['A','B'], team2:['C','D'], score:null }],
    rehearsal:{ state:'active', mode:'preDraw', epoch:`rehearsal-${name}`, hash:'baseline-hash' },
    notificationsMuted:true, drawCheckpoint:{ state:'capturing', epoch, hash:'' }
  };
  await tournamentRef.set(tournament);
  await tournamentRef.collection('matches').doc('final-1').set({ id:'final-1', score:null, called:false });
  await tournamentRef.collection('groups').doc('A1').set({ id:'A1', players:['A','B'] });
  await tournamentRef.collection('groups').doc('A1').collection('participants').doc('a').set({ uid:'A', rank:null });
  await tournamentRef.collection('paymentSecrets').doc('untouched').set({ token:'secret-before' });
  assert.deepEqual((await tournamentRef.listCollections()).map(collection => collection.id).sort(),
    ['groups', 'matches', 'paymentSecrets'], 'fixture creates the expected tournament subcollections');
  assert.equal((await tournamentRef.collection('groups').doc('A1').get()).exists, true, 'group document exists before checkpoint');
  await service.capture(tournamentId, epoch);
  const afterCapture = (await tournamentRef.get()).data();
  assert.equal(checkpoint.marker(afterCapture), 'active');
  return { tournamentId, tournamentRef, epoch, tournament };
};

async function restore(tournamentId) {
  return service.restore({ auth:{ uid:UID }, data:{ tournamentId } });
}

(async () => {
  try {
    // The same reset can be repeated; every run starts at the same post-draw state.
    const normal = await seed('repeatable');
    const checkpointRef = manifestRef(normal.tournamentId).collection('snapshots').doc(normal.epoch).collection('entries');
    for (let run = 0; run < 2; run++) {
      await normal.tournamentRef.update({ status:'active', matches:[{ id:'final-1', score:[6,4], wo:true, courtCalledAt:'test' }], rounds:[{ round:1, result:'later' }] });
      await normal.tournamentRef.collection('matches').doc('final-1').update({ score:[6,4], called:true });
      await normal.tournamentRef.collection('matches').doc('created-after-draw').set({ id:'extra', score:[1,0] });
      await normal.tournamentRef.collection('paymentSecrets').doc('untouched').update({ token:`secret-${run}` });
      const result = await restore(normal.tournamentId);
      assert.equal(result.mode, 'testModePostDraw');
      assert.equal(result.hash, (await normal.tournamentRef.get()).data().drawCheckpoint.hash);
      const restored = (await normal.tournamentRef.get()).data();
      assert.equal(restored.status, 'closed');
      assert.deepEqual(restored.groups, normal.tournament.groups);
      assert.deepEqual(restored.matches, normal.tournament.matches);
      assert.deepEqual(restored.rehearsal, normal.tournament.rehearsal,
        'o ensaio privado continua ativo após restaurar o sorteio');
      assert.equal(restored.notificationsMuted, true, 'notificações seguem silenciadas no teste');
      assert.equal(checkpoint.marker(restored), 'active');
      assert.deepEqual((await normal.tournamentRef.collection('matches').doc('final-1').get()).data(), { id:'final-1', score:null, called:false });
      assert.equal((await normal.tournamentRef.collection('matches').doc('created-after-draw').get()).exists, false);
      assert.equal((await normal.tournamentRef.collection('groups').doc('A1').collection('participants').doc('a').get()).data().rank, null);
      assert.equal((await normal.tournamentRef.collection('paymentSecrets').doc('untouched').get()).data().token, `secret-${run}`);
    }
    const savedSnapshot = await manifestRef(normal.tournamentId).collection('snapshots').doc(normal.epoch).get();
    const savedPaths = (await checkpointRef.get()).docs.map(doc => doc.data().path).sort();
    assert.equal(savedPaths.length, savedSnapshot.data().count,
      'a fotografia persiste todas as entradas do manifesto e exclui paymentSecrets');
    assert.deepEqual(savedPaths, ['groups/A1', 'groups/A1/participants/a', 'matches/final-1'],
      'a fotografia percorre subcoleções recursivamente e deixa paymentSecrets de fora');

    // If capture was interrupted before its immutable snapshot was written, an orphaned
    // capture marker takes a fresh, locked post-draw snapshot, then restores it.
    const interruptedCapture = await seed('capture-recovery');
    await deleteRecursively(manifestRef(interruptedCapture.tournamentId)
      .collection('snapshots').doc(interruptedCapture.epoch));
    await interruptedCapture.tournamentRef.update({ drawCheckpoint:{ state:'capturing', epoch:interruptedCapture.epoch, hash:'' } });
    await restore(interruptedCapture.tournamentId);
    assert.equal(checkpoint.marker((await interruptedCapture.tournamentRef.get()).data()), 'active');

    // An interrupted restore resumes from the immutable active snapshot.
    const interruptedRestore = await seed('restore-recovery');
    await interruptedRestore.tournamentRef.update({ status:'active', drawCheckpoint:{ state:'resetting', epoch:interruptedRestore.epoch, hash:'' } });
    await interruptedRestore.tournamentRef.collection('matches').doc('final-1').update({ score:[4,6] });
    await restore(interruptedRestore.tournamentId);
    assert.deepEqual((await interruptedRestore.tournamentRef.collection('matches').doc('final-1').get()).data(), { id:'final-1', score:null, called:false });
    assert.equal(checkpoint.marker((await interruptedRestore.tournamentRef.get()).data()), 'active');

    // Corrupt data must never unlock or replace the live tournament.
    const corrupt = await seed('corrupt-snapshot');
    const entries = await manifestRef(corrupt.tournamentId).collection('snapshots').doc(corrupt.epoch).collection('entries').get();
    await entries.docs[0].ref.update({ data:{ corrupted:true } });
    await corrupt.tournamentRef.update({ drawCheckpoint:{ state:'resetting', epoch:corrupt.epoch, hash:'' }, status:'active' });
    await assert.rejects(restore(corrupt.tournamentId), error => error.code === 'data-loss');
    assert.equal(checkpoint.marker((await corrupt.tournamentRef.get()).data()), 'resetting');
    assert.equal((await corrupt.tournamentRef.get()).data().status, 'active', 'falha de hash não sobrescreve dados ao vivo');

    // An active root with a missing snapshot is corruption, not an interrupted
    // capture. Reset must fail closed instead of turning the played tree into
    // a fresh post-draw baseline.
    const missingSnapshot = await seed('missing-active-snapshot');
    const missingSnapshotRef = manifestRef(missingSnapshot.tournamentId)
      .collection('snapshots').doc(missingSnapshot.epoch);
    await deleteRecursively(missingSnapshotRef);
    await missingSnapshot.tournamentRef.collection('matches').doc('final-1').update({ score:[6,4] });
    await assert.rejects(restore(missingSnapshot.tournamentId), error => error.code === 'data-loss');
    assert.deepEqual((await missingSnapshot.tournamentRef.collection('matches').doc('final-1').get()).data().score,
      [6,4], 'fotografia ausente não recaptura nem desfaz dados de teste');
    assert.equal(checkpoint.marker((await missingSnapshot.tournamentRef.get()).data()), 'resetting',
      'a falha permanece bloqueada para recuperação explícita');

    // Activation after an already completed draw pins RAW root and match documents.
    const lateId = id + '_late', lateRef = db.collection('tournaments').doc(lateId);
    fixtures.push({tournamentRef:lateRef,tournamentId:lateId});
    const pristine = {id:lateId,creatorUid:UID,testModeEnabled:true,preserveDrawOnTestReset:false,
      status:'active',currentPhaseIndex:0,matches:[{id:'official',team1:['A','B'],team2:['C','D']}],
      groups:[{name:'A'}],rounds:[],isPublic:false,organizerOnly:true};
    await lateRef.set(pristine);
    await lateRef.collection('matches').doc('official').set(pristine.matches[0]);
    checkpoint.assertCanCaptureExisting(pristine,pristine.matches,HttpsError);
    for (const bad of [{courtCalledAt:'now'},{winner:'p1'},{scoreP1:1},{sets:[{p1:2,p2:0}]}]) {
      assert.throws(()=>checkpoint.assertCanCaptureExisting(pristine,[{...pristine.matches[0],...bad}],HttpsError));
    }
    assert.throws(()=>checkpoint.assertCanCaptureExisting({...pristine,_faltamPesados:true},pristine.matches,HttpsError));
    const lateEntries=[{path:'matches/official',data:pristine.matches[0]}];
    const pins=checkpoint.gamePins(pristine,lateEntries);
    assert.deepEqual(checkpoint.gamePins({...pristine,matches:pristine.matches},lateEntries),pins);
    const pending={...pristine,preserveDrawOnTestReset:true};
    const lateEpoch=checkpoint.prepareDraw(pending);
    Object.assign(pending.drawCheckpoint,{expectedGames:pins,preserveBefore:false});
    await lateRef.set(pending);
    const captured=await service.capture(lateId,lateEpoch);
    const active=(await lateRef.get()).data();
    assert(checkpoint.preserved(active));assert(checkpoint.protectedDraw(active));
    assert.equal((await service.abortExistingCapture(lateId,lateEpoch,'too-late')).aborted,false);
    const markerBefore=JSON.stringify(active.drawCheckpoint);
    active.currentPhaseIndex=1;active.matches.push({id:'future'});
    assert.equal(checkpoint.prepareDraw(active),null,'later phase cannot replace original baseline');
    assert.equal(JSON.stringify(active.drawCheckpoint),markerBefore);
    for(let run=0;run<2;run++) {
      await lateRef.update({currentPhaseIndex:1,matches:active.matches});
      await lateRef.collection('matches').doc('official').update({scoreP1:6,winner:'p1'});
      await service.restore({auth:{uid:UID},data:{tournamentId:lateId}});
      const restored=(await lateRef.get()).data();
      assert.equal(restored.currentPhaseIndex,0);
      assert.deepEqual(checkpoint.gamePins(restored,[{path:'matches/official',data:(await lateRef.collection('matches').doc('official').get()).data()}]),pins);
      assert.equal(restored.drawCheckpoint.hash,captured.hash);
    }
    // tournamentMirror can receive an unlocked root event after capture has
    // begun. Its canonical history write must be absorbed exactly once.
    const mirrorId=id+'_late_history',mirrorRef=db.collection('tournaments').doc(mirrorId);
    fixtures.push({tournamentRef:mirrorRef,tournamentId:mirrorId});
    const event={date:'2026-12-14T18:00:00.000Z',message:'Configuração atualizada.'};
    const mirrorRoot={...pristine,id:mirrorId,preserveDrawOnTestReset:true,history:[event]};
    const mirrorEpoch=checkpoint.prepareDraw(mirrorRoot);
    Object.assign(mirrorRoot.drawCheckpoint,{expectedGames:pins,preserveBefore:false});
    await mirrorRef.set(mirrorRoot);
    await mirrorRef.collection('matches').doc('official').set(pristine.matches[0]);
    const canonicalHistory=tournamentSplit.dividir(mirrorRoot,['history']).history[0];
    const mirrorDoc={_k:canonicalHistory._k,item:canonicalHistory.item};
    const historyRef=mirrorRef.collection('history').doc(canonicalHistory._k);
    const mirrorService=captureWithLateWrite(()=>historyRef.set(mirrorDoc));
    const mirrorCapture=await mirrorService.capture(mirrorId,mirrorEpoch);
    assert(checkpoint.preserved((await mirrorRef.get()).data()));
    const mirrorEntries=(await manifestRef(mirrorId).collection('snapshots').doc(mirrorEpoch).collection('entries').get()).docs.map(d=>d.data());
    assert(mirrorEntries.some(entry=>entry.path===`history/${canonicalHistory._k}` &&
      JSON.stringify(entry.data)===JSON.stringify(mirrorDoc)),'fotografia repetida contém a linha tardia exata');
    await mirrorRef.collection('matches').doc('official').update({scoreP1:6,winner:'p1'});
    await service.restore({auth:{uid:UID},data:{tournamentId:mirrorId}});
    assert.deepEqual((await historyRef.get()).data(),mirrorDoc);
    assert.equal((await mirrorRef.get()).data().drawCheckpoint.hash,mirrorCapture.hash);

    for (const [kind, mutate] of [
      ['history-update',ref=>ref.collection('history').doc(canonicalHistory._k).update({item:{...event,message:'Alterado durante a captura.'}})],
      ['history-delete',ref=>ref.collection('history').doc(canonicalHistory._k).delete()],
      ['root-prune',ref=>ref.update({history:[]})],
      ['stale-game',ref=>ref.collection('matches').doc('official').update({scoreP1:6})]
    ]) {
      const caseId=id+'_late_'+kind,caseRef=db.collection('tournaments').doc(caseId);
      fixtures.push({tournamentRef:caseRef,tournamentId:caseId});
      const caseRoot={...pristine,id:caseId,preserveDrawOnTestReset:true,history:[event]};
      const caseEpoch=checkpoint.prepareDraw(caseRoot);
      Object.assign(caseRoot.drawCheckpoint,{expectedGames:pins,preserveBefore:false});
      await caseRef.set(caseRoot);
      await caseRef.collection('matches').doc('official').set(pristine.matches[0]);
      if (kind==='history-update' || kind==='history-delete')
        await caseRef.collection('history').doc(canonicalHistory._k).set(mirrorDoc);
      const caseService=captureWithLateWrite(()=>mutate(caseRef));
      await assert.rejects(caseService.capture(caseId,caseEpoch),error=>error.code==='aborted',kind+' deve recusar');
      assert.equal((await caseRef.get()).data().drawCheckpoint.state,'capturing',kind+' mantém trava');
    }
    // A concurrent game edit invalidates a retrospective capture, then its
    // bounded abort preserves that fresh game and every other fresh field.
    const raceId=id+'_late_race',raceRef=db.collection('tournaments').doc(raceId);
    fixtures.push({tournamentRef:raceRef,tournamentId:raceId});
    const racing={...pristine,id:raceId,preserveDrawOnTestReset:true};
    const raceEpoch=checkpoint.prepareDraw(racing);
    Object.assign(racing.drawCheckpoint,{expectedGames:pins,preserveBefore:false});
    await raceRef.set(racing);
    await raceRef.collection('matches').doc('official').set({...pristine.matches[0],courtCalledAt:'concurrent'});
    await raceRef.update({name:'fresh name'});
    await assert.rejects(service.capture(raceId,raceEpoch),e=>e.code==='aborted');
    assert.equal((await service.abortExistingCapture(raceId,raceEpoch,'aborted')).aborted,true);
    assert.equal((await service.abortExistingCapture(raceId,raceEpoch,'again')).aborted,false);
    const aborted=(await raceRef.get()).data();
    assert.equal(aborted.name,'fresh name');assert.equal(aborted.preserveDrawOnTestReset,false);
    assert.equal(aborted.drawCheckpoint,undefined);
    assert.equal((await raceRef.collection('matches').doc('official').get()).data().courtCalledAt,'concurrent');

    console.log('✅ checkpoint pós-sorteio: reset repetível, recuperação e integridade no Firestore Emulator');
  } finally {
    for (const fixture of fixtures) await deleteRecursively(fixture.tournamentRef);
    for (const fixture of fixtures) await deleteRecursively(manifestRef(fixture.tournamentId));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
