#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const { sourceDescriptor, sourceDigest } = require('./operation-source-digest');
const { checkServed, servedRevisionName } = require('./check-served-operation-revision');

const ROOT = path.resolve(__dirname,'..');
const PROJECT = 'scoreplace-app';
const evidencePath = path.join(ROOT,'.claude/tmp/tournament-contingency-emu.json');
const receiptPath = path.join(ROOT,'.claude/tmp/tournament-contingency-writers.json');
const receiptTtl = 15 * 60 * 1000;
const writers = {
  court:['assignMatchCourt','functions-autodraw'],
  score:['applyMatchResult','functions-autodraw'],
  presence:['setTournamentPresence','functions'],
  'presence-wo':['setTournamentPresenceWithWOSubstitution','functions-autodraw'],
  'end-court':['endMatchOnCourt','functions-autodraw']
};
const recovery = {
  'assignmatchcourt-run-recovery':'court',
  'applymatchresult-run-recovery':'score',
  'settournamentpresence-run-recovery':'presence',
  'presencwo-run-recovery':'presence-wo'
};
const serviceFilter = 'metadata.name~"^(sp-op-.*|assignmatchcourt-run-recovery|applymatchresult-run-recovery|settournamentpresence-run-recovery|presencwo-run-recovery)$"';
const regionalName = /^sp-op-(court|score|presence|presence-wo|end-court)-v[123]$/;
const controlName = /^sp-op-control-v[123]$/;

function command(name,args) {
  return execFileSync(name,args,{cwd:ROOT,encoding:'utf8',maxBuffer:16 * 1024 * 1024});
}

function cloud(args) {
  return JSON.parse(command('gcloud',[...args,'--project',PROJECT,'--format=json']));
}

function candidate(service) {
  const name = service.metadata?.name;
  const region = service.metadata?.labels?.['cloud.googleapis.com/location'];
  if (controlName.test(name)) return null;
  const kind = regionalName.exec(name)?.[1] || recovery[name];
  if (!kind || !region) throw new Error('Escritor não catalogado: ' + name);
  const [target,codebase] = writers[kind];
  return {name,region,target,codebase,url:service.status?.url};
}

function withoutDeleteHandler(source) {
  const start = source.indexOf('\nexports.deleteTournament = onCall(');
  assert(start >= 0,'Callable de exclusão ausente.');
  const end = source.indexOf('\n);\n',start);
  assert(end > start,'Fim da callable de exclusão ausente.');
  return source.slice(0,start) + source.slice(end + 4);
}

function currentSources(expectedCommit) {
  const git = args => command('git',args).trim();
  const evidence = JSON.parse(fs.readFileSync(evidencePath,'utf8'));
  const commit = evidence.commit;
  assert(/^[a-f0-9]{40}$/.test(commit) && (!expectedCommit || commit === expectedCommit), 'Commit divergente.');
  assert.equal(git(['status','--porcelain','--','functions','functions-autodraw']),'','Registre as fontes antes de verificá-las.');
  const changed = git(['diff','--name-only',commit,'HEAD','--','functions','functions-autodraw']);
  if (changed) {
    const scope = JSON.parse(fs.readFileSync(path.join(ROOT,'.backend-requerido-modo-quadra.json'),'utf8'));
    assert.equal(scope.sourceCommit,commit);
    assert.equal(changed,'functions/index.js\nfunctions/offline-tournament-delete.js',
      'Houve alterações além da exclusão isolada.');
    assert.equal(git(['rev-parse','HEAD:functions']),scope.mainDeleteTree,
      'Árvore de exclusão sem recibo esperado.');
    assert.equal(withoutDeleteHandler(command('git',['show',commit+':functions/index.js'])),
      withoutDeleteHandler(command('git',['show','HEAD:functions/index.js'])),
      'O conteúdo das outras funções precisa corresponder ao ensaio.');
  }
  command('git',['merge-base','--is-ancestor',commit,'HEAD']);
  assert.equal(evidence.regionalDenied,true,'A recusa do escritor regional ainda precisa ser comprovada.');
  assert.equal(evidence.drainAfterPause,true,'A drenagem após pausar o armamento ainda precisa ser comprovada.');
  assert.equal(evidence.freezeKeepsExclusiveDevice,true,'A exclusividade após congelamento precisa ser comprovada.');
  return {commit,evidence};
}

function expectedKeys() {
  const keys = new Set();
  for (const version of ['v2','v3']) {
    const manifest = path.join(ROOT,'.claude/tmp/operation-regions-manifest-' + version + '.json');
    const rows = JSON.parse(fs.readFileSync(manifest,'utf8'));
    assert.equal(rows.length,version === 'v2' ? 18 : 30,'Manifesto regional incompleto: ' + version);
    rows.filter(row=>regionalName.test(row.name)).forEach(row=>keys.add(row.name+'/'+row.region));
  }
  Object.keys(recovery).forEach(name=>keys.add(name+'/us-east1'));
  return keys;
}

function withoutRoute(service,item) {
  return item.region==='us-west1' && ['sp-op-court-v1','sp-op-court-v3'].includes(item.name) &&
    !item.url && !service.status?.address?.url && !service.status?.traffic?.length &&
    service.status?.conditions?.some(condition=>condition.type==='RoutesReady' &&
      String(condition.status)==='False' && condition.reason==='ProjectInitFailedQuotaExceeded');
}

function serviceInventory() {
  return cloud(['run','services','list','--platform=managed','--filter',serviceFilter]);
}

async function verifyServedRows(rows) {
  async function describe(kind,name,region) {
    const {stdout} = await run('gcloud',['run',kind,'describe',name,'--region',region,
      '--project',PROJECT,'--format=json'],{cwd:ROOT,maxBuffer:16*1024*1024,timeout:30000});
    return JSON.parse(stdout);
  }
  for (let i=0;i<rows.length;i+=6) {
    await Promise.all(rows.slice(i,i+6).map(async row=>{
      const [service,revision] = await Promise.all([
        describe('services',row.name,row.region),describe('revisions',row.revision,row.region)
      ]);
      checkServed(service,revision,row);
    }));
  }
}

function verifyFleet(commit) {
  const expected = expectedKeys();
  const services = serviceInventory();
  const rows = [];
  const failures = [];
  for (const service of services) {
    const item = candidate(service);
    if (!item) continue;
    expected.delete(item.name+'/'+item.region);
    if (withoutRoute(service,item)) continue;
    try {
      const revisionName = servedRevisionName(service);
      const revision = cloud(['run','revisions','describe',revisionName,'--region',item.region]);
      const digest = sourceDigest(item.target,commit,sourceDescriptor(item.codebase,commit,true));
      const row = {...item,revision:revisionName,sourceDigest:digest,image:revision.spec?.containers?.[0]?.image};
      checkServed(service,revision,row);
      rows.push(row);
    } catch (error) {
      failures.push(item.name + '/' + item.region + ' · ' + error.message);
    }
  }
  for (const key of expected) failures.push(key + ' · não encontrado');
  if (failures.length) throw new Error('Escritores ainda sem a proteção verificada:\n' + failures.join('\n'));
  for (const target of Object.values(writers).map(([name])=>name)) {
    assert(rows.some(row=>row.target===target),'Escritor regional ausente: ' + target);
  }
  return rows.sort((a,b) => (a.name + '/' + a.region).localeCompare(b.name + '/' + b.region));
}

function verifyCurrentReceipt() {
  const receipt = JSON.parse(fs.readFileSync(receiptPath,'utf8'));
  const age = Date.now() - receipt.generatedAt;
  assert(receipt.schema===1 && receipt.project===PROJECT && age>=0 && age<=receiptTtl,'Recibo vencido ou inválido.');
  const {commit} = currentSources(receipt.sourceCommit);
  assert.deepEqual(verifyFleet(commit),receipt.writers,'O tráfego mudou após a conferência.');
  return receipt;
}

if (require.main === module) {
  try {
    const {commit} = currentSources();
    const receipt = {schema:1,project:PROJECT,sourceCommit:commit,writers:verifyFleet(commit),generatedAt:Date.now()};
    fs.writeFileSync(receiptPath,JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
    console.log('✓ Proteção verificada em ' + receipt.writers.length + ' escritores regionais.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = {candidate,cloud,command,currentSources,expectedKeys,serviceInventory,verifyCurrentReceipt,verifyFleet,verifyServedRows,withoutDeleteHandler,withoutRoute};
