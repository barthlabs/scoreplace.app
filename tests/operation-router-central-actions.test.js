'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/operation-router.js'), 'utf8');
const digest = 'a'.repeat(64);
const regions = ['us-east1', 'us-east4', 'us-south1'];
const services = ['court', 'score', 'presence', 'presence-wo', 'end-court', 'control'];
const config = { schema: 2, regions, services: Object.fromEntries(services.map(s => {
  const name = `sp-op-${s}-v2`;
  return [name, { digest, urls: Object.fromEntries(regions.map(r => [r, `https://${r}.example/${name}`])) }];
})) };

function harness({ noConfig = false, centralError = false, receipt = false, probeError = false,
  interleaved = false, businessReason = null } = {}) {
  const calls = [], store = new Map();
  let currentReceipt = receipt;
  let failCentral = centralError;
  let failProbe = probeError;
  let selected = '';
  let revision = 0;
  const document = { body: { appendChild(n) { n.isConnected = true; } }, getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }) };
  const ctx = { document, localStorage: { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v) },
    AbortController, setTimeout, clearTimeout, performance: { now: () => Date.now() },
    Date, Map, Set, Uint8Array, Array, Object, JSON, Error, Promise,
    fetch: async (endpoint, options) => {
      if (endpoint.startsWith('/operation-regions-')) return { ok: false, status: 404 };
      if (endpoint.startsWith('/operation-regions.json?')) return noConfig
        ? { ok: false, status: 503 } : { ok: true, json: async () => config };
      const payload = JSON.parse(options.body).data;
      calls.push({ endpoint, payload });
      if (endpoint.includes('endmatchoncourt-') || endpoint.includes('us-central1-scoreplace-app.cloudfunctions.net/')) return failCentral
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, json: async () => ({ result: { ok: true, changed: true } }) };
      const [, region, name] = /^https:\/\/([^.]*)\.example\/(.*)$/.exec(endpoint) || [];
      assert(region && name, 'endpoint regional válido');
      if (payload.probe) return failProbe
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, json: async () => ({ result: { ok: true, region, sourceDigest: digest } }) };
      if (name === 'sp-op-court-v2' && businessReason) return {ok:false,status:400,json:async()=>({error:{status:'FAILED_PRECONDITION',message:'Aguarde a rodada anterior.',details:{reason:businessReason}}})};
      if (name === 'sp-op-control-v2') {
        let result;
        if (payload.action === 'current') result = { selected: !!selected, region: selected, day: '2026-10-23', revision };
        if (payload.action === 'select') { selected = payload.region; revision++; result = { selected: true, region: selected, day: '2026-10-23', revision }; }
        if (payload.action === 'receipt') result = { found: currentReceipt, receipt: currentReceipt ? { response: { ok: true } } : undefined };
        return { ok: true, json: async () => ({ result }) };
      }
      return { ok: true, json: async () => ({ result: { ok: true } }) };
    } };
  ctx.window = ctx;
  ctx.crypto = { randomUUID: (() => { let i = 0; return () => `12345678-1234-4123-8123-${String(++i).padStart(12, '0')}`; })() };
  ctx.firebase = { auth: () => ({ currentUser: { uid: 'owner' } }) };
  ctx.FirestoreDB = {
    loadTournamentById: async () => ({ id: 'tour_test' }),
    _centralCallableUrl: name => `https://us-central1-scoreplace-app.cloudfunctions.net/${name}`
  };
  if (interleaved) ctx._findTournamentById = () => ({ scheduleWindow:{ interleavedPlan:{ schema:2,
    editorVersion:interleaved===true?2:interleaved } } });
  vm.createContext(ctx); vm.runInContext(source, ctx);
  return { router: ctx.ScoreplaceOperationRouter, calls, store,
    setReceipt: v => { currentReceipt = v; }, setCentralError: v => { failCentral = v; },
    setProbeError: v => { failProbe = v; } };
}

(async () => {
  const headers = { Authorization: 'Bearer test' };
  const manual = harness();
  await Promise.all(['a','b'].map(targetManualId => manual.router.call('setTournamentPresenceWithWOSubstitution',
    {tournamentId:'tour_test',targetName:'Kelly',targetManualId,action:'present'},headers)));
  assert.deepEqual(manual.calls.filter(c=>c.payload.targetManualId).map(c=>c.payload.targetManualId).sort(),['a','b']);
  const payload = action => ({ tournamentId: 'tour_test', matchId: 'm1', action });
  for (const reason of ['fast8-turn','fast8-wrong-court','fast8-player-busy','fast8-incomplete-draw']) {
    const busy=harness({businessReason:reason});
    await assert.rejects(busy.router.call('assignMatchCourt',{tournamentId:'tour_test',matchId:'m1',court:'Quadra 1',confirmCall:true},headers),
      error=>error.code==='functions/failed-precondition' && error.fast8Reason===reason && error.infrastructure===false);
    assert.equal(busy.calls.filter(c=>c.payload.matchId==='m1' && !c.payload.probe).length,1,'negação de negócio não é reenviada');
    assert.equal(busy.store.get('sp-operation-pending-v2'),'{}','negação conhecida limpa a pendência');
  }
  const isolated = harness({ noConfig: true, probeError: true });
  assert.equal((await isolated.router.call('endMatchOnCourt', payload('cancel-call'), headers)).ok, true);
  assert.equal((await isolated.router.call('endMatchOnCourt', payload('postpone'), headers)).ok, true);
  assert.equal(isolated.calls.length, 2, 'ações novas não sondam nem alinham regiões');
  assert(isolated.calls.every(c => c.endpoint.includes('endmatchoncourt-')));

  const legacy = harness();
  await legacy.router.call('endMatchOnCourt', payload('release'), headers);
  await legacy.router.call('endMatchOnCourt', payload('restore'), headers);
  await legacy.router.call('applyMatchResult', { tournamentId: 'tour_test', matchId: 'm2' }, headers);
  assert(legacy.calls.filter(c => !c.payload.probe && !c.endpoint.includes('control')).every(c =>
    c.endpoint.includes('.example/') && !c.endpoint.includes('endmatchoncourt-')),
  'liberar, restaurar e placar permanecem nas portas regionais');

  const camis = harness({ noConfig:true, interleaved:true });
  await camis.router.call('applyMatchResult', { tournamentId:'tour_test', matchId:'m1' }, headers);
  await camis.router.call('assignMatchCourt', { tournamentId:'tour_test', matchId:'m2', court:'Quadra 1' }, headers);
  assert(camis.calls.every(c => c.endpoint.includes('us-central1-scoreplace-app.cloudfunctions.net/')),
    'placar e chamada da grade intercalada usam a callable corrigida sem depender da malha antiga');
  const timedGrid = harness({ noConfig:true, interleaved:3 });
  await timedGrid.router.call('assignMatchCourt', { tournamentId:'tour_test', matchId:'m5', court:'Quadra 2' }, headers);
  assert(timedGrid.calls.every(c => c.endpoint.includes('us-central1-scoreplace-app.cloudfunctions.net/')),
    'grade com horário por grupo conserva a rota operacional central');
  assert.equal(camis.store.get('sp-operation-pending-v2'), '{}');
  const camisUncertain = harness({ noConfig:true, interleaved:true, centralError:true });
  await assert.rejects(camisUncertain.router.call('applyMatchResult',
    { tournamentId:'tour_test', matchId:'m3' }, headers), e => e.infrastructure === true);
  assert.notEqual(camisUncertain.store.get('sp-operation-pending-v2'), '{}',
    'falha na central sem conferência regional mantém o UUID pendente para evitar placar duplicado');
  const simulated = harness({ noConfig:true, interleaved:true, centralError:true });
  const simulatedFirst = { tournamentId:'tour_test', matchId:'m4', payload:{ s1:6, s2:3 },
    logMessage:'Resultado simulado na quadra: jogo 4' };
  await assert.rejects(simulated.router.call('applyMatchResult', simulatedFirst, headers),
    e => e.infrastructure === true);
  const initial = simulated.calls.find(c => c.endpoint.includes('cloudfunctions.net/')).payload;
  simulated.setCentralError(false);
  const simulatedRetry = { tournamentId:'tour_test', matchId:'m4', payload:{ s1:6, s2:4 },
    logMessage:'Resultado simulado na quadra: jogo 4' };
  assert.equal((await simulated.router.call('applyMatchResult', simulatedRetry, headers)).ok, true);
  const retried = simulated.calls.filter(c => c.endpoint.includes('cloudfunctions.net/'))[1].payload;
  assert.deepEqual(retried, initial, 'novo clique da simulação repete placar e UUID originais');
  assert.equal(simulated.store.get('sp-operation-pending-v2'), '{}');

  const uncertain = harness({ centralError: true, receipt: false });
  const p = payload('postpone');
  await assert.rejects(uncertain.router.call('endMatchOnCourt', p, headers), e => e.infrastructure === true);
  const first = uncertain.calls.find(c => c.endpoint.includes('endmatchoncourt-')).payload.operationId;
  assert.equal(uncertain.calls.filter(c => c.endpoint.includes('endmatchoncourt-')).length, 1,
    'erro incerto não provoca reenvio imediato');
  await assert.rejects(uncertain.router.call('endMatchOnCourt', payload('cancel-call'), headers),
    e => e.code === 'functions/failed-precondition' && /postpone/.test(e.message));
  assert.equal(uncertain.calls.filter(c => c.endpoint.includes('endmatchoncourt-')).length, 1,
    'troca de ação pendente não envia mutação');
  uncertain.setReceipt(true);
  uncertain.setCentralError(true);
  const replay = await uncertain.router.call('endMatchOnCourt', p, headers);
  assert.equal(replay.replayed, true);
  assert.equal(replay.tournament.id, 'tour_test');
  assert.equal(uncertain.calls.filter(c => c.endpoint.includes('endmatchoncourt-'))[1].payload.operationId, first);
  assert.equal(uncertain.store.get('sp-operation-pending-v2'), '{}');

  const down = harness({ noConfig: true, centralError: true });
  await assert.rejects(down.router.call('endMatchOnCourt', payload('cancel-call'), headers), e => e.infrastructure === true);
  assert.notEqual(down.store.get('sp-operation-pending-v2'), '{}',
    'sem central nem controle a intenção permanece pendente');
  console.log('✓ ações novas na central, legado isolado, recibo e UUID preservados');
})().catch(e => { console.error(e); process.exitCode = 1; });
