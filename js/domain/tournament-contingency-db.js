(function (root) {
  'use strict';

  const NAME = 'ScoreplaceTournamentContingency';
  const STORE = 'packages';
  const SCHEMA = 1;

  function error(code) {
    const out = new Error(code);
    out.code = code;
    return out;
  }

  function createTournamentContingencyDB(indexedDB, getCurrentUid) {
    let connection = null;
    let opening = null;
    let generation = 0;
    const active = new Set();

    function open() {
      if (connection) return Promise.resolve(connection);
      if (opening) return opening;
      const openedGeneration = generation;
      const request = indexedDB.open(NAME, SCHEMA);
      let abandoned = false;
      const promise = new Promise((resolve, reject) => {
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore(STORE, { keyPath: ['ownerUid', 'tournamentId'] });
          store.createIndex('ownerUid', 'ownerUid');
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => {
          abandoned = true;
          reject(error('storage-blocked'));
        };
        request.onsuccess = () => {
          const db = request.result;
          if (abandoned || openedGeneration !== generation) {
            db.close();
            reject(error('session-changed'));
            return;
          }
          db.onversionchange = () => {
            db.close();
            if (connection === db) connection = null;
          };
          connection = db;
          resolve(db);
        };
      });
      opening = promise;
      void promise.then(() => {
        if (opening === promise) opening = null;
      }, () => {
        if (opening === promise) opening = null;
      });
      return promise;
    }

    function invalidate() {
      generation++;
      for (const tx of active) {
        try { tx.abort(); } catch (exception) {
          if (exception.name !== 'InvalidStateError') throw exception;
        }
      }
      if (connection) connection.close();
      connection = null;
      opening = null;
    }

    async function transact(uid, id, mode, action) {
      if (typeof uid !== 'string' || !uid || typeof id !== 'string' || !id) throw error('invalid-key');
      const epoch = generation;
      const assertSession = () => {
        if (epoch !== generation || getCurrentUid() !== uid) throw error('session-changed');
      };
      assertSession();
      if (!indexedDB) throw error('storage-unavailable');
      const db = await open();
      assertSession();
      let tx;
      if (mode === 'readwrite') {
        try { tx = db.transaction(STORE, mode, { durability:'strict' }); }
        catch (exception) {
          if (!(exception instanceof TypeError)) throw exception;
          tx = db.transaction(STORE, mode);
        }
      } else {
        tx = db.transaction(STORE, mode);
      }

      return new Promise((resolve, reject) => {
        let failure = null;
        let result;
        active.add(tx);
        tx.onabort = () => {
          active.delete(tx);
          try {
            assertSession();
            reject(failure || tx.error || error('storage-aborted'));
          } catch (exception) { reject(exception); }
        };
        tx.oncomplete = () => {
          active.delete(tx);
          try {
            assertSession();
            resolve(result);
          } catch (exception) { reject(exception); }
        };
        const store = tx.objectStore(STORE);
        const request = id === '*' ? store.index('ownerUid').getAll(uid) : store.get([uid, id]);
        request.onsuccess = () => {
          try {
            assertSession();
            result = action(request.result ?? null, store, assertSession);
          } catch (exception) {
            failure = exception;
            tx.abort();
          }
        };
      });
    }

    function assertRevision(current, expected) {
      if (expected !== null && (!Number.isSafeInteger(expected) || expected < 1)) {
        throw error('invalid-revision');
      }
      if (current && (!Number.isSafeInteger(current.revision) || current.revision < 1 ||
          current.schemaVersion !== SCHEMA)) throw error('storage-incompatible');
      if ((current?.revision ?? null) !== expected) throw error('stale-write');
    }

    return Object.freeze({
      findActive(uid) {
        return transact(uid, '*', 'readonly', records => records.find(record =>
          record.activeSession?.receipt && record.preparedState?.active) || null);
      },
      get(uid, id) {
        return transact(uid, id, 'readonly', current => {
          assertRevision(current, current?.revision ?? null);
          return current;
        });
      },
      update(uid, id, expected, transform) {
        return transact(uid, id, 'readwrite', (current, store, assertSession) => {
          assertRevision(current, expected);
          if (expected === Number.MAX_SAFE_INTEGER) throw error('invalid-revision');
          const next = transform(current);
          if (!next || typeof next !== 'object' || Array.isArray(next) || typeof next.then === 'function') {
            throw error('invalid-update');
          }
          if (!Array.isArray(next.pending) || !Number.isSafeInteger(next.cursorAcknowledged) ||
              next.cursorAcknowledged < 0) throw error('invalid-package');
          // Não deixar o transform sobrescrever a chave ou a revisão usadas no CAS.
          const record = structuredClone({
            ownerUid:uid, tournamentId:id, schemaVersion:SCHEMA, revision:(expected ?? 0) + 1,
            preparedState:next.preparedState ?? null, activeSession:next.activeSession ?? null,
            pending:next.pending, blockedReason:next.blockedReason ?? null,
            cursorAcknowledged:next.cursorAcknowledged
          });
          assertSession();
          store.put(record);
          return record;
        });
      },
      deleteClean(uid, id, expected) {
        return transact(uid, id, 'readwrite', (current, store) => {
          assertRevision(current, expected);
          if (!current || !Array.isArray(current.pending) || current.pending.length !== 0 ||
              current.activeSession !== null || current.blockedReason !== null) return false;
          store.delete([uid, id]);
          return true;
        });
      },
      invalidate
    });
  }

  if (typeof module === 'object') module.exports = { createTournamentContingencyDB };
  else root.createTournamentContingencyDB = createTournamentContingencyDB;
})(typeof globalThis === 'object' ? globalThis : this);
