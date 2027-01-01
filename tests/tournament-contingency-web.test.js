'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const protocol = require('../js/views/tournament-contingency-protocol');
const { createTournamentContingencyWeb } = require('../js/domain/tournament-contingency-web');
const { verifyPublishedUI } = require('../scripts/set-tournament-contingency-availability');
const { transformSync } = require('esbuild');
const uiSource = 'const SP_CONTINGENCY_WEB_CAPABILITIES = Object.freeze({ enabled:true, wo:true, roster:true, operations:true });';
const packed = transformSync(uiSource,{
  minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,legalComments:'none',loader:'js'
}).code;
assert.match(packed,/enabled:!0/);
verifyPublishedUI(packed,uiSource);
verifyPublishedUI(uiSource,uiSource);
assert.throws(()=>verifyPublishedUI(packed.replace('enabled:!0','enabled:!1'),uiSource),/interface servida difere/);
assert.throws(()=>verifyPublishedUI(packed,uiSource.replace('enabled:true','enabled:false')),/quatro capacidades/);


let uid = 'org', online = false, record = null, changeFailure = null, mode = 'normal';
let sent = [], initialOnline = 0, requestedCanonical = 0;
const state = [];
const db = {
  async get(who) { assert.equal(who,uid); return structuredClone(record); },
  async update(who,id,revision,change) {
    assert.equal(who,uid); assert.equal(id,'torneio'); assert.equal(revision,record.revision);
    if (changeFailure) throw changeFailure;
    record = {...change(structuredClone(record)),revision:revision+1};
    return structuredClone(record);
  },
  invalidate() {}
};
const options = {
  store:db, protocol, currentUid:()=>uid,isOnline:()=>online,nextId:randomUUID,
  findMatch:(t,id)=>t.matches.find(match=>match.id===id),
  resolveLineup:()=>[[{identity:'manual:a'}],[{identity:'manual:b'}]],
  projectScore(t,id,payload) {
    const match = t.matches.find(item=>item.id===id);
    match.scoreP1 = payload.s1;
    match.scoreP2 = payload.s2;
    return match;
  },
  async replayScore({ envelope }) {
    sent.push(envelope);
    if (mode === 'lost-response') throw Object.assign(new Error('Resposta perdida'),{code:'unavailable'});
    if (mode === 'handoff') throw Object.assign(new Error('Outra reserva'),{details:{reason:'invalid-session'}});
    return {ok:true,seq:envelope.seq};
  },
  submitOnline() { initialOnline++; return true; },
  onStatus(id,detail) { assert.equal(id,'torneio'); state.push(detail); },
  onCanonicalNeeded() { requestedCanonical++; }
};
const sessionId = randomUUID(), deviceId = randomUUID();
const ready = () => ({ revision:1, pending:[], cursorAcknowledged:0,
  activeSession:{ credential:{sessionProof:'secret'}, receipt:{sessionId,deviceId} },
  preparedState:{ active:{ tournament:{ id:'torneio',matches:[{id:'j1'}] } } }
});

(async () => {
  const web = createTournamentContingencyWeb(options);
  assert.equal(await web.submit('torneio','j1',{s1:6,s2:2}),false);
  online = true;
  assert.equal(await web.submit('torneio','j1',{s1:6,s2:2}),true);
  assert.equal(initialOnline,1);

  record = ready();
  online = false;
  for (const payload of [{action:'approve-pending'},{action:'revert-wo'},{pending:{scoreP1:2}}]) {
    assert.equal(await web.submit('torneio','j1',payload),false);
  }
  assert.equal(initialOnline,1, 'em contingência acionada, ação desconhecida nunca grava online');
  assert.deepEqual(record.pending,[]);
  assert.deepEqual(sent,[]);

  online = false;
  changeFailure = Object.assign(new Error('Cota'),{code:'quota'});
  assert.equal(await web.submit('torneio','j1',{s1:6,s2:2}),false);
  assert.equal(record.pending.length,0);
  changeFailure = null;
  assert.deepEqual(await web.submit('torneio','j1',{s1:6,s2:2,tbP1:NaN,tbP2:NaN}),{persisted:'local'});
  assert.deepEqual(await web.submit('torneio','j1',{s1:7,s2:5}),{persisted:'local'});
  assert.deepEqual(record.pending.map(item=>item.seq),[1,2]);

  const reopened = createTournamentContingencyWeb(options);
  await reopened.restore('torneio');
  assert.equal(reopened.projection('torneio').matches[0].scoreP1,7);
  assert.equal(record.preparedState.active.tournament.matches[0].scoreP1,undefined);
  online = true;
  mode = 'lost-response';
  await reopened.flush('torneio');
  assert.deepEqual(record.pending.map(item=>item.seq),[1,2]);
  mode = 'normal';
  await reopened.flush('torneio');
  assert.deepEqual(sent.map(item=>item.seq),[1,1,2]);
  assert.equal(sent[0].operationId,sent[1].operationId);
  assert.equal(record.cursorAcknowledged,2);
  assert.equal(record.pending.length,0);
  assert.equal(requestedCanonical,1);

  online = false;
  await reopened.submit('torneio','j1',{s1:7,s2:6});
  online = true;
  mode = 'handoff';
  await reopened.flush('torneio');
  assert.equal(record.blockedReason.reason,'device-reservation-lost');
  assert.equal(record.blockedReason.operationId,record.pending[0].operationId);
  const attempts = sent.length;
  await reopened.flush('torneio');
  assert.equal(sent.length,attempts);
  uid = 'other';
  assert.equal(reopened.projection('torneio'),null);
  uid = 'org';
  online = false;
  record = ready();
  const finishing = createTournamentContingencyWeb({
    ...options,replayAction:async ({envelope})=>({ok:true,seq:envelope.seq})
  });
  assert.deepEqual(await finishing.submitAction('torneio','finish','torneio',tournament => ({
    tournament,precondition:{status:'in_progress',phaseIndex:0},payload:{}
  })),{persisted:'local'});
  assert.equal(await finishing.submit('torneio','j1',{s1:6,s2:2}),false);
  assert.equal(record.pending.length,1,'fila não aceita resultado depois de enfileirar encerramento');
  online = true;
  await finishing.flush('torneio');
  assert.equal(record.pending.length,0);
  assert.equal(record.activeSession,null);
  assert.deepEqual(record.preparedState,{finished:true},'encerramento libera a cópia, mantendo os recibos do servidor');
  record = ready();
  online = false;
  let deletes=0;
  const send = async permit=>{assert.equal(permit.sessionId,record.activeSession.credential.sessionId);deletes++;};
  await assert.rejects(finishing.deleteTournament('torneio',send),/delete-offline-pending/);
  assert.equal(deletes,0);
  online = true;
  await assert.rejects(finishing.deleteTournament('torneio',async permit=>{
    await send(permit);
    throw new Error('network-error');
  }),/network-error/);
  assert.equal(record.preparedState.deletionPending,true);
  assert.equal(await finishing.submit('torneio','j1',{s1:6,s2:2}),false);
  const recovered = createTournamentContingencyWeb(options);
  await assert.rejects(recovered.deleteTournament('torneio',async ()=>{
    throw Object.assign(Error('recusa'),{code:'functions/failed-precondition'});
  }),/recusa/);
  assert.equal(record.preparedState.deletionPending,false);
  await recovered.deleteTournament('torneio',async permit=>{
    await send(permit);
    return {deleted:true};
  });
  assert.equal(record.activeSession,null);
  assert.equal(recovered.projection('torneio'),null);
  console.log('✓ Modo Offline: fila local, replay idempotente e exclusão online retomável');
})().catch(error=>{ console.error(error);process.exitCode=1; });
