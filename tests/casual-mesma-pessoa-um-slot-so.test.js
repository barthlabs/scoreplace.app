/* casual-mesma-pessoa-um-slot-so — ninguém joga contra si mesmo.
 *
 * 🔴 O RELATO (dono, 21/ago/2026, com print da partida casual ao vivo): "Rodrigo Barth"
 * aparecia no time AZUL e no time VERMELHO ao mesmo tempo, e as duas vagas restantes viravam
 * "Jogador 2" e "Jogador 4". Ou seja: ele jogando contra ele.
 *
 * A CAUSA, medida no código: a sala guarda quem está nela em TRÊS listas — `participants`,
 * `playerUids` e `players` — e o próprio firebase-db já documentava que elas dessincronizam
 * ("docs legados podem ter uid só em players; claim-slot não populava playerUids"). O guarda
 * de "já entrei?" do joinCasualMatch olhava SÓ `playerUids`. Numa sala dessincronizada ele
 * passava batido e empurrava a MESMA pessoa em `participants` outra vez — e é de
 * `participants` que os 4 slots da tela saem.
 *
 * Identidade é uid ([[project_uid_primary_identity]]): a pergunta tem que ser feita nas três.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { isRemoteSnapshot } = require('../js/domain/realtime-freshness');
let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } }
console.log('──── na casual, a mesma pessoa ocupa UM slot só ────');

const db = fs.readFileSync(path.join(__dirname, '..', 'js/firebase-db.js'), 'utf8');
const ui = fs.readFileSync(path.join(__dirname, '..', 'js/views/bracket-ui.js'), 'utf8');

// ── 1. ESCRITA: o guarda pergunta às TRÊS listas ─────────────────────────────
ok(/var jaEstou = playerUids\.indexOf\(uid\) !== -1 \|\| participants\.some\(_souEu\) \|\| players\.some\(_souEu\)/.test(db),
  'entrar numa sala consulta participants, playerUids E players — não só uma');
ok(!/\/\/ Already joined\?\s*\n\s*if \(playerUids\.indexOf\(uid\) !== -1\) return true;/.test(db),
  'e o guarda antigo (só playerUids) não voltou');
ok(/_vistos\[x\.uid\]/.test(db), 'toda gravação deduplica participants por uid');
ok(/if \(!x \|\| !x\.uid\) return true;/.test(db),
  'quem NÃO tem conta nunca é filtrado — ali a identidade é o nome, e homônimos são 2 pessoas');
ok(/if \(playerUids\.indexOf\(uid\) === -1\) playerUids\.push\(uid\)/.test(db),
  'e a divergência é CURADA: quem já estava ganha o uid na lista que faltava');

// ── 2. LEITURA: a tela nunca desenha a mesma pessoa duas vezes ───────────────
ok(/function _dedupPorUid/.test(ui), 'a lista do lobby passa por um dedup por uid');
ok(/_reconcileCasualLobbySlots\(_lobbyParticipants, newParts\)/.test(ui),
  'o refresh concilia entradas e saídas por UID antes de atualizar o lobby');

// ── 3. O comportamento, com o caso REAL do print ─────────────────────────────
(function () {
  const dedup = new Function('lista', ui.slice(ui.indexOf('function _dedupPorUid'),
    ui.indexOf('\n  }', ui.indexOf('function _dedupPorUid')) + 4) + '\nreturn _dedupPorUid(lista);');
  const eu = { uid: 'u-rodrigo', displayName: 'Rodrigo Barth' };
  const r = dedup([eu, null, { uid: 'u-rodrigo', displayName: 'Rodrigo Barth' }, null]);
  ok(r[0] && r[0].uid === 'u-rodrigo', 'a 1ª aparição fica (o slot dele é o primeiro)');
  ok(r[2] === null, 'a 2ª vira slot LIVRE — ele deixa de jogar contra si mesmo');
  const guests = dedup([{ displayName: 'Ana' }, { displayName: 'Ana' }]);
  ok(guests[0] && guests[1], 'dois convidados de mesmo nome e SEM conta continuam sendo duas pessoas');
})();

(function () {
  const assert = require('node:assert/strict');
  const start = ui.indexOf('            var vacatedIds = isDoubles');
  const close = '\n            });';
  const end = ui.indexOf(close, start);
  assert.ok(start >= 0 && end > start, 'bloco do refresh do lobby encontrado');
  const clearDeparted = new Function('isDoubles', 'reconciled', 'document', '_savedPlayerNames', '_slotGenders',
    ui.slice(start, end + close.length));
  const input = { value: 'Cris' };
  const consultas = [];
  const getElementById = id => {
    consultas.push(id);
    return id === 'casual-p2a-name' ? input : null;
  };
  const names = ['Ana', 'Bia', 'Cris', 'Dani', 'Ana', 'Bia'];
  const genders = ['f', 'f', 'f', 'f'];
  const participants = [{ uid: 'ana' }, { uid: 'eva' }];
  clearDeparted(false, { departed: [1], players: participants }, { getElementById }, names, genders);
  assert.equal(names[5], '', 'simples: o nome de quem saiu não reaparece ao voltar da configuração');
  assert.deepEqual(names, ['Ana', '', 'Cris', 'Dani', 'Ana', '']);
  assert.deepEqual(genders, ['f', null, 'f', 'f']);
  assert.deepEqual(participants, [{ uid: 'ana' }, { uid: 'eva' }]);
  assert.deepEqual(consultas, ['casual-p2-name']);

  consultas.length = 0;
  clearDeparted(false, { departed: [2] }, { getElementById }, names, genders);
  assert.deepEqual(consultas, []);
  assert.deepEqual(names, ['Ana', '', '', 'Dani', 'Ana', '']);
  assert.deepEqual(genders, ['f', null, null, 'f']);

  names[2] = 'Cris';
  genders[2] = 'f';
  clearDeparted(true, { departed: [2] }, { getElementById }, names, genders);
  assert.equal(input.value, '');
  assert.deepEqual(consultas, ['casual-p2a-name']);
  assert.deepEqual(names, ['Ana', '', '', 'Dani', 'Ana', '']);
  assert.deepEqual(genders, ['f', null, null, 'f']);
  console.log('  ✓ saída do lobby limpa nome e gênero da vaga, inclusive com configuração aberta');
})();

function setupRoomFixture(options = {}) {
  const methods = [
    ...['_buildPlayers', '_dedupPorUid', '_wrapCasualRoomAction', '_casualSetupStillOpen', '_sameCasualLobbyMembers', '_reconcileCasualLobbySlots',
      '_notifyCasualRoomFailure', '_abortCasualStart', '_checkAndStart', '_readyConditionMet',
      '_realUidParticipantCount', '_updateReadyButtonUI', '_syncCasualSetupDebounced'].map(name => {
      const start = ui.indexOf('  function ' + name + '(');
      const end = ui.indexOf('\n  }', start);
      if (start < 0 || end < start) throw new Error('Função ausente: ' + name);
      return ui.slice(start, end + 4);
    }),
    ...['_casualStart', '_casualInvite', '_casualReadyClick'].map(name => {
      const start = ui.indexOf('  window.' + name + ' = async function');
      const end = ui.indexOf('\n  };', start);
      if (start < 0 || end < start) throw new Error('Handler ausente: ' + name);
      return ui.slice(start, end + 5);
    })
  ];
  const createFixture = new Function('options', `
    var calls = [];
    var owner = { uid: 'owner', displayName: 'Ana', photoURL: 'ana.png' };
    var other = { uid: 'guest-account', displayName: 'Bia', photoURL: 'bia.png' };
    var setup = { remove() { setupClosed = true; } };
    var setupClosed = false;
    var btn = { dataset: {}, style: { cssText: 'original' } };
    var isDoubles = !!options.doubles;
    var _coachMode = !!options.coach;
    var _lobbyParticipants = options.lobby || (options.doubles ? [owner,other] : [owner]);
    var _slotLinkedUid = options.links || [];
    var _slotGenders = [];
    var _participantGenders = {};
    var _savedPlayerNames = [];
    var _sessionRoomCode = 'original';
    var _sessionDocId = options.initialId === undefined ? 'room' : options.initialId;
    var _sessionReopened = !!options.reopened;
    var _sessionReopenedProtected = !!options.reopenedProtected;
    var _setupRefreshInterval = null;
    var _startInitiated = false;
    var _myReadyClicked = false;
    var _casualRoomActionInFlight = false;
    var _autoSaveCasualRoom = options.autoSave ? options.autoSave.then(id => {
      _sessionDocId = id;
      _autoSaveCasualRoom = null;
    }) : null;
    var _syncCasualSetupT = null;
    var _casualSetupSyncFailed = false;
    var _casualSetupSyncDeferred = false;
    var _teamAssignments = {};
    var autoShuffle = false;
    var selectedSport = 'Beach Tennis';
    var _reiRainhaMode = !!options.rr;
    var _mixedDoublesEnabled = false;
    var timer;
    var sessionStorage = { setItem: (key, value) => calls.push([key, value]) };
    var _t = key => key;
    var _persistLastCasualChoice = () => {};
    var _isTeamsFormed = () => false;
    var _duplasFormadas = () => false;
    var _resolveSlotGender = () => null;
    var _watchSetupTeardown = () => {};
    var _generateRoomCode = () => 'candidate';
    var _getConfig = () => ({ sets: 1 });
    var _startSetupRefresh = () => calls.push(['refresh']);
    var _publishMyGender = () => calls.push(['gender']);
    var clearTimeout = () => {};
    var setTimeout = fn => { timer = fn; };
    var showNotification = key => calls.push(['notice', key]);
    var firebase = { firestore: { FieldValue: { arrayUnion: uid => [uid] } } };
    var window = {
      AppStore: {currentUser: owner},
      _friendProfilesCache: options.friendProfiles,
      FirestoreDB: options.local ? undefined : {
        db: {collection: () => ({doc: id => ({update: async payload => { calls.push(['direct', id, payload]); }})})},
        loadCasualMatch: async () => {
          calls.push(['load']);
          if (options.load) return options.load();
          if (options.missing) return null;
          return {participants: options.changed ? [other] : _lobbyParticipants};
        },
        saveCasualMatch: async payload => { calls.push(['save', payload]); return options.save ?? null; },
        updateCasualMatch: async (id, payload) => {
          calls.push(['update', id, payload]);
          return options.updates ? options.updates.shift() : !!options.update;
        },
        openCasualSeries: async id => {
          calls.push(['openSeries', id]);
          return options.series();
        },
        setActiveCasualRoom: async code => { calls.push(['pointer', code]); }
      },
      _safeHtml: s => String(s),
      _warn: () => {},
      _openLiveScoring: (_a, _b, args) => calls.push(['play', args])
    };
    var document = {
      getElementById: id => {
        if (id === 'casual-match-overlay') return setupClosed ? null : setup;
        if (id === 'casual-header-start') return btn;
        if (options.inputs && Object.hasOwn(options.inputs, id)) return {value: options.inputs[id]};
        if (id === 'casual-p2-name' || id === 'casual-p2a-name') return {value: 'Convidada'};
        return null;
      },
      createElement: () => ({style: {}}),
      body: {appendChild: el => calls.push(['qr', el.id])}
    };
    ${methods.join('\n')}
    window._casualInvite = _wrapCasualRoomAction(window._casualInvite);
    window._casualStart = _wrapCasualRoomAction(window._casualStart);
    return {
      window, calls, btn, _buildPlayers, _checkAndStart, _sameCasualLobbyMembers, _reconcileCasualLobbySlots,
      runSync: () => { _syncCasualSetupDebounced(); return timer(); },
      runScheduledSync: () => timer(),
      ready: () => { _myReadyClicked = true; _updateReadyButtonUI([]); },
      state: () => [_sessionDocId, _sessionRoomCode, _sessionReopened, _startInitiated, _myReadyClicked]
    };
  `);
  return createFixture(options);
}

async function checkCasualRoomAcknowledgement() {
  const assert = require('node:assert/strict');
  const events = (fixture, name) => fixture.calls.filter(call => call[0] === name);
  for (const options of [{}, {initialId: null}, {local: true}]) {
    const fx = setupRoomFixture(options);
    await fx.window._casualInvite();
    assert.equal(events(fx, 'qr').length, 0);
    assert.equal(events(fx, 'notice').length, 1);
  }
  for (const options of [{update: true}, {initialId: null, save: 'new-room'}]) {
    const fx = setupRoomFixture(options);
    await fx.window._casualInvite();
    assert.equal(events(fx, 'qr').length, 1);
  }
  for (const options of [{}, {changed: true}, {missing: true}, {reopened: true}, {initialId: null}]) {
    const fx = setupRoomFixture(options);
    await fx.window._casualStart();
    assert.equal(events(fx, 'play').length, 0);
    assert.equal(events(fx, 'pointer').length, 0);
    assert.equal(events(fx, '_activeCasualRoom').length, 0);
    assert.equal(events(fx, 'direct').length, 0);
    if (options.initialId !== null) assert.equal(events(fx, 'refresh').length, 1);
    if (options.reopened) assert.deepEqual(fx.state().slice(0,3), ['room', 'original', true]);
  }
  for (const doubles of [false, true]) {
    const owner = {uid:'owner', displayName:'Ana', photoURL:'ana.png'};
    const firstId = doubles ? 'casual-p1a-name' : 'casual-p1-name';
    const first = options => setupRoomFixture({doubles, lobby:[], ...options})._buildPlayers()[0];
    const identity = ({name, uid, photoURL}) => [name, uid, photoURL];
    assert.deepEqual(identity(first({})), ['Ana', 'owner', 'ana.png']);
    assert.deepEqual(identity(first({coach:true})), ['Jogador 1', null, null]);
    for (const manualName of ['Convidada', 'Ana', 'Jogador 1']) {
      assert.deepEqual(identity(first({inputs: {[firstId]:manualName}})), [manualName, null, null]);
    }
    for (const options of [{lobby:[null,owner]}, {links:[null,'owner']}]) {
      const players = setupRoomFixture({doubles, lobby:[], ...options})._buildPlayers();
      assert.deepEqual(identity(players[0]), ['Jogador 1', null, null]);
      assert.equal(players[1].uid, 'owner');
    }
    const linked = {links:['another'], inputs:{[firstId]:'Nome editado'}};
    assert.deepEqual(identity(first(linked)), ['Nome editado', 'another', null]);
    assert.deepEqual(identity(first({...linked, friendProfiles:{another:{photoURL:'another.png'}}})),
      ['Nome editado', 'another', 'another.png']);
  }
  const changedDoubles = setupRoomFixture({
    doubles: true, links: [null, null, 'linked-guest'], update: true,
    load: async () => ({ participants: [{uid:'owner'},{uid:'late-guest'}] })
  });
  await changedDoubles.window._casualStart();
  assert.deepEqual(events(changedDoubles, 'notice'), [['notice', 'casual.roomPlayersChanged']]);
  assert.equal(events(changedDoubles, 'update').length, 0);
  assert.equal(events(changedDoubles, 'refresh').length, 1);
  const doubles = setupRoomFixture({doubles: true});
  assert.deepEqual(doubles._buildPlayers().map(p => [p.slot, p.name, p.uid, p.photoURL]), [
    [0, 'Ana', 'owner', 'ana.png'], [1, 'Bia', 'guest-account', 'bia.png'],
    [2, 'Convidada', null, null], [3, 'Jogador 4', null, null]
  ]);
  assert.equal(doubles._sameCasualLobbyMembers([{uid:'a'},{uid:'b'}],[{uid:'a'},{uid:'c'}]), false);
  const swap = doubles._reconcileCasualLobbySlots([{uid:'a'},null,{uid:'b'}], [{uid:'c'},{uid:'b'},{uid:'c'}]);
  assert.deepEqual(swap.departed, [0]);
  assert.deepEqual(swap.players.map(p => p?.uid ?? null), ['c',null,'b']);
  for (const options of [{update: true}, {reopened: true, save: 'new-room'}, {local: true}, {coach:true, changed:true, update:true}]) {
    const fx = setupRoomFixture(options);
    await fx.window._casualStart();
    const play = events(fx, 'play');
    assert.equal(play.length, 1);
    if (!options.coach) assert.deepEqual(play[0][1].players.map(p => p.uid), ['owner', null]);
    if (options.local) {
      assert.equal(play[0][1].casualDocId, null);
      assert.equal(events(fx, '_activeCasualRoom').length, 0);
    } else {
      assert.equal(events(fx, 'pointer').length, 1);
    }
    if (options.reopened) {
      assert.deepEqual(events(fx, 'direct'), [['direct', 'room', {nextRoomCode:'candidate'}]]);
      assert.deepEqual(fx.state().slice(0,3), ['new-room', 'candidate', false]);
    }
    if (options.coach) assert.equal(events(fx, 'load').length, 0);
  }
  let acknowledgeSeries;
  const opening = setupRoomFixture({ doubles:true, rr:true, update:true,
    series: () => new Promise(resolve => { acknowledgeSeries = resolve; }) });
  const startSeries = opening.window._casualStart();
  for (let step = 0; !acknowledgeSeries && step < 10; step++) await Promise.resolve();
  assert.equal(typeof acknowledgeSeries, 'function');
  assert.equal(events(opening, 'update')[0][2].status, 'setup');
  assert.equal(events(opening, 'play').length, 0);
  const authority = {id:'series', round:0};
  const openingState = {casualSeriesId:'series', casualSeriesRound:0, _ts:1};
  acknowledgeSeries({authority, liveState:openingState});
  await startSeries;
  assert.equal(events(opening, 'play')[0][1].casualSeriesAuthority, authority);
  assert.equal(events(opening, 'play')[0][1].initialLiveState, openingState);
  assert.equal(events(opening, 'update').length, 1);

  const legacySeries = setupRoomFixture({ doubles:true, rr:true, update:true,
    series: async () => ({available:false}) });
  await legacySeries.window._casualStart();
  assert.deepEqual(events(legacySeries, 'update').map(event => event[2].status), ['setup','active']);
  assert.equal(events(legacySeries, 'play')[0][1].casualSeriesAuthority, null);
  const failedSeries = setupRoomFixture({ doubles:true, rr:true, update:true,
    series: async () => { throw new Error('offline'); } });
  await failedSeries.window._casualStart();
  assert.equal(events(failedSeries, 'play').length, 0);
  assert.equal(events(failedSeries, 'update').length, 1);

  const reopened = setupRoomFixture({ doubles:true, reopened:true, reopenedProtected:true, rr:true,
    save:'replacement', series: async () => ({ authority, liveState:openingState }) });
  await reopened.window._casualReadyClick();
  assert.deepEqual(events(reopened, 'direct'), [['direct','room',{nextRoomCode:'candidate'}]]);
  assert.equal(events(reopened, 'save')[0][1].status, 'setup');
  assert.equal(events(reopened, 'play')[0][1].casualDocId, 'replacement');

  const sync = setupRoomFixture({updates:[false,false,true,false]});
  for (let i = 0; i < 4; i++) await sync.runSync();
  assert.equal(events(sync, 'notice').length, 2);
  assert.equal(events(sync, 'gender').length, 1);
  assert.match(ui, /updateCasualMatch\(_casualDocId, \{\s*liveState: _serializeState\(\),\s*lastActivityAt: Date.now\(\)\s*\}\);/);

  let resolveRead;
  const pendingRead = new Promise(resolve => { resolveRead = resolve; });
  const concurrent = setupRoomFixture({load: () => pendingRead, update: true});
  const firstStart = concurrent.window._casualReadyClick();
  concurrent._checkAndStart();
  await concurrent.window._casualInvite();
  resolveRead({participants: [{uid:'owner'}]});
  await firstStart;
  assert.equal(events(concurrent, 'update').length, 1);
  assert.equal(events(concurrent, 'play').length, 1);
  assert.equal(events(concurrent, 'qr').length, 0);

  const restart = setupRoomFixture({updates: [false,true]});
  restart.ready();
  restart._checkAndStart();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(restart.state().slice(3), [false, false]);
  assert.equal(restart.btn.disabled, false);
  restart._checkAndStart();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events(restart, 'play').length, 1);

  let resolveSave;
  const pendingAutoSave = new Promise(resolve => { resolveSave = resolve; });
  const auto = setupRoomFixture({initialId:null, autoSave:pendingAutoSave, update:true});
  const invite = auto.window._casualInvite();
  await auto.window._casualStart();
  assert.equal(auto.calls.length, 0);
  resolveSave('autosaved');
  await invite;
  assert.equal(events(auto, 'save').length, 0);
  assert.equal(events(auto, 'update')[0][1], 'autosaved');
  assert.equal(events(auto, 'qr').length, 1);

  const editing = setupRoomFixture({update:true});
  let resolveUpdate;
  const realUpdate = editing.window.FirestoreDB.updateCasualMatch;
  editing.window.FirestoreDB.updateCasualMatch = () => new Promise(resolve => { resolveUpdate = resolve; });
  editing.ready();
  const invitingWhileEditing = editing.window._casualInvite();
  editing._checkAndStart();
  assert.deepEqual(editing.state().slice(3), [false, true]);
  await editing.runSync();
  assert.equal(events(editing, 'gender').length, 0);
  resolveUpdate(true);
  await invitingWhileEditing;
  editing.window.FirestoreDB.updateCasualMatch = realUpdate;
  await editing.runScheduledSync();
  assert.equal(events(editing, 'update').length, 1);
  assert.equal(events(editing, 'gender').length, 1);
  editing._checkAndStart();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events(editing, 'play').length, 1);
  console.log('✓ Lobby: confirmação de QR e início, retomada, edição e concorrência de cliques.');
}


function liveSeatsFixture(players, options = {}) {
  function between(first, last) {
    const start = ui.indexOf(first);
    const end = ui.indexOf(last, start);
    if (start < 0 || end <= start) throw new Error('Trecho ausente: ' + first);
    return ui.slice(start, end);
  }
  const store = fs.readFileSync(path.join(__dirname, '..', 'js/store.js'), 'utf8');
  const anchor = store.match(/^window._anchorUserFirst = function[\s\S]*?^};/m)[0];
  const run = new Function('opts', 'options', 'isRemoteSnapshot', `
    var events = [];
    var isCasual = true, isDoubles = opts.isDoubles;
    var p1Name = opts.p1Name, p2Name = opts.p2Name;
    var _coachMode = false, autoShuffle = !!opts.autoShuffle, _mixedDoublesEnabled = !!options.mixed;
    var _sessionGameHistory = [], useSets = !!options.useSets, _casualDocId = options.local ? null : 'room';
    var _reiRainhaMode = true, _reiRainhaRound = 0, _reiRainhaPlayers = null;
    var _rrAuthority = null, _syncTimer, _lastSyncTs = 0, _isRemoteUpdate = false;
    var _rrProtected = !!options.authority;
    var listener, _unsubFirestore, _lastKnownSetupAt, _firstSnapshotSeen;
    var _casualCancelled, _closePendingTimer, _myCloseClicked, _knownPlayerUids;
    var _casualCreatedBy = opts.createdBy;
    var _rrMaterialized = new Set();
    var _spectate = !!options.spectate, _viewOnly = false;
    var _reiRainhaWins = [0, 0, 0, 0];
    var _reiRainhaPairings = [
      {t1:[0,1],t2:[2,3]}, {t1:[0,2],t2:[1,3]}, {t1:[0,3],t2:[1,2]}
    ];
    var _liveMatchEpoch = 'epoch1', _resultSaved = true, _liveRecId = null;
    var _matchStartTime, _matchEndTime, _courtLeft;
    var state = { isFinished:true, winner:1, currentGameP1:6, currentGameP2:3, serveOrder:[] };
    var sc = {};
    var _localizeRoleLabels = () => {};
    var _newMatchEpoch = () => { _liveMatchEpoch += 'a'; };
    var _render = () => events.push(['render']);
    var _watchNotify = () => events.push(['watch', _liveMatchEpoch]);
    var topBar = {};
    var document = {
      querySelector: () => topBar,
      getElementById: id => id === 'live-scoring-overlay' ? { remove: () => events.push(['remove-overlay']) } : null
    };
    var _watchTeardown = () => events.push(['watch-teardown']);
    var _canShowMixedToggle = () => false;
    var _saveResult = () => events.push(['save']);
    var _reinitServeOrderForNewMatch = () => {};
    var _serializeState = () => ({...state, casualSeatOrder: _casualSeatOrder.slice()});
    var _t = key => key;
    var showNotification = key => events.push(['notice', key]);
    var window = {
      AppStore: {currentUser: options.loggedOut ? null : {uid:'b', displayName:'Alex'}},
      location: {hash: '#casual/ROOM'},
      _isRemoteFirestoreSnapshot: isRemoteSnapshot,
      FirestoreDB: options.noFirestore ? undefined : {
        db: {collection: () => ({doc: () => ({
          get: () => options.initialRead,
          onSnapshot: (_opts, onNext) => {
            listener = onNext;
            return () => events.push(['unsubscribe']);
          },
          update: async payload => events.push(['update', payload])
        })})},
        materializeOwnCasualMatchHistory: async id => { events.push(['materialize', id]); },
        confirmCasualSeriesRound: async (id, input) => {
          events.push(['confirm', id, input]);
          return options.confirm(input);
        },
        saveCasualMatch: async payload => {
          events.push(['snapshot', payload]);
          return options.save ? options.save() : 'snapshot-id';
        }
      },
      _warn: message => {
        if (message === '[LiveScore] initial read:') events.push(['initial-read-error']);
      },
      _safeHtml: String, _spCor: String, _avatarHtml: profile => profile
    };
    ${anchor}
    ${between('  function _timesDoRoster()', '  // NOME NO PLACAR')}
    ${between('  var _casualSeatBook = new Map();', '  // ⚠️ O RÓTULO DO LADO')}
    ${between('  if (opts && opts.initialLiveState && opts.initialLiveState._ts) {', '  // Som: apito de árbitro')}
    ${between('  function _liveAvatarHtml(', '  // Sport emoji for serve picker')}
    ${between('  var _lastCasualSeriesTimestamp = 0;', '  // v2.2.1-beta: histórico de jogos na sessão')}
    ${between('  function _applyRemoteState(remote)', '  // v2.2.21-beta: "Fechar agora"')}
    ${between('  function _startFirestoreListener()', '  var _lastSyncTs = 0;')}
    var _lastProtectedLiveState = null;
    if (options.authority) _applyProtectedReiRainha(options.authority, options.initialLiveState, false);
    ${between('  function _historyCasualTeams(', '  // v1.3.33-beta: render das sugestões')}
    ${between('  function _rrStandingsNow()', '  // Sugestão de Rei/Rainha no relógio')}
    ${between('  var _saveReiRainhaRoundSnapshot', '  // ─── v2.2.1-beta: handlers')}
    ${between('  window._reiRainhaShowFinal = function()', '  // ── fim Rei/Rainha')}
    ${between('  function _shuffleArrLS(', '  function _doRestartNow()')}
    return {
      window, events, state, topBar, _setCasualSeatNames, _casualResultPlayers, _rrStandingsNow, _liveAvatarHtml,
      _computeRestartTeams, _buildRestartPlayers, _applyReiRainhaSeries, _applyProtectedReiRainha,
      rename: (side, index, newName) => { (side === 1 ? p1Players : p2Players)[index] = newName; },
      positions: () => _casualSeatOrder,
      simulateInvalidSeat: () => { _casualSeatOrder[0] = 99; },
      round: () => _reiRainhaRound,
      authoritativeRound: () => _rrAuthority && _rrAuthority.round,
      readInitial: async () => {
        ${between('  // If joining an active match, try to load initial liveState', '  // Check if this is the deciding set')}
        await new Promise(resolve => setImmediate(resolve));
      },
      publish: data => {
        if (!listener) _startFirestoreListener();
        listener({ exists: data !== null, data: () => data });
      },
      setHistory: history => { _sessionGameHistory = history; }
    };
  `);
  return run({
    players, isDoubles: players.length === 4, roomCode: options.local ? '' : 'ROOM',
    casualDocId: options.local ? null : 'room', p1Name: 'Dois', p2Name: 'Outros',
    createdBy: options.noCreator ? undefined : 'a', autoShuffle: options.autoShuffle,
    initialLiveState: options.initialLiveState
  }, options, isRemoteSnapshot);
}

async function checkLiveSeatIdentity() {
  const assert = require('node:assert/strict');
  const players = [
    {name:'Alex', uid:'a', team:1, slot:0, photoURL:'a.png', gender:'masculino'},
    {name:'Alex', uid:'b', team:2, slot:2, photoURL:'b.png', gender:'masculino'},
    {name:'Cris', uid:'c', team:1, slot:1, photoURL:'c.png', gender:'feminino'},
    {name:'Cris', uid:null, team:2, slot:3, photoURL:null, gender:'feminino'}
  ];
  const extractIdentity = fx => fx._casualResultPlayers()?.map(p => [p.slot,p.name,p.uid,p.team,p.photoURL]);
  const fx = liveSeatsFixture(players);
  assert.deepEqual(extractIdentity(fx), [
    [0,'Alex','a',1,'a.png'], [1,'Cris','c',1,'c.png'],
    [2,'Alex','b',2,'b.png'], [3,'Cris',null,2,null]
  ]);
  assert.equal(fx._liveAvatarHtml('Alex', 28).photoURL, null);
  assert.equal(fx._liveAvatarHtml('Alex', 28, 1, 0).photoURL, 'a.png');
  assert.equal(fx._liveAvatarHtml('Alex', 28, 2, 0).photoURL, 'b.png');
  fx._setCasualSeatNames(['Alex'],['Alex','Cris'],[0,1,2,3]);
  assert.deepEqual(fx.positions(), [0,1,2,3]);
  fx.rename(2,0,'Alex B');
  assert.deepEqual(extractIdentity(fx).map(p => p.slice(0,3)),
    [[0,'Alex','a'],[1,'Cris','c'],[2,'Alex B','b'],[3,'Cris',null]]);
  const mixed = liveSeatsFixture(players, {mixed:true, autoShuffle:true});
  mixed.simulateInvalidSeat();
  assert.equal(mixed._computeRestartTeams(), null);
  assert.equal(mixed._casualResultPlayers(), null);
  assert.match(ui, /function _lsTeamBox\(team, mirror, sz, boxStyle\) \{\s*var players = team === 1 \? p1Players : p2Players;[\s\S]*?i < players.length; i\+\+\) rows \+= _lsNameRow\(team, i,/);
  assert.equal(fx._liveAvatarHtml('Alex', 28, 1, 2).photoURL, null);
  const teams = fx._computeRestartTeams();
  assert.deepEqual(teams, {t1:[2,3],t2:[0,1]});
  assert.deepEqual(fx._buildRestartPlayers(teams.t1,teams.t2).map(p => [p.slot,p.uid,p.team]),
    [[2,'b',1],[3,null,1],[0,'a',2],[1,'c',2]]);
  fx._setCasualSeatNames(['Alex B','Cris'],['Alex','Cris'],[2,1,0,3]);
  assert.deepEqual(extractIdentity(fx).map(p => p[2]), ['b','c','a',null]);
  fx._setCasualSeatNames(['Alex B','Cris'],['Alex','Cris'],[2,2,0,3]);
  assert.equal(fx._casualResultPlayers(), null);
  fx._setCasualSeatNames(['Alex','Cris'],['Alex','Cris'],[0,1,2,3]);
  fx._setCasualSeatNames(['Alex','Cris'],['Alex','Cris']);
  assert.equal(fx._casualResultPlayers(), null);

  const unique = liveSeatsFixture(players.map((p,i) => ({...p,name:'Atleta ' + i})));
  unique._setCasualSeatNames(['Atleta 1','Atleta 2'],['Atleta 0','Atleta 3']);
  assert.deepEqual(extractIdentity(unique).map(p => p[2]), ['b','c','a',null]);
  assert.equal(liveSeatsFixture(players.slice(0,1))._casualResultPlayers(), null);
  assert.equal(liveSeatsFixture(players.map(p => p.uid === 'b' ? {...p,uid:'a'} : p))._casualResultPlayers(), null);
  assert.ok(liveSeatsFixture([])._casualResultPlayers().every(p => p.uid === null));

  let replied;
  let acceptSave = false;
  const series = liveSeatsFixture(players, {save: () => acceptSave
    ? new Promise(resolve => { replied = resolve; }) : Promise.resolve(null)});
  await series.window._reiRainhaNextRound();
  assert.equal(series.round(), 0);
  assert.equal(series.state.currentGameP1, 6);
  assert.deepEqual(series._rrStandingsNow().map(player => player.wins), [0,0,0,0]);
  assert.equal(series.events.filter(e => e[0] === 'notice').length, 1);
  assert.equal(series.events.filter(e => e[0] === 'update').length, 0);
  acceptSave = true;
  const saving = series.window._reiRainhaNextRound();
  await series.window._reiRainhaNextRound();
  assert.equal(series.events.filter(e => e[0] === 'snapshot').length, 2);
  replied('confirmed-round');
  await saving;
  assert.equal(series.round(), 1);
  assert.equal(series.state.currentGameP1, 0);
  assert.deepEqual(series.positions(), [2,0,1,3]);
  const snapshot = series.events.find(e => e[0] === 'snapshot')[1];
  assert.deepEqual(snapshot.playerUids, ['a','c','b']);
  assert.deepEqual(snapshot.players.filter(p => p.name === 'Alex').map(p => [p.displayName, p.uid]),
    [['Alex', 'a'], ['Alex', 'b']]);
  assert.ok(snapshot.players.some(p => p.uid === null && p.displayName === p.name));
  assert.deepEqual(series._rrStandingsNow().filter(p => p.name === 'Alex').map(p => p.wins), [1,0]);
  assert.equal(series.events.filter(e => e[0] === 'update').length, 1);

  series.state.isFinished = true;
  series.state.winner = 1;
  const secondRound = series.window._reiRainhaNextRound();
  replied('second-round');
  await secondRound;
  assert.equal(series.round(), 2);
  assert.deepEqual(series.positions(), [2,1,0,3]);
  series.state.isFinished = true;
  series.state.winner = 1;
  const finalRound = series.window._reiRainhaShowFinal();
  replied('third-round');
  await finalRound;
  assert.equal(series.round(), 3);
  assert.deepEqual(series._rrStandingsNow().filter(p => p.name === 'Alex').map(p => p.wins), [2,2]);
  assert.match(series.topBar.innerHTML, /Resultado Final/);
  assert.deepEqual(series.events.filter(e => e[0] === 'snapshot').map(e => e[1].roomCode),
    ['ROOM_rr0', 'ROOM_rr0', 'ROOM_rr1', 'ROOM_rr2']);
  const totalSnapshots = series.events.filter(e => e[0] === 'snapshot').length;
  await series.window._reiRainhaShowFinal();
  assert.equal(series.events.filter(e => e[0] === 'snapshot').length, totalSnapshots);

  const rejected = liveSeatsFixture(players, {save: async () => { throw new Error('rede'); }});
  await rejected.window._reiRainhaNextRound();
  assert.equal(rejected.round(), 0);
  assert.equal(rejected.state.currentGameP1, 6);
  assert.equal(rejected.events.filter(e => e[0] === 'notice').length, 1);

  for (const change of [fx => fx.simulateInvalidSeat(), fx => { fx.state.currentGameP2 = 4; }]) {
    let resolveChanged;
    const changed = liveSeatsFixture(players, {save: () => new Promise(resolve => { resolveChanged = resolve; })});
    const savingChanged = changed.window._reiRainhaNextRound();
    change(changed);
    resolveChanged('confirmed-previous-result');
    await savingChanged;
    assert.equal(changed.round(), 0);
    assert.equal(changed.state.currentGameP1, 6);
    assert.equal(changed.events.filter(e => e[0] === 'notice').length, 1);
    assert.equal(changed.events.filter(e => e[0] === 'update').length, 0);
  }

  const local = liveSeatsFixture(players, {local:true, noFirestore:true, noCreator:true, loggedOut:true});
  await local.window._reiRainhaNextRound();
  assert.equal(local.round(), 1);
  assert.ok(local.events.every(e => e[0] !== 'snapshot' && e[0] !== 'notice'));
  const archive = liveSeatsFixture(players, {local:true, save: async () => null});
  await archive.window._reiRainhaNextRound();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(archive.round(), 1);
  assert.equal(archive.events.filter(e => e[0] === 'notice').length, 1);
  assert.equal(archive.events.filter(e => e[0] === 'snapshot').length, 1);
  assert.equal(archive.events.find(e => e[0] === 'snapshot')[1].roomCode, 'rr_epoch1_0');

  const malformedScore = liveSeatsFixture(players, {local:true, useSets:true});
  await malformedScore.window._reiRainhaNextRound();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(malformedScore.round(), 1);
  assert.equal(malformedScore.events.filter(e => e[0] === 'notice').length, 1);
  assert.ok(malformedScore.events.every(e => e[0] !== 'snapshot'));

  const viewer = liveSeatsFixture(players);
  const seriesState = {seats:[0,1,2,3], wins:[1,1,0,0], round:1,
    pairings:[{t1:[0,1],t2:[2,3]},{t1:[0,2],t2:[1,3]},{t1:[0,3],t2:[1,2]}]};
  const initialLiveState = {_ts: 50, currentGameP1:6, currentGameP2:3, isFinished:true, winner:1,
    p1Players:['Caio','Alex'], p2Players:['Alex','Dani'], casualSeries:seriesState};
  const resumed = liveSeatsFixture(players, {
    initialLiveState: {...initialLiveState, casualSeatOrder:[2,0,1,3]}
  });
  assert.equal(resumed.round(), 1);
  assert.deepEqual(resumed.positions(), [2,0,1,3]);
  for (const order of [undefined, [2,0,0,3]]) {
    const ambiguous = liveSeatsFixture(players, {
      initialLiveState: {...initialLiveState, casualSeatOrder:order}
    });
    assert.equal(ambiguous._casualResultPlayers(), null);
    await ambiguous.window._reiRainhaNextRound();
    assert.equal(ambiguous.state.currentGameP1, 6);
    assert.ok(ambiguous.events.every(e => e[0] !== 'snapshot' && e[0] !== 'update'));
  }
  viewer._applyReiRainhaSeries(seriesState, 50);
  assert.equal(viewer.round(), 1);
  viewer._applyReiRainhaSeries({...seriesState, seats:[1,1,2,3], round:2}, 51);
  viewer._applyReiRainhaSeries({...seriesState, round:0}, 50);
  viewer._applyReiRainhaSeries({...seriesState, round:0}, 49);
  assert.equal(viewer.round(), 1);
  const authority = {
    id:'series', round:0, order:[0,1,2,3],
    pairings:[{order:[0,1,2,3]},{order:[0,2,1,3]},{order:[0,3,1,2]}],
    wins:[0,0,0,0], finished:false
  };
  const live = {
    _ts:100, casualSeriesId:authority.id, casualSeriesRound:0,
    casualSeatOrder:authority.order, p1Players:['Alex','Alex'], p2Players:['Caio','Dani'],
    isFinished:true, winner:1, currentGameP1:6, currentGameP2:3, sets:[],
    serveOrder:[], secondServerPicked:false
  };
  const next = {...authority, round:1, order:[0,2,1,3], wins:[1,1,0,0], lastMatchId:'round-doc',
    roster:[{slot:0, uid:'a'},{slot:1, uid:'b'}]};
  const nextLive = {
    ...live, _ts:101, casualSeriesRound:1, casualSeatOrder:next.order,
    p1Players:['Alex','Caio'], p2Players:['Alex','Dani'],
    currentGameP1:0, currentGameP2:0, winner:null, isFinished:false
  };
  let respond;
  let fail = true;
  const protectedRoom = liveSeatsFixture(players, {
    authority, initialLiveState:live,
    confirm: async () => {
      if (fail) throw new Error('offline');
      return new Promise(resolve => { respond = resolve; });
    }
  });
  await protectedRoom.window._reiRainhaNextRound();
  assert.equal(protectedRoom.round(), 0);
  assert.equal(protectedRoom.state.currentGameP1, 6);
  assert.ok(protectedRoom.events.some(event => event[0] === 'notice'));
  fail = false;
  const confirming = protectedRoom.window._reiRainhaNextRound();
  await protectedRoom.window._reiRainhaNextRound();
  assert.equal(protectedRoom.events.filter(event => event[0] === 'confirm').length, 2);
  assert.equal(protectedRoom.round(), 0);
  assert.equal(protectedRoom._applyProtectedReiRainha(next, nextLive, true), true);
  respond({authority:next, liveState:nextLive, outcome:'replayed'});
  await confirming;
  assert.deepEqual(protectedRoom.positions(), [0,2,1,3]);
  assert.equal(protectedRoom.state.winner, null);
  assert.equal(protectedRoom.state.currentGameP1, 0);
  assert.equal(protectedRoom.events.filter(event => event[0] === 'watch').length, 1);
  assert.deepEqual(protectedRoom.events.filter(event => event[0] === 'materialize'), [['materialize','round-doc']]);
  assert.equal(protectedRoom._applyProtectedReiRainha(authority, {...live, _ts:200}, true), false);
  assert.ok(protectedRoom.events.every(event => !['snapshot','update','save'].includes(event[0])));
  const last = { ...authority, round: 2, order: [0,3,1,2], wins: [1,1,1,1] };
  const lastLive = {
    ...live, casualSeriesRound: 2, casualSeatOrder: last.order,
    p1Players: ['Alex','Dani'], p2Players: ['Alex','Caio']
  };
  const completed = liveSeatsFixture(players, { authority: last, initialLiveState: lastLive });
  assert.equal(completed._applyProtectedReiRainha({
    ...last, finished: true, lastMatchId: 'round-final', roster: next.roster
  }, { ...lastLive, currentGameP2: 4 }, false), true);
  assert.equal(completed.state.currentGameP2, 4, 'a confirmação final é aplicada com o mesmo horário do placar');
  assert.deepEqual(completed.events.filter(event => event[0] === 'materialize'), [['materialize','round-final']]);
  assert.equal(completed._applyProtectedReiRainha(last, { ...lastLive, _ts: 200 }, false), false);
  assert.equal(completed.state.currentGameP2, 4);

  const sameTime = liveSeatsFixture(players, { authority: last, initialLiveState: lastLive });
  assert.equal(sameTime._applyProtectedReiRainha(last, { ...lastLive, currentGameP2: 5 }, false), true);
  assert.equal(sameTime.state.currentGameP2, 5, 'aplica o snapshot mais recente mesmo no mesmo milissegundo');

  const conflict = liveSeatsFixture(players, {
    authority, initialLiveState: live,
    confirm: async () => ({ authority: next, liveState: nextLive, outcome: 'conflict' })
  });
  assert.equal(await conflict.window._reiRainhaNextRound(), true);
  assert.equal(conflict.round(), 1);
  assert.ok(conflict.events.some(event => event[1] === 'casual.seriesRoundAlreadyConfirmed'));
  assert.ok(!conflict.events.some(event => event[1] === 'casual.roomSaveFailed'));

  const divergent = liveSeatsFixture(players, { authority, initialLiveState:live,
    confirm: async () => ({outcome:'score-changed', authority, liveState:{...live, currentGameP2:4}}) });
  assert.equal(await divergent.window._reiRainhaNextRound(), false);
  assert.equal(divergent.round(), 0);
  assert.equal(divergent.state.currentGameP2, 4);
  assert.ok(divergent.events.some(event => event[1] === 'Placar atualizado pela sala'));
  let resolveStaleConfirmation;
  const stale = liveSeatsFixture(players, {
    authority,
    initialLiveState: live,
    confirm: async () => new Promise(resolve => { resolveStaleConfirmation = resolve; })
  });
  const pending = stale.window._reiRainhaNextRound();
  const newerLive = { ...live, _ts: live._ts + 2, currentGameP2: 5 };
  assert.equal(stale._applyProtectedReiRainha(authority, newerLive, false), true);
  assert.equal(stale.state.currentGameP2, 5);
  const undoSnapshots = stale.state._undoSnapshots;
  const recentUndoStack = stale.state._recentUndoStack;
  resolveStaleConfirmation({
    outcome: 'score-changed',
    authority,
    liveState: { ...live, _ts: live._ts + 1, currentGameP2: 4 }
  });
  assert.equal(await pending, false);
  assert.equal(stale.state.currentGameP2, 5, 'preserva o snapshot mais recente da mesma rodada');
  assert.equal(stale.state._undoSnapshots, undoSnapshots);
  assert.equal(stale.state._recentUndoStack, recentUndoStack);
  assert.ok(stale.events.every(event => !['snapshot', 'update', 'save'].includes(event[0])));

  const finishViaListener = liveSeatsFixture(players, { authority: last, initialLiveState: lastLive });
  const finalAuthority = { ...last, round: 3, finished: true, wins: [1,2,1,2], lastMatchId: 'round-final', roster: next.roster };
  finishViaListener.publish({
    status: 'finished',
    casualSeriesAuthority: finalAuthority,
    liveState: { ...lastLive, _ts: lastLive._ts + 1, casualSeriesRound: 3 }
  });
  assert.equal(finishViaListener.authoritativeRound(), 3);
  finishViaListener.publish({
    status: 'finished',
    casualSeriesAuthority: last,
    liveState: { ...lastLive, _ts: lastLive._ts + 2 }
  });
  assert.equal(finishViaListener.authoritativeRound(), 3, 'um snapshot anterior não reabre a série');
  assert.deepEqual(finishViaListener.events.filter(event => event[0] === 'materialize'), [['materialize','round-final']]);
  assert.ok(finishViaListener.events.every(event => !['snapshot', 'update', 'save'].includes(event[0])));

  const legacySnapshot = {
    status: 'active',
    liveState: { ...live, _ts: 500, currentGameP2: 4, casualSeries: seriesState }
  };
  const protectedBoot = liveSeatsFixture(players, { authority, initialLiveState: { ...live, casualSeriesId: 'outro-id' } });
  protectedBoot.publish(legacySnapshot);
  assert.equal(protectedBoot.round(), 0, 'um snapshot legado não assume a série protegida pendente');
  assert.equal(protectedBoot.state.currentGameP2, 3);
  protectedBoot.publish(null);
  assert.ok(protectedBoot.events.some(event => event[0] === 'remove-overlay'));
  assert.ok(protectedBoot.events.some(event => event[0] === 'unsubscribe'));
  assert.equal(protectedBoot.window.location.hash, '#dashboard');

  const legacyFirst = liveSeatsFixture(players);
  legacyFirst.publish(legacySnapshot);
  assert.equal(legacyFirst.round(), 1, 'uma sala legada ainda recebe o próprio placar');
  legacyFirst.publish({ status: 'active', casualSeriesAuthority: authority, liveState: { ...live, _ts: 501 } });
  assert.equal(legacyFirst.authoritativeRound(), 0);
  legacyFirst.publish({ ...legacySnapshot, liveState: { ...legacySnapshot.liveState, _ts: 502 } });
  assert.equal(legacyFirst.round(), 0, 'o legado não sobrescreve a autoridade já recebida');
  assert.equal(legacyFirst.state.currentGameP2, 3);

  const withoutIdentity = liveSeatsFixture(players, { noCreator: true, loggedOut: true });
  await withoutIdentity.window._reiRainhaNextRound();
  assert.equal(withoutIdentity.round(), 0);
  assert.equal(withoutIdentity.events.filter(event => event[0] === 'notice').length, 1);
  assert.ok(withoutIdentity.events.every(event => !['snapshot', 'save', 'update'].includes(event[0])));

  const watching = liveSeatsFixture(players, { noCreator: true, loggedOut: true, spectate: true });
  await watching.window._reiRainhaNextRound();
  assert.equal(watching.round(), 0);
  assert.equal(watching.events.length, 0);

  const serverDocument = {
    status: 'active',
    casualSeriesAuthority: authority,
    liveState: { ...live, _ts: 500, currentGameP2: 5, casualSeries: seriesState }
  };
  const initialGet = liveSeatsFixture(players, {
    initialRead: Promise.resolve({ exists: true, data: () => serverDocument, metadata: { fromCache: false } })
  });
  await initialGet.readInitial();
  assert.equal(initialGet.authoritativeRound(), 0);
  assert.equal(initialGet.round(), 0, 'o GET reconhece a autoridade mesmo quando ela não veio nas opções');
  assert.equal(initialGet.state.currentGameP2, 5);

  const cachedGet = liveSeatsFixture(players, {
    initialRead: Promise.resolve({ exists: true, data: () => legacySnapshot, metadata: { fromCache: true } })
  });
  await cachedGet.readInitial();
  assert.equal(cachedGet.round(), 0, 'um GET do cache não atualiza a rodada');
  assert.equal(cachedGet.state.currentGameP2, 3);
  cachedGet.publish(serverDocument);
  assert.equal(cachedGet.authoritativeRound(), 0);
  assert.equal(cachedGet.state.currentGameP2, 5);

  const failedGet = liveSeatsFixture(players, { initialRead: Promise.reject(new Error('offline')) });
  await failedGet.readInitial();
  assert.equal(failedGet.events.filter(event => event[0] === 'initial-read-error').length, 1);
  assert.equal(failedGet.state.currentGameP2, 3);
  failedGet.publish(serverDocument);
  assert.equal(failedGet.state.currentGameP2, 5);
  for (const opened of [initialGet, cachedGet, failedGet]) {
    assert.ok(opened.events.every(event => !['snapshot', 'confirm', 'save', 'update'].includes(event[0])));
  }

  const missingLiveState = { status: 'active', casualSeriesAuthority: authority };
  const synchronizationWarnings = fixture => fixture.events
    .filter(event => event[0] === 'notice' && event[1] === 'casual.seriesStateUnavailable').length;

  const loadingAuthority = liveSeatsFixture(players);
  loadingAuthority.publish(missingLiveState);
  loadingAuthority.publish(missingLiveState);
  assert.equal(synchronizationWarnings(loadingAuthority), 1, 'só avisa uma vez enquanto falta placar');
  assert.equal(loadingAuthority.authoritativeRound(), null);
  assert.equal(loadingAuthority.state.currentGameP2, 3);
  await loadingAuthority.window._reiRainhaNextRound();
  assert.ok(loadingAuthority.events.every(event => !['confirm', 'snapshot', 'save', 'update'].includes(event[0])));
  const warningsBeforeRecovery = synchronizationWarnings(loadingAuthority);
  loadingAuthority.publish(serverDocument);
  assert.equal(loadingAuthority.authoritativeRound(), 0);
  assert.equal(loadingAuthority.state.currentGameP2, 5);
  loadingAuthority.publish(missingLiveState);
  assert.equal(synchronizationWarnings(loadingAuthority), warningsBeforeRecovery + 1);
  assert.equal(loadingAuthority.state.currentGameP2, 5);

  const openingWithoutLiveState = liveSeatsFixture(players, {
    initialRead: Promise.resolve({ exists: true, data: () => missingLiveState })
  });
  await openingWithoutLiveState.readInitial();
  openingWithoutLiveState.publish(missingLiveState);
  assert.equal(synchronizationWarnings(openingWithoutLiveState), 1, 'GET e listener compartilham o mesmo aviso');
  assert.equal(openingWithoutLiveState.authoritativeRound(), null);

  const cachedProtected = liveSeatsFixture(players, {
    initialRead: Promise.resolve({ exists: true, data: () => serverDocument, metadata: { fromCache: true } })
  });
  await cachedProtected.readInitial();
  assert.equal(cachedProtected.authoritativeRound(), null);
  assert.equal(cachedProtected.state.currentGameP2, 3);
  assert.equal(synchronizationWarnings(cachedProtected), 0);
  assert.equal(synchronizationWarnings(finishViaListener), 0, 'autoridade anterior recusada não gera alerta');

  const invalidAuthority = liveSeatsFixture(players, {
    authority, initialLiveState:{...live, casualSeriesId:'another-series'}
  });
  await invalidAuthority.window._reiRainhaNextRound();
  assert.equal(invalidAuthority.state.currentGameP1, 6);
  assert.ok(invalidAuthority.events.some(event => event[1] === 'casual.seriesStateUnavailable'));
  assert.ok(invalidAuthority.events.every(event => !['snapshot', 'confirm', 'update', 'save'].includes(event[0])));
  assert.equal(invalidAuthority._applyProtectedReiRainha(authority, live, true), true);

  const spectator = liveSeatsFixture(players, { authority, initialLiveState:live, spectate:true });
  await spectator.window._reiRainhaNextRound();
  assert.ok(spectator.events.every(event => event[0] !== 'confirm'));
  console.log('✓ Placar: identidade por vaga, confirmação protegida e relógio sincronizado sem repetição.');
}


async function checkCasualWriters() {
  const assert = require('node:assert/strict');
  const methods = ['_canWriteCasualPlayers', 'async saveCasualMatch',
    'async updateCasualMatch', 'async claimCasualSlot', 'async leaveCasualMatch'].map(method => {
    const start = db.indexOf('  ' + method + '(');
    const end = db.indexOf('\n  },', start);
    assert.ok(start >= 0 && end > start, method);
    return db.slice(start, end + 5);
  });
  const win = { CasualStatsCore: require('../functions/casual-stats-core.js'), _warn: () => {}, _error: () => {} };
  const writers = new Function('window', 'return ({' + methods.join('\n') + '});')(win);
  const calls = [];
  let current;
  let updateFails = false;
  writers._cleanUndefined = value => value;
  writers.db = {
    collection(name) {
      assert.equal(name, 'casualMatches');
      return {
        add: async payload => { calls.push(['add', payload]); return { id: 'room' }; },
        doc: id => ({
          update: async payload => {
            if (updateFails) throw new Error('Falha simulada na gravação');
            calls.push(['update', id, payload]);
          }
        })
      };
    },
    runTransaction: action => action({
      get: async () => ({ exists: true, data: () => current }),
      update: (ref, payload) => calls.push(['claim', payload])
    })
  };

  const players = [{ uid: 'a', name: 'Alex', team: 1 }, { uid: 'b', name: 'Alex', team: 2 },
    { uid: null, name: 'Convidado', team: 2 }];
  for (const team of [1, 2]) {
    const repeated = { players: [...players, { uid: 'a', team }] };
    assert.equal(await writers.saveCasualMatch(repeated), null);
    assert.equal(await writers.updateCasualMatch('room', repeated), false);
  }
  assert.equal(calls.length, 0);
  assert.equal(await writers.saveCasualMatch({ players }), 'room');
  assert.equal(await writers.updateCasualMatch('room', { players }), true);
  assert.equal(await writers.updateCasualMatch(null, { players }), false);
  updateFails = true;
  assert.equal(await writers.updateCasualMatch('room', { players }), false);
  updateFails = false;
  assert.deepEqual(calls.map(call => call[0]), ['add', 'update']);

  current = { players, playerUids: ['a', 'b'] };
  assert.equal(await writers.claimCasualSlot('room', 2, 'a', 'Alex'), false);
  current = { ...current, players: [...players, { uid: 'a', team: 1 }] };
  assert.equal(await writers.claimCasualSlot('room', 2, 'c', 'Cris'), false);
  assert.equal(calls.filter(call => call[0] === 'claim').length, 0);

  current = {
    participants: [{ uid: 'a' }, { uid: 'a' }, null],
    players: [{ uid: 'a', team: 1 }, { uid: 'a', team: 2 }, { uid: null, team: 2 }]
  };
  assert.equal(await writers.claimCasualSlot('room', 2, 'c', 'Cris'), false);
  assert.equal(calls.filter(call => call[0] === 'claim').length, 0);
  current = { players, playerUids: ['a', 'b'] };
  assert.equal(await writers.claimCasualSlot('room', 2, 'c', 'Cris'), true);
  assert.deepEqual(calls.at(-1)[1].playerUids, ['a', 'b', 'c']);

  current = {
    status: 'active', createdBy: 'a', players, playerUids: ['a', 'visitor', 'b'],
    participants: [{ uid:'a' }, { uid:'visitor' }, { uid:'b' }],
    casualSeriesAuthority: { playerUids: ['a', 'b'] }
  };
  assert.equal(await writers.leaveCasualMatch('room', 'a'), true);
  assert.deepEqual(calls.at(-1)[1], {
    createdBy:'b', playerUids:['b', 'visitor'], participants:[{uid:'visitor'},{uid:'b'}]
  });
  assert.equal(await writers.leaveCasualMatch('room', 'visitor'), true);
  assert.deepEqual(calls.at(-1)[1], { playerUids:['a', 'b'], participants:[{uid:'a'},{uid:'b'}] });
  current = { ...current, playerUids:['a','visitor'], participants:[{uid:'a'},{uid:'visitor'}] };
  assert.equal(await writers.leaveCasualMatch('room', 'a'), true);
  assert.deepEqual(calls.at(-1)[1], { playerUids:['visitor'], participants:[{uid:'visitor'}] });
  assert.equal(current.createdBy, 'a', 'visitante não vira dono do elenco quando o último atleta sai');

  delete win.CasualStatsCore;
  const writesBefore = calls.length;
  assert.equal(await writers.saveCasualMatch({ players }), null);
  assert.equal(await writers.updateCasualMatch('room', { players }), false);
  assert.equal(calls.length, writesBefore);
  const patch = { liveState: { p1: 1 }, playerUids: ['a'], participants: [{ uid: 'a' }] };
  assert.equal(await writers.updateCasualMatch('room', patch), true);
  assert.deepEqual(calls.at(-1), ['update', 'room', patch]);
  const vm = require('node:vm');
  const declarations = ui.match(/^  async function _refreshCasualHistoryAfterWrite\(id, update, hydrate\) \{[\s\S]*?^  \}/gm);
  assert.equal(declarations?.length, 1);
  assert.match(ui, /_refreshCasualHistoryAfterWrite\(_matchIdToUpdate, function\(\) \{[\s\S]*?\}, _afterSave\);/);
  assert.match(ui, /function _afterSave\(savedCasualMatchId\) \{\s*if \(savedCasualMatchId\) _statsSlotWriteConfirmed = true;\s*if \(savedCasualMatchId &&/);
  const refresh = vm.runInNewContext(declarations[0] + '\n_refreshCasualHistoryAfterWrite', { window: win });
  const hydrated = [];
  await refresh('room', async () => true, id => hydrated.push(id));
  await refresh('room', async () => false, id => hydrated.push(id));
  await refresh('room', async () => { throw new Error('Falha simulada'); }, id => hydrated.push(id));
  assert.deepEqual(hydrated, ['room', null, null]);

  console.log('✓ Escritores preservam convidados, homônimos e patches sem roster e recusam UID repetido.');
}

async function checkArchivedRoundReplay() {
  const assert = require('node:assert/strict');
  const part = (first, last) => {
    const start = ui.indexOf(first);
    const end = ui.indexOf(last, start);
    assert.ok(start >= 0 && end > start);
    return ui.slice(start, end);
  };
  const seen = [], reads = [], notices = [];
  const records = [
    { _docId:'rr_room.series.0', status:'finished', result:{winner:1,p1Score:6,p2Score:3}, casualSeriesReceipt:{} },
    { _docId:'rr_room.series.1', status:'finished', result:{winner:0,p1Score:5,p2Score:5}, casualSeriesReceipt:{} },
    { roomCode:'ABCDE', status:'finished', result:{winner:2,p1Score:3,p2Score:6} }
  ];
  const win = { _safeHtml: String, _spCor: String, location: { hash:'' },
    _openCasualMatchReplay: match => { seen.push(match._docId || match.roomCode); return true; },
    FirestoreDB: { db:{ collection:name => {
      assert.equal(name, 'casualMatches');
      return { doc:id => ({ get: async () => {
        reads.push(id);
        const found = records.find(match => match._docId === id);
        return { exists:!!found, data:() => found };
      } }) };
    } } }
  };
  const compiled = new Function('window', 'showNotification',
    part('function _casualHistoryKey(', '// Compartilhado pelo banner') +
    part('  window._buildCasualMatchCardsHtml =', '  // v1.3.32-beta: carrega') +
    part('  window._casualOpenPastMatch =', '  // Drag-and-drop to form teams:') +
    'return {_casualHistoryKey, _cacheCasualPastMatches, _casualCanReplayFromHistory};')(win, title => notices.push(title));
  assert.ok(records.every(compiled._casualCanReplayFromHistory));
  for (const _docId of ['.', '..', 'rr/invalid']) {
    assert.equal(compiled._casualHistoryKey({ ...records[0], _docId }), '');
  }
  assert.equal(compiled._casualCanReplayFromHistory({roomCode:'OLD00', result:{winner:0}}), false);
  compiled._cacheCasualPastMatches([
    records[0],
    { status: 'finished', result: { winner: 1 } },
    records[2],
    { ...records[1], _docId: 'rr/invalid' }
  ]);
  const keys = records.map(compiled._casualHistoryKey);
  assert.deepEqual(Object.keys(win._casualPastMatchesCache), [keys[0], keys[2]]);
  assert.equal(win._casualPastMatchesCache[keys[0]], records[0]);
  assert.equal(win._casualPastMatchesCache[keys[2]], records[2]);
  const html = win._buildCasualMatchCardsHtml(records);
  for (const key of keys) assert.ok(html.includes('data-casual-history-key="' + key + '"'));
  assert.ok(html.includes('>5<'), 'empate confirmado da série exibe placar');
  win._casualOpenPastMatch(keys[0]);
  win._casualOpenPastMatch(keys[1]);
  win._casualOpenPastMatch(keys[2]);
  win._casualOpenPastMatch('round:rr_missing');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, [records[0]._docId, records[2].roomCode, records[1]._docId]);
  assert.deepEqual(reads, [records[1]._docId, 'rr_missing']);
  assert.deepEqual(notices, ['Rodada indisponível']);
  assert.equal(win.location.hash, '');
  console.log('✓ Histórico abre cada rodada pelo ID, inclusive empate, e preserva gatilho antigo pelo código.');
}

checkCasualWriters().then(checkCasualRoomAcknowledgement).then(checkLiveSeatIdentity).then(checkArchivedRoundReplay).then(() => {
  console.log('  ' + pass + ' asserts OK, ' + fail + ' falhas');
  if (fail > 0) process.exitCode = 1;
  else console.log('✅ casual-mesma-pessoa-um-slot-so: OK');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
