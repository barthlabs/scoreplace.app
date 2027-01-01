(function (root) {
  'use strict';

  const blank = () => ({ pending:[], cursorAcknowledged:0 });
  const codeOf = error => String(error?.details?.reason || error?.code || '').split('/').pop();
  const RETRYABLE = new Set(['base-changed','aborted','unavailable','deadline-exceeded','stale-write']);
  const privateShortcuts = new Set(['device-reserved','organizer-reserved']);
  const packageValid = (value, uid, id) => value?.schemaVersion === 1 && value.ownerUid === uid &&
    value.tournamentId === id && /^[a-f0-9]{64}$/.test(value.baseVersion) && value.tournament?.id === id;

  function createTournamentContingencySync({
    store, currentUid, isOnline, watch, fetchPackage, prepare, newCredential,
    onStatus, now = Date.now, debounceMs = 500, minRefreshMs = 5000
  }) {
    let followed = null;

    function current(job) {
      return followed === job && currentUid() === job.uid;
    }

    function status(job, state, detail) {
      if (current(job)) onStatus({ tournamentId:job.id, state, detail });
    }

    function schedule(job, delay = debounceMs) {
      if (!current(job) || !isOnline() || job.running || job.timer != null) return;
      const elapsed = now() - job.lastStarted;
      job.timer = setTimeout(() => {
        job.timer = null;
        void refresh(job);
      }, Math.max(delay, minRefreshMs - elapsed));
    }

    // Invalidações recebidas durante a leitura não viram um segundo fluxo concorrente.
    function invalidate(job) {
      if (!current(job)) return;
      job.dirty = true;
      job.failures = 0;
      schedule(job);
    }

    async function refresh(job) {
      if (!current(job) || !isOnline()) return;
      job.running = true;
      job.dirty = false;
      job.lastStarted = now();
      let retryDelay = debounceMs;
      try {
        let record = await store.get(job.uid,job.id);
        if (!current(job) || record?.preparedState?.deletionPending) return;
        if (record?.pending.length || record?.blockedReason) {
          status(job,'sync-pending',record.preparedState?.active?.generatedAt);
          return;
        }
        status(job,'updating',record?.preparedState?.active?.generatedAt);
        const pack = await fetchPackage(job.id);
        if (!current(job)) return;
        if (!packageValid(pack,job.uid,job.id)) throw Object.assign(new Error('Pacote incompatível.'),{code:'invalid-package'});
        const permit = record?.activeSession?.receipt?.startPermitUntil;
        if (record?.preparedState?.active?.baseVersion === pack.baseVersion &&
            record.activeSession?.receipt?.baseVersion === pack.baseVersion &&
            (!Number.isFinite(permit) || now() < permit - 60 * 60 * 1000)) {
          status(job,'ready',record.preparedState.active.generatedAt);
          return;
        }

        const candidate = record?.activeSession?.credential || newCredential();
        record = await store.update(job.uid,job.id,record?.revision ?? null, prior => ({
          ...(prior || blank()),
          activeSession:{ credential:candidate, receipt:prior?.activeSession?.receipt ?? null },
          preparedState:{ ...prior?.preparedState, active:prior?.preparedState?.active ?? null, staged:pack }
        }));
        if (!current(job)) return;
        const receipt = await prepare({
          tournamentId:job.id, baseVersion:pack.baseVersion, ...candidate
        });
        if (!current(job)) return;
        if (!receipt?.ok || receipt.sessionId !== candidate.sessionId || receipt.deviceId !== candidate.deviceId ||
            receipt.baseVersion !== pack.baseVersion || !Number.isSafeInteger(receipt.cursor) || receipt.cursor < 0) {
          throw Object.assign(new Error('Recibo incompatível.'),{code:'invalid-receipt'});
        }
        const saved = await store.update(job.uid,job.id,record.revision,prior => ({
          ...prior,
          activeSession:{ credential:candidate, receipt }, cursorAcknowledged:receipt.cursor,
          preparedState:{ active:pack, staged:null, live:prior.preparedState?.live || {} }
        }));
        status(job,'ready',saved.preparedState.active.generatedAt);
        job.failures = 0;
      } catch (error) {
        if (!current(job)) return;
        const reason = codeOf(error);
        if (privateShortcuts.has(reason)) {
          const latest = await store.get(job.uid,job.id).catch(() => null);
          if (latest && !latest.activeSession?.receipt && !latest.pending.length && latest.preparedState?.staged) {
            // A recusa definitiva do servidor distingue uma tentativa recusada
            // de uma aceitação com resposta perdida, que conserva a credencial.
            await store.update(job.uid,job.id,latest.revision,prior => ({
              ...prior, activeSession:null, preparedState:{ active:prior.preparedState.staged, staged:null }
            })).catch(error => status(job,'update-unavailable',codeOf(error) || 'storage-error'));
          }
          status(job,'read-only',reason);
        } else if (RETRYABLE.has(reason) && job.failures < 3) {
          retryDelay = 2000 * (2 ** job.failures++);
          job.dirty = true;
          status(job,'update-waiting',reason);
        } else {
          status(job,'update-unavailable',reason);
        }
      } finally {
        job.running = false;
        if (job.dirty) schedule(job,retryDelay);
      }
    }

    function stop() {
      const job = followed;
      followed = null;
      if (!job) return;
      clearTimeout(job.timer);
      job.unlisten?.();
    }

    return Object.freeze({
      follow(id, uid) {
        if (!id || uid !== currentUid() || (followed?.id === id && followed.uid === uid)) return;
        stop();
        const job = { id, uid, lastStarted:-Infinity, failures:0, dirty:true, running:false, timer:null };
        followed = job;
        job.unlisten = watch(id, () => invalidate(job));
        schedule(job);
      },
      reconnect() {
        if (followed) invalidate(followed);
      },
      stop,
      async clearCleanCopy(uid, id) {
        stop();
        const record = await store.get(uid,id);
        if (!record) return false;
        return store.deleteClean(uid,id,record.revision);
      }
    });
  }

  if (typeof module === 'object') module.exports = { createTournamentContingencySync };
  else root.createTournamentContingencySync = createTournamentContingencySync;
})(typeof globalThis === 'object' ? globalThis : this);
