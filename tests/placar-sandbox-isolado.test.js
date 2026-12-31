'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const phasePendingDecision = require('../functions-autodraw/phase-pending-decision-core.js');

const source = fs.readFileSync('functions-autodraw/index.js', 'utf8');
const start = source.indexOf('async function _aplicaPlacarNaTransacao(');
const end = source.indexOf('// ─── Caixa de saída canônica de placar', start);
assert(start >= 0 && end > start);

const writes = [];
const reads = [];
const calls = [];
const writeContexts = [];
const ref = (path) => ({
  path,
  id: path.split('/').at(-1),
  parent:{id:path.split('/').at(-2)},
  collection: (name) => ({ doc: (id) => ref(path + '/' + name + '/' + (id || 'audit-id')) }),
});
const tx = {
  get: async (target) => { reads.push(target.path); return { exists: !target.path.startsWith('offlineTournamentLocks/'), ref: target, data: () => ({}) }; },
  set: (target) => { writes.push(target.path); },
  delete: (target) => { writes.push(target.path); },
};
const db = {
  collection: (name) => ({ doc: (id) => ref(name + '/' + id) }),
  runTransaction: async (fn) => fn(tx),
};
let activeSandbox = false;
let activeTournament;
const context = {
  HttpsError:class HttpsError extends Error { constructor(code,message,details){super(message);this.code=code;this.details=details;} },
  _contingency:require('../functions-autodraw/tournament-contingency-session'),
  db,
  _assertSandboxDrawOwner: async () => { calls.push('owner'); },
  _leTorneio: async () => activeTournament,
  _antesDoMotor: t => ({ creatorUid:t.creatorUid }),
  _rehearsal: { OWNER_UID:'owner' },
  _enrichParticipantsFromProfiles: () => {},
  _scoreAuditSnapshot: (value) => value,
  _outboxDocIdPart: (value) => value,
  _isTournamentParticipant: () => true,
  _isTournamentAdmin: () => true,
  _hidrataGrupos: () => {},
  _phasePendingDecision: phasePendingDecision,
  assertSurplusMatchMayStartFn: () => {},
  applyResultFn: (t) => { calls.push('motor'); t.matches[0].winner = 'p1'; return { ok: true, outcome: 'applied' }; },
  _reconcileSurplusBeforeWrite: () => {},
  _gravaTorneio: (_tx, target, after, before, writeContext) => {
    calls.push('grava');
    writeContexts.push(writeContext);
    tx.set(target);
    tx.set(target.collection(activeSandbox ? 'resultsSandbox' : 'results').doc('j1'));
    return { clean: {} };
  },
  _scoreAuditPayload: () => ({}),
  _scoreNotificationEvent: () => ({ type: 'score-final' }),
  SCORE_NOTIFICATION_CONSOLIDATION_MS: 0,
  PENDING_SCORE_APPROVAL_MS: 0,
  _slotUidsOf: () => [],
  drawWindow: { _findMatch: (t) => t.matches[0] },
  console,
  Date,
};
vm.runInNewContext(source.slice(start, end), context);

(async () => {
  activeSandbox = true;
  activeTournament = { id: 'sb_test', isSandbox: true, matches: [{ id: 'j1' }] };
  const result = await context._aplicaPlacarNaTransacao(db, 'sb_test', 'j1', { action: 'set-score' },
    { uid: 'owner' }, '', true);
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['owner', 'motor', 'grava']);
  assert.ok(reads.includes('sandboxes/sb_test'));
  assert.ok(writes.length >= 3);
  assert.ok(writes.every((path) => path === 'sandboxes/sb_test' || path.startsWith('sandboxes/sb_test/')));
  assert.ok(writes.includes('sandboxes/sb_test/resultsSandbox/j1'));
  assert.ok(!writes.some((path) => path.includes('/notificationOutbox/') || path.includes('/matchHistory/')));

  reads.length = writes.length = calls.length = 0;
  activeSandbox = false;
  activeTournament = { id: 'tour_test', matches: [{ id: 'j1' }] };
  const production = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action: 'set-score' },
    { uid: 'owner' }, '', false);
  assert.equal(production.ok, true);
  assert.deepEqual(calls, ['motor', 'grava']);
  assert.ok(writes.includes('tournaments/tour_test/results/j1'));
  assert.ok(writes.some((path) => path.includes('/notificationOutbox/')));
  assert.ok(!writes.some((path) => path.includes('/matchHistory/')),
    'placar de torneio não duplica resultado no histórico pessoal');
  reads.length = writes.length = calls.length = 0;
  activeTournament = { id: 'tour_test', matches: [{ id: 'j1' }], testModeEnabled: false };
  for (const source of ['Resultado simulado na quadra: jogo 1', 'Resultado simulado no modo de teste']) {
    const rejected = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action: 'set-score' },
      { uid: 'owner' }, source, false);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.reason, 'test-mode-disabled');
  }
  assert.equal(writes.length, 0, 'simulação com teste desligado não grava nada');
  assert.ok(!calls.includes('motor'));
  activeTournament.testModeEnabled = true;
  const simulated = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action: 'set-score' },
    { uid: 'owner' }, 'Resultado simulado na quadra: jogo 1', false);
  assert.equal(simulated.ok, true, 'simulação continua disponível com o teste ativo');
  activeTournament = { id:'tour_test', creatorUid:'owner', testModeEnabled:true,
    isPublic:false, organizerOnly:true, notificationsMuted:true,
    rehearsal:{state:'active',mode:'preDraw'}, billingContract:{schema:1},
    matches:[{id:'j1'}] };
  const preDrawResult = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action:'set-score' },
    {uid:'owner'}, 'Resultado simulado na quadra: jogo 1', false);
  assert.equal(preDrawResult.ok,true,'ensaio pré-sorteio pode ter chave já criada e gravar placar');
  assert.equal(writeContexts.at(-1).preDrawRehearsalWaiver,true,'criador recebe a exceção existente do ensaio');
  activeTournament.matches[0].winner=null;
  const participantResult = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action:'set-score' },
    {uid:'participant'}, '', false);
  assert.equal(participantResult.ok,true,'participante ainda usa a rota normal de placar');
  assert.equal(writeContexts.at(-1).preDrawRehearsalWaiver,false,'participante não recebe a dispensa da cobrança');
  activeTournament.matches[0].winner=null;
  activeTournament.creatorUid='other';
  await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action:'set-score' },
    {uid:'owner'}, 'Resultado simulado na quadra: jogo 1', false);
  assert.equal(writeContexts.at(-1).preDrawRehearsalWaiver,false,'dono não dispensa cobrança de torneio alheio');
  reads.length = writes.length = calls.length = 0;
  activeTournament = { id: 'tour_test', matches: [{ id: 'j1' }],
    history: [{ seedChoiceAccepted: true, ignoredPendingMatchIds: ['j1'] }] };
  const frozen = await context._aplicaPlacarNaTransacao(db, 'tour_test', 'j1', { action: 'set-score' },
    { uid: 'owner' }, '', false);
  assert.equal(frozen.ok, false);
  assert.equal(frozen.reason, 'phase-seeding-frozen');
  assert.ok(!calls.includes('motor') && !calls.includes('grava'),
    'jogo pendente após congelamento não recebe placar nem escrita');
  console.log('✓ mesmo motor de placar; sandbox isolado e histórico de torneio sem cópia');
})().catch((error) => { console.error(error); process.exitCode = 1; });
