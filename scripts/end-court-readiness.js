#!/usr/bin/env node
'use strict';

const { createRequire } = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const backendRequire = createRequire(path.join(root, 'functions-autodraw', 'package.json'));
const { initializeApp, applicationDefault, getApps } = backendRequire('firebase-admin/app');
const { getFirestore, FieldValue } = backendRequire('firebase-admin/firestore');
const { autodrawExports } = require('./backend-publication-core');
const { nextDocument } = require('./end-court-cut-state');
const { verifyServedRows } = require('./check-tournament-contingency-writers');
const { buildReadyDocument } = require('./end-court-readiness-core');
const { digestForCommit } = require('./central-source-digest');
const { sourceDescriptor, sourceDigest } = require('./operation-source-digest');

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

function safeRepoFile(relative) {
  if (!relative || path.isAbsolute(relative)) throw new Error('caminho do manifesto deve ser relativo ao repositório');
  const file = path.resolve(root, relative);
  const rel = path.relative(root, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('manifesto fora do repositório');
  return file;
}

async function main() {
  const [mode, manifestArg, cutId, ...extra] = process.argv.slice(2);
  const maintenance = ['--invalidate','--cancel-cut','--close-cut'].includes(mode);
  if (extra.length || (maintenance && (cutId || (mode !== '--invalidate' && !manifestArg))) ||
      (!maintenance && (mode !== '--ready' || !manifestArg))) {
    throw new Error('uso: --invalidate [UUID] | --ready manifesto [UUID] | --cancel-cut UUID | --close-cut UUID');
  }

  if (!getApps().length) initializeApp({ credential:applicationDefault(), projectId:'scoreplace-app' });
  const db = getFirestore();
  const ref = db.collection('operationRuntimeCapabilities').doc('endMatchOnCourt');
  const before = maintenance ? null : await ref.get();
  async function update(action, id, ready) {
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (before) {
        const unchanged = before.exists === snapshot.exists &&
          (!before.exists || snapshot.updateTime.isEqual(before.updateTime));
        if (!unchanged) throw new Error('Readiness alterada durante a verificação.');
      }
      const next = nextDocument(snapshot.data() || {},action,id,ready,FieldValue.serverTimestamp());
      if (next) tx.set(ref,next);
    });
  }
  if (maintenance) {
    await update(mode.slice(2),manifestArg);
    console.log('✓ readiness indisponível para encerramento em bloco');
    return;
  }

  const requiredManifest = readJson(safeRepoFile(manifestArg));
  const sourceCommit = requiredManifest.backendCommit;
  const receipt = readJson(path.join(root, '.backend-publicado-autodraw-funcoes.json'));
  const exportedNames = autodrawExports(fs.readFileSync(path.join(root, 'functions-autodraw/index.js'), 'utf8'));
  const regionalManifests = {
    v2:readJson(path.join(root, '.claude/tmp/operation-regions-manifest-v2.json')),
    v3:readJson(path.join(root, '.claude/tmp/operation-regions-manifest-v3.json'))
  };
  const regionalDigest = sourceDigest('endMatchOnCourt', sourceCommit,
    sourceDescriptor('functions-autodraw', sourceCommit, true));
  const centralSourceDigest = digestForCommit(sourceCommit, root);
  const publicConfigs = cutId ? {
    v2:readJson(path.join(root,'operation-regions.json')),
    v3:readJson(path.join(root,'operation-regions-v3.json'))
  } : undefined;
  const ready = buildReadyDocument({ requiredManifest, receipt, exportedNames, regionalManifests,
    sourceDigest:regionalDigest, centralSourceDigest, publicConfigs });
  if (cutId) {
    const rows = [...regionalManifests.v2,...regionalManifests.v3].filter(row=>row.target==='endMatchOnCourt');
    await verifyServedRows(rows);
  }
  await update('ready',cutId,ready);
  console.log('✓ readiness habilitada depois de verificar receipt e oito portas v2/v3');
}

if (require.main === module) main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
});

module.exports = { safeRepoFile };
