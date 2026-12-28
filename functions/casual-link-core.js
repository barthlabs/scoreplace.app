'use strict';

const { hasRepeatedPlayerUid } = require('./casual-stats-core');

function requireLink(condition, code, message) {
  if (condition) return;
  throw Object.assign(new Error(message), { code });
}

function rosterOf(match) {
  requireLink(match && match.status === 'finished' && !match.casualSeriesAuthority &&
    match.result && [0, 1, 2].includes(match.result.winner),
  'failed-precondition', 'A partida ainda não tem um resultado disponível para vínculo.');
  const players = match.players;
  requireLink(Array.isArray(players) && (players.length === 2 || players.length === 4) &&
    Array.from(players).every(player => player && (player.team === 1 || player.team === 2)) &&
    players.filter(player => player.team === 1).length === players.length / 2 &&
    !hasRepeatedPlayerUid(players), 'failed-precondition', 'A escalação precisa ser conferida.');
  const legacy = players.every(player => player.slot == null);
  const stable = players.every(player => Number.isSafeInteger(player.slot) && player.slot >= 0) &&
    new Set(players.map(player => player.slot)).size === players.length;
  requireLink(legacy || stable, 'failed-precondition', 'As vagas desta partida precisam ser conferidas.');
  return { players, kind: stable ? 'slot' : 'position' };
}

function guestName(player) {
  return String(player?.name || player?.displayName || '').trim();
}

function guestAt(roster, key, expectedName) {
  const { players, kind } = roster;
  const index = kind === 'slot' ? players.findIndex(player => player.slot === key) : key;
  const player = players[index];
  const name = guestName(player);
  requireLink(player && name && name === expectedName &&
    (kind === 'slot' || players.filter(item => guestName(item) === name).length === 1),
  'failed-precondition', 'A vaga mudou. Envie uma nova sugestão.');
  return { index, player, name };
}

function recipientAlreadyHere(match, players, uid) {
  return players.some(player => player.uid === uid) ||
    (Array.isArray(match.slotLinkedUid) && match.slotLinkedUid.includes(uid));
}

function proposeLink(match, { uid, targetUid, slot, expectedGuest, id, now }) {
  requireLink(typeof uid === 'string' && !!uid && typeof targetUid === 'string' && !!targetUid &&
    Number.isSafeInteger(slot) && slot >= 0 && typeof expectedGuest === 'string',
  'invalid-argument', 'A vaga ou o destinatário é inválido.');
  const roster = rosterOf(match);
  requireLink(roster.players.some(player => player.uid === uid), 'permission-denied',
    'Somente quem jogou pode sugerir um vínculo.');
  const { player, name } = guestAt(roster, slot, expectedGuest.trim());
  if (player.uid === targetUid) return { outcome: 'already-linked' };
  requireLink(!player.uid && !recipientAlreadyHere(match, roster.players, targetUid),
    'failed-precondition', 'Esta conta já ocupa uma vaga ou a vaga está ocupada.');
  const pending = Array.isArray(match.pendingLinkRequests) ? match.pendingLinkRequests : [];
  const existing = pending.find(request => request && request.slotKind === roster.kind &&
    request.slotIndex === slot && request.guestName === name && request.team === player.team);
  if (existing) {
    requireLink(existing.suggestedUid === targetUid, 'failed-precondition', 'Já existe uma sugestão para a vaga.');
    return { outcome: 'pending', id: existing.id };
  }
  const request = {
    id, slotIndex: slot, slotKind: roster.kind, guestName: name, team: player.team,
    suggestedUid: targetUid, suggestedBy: uid, suggestedAt: now
  };
  return { outcome: 'proposed', request, patch: { pendingLinkRequests: pending.concat(request) } };
}

function selectRequest(pending, { uid, requestId, legacySlotIndex, legacyGuest, legacyFromUid, legacyCreatedAt }) {
  const matches = pending.map((request, index) => ({ request, index })).filter(({ request }) => {
    if (!request || request.suggestedUid !== uid) return false;
    if (requestId) return request.id === requestId;
    return !request.id && request.slotIndex === legacySlotIndex &&
      (!legacyGuest || request.guestName === legacyGuest) &&
      (!legacyFromUid || request.suggestedBy === legacyFromUid) &&
      (!legacyCreatedAt || Date.parse(request.suggestedAt) <= Date.parse(legacyCreatedAt));
  });
  requireLink(matches.length === 1, 'failed-precondition', 'A sugestão expirou ou precisa ser reenviada.');
  return matches[0];
}

function decideLink(match, intent) {
  const { uid, requestId, legacySlotIndex, action, profile, now, receipt } = intent;
  requireLink(typeof uid === 'string' && !!uid && (action === 'accept' || action === 'reject') &&
    (typeof requestId === 'string' && requestId.length > 0 ||
      !requestId && Number.isSafeInteger(legacySlotIndex) && legacySlotIndex >= 0),
  'invalid-argument', 'A decisão de vínculo é inválida.');
  if (receipt) {
    requireLink(receipt.uid === uid, 'permission-denied', 'A sugestão pertence a outra conta.');
    return { outcome: receipt.outcome, replayed: true };
  }
  requireLink(match && match.status === 'finished' && !match.casualSeriesAuthority && match.result,
    'failed-precondition', 'A partida ainda não tem um resultado disponível para vínculo.');
  const pending = Array.isArray(match.pendingLinkRequests) ? match.pendingLinkRequests : [];
  const { request, index } = selectRequest(pending, intent);
  const trusted = intent.trustedRequest;
  if (trusted) {
    const keys = ['id', 'slotIndex', 'slotKind', 'guestName', 'team', 'suggestedUid', 'suggestedBy', 'suggestedAt'];
    requireLink(keys.every(key => trusted[key] === request[key]), 'failed-precondition',
      'A sugestão mudou. Envie uma nova sugestão.');
  }
  const patch = { pendingLinkRequests: pending.filter((_, position) => position !== index) };
  if (action === 'reject') return { outcome: 'rejected', request, patch };

  const roster = rosterOf(match);
  requireLink(roster.players.some(player => player.uid === request.suggestedBy), 'permission-denied',
    'A sugestão não pertence a um participante desta partida.');
  if (request.slotKind) {
    requireLink(request.slotKind === roster.kind, 'failed-precondition', 'As vagas mudaram. Envie uma nova sugestão.');
  } else {
    const physical = roster.players[request.slotIndex];
    requireLink(physical && (roster.kind === 'position' || physical.slot === request.slotIndex) &&
      roster.players.filter(player => guestName(player) === request.guestName).length === 1,
    'failed-precondition', 'A sugestão antiga não identifica a vaga. Envie uma nova sugestão.');
  }
  const slot = guestAt(roster, request.slotIndex, request.guestName);
  requireLink(request.team == null || slot.player.team === request.team,
    'failed-precondition', 'A vaga mudou de time. Envie uma nova sugestão.');
  if (slot.player.uid === uid) return { outcome: 'already-linked', request, patch };
  requireLink(!slot.player.uid && !recipientAlreadyHere(match, roster.players, uid),
    'failed-precondition', 'Esta conta já ocupa uma vaga ou a vaga está ocupada.');

  const displayName = profile?.displayName || slot.name;
  const photoURL = profile?.photoURL || null;
  patch.players = roster.players.map((player, position) => position === slot.index ?
    { ...player, uid, displayName, photoURL, linkedViaConfirmation: true, linkedAt: now } : player);
  patch.playerUids = patch.players.filter(player => player.uid).map(player => player.uid);
  const participants = Array.isArray(match.participants) ? match.participants : [];
  if (!participants.some(person => person?.uid === uid)) {
    patch.participants = participants.concat({ uid, displayName, photoURL, joinedAt: now, linkedViaConfirmation: true });
  }
  return { outcome: 'accepted', request, patch };
}

module.exports = { proposeLink, decideLink };
