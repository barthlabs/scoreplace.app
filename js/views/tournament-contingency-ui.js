(function () {
  'use strict';

  async function prepareShell() {
    if (!navigator.serviceWorker?.controller) {
      throw Object.assign(new Error('A instalação da web ainda está em curso.'),{code:'unavailable'});
    }
    const scripts = Array.from(document.querySelectorAll('script[src^="https://www.gstatic.com/firebasejs/"]'));
    const essential = scripts.filter(script => /firebase-(?:app|auth|firestore)-compat\.js$/.test(script.src));
    const assets = await Promise.all(['/index.html',...essential.map(script=>script.src)].map(src=>caches.match(src)));
    if (essential.length < 3 || assets.some(asset=>!asset)) {
      throw Object.assign(new Error('A cópia para abrir o app sem sinal ainda está em preparo.'),{code:'unavailable'});
    }
  }

  const SP_CONTINGENCY_WEB_CAPABILITIES = Object.freeze({ enabled:true, wo:true, roster:true, operations:true, prepareShell });

  function activate(options = SP_CONTINGENCY_WEB_CAPABILITIES) {
    if (!options.enabled || window.ScoreplaceContingencyUI || !window.firebase?.apps?.length) return null;

    const auth = window.firebase.auth();
    const currentUid = () => auth.currentUser?.uid || '';
    const db = window.createTournamentContingencyDB(window.indexedDB,currentUid);
    const statusById = new Map();
    const controller = new AbortController();
    let uid = '';
    let readGeneration = 0;
    let primaryId = null;
    let opening = null;
    let authSettled = false;
    let offline = navigator.onLine === false;
    let failures = 0;
    let probeController = null;
    let probeTimer = null;
    const t = (key,params) => window._t('contingency.' + key,params);
    const routeId = () => window._openTournamentRouteId(location.hash);
    const notice = document.createElement('aside');
    notice.className = 'sp-contingency-status';
    notice.setAttribute('role','status');
    notice.hidden = true;
    document.querySelector('.topbar')?.after(notice);

    function renderStatus() {
      const currentRoute = routeId();
      const primary = statusById.get(primaryId);
      const id = currentRoute || ((offline || primary?.pending || primary?.blockedReason) ? primaryId : null);
      const s = statusById.get(id);
      const pending = s?.pending || 0;
      const key = !id ? null : !authSettled && offline ? 'checkingSession' :
        !uid && offline ? 'sessionUnavailable' : s?.blockedReason ? 'conflict' :
        s?.state === 'read-only' ? 'readOnly' :
        s?.deletionPending ? 'deletionPending' : offline && s?.prepared ? 'offline' :
        s?.syncError || pending ? 'pending' :
        s?.state === 'updating' || s?.state === 'update-waiting' ? 'updating' :
        s?.state === 'update-unavailable' ? 'updateUnavailable' :
        s?.prepared || s?.state === 'ready' ? 'ready' : offline ? 'notPrepared' : null;
      const detail = s?.blockedReason?.reason === 'billing-pending' ? t('billingPending') :
        pending ? t('count',{count:pending}) :
        s?.lastUpdatedAt && key !== 'offline' ?
          t('lastUpdated',{time:new Date(s.lastUpdatedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}) : '';
      notice.hidden = !key;
      if (key) {
        const parts = [t(key),offline && key === 'conflict' ? t('offline') : '',detail].filter(Boolean);
        notice.textContent = parts.join(' · ');
        if (!currentRoute && primaryId && s?.prepared) {
          const link = document.createElement('a');
          link.href = '#bracket/' + encodeURIComponent(primaryId);
          link.textContent = t('openSaved');
          notice.append(' · ',link);
        }
        notice.dataset.state = key;
      }
      window._tvLiveRefresh?.();
    }

    function onStatus(id,change) {
      const previous = statusById.get(id) || {};
      const updated = { ...previous, ...change };
      if (change.state === 'ready') {
        updated.syncError = null;
        updated.prepared = true;
      }
      if (change.pending === 0) updated.syncError = null;
      if (change.finished) updated.state = null;
      if (change.localError) window.showNotification?.(t('localError'),t(change.localError === 'score-action-not-supported'
        ? 'unavailableAction' : 'notSaved'),'warning');
      statusById.set(id,updated);
      renderStatus();
    }

    function watch(id, invalidated) {
      const ref = window.FirestoreDB._tRef(id);
      const parts = ['matches','registrations','groups','grupos','courtState'];
      const targets = [ref,...parts.map(name => ref.collection(name))];
      const unsubscribers = targets.map(target => target.onSnapshot({includeMetadataChanges:true},snapshot => {
        if (window._isRemoteFirestoreSnapshot(snapshot)) invalidated();
      }, error => {
        if (String(error.code).split('/').at(-1) === 'permission-denied') return;
        if (currentUid() === uid && uid) onStatus(id,{ syncError:'unavailable' });
      }));
      return () => unsubscribers.forEach(unsubscribe => unsubscribe());
    }

    const sync = window.createTournamentContingencySync({
      store:db,currentUid,isOnline:()=>!offline,watch,
      fetchPackage:id=>window._callCF('getTournamentContingencyPackage',{tournamentId:id}).then(response=>response.data),
      async prepare(data) {
        await options.prepareShell?.();
        return window._callCF('prepareTournamentContingency',data).then(response=>response.data);
      },
      newCredential() {
        const sessionProof = Array.from(crypto.getRandomValues(new Uint8Array(32)),
          byte => byte.toString(16).padStart(2,'0')).join('');
        return { sessionId:crypto.randomUUID(),deviceId:crypto.randomUUID(),sessionProof };
      },
      onStatus(change) {
        onStatus(change.tournamentId,change);
        if (change.state === 'ready') {
          primaryId = change.tournamentId;
          void web.restore(primaryId).catch(() => {});
        }
      }
    });
    const web = window.createTournamentContingencyWeb({
      store:db,protocol:window.ScoreplaceTournamentContingencyProtocol,currentUid,isOnline:()=>!offline,
      nextId:()=>crypto.randomUUID(),
      findMatch:(tournament,id)=>window._findMatch(tournament,id),
      resolveLineup:match=>window._woMatchLineup(match),
      projectScore(tournament,id,payload) {
        const match = window._applyResultToTournament(tournament,id,payload);
        if (match?.isMonarch && window.ScoreplaceMonarchCourtSeries && window.ScoreplaceCourtOccupancy) {
          window.ScoreplaceMonarchCourtSeries.advance(tournament,match,window._collectAllMatches(tournament),
            new Date().toISOString(),window.ScoreplaceCourtOccupancy,window.ScoreplaceMatchTiming,
            tournament._offlineCourt?.released);
        }
        return match;
      },
      reconcileSlot(tournament,envelope,mapping) {
        const from = {manualParticipantId:mapping.from.slice(7)};
        const to = mapping.to.startsWith('uid:') ? {uid:mapping.to.slice(4)} :
          {manualParticipantId:mapping.to.slice(7)};
        const name = envelope.payload.newName;
        if (!name || !mapping.from.startsWith('manual:')) return tournament;
        return window.ScoreplaceParticipantSlots.patchTree(tournament,{
          from,to,categoryId:envelope.precondition.categoryId,oldName:name,newName:name
        },{includeCompleted:true,allowPlaying:true});
      },
      replayScore:data=>window._callCF('replayTournamentOfflineScore',data).then(response=>response.data),
      replayAction(data) {
        const payload = {
          tournamentId:data.tournamentId, sessionProof:data.sessionProof, contingencyEnvelope:data.envelope
        };
        const writer = data.envelope.payload.writer;
        switch (data.envelope.type) {
          case 'match-wo': return window._callCF('applyTournamentWO',payload).then(response=>response.data);
          case 'roster-slot': return window._callCF('editCanonicalTournamentSlot',payload).then(response=>response.data);
          case 'start': return window._callCF('startTournament',payload).then(response=>response.data);
          case 'finish': return window._callCF('finishTournament',payload).then(response=>response.data);
          case 'phase-advance': return window._callCF('advanceTournamentPhase',payload).then(response=>response.data);
          case 'presence': return (writer === 'wo' ? window._callCF('setTournamentPresenceWithWOSubstitution',payload)
            : window._callCF('setTournamentPresence',payload)).then(response=>response.data);
          case 'court': return (writer === 'end' ? window._callCF('endMatchOnCourt',payload)
            : window._callCF('assignMatchCourt',payload)).then(response=>response.data);
          default: throw new Error('Operação local desconhecida.');
        }
      },
      submitOnline:(...args)=>window.AppStore._commitResultOnline(...args),
      onCanonicalNeeded:()=>sync.reconnect(),
      onStatus(id,change) {
        if (change.finished && id === primaryId) {
          sync.stop();
          primaryId = null;
        }
        onStatus(id,change);
        if (typeof change.pending === 'number' && id === routeId()) window._softRefreshView?.();
      }
    });

    function open(id,tournament) {
      if (!id || !uid || uid !== currentUid()) { renderStatus(); return; }
      const generation = readGeneration;
      const inMemory = tournament || window._findTournamentById?.(id);
      if (!opening || opening.id !== id) {
        const pending = web.restore(id);
        opening = { id,pending };
        void pending.then(record => {
          if (generation !== readGeneration || id !== routeId()) return;
          if (record?.activeSession?.receipt && record.preparedState?.active) {
            primaryId = id;
            if (!offline) sync.follow(id,uid);
            void web.flush(id);
            if (offline) window._softRefreshView?.();
          }
        }).catch(() => {});
      }
      if (!offline && (!primaryId || primaryId === id) && inMemory?.creatorUid === uid &&
          inMemory.status !== 'finished' && !inMemory.isSandbox && !inMemory.testModeEnabled) {
        sync.follow(id,uid);
      }
      renderStatus();
    }

    function setOffline(value) {
      if (offline === value) return;
      offline = value;
      renderStatus();
      if (!value) {
        const id = primaryId || routeId();
        if (id) {
          open(id);
          sync.reconnect();
          void web.flush(id);
        }
      }
      if (primaryId && primaryId === routeId()) window._softRefreshView?.();
    }

    async function probe() {
      if (!uid || probeController || navigator.onLine === false) return;
      const generation = readGeneration;
      const abort = new AbortController();
      probeController = abort;
      const timeout = setTimeout(() => abort.abort(),2500);
      try {
        const response = await fetch('/version.txt',{cache:'no-store',signal:abort.signal});
        const version = response.ok ? (await response.text()).trim() : '';
        if (generation !== readGeneration || probeController !== abort) return;
        failures = 0;
        if (!/^\d+\.\d+\.\d+$/.test(version)) return;
        setOffline(false);
        const status = statusById.get(primaryId);
        if (!offline && primaryId && status?.pending && !status.blockedReason) void web.flush(primaryId);
      } catch (error) {
        if (generation !== readGeneration || probeController !== abort) return;
        if (++failures >= 2) setOffline(true);
      } finally {
        clearTimeout(timeout);
        if (probeController === abort) probeController = null;
      }
    }

    const listenOptions = {signal:controller.signal};
    navigator.serviceWorker?.addEventListener('controllerchange',()=>sync.reconnect(),listenOptions);
    window.addEventListener('online',probe,listenOptions);
    window.addEventListener('offline',() => {
      probeController?.abort();
      probeController = null;
      failures = 0;
      setOffline(true);
    },listenOptions);
    window.addEventListener('focus',probe,listenOptions);
    window.addEventListener('hashchange',() => open(routeId()),listenOptions);
    document.addEventListener('visibilitychange',() => {
      if (document.visibilityState !== 'visible') return;
      void probe();
      if (primaryId && !offline) {
        sync.reconnect();
        void web.flush(primaryId);
      }
    },listenOptions);
    const sessionTimer = setTimeout(() => { authSettled = true; renderStatus(); },4000);
    const unsubscribeAuth = auth.onAuthStateChanged(user => {
      clearTimeout(sessionTimer);
      authSettled = true;
      const next = user?.uid || '';
      if (next !== uid) {
        readGeneration++;
        failures = 0;
        clearInterval(probeTimer);
        probeController?.abort();
        probeController = null;
        sync.stop();
        web.invalidate();
        uid = next;
        primaryId = null;
        opening = null;
        statusById.clear();
        if (uid) {
          const generation = readGeneration;
          void db.findActive(uid).then(record => {
            if (generation !== readGeneration || !record || primaryId) return;
            primaryId = record.tournamentId;
            if (!offline) sync.follow(primaryId,uid);
            const id = primaryId;
            void web.restore(id).then(() => web.flush(id)).catch(() => {});
          }).catch(() => {});
          probeTimer = setInterval(probe,5000);
          navigator.storage?.persist?.().catch(() => {});
        }
      }
      open(routeId());
    });
    let liveWrites = Promise.resolve();
    function saveLiveState(id, matchId, state) {
      const owner = uid;
      const generation = readGeneration;
      const snapshot = structuredClone(state);
      const task = liveWrites.then(async () => {
        if (generation !== readGeneration || owner !== currentUid()) return false;
        for (let attempt = 0; attempt < 4; attempt++) {
          const old = await db.get(owner,id);
          if (!old?.activeSession?.receipt || old.preparedState?.deletionPending) return false;
          try {
            await db.update(owner,id,old.revision,record => ({
              ...record, preparedState:{ ...record.preparedState,
                live:{ ...(record.preparedState.live || {}),
                  [matchId]:{ uid:owner,tournamentId:id,matchId,state:snapshot } } }
            }));
            await web.restore(id);
            return true;
          } catch (error) {
            if (error.code !== 'stale-write') throw error;
          }
        }
        throw Object.assign(new Error('Placar local em uso por outra aba.'),{code:'stale-write'});
      });
      liveWrites = task.catch(() => false);
      return task;
    }

    const api = {
      open, submit:web.submit, deleteTournament:web.deleteTournament, projection:id => web.projection(id),
      armed(id) { return !!web.projection(id); },
      async onlineAuthority(id) {
        if (!this.armed(id)) return null;
        const owner = uid;
        const record = await db.get(owner,id);
        if (owner !== currentUid() || offline || record?.pending.length || record?.blockedReason ||
            record?.preparedState?.deletionPending || !record?.activeSession?.receipt) {
          throw Object.assign(new Error(t('pending')),{code:'functions/failed-precondition'});
        }
        const { sessionId,deviceId,sessionProof } = record.activeSession.credential;
        return {sessionId,deviceId,sessionProof,cursor:record.cursorAcknowledged};
      },
      saveLiveState,
      liveState(id,matchId) {
        const live = web.localLiveState(id,matchId);
        if (live?.uid === currentUid() && live.tournamentId === id && live.matchId === matchId) return live.state;
        return null;
      },
      localActive(id) { return !!web.projection(id) && (offline || !!statusById.get(id)?.pending ||
        !!statusById.get(id)?.blockedReason); },
      tvLabel(id) {
        if (!this.localActive(id)) return '';
        if (offline) return t('tvLocal');
        return t(statusById.get(id)?.blockedReason ? 'conflict' : 'pending');
      },
      allowOfflineAction(id,capability) {
        if (!this.armed(id) || options[capability] === true) return true;
        onStatus(id,{localError:'score-action-not-supported'});
        return false;
      },
      async wo(id,payload) {
        if (!this.allowOfflineAction(id,'wo') || !payload.matchDecision) {
          onStatus(id,{localError:'score-action-not-supported'});
          return false;
        }
        const matchId = String(payload.matchId);
        return web.submitAction(id,'match-wo',matchId,tournament => {
          const match = window._findMatch(tournament,matchId);
          const lineup = window._woMatchLineup(match);
          const precondition = window.ScoreplaceTournamentContingencyProtocol.projectPrecondition(match,lineup);
          if (!precondition) return null;
          const decision = payload.matchDecision;
          const side = lineup[decision.side];
          const player = decision.member === null ? null : side?.[decision.member];
          if (!side || (decision.member === null ? side.length !== 2 : !player)) return null;
          const matchDecision = {side:decision.side,member:decision.member,memberIdentity:player?.identity ?? null,
            lineup:precondition.lineup,rosterRev:Number(tournament.rosterRev || 0)};
          const applied = window._applyWO(tournament,{
            absentName:player?.name || side.map(person => person.name).join(' / '),
            scope:'match',matches:[match],matchOnlySide:decision.side===0?'p1':'p2',
            woScope:player?'individual':'team',_forceNoSub:true
          });
          return applied?.ok && applied.outcome === 'woApplied' ? {tournament,precondition,payload:{matchDecision}} : null;
        });
      },
      roster(id,{uid,manualParticipantId,categoryId,expectedName,displayName,targetUid,isReservation}) {
        if (!this.allowOfflineAction(id,'roster')) return Promise.resolve(false);
        const from = uid ? {uid} : {manualParticipantId};
        const provisionalId = 'local_' + crypto.randomUUID();
        const to = targetUid ? {uid:targetUid} : {manualParticipantId:provisionalId};
        const slots = window.ScoreplaceParticipantSlots;
        return web.submitAction(id,'roster-slot',slots.key(from),tournament => ({
          precondition:{uid:uid || null,manualParticipantId:manualParticipantId || null,categoryId,expectedName},
          payload:{operation:isReservation?'fillReservation':'replace', targetUid:targetUid || '',
            newName:targetUid?'':displayName, provisionalId:'manual:' + provisionalId, pointsPolicy:'inherit'},
          tournament:slots.patchTree(tournament,{
            from,to,categoryId,oldName:expectedName,newName:displayName,allowManualNameFallback:false
          })
        }));
      },
      presence(id,targetKey,legacyKey,action,who) {
        return web.submitAction(id,'presence',targetKey,tournament => {
          const { checkedIn, checkedInConfirmed, absent } = tournament;
          if (Object.keys(absent).length && (!who || !window._idMapHas)) return null;
          const status = checkedInConfirmed[targetKey] ? 'confirmed' :
            absent[targetKey] ? 'absent' : checkedIn[targetKey] ? 'present' : 'empty';
          if (Object.keys(absent).length && (action === 'present' || action === 'clear')) {
            const has = map => window._idMapHas(tournament,map,who);
            const current = has(checkedInConfirmed) ? 'confirmed' : has(absent) ? 'absent' : has(checkedIn) ? 'present' : 'empty';
            if (action === 'present') {
              window._idMapSet(tournament,checkedIn,who,Date.now());
              window._idMapDel(tournament,absent,who);
              window._idMapDel(tournament,checkedInConfirmed,who);
              window._applyWoSubsToTournament(tournament);
            } else window._idMapDel(tournament,checkedIn,who);
            return {tournament,precondition:{targetKey,status:current},
              payload:{writer:'wo',action,targetUid:who.uid || '',targetManualId:who.manualParticipantId || ''}};
          }
          delete checkedIn[targetKey];
          delete checkedInConfirmed[targetKey];
          if (action !== 'clear') delete absent[targetKey];
          if (legacyKey && legacyKey !== targetKey) {
            delete checkedIn[legacyKey];
            delete checkedInConfirmed[legacyKey];
            delete absent[legacyKey];
          }
          if (action === 'present') checkedIn[targetKey] = Date.now();
          if (action === 'confirmed') checkedInConfirmed[targetKey] = Date.now();
          return {tournament,precondition:{targetKey,status},payload:{action,legacyKey}};
        });
      },
      court(id,matchId,payload) {
        return web.submitAction(id,'court',matchId,tournament => {
          const match = window._findMatch(tournament,matchId);
          const game = window.ScoreplaceTournamentContingencyProtocol.projectPrecondition(match,window._woMatchLineup(match));
          const state = tournament._offlineCourt;
          if (!game || !state) return null;
          const when = new Date().toISOString();
          const precondition = {game,court:match.court || null,called:!!match.courtCalledAt,
            released:!!state.released[matchId]};
          const occupancy = window.ScoreplaceCourtOccupancy;
          const active = occupancy?.activeMatches(window._collectAllMatches(tournament),state.released,tournament) || [];
          const court = payload.court || match.court || state.blockCourt[matchId];
          if (court && occupancy?.occupant(active,court,matchId)) return null;
          if (payload.writer === 'assign') {
            if (precondition.released || match.startedAt || match.resultAt || match.winner || match.wo) return null;
            match.court = payload.court || null;
            if (payload.confirmCall && !match.courtCalledAt) {
              match.courtCalledAt = when;
              if (match.isMonarch && !match.isTieBreak) match.monarchTimingMode = 'perGame';
            }
          } else if (payload.action === 'release') {
            if (!match.court || !(match.courtCalledAt || match.startedAt) || match.resultAt || match.winner || match.wo) return null;
            if (match.isMonarch && window.ScoreplaceMonarchCourtSeries && occupancy) {
              window.ScoreplaceMonarchCourtSeries.advanceAfterRelease(tournament,match,
                window._collectAllMatches(tournament),when,occupancy,window.ScoreplaceMatchTiming,state.released);
            }
            state.released[matchId] = when;
          } else if (payload.action === 'restore' && precondition.released) {
            delete state.released[matchId];
            delete state.blockCourt[matchId];
          } else return null;
          return {tournament,precondition,payload};
        });
      },
      advance(id) {
        return web.submitAction(id,'phase-advance',id,tournament => {
          if (tournament._offlinePhasePending || !window._phasesPhaseComplete?.(tournament)) return null;
          const precondition = {status:String(tournament.status || 'open'),
            phaseIndex:Number(tournament.currentPhaseIndex || 0),unresolved:[]};
          if (!tournament.phases?.[precondition.phaseIndex+1]) return null;
          tournament._offlinePhasePending = true;
          return {tournament,precondition,payload:{}};
        });
      },
      lifecycle(id,type) {
        if (!this.allowOfflineAction(id,'operations')) return Promise.resolve(false);
        return web.submitAction(id,type,id,tournament => {
          const precondition = {status:String(tournament.status || 'open'),phaseIndex:Number(tournament.currentPhaseIndex || 0)};
          if (type === 'start') tournament.status = 'in_progress';
          if (type === 'finish') {
            const games = window._collectAllMatches(tournament).filter(game => !game.isBye && !game.isSitOut);
            if (!games.length || games.some(game => game.pendingResult ||
                !(game.winner || game.wo || game.draw || game.resultAt))) return null;
          }
          return {tournament,precondition,payload:{}};
        });
      },
      stop() {
        controller.abort();
        clearTimeout(sessionTimer);
        clearInterval(probeTimer);
        probeController?.abort();
        unsubscribeAuth();
        sync.stop();
        web.invalidate();
        notice.remove();
        if (window.ScoreplaceContingencyUI === api) delete window.ScoreplaceContingencyUI;
      }
    };
    window.ScoreplaceContingencyUI = api;
    renderStatus();
    return api;
  }

  window._startTournamentContingencyUI = activate;
})();
