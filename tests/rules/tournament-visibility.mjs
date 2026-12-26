import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';

const [host, port] = String(process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
const env = await initializeTestEnvironment({
  projectId: 'demo-scoreplace',
  firestore: { rules: readFileSync('firestore.rules', 'utf8'), host, port: Number(port) }
});
const org = 'uid_org', cohost = 'uid_cohost', member = 'uid_member', stranger = 'uid_stranger';
const referee = 'uid_referee', invited = 'uid_invited', removed = 'uid_removed';
const get = (uid, path) => getDoc(doc(uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore(), path));
const succeeds = async (uid, path) => {
  try { await assertSucceeds(get(uid, path)); }
  catch (error) { throw new Error('Leitura deveria passar: ' + path + ' para ' + uid, { cause: error }); }
};
const fails = async (uid, path) => {
  try { await assertFails(get(uid, path)); }
  catch (error) { throw new Error('Leitura deveria falhar: ' + path + ' para ' + uid, { cause: error }); }
};
try {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const [id, mode] of [['hidden', 'organizerOnly'], ['members', 'membersOnly'], ['public', 'isPublic']]) {
      const base = { id, name: id, creatorUid: org, adminUids: [org, cohost], memberUids: mode === 'organizerOnly' ? [org, cohost] : [org, member], refereeUids: mode === 'isPublic' ? [] : [referee, removed], isPublic: mode === 'isPublic', organizerOnly: mode === 'organizerOnly', membersOnly: mode === 'membersOnly' };
      await setDoc(doc(db, 'tournaments', id), base);
      await setDoc(doc(db, 'tournaments_summary', id), { ...base,
        memberUids: mode === 'organizerOnly' ? [org] : base.memberUids });
      await setDoc(doc(db, 'tournaments', id, 'inscritos', 'p1'), { name: 'Atleta' });
      await setDoc(doc(db, 'tournaments', id, 'history', 'h1'), { message: 'Registro' });
      await setDoc(doc(db, 'tournaments', id, 'courtState', 'main'), { released: { m1: '2026-10-22T18:00:00Z' } });
      await setDoc(doc(db, 'tournaments', id, 'courtReleases', 'm1'), { matchId: 'm1' });
      await setDoc(doc(db, 'tournaments', id, 'results', 'm1'), { playerUids: mode === 'organizerOnly' ? [] : [member] });
      await setDoc(doc(db, 'tournaments', id, 'matches', 'm1'), { _chave: 'm1', _loc: {}, jogo: { id: 'm1', scoreP1: 6 } });
      await setDoc(doc(db, 'tournaments', id, 'resultVisibilityFence', 'state'), { revision: 1 });
      await setDoc(doc(db, 'tournaments', id, 'finalReports', 'current'), { version: 1 });
    }
    await setDoc(doc(db, 'tournaments', 'legacy_creator'), { creatorUid: 'uid_legacy_creator', memberUids: [org], isPublic: false, organizerOnly: true });
    await setDoc(doc(db, 'tournaments_summary', 'legacy_creator'), { creatorUid: 'uid_legacy_creator', memberUids: [org], isPublic: false, organizerOnly: true });
    await setDoc(doc(db, 'tournaments', 'private'), { creatorUid: org, isPublic: false, organizerOnly: false, membersOnly: false });
    for (const col of ['results', 'matches']) await setDoc(doc(db, 'tournaments', 'private', col, 'm1'), { id: 'm1' });
  });
  // O cliente antigo pode tentar alterar a visibilidade diretamente. A Rule
  // precisa negar o commit inteiro, inclusive quando ele mistura outra edição.
  const orgDb = env.authenticatedContext(org).firestore();
  for (const patch of [
    { organizerOnly: true, isPublic: false },
    { organizerOnly: true, isPublic: false, name: 'Nome junto' }
  ]) {
    const error = await assertFails(setDoc(doc(orgDb, 'tournaments', 'public'), patch, { merge: true }));
    if (error.code !== 'permission-denied') throw new Error('alteração direta deve falhar nas Rules');
  }
  const releaseError = await assertFails(setDoc(doc(orgDb, 'tournaments', 'hidden'),
    { organizerOnly: false, isPublic: true }, { merge: true }));
  if (releaseError.code !== 'permission-denied') throw new Error('liberação direta deve falhar nas Rules');
  await assertSucceeds(setDoc(doc(orgDb, 'tournaments', 'public'), { name: 'Nome permitido' }, { merge: true }));
  for (const actor of [null, org, member]) {
    const actorDb = actor ? env.authenticatedContext(actor).firestore() : env.unauthenticatedContext().firestore();
    const fence = doc(actorDb, 'tournaments', 'public', 'resultVisibilityFence', 'state');
    await assertFails(getDoc(fence));
    await assertFails(getDocs(collection(actorDb, 'tournaments', 'public', 'resultVisibilityFence')));
    await assertFails(setDoc(fence, { revision: 2 }, { merge: true }));
    await assertFails(deleteDoc(fence));
    const report = doc(actorDb, 'tournaments', 'public', 'finalReports', 'current');
    await assertFails(getDoc(report));
    await assertFails(setDoc(report, { version: 2 }));
  }
  await succeeds(removed, 'tournaments/hidden');
  await succeeds(removed, 'tournaments_summary/hidden');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const id of ['hidden', 'members']) {
      for (const col of ['tournaments', 'tournaments_summary']) {
        await setDoc(doc(db, col, id), { refereeUids: [referee] }, { merge: true });
      }
    }
  });
  for (const path of ['tournaments/hidden', 'tournaments_summary/hidden', 'tournaments/hidden/inscritos/p1', 'tournaments/hidden/history/h1', 'tournaments/hidden/courtState/main', 'tournaments/hidden/courtReleases/m1']) {
    await succeeds(org, path);
    await succeeds(cohost, path); // adminUid ativo, mesmo fora de memberUids do torneio
    await succeeds(referee, path);
    await fails(invited, path);
    await fails(removed, path);
    await fails(member, path);
    await fails(stranger, path);
    await fails(null, path);
  }
  // Somente matches físicos seguem a visibilidade da raiz.
  for (const col of ['matches']) {
    const hidden = 'tournaments/hidden/' + col + '/m1';
    for (const uid of [org, cohost, referee]) await succeeds(uid, hidden);
    for (const uid of [null, member, stranger]) await fails(uid, hidden);
    await succeeds(null, 'tournaments/public/' + col + '/m1');
    await fails(null, 'tournaments/private/' + col + '/m1');
    await succeeds(stranger, 'tournaments/private/' + col + '/m1');
    await succeeds(member, 'tournaments/members/' + col + '/m1');
    await fails(stranger, 'tournaments/members/' + col + '/m1');
    await fails(null, 'tournaments/members/' + col + '/m1');
  }
  for (const uid of [null, org, cohost, referee, member, stranger]) {
    await fails(uid, 'tournaments/hidden/results/m1');
    await fails(uid, 'tournaments/public/results/m1');
  }
  for (const path of ['tournaments/members', 'tournaments_summary/members', 'tournaments/members/inscritos/p1', 'tournaments/members/courtState/main', 'tournaments/members/courtReleases/m1']) {
    await succeeds(org, path);
    await succeeds(cohost, path);
    await succeeds(member, path);
    await succeeds(referee, path);
    await fails(stranger, path);
    await fails(null, path);
  }
  await assertSucceeds(get(null, 'tournaments/public'));
  await assertSucceeds(get(null, 'tournaments_summary/public'));
  await assertSucceeds(get(null, 'tournaments/public/courtState/main'));
  await assertSucceeds(get(null, 'tournaments/public/courtReleases/m1'));
  await assertFails(setDoc(doc(env.authenticatedContext(org).firestore(), 'tournaments', 'public', 'courtState', 'main'), { released: {} }));
  await assertFails(setDoc(doc(env.authenticatedContext(org).firestore(), 'tournaments', 'public', 'courtReleases', 'm1'), { matchId: 'forged' }));
  await assertFails(setDoc(doc(env.authenticatedContext(referee).firestore(), 'tournaments', 'hidden', 'courtState', 'main'), { released: {} }));
  const list = (uid, col, field, value) => getDocs(query(
    collection(uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore(), col),
    where(field, field === 'memberUids' || field === 'refereeUids' ? 'array-contains' : '==', value)
  ));
  for (const col of ['tournaments', 'tournaments_summary']) {
    const checkList = async (label, promise) => {
      try { return await assertSucceeds(promise); }
      catch (error) { throw new Error(col + ': consulta recusada: ' + label, { cause: error }); }
    };
    const memberList = await checkList('inscrito', list(member, col, 'memberUids', member));
    if (memberList.docs.some(d => d.id === 'hidden')) throw new Error(col + ': modo oculto vazou na lista do inscrito');
    const orgList = await checkList('organizador', list(org, col, 'memberUids', org));
    if (!orgList.docs.some(d => d.id === 'hidden')) throw new Error(col + ': organizador não recebeu o torneio oculto');
    const refereeList = await checkList('árbitro confirmado', list(referee, col, 'refereeUids', referee));
    if (!refereeList.docs.some(d => d.id === 'hidden') || !refereeList.docs.some(d => d.id === 'members')) throw new Error(col + ': escala de arbitragem incorreta');
    const invitedList = await checkList('árbitro convidado', list(invited, col, 'refereeUids', invited));
    const removedList = await checkList('árbitro removido', list(removed, col, 'refereeUids', removed));
    if (!invitedList.empty || !removedList.empty) throw new Error(col + ': convite ou remoção concedeu leitura');
    const publicList = await checkList('público', list(null, col, 'isPublic', true));
    if (!publicList.docs.some(d => d.id === 'public')) throw new Error(col + ': torneio geral ausente');
    // Mesmo formato das consultas de loadAllTournaments/loadOpenTournaments.
    const discovered = await checkList('descoberta autenticada', list(stranger, col, 'isPublic', true));
    if (discovered.docs.some(d => d.id === 'hidden')) throw new Error(col + ': descoberta expôs torneio oculto');
    await assertFails(list(stranger, col, 'isPublic', false));
    await assertFails(list(stranger, col, 'creatorUid', org));
    // creatorUid não prova acesso na consulta: o modo Teste pode ocultar o
    // torneio até do criador que não é desenvolvedor.
    await assertFails(list('uid_legacy_creator', col, 'creatorUid', 'uid_legacy_creator'));
  }
  // Mesmo formato da contagem de privados em todos-torneios: só os vinculados.
  const ownPrivate = await assertSucceeds(list(member, 'tournaments_summary', 'memberUids', member));
  if (ownPrivate.docs.filter(d => d.data().isPublic === false).map(d => d.id).join(',') !== 'members') {
    throw new Error('contagem de privados do inscrito não deve incluir torneio oculto');
  }
  // O índice antigo está fechado também para consulta collection group.
  const memberDb = env.authenticatedContext(member).firestore();
  await assertFails(getDocs(query(collectionGroup(memberDb, 'results'), where('playerUids', 'array-contains', member))));
  console.log('✅ visibilidade do torneio: geral, inscritos e organizadores');
} finally {
  await env.cleanup();
}
