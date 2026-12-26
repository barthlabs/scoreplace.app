'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const { tokens, buildIndex, search } = require('../scripts/scoreplace-2027-knowledge.js');
assert.deepEqual(tokens('Rodadas, CLASSIFICAÇÃO e tênis'), ['rodadas', 'classificacao', 'tenis']);
const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-knowledge-'));
try {
  const file = path.join(fixtureDir, 'a.md');
  fs.writeFileSync(file, '# Notificações\nPlacar de tênis\n');
  fs.writeFileSync(path.join(fixtureDir, 'b.md'), '# Banco\nTransações\n');
  fs.symlinkSync('/etc/passwd', path.join(fixtureDir, 'outside'));
  fs.writeFileSync(path.join(fixtureDir, 'private.pdf'), 'not markdown');
  const index = buildIndex(fixtureDir, ['a.md', 'b.md', '../escape.md', 'outside', 'private.pdf']);
  assert.equal(index.length, 2);
  const hit = search('notificacoes placar', index)[0];
  assert.equal(hit.source, 'a.md');
  assert.equal(hit.startLine, 1);
  assert.equal(hit.endLine, 3);
  assert.equal(hit.sha256, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  assert.deepEqual(search('inexistente', index), []);
  fs.writeFileSync(file, '# Rodadas\nNovo conteúdo\n');
  assert.equal(search('rodadas', buildIndex(fixtureDir, ['a.md']))[0].heading, 'Rodadas');
  fs.writeFileSync(file, '# Guia\n```sh\n# comentário\n```\nTexto final\n');
  const fenced = buildIndex(fixtureDir, ['a.md']);
  assert.ok(fenced.every(c => c.heading === 'Guia'));
  const cli = path.resolve(__dirname, '../scripts/scoreplace-2027-knowledge.js');
  assert.equal(spawnSync(process.execPath, [cli]).status, 2);
  const result = JSON.parse(execFileSync(process.execPath, [cli, '--json', 'ScorePlace 2027'], {encoding:'utf8'}));
  assert.equal(result.method, 'bm25-local');
  assert.ok(result.results.length > 0);
} finally {
  fs.rmSync(fixtureDir, { recursive: true, force: true });
}
console.log('Conhecimento ScorePlace 2027: OK');
