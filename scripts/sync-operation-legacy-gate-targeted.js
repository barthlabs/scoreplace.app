#!/usr/bin/env node
'use strict';

// Atualiza o recibo privado da trava regional após deploy DIRECIONADO das
// callables normais. Não publica nem altera as funções de recuperação.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { servedRevisionName } = require('./check-served-operation-revision');
const { ultimoAutodrawImplantavel } = require('./autodraw-publication-git');

const root = path.join(__dirname, '..');
const manifestPath = path.join(root, '.claude/tmp/operation-legacy-gate-manifest-v2.json');
const receiptPath = path.join(root, '.backend-publicado-autodraw-funcoes.json');
const names = process.argv.slice(2);
const run = (args) => JSON.parse(execFileSync('gcloud', args, { cwd: root, encoding: 'utf8', timeout: 180000 }));

function sync(manifest, receipt, live, targets, backendCommit) {
  if (!Array.isArray(manifest.normal) || manifest.normal.length !== 6 ||
      !Array.isArray(manifest.recovery) || manifest.recovery.length !== 4 ||
      !targets.length || new Set(targets).size !== targets.length) throw Error('escopo ou manifesto inválido');
  const wanted = new Set(targets);
  if (targets.some(name => !manifest.normal.some(row => row.name === name))) throw Error('alvo fora da trava');
  const current = new Map(live.map(row => [String(row.name || '').split('/').pop(), row]));
  const next = structuredClone(manifest);
  for (const row of next.normal) {
    const fn = current.get(row.name);
    if (fn?.state !== 'ACTIVE' || fn.buildConfig?.entryPoint !== row.name || !fn.updateTime)
      throw Error('Function não ativa: ' + row.name);
    if (!wanted.has(row.name)) {
      if (fn.updateTime !== row.updateTime) throw Error('Function fora do escopo mudou: ' + row.name);
      continue;
    }
    const proof = receipt.entries?.[row.name];
    if (proof?.backendCommit !== backendCommit || proof.result !== 'success' || proof.mode !== 'only' ||
        !Number.isFinite(Date.parse(proof.deployedAt))) throw Error('recibo direcionado inválido: ' + row.name);
    if (fn.updateTime === row.updateTime || Date.parse(fn.updateTime) <= Date.parse(row.updateTime) ||
        Date.parse(fn.updateTime) > Date.parse(proof.deployedAt) + 120000)
      throw Error('revisão não corresponde ao deploy direcionado: ' + row.name);
    row.updateTime = fn.updateTime;
  }
  next.targetedRefresh = {
    at: new Date().toISOString(),
    backendCommit,
    names: targets.slice().sort()
  };
  return next;
}

if (require.main === module) {
  try {
    if (execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim())
      throw Error('árvore suja');
    if (!fs.existsSync(manifestPath)) throw Error('manifesto da trava ausente');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    const backendCommit = ultimoAutodrawImplantavel(root);
    if (!backendCommit) throw Error('commit implantável do autodraw ausente');
    const live = run(['functions', 'list', '--project', 'scoreplace-app', '--regions', 'us-central1', '--v2', '--format=json']);
    const next = sync(manifest, receipt, live, names, backendCommit);
    for (const row of manifest.recovery) {
      const service = run(['run', 'services', 'describe', row.name, '--project', 'scoreplace-app',
        '--region', 'us-east1', '--format=json']);
      if (servedRevisionName(service) !== row.revision ||
          service.status?.url !== row.url ||
          service.spec?.template?.spec?.containers?.[0]?.image !== row.image)
        throw Error('recuperação mudou: ' + row.name);
    }
    const temp = manifestPath + '.targeted-next';
    fs.writeFileSync(temp, JSON.stringify(next, null, 2) + '\n');
    fs.renameSync(temp, manifestPath);
    console.log('✓ recibo da trava regional sincronizado somente para: ' + names.join(', '));
  } catch (error) {
    console.error('✗ ' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { sync };
