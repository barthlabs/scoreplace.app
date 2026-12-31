'use strict';
const assert = require('assert');
const { _placaresDe, _atualizarAvisoConclusao, runAbandonSweep } = require('./abandon-run');

const base = { status: 'active', format: 'Eliminatórias Simples',
  createdAt: '2026-06-01T00:00:00Z', endDate: '2026-06-01',
  _nJogos: 2, _nPartes: { matches: 2 } };
const match = (id, jogo) => ({ id, data: () => ({ _chave: id, _loc: { tipo: 'matches', mi: 0 },
  jogo: Object.assign({ id }, jogo) }) });
const dated = [match('a', { scoreP1: 0, scoreP2: 0, resultAt: 1782654280 }),
  match('b', { scoreP1: 2, scoreP2: 1, resultAt: '2026-06-28T14:00:00Z' })];

function fake(t, games, fail, protectedOffline = false) {
  const calls = [], writes = [], lockRef = {};
  const updateTime = { isEqual: other => other === updateTime };
  const rootDoc = { id: 'fixture', exists: true, updateTime, data: () => t, get: key => t[key],
    ref: { update: async (v) => writes.push(v) } };
  const db = {
    runTransaction: fn => fn({
      get: async ref => ref === rootDoc.ref ? rootDoc : { exists: protectedOffline },
      update: (ref, patch) => { assert.strictEqual(ref, rootDoc.ref); writes.push(patch); }
    }),
    collection(name) {
    if (name === 'offlineTournamentLocks') return { doc: () => lockRef };
    calls.push(name);
    if (name !== 'tournaments') throw new Error('unexpected collection: ' + name);
    return { get: async () => ({ docs: [rootDoc], size: 1 }), doc() {
      return { collection(part) {
        calls.push(part);
        if (part !== 'matches') throw new Error('unexpected subcollection: ' + part);
        return { get: async () => {
          if (fail) throw new Error('query unavailable');
          return { size: games.length, forEach: (fn) => games.forEach(fn) };
        } };
      } };
    } };
  } };
  return { db, calls, writes };
}

(async () => {
  let f = fake(base, dated);
  assert.deepStrictEqual(await _placaresDe(f.db, 'fixture', base), {
    comPlacar: 2, primeiro: 1782654280000, ultimo: Date.parse('2026-06-28T14:00:00Z') });
  assert(!f.calls.includes('results'));
  const complete = {...base, phases:[{kind:'classification',rounds:1},{kind:'elimination',rounds:1}],
    phaseBracketPlanV1:{fromPhaseIndex:0,phaseIndex:1,matches:[{id:'b'}]}};
  const completeGames = [match('a',{phaseIndex:0,winner:'A',scoreP1:6,scoreP2:2,resultAt:1782654280}),
    match('b',{phaseIndex:1,winner:'A',scoreP1:6,scoreP2:2,resultAt:1782654280})];
  f = fake(complete, completeGames);
  const completedSweep = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
  assert.equal(completedSweep.avisados,0);
  assert.equal(completedSweep.encerrados,0);
  assert.deepEqual(f.writes,[]);


  // O aviso só muda após releitura transacional dos documentos físicos.
  function noticeDb(options = {}) {
    const writes = [];
    const root = { ...complete, name: 'Final', ...options.root };
    const notice = { type: 'tournament_auto_close_warning', fromUid: 'system',
      tournamentId: 'fixture', read: true, createdAt: 'original', ...options.notice };
    const query = {};
    const tournament = { collection: () => query };
    const noticeRef = {};
    const db = {
      collection(name) {
        return { doc() { return name === 'tournaments' ? tournament :
          { collection: () => ({ doc: () => noticeRef }) }; } };
      },
      async runTransaction(fn) {
        if (options.fail) throw Error('transaction unavailable');
        return fn({
          async get(ref) {
            if (ref === noticeRef) return { exists: !options.missing, data: () => notice };
            if (ref === tournament) return { exists: true, data: () => root };
            if (ref === query) {
              const games = options.games || completeGames;
              return { size: games.length, forEach: (cb) => games.forEach(cb) };
            }
            throw Error('unknown reference');
          },
          update(ref, patch) {
            assert.equal(ref, noticeRef);
            writes.push(patch);
            Object.assign(notice, patch);
          }
        });
      }
    };
    return { db, writes, notice };
  }
  let nf = noticeDb();
  assert.equal(await _atualizarAvisoConclusao(nf.db, 'fixture', 'owner'), true);
  assert.deepEqual(Object.keys(nf.writes[0]).sort(), ['completionNoticeVersion', 'message']);
  assert.equal(nf.notice.read, true);
  assert.equal(nf.notice.createdAt, 'original');
  assert.match(nf.notice.message, /chave instalada.*Encerrar Torneio/);
  assert.equal(await _atualizarAvisoConclusao(nf.db, 'fixture', 'owner'), false);
  assert.equal(nf.writes.length, 1);
  for (const options of [
    { missing: true }, { notice: { fromUid: 'other' } }, { notice: { tournamentId: 'other' } },
    { root: { status: 'finished' } }, { root: { categories: ['A', 'B'] } },
    { root: { isMonarch: true } }, { root: { format: 'Liga' } },
    { games: [completeGames[0], match('b', { phaseIndex: 1, winner: null })] },
    { games: completeGames.slice(0, 1) }, { fail: true }
  ]) {
    nf = noticeDb(options);
    assert.equal(await _atualizarAvisoConclusao(nf.db, 'fixture', 'owner'), false);
    assert.deepEqual(nf.writes, []);
  }

  for (const [label, t, games] of [
    ['um marcador presente e correto', { ...base, _nPartes: undefined }, dated],
    ['outro marcador presente e correto', { ...base, _nJogos: undefined }, dated]
  ]) assert((await _placaresDe(fake(t, games).db, 'fixture', t)).comPlacar === 2, label);

  const noGames = { ...base, _nJogos: undefined, _nPartes: undefined };
  assert.strictEqual((await _placaresDe(fake(noGames, []).db, 'fixture', noGames)).comPlacar, 0);
  for (const [label, t, games] of [
    ['marcadores divergentes', { ...base, _nJogos: 1 }, dated],
    ['sem marcadores com jogos', noGames, dated],
    ['jogo embutido', { ...base, matches: [{ id: 'a' }] }, dated],
    ['jogo físico inválido', base, [match('a', {}), { id: 'b', data: () => ({ _chave: 'wrong', jogo: { id: 'b' } }) }]],
    ['placar sem horário', base, [dated[0], match('b', { scoreP1: 1, scoreP2: 0 })]]
  ]) assert.strictEqual(await _placaresDe(fake(t, games).db, 'fixture', t), null, label);

  for (const [label, t, games, fail] of [
    ['terceiro placar sem horário', { ...base, _nJogos: 3, _nPartes: { matches: 3 } },
      [...dated, match('c', { scoreP1: 1, scoreP2: 0 })]],
    ['falha de consulta', base, dated, true],
    ['marcadores divergentes', { ...base, _nJogos: 1 }, dated],
    ['raiz inline', { ...base, rounds: [{ matches: [{ id: 'a' }] }] }, dated]
  ]) {
    f = fake(t, games, fail);
    const r = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
    assert.strictEqual(r.indeterminados, 1, label);
    assert.strictEqual(r.avisados, 0, label);
    assert.strictEqual(r.encerrados, 0, label);
    assert.strictEqual(r.foraDaVitrine, 0, label);
    assert.strictEqual(f.writes.length, 0, label);
    assert(!f.calls.includes('results'), label);
  }

  f = fake({ ...base, format: 'Liga' }, dated);
  const liga = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
  assert.strictEqual(liga.indeterminados, 0);
  assert(!f.calls.includes('matches'));

  f = fake(base, dated);
  const closed = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
  assert.strictEqual(closed.encerrados, 1, 'placares físicos datados alimentam a decisão');
  assert.strictEqual(f.writes[0].status, 'finished');
  assert(!f.calls.includes('results'));

  f = fake(base, dated, false, true);
  const protectedSweep = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
  assert.equal(protectedSweep.encerrados, 0);
  assert.deepEqual(f.writes, []);

  f = fake(noGames, []);
  const empty = await runAbandonSweep(f.db, Date.parse('2026-11-01T12:00:00Z'));
  assert.strictEqual(empty.foraDaVitrine, 1, 'torneio sem jogos continua no caminho de leitura');
  assert.strictEqual(f.writes.length, 0);
  console.log('test-abandon-run: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; });
