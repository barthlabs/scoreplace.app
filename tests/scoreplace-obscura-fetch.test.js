'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateUrl, fetchPage } = require('../scripts/scoreplace-obscura-fetch.cjs');
assert.equal(validateUrl('https://example.org/page'), 'https://example.org/page');
for (const url of [
  'http://example.org', 'file:///etc/passwd', 'https://user@example.org',
  'https://user:pass@example.org', 'https://example.org:8443',
  'https://localhost', 'https://localhost.', 'https://a.localhost',
  'https://127.0.0.1', 'https://2130706433', 'https://0x7f000001',
  'https://0177.0.0.1', 'https://169.254.169.254',
  'https://[::1]', 'https://[::ffff:127.0.0.1]',
  'https://example.org/' + 'x'.repeat(2048)
]) assert.throws(() => validateUrl(url), undefined, url);
assert.throws(() => fetchPage('https://example.org', ''), /SP_OBSCURA_BIN/);
assert.throws(() => fetchPage('https://example.org', 'relative'), /SP_OBSCURA_BIN/);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-obscura-test-'));
try {
  const bin = path.join(dir, 'mock');
  fs.writeFileSync(bin, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  const result = fetchPage('https://example.org/page', bin);
  assert.match(result.text, /^fetch\nhttps:\/\/example.org\/page\n--dump\nmarkdown\n--quiet\n--timeout\n25/);
  assert.equal(result.truncated, false);
  fs.writeFileSync(bin, '#!/bin/sh\nexit 2\n');
  assert.throws(() => fetchPage('https://example.org', bin), /falhou/);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log('✓ Obscura: validação de URL e execução isolada com binário simulado');
