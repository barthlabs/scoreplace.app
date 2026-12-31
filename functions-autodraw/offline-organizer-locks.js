'use strict';

async function readOrganizerLocks(tx, db, uids) {
  const refs = [...new Set(uids)].map(uid => db.collection('offlineOrganizerLocks').doc(uid));
  const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
  return snapshots.filter(snapshot => snapshot.exists).map(snapshot => snapshot.data());
}

function assertOrganizerCanOperate(locks, tournamentId, HttpsError) {
  if (locks.some(lock => lock.tournamentId !== tournamentId)) {
    throw new HttpsError('failed-precondition',
      'Há um torneio protegido pelo Modo Quadra. Sincronize-o antes de iniciar outro.');
  }
}

module.exports = { readOrganizerLocks, assertOrganizerCanOperate };
