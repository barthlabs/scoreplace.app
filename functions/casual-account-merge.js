'use strict';

const { isDeepStrictEqual } = require('node:util');
const { hasRepeatedPlayerUid } = require('./casual-stats-core');
const { remapExactUid } = require('./uid-sweep');
const { fatiar } = require('./desfazer-fusao-core');

function conflict(message) {
  return Object.assign(new Error(message), { code: 'failed-precondition' });
}

const SOCIAL_PROJECTION_FIELDS = new Set([
  '_socialProjetadoEm', 'friends', 'friendRequestsSent', 'friendRequestsReceived', 'friendRequestsSentAt'
]);

function isSocialProjectionOnly(profile) {
  return Boolean(profile?._socialProjetadoEm &&
    Object.keys(profile).every(field => SOCIAL_PROJECTION_FIELDS.has(field)));
}

function verifySlots(players, links, from, to) {
  if (hasRepeatedPlayerUid(players)) {
    throw conflict('Uma partida casual já tem uma conta em duas vagas. Confira a escalação antes de mesclar.');
  }

  const previous = players.find(player => player?.uid === from);
  const survivor = players.find(player => player?.uid === to);
  if (previous && survivor) {
    const sidesKnown = [1, 2].includes(previous.team) && [1, 2].includes(survivor.team);
    const where = sidesKnown ? previous.team === survivor.team ? 'na mesma dupla' : 'em lados opostos' : 'em duas vagas';
    throw conflict('As contas ocupam vagas ' + where + ' em uma partida casual. Confira a escalação antes de mesclar.');
  }

  const occupied = new Set();
  links.forEach((uid, slot) => {
    if (uid === from || uid === to) occupied.add(slot);
  });
  const player = previous || survivor;
  if (occupied.size > 1 || (occupied.size === 1 && player && !occupied.has(player.slot))) {
    throw conflict('Os vínculos de uma partida casual apontam para vagas diferentes. Confira a escalação antes de mesclar.');
  }
}

function participantUid(participant) {
  return participant?.uid || participant?.userId;
}

function uidInList(list, uid) {
  return Array.isArray(list) && list.includes(uid);
}

function uidInRoster(roster, uid) {
  return Array.isArray(roster) && roster.some(player => player?.uid === uid);
}

function planMatch(match, from, to, roomsById) {
  const players = Array.isArray(match.players) ? match.players : [];
  const links = Array.isArray(match.slotLinkedUid) ? match.slotLinkedUid : [];
  const participants = Array.isArray(match.participants) ? match.participants : [];
  const authority = match.casualSeriesAuthority;
  const receipt = match.casualSeriesReceipt;
  const closePending = match.closePending;
  const genders = match.participantGenders;
  const hasPlayers = uidInRoster(players, from);
  const hasLinks = links.includes(from);
  const hasParticipants = participants.some(person => person?.uid === from || person?.userId === from);
  const hasPlayerUids = uidInList(match.playerUids, from);
  const hasReady = uidInList(match.readyPlayers, from);
  const hasGender = genders && typeof genders === 'object' && Object.hasOwn(genders, from);
  const hasCloseOwner = closePending?.by === from;
  const hasCloseConfirmations = uidInList(closePending?.confirmedBy, from);
  const hasAuthorityRoster = uidInRoster(authority?.roster, from);
  const hasAuthorityUids = uidInList(authority?.playerUids, from);
  const hasReceiptRoster = uidInRoster(receipt?.roster, from);

  const roomReferencesFrom = hasPlayers || hasLinks || hasParticipants || hasPlayerUids ||
    hasReady || hasGender || hasCloseOwner || hasCloseConfirmations ||
    hasAuthorityRoster || hasAuthorityUids || match.createdBy === from || match.creatorUid === from;
  const roomId = match.reiRainhaSessionId;
  const receiptSeriesId = receipt?.intent?.seriesId;
  const receiptAuthority = typeof roomId === 'string' && roomId ? roomsById.get(roomId)?.casualSeriesAuthority : null;
  const receiptInOpenSeries = (hasReceiptRoster || roomReferencesFrom) &&
    typeof receiptSeriesId === 'string' && receiptSeriesId &&
    receiptAuthority?.id === receiptSeriesId && !receiptAuthority.finished;
  if ((roomReferencesFrom && authority && !authority.finished) || receiptInOpenSeries) {
    throw conflict('Encerre a série casual em andamento antes de mesclar as contas.');
  }

  const pending = Array.isArray(match.pendingLinkRequests) ? match.pendingLinkRequests : [];
  if (pending.some(request => request?.suggestedBy === from || request?.suggestedUid === from)) {
    throw conflict('Resolva os pedidos de vínculo da partida casual antes de mesclar as contas.');
  }

  const patch = {};
  const replaceUid = uid => remapExactUid(uid, from, to);
  const replaceUidList = list => [...new Set(list.map(replaceUid))];
  const replaceRoster = roster => roster.map(player => player?.uid === from ?
    { ...player, uid: replaceUid(player.uid) } : player);

  for (const field of ['createdBy', 'creatorUid']) {
    if (match[field] === from) patch[field] = replaceUid(match[field]);
  }
  if (hasPlayerUids) patch.playerUids = replaceUidList(match.playerUids);
  if (hasParticipants) {
    const alreadyPresent = participants.some(participant => participantUid(participant) === to);
    patch.participants = participants.flatMap(participant => {
      if (participantUid(participant) === from && alreadyPresent) return [];
      if (participant?.uid !== from && participant?.userId !== from) return [participant];
      const updated = { ...participant };
      for (const key of ['uid', 'userId']) {
        if (updated[key] === from) updated[key] = replaceUid(updated[key]);
      }
      return [updated];
    });
  }

  if (hasPlayers || hasLinks) verifySlots(players, links, from, to);
  if (hasPlayers) patch.players = replaceRoster(players);
  if (hasLinks) patch.slotLinkedUid = links.map(replaceUid);
  if (hasReady) patch.readyPlayers = replaceUidList(match.readyPlayers);

  if (hasGender) {
    const knownGender = value => typeof value === 'string' && value.trim() !== '';
    const inheritedGender = !knownGender(genders[to]) && knownGender(genders[from]) ? { [to]: genders[from] } : {};
    patch.participantGenders = { ...genders, ...inheritedGender };
    delete patch.participantGenders[from];
  }
  if (hasCloseOwner || hasCloseConfirmations) {
    patch.closePending = { ...closePending };
    if (hasCloseOwner) patch.closePending.by = to;
    if (hasCloseConfirmations) patch.closePending.confirmedBy = replaceUidList(closePending.confirmedBy);
  }
  if (hasAuthorityRoster || hasAuthorityUids) {
    if (hasAuthorityRoster) verifySlots(authority.roster, [], from, to);
    patch.casualSeriesAuthority = { ...authority };
    if (hasAuthorityRoster) patch.casualSeriesAuthority.roster = replaceRoster(authority.roster);
    if (hasAuthorityUids) patch.casualSeriesAuthority.playerUids = replaceUidList(authority.playerUids);
  }
  if (hasReceiptRoster) {
    verifySlots(receipt.roster, [], from, to);
    patch.casualSeriesReceipt = { ...receipt, roster: replaceRoster(receipt.roster) };
  }
  return Object.keys(patch).length ? patch : null;
}

function isHistoryUndo(entry, survivor) {
  return entry?.kind === 'casualHistoryCreated' &&
    entry.col === 'users/' + survivor + '/matchHistory' &&
    typeof entry.id === 'string' && entry.id.startsWith('casual_') && !entry.id.includes('/') &&
    entry.written?.matchType === 'casual' && entry.written.matchId === entry.id;
}

async function undoCasualHistories(db, entries, survivor) {
  const created = entries.filter(entry => isHistoryUndo(entry, survivor));
  let removed = 0;
  for (let offset = 0; offset < created.length; offset += 200) {
    const chunk = created.slice(offset, offset + 200);
    const refs = chunk.map(entry => db.collection(entry.col).doc(entry.id));
    removed += await db.runTransaction(async tx => {
      const snapshots = await tx.getAll(...refs);
      let count = 0;
      snapshots.forEach((snapshot, index) => {
        if (!snapshot.exists || !isDeepStrictEqual(snapshot.data(), chunk[index].written)) return;
        tx.delete(snapshot.ref);
        count++;
      });
      return count;
    });
  }
  return removed;
}

async function readPendingUndo(tx, journal, from, to, reversible) {
  const ref = journal.doc(from);
  const [source, target, survivorMatches] = await Promise.all([
    tx.get(ref),
    tx.get(journal.doc(to)),
    tx.get(journal.where('casualPending.to', 'in', [from, to]))
  ]);
  for (const snapshot of [source, target, ...survivorMatches.docs]) {
    const pending = snapshot.get('casualPending');
    if (!pending) continue;
    if (!reversible || snapshot.id !== from || pending.from !== from || pending.to !== to) {
      throw conflict('Há uma fusão casual pendente. Retome a confirmação original por e-mail.');
    }
  }

  const steps = ref.collection('casualPendingSteps');
  const pending = source.get('casualPending');
  if (!pending) return { ref, steps, entries: [] };
  if (!Number.isSafeInteger(pending.count) || pending.count < 1) {
    throw conflict('O caderno das partidas casuais precisa de revisão antes da fusão.');
  }
  const refs = Array.from({ length: pending.count }, (_, i) => steps.doc('p' + i));
  const snapshots = await tx.getAll(...refs);
  return {
    ref, steps,
    entries: snapshots.flatMap(snapshot => {
      const rows = snapshot.get('itens');
      if (!Array.isArray(rows) || !rows.length || rows.some(row =>
        !isHistoryUndo(row, to) && (row?.col !== 'casualMatches' || typeof row.id !== 'string' ||
          !row.antes || typeof row.antes !== 'object'))) {
        throw conflict('O caderno das partidas casuais está incompleto. Confira a fusão.');
      }
      return rows;
    })
  };
}

function combineUndo(previous, changes) {
  const records = new Map(previous.map(undo => [undo.col + '/' + undo.id, undo]));
  for (const { undo } of changes) {
    const path = undo.col + '/' + undo.id;
    const earlier = records.get(path);
    records.set(path, earlier ? { ...undo, antes: { ...undo.antes, ...earlier.antes } } : undo);
  }
  return [...records.values()];
}

async function migrateCasualMatches(db, from, to, {
  dryRun = false, reversible = false, phoneMerge = false, phoneMergedAt
} = {}) {
  if (!from || !to || from === to) return [];
  const phoneOperation = phoneMerge || phoneMergedAt !== undefined;
  if (reversible && phoneOperation) {
    throw new TypeError('A fusão por telefone não pode gravar um caderno de reversão.');
  }
  const collection = db.collection('casualMatches');
  const journal = db.collection('mergeUndo');
  return db.runTransaction(async tx => {
    let absorbedProfile;
    if (phoneMergedAt !== undefined) {
      const users = db.collection('users');
      const profiles = await tx.getAll(users.doc(from), users.doc(to));
      if (profiles.some(doc => !doc.exists || doc.get('mergedInto') || doc.get('deleted') === true) ||
          isSocialProjectionOnly(profiles[0].data())) {
        throw conflict('Os perfis mudaram durante a fusão. Confira as duas contas.');
      }
      absorbedProfile = profiles[0].ref;
    }
    const undoState = await readPendingUndo(tx, journal, from, to, reversible);
    const snapshot = await tx.get(collection);
    const roomsById = new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
    const changes = [];
    for (const doc of snapshot.docs) {
      const match = roomsById.get(doc.id);
      const patch = planMatch(match, from, to, roomsById);
      if (!patch) continue;
      const before = Object.fromEntries(Object.keys(patch).map(field => [field, match[field]]));
      changes.push({ ref: doc.ref, patch, undo: { col: 'casualMatches', id: doc.id, antes: before } });
    }
    if (!reversible && phoneOperation && changes.length > 499) {
      throw Object.assign(new Error('Partidas casuais acima da capacidade da fusão.'), {
        code: 'resource-exhausted'
      });
    }
    const records = combineUndo(undoState.entries, changes);
    if (!dryRun) {
      for (const change of changes) tx.update(change.ref, change.patch);
      if (absorbedProfile) tx.update(absorbedProfile, { mergedInto: to, mergedAt: phoneMergedAt });
      if (reversible && changes.length) {
        const chunks = fatiar(records, 250000);
        // Reusa as mesmas fatias por conta absorvida. Só os índices do ponteiro ativo são lidos.
        chunks.forEach((itens, i) => tx.set(undoState.steps.doc('p' + i), { itens }));
        tx.set(undoState.ref, { casualPending: { from, to, count: chunks.length } }, { merge: true });
      }
    }
    return records;
  }, dryRun ? { readOnly: true } : undefined);
}

module.exports = { isSocialProjectionOnly, migrateCasualMatches, undoCasualHistories };
