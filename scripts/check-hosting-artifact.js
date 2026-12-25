#!/usr/bin/env node
/* Confere o único diretório que o Firebase Hosting pode publicar.
 * Fonte e artefato ficam separados: o Hosting não recebe o repositório, e o pacote
 * Capacitor continua sem version.txt para que seu auto-update consulte a rede. */
'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { verify } = require('./check-web-entry-contract');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'www');
const required = ['index.html', 'open.html', 'tv-live.html', 'js/lojas-config.js', 'js/domain/next-match.js',
  'sw.js', 'manifest.json', 'version.txt', 'ext-version.txt', 'operation-regions.json', 'operation-regions-v3.json',
  'native-update-policy.json', 'favicon.ico', '.vite/manifest.json', '.scoreplace-build.json'];
const forbidden = ['tests', 'scripts', 'tools', 'functions', 'functions-autodraw',
  'functions-stripe', 'android', 'ios', 'docs', 'infra', 'node_modules', '.agents', '.codex'];
let checks = 0;
const must = (value, message) => { assert.ok(value, message); checks++; console.log('  ✓ ' + message); };

console.log('──── artefato do Hosting ────');
must(fs.existsSync(OUT), '`www/` foi gerado antes da conferência');
required.forEach((file) => must(fs.existsSync(path.join(OUT, file)), '`www/' + file + '` existe'));
forbidden.forEach((dir) => must(!fs.existsSync(path.join(OUT, dir)), '`www/` não carrega `' + dir + '/`'));
const prototypeDir = path.join('prototypes', 'scoreplace-2027');
const prototypeOut = path.join(OUT, prototypeDir);
const prototypeFiles = ['app.js', 'index.html', 'style.css'];
must(fs.existsSync(prototypeOut) && JSON.stringify(fs.readdirSync(prototypeOut).sort()) === JSON.stringify(prototypeFiles),
  'Hosting contém somente os três arquivos do protótipo');
for (const file of prototypeFiles) {
  must(fs.readFileSync(path.join(prototypeOut, file)).equals(fs.readFileSync(path.join(ROOT, prototypeDir, file))),
    'Protótipo publicado corresponde à fonte: ' + file);
}
must(JSON.stringify(fs.readdirSync(path.join(OUT, 'prototypes')).sort()) === JSON.stringify(['scoreplace-2027']),
  'Outros protótipos não entram no Hosting');
must(fs.readFileSync(path.join(OUT, 'version.txt'), 'utf8') === fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8'),
  '`version.txt` publicado é a versão gerada nesta mesma fonte');
must(fs.readFileSync(path.join(OUT, 'ext-version.txt'), 'utf8') === fs.readFileSync(path.join(ROOT, 'ext-version.txt'), 'utf8'),
  '`ext-version.txt` publicado é a versão gerada nesta mesma fonte');
must(fs.readFileSync(path.join(OUT, 'operation-regions.json'), 'utf8') === fs.readFileSync(path.join(ROOT, 'operation-regions.json'), 'utf8'),
  '`operation-regions.json` publicado é a configuração regional verificada nesta mesma fonte');
must(fs.readFileSync(path.join(OUT, 'operation-regions-v3.json'), 'utf8') === fs.readFileSync(path.join(ROOT, 'operation-regions-v3.json'), 'utf8'),
  '`operation-regions-v3.json` publicado é a configuração regional verificada nesta mesma fonte');
if(fs.existsSync(path.join(ROOT,'.deploy-alignment.json'))) {
  const stamp=JSON.parse(fs.readFileSync(path.join(ROOT,'.deploy-alignment.json'),'utf8'));
  const release=JSON.parse(fs.readFileSync(path.join(OUT,'release.json'),'utf8'));
  must(release.commit===stamp.commit && release.versao===stamp.versao,
    '`release.json` servido identifica o mesmo commit e versão do corte congelado');
}
must(verify(OUT, { log() {}, error(message) { throw new Error(message); } }),
  'o shell do artefato resolve todos os recursos locais e preserva dependências');
console.log('✅ ' + checks + ' verificações — Hosting serve somente o artefato Vite');
