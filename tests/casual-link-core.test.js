'use strict';

const assert = require('node:assert/strict');
const { proposeLink, decideLink } = require('../functions/casual-link-core');

const players = [
  { slot:3, team:2, uid:'owner', name:'Alex' },
  { slot:0, team:1, uid:null, name:'Visitante' },
  { slot:2, team:2, uid:'third', name:'Alex' },
  { slot:1, team:1, name:'Visitante' }
];
const room = {
  status:'finished', result:{ winner:0, summary:'7-7' },
  players, playerUids:['owner','third'], casualSeriesReceipt:{},
  participants:[{uid:'owner'},{uid:'third'}]
};
const proposal = {
  uid:'owner', targetUid:'guest', slot:0, expectedGuest:'Visitante',
  id:'request-1', now:'2026-12-27T13:00:00Z'
};
const decision = {
  uid:'guest', requestId:'request-1', action:'accept', profile:{displayName:'Visitante', photoURL:'profile'},
  now:'2026-12-27T13:01:00Z'
};
const errorCode = code => error => error.code === code;
const proposed = proposeLink(room, proposal);
assert.equal(proposed.outcome, 'proposed');
assert.equal(proposed.request.slotKind, 'slot');
assert.equal(proposed.request.slotIndex, 0);
assert.equal(proposed.request.team, 1);
const pending = {...room, ...proposed.patch};

const accepted = decideLink(pending, {...decision, slot:3, targetUid:'third'});
assert.equal(accepted.outcome, 'accepted');
assert.equal(accepted.patch.players[1].uid, 'guest');
assert.equal(accepted.patch.players[0], players[0]);
assert.equal(accepted.patch.players[2], players[2]);
assert.equal(accepted.patch.players[3], players[3]);
assert.deepEqual(accepted.patch.playerUids, ['owner','guest','third']);
assert.equal(accepted.patch.participants.at(-1).uid, 'guest');
assert.deepEqual(accepted.patch.pendingLinkRequests, []);
assert.ok(!Object.hasOwn(accepted.patch, 'result'));

const reordered = {...pending, players:[players[1], players[0], players[3], players[2]]};
assert.equal(decideLink(reordered, decision).patch.players[0].uid, 'guest');
assert.throws(() => decideLink(pending, {...decision, uid:'third'}), errorCode('failed-precondition'));
assert.throws(() => proposeLink(room, {...proposal, uid:'stranger'}), errorCode('permission-denied'));
assert.throws(() => proposeLink(room, {...proposal, targetUid:'third'}), errorCode('failed-precondition'));
assert.throws(() => proposeLink({...room, status:'active'}, proposal), errorCode('failed-precondition'));
assert.throws(() => proposeLink({...room, casualSeriesAuthority:{}}, proposal), errorCode('failed-precondition'));
assert.throws(() => proposeLink({...room, slotLinkedUid:['guest']}, proposal), errorCode('failed-precondition'));
assert.throws(() => proposeLink({...room, players:[players[0], {...players[1], uid:'third'}, players[2], players[3]]}, proposal),
  errorCode('failed-precondition'));
assert.throws(() => decideLink({
  ...pending, players:[players[0], {...players[1], name:'Outro convidado'}, players[2], players[3]]
}, decision), errorCode('failed-precondition'));
assert.throws(() => decideLink({
  ...pending, players:[players[0], {...players[1], uid:'someone'}, players[2], players[3]]
}, decision), errorCode('failed-precondition'));
assert.equal(decideLink({
  ...pending, players:[players[0], {...players[1], uid:'guest'}, players[2], players[3]]
}, decision).outcome, 'already-linked');

assert.deepEqual(proposeLink(pending, {...proposal, id:'retry'}), { outcome:'pending', id:'request-1' });
assert.throws(() => proposeLink(pending, {...proposal, id:'new', targetUid:'another'}), errorCode('failed-precondition'));
const receipt = { uid:'guest', outcome:'accepted' };
assert.deepEqual(decideLink(room, {...decision, receipt}), {outcome:'accepted', replayed:true});
assert.deepEqual(decideLink(room, {...decision, action:'reject', receipt}), {outcome:'accepted', replayed:true});
assert.throws(() => decideLink(room, {...decision, uid:'third', receipt}), errorCode('permission-denied'));

const legacyPending = {...pending, pendingLinkRequests:[
  {slotIndex:0, guestName:'Visitante', suggestedUid:'guest', suggestedBy:'owner'}
]};
const legacy = {...decision, requestId:null, legacySlotIndex:0, legacyGuest:'Visitante'};
assert.throws(() => decideLink(legacyPending, legacy), errorCode('failed-precondition'));
assert.deepEqual(decideLink(legacyPending, {...legacy, action:'reject'}).patch, {pendingLinkRequests:[]});
const validLegacy = {...legacyPending, players:[
  {team:1, name:'Visitante'},
  {team:2, uid:'owner', name:'Alex'},
  {team:1, uid:'third', name:'Alex'},
  {team:2, name:'Outra pessoa'}
]};
assert.equal(decideLink(validLegacy, legacy).patch.players[0].uid, 'guest');

console.log('casual-link-core: consentimento, chave estável, legado ambíguo, vagas únicas e repetição segura');
