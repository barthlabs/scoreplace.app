'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const client = fs.readFileSync('js/views/bracket.js', 'utf8');
const server = fs.readFileSync('functions-autodraw/index.js', 'utf8');
const start = server.indexOf("exports.assignMatchCourt = onCall({ invoker: 'public' }");
const end = server.indexOf('// ─── Atribuições da análise', start);
assert(start >= 0 && end > start);
let nowIso = '2026-10-20T18:00:00.000Z';
class TestDate extends Date {
  constructor(value) { super(value === undefined ? nowIso : value); }
  static now() { return Date.parse(nowIso); }
}
const HttpsError = class extends Error { constructor(code, message) { super(message); this.code = code; } };
const paths = [], saved = [], courtStates = new Map(), releases = new Map(), receipts = new Map();
const runtimeCapability = { ready:true, sourceDigest:'a'.repeat(64), centralSourceDigest:'b'.repeat(64) };
const deleted = Symbol('delete-field');
let autoId = 0;
let tournament, ownerProfile = null, isAdmin = true;
const context = {
  _drawCheckpoint: require('../functions-autodraw/tournament-draw-checkpoint.js'),
  _contingency:require('../functions-autodraw/tournament-contingency-session'),
  exports: {}, onCall: (...args) => args.at(-1), HttpsError,
  db: {
    collection: collection => ({ doc: id => { const path = collection + '/' + id; const ref = {
      path, id, parent:{id:collection}, collection: child => ({ doc: childId => ({ path: path + '/' + child + '/' + (childId || 'auto-' + (++autoId)) }) })
    }; paths.push(ref.path); return ref; } }),
    runTransaction: async fn => { let wrote = false; return fn({ get: async ref => {
      if (wrote) throw new Error('Firestore transaction read after write');
      return ref.path.startsWith('users/')
      ? { exists: !!ownerProfile, data: () => ownerProfile }
      : ref.path === 'operationRuntimeCapabilities/endMatchOnCourt' ? { exists:true, data: () => runtimeCapability }
      : ref.path.includes('/courtState/') ? { exists: courtStates.has(ref.path), data: () => courtStates.get(ref.path) }
      : ref.path.includes('/courtReleases/') ? { exists: releases.has(ref.path), data: () => releases.get(ref.path) }
      : ref.path.includes('/operationReceipts/') ? { exists: receipts.has(ref.path), data: () => receipts.get(ref.path) }
      : { exists: !ref.path.startsWith('offlineTournamentLocks/'), ref }; },
      set: (ref, data) => { wrote = true; courtStates.set(ref.path, { ...(courtStates.get(ref.path) || {}), ...data }); },
      update: (ref, ...values) => { wrote = true; const data = { ...(courtStates.get(ref.path) || {}) };
        for (let i = 0; i < values.length; i += 2) { const field = values[i], value = values[i + 1];
          if (field.segments) { const [parent, key] = field.segments; data[parent] = { ...(data[parent] || {}) };
            if (value === deleted) delete data[parent][key]; else data[parent][key] = value;
          } else data[field] = value;
        } courtStates.set(ref.path, data); },
      create: (ref, data) => { wrote = true; (ref.path.includes('/operationReceipts/') ? receipts : releases).set(ref.path, data); },
      delete: ref => { wrote = true; courtStates.delete(ref.path); } }); }
  },
  drawWindow: {
    _findMatch: (t, id) => t.matches.find(m => m.id === id),
    _collectAllMatches: t => t.matches,
    _clearTournamentDraw: t => { t.matches = []; },
    _matchHasRealPlay: () => false,
    ScoreplaceNextMatch: { conflictsWithActive: () => false }
  },
  _assertSandboxDrawOwner: async () => {},
  _leTorneio: async () => tournament,
  _isTournamentAdmin: () => isAdmin,
  _antesDoMotor: () => ({}),
  _gravaTorneio: (_tx, _ref, t) => { saved.push(JSON.stringify(t.matches)); return { clean: {} }; },
  _drawFail: (code, message) => new HttpsError(code, message),
  _courtOccupancy: require('../js/domain/court-occupancy.js'),
  _phaseCallOrder: require('../js/domain/phase-call-order.js'),
  _activateOfficialPhasePlanOnCall: () => [],
  _reconcileOfficialPhasePlan: () => {},
  ScoreplaceRefereeRoster: { sanitizeAll: value => value || [] },
  FieldValue: { increment: n => n, delete: () => deleted },
  FieldPath: class { constructor(...segments) { this.segments = segments; } },
  _operationReceipt: require('../functions-autodraw/operation-receipt-core.js'),
  _operationProtocolGuard: async () => {},
  _rehearsal: require('../functions-autodraw/tournament-rehearsal.js'),
  _matchTiming: require('../js/domain/match-timing.js'),
  _monarchCourtSeries: require('../functions-autodraw/monarch-court-series.js'),
  _monarchSeriesGroup: require('../functions-autodraw/vendor/monarch-series-group.js'),
  _courtCapabilityDigest: { digestFor: () => 'b'.repeat(64) },
  _courtReadinessDigests: require('../functions-autodraw/court-readiness-digests'),
  process: { env:{ SP_SOURCE_DIGEST:'a'.repeat(64) } },
  __dirname:'functions-autodraw',
  _agenda: require('../functions-autodraw/agenda-core.js'),
  _phaseTieCourts: require('../functions-autodraw/phase-tie-courts.js'),
  Date: TestDate, Intl, Number, String, Array, Set, console
};
const helperStart = server.indexOf('async function _fusoDoEvento(');
const helperEnd = server.indexOf('/* ── L6.R1', helperStart);
assert(helperStart >= 0 && helperEnd > helperStart);
vm.runInNewContext(server.slice(helperStart, helperEnd), context);
vm.runInNewContext(server.slice(start, end), context);
const resetStart = server.indexOf('exports.resetTournamentToEnrollment = onCall(');
const resetEnd = server.indexOf('// ─── Rodada extra manual', resetStart);
assert(resetStart > 0 && resetEnd > resetStart);
vm.runInNewContext(server.slice(resetStart, resetEnd), context);
const callable = context.exports.assignMatchCourt;
const endOnCourt = context.exports.endMatchOnCourt;
const resetToEnrollment = context.exports.resetTournamentToEnrollment;
const request = (id, matchId, court, confirmCall = false) => ({ auth: { uid: 'owner' }, data: {
  tournamentId: id, sandbox: id.startsWith('sb_'), matchId, court, confirmCall
} });
const game = (id, court, scheduledAt = '2026-10-22T21:00:00.000Z') => ({ id, court, scheduledAt });

(async () => {
  const browser = { window: { _callCF: async (_name, data) => ({ data: { ok: true, ...data } }) } };
  const clientStart = client.indexOf('window._assignMatchCourt = function');
  const clientEnd = client.indexOf('window._spFormatElapsed = function', clientStart);
  assert(clientStart >= 0 && clientEnd > clientStart);
  vm.runInNewContext(client.slice(clientStart, clientEnd), browser);
  assert.equal((await browser.window._assignMatchCourt('sb_test', 'j1', 'Quadra 4')).sandbox, true);
  assert.equal((await browser.window._assignMatchCourt('tour_test', 'j1', 'Quadra 4')).sandbox, false);

  tournament = { timeZone: 'America/Sao_Paulo', callTime: 5, courtNames: ['Quadra 4', 'Quadra 5'], matches: [game('j1', 'Quadra 4')] };
  await callable(request('sb_test', 'j1', 'Quadra 4', true));
  assert.equal(paths.at(-1), 'sandboxes/sb_test');
  assert.ok(tournament.matches[0].courtCalledAt, 'sandbox pode simular antes do evento');
  tournament.matches[0] = game('j1', 'Quadra 4');
  const savesBeforeEarlyCall = saved.length;
  await callable(request('tour_test', 'j1', 'Quadra 4', true));
  assert.equal(saved.length, savesBeforeEarlyCall + 1, 'organizador pode chamar antes da data prevista durante os testes');
  assert.deepEqual(paths.slice(-2), ['tournaments/tour_test','offlineTournamentLocks/tour_test']);
  const concentratedPlan = require('./fixtures/camis-interleaved-plan.js');
  tournament.scheduleWindow = { interleavedPlan: concentratedPlan };
  tournament.matches[0] = { ...game('j1', 'Quadra 4'), category:'Fem Diamante', phaseIndex:0 };
  await callable(request('tour_test', 'j1', 'Quadra 4', true));
  assert.ok(tournament.matches[0].courtCalledAt,
    'grade concentrada aceita o início real antes do dia previsto na primeira etapa');
  delete tournament.scheduleWindow;
  tournament.matches[0] = game('j1', 'Quadra 4');
  const developer = context._rehearsal.OWNER_UID;
  const developerCall = (matchId = 'j1', court = 'Quadra 4') => ({ auth: { uid: developer }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId, court, confirmCall: true
  } });
  tournament.creatorUid = developer;
  tournament.rehearsal = { state: 'active' };
  await callable(developerCall());
  assert.ok(tournament.matches[0].courtCalledAt);
  tournament.matches.push(game('j2', 'Quadra 5'));
  await assert.rejects(callable(developerCall('j2', 'Quadra 4')),
    e => e.code === 'failed-precondition' && /Quadra ocupada/.test(e.message),
    'chamada em quadra ocupada exige escolha livre ou troca explícita');
  assert.equal(courtStates.get('tournaments/tour_test/courtState/main').released?.j1, undefined,
    'chamada recusada preserva o jogo que já está na quadra');
  tournament.matches[1] = game('j2', 'Quadra 5');
  const originalConflictCheck = context.drawWindow.ScoreplaceNextMatch.conflictsWithActive;
  context.drawWindow.ScoreplaceNextMatch.conflictsWithActive = () => true;
  await assert.rejects(callable(developerCall('j2', 'Quadra 5')),
    e => e.code === 'failed-precondition' && /já está em quadra/.test(e.message),
    'ensaio não permite chamar atleta já em quadra');
  context.drawWindow.ScoreplaceNextMatch.conflictsWithActive = originalConflictCheck;
  tournament.matches.pop();
  tournament.matches[0] = game('j1', 'Quadra 4');
  delete tournament.rehearsal;
  delete tournament.creatorUid;
  courtStates.delete('tournaments/tour_test/courtState/main');
  assert.match(client, /var _callAllowedToday = true, _callDayMessage = '';/,
    'card não bloqueia o OK pela data programada');
  await assert.rejects(callable({ auth: { uid: 'owner' }, data: {
    tournamentId: 'sb_test', sandbox: false, matchId: 'j1', court: 'Quadra 4'
  } }), e => e.code === 'not-found');

  nowIso = '2026-10-22T02:59:59.000Z';
  await callable(request('tour_test', 'j1', 'Quadra 4', true));
  assert.ok(tournament.matches[0].courtCalledAt, 'chamada pode começar antes do dia local programado');

  tournament.matches.push(game('j2', 'Quadra 5', '2026-10-22T22:00:00.000Z'));
  await callable(request('tour_test', 'j2', 'Quadra 4'));
  assert.equal(tournament.matches[1].court, 'Quadra 4', 'seletor pode preparar quadra ainda ocupada');
  assert.equal(tournament.matches[1].courtCalledAt, undefined, 'seleção isolada não encerra o jogo anterior');
  await assert.rejects(callable(request('tour_test', 'j2', 'Quadra 4', true)),
    e => e.code === 'failed-precondition' && /Quadra ocupada/.test(e.message),
    'chamada não substitui o jogo que ainda ocupa a quadra');
  assert.equal(tournament.matches[1].court, 'Quadra 4', 'atribuição anterior permanece sem chamada');
  assert.equal(tournament.matches[0].resultAt, undefined, 'liberação não fabrica resultado');
  assert.equal(courtStates.get('tournaments/tour_test/courtState/main').released?.j1, undefined,
    'chamada recusada não libera a quadra nem envia jogo a placares pendentes');

  tournament.matches = [game('next-after-tie', 'Quadra 5')];
  tournament.phaseTieDecisions = { 1: { groupA: { matches: [{
    id: 'tie-15A', court: 'Quadra 4', courtCalledAt: nowIso,
    p1: { key: 'athlete-a' }, p2: { key: 'athlete-b' }
  }] } } };
  await assert.rejects(callable(request('tour_test', 'next-after-tie', 'Quadra 4', true)),
    e => e.code === 'failed-precondition' && /Quadra ocupada/.test(e.message),
    'chamada não substitui desempate ainda em quadra');
  assert.equal(courtStates.get('tournaments/tour_test/courtState/main').released?.['tie-15A'], undefined,
    'desempate continua na quadra após chamada recusada');
  delete tournament.phaseTieDecisions;

  tournament.matches = [game('release-prod', 'Quadra 4'), game('follow-prod', 'Quadra 5')];
  tournament.matches[0].courtCalledAt = nowIso;
  const beforeRelease = JSON.stringify(tournament.matches);
  const productionRelease = await endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'release-prod', operationId:'a1090ce4-e8e4-4db3-a058-4cf36407c643'
  } });
  assert.equal(productionRelease.changed, true);
  assert.equal(JSON.stringify(tournament.matches), beforeRelease, 'Encerrado em produção não altera jogo nem placar');
  assert.ok(courtStates.get('tournaments/tour_test/courtState/main').released['release-prod']);
  await callable(request('tour_test', 'follow-prod', 'Quadra 4', true));
  assert.equal(tournament.matches[1].court, 'Quadra 4', 'produção pode chamar próximo jogo para quadra liberada');
  assert.equal((await endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'release-prod', operationId:'b2090ce4-e8e4-4db3-a058-4cf36407c643'
  } })).changed, false, 'liberação repetida não cria novo estado');

  const monarchGame = (id, num, court, called, group = 'A1') => Object.assign(game(id, court), {
    isMonarch:true, isTieBreak:false, category:'Fem A', phaseIndex:0, round:'Rodada 1',
    monarchGroup:group, _gameNum:num, ...(called ? { courtCalledAt:nowIso, startedAt:nowIso } : {})
  });
  tournament.scheduleWindow = { days:[{ day:'2026-10-22' }] };
  tournament.matches = [monarchGame('block-1', 1, 'Quadra 4', true),
    monarchGame('block-2', 2, 'Quadra 5', false), monarchGame('block-3', 3, 'Quadra 6', false)];
  const seriesRevision = 0;
  const seriesMode = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-1', action:'series-mode', enabled:true, expectedRevision:seriesRevision, operationId:'25359ec0-57d6-48d4-9c50-b549b35e7fe8' } });
  assert.equal(seriesMode.enabled, true, 'preferência é persistida pela callable');
  const configuredBlockState = courtStates.get('tournaments/tour_test/courtState/main');
  assert.deepEqual(JSON.parse(JSON.stringify(configuredBlockState.monarchEndWholeBlockByMatch)),
    { 'block-1':true, 'block-2':true, 'block-3':true }, 'toggle grava a preferência só nos jogos desta série');
  assert.equal(configuredBlockState.monarchEndWholeBlock, undefined, 'configuração nova não usa estado global');
  tournament.matches.push(monarchGame('block-b1-1', 4, 'Quadra 7', true, 'B1'),
    monarchGame('block-b1-2', 5, 'Quadra 8', false, 'B1'), monarchGame('block-b1-3', 6, 'Quadra 9', false, 'B1'));
  const independentMode = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-b1-1', action:'series-mode', enabled:false, expectedRevision:0, operationId:'4f20863c-7488-446d-8b1b-76869470871f' } });
  assert.equal(independentMode.enabled, false);
  assert.deepEqual(JSON.parse(JSON.stringify(courtStates.get('tournaments/tour_test/courtState/main').monarchEndWholeBlockByMatch)),
    { 'block-1':true, 'block-2':true, 'block-3':true, 'block-b1-1':false, 'block-b1-2':false, 'block-b1-3':false },
    'segunda série preserva seu próprio estado, independente da primeira');
  await assert.rejects(endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-b1-1', action:'release', monarchEndWholeBlock:false } }), e => e.code === 'invalid-argument',
    'release individual também exige operationId para recibo idempotente');
  const courtStateWithLegacyPreference = courtStates.get('tournaments/tour_test/courtState/main');
  ['block-b1-1','block-b1-2','block-b1-3'].forEach(id => { courtStateWithLegacyPreference.monarchEndWholeBlockByMatch[id] = true; });
  const individualRelease = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-b1-1', action:'release', monarchEndWholeBlock:false,
    operationId:'883780f4-d2d9-4c04-89a4-3e117fb44c39' } });
  assert.equal(individualRelease.advancedMatchId, 'block-b1-2', 'encerrar individualmente avança o próximo jogo da série');
  assert.equal(individualRelease.advancedCourt, 'Quadra 7', 'o próximo jogo continua na mesma quadra');
  const individualState = courtStates.get('tournaments/tour_test/courtState/main');
  assert.ok(individualState.released['block-b1-1'], 'o jogo encerrado vai imediatamente para Placares pendentes');
  assert.equal(individualState.released['block-b1-2'], undefined, 'a preferência legada não libera o bloco junto');
  assert.equal(tournament.matches.find(match => match.id === 'block-b1-2').court, 'Quadra 7',
    'o jogo seguinte assume a mesma quadra após o encerramento individual');
  assert.ok(tournament.matches.find(match => match.id === 'block-b1-2').courtCalledAt,
    'o jogo seguinte fica chamado automaticamente');
  const blockRelease = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-1', action:'release', monarchEndWholeBlock:true,
    operationId:'ec0c29f4-cab6-4655-8c7e-67d98fd3dbf4' } });
  assert.equal(blockRelease.releasedMatchIds.length, 3, 'um encerramento libera os três jogos do grupo');
  const blockState = courtStates.get('tournaments/tour_test/courtState/main');
  for (const id of ['block-1','block-2','block-3']) assert.ok(blockState.released[id]);
  assert.equal(blockState.blockCourt['block-2'], 'Quadra 5', 'guarda quadra do irmão que ainda não foi chamado');
  assert.ok(tournament.matches.filter(match => match.monarchGroup === 'A1').every(match => match.court === null),
    'os três jogos do bloco deixam de ocupar quadras');
  const previousAudits = releases.size;
  const unchanged = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-1', action:'release', monarchEndWholeBlock:true,
    operationId:'c3f4cb3e-bda6-44ad-b2c6-4497928b12cc' } });
  assert.equal(unchanged.changed, false);
  assert.deepEqual(Array.from(unchanged.releasedMatchIds), []);
  assert.equal(releases.size, previousAudits, 'novo clique sem jogo restante não cria auditoria');
  const restoreCalled = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-1', action:'restore', operationId:'8b994594-d074-4b96-95bf-dab9711c6114' } });
  assert.equal(restoreCalled.changed, true);
  assert.equal(tournament.matches[0].court, 'Quadra 4', 'jogo chamado volta à sua quadra original');
  const restoreUncalled = await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-2', action:'restore', operationId:'5f6ebd49-b51a-4575-b09a-632eaee316bd' } });
  assert.equal(restoreUncalled.restoredWithoutCourt, true, 'irmão não chamado sai dos pendentes sem inventar chamada');
  assert.equal(courtStates.get('tournaments/tour_test/courtState/main').released['block-2'], undefined);
  const afterRestoreRevision = Number(courtStates.get('tournaments/tour_test/courtState/main').monarchEndWholeBlockRevisionByMatch['block-1'] || 0);
  await endOnCourt({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test', sandbox:false,
    matchId:'block-1', action:'series-mode', enabled:false, expectedRevision:afterRestoreRevision,
    operationId:'126de800-6a9e-44e5-8091-861e788768a3' } });

  tournament.matches.push(game('release-prod', 'Quadra 4'));
  tournament.matches.at(-1).courtCalledAt = nowIso;
  isAdmin = false;
  await assert.rejects(callable({ auth: { uid: 'stranger' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'release-prod', court: 'Quadra 4', confirmCall: true
  } }), e => e.code === 'permission-denied', 'chamada não revela a liberação a quem não tem permissão');
  await assert.rejects(endOnCourt({ auth: { uid: 'stranger' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'release-prod', operationId:'c3090ce4-e8e4-4db3-a058-4cf36407c643'
  } }), e => e.code === 'permission-denied', 'nem liberação repetida revela o estado a estranhos');
  tournament.matches.push(game('release-ref', 'Quadra 5'));
  tournament.matches.at(-1).courtCalledAt = nowIso;
  tournament.arbitros = [{ uid: 'ref', status: 'confirmed' }];
  assert.equal((await endOnCourt({ auth: { uid: 'ref' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'release-ref', operationId:'d4090ce4-e8e4-4db3-a058-4cf36407c643'
  } })).changed, true, 'árbitro confirmado pode liberar a quadra em produção');
  tournament.matches.push(game('assign-ref', 'Quadra 5'));
  await callable({ auth: { uid: 'ref' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'assign-ref', court: 'Quadra 5', confirmCall: true
  } });
  assert.ok(tournament.matches.at(-1).courtCalledAt, 'árbitro confirmado pode chamar para quadra em produção');
  isAdmin = true;

  tournament.matches = [game('release-sandbox', 'Quadra 4'), game('follow-sandbox', 'Quadra 5')];
  tournament.matches[0].courtCalledAt = nowIso;
  const sandboxRelease = await endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'sb_test', sandbox: true, matchId: 'release-sandbox', operationId:'e5090ce4-e8e4-4db3-a058-4cf36407c643'
  } });
  assert.equal(sandboxRelease.changed, true);
  assert.ok(courtStates.get('sandboxes/sb_test/courtState/main').released['release-sandbox']);
  await callable(request('sb_test', 'follow-sandbox', 'Quadra 4', true));
  assert.equal(tournament.matches[1].court, 'Quadra 4', 'sandbox segue o mesmo fluxo de liberação');

  // O reset apaga o marcador na mesma transação. Se o sorteio seguinte reutilizar
  // o ID, ele poderá ser chamado e encerrado sem herdar o placar pendente antigo.
  tournament.isSandbox = true;
  await resetToEnrollment({ auth: { uid: 'owner' }, data: { tournamentId: 'sb_test', restoreMode: 'sandbox' } });
  assert.equal(courtStates.has('sandboxes/sb_test/courtState/main'), false, 'reset limpa liberações da chave antiga');
  tournament.matches = [game('release-sandbox', 'Quadra 4')];
  tournament.matches[0].courtCalledAt = nowIso;
  assert.equal((await endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'sb_test', sandbox: true, matchId: 'release-sandbox', operationId:'f6090ce4-e8e4-4db3-a058-4cf36407c643'
  } })).changed, true, 'ID reutilizado pode ser liberado em novo sorteio');
  assert.equal([...releases.values()].filter(entry => entry.matchId === 'release-sandbox').length, 2,
    'auditoria guarda as duas liberações em documentos separados');
  delete tournament.isSandbox;

  const drawStart = server.indexOf('exports.drawRound = onCall(');
  const drawEnd = server.indexOf('// ───', drawStart + 30);
  assert(drawStart > 0 && drawEnd > drawStart);
  const redrawSource = server.slice(drawStart, drawEnd);
  assert.match(redrawSource, /if \(hadBracket\) tx\.delete\(ref\.collection\('courtState'\)\.doc\('main'\)\)/,
    're-sorteio limpa o marcador junto com a gravação da nova chave');

  tournament.matches = [game('w1', 'Quadra 4'), game('w2', 'Quadra 5')];
  tournament.matches[0].courtCalledAt = nowIso;
  tournament.matches[0].wo = true;
  await callable(request('tour_test', 'w2', 'Quadra 4', true));
  assert.equal(tournament.matches[1].court, 'Quadra 4', 'W.O. libera a quadra');

  tournament.matches = [game('a', 'Quadra 4'), game('b', 'Quadra 5')];
  tournament.matches[0].courtCalledAt = nowIso;
  const moveCalled = request('tour_test', 'a', 'Quadra 5');
  moveCalled.data.expectedCourt = 'Quadra 4';
  await callable(moveCalled);
  assert.equal(tournament.matches[0].court, 'Quadra 5');
  assert.equal(tournament.matches[1].court, 'Quadra 5', 'jogo futuro não é invertido como se estivesse em quadra');
  const op = (action, id, operationId) => ({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: id, action, operationId
  } });
  const releaseId = 'b5334898-7c8a-4915-8c88-a53180496fa1';
  const restoreId = '7c1969f6-c371-47e0-9352-66f1b5403ed1';
  const cancelId = '73cf344a-157a-4de4-83a9-ddc292261ef1';
  tournament.matches = [game('dot.part', 'Quadra 4')];
  tournament.matches[0].courtCalledAt = nowIso;
  tournament.matches[0].courtClockBaseAt = nowIso;
  const originalClock = tournament.matches[0].courtClockBaseAt;
  assert.equal((await endOnCourt(op('release', 'dot.part', releaseId))).changed, true);
  assert.equal((await endOnCourt(op('release', 'dot.part', releaseId))).replayed, true,
    'retry de liberação usa recibo antes do estado released');
  assert.equal((await endOnCourt(op('restore', 'dot.part', restoreId))).changed, true);
  assert.equal(courtStates.get('tournaments/tour_test/courtState/main').released['dot.part'], undefined,
    'FieldPath preserva ponto no ID e apaga somente a marca do jogo');
  assert.equal(tournament.matches[0].courtClockBaseAt, originalClock,
    'restauração imediata mantém o tempo da chamada');
  assert.equal((await endOnCourt(op('restore', 'dot.part', restoreId))).replayed, true,
    'retry de restauração não depende do marcador já apagado');
  nowIso = new Date(Date.parse(originalClock) + 60000).toISOString();
  assert.equal((await endOnCourt(op('release', 'dot.part', '6cc8c722-961f-43c1-a72b-75c6fe265f96'))).changed, true,
    'após restaurar, nova liberação cria um evento novo');
  nowIso = new Date(Date.parse(originalClock) + 180000).toISOString();
  await assert.rejects(endOnCourt(op('cancel-call', 'dot.part', cancelId)),
    e => e.code === 'failed-precondition' && /Restaure primeiro/.test(e.message));
  assert.equal((await endOnCourt(op('restore', 'dot.part', '5f7e6d04-fbb9-4a54-8d93-a1fe4c19e01e'))).changed, true);
  assert.equal(tournament.matches[0].courtClockBaseAt, new Date(Date.parse(originalClock) + 120000).toISOString(),
    'dois minutos em placar pendente não entram no tempo de jogo ao restaurar');
  nowIso = new Date(Date.parse(originalClock) + 240000).toISOString();
  tournament.matches[0].courtClockBaseAt = originalClock;
  tournament.matches[0].startedAt = originalClock;
  tournament.matches.push({ ...game('outro-resultado', 'Quadra 5'), winner: 'p1', resultAt: nowIso });
  tournament.matches.push(game('substituto', 'Quadra 4'));
  assert.equal((await endOnCourt(op('cancel-call', 'dot.part', cancelId))).changed, true);
  assert.equal(tournament.matches[0].courtCalledAt, undefined, 'desfazer chamada não altera quadra agendada');
  assert.equal(tournament.matches[0].startedAt, undefined, 'jogo iniciado sem placar volta à fila');
  assert.equal(tournament.matches[0].courtClockBaseAt, undefined, 'relógio antigo é removido');
  assert.equal(tournament.matches[0].court, 'Quadra 4');
  assert.ok(Array.from(releases.values()).some(item => item.kind === 'cancel-call' &&
    item.matchId === 'dot.part' && item.previousStartedAt === originalClock &&
    item.previousCourtCalledAt === originalClock && item.previousCourtClockBaseAt === originalClock),
  'cancelamento preserva horários anteriores no registro de auditoria');
  const replacementCalled = await callable(request('tour_test', 'substituto', 'Quadra 4', true));
  assert.equal(replacementCalled.ok, true, 'quatro minutos depois, cancelar a chamada libera a quadra para outro jogo');
  const timing = require('../js/domain/match-timing.js');
  assert.equal(timing.cancelCallDeadline({courtCalledAt:originalClock}, {callTime:5,warmupTime:3}),
    Date.parse(originalClock) + 13 * 60000, 'prazo inclui chamada, aquecimento e cinco minutos de jogo');
  nowIso = new Date(Date.parse(originalClock) + 14 * 60000).toISOString();
  await assert.rejects(endOnCourt(op('cancel-call', 'substituto', 'fa177e5e-6778-4353-81ab-37b403dc5966')),
    e => e.code === 'failed-precondition' && /prazo para cancelar/.test(e.message),
    'depois da janela, o servidor não desfaz uma partida chamada');
  nowIso = new Date(Date.parse(originalClock) + 240000).toISOString();
  await assert.rejects(callable({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId: 'dot.part', court: 'Quadra 4', clockAction: 'next'
  } }), e => e.code === 'failed-precondition' && /chamado/.test(e.message),
  'controle do relógio não alcança jogo devolvido à fila');
  await callable(request('tour_test', 'dot.part', 'Quadra 5'));
  assert.equal(tournament.matches[0].court, 'Quadra 5',
    'após cancelar chamada sem placar, a organização pode escolher outra quadra');
  tournament.matches[0].court = 'Quadra 4';
  assert.equal((await endOnCourt(op('cancel-call', 'dot.part', cancelId))).replayed, true);
  tournament.matches[0].courtCalledAt = nowIso;
  tournament.matches[0].scoreP1 = '2';
  await assert.rejects(endOnCourt(op('cancel-call', 'dot.part', '4cd36370-f078-4dc2-94cf-3b8039203a43')),
    e => e.code === 'failed-precondition' && /Editar placar/.test(e.message),
    'qualquer placar parcial impede Cancelar');
  await assert.rejects(endOnCourt(op('release', 'dot.part', 'b6cc1f22-c962-4c69-920d-e9616a4045a6')),
    e => e.code === 'failed-precondition' && /sem resultado/.test(e.message),
    'placar parcial também impede liberar a quadra');
  tournament.matches[0].resultAt = nowIso;
  tournament.matches[0].winner = 'p1';
  await assert.rejects(endOnCourt(op('release', 'dot.part', 'e72286aa-dd6e-4a1c-8d7a-8fe36d47c80b')),
    e => e.code === 'failed-precondition' && /sem resultado/.test(e.message));
  await assert.rejects(endOnCourt(op('cancel-call', 'dot.part', '952f667d-4744-4312-977a-2b927546b2ba')),
    e => e.code === 'failed-precondition' && /Editar placar/.test(e.message),
    'Cancelar nunca corrige resultado lançado');
  delete tournament.matches[0].resultAt;
  delete tournament.matches[0].winner;
  tournament.matches[0].wo = true;
  await assert.rejects(endOnCourt(op('cancel-call', 'dot.part', '15e66e13-c522-4e84-9ca6-a90d46e143aa')),
    e => e.code === 'failed-precondition' && /Editar placar/.test(e.message),
    'W.O. do próprio jogo impede Cancelar mesmo sem placar numérico');
  delete tournament.matches[0].wo;
  delete tournament.matches[0].scoreP1;
  tournament.matches[0].pendingResult = { scoreP1: 6, scoreP2: 3 };
  await assert.rejects(endOnCourt(op('cancel-call', 'dot.part', 'af885541-8772-4c40-9840-83ad381d81b8')),
    e => e.code === 'failed-precondition' && /Editar placar/.test(e.message),
    'proposta de placar também bloqueia Cancelar');
  tournament.matches = [game('fila1', 'Quadra 4'), game('fila2', 'Quadra 5'), game('fila3', 'Quadra 6')];
  const statePath = 'tournaments/tour_test/courtState/main';
  courtStates.set(statePath, { released: {}, postponed: [], revision: 0 });
  const postpone = (matchId, expectedRevision, operationId) => endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', sandbox: false, matchId, action: 'postpone', expectedRevision, operationId
  } });
  const skip1 = '4b3d7597-0e0a-44b2-9d2c-6dc03943bd55';
  const skip2 = '944ed108-55e8-48e8-bbd0-fd5efc722ab3';
  assert.equal((await postpone('fila1', 0, skip1)).changed, true);
  assert.deepEqual(Array.from(courtStates.get(statePath).postponed), ['fila1']);
  assert.equal((await postpone('fila1', 0, skip1)).replayed, true, 'retry usa recibo antes da revisão');
  await assert.rejects(postpone('fila2', 0, skip2), e => e.code === 'failed-precondition' && /fila mudou/.test(e.message));
  assert.equal((await postpone('fila2', 1, skip2)).changed, true);
  assert.deepEqual(Array.from(courtStates.get(statePath).postponed), ['fila1', 'fila2']);
  assert.equal(tournament.matches.every(m => !m.courtCalledAt), true, 'pular não chama nem altera partida');
  const sandboxStatePath = 'sandboxes/sb_test/courtState/main';
  courtStates.set(sandboxStatePath, { released: {}, postponed: [], revision: 0 });
  const postponeSandbox = (matchId, expectedRevision, operationId) => endOnCourt({ auth: { uid: 'owner' }, data: {
    tournamentId: 'sb_test', sandbox: true, matchId, action: 'postpone', expectedRevision, operationId
  } });
  assert.equal((await postponeSandbox('fila1', 0, 'bde5da89-4b8c-4fd9-9b1d-c59a5504fefa')).changed, true);
  assert.equal(paths.at(-1), 'sandboxes/sb_test');
  assert.deepEqual(Array.from(courtStates.get(sandboxStatePath).postponed), ['fila1']);
  assert.equal((await postponeSandbox('fila2', 1, '9709bf3e-6341-4e7c-a610-ef3c75d1b1f6')).changed, true);
  assert.deepEqual(Array.from(courtStates.get(sandboxStatePath).postponed), ['fila1', 'fila2']);
  assert.equal(tournament.matches.every(m => !m.courtCalledAt), true, 'sandbox pular não altera partidas');
  assert.deepEqual(Array.from(courtStates.get(statePath).postponed), ['fila1', 'fila2'],
    'pular no sandbox não altera a fila de um torneio real');
  tournament.matches[2].courtCalledAt = nowIso;
  await assert.rejects(postpone('fila3', 1, 'fb51aff9-5549-47ca-96e8-c1f4b5f7c26d'),
    e => e.code === 'failed-precondition' && /já saiu da fila/.test(e.message));
  const seriesGame = (id, number, group) => ({ ...game(id, 'Quadra 4', '2026-10-20T17:00:00.000Z'),
    _gameNum: number, isMonarch: true, category: 'Fem Diamante', round: 1,
    monarchGroup: group, phaseIndex: 0, p1: 'A / B', p2: 'C / D' });
  tournament.scheduleWindow = { days: [{ day: '2026-10-20' }, { day: '2026-10-21' }] };
  tournament.matches = [seriesGame('first', 19, 6), seriesGame('second', 20, 6),
    seriesGame('third', 21, 6), seriesGame('other', 22, 7), seriesGame('another', 25, 8)];
  courtStates.set(statePath, { released: {}, postponed: [], postponedReady: [], revision: 0 });
  assert.equal((await postpone('first', 0, 'ad0a63ec-581a-4da9-bd1a-7b4a11fd8c2e')).changed, true);
  await assert.rejects(callable(request('tour_test', 'second', 'Quadra 5', true)),
    e => e.code === 'failed-precondition' && /Jogo 19/.test(e.message),
    'em agenda de dois dias, o segundo jogo da série não pode ser chamado antes do primeiro');
  assert.equal((await callable(request('tour_test', 'other', 'Quadra 5', true))).changed, true);
  assert.deepEqual(Array.from(courtStates.get(statePath).postponedReady), ['first'],
    'chamar outro bloco devolve o primeiro jogo pulado');
  assert.deepEqual(Array.from(courtStates.get(statePath).postponed), []);
  assert.equal((await postpone('first', 1, 'ae52b249-ae1d-4815-b7b8-364226a3ced2')).changed, true);
  assert.deepEqual(Array.from(courtStates.get(statePath).postponedReady), [],
    'novo pulo retira o mesmo jogo da frente');
  assert.deepEqual(Array.from(courtStates.get(statePath).postponed), ['first']);
  assert.equal((await callable(request('tour_test', 'another', 'Quadra 4', true))).changed, true);
  assert.deepEqual(Array.from(courtStates.get(statePath).postponedReady), ['first'],
    'jogo pulado novamente retorna após outra chamada');
  tournament.matches = [seriesGame('series-1', 1, 0), seriesGame('series-2', 2, 0), seriesGame('series-3', 3, 0)];
  tournament.matches[0].court = 'Quadra 1';
  tournament.matches[0].courtCalledAt = '2026-10-20T17:50:00.000Z';
  courtStates.set(statePath, { released:{}, postponed:[], postponedReady:[], revision:0 });
  nowIso = '2026-10-20T18:00:00.000Z';
  const firstEnded = await endOnCourt({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', sandbox:false, matchId:'series-1', operationId:'a7090ce4-e8e4-4db3-a058-4cf36407c643'
  } });
  assert.equal(firstEnded.advancedMatchId, 'series-2', 'encerrar jogo 1 chama automaticamente jogo 2');
  assert.equal(firstEnded.advancedCourt, 'Quadra 1');
  assert.equal(tournament.matches[1].courtCalledAt, nowIso, 'jogo 2 começa automaticamente na mesma quadra');
  assert.ok(courtStates.get(statePath).released['series-1'], 'placar do jogo 1 continua pendente');
  nowIso = '2026-10-20T18:10:00.000Z';
  const secondEnded = await endOnCourt({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', sandbox:false, matchId:'series-2', operationId:'b8090ce4-e8e4-4db3-a058-4cf36407c643'
  } });
  assert.equal(secondEnded.advancedMatchId, 'series-3', 'encerrar jogo 2 chama automaticamente jogo 3');
  assert.equal(secondEnded.advancedCourt, 'Quadra 1');
  assert.equal(tournament.matches[2].courtCalledAt, nowIso, 'jogo 3 começa automaticamente na mesma quadra');
  nowIso = '2026-10-20T18:20:00.000Z';
  const thirdEnded = await endOnCourt({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', sandbox:false, matchId:'series-3', operationId:'c9090ce4-e8e4-4db3-a058-4cf36407c643'
  } });
  assert.equal(thirdEnded.advancedMatchId, null, 'encerrar o terceiro jogo libera a quadra sem avançar série');
  assert.equal(thirdEnded.estimatedDurationMs, 500000,
    'série chamada antes da correção reparte o tempo efetivo total entre três jogos');
  assert.deepEqual(tournament.matches.map(game => game.estimatedDurationMs), [500000, 500000, 500000]);
  assert.deepEqual(Object.keys(courtStates.get(statePath).released).sort(), ['series-1','series-2','series-3']);
  tournament.matches = [seriesGame('fresh-1', 4, 1), seriesGame('fresh-2', 5, 1), seriesGame('fresh-3', 6, 1)];
  courtStates.set(statePath, { released:{}, postponed:[], postponedReady:[], revision:0 });
  assert.equal((await callable(request('tour_test', 'fresh-1', 'Quadra 4', true))).changed, true);
  assert.equal(tournament.matches[0].monarchTimingMode, 'perGame',
    'uma série chamada após a correção conserva a medição individual');
  console.log('✓ sandbox isolado; dia local, ocupação e troca de quadra validados na callable real');
})().catch(error => { console.error(error); process.exitCode = 1; });
