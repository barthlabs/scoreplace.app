'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../js/views/presence.js'), 'utf8');
assert.equal((source.match(/id="presence-chart"/g) || []).length, 1);
assert.match(source, /<details class="sp-disclosure"[^>]*>' \+\s*'<summary>Movimento do dia<\/summary>' \+\s*'<div id="presence-chart"[^>]*><\/div>' \+\s*'<\/details>'/);
assert.match(source, /document\.getElementById\('presence-chart'\)/);
console.log('✓ presença: gráfico expansível mantém ID único e atualizações');
