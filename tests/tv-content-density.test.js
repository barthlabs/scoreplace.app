'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const core = require('../js/tv-content-density-core');
const serverCore = require('../functions-autodraw/tv-content-density-core');
const expected = {courts:'normal',rankings:'normal',results:'normal',upcoming:'normal'};
assert.deepEqual(core.defaults(), expected);
assert.deepEqual(core.normalize(null), expected);
assert.deepEqual(core.normalize({rankings:'large'}), {...expected,rankings:'large'});
assert.deepEqual(serverCore.normalize({upcoming:'compact'}), {...expected,upcoming:'compact'});
for (const bad of [[], 'large', {courts:'huge'}, {unknown:'compact'}, {rankings:null}, {__proto__:null, courts:'large'}]) {
  assert.throws(() => core.normalize(bad));
}
assert.ok(fs.readFileSync(path.join(root,'js/tv-content-density-core.js')).equals(
  fs.readFileSync(path.join(root,'functions-autodraw/tv-content-density-core.js'))));
const rules = fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
assert.match(rules,/match \/tvPresentation\/\{documentId\}[\s\S]*?allow get: if documentId == 'current'[\s\S]*?canReadTournamentData/);
assert.match(rules,/match \/tvPresentation\/\{documentId\}[\s\S]*?allow list, write: if false/);
const server = fs.readFileSync(path.join(root,'functions-autodraw/index.js'),'utf8');
assert.match(server,/exports\.saveTvContentDensity = onCall/);
assert.match(server,/id\.startsWith\('sb_'\)/);
console.log('✓ densidade da TV: normalização, cópia e fronteira de leitura/escrita');
