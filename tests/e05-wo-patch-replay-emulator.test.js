'use strict';
// node tests/e05-wo-patch-replay-emulator.test.js
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  const fs = require('node:fs');
  const os = require('node:os');
  const { spawnSync, execFileSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-e05-wo-'));
  try {
    const port = Number(execFileSync(process.execPath, ['-e',
      "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"],
    { encoding: 'utf8' }).trim());
    const config = path.join(dir, 'firebase.json');
    fs.writeFileSync(config, JSON.stringify({ firestore: {
      rules: path.join(root, 'tests/concurrency/firestore.allow.rules') },
      emulators: { firestore: { host: '127.0.0.1', port }, ui: { enabled: false },
        singleProjectMode: true } }));
    const result = spawnSync('firebase', ['emulators:exec', '--only', 'firestore',
      '--config', config, '--project', 'demo-scoreplace',
      'node tests/e05-wo-patch-replay-emulator.test.js'],
    { cwd: root, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, PATH: '/opt/homebrew/opt/openjdk/bin:' + process.env.PATH } });
    process.stdout.write((result.stdout || '') + (result.stderr || ''));
    if (result.error) console.error(result.error);
    process.exit(result.status === 0 ? 0 : 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

assert(/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST));
process.env.GCLOUD_PROJECT = 'demo-scoreplace';
const admin = require('node:module').createRequire(path.join(root, 'functions/index.js'))('firebase-admin');
admin.initializeApp({ projectId: 'demo-scoreplace' });
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;
const core = require('../functions/wo-split-reconcile-core.js');

(async () => {
  const match = { id: 'm', label: 'R1 Grupo A • Jogo 1', roundIndex: 0,
    p1: 'Ana / Bia', p2: 'Caio / Dani', team1: ['Ana', 'Bia'],
    team1Uids: ['a', 'b'], team2: ['Caio', 'Dani'], team2Uids: ['c', 'd'],
    scoreP1: null, scoreP2: null };
  const rootRef = db.doc('tournaments/e05-wo-patch');
  const matchRef = rootRef.collection('matches').doc('m');
  await rootRef.set({ _phaseReadCertificate: { count: 1 }, woLog: [] });
  await matchRef.set({ _chave: 'm', _loc: { tipo: 'rounds', ri: 0, mi: 0 },
    jogo: match, playerUids: ['a', 'b', 'c', 'd'] });
  const before = { woLog: [] };
  const after = { woLog: [{ id: 'w', status: 'active', roundIndex: 0,
    groupName: 'R1 Grupo A', absentName: 'Bia', absentUid: 'b',
    subName: 'Reserva', subUid: 'r' }] };
  const snap = await matchRef.get();
  const plan = core.planejar(before, after, [], [{ _id: snap.id, ...snap.data() }]);
  assert.equal(plan.patchesDeJogo.length, 1);
  const replay = { v: 2, points: [{ w: 1 }] };
  await matchRef.update({ 'jogo.replay': replay, 'jogo.scoreP1': 6, 'jogo.scoreP2': 3 });
  const batch = db.batch();
  batch.update(matchRef, plan.patchesDeJogo[0].camposAlterados);
  batch.update(rootRef, { _phaseReadCertificate: FieldValue.delete() });
  await batch.commit();
  const saved = (await matchRef.get()).data();
  assert.deepEqual(saved.jogo.replay, replay);
  assert.equal(saved.jogo.scoreP1, 6);
  assert.equal(saved.jogo.scoreP2, 3);
  assert.equal(saved.jogo.p1, 'Ana / Reserva');
  assert.deepEqual(saved.jogo.team1Uids, ['a', 'r']);
  assert.deepEqual(saved._loc, { tipo: 'rounds', ri: 0, mi: 0 });
  assert.equal((await rootRef.get()).data()._phaseReadCertificate, undefined);

  await rootRef.update({ _phaseReadCertificate: { count: 1 } });
  await matchRef.delete();
  const missing = db.batch();
  missing.update(matchRef, plan.patchesDeJogo[0].camposAlterados);
  missing.update(rootRef, { _phaseReadCertificate: FieldValue.delete() });
  await assert.rejects(missing.commit());
  assert.equal((await matchRef.get()).exists, false);
  assert.deepEqual((await rootRef.get()).data()._phaseReadCertificate, { count: 1 });
  const {applyTournamentWO,applyMatchResult} = require('../functions-autodraw/index');
  const split = require('../functions-autodraw/vendor/tournament-split-core');
  const fixtureRef = db.doc('tournaments/fixture-wo-selected-game');
  const first = {id:'first',groupName:'A',round:1,p1:'Ana / Bia',p2:'Caio / Dani',
    team1:['Ana','Bia'],team1SlotIds:['manual:ana','manual:bia'],
    team2:['Caio','Dani'],team2SlotIds:['uid:caio','manual:dani'],team2Uids:['caio',null]};
  const second = {...first,id:'second',p1:'Ana / Eva',team1:['Ana','Eva'],
    team1SlotIds:['manual:ana','manual:eva']};
  const fixture = split.dividir({id:fixtureRef.id,creatorUid:'org',status:'active',
    sport:'Beach Tennis',format:'Fase de Grupos',checkedIn:{ana:7},rosterRev:4,
    matches:[first,second]},['matches']);
  await fixtureRef.set(fixture.config);
  for (const match of fixture.matches) await fixtureRef.collection('matches').doc(match._chave).set(match);
  const matchDecision = {side:0,member:1,lineup:[['manual:ana','manual:bia'],['uid:caio','manual:dani']],rosterRev:4};
  const decide = (change={},uid='org') => applyTournamentWO.run({auth:{uid,token:{uid}},
    data:{tournamentId:fixtureRef.id,matchId:'first',matchDecision,...change}});
  await assert.rejects(decide({},'caio'),error=>error.code==='permission-denied');
  await assert.rejects(decide({matchDecision:{...matchDecision,rosterRev:3}}),error=>error.code==='failed-precondition');
  await assert.rejects(decide({matchId:'third'}),error=>error.code==='failed-precondition');
  await fixtureRef.update({woClaims:[{matchId:'first',status:'pending'}]});
  await assert.rejects(decide(),/apontamento/);
  await fixtureRef.update({woClaims:[]});
  const selected = fixtureRef.collection('matches').doc('first');
  await selected.update({'jogo.startedAt':'2026-12-31T12:00:00.000Z'});
  await assert.rejects(decide(),error=>error.code==='failed-precondition');
  await selected.update({'jogo.startedAt':FieldValue.delete()});
  const result = await decide();
  assert.equal(result.result.outcome,'woApplied');
  assert.equal(result.matchUpdates[0].id,'first');
  const savedFirst = (await selected.get()).data().jogo;
  assert.equal(savedFirst.woAbsent,'Bia');
  assert.equal(savedFirst.woAbsentSide,'p1');
  assert.equal(savedFirst.winner,'Caio / Dani');
  const savedSecond = (await fixtureRef.collection('matches').doc('second').get()).data().jogo;
  assert.equal(savedSecond.wo,undefined);
  assert.deepEqual(savedSecond.team1,second.team1);
  const savedTournament = (await fixtureRef.get()).data();
  assert.deepEqual(savedTournament.checkedIn,{ana:7});
  assert.equal(savedTournament.absent,undefined);
  await assert.rejects(decide(),error=>error.code==='failed-precondition');
  const reversed = await applyMatchResult.run({auth:{uid:'org',token:{uid:'org'}},data:{
    tournamentId:fixtureRef.id,matchId:'first',payload:{action:'revert-wo'}}});
  assert.equal(reversed.ok,true);
  assert.equal((await selected.get()).data().jogo.wo,undefined);
  const team = await decide({matchDecision:{...matchDecision,member:null}});
  assert.equal(team.matchUpdates[0].woAbsent,'Ana / Bia');
  console.log('W.O. por jogo: atleta manual, dupla, confirmação, reversão e isolamento confirmados.');
  console.log('E05 W.O.: replay/placar concorrentes preservados; remoção falha sem recriar jogo');
  await db.terminate();
})().catch(async (error) => {
  console.error(error);
  await db.terminate();
  process.exitCode = 1;
});
