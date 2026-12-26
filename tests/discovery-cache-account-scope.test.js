'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const root = path.join(__dirname, '..');
const auth = fs.readFileSync(path.join(root, 'js/views/auth.js'), 'utf8');
const db = fs.readFileSync(path.join(root, 'js/firebase-db.js'), 'utf8');
const explore = fs.readFileSync(path.join(root, 'js/views/explore.js'), 'utf8');

const start = auth.indexOf('window._clearDiscoveryCache = function () {');
const end = auth.indexOf('\n};', start);
assert(start > -1 && end > start, 'limpeza da descoberta existe');
const items = new Map([
  ['scoreplace_discoverable_v1_old', '{"users":["old"]}'],
  ['scoreplace_discoverable_v1_new', '{"users":["new"]}'],
  ['scoreplace_totalPessoas_old', '5'],
  ['unrelated', 'keep'],
]);
const localStorage = {
  get length() { return items.size; },
  key(index) { return Array.from(items.keys())[index] || null; },
  removeItem(key) { items.delete(key); },
};
const window = { _invitableUsersCache: { uid: 'old' }, _exploreInvitableCache: ['old'], _exploreInvitableCacheUid: 'old' };
vm.runInNewContext(auth.slice(start, end + 3), { window, localStorage });
window._clearDiscoveryCache();
assert.strictEqual(window._invitableUsersCache, null);
assert.strictEqual(window._exploreInvitableCache, null);
assert.strictEqual(window._exploreInvitableCacheUid, '');
assert.deepStrictEqual(Array.from(items.entries()), [['unrelated', 'keep']]);
assert(auth.includes("if (typeof window._clearDiscoveryCache === 'function') window._clearDiscoveryCache();"), 'logout limpa o cache');
assert(db.includes('scopedCache.uid === viewerUid'), 'cache de rede confere a conta');
assert(db.includes("!== viewerUid) return []"), 'resposta atrasada de outra conta é descartada');
assert(explore.includes("'scoreplace_discoverable_v1_' + String(myUid || '')"), 'persistência usa UID');

function exploreFunction(name) {
  const start = explore.indexOf('function ' + name + '(');
  const end = explore.indexOf('\n}', start);
  assert(start >= 0 && end > start, name + ' existe');
  return explore.slice(start, end + 2);
}

async function completeExploreSearch(switchAccount) {
  const results = { isConnected: true, style: {} };
  const writes = [], renders = [];
  let resolveDirectory;
  const directory = new Promise(resolve => { resolveDirectory = resolve; });
  const view = {
    AppStore: { currentUser: { uid: 'old' } },
    _filterBarState: { explorePeople: { search: 'Ana' } },
    FirestoreDB: { listInvitableUsers: () => directory },
  };
  const context = vm.createContext({
    window: view,
    document: { getElementById: () => results },
    localStorage: { getItem: () => null, setItem: key => writes.push(key) },
    _dedupeAgainstRelationships: users => users,
    _continueSearchRender: users => renders.push(...users.map(user => user.displayName)),
  });
  vm.runInContext([
    exploreFunction('_normalizeExploreText'),
    exploreFunction('_performUserSearch'),
    "_performUserSearch('Ana', 'old', [], [], []);",
  ].join('\n'), context);
  if (switchAccount) view.AppStore.currentUser = { uid: 'new' };
  resolveDirectory([{ uid: 'p', displayName: 'Ana Fictícia' }]);
  await new Promise(resolve => setImmediate(resolve));
  return { writes, renders, cache: view._exploreInvitableCache };
}

(async () => {
  assert.deepStrictEqual(await completeExploreSearch(true), {
    writes: [], renders: [], cache: null,
  }, 'a consulta anterior não atualiza resultados nem cache depois da troca de conta');
  const sameAccount = await completeExploreSearch(false);
  assert.deepStrictEqual(sameAccount.writes, ['scoreplace_discoverable_v1_old']);
  assert.deepStrictEqual(sameAccount.renders, ['Ana Fictícia']);
  assert.strictEqual(sameAccount.cache[0].uid, 'p');
  console.log('✓ descoberta: cache isolado, resposta atrasada descartada e busca na mesma conta preservada');
})().catch(error => { console.error(error); process.exitCode = 1; });
