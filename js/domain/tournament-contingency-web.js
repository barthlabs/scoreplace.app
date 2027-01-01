(function (root) {
  'use strict';

  const scoreKeys = ['action','s1','s2','useSets','isFixedSet','isTiebreakEntry','tbP1','tbP2',
    'sets','setsWonP1','setsWonP2','setsInProgress','gsmFinal','at'];
  const terminal = new Set(['device-reservation-lost','match-conflict','receipt-mismatch','receipt-missing',
    'receipt-ahead','phase-seeding-frozen','phase-conflict','court-conflict','roster-conflict','finish-conflict',
    'billing-pending','start-window-expired']);
  const rejected = new Set(['permission-denied','unauthenticated','invalid-argument','not-found','failed-precondition']);
  const reasonFor = error => String(error?.details?.reason || error?.code || '').split('/').pop();

  function supportedScore(payload) {
    if (!payload || typeof payload !== 'object' || payload.pending ||
        (payload.action && payload.action !== 'live-final')) return null;
    const bySets = payload.setsInProgress === true || payload.gsmFinal === true;
    if (bySets ? !Array.isArray(payload.sets) || !payload.sets.length :
      !Number.isFinite(payload.s1) || !Number.isFinite(payload.s2)) return null;
    return Object.fromEntries(scoreKeys.filter(key => payload[key] !== undefined &&
      (!['tbP1','tbP2'].includes(key) || payload.isTiebreakEntry === true))
      .map(key => [key,payload[key]]));
  }

  function createTournamentContingencyWeb({
    store, protocol, currentUid, isOnline, nextId, findMatch, resolveLineup, projectScore,
    replayScore, replayAction, submitOnline, onStatus, onCanonicalNeeded, reconcileSlot
  }) {
    const cache = new Map();
    const flushing = new Map();

    function remember(uid, id, record) {
      if (currentUid() !== uid) return;
      cache.set(id,{ uid, record });
      onStatus(id, {
        pending:record?.pending.length ?? 0,
        blockedReason:record?.blockedReason ?? null,
        lastUpdatedAt:record?.preparedState?.active?.generatedAt,
        finished:record?.preparedState?.finished === true,
        deletionPending:record?.preparedState?.deletionPending === true,
        prepared:!!record?.activeSession?.receipt && !!record?.preparedState?.active
      });
    }

    async function restore(id) {
      const uid = currentUid();
      if (!uid) return null;
      const record = await store.get(uid,id);
      remember(uid,id,record);
      return currentUid() === uid ? record : null;
    }

    async function changeHead(uid, id, operationId, patch) {
      // A interface pode gravar o próximo resultado enquanto o anterior está na rede.
      // Só alterar a cabeça confirmada e preservar o fim da fila que chegou depois.
      for (let attempt = 0; attempt < 4; attempt++) {
        if (currentUid() !== uid) return null;
        const latest = await store.get(uid,id);
        if (latest?.pending[0]?.operationId !== operationId) return latest;
        try {
          return await store.update(uid,id,latest.revision,patch);
        } catch (error) {
          if (reasonFor(error) !== 'stale-write') throw error;
        }
      }
      throw Object.assign(new Error('Fila ocupada por outra aba.'),{code:'stale-write'});
    }

    async function drain(id, uid) {
      while (currentUid() === uid && isOnline()) {
        const record = await store.get(uid,id);
        const envelope = record?.pending[0];
        if (!envelope || record.blockedReason || !record.activeSession?.receipt) return;
        let received;
        try {
          const replay = envelope.type === 'score' ? replayScore : replayAction;
          received = await replay({
            tournamentId:id, envelope, sessionProof:record.activeSession.credential.sessionProof
          });
        } catch (error) {
          const remoteCode = reasonFor(error);
          const reason = remoteCode === 'invalid-session' ? 'device-reservation-lost' : remoteCode;
          if (terminal.has(reason) || rejected.has(String(error?.code || '').split('/').pop())) {
            const latest = await changeHead(uid,id,envelope.operationId,prior => ({
              ...prior, blockedReason:{ reason, seq:envelope.seq, operationId:envelope.operationId }
            }));
            remember(uid,id,latest);
          } else {
            onStatus(id,{ pending:record.pending.length, syncError:remoteCode || 'network-error' });
          }
          return;
        }
        if (received?.ok === false && received.reason) {
          const latest = await changeHead(uid,id,envelope.operationId,prior => ({
            ...prior, blockedReason:{reason:received.reason,seq:envelope.seq,operationId:envelope.operationId}
          }));
          remember(uid,id,latest);
          return;
        }
        if (!received?.ok || received.seq !== envelope.seq) {
          onStatus(id,{ pending:record.pending.length, syncError:'unconfirmed-receipt' });
          return;
        }
        const latest = await changeHead(uid,id,envelope.operationId,prior => {
          if (envelope.type === 'finish') {
            return { ...prior, cursorAcknowledged:envelope.seq, pending:prior.pending.slice(1),
              activeSession:null, preparedState:{finished:true} };
          }
          const mapping = received.slotMapping;
          const remaining = prior.pending.slice(1);
          const slotMappings = { ...(prior.preparedState.slotMappings || {}) };
          if (mapping && mapping.from !== mapping.to) slotMappings[mapping.from] = mapping.to;
          const remaps = mapping && mapping.from !== mapping.to;
          const pending = remaps ? remaining.map(item => protocol.parseEnvelope(remapEnvelope(item,mapping))) : remaining;
          const previousProjection = prior.preparedState.projection;
          const projection = remaps && reconcileSlot && previousProjection
            ? reconcileSlot(previousProjection,envelope,mapping) : previousProjection;
          return { ...prior, cursorAcknowledged:envelope.seq, pending,
            preparedState:{...prior.preparedState,slotMappings,projection} };
        });
        remember(uid,id,latest);
        if (latest?.activeSession && !latest.pending.length && currentUid() === uid) onCanonicalNeeded(id);
      }
    }

    function flush(id) {
      const uid = currentUid();
      if (!uid || !isOnline()) return Promise.resolve();
      const key = uid + '\u0000' + id;
      if (flushing.has(key)) return flushing.get(key);
      const promise = drain(id,uid).catch(error => {
        if (currentUid() === uid) onStatus(id,{ syncError:reasonFor(error) || 'storage-error' });
      }).finally(() => { flushing.delete(key); });
      flushing.set(key,promise);
      return promise;
    }

    async function submit(id, matchId, payload, logMessage) {
      const uid = currentUid();
      if (!uid) return false;
      let record;
      try { record = await store.get(uid,id); }
      catch (error) {
        onStatus(id,{ storageError:reasonFor(error) });
        return false;
      }
      if (uid !== currentUid()) return false;
      if (!record?.activeSession) {
        return isOnline() ? submitOnline(id,matchId,payload,logMessage) : false;
      }
      if (record.preparedState?.deletionPending) {
        onStatus(id,{localError:'deletion-pending'});
        return false;
      }
      const score = supportedScore(payload);
      if (!score) {
        if (isOnline() && !record.pending.length && !record.blockedReason) {
          return submitOnline(id,matchId,payload,logMessage);
        }
        onStatus(id,{localError:'score-action-not-supported'});
        return false;
      }
      return append(uid,id,record,'score',matchId,tournament => {
        const match = findMatch(tournament,matchId);
        const precondition = protocol.projectPrecondition(match,resolveLineup(match));
        if (!precondition) throw new Error('A escalação mudou.');
        if (!projectScore(tournament,matchId,score)) throw new Error('Placar inválido.');
        return { precondition,payload:score,tournament };
      });
    }

    function remapIdentity(value,mapping,field = '') {
      if (Array.isArray(value)) return value.map(item => remapIdentity(item,mapping,field));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
        .map(([key,item]) => [key,remapIdentity(item,mapping,key)]));
      return ['matchId','lineup','memberIdentity','targetKey'].includes(field) && value === mapping.from ? mapping.to : value;
    }

    function remapEnvelope(item,mapping) {
      const next = remapIdentity(item,mapping);
      if (item.type === 'roster-slot' && item.matchId === mapping.from) {
        next.precondition.uid = mapping.to.startsWith('uid:') ? mapping.to.slice(4) : null;
        next.precondition.manualParticipantId = mapping.to.startsWith('manual:') ? mapping.to.slice(7) : null;
      }
      return next;
    }

    async function append(uid,id,record,type,matchId,project) {
      if (!record?.activeSession?.receipt || !record.preparedState?.active || record.blockedReason ||
          record.preparedState.deletionPending ||
          currentUid() !== uid) {
        onStatus(id,{localError:'session-unavailable'});
        return false;
      }
      try {
        const saved = await store.update(uid,id,record.revision,prior => {
          if (prior.pending.some(item => item.type === 'finish' || item.type === 'phase-advance')) {
            throw Object.assign(new Error('A etapa anterior aguarda confirmação.'),{code:'score-action-not-supported'});
          }
          const pack = prior.preparedState.active;
          const tournament = structuredClone(prior.preparedState.projection ?? pack.tournament);
          const action = project(tournament);
          if (!action) throw new Error('Operação indisponível.');
          const { sessionId,deviceId } = prior.activeSession.receipt;
          const seq = (prior.pending.at(-1)?.seq ?? prior.cursorAcknowledged) + 1;
          const envelope = protocol.parseEnvelope({ schemaVersion:protocol.SCHEMA_VERSION,
            operationId:nextId(), sessionId,deviceId,seq, type,matchId,precondition:action.precondition,payload:action.payload });
          return { ...prior, pending:[...prior.pending,envelope],
            preparedState:{...prior.preparedState,projection:action.tournament} };
        });
        remember(uid,id,saved);
        void flush(id);
        return { persisted:'local' };
      } catch (error) {
        onStatus(id,{ localError:reasonFor(error) || 'score-not-saved' });
        return false;
      }
    }

    async function deleteTournament(id, send) {
      const uid = currentUid();
      function fail(reason) {
        throw Object.assign(new Error(reason),{code:'contingency/delete-blocked',details:{reason}});
      }
      if (!uid) return send();
      if (!isOnline()) fail('delete-offline-pending');
      const record = await store.get(uid,id);
      if (uid !== currentUid() || !isOnline()) fail('delete-offline-pending');
      if (!record?.activeSession?.receipt) return send();
      if (record.pending.length || record.blockedReason) fail('delete-offline-pending');

      const fenced = record.preparedState?.deletionPending ? record :
        await store.update(uid,id,record.revision,prior=>({
          ...prior,preparedState:{...prior.preparedState,deletionPending:true}
        }));
      remember(uid,id,fenced);
      if (uid !== currentUid() || !isOnline()) fail('delete-offline-pending');
      const {sessionId,deviceId,sessionProof} = fenced.activeSession.credential;
      const wasFenced = prior => prior?.preparedState?.deletionPending &&
        prior.activeSession?.credential.sessionId === sessionId;
      let result;
      try {
        result = await send({sessionId,deviceId,sessionProof,cursor:fenced.cursorAcknowledged});
      } catch (error) {
        if (uid === currentUid() && rejected.has(String(error?.code || '').split('/').pop())) {
          const latest = await store.get(uid,id);
          if (wasFenced(latest)) {
            const cleared = await store.update(uid,id,latest.revision,prior=>({
              ...prior,preparedState:{...prior.preparedState,deletionPending:false}
            }));
            remember(uid,id,cleared);
          }
        }
        throw error;
      }
      if (result?.deleted !== true) fail('delete-offline-unconfirmed');
      if (uid === currentUid()) {
        const latest = await store.get(uid,id);
        if (wasFenced(latest)) {
          const cleared = await store.update(uid,id,latest.revision,prior=>({
            ...prior,activeSession:null,preparedState:{finished:true}
          }));
          remember(uid,id,cleared);
          await store.deleteClean?.(uid,id,cleared.revision);
        }
      }
      return result;
    }

    return Object.freeze({ submit, flush, restore, deleteTournament,
      async submitAction(id,type,matchId,project) {
        const uid = currentUid();
        if (!uid) return false;
        try { return await append(uid,id,await store.get(uid,id),type,matchId,project); }
        catch (error) {
          onStatus(id,{localError:reasonFor(error) || 'score-not-saved'});
          return false;
        }
      },
      projection(id) {
        const saved = cache.get(id);
        if (!saved || saved.uid !== currentUid() || !saved.record?.activeSession?.receipt) return null;
        return saved.record.preparedState?.projection ?? saved.record.preparedState?.active?.tournament ?? null;
      },
      localLiveState(id,matchId) {
        const saved = cache.get(id);
        if (!saved || saved.uid !== currentUid() || !saved.record?.activeSession?.receipt) return null;
        return saved.record.preparedState?.live?.[matchId] ?? null;
      },
      invalidate() {
        cache.clear();
        store.invalidate();
      }
    });
  }

  if (typeof module === 'object') module.exports = { createTournamentContingencyWeb };
  else root.createTournamentContingencyWeb = createTournamentContingencyWeb;
})(typeof globalThis === 'object' ? globalThis : this);
