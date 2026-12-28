'use strict';

const { randomUUID } = require('node:crypto');
const { openSeries, readIntent, decideConfirmation } = require('./casual-series-core');

function roomRef(db, roomId) {
  if (typeof roomId !== 'string' || !/^[A-Za-z0-9_-]{1,150}$/.test(roomId)) {
    throw Object.assign(new Error('Sala inválida.'), { code: 'invalid-argument' });
  }
  return db.collection('casualMatches').doc(roomId);
}

function readRoom(snapshot) {
  if (!snapshot.exists) throw Object.assign(new Error('Sala não encontrada.'), { code: 'not-found' });
  return snapshot.data();
}

function start(db, roomId, uid) {
  const ref = roomRef(db, roomId);
  const seriesId = randomUUID();
  return db.runTransaction(async tx => {
    const room = readRoom(await tx.get(ref));
    const authority = openSeries(room, uid, seriesId);
    if (authority.id !== seriesId) return { authority, liveState: room.liveState || null };
    const liveState = nextLiveState(room, authority, Date.now(), true);
    const members = Array.isArray(room.playerUids) ? room.playerUids : [];
    const playerUids = Array.from(new Set(members.concat(authority.playerUids)));
    tx.update(ref, { casualSeriesAuthority: authority, status: 'active', liveState, playerUids });
    return { authority, liveState };
  });
}

function archiveRound(room, receipt, roomId, now) {
  const { intent, roster } = receipt;
  const { score } = intent;
  const { matchStartTime, matchEndTime } = room.liveState;
  const end = Number.isFinite(matchEndTime) && matchEndTime > 0 && matchEndTime <= now ? matchEndTime : now;
  const start = Number.isFinite(matchStartTime) && matchStartTime > 0 && matchStartTime <= end ? matchStartTime : null;
  const useSets = room.scoring?.type === 'sets';
  const result = {
    winner: score.winner,
    summary: useSets ? score.sets.map(set => set.gamesP1 + '-' + set.gamesP2).join('  ') : score.p1 + ' × ' + score.p2,
    p1Score: useSets ? null : score.p1,
    p2Score: useSets ? null : score.p2
  };
  if (useSets) result.sets = score.sets;
  const playersBySlot = new Map(room.players.map(player => [player.slot, player]));
  const players = intent.order.map((slot, index) => {
    const player = playersBySlot.get(slot);
    if (!player) {
      throw Object.assign(new Error('Vaga da série ausente na sala.'), { code: 'failed-precondition' });
    }
    const liveName = index < 2 ? room.liveState.p1Players?.[index] : room.liveState.p2Players?.[index - 2];
    const name = (typeof liveName === 'string' && liveName.trim() ? liveName : player.name || player.displayName) || '';
    return {
      slot, team: index < 2 ? 1 : 2, name, displayName: name, uid: player.uid || null,
      photoURL: player.photoURL || null, gender: player.gender || null
    };
  });

  return {
    createdBy: room.createdBy,
    createdAt: new Date(now).toISOString(),
    startedAt: start === null ? null : new Date(start).toISOString(),
    finishedAt: new Date(end).toISOString(),
    sport: room.sport || '',
    scoring: room.scoring || null,
    status: 'finished',
    isDoubles: true,
    players,
    playerUids: players.filter(player => player.uid).map(player => player.uid),
    result,
    liveState: room.liveState,
    reiRainhaMode: true,
    reiRainhaSessionId: roomId,
    reiRainhaRound: intent.round,
    casualSeriesReceipt: { intent, roster }
  };
}

function nextLiveState(room, authority, now, opening = false) {
  const liveState = room.liveState || {};
  const timestamp = Math.max(now, (Number.isFinite(liveState._ts) ? liveState._ts : 0) + 1);
  const session = {
    casualSeriesId: authority.id,
    casualSeriesRound: authority.round,
    casualSeatOrder: authority.order,
    _ts: timestamp
  };
  if (authority.finished) return { ...liveState, ...session };

  const namesBySlot = new Map(room.players.map(player => [player.slot, player.name || player.displayName || '']));
  if (!opening) {
    liveState.casualSeatOrder.forEach((slot, index) => {
      const name = index < 2 ? liveState.p1Players?.[index] : liveState.p2Players?.[index - 2];
      if (name) namesBySlot.set(slot, name);
    });
  }
  return {
    ...session,
    sets: [{ gamesP1: 0, gamesP2: 0, tiebreak: null }],
    p1Players: authority.order.slice(0, 2).map(slot => namesBySlot.get(slot)),
    p2Players: authority.order.slice(2).map(slot => namesBySlot.get(slot)),
    currentGameP1: 0, currentGameP2: 0,
    isFinished: false, isTiebreak: false, isSuperTiebreak: false, winner: null,
    totalGamesPlayed: 0, setStartGamesPlayed: 0, serveOrder: [], serveSkipped: false,
    secondServerPicked: false, tieRulePending: false, gameLog: [], pointLog: [],
    courtLeft: 1, tieRule: room.scoring?.tieRule || null, matchStartTime: null, matchEndTime: null
  };
}

function confirm(db, roomId, uid, input) {
  const ref = roomRef(db, roomId);
  const intent = readIntent(input);
  const roundRef = ref.parent.doc('rr_' + roomId + '.' + intent.seriesId + '.' + intent.round);
  const now = Date.now();

  return db.runTransaction(async tx => {
    const [roomSnap, roundSnap] = await tx.getAll(ref, roundRef);
    const room = readRoom(roomSnap);
    const stored = roundSnap.exists ? roundSnap.get('casualSeriesReceipt') : null;
    const transition = decideConfirmation({ room, stored, uid, intent });
    if (transition.outcome !== 'confirm') {
      return {
        outcome: transition.outcome,
        matchId: stored ? roundRef.id : null,
        authority: room.casualSeriesAuthority,
        liveState: room.liveState || null
      };
    }

    const authority = { ...transition.authority, lastMatchId: roundRef.id };
    const patch = {
      casualSeriesAuthority: authority,
      liveState: nextLiveState(room, authority, now),
      lastActivityAt: now
    };
    if (authority.finished) {
      patch.status = 'finished';
      patch.finishedAt = new Date(now).toISOString();
    }
    tx.create(roundRef, archiveRound(room, transition.receipt, roomId, now));
    tx.update(ref, patch);
    return { outcome: 'confirm', matchId: roundRef.id, authority, liveState: patch.liveState };
  });
}

module.exports = { start, confirm };
