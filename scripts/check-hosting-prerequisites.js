#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const gatePath = path.join(root, '.claude/tmp/operation-legacy-gate-manifest-v2.json');
const phaseTiePath = 'functions-autodraw/phase-tie-core.js';

function checkPhaseTieOperations() {
  // Uma decisão com duas vagas muda o contrato de todas as portas que gravam
  // placar ou chamada. Recibos de deploy não bastam quando a fonte avançou.
  const currentBlob = execFileSync('git', ['rev-parse', `HEAD:${phaseTiePath}`],
    { cwd:root, encoding:'utf8' }).trim();
  const blobAt = (commit) => execFileSync('git', ['rev-parse', `${commit}:${phaseTiePath}`],
    { cwd:root, encoding:'utf8' }).trim();
  const receipts = JSON.parse(fs.readFileSync(path.join(root, '.backend-publicado-autodraw-funcoes.json'), 'utf8'));
  const operations = ['applyMatchResult', 'applyQueuedResult', 'assignMatchCourt'];
  const errors = [];
  for (const name of operations) {
    const commit = receipts.entries?.[name]?.backendCommit;
    if (!commit || blobAt(commit) !== currentBlob) errors.push(`${name}: desempate atual não está na Function central`);
  }
  for (const version of ['v2', 'v3']) {
    const file = path.join(root, `.claude/tmp/operation-regions-manifest-${version}.json`);
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const service of [`sp-op-score-${version}`, `sp-op-court-${version}`]) {
      const members = rows.filter(row => row.name === service);
      const expected = version === 'v3' ? 5 : 3;
      if (members.length !== expected || members.some(row => !row.commit || blobAt(row.commit) !== currentBlob)) {
        errors.push(`${service}: desempate atual não está em todas as regiões`);
      }
    }
  }
  return errors;
}

function validateCallables(saved, live) {
  if (!Array.isArray(saved) || saved.length === 0 || !Array.isArray(live)) {
    return ['manifesto ou lista de Functions inválida'];
  }
  const byName = new Map(live.map((row) => [String(row.name || '').split('/').pop(), row]));
  return saved.flatMap((row) => {
    const current = byName.get(row.name);
    if (current?.state === 'ACTIVE' && current.buildConfig?.entryPoint === row.name &&
        current.updateTime === row.updateTime) return [];
    return [row.name + ': recibo da trava regional diverge da Function publicada'];
  });
}

function main() {
  console.log('▸ pré-checagem rápida: convite e trava regional antes da suíte');
  execFileSync(process.execPath, [path.join(__dirname, 'check-invite-functions-published.js')],
    { cwd: root, stdio: 'inherit' });
  if (!fs.existsSync(gatePath)) {
    throw new Error('manifesto da trava regional ausente: ' + gatePath);
  }
  const gate = JSON.parse(fs.readFileSync(gatePath, 'utf8'));
  const live = JSON.parse(execFileSync('gcloud', [
    'functions', 'list', '--project', 'scoreplace-app', '--regions', 'us-central1',
    '--v2', '--format=json',
  ], { cwd: root, encoding: 'utf8', timeout: 180000 }));
  const quadra = fs.existsSync(path.join(root,'.backend-requerido-modo-quadra.json'));
  const required = quadra ? require('./check-quadra-regional-cut').verifyLiveCentral() : gate.normal;
  const errors = validateCallables(required, live).concat(checkPhaseTieOperations());
  if (errors.length) {
    for (const error of errors) console.error('✗ ' + error);
    console.error('  Confira o deploy direcionado e sincronize o recibo regional antes do preflight.');
    process.exitCode = 1;
    return;
  }
  console.log('✓ recibo central e desempate nas rotas de placar/quadra v2 e v3 em dia');
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    console.error('✗ pré-checagem do backend: ' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateCallables };
