'use strict';

const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fromFunctions = createRequire(require.resolve('../functions/package.json'));
const { pairId } = require('../functions/amizade-authority-core');
const { propose, resolve } = require('../functions/casual-link-store');

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Este ensaio exige o emulador.');
const admin = fromFunctions('firebase-admin');
const app = admin.initializeApp({ projectId:'demo-scoreplace' });
const db = app.firestore();
const users = db.collection('users');
const matches = db.collection('casualMatches');
const ideas = [{ slot:1, team:1, uid:'uno', name:'Alex' }, { slot:0, team:2, name:'Alex', uid:null }];
const result = { winner:1, p1Score:6, p2Score:3, summary:'6 × 3' };
const match = { status:'finished', players:ideas, playerUids:['uno'], result, sport:'Beach Tennis',
  finishedAt:'2026-12-27T15:00:00.000Z', casualSeriesReceipt:{} };

async function fixture() {
  for (const uid of ['uno','dois','tres']) {
    await users.doc(uid).set({ displayName:uid });
  }
  await db.collection('friendships').doc(pairId('uno','dois')).set({ status:'accepted' });
  await matches.doc('link-round').set(match);

  const input = { matchId:'link-round', targetUid:'dois', expectedGuest:'Alex', slot:0 };
  const offers = await Promise.all([propose(db, 'uno', input), propose(db, 'uno', input)]);
  assert.deepEqual(offers.map(item => item.outcome).sort(), ['pending','proposed']);
  assert.equal(offers[0].requestId, offers[1].requestId);
  const requestId = offers[0].requestId;
  assert.equal((await users.doc('dois').collection('notifications').get()).size, 1);
  await assert.rejects(resolve(db, 'tres', { matchId:'link-round', requestId, action:'accept' }),
    error => error.code === 'permission-denied');

  const accepted = await Promise.all([
    resolve(db, 'dois', { matchId:'link-round', requestId, action:'accept', slot:1, uid:'tres' }),
    resolve(db, 'dois', { matchId:'link-round', requestId, action:'accept' })
  ]);
  assert.ok(accepted.every(reply => reply.outcome === 'accepted'));
  assert.equal(accepted.filter(reply => reply.replayed).length, 1);
  const stored = (await matches.doc('link-round').get()).data();
  assert.deepEqual(stored.players.map(player => [player.slot, player.uid]), [[1,'uno'],[0,'dois']]);
  assert.deepEqual(stored.result, result);
  assert.deepEqual(stored.pendingLinkRequests, []);
  assert.deepEqual(stored.playerUids, ['uno','dois']);
  assert.ok((await users.doc('dois').collection('matchHistory').doc('casual_link-round').get()).exists);
  assert.equal((await users.doc('uno').collection('notifications').get()).size, 1);
  assert.equal((await users.doc('tres').collection('matchHistory').get()).size, 0);

  const tampered = { ...match, pendingLinkRequests: [{
    id:'untrusted', slotIndex:0, slotKind:'slot', guestName:'Alex', team:1,
    suggestedBy:'uno', suggestedUid:'dois', suggestedAt:'2026-12-27T14:00:00.000Z'
  }] };
  await matches.doc('untrusted-round').set(tampered);
  await assert.rejects(resolve(db, 'dois', { matchId:'untrusted-round', requestId:'untrusted', action:'accept' }),
    error => error.code === 'permission-denied');
  assert.deepEqual((await matches.doc('untrusted-round').get()).data().players, ideas);

  await matches.doc('legacy-round').set({ ...match, pendingLinkRequests:[{
    suggestedBy:'uno', suggestedUid:'dois', guestName:'Alex', slotIndex:0, suggestedAt:'2026-12-27T14:00:00.000Z'
  }] });
  await users.doc('dois').collection('notifications').doc('pending-old').set({
    type:'casual_link_request', casualMatchDocId:'legacy-round', casualSlotIndex:0, casualGuestName:'Alex',
    fromUid:'uno', createdAt:'2026-12-27T14:00:01.000Z', read:false
  });
  await assert.rejects(resolve(db, 'dois', { matchId:'legacy-round', notificationId:'pending-old', action:'accept' }),
    error => error.code === 'failed-precondition');
  const declined = await resolve(db, 'dois', { matchId:'legacy-round', notificationId:'pending-old', action:'reject' });
  assert.equal(declined.outcome, 'rejected');
  const unchanged = (await matches.doc('legacy-round').get()).data();
  assert.deepEqual(unchanged.players, ideas);
  assert.deepEqual(unchanged.playerUids, match.playerUids);
  assert.deepEqual(unchanged.pendingLinkRequests, []);
  assert.ok((await users.doc('dois').collection('matchHistory').doc('casual_link-round').get()).exists);

  await matches.doc('permission-round').set(match);
  await users.doc('dois').update({ notifyPlatform:false });
  await assert.rejects(propose(db, 'uno', { ...input, matchId:'permission-round' }),
    error => error.code === 'failed-precondition');
  assert.equal((await matches.doc('permission-round').get()).get('pendingLinkRequests'), undefined);
  console.log('Vínculo: oferta única, aceite atômico da vaga certa, recusa legada sem perda e preferência respeitada.');
}

fixture().finally(() => app.delete()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
