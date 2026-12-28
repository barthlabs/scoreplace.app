'use strict';

const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fromFunctions = createRequire(require.resolve('../functions/package.json'));
const { start, confirm } = require('../functions/casual-series-store');

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Este ensaio exige o emulador.');
const admin = fromFunctions('firebase-admin');
const app = admin.initializeApp({ projectId: 'demo-scoreplace' });
const db = app.firestore();
const room = db.collection('casualMatches').doc('series-teste');
const players = [
  {slot:0, name:'Alex', team:1, uid:'uno'},
  {slot:1, name:'Bia', team:1, uid:null},
  {slot:2, name:'Alex', team:2, uid:'dois'},
  {slot:3, name:'Cai', team:2, uid:null}
];

(async () => {
  await room.create({ status:'active', createdBy:'uno', players, playerUids:['uno', 'dois'] });
  const pending = await start(db, room.id, 'uno');
  let { authority } = pending;
  assert.equal(pending.liveState.casualSeriesId, authority.id);
  assert.deepEqual(pending.liveState.p1Players, ['Alex','Bia']);
  assert.equal((await start(db, room.id, 'uno')).authority.id, authority.id);
  const id = authority.id;
  for (let round = 0; round < 3; round++) {
    const score = { winner:1, currentGameP1:11, currentGameP2:8, sets:[] };
    const order = authority.order;
    const matchEndTime = Date.now() - 1000;
    const matchStartTime = round === 0 ? null : matchEndTime - (round === 1 ? 90000 : 250000);
    await room.update({ liveState: {
      ...score, matchStartTime, matchEndTime, isFinished:true, casualSeriesId:id, casualSeriesRound:round,
      casualSeatOrder:order,
      p1Players:order.slice(0, 2).map(slot => players[slot].name),
      p2Players:order.slice(2).map(slot => players[slot].name)
    } });
    const input = { seriesId:id, round, order, score };
    const divergent = await confirm(db, room.id, 'dois', { ...input, score:{ ...score, currentGameP2:9 } });
    assert.equal(divergent.outcome, 'score-changed');
    assert.equal(divergent.matchId, null);
    assert.equal(divergent.liveState.currentGameP2, 8);
    assert.equal((await room.get()).get('casualSeriesAuthority.round'), round);
    const both = await Promise.all([confirm(db, room.id, 'uno', input), confirm(db, room.id, 'dois', input)]);
    assert.deepEqual(both.map(reply => reply.outcome).sort(), ['confirm','replayed']);
    assert.equal(both[0].matchId, both[1].matchId);
    const stored = (await room.parent.doc(both[0].matchId).get()).data();
    assert.deepEqual(stored.players.filter(player => player.name === 'Alex').map(player => player.uid).sort(), ['dois','uno']);
    assert.equal(stored.result.p1Score, 11);
    assert.equal(stored.startedAt, matchStartTime === null ? null : new Date(matchStartTime).toISOString());
    assert.equal(stored.finishedAt, new Date(matchEndTime).toISOString());
    assert.ok(Date.parse(stored.createdAt) >= matchEndTime);
    const state = (await room.get()).data();
    assert.equal(state.status, round === 2 ? 'finished' : 'active');
    assert.ok(!Object.hasOwn(state, 'result'));
    authority = state.casualSeriesAuthority;
    assert.equal(authority.lastMatchId, both[0].matchId);
    assert.equal(authority.round, round + 1);
    const changed = await confirm(db, room.id, 'dois', { ...input, score:{ ...score, currentGameP2:9 } });
    assert.equal(changed.outcome, 'conflict');
    await assert.rejects(confirm(db, room.id, 'externo', input), error => error.code === 'permission-denied');
    console.log('Rodada %d: duas confirmações concorrentes, 1 histórico, 1 avanço e 1 replay.', round + 1);
  }
  const rounds = await room.parent.where('reiRainhaSessionId', '==', room.id).get();
  assert.equal(rounds.size, 3);
  const reopened = await start(db, room.id, 'uno');
  assert.notEqual(reopened.authority.id, id);
  assert.equal(reopened.authority.round, 0);
  assert.equal((await room.parent.where('reiRainhaSessionId', '==', room.id).get()).size, 3);
  console.log('Sala encerrada na terceira rodada; nova série abre com chave diferente e preserva os três históricos.');

  const inconsistent = room.parent.doc('series-vaga-ausente');
  await inconsistent.create({ status: 'active', createdBy: 'uno', players, playerUids: ['uno', 'dois'] });
  const opened = await start(db, inconsistent.id, 'uno');
  const missingSlot = 99;
  const inconsistentOrder = [...opened.authority.order.slice(0, -1), missingSlot];
  const score = { winner: 1, currentGameP1: 11, currentGameP2: 8, sets: [] };
  await inconsistent.update({
    'casualSeriesAuthority.order': inconsistentOrder,
    liveState: {
      ...opened.liveState, ...score, isFinished: true, casualSeatOrder: inconsistentOrder
    }
  });
  const before = (await inconsistent.get()).data();
  const intent = { seriesId: opened.authority.id, round: 0, order: inconsistentOrder, score };
  await assert.rejects(confirm(db, inconsistent.id, 'uno', intent), {
    code: 'failed-precondition',
    message: 'Vaga da série ausente na sala.'
  });
  assert.deepEqual((await inconsistent.get()).data(), before);
  assert.ok(!(await room.parent.doc('rr_' + inconsistent.id + '.' + opened.authority.id + '.0').get()).exists);
  console.log('Vaga ausente: rejeição de domínio sem alteração da sala ou criação de histórico.');
})().finally(() => app.delete()).catch(error => { console.error(error); process.exitCode = 1; });
