'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { spawnSync } = require('child_process');
const { autodrawExports, checkTargetedPublication, checkRequiredReceipts, validDeltaManifest } = require('../scripts/backend-publication-core');

const root = path.join(__dirname, '..');
const exported = autodrawExports('exports.drawRound = onCall(() => {});\nexports.review = onCall(() => {});\n');
const sha = 'a'.repeat(40);
const manifest = { schema:1, backendCommit:sha, functions:['drawRound'] };
const receipt = { schema:1, entries:{ drawRound:{ backendCommit:sha, deployedAt:'2026-10-17T00:00:00Z', result:'success', mode:'only' } } };
assert(checkTargetedPublication(manifest, receipt, sha, exported).ok);
assert.strictEqual(checkTargetedPublication(manifest, receipt, sha, exported).unverified, 1);
assert(!checkTargetedPublication(manifest, { schema:1, entries:{} }, sha, exported).ok);
assert(!checkTargetedPublication(manifest, { schema:1, entries:{ drawRound:{...receipt.entries.drawRound, backendCommit:'b'.repeat(40)} } }, sha, exported).ok);
assert(!checkTargetedPublication({ ...manifest, functions:[] }, receipt, sha, exported).ok);
assert(!checkTargetedPublication({ ...manifest, functions:['missing'] }, receipt, sha, exported).ok);
assert(!checkTargetedPublication(manifest, receipt, 'b'.repeat(40), exported).ok);
assert(!checkTargetedPublication(manifest, { schema:1, entries:{ drawRound:{...receipt.entries.drawRound, mode:'dry-run'} } }, sha, exported).ok);

// Exercita o CLI real com arquivos, Git e saída em memória. Nenhum recibo ou
// manifesto de produção é escrito para simular o caso posterior à publicação.
const cliSource = fs.readFileSync(path.join(root, 'scripts/check-backend-publicado.js'), 'utf8');
const backendCommit = 'b'.repeat(40);
const historical = 'c'.repeat(40);
const later = 'd'.repeat(40);
const deltaFixture = {
  schema:1, backendCommit, functions:['deliverScoreNotification'],
  requiredReceipts:[
    { backendCommit:historical, functions:['createTournament', 'updateTournamentConfiguration'] },
    { backendCommit:later, functions:['addTournamentPlaceholders'] },
  ],
};
const receiptFixture = { schema:1, entries:Object.fromEntries(
  [deltaFixture, ...deltaFixture.requiredReceipts].flatMap(block => block.functions.map(name =>
    [name, { backendCommit:block.backendCommit, deployedAt:'2026-12-27T00:00:00Z', result:'success', mode:'only' }]
  ))
) };
const legacyFixture = { schema:1, backendCommit:historical, functions:['createTournament'] };
const codeFixture = [...Object.keys(receiptFixture.entries), 'unrelatedFunction'].map(name => 'exports.' + name + ' = 1;').join('\n');
const actualManifest = JSON.parse(fs.readFileSync(path.join(root, '.backend-requerido-autodraw-delta.json'), 'utf8'));

function runGate(options = {}) {
  const files = new Map([
    ['.backend-publicado-rules', sha],
    ['.backend-publicado-autodraw', options.stamp || sha],
    ['.backend-requerido-autodraw.json', JSON.stringify(options.legacy || legacyFixture)],
    ['.backend-publicado-autodraw-funcoes.json', JSON.stringify(options.receipt || receiptFixture)],
    ['index.js', codeFixture],
  ]);
  if (options.version) files.set('version.txt', options.version);
  if (options.main) {
    files.set('.backend-requerido-main.json', JSON.stringify(options.main));
    const mainExports = [options.main, ...(options.main.requiredReceipts || [])].flatMap(block => block.functions);
    files.set('functions/index.js', mainExports.map(name => 'exports.' + name + ' = 1;').join('\n'));
  }
  if (options.mainReceipt) files.set('.backend-publicado-main-funcoes.json', JSON.stringify(options.mainReceipt));
  if (!options.noDelta) {
    files.set('.backend-requerido-autodraw-delta.json',
      options.rawDelta ?? JSON.stringify(options.delta || deltaFixture));
  }
  const output = [];
  const exitSignal = {};
  let status;
  const fixtureModule = {};
  const dependencies = {
    fs: {
      existsSync: file => files.has(path.basename(file)),
      readFileSync(file) {
        const name = file.endsWith(path.join('functions', 'index.js')) ? 'functions/index.js' : path.basename(file);
        if (options.readError && name === '.backend-requerido-autodraw-delta.json') throw Error('EACCES');
        assert(files.has(name), 'arquivo inesperado: ' + name);
        return files.get(name);
      },
    },
    path,
    child_process: { execFileSync(_command, args) {
      if (args[0] === 'rev-parse') return options.mainTree || backendCommit;
      if (args[0] === 'status') return options.mainDirty ? '?? functions/untracked.js' : '';
      if (args[0] === 'log') return sha;
      assert.equal(args[0], 'merge-base');
      if (!options.descendant) throw Error('não é ancestral');
      return '';
    } },
    './backend-publication-core': require('../scripts/backend-publication-core'),
    './autodraw-publication-git': {
      ultimoAutodrawImplantavel: () => backendCommit,
      mesmoAutodrawPublicado: () => !!options.sameTree,
    },
  };
  const load = Object.assign(name => dependencies[name], { main:fixtureModule });
  try {
    vm.runInNewContext(cliSource, {
      require:load, module:fixtureModule, __dirname:path.join(root, 'scripts'),
      console:{ log:message => output.push(message), error:message => output.push(message) },
      process:{ argv:options.argv || [], set exitCode(code) { status = code; }, exit(code) { status = code; throw exitSignal; } },
    });
  } catch (error) {
    if (error !== exitSignal) throw error;
  }
  if (options.argv && status === undefined) status = 0;
  assert.notEqual(status, undefined);
  return { status, diagnostic:output.join('\n') };
}
function rejects(options, expected) {
  const result = runGate(options);
  assert.equal(result.status, 1, result.diagnostic);
  assert.match(result.diagnostic, expected);
}
const missingPlaceholder = { ...receiptFixture, entries:{ ...receiptFixture.entries } };
delete missingPlaceholder.entries.addTournamentPlaceholders;
for (const route of [{stamp:backendCommit}, {descendant:true}, {sameTree:true}, {}]) {
  rejects({ ...route, receipt:missingPlaceholder },
    /requiredReceipts\[1\] @dddddddd: funções sem recibo confirmado: addTournamentPlaceholders/);
  assert.equal(runGate(route).status, 0);
}
const aggregate = runGate({ sameTree:true });
assert.match(aggregate.diagnostic, /NÃO verificadas neste corte: 2 funções/);
const mismatchedLegacy = { ...legacyFixture, backendCommit:later };
rejects({ sameTree:true, legacy:mismatchedLegacy }, /sem recibo confirmado: createTournament/);

// O carimbo integral continua provando o codebase legado mesmo com recibo
// individual posterior ao SHA do delta e sem uma lista de exigências adicionais.
const priorManifest = { ...deltaFixture, requiredReceipts:undefined };
assert.equal(runGate({ delta:priorManifest, stamp:backendCommit }).status, 0);
assert.equal(runGate({ delta:priorManifest, descendant:true }).status, 0);
rejects({ noDelta:true, stamp:backendCommit }, /manifesto delta ausente/);
rejects({ rawDelta:'{', stamp:backendCommit }, /manifesto delta com JSON inválido/);
rejects({ readError:true, descendant:true }, /manifesto delta com JSON inválido/);
rejects({ rawDelta:'null', stamp:backendCommit }, /schema do manifesto delta inválido/);
for (const invalid of [null, {}, [], 'texto', 1]) {
  rejects({ delta:{ ...deltaFixture, requiredReceipts:invalid } }, /schema do manifesto delta inválido/);
}
for (const invalid of [sha.slice(1), sha + 'a', 'x'.repeat(40), sha.toUpperCase()]) {
  rejects({ delta:{ ...deltaFixture, requiredReceipts:[{ backendCommit:invalid, functions:['createTournament'] }] } },
    /requiredReceipts\[0\] @invalid: SHA inválida/);
}
for (const sample of [
  { backendCommit:backendCommit.toUpperCase() }, { functions:[] }, { functions:['missing'] }
]) {
  rejects({ delta:{ ...deltaFixture, ...sample }, stamp:backendCommit }, /schema do manifesto delta inválido/);
}
rejects({ delta:{ ...deltaFixture, requiredReceipts:[{ backendCommit:historical, functions:[] }] } },
  /requiredReceipts\[0\] @cccccccc: .*vazio/);
rejects({ delta:{ ...deltaFixture, requiredReceipts:[{ backendCommit:historical, functions:['missing'] }] } },
  /requiredReceipts\[0\] @cccccccc: .*inexistente/);
rejects({ delta:{ ...deltaFixture, requiredReceipts:[deltaFixture] } },
  /requiredReceipts\[0\] @bbbbbbbb: função repetida: deliverScoreNotification/);
const copiedBlock = deltaFixture.requiredReceipts[0];
rejects({ delta:{ ...deltaFixture, requiredReceipts:[copiedBlock, copiedBlock] } },
  /requiredReceipts\[1\] @cccccccc: função repetida: createTournament/);
rejects({ delta:{ ...deltaFixture, requiredReceipts:[copiedBlock, { ...copiedBlock, backendCommit:later }] } },
  /requiredReceipts\[1\] @dddddddd: função repetida: createTournament/);

// A convergência renova dois recibos do Super 8 e mantém só o de createTournament.
const super8 = {
  createTournament:'1f5a9817dcf4e8c05173a00fb1b5318af8b8a773',
  updateTournamentConfiguration:'1f5a9817dcf4e8c05173a00fb1b5318af8b8a773',
  addTournamentPlaceholders:'37d9f6d4bb814804c1d220e9a96c3022f2027657',
  applyTournamentWO:'ef3f19e6e1f4e18160086cfd0fe4a17301fe497d',
};
const actualTargets = autodrawExports(fs.readFileSync(path.join(root, 'functions-autodraw/index.js'), 'utf8'));
const actualReceipt = JSON.parse(fs.readFileSync(path.join(root, '.backend-publicado-autodraw-funcoes.json'), 'utf8'));
assert(validDeltaManifest(actualManifest, actualTargets));
assert(checkRequiredReceipts(actualManifest, actualReceipt, actualTargets).ok);

const renewalEntry = { backendCommit:actualManifest.backendCommit, deployedAt:'2026-12-28T00:00:00Z', result:'success', mode:'only' };
const simulated = {
  schema:1,
  entries:{
    ...actualReceipt.entries,
    ...Object.fromEntries(actualManifest.functions.map(name => [name, renewalEntry])),
  },
};
const checkRenewal = receipts => checkTargetedPublication(actualManifest, receipts, actualManifest.backendCommit, actualTargets);
assert(checkRenewal(simulated).ok);

for (const [name, historicalCommit] of Object.entries(super8)) {
  const missing = { schema:1, entries:{ ...simulated.entries } };
  delete missing.entries[name];
  if (!actualManifest.functions.includes(name)) {
    const publishedCommit = actualReceipt.entries[name].backendCommit;
    assert(actualManifest.requiredReceipts.some(block =>
      block.backendCommit === publishedCommit && block.functions.includes(name)), name + ' segue exigido pelo recibo anterior');
    assert(checkRequiredReceipts(actualManifest, missing, actualTargets).reason.includes(name));
    const wrong = { ...missing, entries:{ ...missing.entries, [name]:renewalEntry } };
    assert(checkRequiredReceipts(actualManifest, wrong, actualTargets).reason.includes(name));
  } else {
    assert(checkRenewal(missing).reason.includes(name));
    const stale = { ...missing, entries:{ ...missing.entries, [name]:{ ...renewalEntry, backendCommit:historicalCommit } } };
    const oldResult = checkRenewal(stale);
    assert.equal(oldResult.ok, false);
    assert(oldResult.reason.includes(name));
    const duplicate = { ...actualManifest, requiredReceipts:[...actualManifest.requiredReceipts,
      { backendCommit:historicalCommit, functions:[name] }] };
    assert(checkRequiredReceipts(duplicate, simulated, actualTargets).reason.includes('função repetida: ' + name));
  }
}

// O ensaio não pode produzir recibo, mesmo com alvos válidos.
const receiptPath = path.join(root, '.backend-publicado-autodraw-funcoes.json');
const before = fs.existsSync(receiptPath) ? fs.readFileSync(receiptPath) : null;
const dry = spawnSync('bash', ['scripts/deploy-functions.sh', 'autodraw', '--only', 'drawRound', '--dry-run'], { cwd:root, encoding:'utf8' });
assert.strictEqual(dry.status, 0, dry.stderr);
assert(!dry.stdout.includes('--force'), 'export sem retry não deve receber --force');
const after = fs.existsSync(receiptPath) ? fs.readFileSync(receiptPath) : null;
assert.deepStrictEqual(after, before);

const wrapper = fs.readFileSync(path.join(root, 'scripts/deploy-functions.sh'), 'utf8');
assert(!/firebase_args\s*\+=\(.*--force/.test(wrapper), 'o comando de deploy nunca injeta --force');
assert(!wrapper.includes('_batch_needs_retry_force'), 'nenhuma condição pode reabilitar --force');

const retryDry = spawnSync('bash', ['scripts/deploy-functions.sh', 'autodraw', '--only', 'tournamentSummaryMatch', '--dry-run'], { cwd:root, encoding:'utf8' });
assert.strictEqual(retryDry.status, 0, retryDry.stderr);
assert.match(retryDry.stdout, /--only functions:tournamentSummaryMatch(?:\n|$)/);
assert(!retryDry.stdout.includes('--force'), 'nenhum alvo pode contornar o bloqueio de --force');
const mainDry = spawnSync('bash', ['scripts/deploy-functions.sh', 'main', '--only', 'cleanupOldNotifications', '--dry-run'], { cwd:root, encoding:'utf8' });
assert.strictEqual(mainDry.status, 0, mainDry.stderr);
assert(!mainDry.stdout.includes('--force'), 'codebase principal nunca deve receber --force');
const broadDry = spawnSync('bash', ['scripts/deploy-functions.sh', 'autodraw', '--all', '--dry-run'], { cwd:root, encoding:'utf8' });
assert.strictEqual(broadDry.status, 0, broadDry.stderr);
assert(!broadDry.stdout.includes('--force'), 'deploy amplo/recuperação nunca deve receber --force');
const allDry = spawnSync('bash', ['scripts/deploy-functions.sh', 'all', '--all', '--dry-run'], { cwd:root, encoding:'utf8' });
assert.strictEqual(allDry.status, 0, allDry.stderr);
assert(!allDry.stdout.includes('--force'), 'caminho all nunca deve receber --force');
console.log('✓ Carimbo integral, recibos direcionados cumulativos e dry-run do publicador');

// O recibo principal confirma a árvore implantada por nome e não usa o carimbo autodraw.
const mainRequired = JSON.parse(fs.readFileSync(path.join(root, '.backend-requerido-main.json'), 'utf8'));
const quadraScope = JSON.parse(fs.readFileSync(path.join(root, '.backend-requerido-modo-quadra.json'), 'utf8'));
assert.deepStrictEqual(mainRequired.functions, quadraScope.protectedMain);
assert(mainRequired.functions.includes('editCanonicalTournamentSlot'));
assert.deepStrictEqual(mainRequired.requiredReceipts.map(block => block.functions), [[
  'casualLinkOperation', 'casualSeriesOperation',
  'reconcileOwnTrophies', 'backfillAllUserTrophies', 'scheduledTrophyCheck',
  'desfazerFusao', 'syncDiscoveryFeed',
]]);

const mainManifest = { ...mainRequired, backendTree:backendCommit };
const mainReceipt = { schema:1, entries:Object.fromEntries(
  [{...mainManifest, backendCommit}, ...mainManifest.requiredReceipts].flatMap(block =>
    block.functions.map(name => [name, {
      backendTree:block.backendCommit, result:'success', mode:'only', deployedAt:'2026-12-28T00:00:00Z'
    }])
  )
) };
const mainOptions = { version:'3.1.4', main:mainManifest, mainReceipt };
rejects({ ...mainOptions, mainReceipt:null }, /PRINCIPAL: funções sem recibo confirmado/);
rejects({ ...mainOptions, mainTree:historical }, /PRINCIPAL: árvore functions/);
rejects({ ...mainOptions, mainDirty:true }, /PRINCIPAL: functions\/ contém alterações locais/);
const currentEntries = { ...mainReceipt.entries,
  editCanonicalTournamentSlot:{ ...mainReceipt.entries.editCanonicalTournamentSlot, backendTree:historical }
};
rejects({ ...mainOptions, mainReceipt:{ ...mainReceipt, entries:currentEntries } },
  /PRINCIPAL: funções sem recibo confirmado: editCanonicalTournamentSlot/);
const incompleteHistory = { ...mainReceipt.entries };
delete incompleteHistory.desfazerFusao;
rejects({ ...mainOptions, mainReceipt:{ ...mainReceipt, entries:incompleteHistory } },
  /PRINCIPAL: requiredReceipts.*funções sem recibo confirmado: desfazerFusao/);
rejects({ ...mainOptions, main:{ ...mainManifest, requiredReceipts:[] } },
  /PRINCIPAL: schema do manifesto delta inválido/);
const legacyMain = { schema:1, backendTree:backendCommit, functions:mainManifest.functions };
assert.equal(runGate({ ...mainOptions, main:legacyMain }).status, 0);
assert.equal(runGate(mainOptions).status, 0);
const prepareMain = name => runGate({ ...mainOptions,
  argv:['node','check-backend-publicado.js','--preparar-main','functions:' + name]
});
assert.deepStrictEqual(prepareMain('desfazerFusao'),{ status:0, diagnostic:'' });
assert.deepStrictEqual(prepareMain('editCanonicalTournamentSlot'),{ status:0, diagnostic:backendCommit });
for (const version of ['3.0.0', '3.0.1', '10.0.0']) {
  rejects({ version }, /PRINCIPAL: manifesto principal obrigatório/);
}
assert.equal(runGate({ version:'2.9.99' }).status, 0);
console.log('✓ publicação principal exige recibos da árvore final sem alterar o contrato legado');
