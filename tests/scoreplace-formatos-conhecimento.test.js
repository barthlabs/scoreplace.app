'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { SOURCES, buildIndex, search } = require('../scripts/scoreplace-2027-knowledge');
const skill = '.agents/skills/scoreplace-formatos-conhecimento/SKILL.md';
const policy = 'docs/scoreplace-2027-formatos.md';
for (const source of SOURCES) {
  assert.equal(path.extname(source), '.md');
  assert(!path.isAbsolute(source) && !source.split('/').includes('..'));
  assert(fs.statSync(path.join(root, source)).isFile());
}
const chunks = buildIndex();
assert(chunks.every(c => SOURCES.includes(c.source)));
const hits = search('formatos documentação Markdown PDF Excel DOCX', chunks);
assert(hits.some(h => h.source === skill));
assert(hits.some(h => h.source === policy));
for (const [file, target] of [
  ['.agents/skills/scoreplace-agente-universal/SKILL.md', skill],
  ['docs/scoreplace-2027-conhecimento.md', skill],
  ['docs/scoreplace-2027-conhecimento.md', policy],
  [skill, policy]
]) {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  const links = [...content.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  assert(links.some(link => path.resolve(root, path.dirname(file), link) === path.join(root, target)));
}
assert(fs.readFileSync(path.join(root, 'tests/run-unit.js'), 'utf8').includes("'tests/scoreplace-formatos-conhecimento.test.js'"));
console.log('✓ formatos: fontes Markdown, recuperação, links e registro da suíte');
