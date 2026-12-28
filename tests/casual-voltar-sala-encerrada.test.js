'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/views/bracket-ui.js'), 'utf8');
const start = source.indexOf('window._renderCasualJoin = function(');
const end = source.indexOf('\n// _closeRound is in bracket-logic.js', start);
assert(start >= 0 && end > start);

async function openRoomAndGoBack(status, uid) {
  const mutations = [];
  const notices = [];
  const removedSessionKeys = [];
  const body = {};
  const header = {};
  const container = { querySelector: () => header };
  let onBack;
  const location = {
    hash: '#casual/QA7K2M',
    replace(hash) { this.hash = hash; }
  };
  const window = {
    _authStateResolved: true,
    AppStore: { currentUser: { uid } },
    location,
    FirestoreDB: {
      db: {},
      loadCasualMatch: async () => ({
        _docId: 'synthetic-room',
        createdBy: 'organizer',
        participants: [{ uid }],
        players: [{ name: 'Equipe A', team: 1 }, { name: 'Equipe B', team: 2 }],
        status,
        result: { winner: 1, summary: '6–4' }
      }),
      cancelCasualMatch: async () => mutations.push('cancel'),
      setActiveCasualRoom: async () => mutations.push('clear profile'),
      leaveCasualMatch: async () => mutations.push('leave')
    },
    _renderBackHeader(options) {
      if (options.onClickOverride) onBack = options.onClickOverride;
      return '';
    },
    _openLiveScoring() {},
    _openCasualMatch() {},
    _casualLeaveMatch() {
      mutations.push('leave');
      location.replace('#dashboard');
    },
    _spCor: value => value,
    _error(message, error) { throw error; }
  };
  vm.runInNewContext(source.slice(start, end), {
    window,
    document: { getElementById: id => id === 'casual-join-body' ? body : null },
    sessionStorage: { removeItem: key => removedSessionKeys.push(key) },
    showNotification: title => notices.push(title),
    _t: key => key
  });

  window._renderCasualJoin(container, 'QA7K2M');
  await Promise.resolve();
  assert.equal(typeof onBack, 'function');
  if (status === 'finished') assert.match(body.innerHTML, /6–4/);
  notices.length = 0;
  onBack();
  assert.equal(location.hash, '#dashboard');
  return { mutations, notices, removedSessionKeys };
}

(async () => {
  for (const status of ['finished', 'active']) {
    for (const uid of ['organizer', 'visitor']) {
      const result = await openRoomAndGoBack(status, uid);
      assert.deepEqual(result.mutations, []);
      assert.deepEqual(result.notices, []);
      assert.deepEqual(result.removedSessionKeys, ['_activeCasualRoom', '_pendingCasualRoom']);
    }
  }
  assert.deepEqual((await openRoomAndGoBack('setup', 'organizer')).mutations, ['cancel', 'clear profile']);
  assert.deepEqual((await openRoomAndGoBack('setup', 'visitor')).mutations, ['leave']);
  console.log('✓ Voltar navega sem cancelar ou sair da partida ativa ou finalizada, e conserva as ações do lobby');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
