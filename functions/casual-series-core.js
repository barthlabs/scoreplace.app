'use strict';

const { canonical } = require('./operation-receipt-core');

function requireCondition(condition, code, message) {
  if (condition) return;
  const error = new Error(message);
  error.code = code;
  throw error;
}

function sameValue(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function readRoster(players) {
  requireCondition(Array.isArray(players) && players.length === 4, 'failed-precondition',
    'A série precisa de quatro vagas.');
  const roster = players.map(player => {
    requireCondition(player && Number.isSafeInteger(player.slot) && player.slot >= 0 &&
      (player.team === 1 || player.team === 2) &&
      (player.uid == null || (typeof player.uid === 'string' && player.uid.trim() === player.uid && player.uid)),
    'failed-precondition', 'Escalação inválida para a série.');
    return { slot: player.slot, team: player.team, uid: player.uid || null };
  });
  const registered = roster.filter(player => player.uid).map(player => player.uid);
  requireCondition(new Set(roster.map(player => player.slot)).size === 4 &&
    new Set(registered).size === registered.length && roster.filter(player => player.team === 1).length === 2,
  'failed-precondition', 'A série exige vagas distintas e duas duplas completas.');
  return roster;
}

function checkParticipant(roster, uid) {
  requireCondition(typeof uid === 'string' && !!uid && roster.some(player => player.uid === uid),
    'permission-denied', 'Somente quem joga na série pode confirmar a rodada.');
}

function openSeries(room, uid, seriesId) {
  const roster = readRoster(room.players);
  checkParticipant(roster, uid);
  requireCondition(room.createdBy === uid, 'permission-denied', 'Somente quem criou a sala abre a série.');
  requireCondition(room.result == null, 'failed-precondition', 'Esta sala já tem resultado.');
  const current = room.casualSeriesAuthority;
  if (current && !current.finished) {
    requireCondition(sameValue(current.roster, roster), 'failed-precondition', 'A escalação da série mudou.');
    return current;
  }

  const seats = roster.filter(player => player.team === 1)
    .concat(roster.filter(player => player.team === 2)).map(player => player.slot);
  const [a, b, c, d] = seats;
  return {
    id: seriesId,
    round: 0,
    finished: false,
    roster,
    playerUids: roster.filter(player => player.uid).map(player => player.uid),
    order: seats,
    pairings: [{ order: [a, b, c, d] }, { order: [a, c, b, d] }, { order: [a, d, b, c] }],
    wins: seats.map(() => 0)
  };
}

function readScore(score) {
  requireCondition(score && [0, 1, 2].includes(score.winner) &&
    [score.currentGameP1, score.currentGameP2].every(points => Number.isSafeInteger(points) && points >= 0) &&
    Array.isArray(score.sets) && score.sets.length <= 25,
  'invalid-argument', 'Placar final inválido.');
  return {
    winner: score.winner,
    p1: score.currentGameP1,
    p2: score.currentGameP2,
    sets: score.sets.map(set => {
      requireCondition(set && [set.gamesP1, set.gamesP2].every(games => Number.isSafeInteger(games) && games >= 0),
        'invalid-argument', 'Set inválido na rodada.');
      const tiebreak = set.tiebreak ?? null;
      requireCondition(tiebreak === null || (Number.isSafeInteger(tiebreak.p1) && tiebreak.p1 >= 0 &&
        Number.isSafeInteger(tiebreak.p2) && tiebreak.p2 >= 0), 'invalid-argument', 'Tie-break inválido na rodada.');
      return {
        gamesP1: set.gamesP1,
        gamesP2: set.gamesP2,
        tiebreak: tiebreak === null ? null : { p1: tiebreak.p1, p2: tiebreak.p2 }
      };
    })
  };
}

function readIntent(input) {
  requireCondition(input && typeof input.seriesId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(input.seriesId) &&
    Number.isSafeInteger(input.round) && input.round >= 0 && input.round < 3 &&
    Array.isArray(input.order) && input.order.length === 4 &&
    input.order.every(slot => Number.isSafeInteger(slot) && slot >= 0) && new Set(input.order).size === 4,
  'invalid-argument', 'Identidade da rodada inválida.');
  return { seriesId: input.seriesId, round: input.round, order: input.order.slice(), score: readScore(input.score) };
}

function decideConfirmation({ room, stored, uid, intent }) {
  if (stored) {
    checkParticipant(stored.roster, uid);
    return { outcome: sameValue(stored.intent, intent) ? 'replayed' : 'conflict' };
  }
  const roster = readRoster(room.players);
  checkParticipant(roster, uid);
  requireCondition(Array.isArray(room.playerUids) && room.playerUids.includes(uid),
    'permission-denied', 'Volte à sala antes de confirmar a rodada.');
  const current = room.casualSeriesAuthority;
  requireCondition(current && current.id === intent.seriesId && !current.finished && current.round === intent.round,
    'failed-precondition', 'A sala já mudou de rodada.');
  requireCondition(sameValue(roster, current.roster), 'failed-precondition', 'A escalação da série mudou.');
  const live = room.liveState;
  requireCondition(room.status === 'active' && live && live.isFinished === true && live.casualSeriesId === current.id &&
    live.casualSeriesRound === current.round, 'failed-precondition', 'O placar final ainda não chegou à sala.');
  requireCondition(sameValue(current.order, intent.order) && Array.isArray(live.casualSeatOrder) &&
    sameValue(live.casualSeatOrder, intent.order), 'failed-precondition', 'As duplas da sala mudaram.');
  if (!sameValue(readScore(live), intent.score)) return { outcome: 'score-changed' };

  const winningSlots = intent.score.winner === 0 ? [] :
    current.order.slice((intent.score.winner - 1) * 2, intent.score.winner * 2);
  // O acumulado segue a ordem inicial das vagas. A dupla vencedora segue a ordem da rodada.
  const wins = current.wins.map((count, index) => count + Number(winningSlots.includes(current.pairings[0].order[index])));
  const round = current.round + 1;
  const finished = round === 3;
  return {
    outcome: 'confirm',
    authority: { ...current, round, finished, wins, order: finished ? current.order : current.pairings[round].order },
    receipt: { intent, roster }
  };
}

module.exports = { openSeries, readIntent, decideConfirmation };
