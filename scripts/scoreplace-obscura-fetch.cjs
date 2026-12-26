#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

function validateUrl(input) {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('URL ausente ou longa demais.');
  let url;
  try { url = new URL(input); } catch { throw new Error('URL inválida.'); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const literal = host.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      net.isIP(literal) || !host.includes('.') ||
      /(^|\.)(localhost|local|internal|lan|home)$/.test(host)) {
    throw new Error('Use uma URL HTTPS pública, sem credenciais ou porta alternativa.');
  }
  return url.href;
}

function fetchPage(input, binary = process.env.SP_OBSCURA_BIN) {
  const url = validateUrl(input);
  if (!binary || !path.isAbsolute(binary)) throw new Error('Configure SP_OBSCURA_BIN com um caminho absoluto confiável.');
  fs.accessSync(binary, fs.constants.X_OK);
  const result = spawnSync(binary, ['fetch', url, '--dump', 'markdown', '--quiet', '--timeout', '25'], {
    cwd: os.tmpdir(), env: { PATH: '/usr/bin:/bin' }, shell: false,
    timeout: 35000, maxBuffer: 1024 * 1024, encoding: 'buffer', windowsHide: true
  });
  if (result.error || result.status !== 0) throw new Error('Obscura falhou ou excedeu o limite de tempo ou saída.');
  const output = result.stdout || Buffer.alloc(0);
  const limit = 128 * 1024;
  return { text: output.subarray(0, limit).toString('utf8'), truncated: output.length > limit };
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Uso: node scripts/scoreplace-obscura-fetch.cjs URL');
    const result = fetchPage(process.argv[2]);
    process.stdout.write(result.text);
    if (result.truncated) process.stderr.write('\nSaída truncada em 128 KiB.\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
module.exports = { validateUrl, fetchPage };
