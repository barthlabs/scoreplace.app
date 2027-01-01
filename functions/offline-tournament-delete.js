'use strict';

const { timingSafeEqual } = require('node:crypto');
const session = require('./tournament-contingency-session');
const { UUID_V4_RE } = require('./operation-receipt-core');

function refuse(HttpsError, reason, message) {
  throw new HttpsError('failed-precondition', message, {reason});
}

function hasPlayed(value) {
  if (Array.isArray(value)) return value.some(hasPlayed);
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const scoredSets = Array.isArray(value.sets) && value.sets.some(set=>
    Number(set?.s1 ?? set?.p1 ?? set?.scoreP1) > 0 || Number(set?.s2 ?? set?.p2 ?? set?.scoreP2) > 0);
  if (!value.isBye && !value.isSitOut && (value.courtCalledAt || value.startedAt || value.resultAt ||
      value.winner || value.wo || value.pendingResult || Number(value.scoreP1) > 0 || Number(value.scoreP2) > 0 ||
      Number(value.tbP1) > 0 || Number(value.tbP2) > 0 || scoredSets)) return true;
  return Object.values(value).some(hasPlayed);
}

async function deleteReserved(tx, db, ref, tournament, uid, permit, HttpsError) {
  if (!permit || !UUID_V4_RE.test(permit.sessionId || '') || !UUID_V4_RE.test(permit.deviceId || '') ||
      !Number.isSafeInteger(permit.cursor) || permit.cursor < 0) {
    refuse(HttpsError,'delete-offline-reservation','Confirme a reserva deste aparelho.');
  }
  const archive = db.collection('offlineTournamentArchives').doc(permit.sessionId.toLowerCase());
  const proofHash = session.secretDigest(permit.sessionProof,HttpsError);
  if (!tournament) {
    const prior = (await tx.get(archive)).data();
    if (prior?.reason === 'deleted-before-start' && prior.tournamentId === ref.id && prior.ownerUid === uid &&
        prior.deviceId === permit.deviceId.toLowerCase() && prior.cursor === permit.cursor &&
        /^[a-f0-9]{64}$/.test(prior.proofHash || '') &&
        timingSafeEqual(Buffer.from(prior.proofHash,'hex'),Buffer.from(proofHash,'hex'))) return;
    refuse(HttpsError,'delete-offline-reservation','Confirme a reserva deste aparelho.');
  }

  await session.authorizeOnlineMutation(tx,db,ref,tournament,uid,permit,HttpsError);
  if (tournament.tournamentStarted || ['started','in_progress','finished'].includes(tournament.status)) {
    refuse(HttpsError,'delete-offline-started','O torneio já teve atividade de jogo.');
  }
  const [matches, groups, registrations] = await Promise.all([
    tx.get(ref.collection('matches')), tx.get(ref.collection('grupos')), tx.get(ref.collection('registrations'))
  ]);
  const expectedMatches = tournament._nPartes?.matches;
  const expectedGroups = tournament._nPartes?.grupos ?? tournament._nGrupos;
  if ((expectedMatches != null && expectedMatches !== matches.size) ||
      (expectedGroups != null && expectedGroups !== groups.size)) {
    refuse(HttpsError,'delete-offline-reservation','Atualize a chave antes de confirmar a exclusão.');
  }
  const inline = [tournament.matches,tournament.groups,tournament.rounds,tournament.monarchGroups,
    tournament.phaseRounds,tournament.rodadas,tournament.bracket,tournament.thirdPlaceMatch];
  if (inline.some(hasPlayed) || matches.docs.some(doc=>hasPlayed(doc.data())) || groups.docs.some(doc=>hasPlayed(doc.data()))) {
    refuse(HttpsError,'delete-offline-started','O torneio já teve atividade de jogo.');
  }

  const quote = tournament.billingQuote, settlement = tournament.billingSettlement;
  if (Number(quote?.totalCents) > 0 || quote?.cardAttemptId || Number(settlement?.amountCents) > 0 ||
      settlement?.state === 'reversed' || tournament.billingPixReport?.state === 'reported' ||
      registrations.docs.some(doc=>{
        const item = doc.data();
        return !!(item.proofPath || item.paymentMethod || Number(item.paymentDueCents) > 0 ||
          (item.paymentState && item.paymentState !== 'pending'));
      })) {
    refuse(HttpsError,'delete-offline-billing','Regularize os pagamentos antes de apagar este torneio.');
  }

  tx.create(archive,{schema:1,reason:'deleted-before-start',sessionId:permit.sessionId.toLowerCase(),
    tournamentId:ref.id,ownerUid:uid,deviceId:permit.deviceId.toLowerCase(),cursor:permit.cursor,proofHash,at:new Date()});
  tx.delete(session.lockRef(db,ref.id));
  tx.delete(db.collection('offlineOrganizerLocks').doc(uid));
  tx.delete(ref);
}

module.exports = {deleteReserved};
