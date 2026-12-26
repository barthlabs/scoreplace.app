'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const store = fs.readFileSync('js/store.js', 'utf8');
const start = store.indexOf('// ─── v2.1.43: sentinela');
const end = store.indexOf('// ─── One-time beta cleanup', start);
assert(start >= 0 && end > start);
const window = { location: { hash: '' } };
const context = vm.createContext({ window });
vm.runInContext(store.slice(start, end), context);
const plain = value => JSON.parse(JSON.stringify(value));
assert.deepEqual(plain(window._endFsJourney()), {});
window._startFsJourney();
window.location.hash = '#tournaments/tour_private?email=secret';
window._noteFsReads(3, 'load-all-public');
window.location.hash = '#invite?token=secret';
window._noteFsReads(2, 'private-name');
window.location.hash = '#unknown/private';
window._noteFsReads(1, 'nome-delta');
window._noteFsReads(0, 'load-all-public');
const result = window._endFsJourney();
assert.deepEqual(plain(result), {'tournaments:load-all-public':3, 'invite:outro':2, 'outra:outro':1});
window._startFsJourney();
window._noteFsReads(9, 'load-all-public');
window._startFsJourney();
assert.deepEqual(plain(window._endFsJourney()), {});
assert.equal(result['tournaments:load-all-public'], 3);
const allowed = JSON.parse(store.match(/var _journeyLabels = new Set\((\[[^\n]+\])\);/)[1]);
function jsFiles(dir) {
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => e.isDirectory()
    ? jsFiles(dir + '/' + e.name) : e.name.endsWith('.js') ? [dir + '/' + e.name] : []);
}
for (const file of jsFiles('js')) {
  const content = fs.readFileSync(file, 'utf8');
  for (const line of content.split('\n').filter(l => l.includes('window._noteFsReads('))) {
    if (line.includes('nome + ')) continue;
    const args = line.split('window._noteFsReads(')[1].replace(/mode === 'summary' \? /, '');
    const labels = [...args.matchAll(/'([^']+)'/g)].map(m => m[1]);
    assert(labels.length, file + ': ' + line);
    for (const label of labels) assert(allowed.includes(label), 'Rótulo sem cadastro: ' + label);
  }
}
assert(!/\b(?:fetch|localStorage|sessionStorage|XMLHttpRequest)\b/.test(store.slice(store.indexOf('  // Diagnóstico explícito em memória'), store.indexOf('  window._noteFsReads = function'))));
console.log('Diagnóstico local por jornada verificado.');
