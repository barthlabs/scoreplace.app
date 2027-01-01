#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const { verifyCurrentReceipt } = require('./check-tournament-contingency-writers');
const admin = require('../functions/node_modules/firebase-admin');

const PROJECT = 'scoreplace-app';
const SITE = 'https://scoreplace.app';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function verifyPublishedUI(downloaded, source) {
  assert(/SP_CONTINGENCY_WEB_CAPABILITIES\s*=\s*Object\.freeze\(\{\s*enabled:true,\s*wo:true,\s*roster:true,\s*operations:true/.test(source),
    'As quatro capacidades precisam estar habilitadas na fonte aprovada.');
  if (downloaded === source) return;
  // A cópia do Hosting usa as mesmas opções do minificador em vite.config.mjs.
  const compiled = transformSync(source,{
    minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,legalComments:'none',loader:'js'
  }).code;
  assert.equal(createHash('sha256').update(downloaded).digest('hex'),
    createHash('sha256').update(compiled).digest('hex'),
    'A interface servida difere do pacote web aprovado.');
}

async function currentWeb(version) {
  const read = async resource => {
    const response = await fetch(SITE + resource,{cache:'no-store',signal:AbortSignal.timeout(10000)});
    assert(response.ok,'A versão web não pôde ser conferida.');
    return response.text();
  };
  const [deployed,ui,sw] = await Promise.all([
    read('/version.txt'),read('/js/views/tournament-contingency-ui.js?v=' + version),read('/sw.js')
  ]);
  assert.equal(deployed.trim(),version,'A versão web esperada ainda não está no ar.');
  const source = readFileSync(path.join(__dirname,'..','js','views','tournament-contingency-ui.js'),'utf8');
  verifyPublishedUI(ui,source);
  assert(sw.includes("CACHE_NAME = 'scoreplace-v" + version + "'"),'Service worker de outra versão.');
}

async function setAvailability(db,{enabled,operationId,reason,version = null,writerProof = null}) {
  const flag = db.doc('_meta/tournamentContingency');
  const audit = db.collection('offlineTournamentAvailabilityAudit').doc(operationId);
  const action = {schema:1,enabled,drainExisting:true,reason,version,writerProof};
  return db.runTransaction(async tx => {
    const existing = (await tx.get(audit)).data();
    if (existing) {
      const {at,...previous} = existing;
      assert.deepEqual(previous,action,'O identificador já foi usado em outra ação.');
      return 'repeated';
    }
    tx.set(flag,action);
    tx.create(audit,{...action,at:new Date()});
    return 'confirmed';
  });
}

async function main() {
  const [mode,operationId,versionOrReason,...rest] = process.argv.slice(2);
  assert(['--enable','--drain'].includes(mode) && UUID.test(operationId || ''),
    'Use --enable UUID VERSÃO MOTIVO ou --drain UUID MOTIVO.');
  const enabled = mode === '--enable';
  const version = enabled ? versionOrReason : null;
  const reason = (enabled ? rest : [versionOrReason,...rest]).join(' ').trim();
  assert(reason.length >= 20 && reason.length <= 300,'Informe o motivo da publicação ou da pausa.');
  assert(process.env.GOOGLE_APPLICATION_CREDENTIALS,'Use a credencial persistente de publicação do ScorePlace.');
  assert(!process.env.FIRESTORE_EMULATOR_HOST,'Este comando de publicação exige o Firestore de produção.');
  let writerProof = null;
  if (enabled) {
    assert(/^\d+\.\d+\.\d+$/.test(version),'Versão web inválida.');
    require('./check-quadra-regional-cut').verifyLiveCentral();
    await currentWeb(version);
    writerProof = createHash('sha256').update(JSON.stringify(verifyCurrentReceipt())).digest('hex');
  }
  admin.initializeApp({projectId:PROJECT});
  const action = await setAvailability(admin.firestore(),{enabled,operationId,reason,version,writerProof});
  console.log(action === 'repeated' ? '✓ A ação já havia sido aplicada.' :
    enabled ? '✓ Novas reservas habilitadas.' : '✓ Novas reservas pausadas, sessões existentes ainda sincronizam.');
}

if (require.main === module) {
  main().catch(error=>{ console.error(error.message); process.exitCode=1; });
}

module.exports = {setAvailability,verifyPublishedUI};
