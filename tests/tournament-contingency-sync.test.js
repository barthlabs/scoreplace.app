'use strict';
const assert = require('node:assert/strict');
const { build } = require('../functions-autodraw/tournament-contingency-package');
const { createTournamentContingencySync } = require('../js/domain/tournament-contingency-sync');
const fs = require('node:fs');
const html = fs.readFileSync('index.html','utf8');
const sw = fs.readFileSync('sw.js','utf8');
for (const sdk of ['app','auth','firestore']) {
  assert(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^"]+/firebase-' + sdk +
    '-compat\\.js" crossorigin="anonymous"').test(html),'Cache offline depende de ' + sdk);
}
assert.match(sw,/_versionedShellUrls\(html\)\.concat\(_firebaseShellUrls\(html\)\)/);
assert.match(sw,/_firebaseShellScript\(scriptUrl\)/);

const privateFields = { contact:'SENTINEL', phone:'SENTINEL', email:'SENTINEL',
  stripeCustomer:'SENTINEL', billingSettlement:'SENTINEL', token:'SENTINEL', outbox:'SENTINEL' };
const player = { manualParticipantId:'a', displayName:'Kelly', ...privateFields };
const game = { id:'g1', p1:'Kelly', p1ManualId:'a', scoreP1:6, scoreP2:2, ...privateFields,
  team1Obj:{ participants:[player], ...privateFields },
  sets:[{ gamesP1:6,gamesP2:2,tiebreak:{ pointsP1:7,pointsP2:4,...privateFields },...privateFields }] };
const source = { id:'test', creatorUid:'org', name:'Prova', ...privateFields, participants:[player],
  matches:[game], rounds:[{id:'r1', matches:[game],...privateFields}],
  phases:[{name:'Fase 1', scoring:{type:'sets',...privateFields},...privateFields}] };
const regrouped = build({...source,groups:[{ rounds:[{matches:[game]}] }],
  phaseRounds:{1:{rounds:[{monarchGroups:[{players:['Kelly'],matches:[game]}]}]}},
  rodadas:[{jogos:[game]}]});
assert.equal(regrouped.tournament.groups[0].rounds[0].matches[0].id,'g1');
assert.equal(regrouped.tournament.phaseRounds['1'].rounds[0].monarchGroups[0].matches[0].id,'g1');
assert.equal(regrouped.tournament.rodadas[0].jogos[0].id,'g1');
const snapshot = build(source);
assert(!JSON.stringify(snapshot).includes('SENTINEL'));
assert.equal(snapshot.tournament.rounds[0].matches[0].team1Obj.participants[0].displayName,'Kelly');
assert.equal(snapshot.tournament.matches[0].sets[0].tiebreak.pointsP1,7);
assert.equal(build(Object.fromEntries(Object.entries(source).reverse())).baseVersion,snapshot.baseVersion);
assert.notEqual(build({...source,matches:[{...game,scoreP1:5}]}).baseVersion,snapshot.baseVersion);
assert.throws(() => build({...source,name:'a'.repeat(4*1024*1024)}),{code:'package-too-large'});

let uid = 'org', online = true, watched, record = null, fetchError = null, prepares = 0, readCount = 0;
let wanted = source;
const states = [];
const store = {
  get: async caller => { assert.equal(caller,uid); return structuredClone(record); },
  async update(caller, _id, revision, transform) {
    assert.equal(caller,uid);
    assert.equal(revision,record?.revision ?? null);
    record = { ...transform(structuredClone(record)), revision:(revision ?? 0) + 1 };
    return structuredClone(record);
  }
};
const service = createTournamentContingencySync({
  store,currentUid:()=>uid,isOnline:()=>online,
  watch(_id, changed) { watched = changed; return () => { watched = null; }; },
  async fetchPackage() {
    readCount++;
    if (fetchError) throw fetchError;
    return { ...build(wanted), tournamentId:'test', ownerUid:uid, schemaVersion:1, generatedAt:'revision-'+readCount };
  },
  async prepare(input) { prepares++; return {...input,ok:true,cursor:0}; },
  newCredential:()=>({sessionId:'session',deviceId:'device',sessionProof:'secret'}),
  onStatus:state=>states.push(state), debounceMs:1,minRefreshMs:1
});

async function reaches(predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve,5));
  }
  assert.fail('A atualização não chegou ao estado esperado: ' + JSON.stringify(states));
}

(async () => {
  service.follow('test','org');
  await reaches(() => states.at(-1)?.state === 'ready');
  const first = record.preparedState.active.baseVersion;
  assert.equal(first,snapshot.baseVersion);
  assert.equal(prepares,1);
  wanted = { ...source,name:'Revisão seguinte' };
  watched();
  await reaches(() => record.preparedState.active?.tournament.name === 'Revisão seguinte');
  assert.notEqual(record.preparedState.active.baseVersion,first);
  assert.equal(prepares,2);
  assert.equal(record.activeSession.credential.deviceId,'device');

  fetchError = Object.assign(new Error('Leitura falhou'),{code:'resource-exhausted'});
  watched();
  await reaches(() => states.at(-1)?.state === 'update-unavailable');
  assert.equal(record.preparedState.active.tournament.name,'Revisão seguinte');
  const reads = readCount;
  record.pending = [{seq:1}];
  watched();
  await reaches(() => states.at(-1)?.state === 'sync-pending');
  assert.equal(readCount,reads);
  online = false;
  service.reconnect();
  await new Promise(resolve => setTimeout(resolve,10));
  assert.equal(readCount,reads);
  service.stop();
  uid = 'another';
  service.follow('test','org');
  assert.equal(watched,null);
  console.log('✓ Modo Quadra: pacote mínimo, cópia renovada automaticamente e preservação de alteração local');
})().catch(error => { console.error(error);process.exitCode=1; });
