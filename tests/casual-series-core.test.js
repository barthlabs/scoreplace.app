'use strict';

const assert = require('node:assert/strict');
const { openSeries, readIntent, decideConfirmation } = require('../functions/casual-series-core');

const players = [
  { slot: 5, name: 'Alex', team: 1, uid: 'one' },
  { slot: 9, name: 'Bea', team: 2, uid: 'three' },
  { slot: 1, name: 'Alex', team: 1, uid: 'two' },
  { slot: 2, name: 'Dani', team: 2, uid: null }
];
const room = { status: 'active', createdBy: 'one', players };
const errorCode = code => error => error.code === code;
let authority = openSeries(room, 'one', 'series-A');
assert.deepEqual(authority.order, [5, 1, 9, 2]);
assert.equal(openSeries({ ...room, casualSeriesAuthority: authority }, 'one', 'another-id'), authority);
assert.throws(() => openSeries(room, 'two', 'series-A'), errorCode('permission-denied'));
const duplicated = players.map(player => player.slot === 1 ? { ...player, uid: 'one' } : player);
assert.throws(() => openSeries({ ...room, players: duplicated }, 'one', 'series-A'), errorCode('failed-precondition'));

let finishedRoom;
for (const [round, winner] of [[0, 1], [1, 0], [2, 2]]) {
  const score = {
    winner, currentGameP1: 0, currentGameP2: 0,
    sets: [{ gamesP1: 7, gamesP2: 6, tiebreak: { p1: 7, p2: 4 } }]
  };
  const liveState = {
    ...score, isFinished: true, casualSeriesId: authority.id, casualSeriesRound: round,
    casualSeatOrder: authority.order, _ts: 50 + round
  };
  const currentRoom = { ...room, playerUids: ['one', 'two', 'three'], casualSeriesAuthority: authority, liveState };
  const intent = readIntent({ seriesId: authority.id, round, order: authority.order, score });
  const confirm = uid => decideConfirmation({ room: currentRoom, uid, intent });
  assert.throws(() => confirm('external'), errorCode('permission-denied'));
  assert.throws(() => decideConfirmation({
    room: { ...currentRoom, playerUids: ['one', 'three'] }, uid: 'two', intent
  }), errorCode('permission-denied'));
  assert.throws(() => decideConfirmation({
    room: { ...currentRoom, playerUids: ['one', 'two', 'three', 'visitor'] }, uid: 'visitor', intent
  }), errorCode('permission-denied'));
  assert.throws(() => decideConfirmation({
    room: { ...currentRoom, players: players.map(player =>
      player.slot === 2 ? { ...player, uid: 'new' } : player) },
    uid: 'one', intent
  }), errorCode('failed-precondition'));
  const changeScore = readIntent({
    seriesId: authority.id, round, order: authority.order, score: { ...score, currentGameP1: 10 }
  });
  assert.deepEqual(decideConfirmation({ room: currentRoom, uid: 'one', intent: changeScore }),
    { outcome: 'score-changed' });
  assert.throws(() => decideConfirmation({
    room: { ...currentRoom, liveState: { ...liveState, casualSeriesRound: (round + 2) % 3 } },
    uid: 'one', intent
  }), errorCode('failed-precondition'));

  const transition = confirm('two');
  assert.equal(transition.outcome, 'confirm');
  assert.equal(transition.authority.round, round + 1);
  assert.equal(transition.authority.finished, round === 2);
  assert.deepEqual(decideConfirmation({ uid: 'one', intent, stored: transition.receipt }), { outcome: 'replayed' });
  assert.deepEqual(decideConfirmation({ uid: 'three', intent: changeScore, stored: transition.receipt }),
    { outcome: 'conflict' });
  assert.throws(() => decideConfirmation({ uid: 'external', intent, stored: transition.receipt }),
    errorCode('permission-denied'));
  authority = transition.authority;
  finishedRoom = { ...currentRoom, casualSeriesAuthority: authority, status: round === 2 ? 'finished' : 'active' };
}
assert.deepEqual(authority.wins, [1, 2, 1, 0]);
assert.equal(openSeries(finishedRoom, 'one', 'series-B').id, 'series-B');
assert.equal(openSeries(finishedRoom, 'one', 'series-B').round, 0);
assert.throws(() => readIntent({ seriesId: 'series-A', round: 0, order: [5, 1, 9, 9] }),
  errorCode('invalid-argument'));

console.log('casual-series-core: vagas únicas, autorização, retomada, três rodadas e replay pelo recibo');
