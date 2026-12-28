'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync('js/store.js', 'utf8');
const router = fs.readFileSync('js/router.js', 'utf8');

function between(text, first, last) {
  const start = text.indexOf(first);
  const end = text.indexOf(last, start);
  assert(start >= 0 && end > start);
  return text.slice(start, end);
}

const code = between(source, '  ouvirTorneioAberto(tournamentId) {', '  // v1.9.92: listener leve');
const cache = between(source, '  _saveToCache() {', '  // 1.9.79: agenda a gravação');
const routes = between(router, 'window._openTournamentRouteId =', 'function initRouter()');
const server = (data, fromCache = false) => ({ exists: Boolean(data), metadata: { fromCache }, data: () => data });

function fixture({ uid = 'a', hash = '#tournaments/A' } = {}) {
  const timers = new Map();
  const observers = [];
  const messages = [];
  const renders = [];
  const saved = new Map();
  const parts = [];
  let serial = 0;
  let retry;
  const window = {
    location: { hash },
    FirestoreDB: { db: {}, _ehSandbox: id => id.startsWith('sb_'), _tRef: id => ({
      onSnapshot(_options, next, error) {
        const record = { id, next, error, canceled: false };
        observers.push(record);
        return () => { record.canceled = true; };
      },
      get(options) {
        assert.deepEqual(options, { source: 'server' });
        return retry();
      }
    }) },
    _isRemoteFirestoreSnapshot: snap => !snap.metadata.fromCache,
    _preservaPartesMontadas: (next, older) => ({ ...older, ...next }),
    _t: key => key,
    showNotification: (key, _body, kind) => messages.push({ key, kind }),
    initRouter: () => renders.push('route'),
    _softRefreshView: () => renders.push('soft')
  };
  new Function('window', routes)(window);
  const store = new Function('window', 'localStorage', 'setTimeout', 'clearTimeout', 'return ({' + code + cache + '});')(
    window, { setItem: (key, value) => saved.set(key, JSON.parse(value)) },
    (callback, delay) => { timers.set(++serial, { callback, delay }); return serial; },
    key => timers.delete(key)
  );
  Object.assign(store, {
    currentUser: uid ? { uid } : null, tournaments: [], publicDiscovery: [],
    _parsedById: {}, _cacheKey: 'tournaments', _unavailableTournamentProjections: new Map(),
    ouvirPartesDoTorneio(id) { this._jogosSub = { id }; parts.push(id); },
    pararDeOuvirJogos() { this._jogosSub = null; },
    _agendarSaveCache() { this._saveToCache(); }
  });
  window._findTournamentById = id => [...store.tournaments, ...store.publicDiscovery].find(t => t.id === id);
  function rebuild(summary) {
    const sub = store._tournamentOpenSub;
    const previous = store.tournaments.find(t => t.id === sub?.id && !t._resumo);
    store.tournaments = summary ? [summary] : [];
    if (sub && store._isOpenTournamentCurrent(sub)) store._reconcileOpenTournamentFeed(sub, summary, previous);
  }
  return { store, window, observers, timers, messages, renders, saved, parts, rebuild, setRetry: callback => { retry = callback; } };
}

async function main() {
  for (const data of [
    { creatorUid: 'a' }, { adminUids: ['a'] }, { memberUids: ['a'] }, { refereeUids: ['a'] }
  ]) {
    assert(fixture().store._openTournamentBelongsToList(data, 'a'));
  }
  for (const data of [
    { adminUids: [] }, { coHosts: [{ uid: 'a' }] }, { organizerEmail: 'a' }, { refereeUids: ['a'], isSandbox: true }
  ]) {
    assert(!fixture().store._openTournamentBelongsToList(data, 'a'));
  }

  const f = fixture({ hash: '#bracket/A' });
  const match = { id: 'fin', scoreP1: 6, scoreP2: 3 };
  const root = { id: 'A', creatorUid: 'a', matches: [match] };
  const summary = { id: 'A', _resumo: true, updatedAt: 'old' };
  let sub = f.store.ouvirTorneioAberto('A');
  f.observers[0].next(server(root, true));
  assert.equal(sub.state, 'waiting');
  f.rebuild(summary);
  f.observers[0].next(server(root));
  assert.equal(sub.state, 'ready');
  assert.deepEqual(f.store.tournaments[0].matches, [match]);
  f.window.location.hash = '#tournaments/A';
  assert.equal(f.store.ouvirTorneioAberto('A'), sub);
  assert.equal(f.observers.length, 1);
  f.rebuild(null);
  assert.deepEqual(f.store.tournaments[0].matches, [match]);
  f.store._saveToCache();
  assert.deepEqual(f.saved.get('tournaments').tournaments, []);
  // Um recibo de operação pode substituir a referência sem mudar a origem da ficha.
  f.store.tournaments[0] = { ...f.store.tournaments[0] };
  f.store._saveToCache();
  assert.deepEqual(f.saved.get('tournaments').tournaments, []);
  f.rebuild(summary);
  assert.deepEqual(f.store.tournaments[0].matches, [match]);
  f.store.pararDeOuvirTorneioAberto();
  assert.deepEqual(f.store.tournaments, [summary]);

  sub = f.store.ouvirTorneioAberto('A');
  f.observers[0].next(server(null));
  assert.equal(sub.state, 'waiting');
  f.observers[1].next(server(root));
  f.rebuild(null);
  f.observers[1].error({ code: 'permission-denied' });
  assert.equal(f.window.location.hash, '#dashboard');
  assert.deepEqual(f.store.tournaments, []);
  assert.deepEqual(f.store.publicDiscovery, []);
  assert.deepEqual(f.messages, [{ key: 'tournament.unavailable', kind: 'warning' }]);
  assert.equal(f.store._jogosSub, null);
  assert(f.store._unavailableTournamentProjections.has('A'));
  f.window.location.hash = '#tournaments/A';
  f.store.ouvirTorneioAberto('A');
  f.observers[2].next(server(root));
  assert.equal(f.store._unavailableTournamentProjections.has('A'), false, 'uma nova confirmação permite reabrir');
  assert.equal(f.store.tournaments[0].id, 'A');
  f.store.pararDeOuvirTorneioAberto();

  const retry = fixture();
  const waiting = retry.store.ouvirTorneioAberto('A');
  const ticket = [...retry.timers.values()][0];
  assert.equal(ticket.delay, 8000);
  retry.observers[0].next(server(null, true));
  ticket.callback();
  assert.equal(waiting.state, 'error');
  assert.equal(retry.window.location.hash, '#tournaments/A');
  assert.equal(retry.observers[0].canceled, true);
  retry.observers[0].next(server(root));
  assert.deepEqual(retry.store.tournaments, []);
  retry.store.pararDeOuvirTorneioAberto();
  const afterRetry = retry.store.ouvirTorneioAberto('A');
  retry.setRetry(() => Promise.resolve(server(root)));
  retry.observers[1].error({ code: 'unauthenticated' });
  await Promise.resolve();
  assert.equal(afterRetry.state, 'ready');
  assert.equal(retry.observers.length, 3);
  assert.equal(retry.timers.size, 0);

  // Even with the same UID, returning through another route invalidates the old callback.
  retry.window.location.hash = '#participants/B';
  retry.store.ouvirTorneioAberto('B');
  retry.window.location.hash = '#rules/A';
  retry.store.ouvirTorneioAberto('A');
  retry.observers[2].error({ code: 'permission-denied' });
  assert.equal(retry.window.location.hash, '#rules/A');
  retry.store.pararDeOuvirTorneioAberto();
  assert.equal(retry.timers.size, 0);

  const heavy = fixture();
  const queued = [];
  heavy.window.FirestoreDB.loadTournamentById = id => new Promise(resolve => queued.push({ id, resolve }));
  heavy.window._preservaPartesMontadas = (next, old) => {
    if (old?.matches?.length && next._faltamPesados) return { ...next, matches: old.matches, _faltamPesados: false };
    return { ...old, ...next };
  };
  const heavyDocument = { id: 'A', creatorUid: 'a', _faltamPesados: true };
  const firstLoad = heavy.store.ouvirTorneioAberto('A');
  heavy.observers[0].next(server(heavyDocument));
  heavy.observers[0].next(server({ ...heavyDocument, name: 'Raiz atualizada' }));
  assert.equal(firstLoad.state, 'waiting');
  assert.deepEqual(queued.map(request => request.id), ['A'], 'o segundo eco não repete a leitura das partes');
  assert.deepEqual(heavy.store.tournaments, []);
  queued[0].resolve(root);
  await Promise.resolve();
  assert.equal(firstLoad.state, 'ready');
  assert.equal(heavy.store.tournaments[0].name, 'Raiz atualizada');
  assert.deepEqual(heavy.store.tournaments[0].matches, [match]);
  assert.deepEqual(heavy.parts, ['A']);

  heavy.store.pararDeOuvirTorneioAberto();
  heavy.store.ouvirTorneioAberto('A');
  heavy.observers[1].next(server(heavyDocument));
  assert.equal(queued.length, 2);
  heavy.window.location.hash = '#tournaments/B';
  heavy.store.ouvirTorneioAberto('B');
  heavy.observers[2].next(server({ id: 'B', creatorUid: 'a' }));
  queued[1].resolve(root);
  await Promise.resolve();
  assert.deepEqual(heavy.store.tournaments.map(t => t.id), ['B']);
  assert.deepEqual(heavy.parts, ['A', 'B']);

  const guest = fixture({ uid: '' });
  guest.store.ouvirTorneioAberto('A');
  guest.observers[0].next(server(root));
  guest.rebuild(null);
  assert.deepEqual(guest.store.tournaments, []);
  assert.deepEqual(guest.store.publicDiscovery[0].matches, [match]);
  guest.store.pararDeOuvirTorneioAberto();
  assert.deepEqual(guest.store.publicDiscovery, []);
  for (const locale of ['pt', 'en']) {
    const dict = fs.readFileSync('js/i18n-' + locale + '.js', 'utf8');
    for (const key of ['unavailable', 'loadError', 'retry']) assert(dict.includes("'tournament." + key + "':"));
  }
  console.log('✓ Ficha canônica: precedência, perda de acesso, conta, temporizador e cache.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
