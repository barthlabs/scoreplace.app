'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/store.js'), 'utf8');
const blocks = source.slice(source.indexOf('window._templateCache = null;'), source.indexOf('// v2.7.37: é ESTE participante'))
  + source.slice(source.indexOf('window._saveTemplate ='), source.indexOf('window._applyTemplate ='));
const layout = require('../js/tv-layout-core');
const visibility = require('../js/domain/tv-result-visibility');
const server = require('../functions/own-library-core');

for (const directory of ['functions', 'functions-autodraw']) {
  for (const [client, filename] of [['js/domain/tv-result-visibility.js','tv-result-visibility.js'], ['js/tv-layout-core.js','tv-layout-core.js']]) {
    const vendor = path.join(root, directory, 'vendor', filename);
    if (fs.existsSync(vendor) || filename === 'tv-result-visibility.js') {
      assert.deepEqual(fs.readFileSync(vendor), fs.readFileSync(path.join(root, client)));
    }
  }
}
function fixture({ locks = true } = {}) {
  const values = new Map();
  const cloud = [];
  const user = { uid: 'one', email: 'one@example.org' };
  let writes = 0;
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const db = {
    getTemplates: async () => cloud.slice(),
    saveTemplate: async (uid, item) => {
      const data = server.normalizeTemplate(JSON.parse(JSON.stringify(item)));
      if (data.tvLayout != null) data.tvLayout = layout.normalize(data.tvLayout);
      const id = String(++writes);
      cloud.push({ ...data, _id: id, createdAt: '2026-12-01', ownerUid: uid });
      return id;
    }
  };
  const window = { AppStore: { currentUser: user }, FirestoreDB: db, _warn() {},
    ScoreplaceTvLayout: { normalize: value => layout.normalize(JSON.parse(JSON.stringify(value))) }, ScoreplaceTvResultVisibility: visibility };
  vm.runInNewContext(blocks, { window, localStorage: storage, navigator: { locks: locks ? { request: (_, load) => load() } : undefined } });
  return { window, values, cloud, db, user, get writes() { return writes; } };
}

(async () => {
  const a = fixture();
  const legacyLayout = layout.defaults();
  delete legacyLayout.backgroundMode;
  delete legacyLayout.sections.logo;
  const item = { name: 'Modelo', sport: 'Beach Tennis', tvLayout: legacyLayout,
    tvResultVisibility: { hidden: [{ category: "A", phaseIndex: 0 }], version: 1 }, createdAt: '2026-11-01' };
  const key = 'scoreplace_templates_' + a.user.email;
  a.values.set(key, JSON.stringify([item, item]));
  await a.db.saveTemplate(a.user.uid, item);
  await Promise.all([a.window._loadTemplates(), a.window._loadTemplates()]);
  assert.equal(a.writes, 2);
  assert.equal(a.window._getTemplates().length, 2);
  assert.equal(a.values.has(key), false);

  const b = fixture();
  b.values.set(key, JSON.stringify([{ name: 'Primeiro' }, { name: 'Segundo' }]));
  const save = b.db.saveTemplate;
  b.db.saveTemplate = async (uid, template) => template.name === 'Segundo' ? null : save(uid, template);
  await b.window._loadTemplates();
  assert.equal(b.values.has(key), true);
  assert.equal(b.window._getTemplates().length, 2);
  b.db.saveTemplate = save;
  await b.window._loadTemplates();
  assert.equal(b.writes, 2);
  assert.equal(b.values.has(key), false);

  const c = fixture();
  c.values.set(key, JSON.stringify([item]));
  c.db.getTemplates = async () => { throw new Error('offline'); };
  await c.window._loadTemplates();
  assert.equal(c.window._getTemplates().length, 1);
  assert.equal(c.writes, 0);
  assert.equal(c.values.has(key), true);

  let complete;
  const d = fixture();
  d.db.getTemplates = async uid => uid === 'one'
    ? new Promise(resolve => { complete = resolve; })
    : [{ name: 'Outro' }];
  const previous = d.window._loadTemplates();
  await Promise.resolve();
  d.window.AppStore.currentUser = { uid: 'two' };
  await d.window._loadTemplates();
  complete([{ name: 'Privado' }]);
  await previous;
  assert.deepEqual(Array.from(d.window._getTemplates(), x => x.name), ['Outro']);

  const e = fixture();
  await e.window._loadTemplates();
  e.db.saveTemplate = async () => null;
  assert.equal(await e.window._saveTemplate({ name: 'Offline' }), 'local');
  assert.equal(e.values.has('scoreplace_templates_uid_one'), true);
  assert.equal(e.values.has(key), false);
  const lost = fixture();
  const lostSave = lost.db.saveTemplate;
  lost.values.set(key, JSON.stringify([{ name: 'Resposta perdida' }]));
  lost.db.saveTemplate = async (uid, item) => { await lostSave(uid, item); return null; };
  await lost.window._loadTemplates();
  await lost.window._loadTemplates();
  assert.equal(lost.writes, 1);
  assert.equal(lost.values.has(key), false);

  let resolveSave;
  const late = fixture();
  late.cloud.push({ name: 'Visível só em A' });
  await late.window._loadTemplates();
  late.db.saveTemplate = () => new Promise(resolve => { resolveSave = resolve; });
  const pendingSave = late.window._saveTemplate({ name: 'A' });
  late.window.AppStore.currentUser = { uid: 'two' };
  assert.equal(late.window._getTemplates().length, 0);
  resolveSave(null);
  assert.equal(await pendingSave, 'error');
  assert.equal(late.values.has('scoreplace_templates_uid_one'), false);

  const oversized = fixture();
  const huge = { name: 'Local', coverPhotoData: 'x'.repeat(server.MAX_TEMPLATE_BYTES + 1) };
  oversized.values.set(key, JSON.stringify([huge]));
  oversized.db.saveTemplate = async () => null;
  await oversized.window._loadTemplates();
  assert.equal(oversized.window._getTemplates()[0].name, 'Local');
  assert.equal(oversized.values.has(key), true);
  assert.equal(oversized.writes, 0);
  const unlocked = fixture({ locks: false });
  unlocked.values.set(key, JSON.stringify([{ name: 'Sem trava' }]));
  await unlocked.window._loadTemplates();
  assert.equal(unlocked.writes, 0);
  assert.equal(unlocked.window._getTemplates()[0].name, 'Sem trava');
  assert.equal(unlocked.values.has(key), true);

  const deleted = fixture();
  await deleted.window._loadTemplates();
  deleted.db.deleteTemplate = async () => { throw new Error('offline'); };
  assert.equal(await deleted.window._deleteTemplate('tpl_orphan'), true);
  console.log('quick-create-template-account-cache: ok');
})().catch(error => { console.error(error); process.exitCode = 1; });
