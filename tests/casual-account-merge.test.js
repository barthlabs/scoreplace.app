'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { migrateCasualMatches, undoCasualHistories } = require('../functions/casual-account-merge');
const { decideConfirmation } = require('../functions/casual-series-core');

const from = 'conta-antiga', to = 'conta-atual';
const player = (uid, slot, team) => ({ uid, slot, team, name: 'Mesmo nome' });
const valid = {
  createdBy: from,
  status: 'finished',
  players: [player('terceira', 1, 2), player(from, 0, 1)],
  playerUids: [from, 'terceira', to],
  slotLinkedUid: [from, null],
  participants: [{ uid: from, name: 'Antes' }, { uid: to, name: 'Atual' }, { uid: 'terceira' }],
  result: { winner: 1, summary: '7 × 5' },
  finishedAt: '2026-12-10T12:03:00.000Z',
  casualSeriesReceipt: { roster: [{ uid: from }] }
};

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
deepFreeze(valid);

function fixture(entries, opts = {}) {
  const docs = new Map(entries);
  const observed = { reads: 0, updates: 0, attempts: 0 };
  const collection = {};
  const journal = new Map();
  const profiles = new Map([[from, { displayName: 'Conta antiga' }], [to, { displayName: 'Conta atual' }]]);
  const histories = new Map(opts.histories || []);
  const users = { doc: id => ({
    userId: id,
    collection: name => ({
      path: 'users/' + id + '/' + name,
      doc: matchId => ({ id: matchId, historyPath: id + '/' + matchId }),
      where: () => ({ historyOwner: id })
    })
  }) };
  const undo = {
    doc(id) {
      return { key: id, collection: name => ({
        doc: child => ({ key: id + '/' + name + '/' + child })
      }) };
    },
    where(field, operator, values) {
      assert.equal(field, 'casualPending.to');
      assert.equal(operator, 'in');
      return { values };
    }
  };
  const snapshot = key => ({
    id: key, exists: journal.has(key), get: field => journal.get(key)?.[field]
  });
  const db = {
    collection(name) {
      if (name === 'casualMatches') return collection;
      if (name === 'users') return users;
      assert.equal(name, 'mergeUndo');
      return undo;
    },
    async runTransaction(run, options) {
      observed.readOnly = !!options?.readOnly;
      for (;;) {
        observed.attempts++;
        const writes = new Map();
        const undoWrites = new Map();
        const historyWrites = new Map();
        const result = await run({
          async get(query) {
            if (query === collection) {
              observed.reads++;
              return { docs: Array.from(docs, ([id, match]) => ({ id, ref: id, data: () => match })) };
            }
            if (query.historyOwner) {
              const prefix = query.historyOwner + '/';
              return { docs: Array.from(histories.entries())
                .filter(([key]) => key.startsWith(prefix))
                .map(([key, record]) => ({ id: key.slice(prefix.length), data: () => record })) };
            }
            if (query.key) return snapshot(query.key);
            return { docs: Array.from(journal.keys())
              .filter(key => query.values.includes(journal.get(key)?.casualPending?.to))
              .map(snapshot) };
          },
          async getAll(...refs) {
            return refs.map(ref => ref.userId ? {
              ref, exists: profiles.has(ref.userId),
              get: field => profiles.get(ref.userId)?.[field],
              data: () => profiles.get(ref.userId)
            } : ref.historyPath ? {
              ref, exists: histories.has(ref.historyPath), data: () => histories.get(ref.historyPath)
            } : snapshot(ref.key));
          },
          update(id, patch) {
            assert.equal(observed.readOnly, false);
            observed.updates++;
            writes.set(id, patch);
          },
          set(ref, data, flags) {
            assert.equal(observed.readOnly, false);
            if (ref.historyPath) historyWrites.set(ref.historyPath, data);
            else undoWrites.set(ref.key, flags?.merge ? { ...journal.get(ref.key), ...data } : data);
          }
        });
        if (opts.concurrent && observed.attempts === 1) {
          docs.set('jogo', opts.concurrent);
          continue;
        }
        if (opts.failCommit) throw Object.assign(new Error('Falha do Firestore'), { code: 14 });
        if (opts.maxWrites !== undefined && writes.size + undoWrites.size + historyWrites.size > opts.maxWrites) {
          observed.commitWrites = writes.size + undoWrites.size + historyWrites.size;
          throw Object.assign(new Error('Limite do commit'), { code: 8 });
        }
        for (const [id, patch] of writes) {
          if (id.userId) profiles.set(id.userId, { ...profiles.get(id.userId), ...patch });
          else docs.set(id, { ...docs.get(id), ...patch });
        }
        for (const [key, data] of undoWrites) journal.set(key, data);
        for (const [key, data] of historyWrites) histories.set(key, data);
        return result;
      }
    }
  };
  return { db, docs, observed, journal, profiles, histories };
}

async function run() {
  const historyId = 'casual_colisao';
  const written = { matchType: 'casual', matchId: historyId, scoreSummary: '7 × 5' };
  const historyEntry = { kind: 'casualHistoryCreated', col: 'users/' + to + '/matchHistory', id: historyId, written };
  const mixed = fixture([[historyId, valid]]);
  mixed.journal.set(from, { casualPending: { from, to, count: 1 } });
  mixed.journal.set(from + '/casualPendingSteps/p0', { itens: [historyEntry] });
  const mixedRecords = await migrateCasualMatches(mixed.db, from, to, { reversible: true });
  assert.equal(mixedRecords.length, 2);
  assert.deepEqual(mixedRecords[0], historyEntry);
  assert.equal(mixedRecords[1].col, 'casualMatches');
  assert.equal(mixedRecords[1].id, historyId);
  const changedId = 'casual_editado';
  const changed = { ...historyEntry, id: changedId, written: { ...written, matchId: changedId } };
  const history = new Map([[historyId, written], [changedId, { ...changed.written, scoreSummary: '6 × 4' }]]);
  const historyDb = {
    collection(name) {
      assert.equal(name, historyEntry.col);
      return { doc: id => id };
    },
    runTransaction(run) {
      return run({
        getAll: async (...refs) => refs.map(ref => ({
          ref, exists: history.has(ref), data: () => history.get(ref)
        })),
        delete: ref => history.delete(ref)
      });
    }
  };
  assert.equal(await undoCasualHistories(historyDb, [mixedRecords[1], historyEntry, changed], to), 1);
  assert.equal(history.has(historyId), false);
  assert.equal(history.get(changedId).scoreSummary, '6 × 4');
  assert.equal(await undoCasualHistories(historyDb, [historyEntry, changed], to), 0);
  const large = Array.from({ length: 401 }, (_, index) => {
    const id = 'casual_lote_' + index;
    const entry = { ...historyEntry, id, written: { ...written, matchId: id } };
    history.set(id, entry.written);
    return entry;
  });
  assert.equal(await undoCasualHistories(historyDb, large, to), 401);
  assert.deepEqual([...history.keys()], [changedId]);

  const storedMatch = {
    ...valid, sport: 'Beach Tennis', players: [player(from, 0, 1), player('terceira', 1, 2)]
  };
  const projection = {
    id: 'casual_projecao', matchType: 'casual', matchId: 'casual_projecao',
    players: storedMatch.players, playerUids: [from, 'terceira'],
    scoreSummary: '3 × 4', finishedAt: '2026-12-08T01:00:00.000Z'
  };
  const originPath = from + '/casual_projecao', targetPath = to + '/casual_projecao';
  const pendingResult = { ...storedMatch, result: { winner: null } };
  const withHistory = fixture([
    ['projecao', storedMatch], ['sem-historico', storedMatch], ['sem-resultado', pendingResult]
  ], { histories: [[originPath, projection], [from + '/casual_sem-resultado', {
    ...projection, matchId: 'casual_sem-resultado'
  }]] });
  const writes = await migrateCasualMatches(withHistory.db, from, to, { reversible: true, preserveHistory: true });
  const next = withHistory.histories.get(targetPath);
  assert.deepEqual(next.playerUids, [to, 'terceira']);
  assert.equal(next.scoreSummary, '7 × 5');
  assert.equal(next.finishedAt, storedMatch.finishedAt);
  assert.equal(withHistory.histories.get(originPath), projection);
  assert.equal(withHistory.histories.has(to + '/casual_sem-historico'), false);
  assert.equal(withHistory.histories.has(to + '/casual_sem-resultado'), false);
  assert.deepEqual(writes.find(entry => entry.kind === 'casualHistoryCreated')?.written, next);
  assert.deepEqual(await migrateCasualMatches(withHistory.db, from, to, {
    reversible: true, preserveHistory: true
  }), writes);

  const divergent = { ...projection, playerUids: [to, 'terceira'], players: [player(to, 0, 1), player('terceira', 1, 2)] };
  const destinationPresent = fixture([['projecao', storedMatch]], {
    histories: [[originPath, projection], [targetPath, divergent]]
  });
  await migrateCasualMatches(destinationPresent.db, from, to, { phoneMerge: true, preserveHistory: true });
  assert.equal(destinationPresent.histories.get(targetPath), divergent);
  const legacyCopy = fixture([['projecao', storedMatch]], {
    histories: [[originPath, projection], [targetPath, projection]]
  });
  await migrateCasualMatches(legacyCopy.db, from, to, { phoneMerge: true, preserveHistory: true });
  assert.deepEqual(legacyCopy.histories.get(targetPath).playerUids, [to, 'terceira']);
  const archivedId = 'casual_arquivada';
  const archived = { ...projection, schema: 2, matchId: archivedId, tournamentId: null,
    tournamentName: null, playerStats: {}, winnerTeam: 1, players: storedMatch.players };
  const archivedFixture = fixture([], { histories: [[from + '/' + archivedId, archived]] });
  const archivedUndo = await migrateCasualMatches(archivedFixture.db, from, to, {
    reversible: true, preserveHistory: true
  });
  assert.equal(archivedUndo.length, 1);
  assert.deepEqual(archivedFixture.histories.get(to + '/' + archivedId), {
    ...archived, players: [{ ...archived.players[0], uid: to }, archived.players[1]],
    playerUids: [to, 'terceira']
  });
  assert.equal(archivedFixture.histories.get(from + '/' + archivedId), archived);
  const ambiguousArchive = { ...archived, players: [player(from, 0, 1), player(to, 1, 2)], playerUids: [from, to] };
  const collisionInArchive = fixture([], { histories: [[from + '/' + archivedId, ambiguousArchive]] });
  await assert.rejects(migrateCasualMatches(collisionInArchive.db, from, to, {
    reversible: true, preserveHistory: true
  }), /lados opostos/);
  assert.equal(collisionInArchive.histories.has(to + '/' + archivedId), false);
  const incompleteArchive = fixture([['arquivada', pendingResult]], {
    histories: [[from + '/' + archivedId, archived]]
  });
  await migrateCasualMatches(incompleteArchive.db, from, to, { preserveHistory: true });
  assert.equal(incompleteArchive.histories.has(to + '/' + archivedId), false);
  const invalidArchive = fixture([], { histories: [[from + '/' + archivedId, { ...archived, scoreSummary: '' }]] });
  await migrateCasualMatches(invalidArchive.db, from, to, { preserveHistory: true });
  assert.equal(invalidArchive.histories.has(to + '/' + archivedId), false);

  const nearLimit = Array.from({length: 498}, (_, index) => ['extra-' + index, storedMatch]);
  const cap = fixture([['projecao', storedMatch], ...nearLimit], { histories: [[originPath, projection]] });
  await assert.rejects(migrateCasualMatches(cap.db, from, to, {
    phoneMerge: true, dryRun: true, preserveHistory: true
  }), { code: 'resource-exhausted' });
  assert.equal(cap.observed.updates, 0);
  const manyEmail = fixture(Array.from({length: 520}, (_, index) => ['casual-email-' + index, storedMatch]));
  assert.equal((await migrateCasualMatches(manyEmail.db, from, to, {
    reversible: true, preserveHistory: true, dryRun: true
  })).length, 520);

  const legacy = { players: [{ uid: from, team: 1 }, { uid: 'terceira', team: 2 }], createdBy: 'terceira' };
  const unrelated = { players: [player('alheio', 0, 1), player('alheio', 1, 2)] };
  const safe = fixture([['jogo', valid], ['legado', legacy], ['alheio', unrelated]]);
  const preview = await migrateCasualMatches(safe.db, from, to, { dryRun: true });
  assert.deepEqual(safe.observed, { reads: 1, attempts: 1, updates: 0, readOnly: true });
  assert.equal(safe.docs.get('jogo'), valid);
  assert.deepEqual(preview.map(undo => undo.id), ['jogo', 'legado']);
  const recorded = await migrateCasualMatches(safe.db, from, to);
  assert.deepEqual(recorded, preview);
  const after = safe.docs.get('jogo');
  assert.deepEqual(after.players, [valid.players[0], { ...valid.players[1], uid: to }]);
  assert.equal(after.createdBy, to);
  assert.deepEqual(after.playerUids, [to, 'terceira']);
  assert.deepEqual(after.slotLinkedUid, [to, null]);
  assert.deepEqual(after.participants, [valid.participants[1], valid.participants[2]]);
  assert.deepEqual(after.casualSeriesReceipt, { ...valid.casualSeriesReceipt, roster: [{ uid: to }] });
  assert.equal(after.result, valid.result);
  assert.equal(after.finishedAt, valid.finishedAt);
  assert.equal(safe.docs.get('alheio'), unrelated);
  assert.equal(safe.docs.get('legado').players[0].uid, to);
  assert.equal(safe.docs.get('legado').playerUids, undefined);
  assert.deepEqual({ ...after, ...recorded[0].antes }, valid);
  assert.deepEqual(await migrateCasualMatches(safe.db, from, to), []);

  for (const [bad, message] of [
    [{ players: [player(from, 0, 1), player(to, 1, 2)] }, /lados opostos/],
    [{ players: [player(from, 0, 1), player(to, 1, 1)] }, /mesma dupla/],
    [{ players: [player(from, 0, 1), player(from, 1, 2)] }, /já tem uma conta/],
    [{ players: [player(from, 0, 1)], slotLinkedUid: [null, to] }, /vagas diferentes/],
    [{ players: [player('terceira', 2, 1)], slotLinkedUid: [from, to, null] }, /vagas diferentes/],
    [{ pendingLinkRequests: [{ suggestedBy: 'terceira', suggestedUid: from }] }, /pedidos de vínculo/],
    [{ ...valid, casualSeriesAuthority: { finished: false } }, /série casual em andamento/]
  ]) {
    const f = fixture([['jogo', valid], ['conflito-descoberto-por-ultimo', bad]]);
    await assert.rejects(migrateCasualMatches(f.db, from, to), error =>
      error.code === 'failed-precondition' && message.test(error.message));
    assert.equal(f.observed.updates, 0);
    assert.equal(f.docs.get('jogo'), valid);
  }

  const recoverable = fixture([['jogo', valid]]);
  await migrateCasualMatches(recoverable.db, from, to, { reversible: true });
  const saved = recoverable.docs.get('jogo');
  recoverable.docs.set('jogo', { ...saved, players: [{ ...saved.players[0], name: 'Nome editado' }, saved.players[1]],
    creatorUid: from });
  await assert.rejects(migrateCasualMatches(recoverable.db, from, to), /confirmação original/);
  await assert.rejects(migrateCasualMatches(recoverable.db, 'outra', to), /confirmação original/);
  await assert.rejects(migrateCasualMatches(recoverable.db, to, 'outra', { reversible: true }), /confirmação original/);
  const retry = await migrateCasualMatches(recoverable.db, from, to, { reversible: true });
  assert.equal(retry.length, 1);
  assert.deepEqual(retry[0].antes.players, valid.players);
  assert.equal(retry[0].antes.creatorUid, from);
  assert.equal(recoverable.docs.get('jogo').players[0].name, 'Nome editado');
  assert.deepEqual(await migrateCasualMatches(recoverable.db, from, to, { reversible: true }), retry);
  recoverable.journal.delete(from + '/casualPendingSteps/p0');
  await assert.rejects(migrateCasualMatches(recoverable.db, from, to, { reversible: true }), /incompleto/);

  const oversized = fixture([['jogo', valid]], { maxWrites: 2 });
  await assert.rejects(migrateCasualMatches(oversized.db, from, to, { reversible: true }), { code: 8 });
  assert.equal(oversized.observed.commitWrites, 3); // Partida, fatia e ponteiro no mesmo commit.
  assert.equal(oversized.docs.get('jogo'), valid);
  assert.equal(oversized.journal.size, 0);

  const failed = fixture([['jogo', valid]], { failCommit: true });
  await assert.rejects(migrateCasualMatches(failed.db, from, to), { code: 14 });
  assert.equal(failed.docs.get('jogo'), valid);

  const concurrent = { ...valid, players: [player(from, 0, 1), player(to, 1, 2)] };
  const raced = fixture([['jogo', valid], ['legado', legacy]], { concurrent });
  await assert.rejects(migrateCasualMatches(raced.db, from, to), /lados opostos/);
  assert.equal(raced.observed.attempts, 2);
  assert.equal(raced.docs.get('jogo'), concurrent);
  assert.equal(raced.docs.get('legado'), legacy);
}

async function verifyPhoneCompletion() {
  const phoneMergedAt = 'data-da-transacao';
  const final = { phoneMerge: true, phoneMergedAt };
  const preview = { dryRun: true, phoneMerge: true };
  const rows = length => Array.from({ length }, (_, index) => ['jogo-' + index, valid]);

  const same = fixture(rows(1));
  assert.deepEqual(await migrateCasualMatches(same.db, from, from, final), []);
  assert.equal(same.observed.attempts, 0);
  assert.equal(same.profiles.get(from).mergedInto, undefined);

  const boundary = fixture(rows(499), { maxWrites: 500 });
  assert.equal((await migrateCasualMatches(boundary.db, from, to, preview)).length, 499);
  assert.equal(boundary.observed.updates, 0);
  assert.equal((await migrateCasualMatches(boundary.db, from, to, final)).length, 499);
  assert.equal(boundary.observed.updates, 500);
  assert.equal(boundary.profiles.get(from).mergedInto, to);
  assert.equal(boundary.docs.get('jogo-0').result, valid.result);

  for (const options of [preview, final, { phoneMergedAt, reversible: false }]) {
    const over = fixture(rows(500));
    await assert.rejects(migrateCasualMatches(over.db, from, to, options), { code: 'resource-exhausted' });
    assert.equal(over.observed.updates, 0);
  }

  const incompatible = fixture([]);
  for (const options of [{ reversible: true, phoneMerge: true }, { reversible: true, phoneMergedAt }]) {
    await assert.rejects(migrateCasualMatches(incompatible.db, from, to, options), TypeError);
    assert.equal(incompatible.observed.attempts, 0);
  }

  const empty = fixture([]);
  assert.deepEqual(await migrateCasualMatches(empty.db, from, to, final), []);
  assert.equal(empty.profiles.get(from).mergedAt, phoneMergedAt);
  assert.equal(empty.profiles.get(from).mergedInto, to);

  for (const profile of [undefined, { mergedInto: 'terceira' }, { deleted: true },
    { _socialProjetadoEm: 'data', friends: [] }]) {
    const changed = fixture(rows(1));
    if (profile === undefined) changed.profiles.delete(from);
    else changed.profiles.set(from, profile);
    await assert.rejects(migrateCasualMatches(changed.db, from, to, final), { code: 'failed-precondition' });
    assert.equal(changed.profiles.get(from), profile);
    assert.equal(changed.docs.get('jogo-0'), valid);
  }

  for (const target of [from, to]) {
    const pending = fixture(rows(1));
    pending.journal.set('outra-conta', { casualPending: { from: 'outra-conta', to: target, count: 1 } });
    await assert.rejects(migrateCasualMatches(pending.db, from, to, preview), /fusão casual pendente/);
    await assert.rejects(migrateCasualMatches(pending.db, from, to, final), /fusão casual pendente/);
    assert.equal(pending.observed.updates, 0);
  }

  const failed = fixture(rows(1), { failCommit: true });
  await assert.rejects(migrateCasualMatches(failed.db, from, to, final), { code: 14 });
  assert.equal(failed.docs.get('jogo-0'), valid);
  assert.equal(failed.profiles.get(from).mergedInto, undefined);
}

async function verifyAuxiliaryIdentities() {
  const third = 'outra-pessoa';
  const roster = [player(from, 0, 1), player(third, 1, 2)];
  const migratedRoster = [{ ...roster[0], uid: to }, roster[1]];
  const intent = { seriesId: 'serie-1', round: 0, order: [0, 1, 2, 3], score: { p1: 11, p2: 5 } };
  const receipt = { intent, roster };
  const closed = { id: 'serie-1', finished: true, roster, playerUids: [from, third], wins: [2, 1] };
  const fields = ['readyPlayers', 'participantGenders', 'closePending', 'casualSeriesAuthority', 'casualSeriesReceipt'];
  const auxRoom = { status: 'finished', creatorUid: from, casualSeriesAuthority: closed,
    readyPlayers: [to, from, third], participantGenders: { [from]: 'F', [to]: '', [third]: 'M' },
    closePending: { by: to, confirmedBy: [from, third], requestedAt: 9 } };
  const archive = { status: 'finished', reiRainhaSessionId: 'sala', players: roster, playerUids: [from, third],
    createdBy: from, casualSeriesReceipt: receipt };
  const receiptOnly = { status: 'finished', casualSeriesReceipt: receipt };
  const noAux = { createdBy: from, players: roster };
  const nullAux = { ...noAux, closePending: null, casualSeriesAuthority: null, casualSeriesReceipt: null };
  const untouched = { readyPlayers: [third], participantGenders: { [third]: 'M' }, closePending: { by: third } };
  const f = fixture([['sala', auxRoom], ['rr_real', archive], ['rr_sem_sala', receiptOnly],
    ['rr_sala_inexistente', { ...receiptOnly, reiRainhaSessionId: 'ausente' }],
    ['rr_sala_sem_autoridade', { ...receiptOnly, reiRainhaSessionId: 'nulos' }],
    ['rr_id_invalido', { ...receiptOnly, reiRainhaSessionId: {} }],
    ['vazio', noAux], ['nulos', nullAux], ['alheio', untouched]]);
  const undo = await migrateCasualMatches(f.db, from, to, { reversible: true });

  assert.deepEqual(f.docs.get('sala'), {
    ...auxRoom, creatorUid: to,
    casualSeriesAuthority: { ...closed, roster: migratedRoster, playerUids: [to, third] },
    readyPlayers: [to, third], participantGenders: { [to]: 'F', [third]: 'M' },
    closePending: { ...auxRoom.closePending, confirmedBy: [to, third] }
  });
  assert.equal(Object.hasOwn(f.docs.get('sala'), 'players'), false);
  assert.equal(Object.hasOwn(f.docs.get('sala'), 'createdBy'), false);
  assert.deepEqual(f.docs.get('rr_real'), {
    ...archive, players: migratedRoster, playerUids: [to, third], createdBy: to,
    casualSeriesReceipt: { intent, roster: migratedRoster }
  });
  for (const id of ['rr_sem_sala', 'rr_sala_inexistente', 'rr_sala_sem_autoridade', 'rr_id_invalido']) {
    const migrated = f.docs.get(id);
    assert.equal(Object.hasOwn(migrated, 'players'), false);
    assert.deepEqual(migrated.casualSeriesReceipt, { intent, roster: migratedRoster });
  }
  const stored = f.docs.get('rr_real').casualSeriesReceipt;
  assert.deepEqual(decideConfirmation({ room: {}, stored, uid: to, intent }), { outcome: 'replayed' });
  assert.throws(() => decideConfirmation({ room: {}, stored, uid: 'forasteiro', intent }), { code: 'permission-denied' });
  assert.equal(f.docs.get('alheio'), untouched);
  assert.deepEqual(f.docs.get('vazio'), { createdBy: to, players: migratedRoster });
  assert.deepEqual(f.docs.get('nulos'), { ...nullAux, createdBy: to, players: migratedRoster });
  const beforeWithoutFields = undo.find(item => item.id === 'vazio').antes;
  assert.ok(fields.every(field => !Object.hasOwn(beforeWithoutFields, field)));
  const restoreRows = [...f.journal.values()].flatMap(value => value.itens || []);
  assert.deepEqual({ ...f.docs.get('sala'), ...restoreRows.find(item => item.id === 'sala').antes }, auxRoom);
  assert.deepEqual({ ...f.docs.get('rr_real'), ...restoreRows.find(item => item.id === 'rr_real').antes }, archive);
  assert.deepEqual(await migrateCasualMatches(f.db, from, to, { reversible: true }), undo);
  await assert.rejects(migrateCasualMatches(f.db, from, 'outro-destino', { reversible: true }), /confirmação original/);

  const open = { id: intent.seriesId, finished: false, roster: [player(third, 1, 2)] };
  const openWithOrigin = { ...open, roster };
  const closedCollision = { casualSeriesReceipt: { intent, roster: [player(from, 0, 1), player(to, 1, 1)] } };
  const blockers = [
    [['sala', { casualSeriesAuthority: openWithOrigin }]],
    [['sala', { casualSeriesAuthority: { ...open, playerUids: [from] } }]],
    [['sala', { casualSeriesAuthority: open, playerUids: [from] }]],
    [['sala', { casualSeriesAuthority: open, participants: [{ uid: from }] }]],
    [['sala', { casualSeriesAuthority: open, readyPlayers: [from] }]],
    [['sala', { casualSeriesAuthority: open, participantGenders: { [from]: 'F' } }]],
    [['sala', { casualSeriesAuthority: open, closePending: { by: from } }]],
    [['sala', { casualSeriesAuthority: open }], ['rr', { ...receiptOnly, reiRainhaSessionId: 'sala' }]],
    [['sala', { casualSeriesAuthority: open }], ['rr', { ...archive, casualSeriesReceipt: { intent, roster: [roster[1]] } }]],
    [['rr', closedCollision]],
    [['sala', { casualSeriesAuthority: { ...closed, roster: closedCollision.casualSeriesReceipt.roster } }]]
  ];
  for (const docs of blockers) {
    for (const opts of [{ dryRun: true }, { reversible: true }, { dryRun: true, phoneMerge: true }, { phoneMerge: true }]) {
      const blocked = fixture(docs);
      await assert.rejects(migrateCasualMatches(blocked.db, from, to, opts), { code: 'failed-precondition' });
      assert.equal(blocked.observed.updates, 0);
      assert.equal(blocked.journal.size, 0);
      assert.deepEqual([...blocked.docs], docs);
    }
  }

  const unrelatedRoom = { casualSeriesAuthority: { ...open, id: 'serie-2', roster: [player(third, 1, 2), player(third, 0, 1)] } };
  const historical = fixture([['sala', unrelatedRoom], ['rr', archive],
    ['rr_sem_intent', { ...receiptOnly, reiRainhaSessionId: 'sala', casualSeriesReceipt: { roster } }],
    ['sem_recibo', { creatorUid: from, reiRainhaSessionId: 'sala' }],
    ['vazio-genero', { participantGenders: { [from]: '' }, readyPlayers: [from, to, third] }]]);
  await migrateCasualMatches(historical.db, from, to);
  assert.equal(historical.docs.get('sala'), unrelatedRoom);
  assert.equal(historical.docs.get('rr').createdBy, to);
  assert.deepEqual(historical.docs.get('rr_sem_intent').casualSeriesReceipt, { roster: migratedRoster });
  assert.equal(historical.docs.get('sem_recibo').creatorUid, to);
  assert.deepEqual(historical.docs.get('vazio-genero'), { participantGenders: {}, readyPlayers: [to, third] });

  const initial = { participantGenders: { [from]: 'F' }, closePending: { by: from, confirmedBy: [third] } };
  const activeUpdate = { ...initial, participantGenders: { [from]: 'F', [to]: 'M' },
    closePending: { by: from, confirmedBy: [third, 'mais-um'] } };
  const concurrent = fixture([['jogo', initial]], { concurrent: activeUpdate });
  await migrateCasualMatches(concurrent.db, from, to);
  assert.equal(concurrent.observed.attempts, 2);
  assert.deepEqual(concurrent.docs.get('jogo'), { participantGenders: { [to]: 'M' },
    closePending: { by: to, confirmedBy: [third, 'mais-um'] } });
}

function verifyEntrypoints() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'functions', 'index.js'), 'utf8');
  const email = source.slice(source.indexOf('async function _executeMergeInterno('), source.indexOf('async function _sweepAllCollectionsByUid('));
  assert.match(email, /await _mergeCasualMatches[\s\S]*?await _repairTournaments[\s\S]*?_desfazer\.fatiar\(anotacoes\)[\s\S]*?mergedInto: keepUid/);

  const phone = source.slice(source.indexOf('exports.mergePhoneAccount ='), source.indexOf('exports.fixMergedParticipants'));
  assert.match(phone, /if \(!_pvLock.proven\)[\s\S]*?await _mergeCasualMatches\(db, oldUid, callerUid, \{ dryRun: true, phoneMerge: true \}\)[\s\S]*?await batch1.commit\(\)[\s\S]*?phoneMerge: true, phoneMergedAt: _FV\.serverTimestamp\(\), reversible: false[\s\S]*?report\.casualMatches = casualChanges\.length/);

  const account = source.slice(source.indexOf('async function _mergeAccountsKeepOlder('), source.indexOf('async function _scanAndMergeByField('));
  assert.match(account, /_amizadeLock.adquirir[\s\S]*?await _executeMergeInterno[\s\S]*?await _mergeCasualMatches\(db, dropU.uid, keepU.uid, \{ dryRun: true \}\)[\s\S]*?await admin.auth\(\).updateUser/);
}

run().then(verifyPhoneCompletion).then(verifyAuxiliaryIdentities).then(() => {
  verifyEntrypoints();
  console.log('Fusão casual: colisões, revalidação, modo simulado, reversão e duas rotas verificados.');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
