'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { planFill, countConfirmed } = require('../functions-autodraw/placeholder-fill-core');
const drawWindow = require('../functions-autodraw/draw-core')._window;
const source = fs.readFileSync('functions-autodraw/index.js', 'utf8');
const start = source.indexOf('exports.addTournamentPlaceholders = onCall(');
const end = source.indexOf('// ─── Remoção administrativa:', start);
assert(start > 0 && end > start);
const id = 'tour_1234567890123_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const clone = value => structuredClone(value);
let live, writes, reads, nonceCalls, retry;
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const context = {
  exports: {}, onCall: fn => fn, HttpsError,
  _placeholderFill: require('../functions-autodraw/placeholder-fill-core'),
  drawWindow, randomUUID: () => (++nonceCalls).toString(16).padStart(32, '0'),
  Date, Array, Object, String, Number, Map, Set,
  db: {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async callback => {
      if (retry) {
        const before = clone(live), writeCount = writes;
        await callback({ set() { /* discarded retry */ } });
        live = before; writes = writeCount;
      }
      return callback({ set() { writes++; } });
    }
  },
  _leTorneio: async () => { reads++; return clone(live); },
  _isTournamentAdmin: (_t, uid) => uid === 'organizer',
  _assertCategoryConfigBeforeDraw: async () => {},
  _antesDoMotor: t => clone(t),
  _gravaTorneio: (_tx, _ref, t) => { writes++; live = clone(t); return { clean:clone(t) }; },
  _rawPlaceholderReservations: t => (t.placeholderReservations || []).filter(entry => entry && entry.isPlaceholder === true),
  _appendPlaceholderReservations: (participants, t) => {
    const seen = new Set((participants || []).map(entry => entry.manualParticipantId));
    return (participants || []).concat((t.placeholderReservations || []).filter(entry => {
      if (!entry.manualParticipantId || seen.has(entry.manualParticipantId)) return false;
      seen.add(entry.manualParticipantId); return true;
    }));
  },
  _projectedPeopleCount: entries => entries.length
};
vm.runInNewContext(source.slice(start, end), context);
const call = data => context.exports.addTournamentPlaceholders({ auth:{uid:'organizer'}, data:{tournamentId:id,...data} });
const reset = value => { live = clone(value); writes = reads = nonceCalls = 0; retry = false; };
const base = { id, canonicalRegistrationMigration:{fingerprint:'valid'}, participants:[], placeholderReservations:[],
  categoryDefinitions:[{id:'a',label:'Azul'},{id:'b',label:'Branca'}],
  maxParticipants:8, maxParticipantsByCategory:{Azul:4,Branca:4} };

(async () => {
  reset(base);
  live.participants = [{manualParticipantId:'a1',categoryId:'a',category:'Azul'}];
  live.placeholderReservations = [{isPlaceholder:true,name:'Reserva antiga sem ID'}];
  await assert.rejects(call({fillToCapacity:true}), /identidade estável/);
  assert.equal(writes,0,'reserva incompleta impede preenchimento automático sem perda de dados');
  const manual = await call({quantity:1});
  assert.equal(manual.added,1);
  assert.equal(live.placeholderReservations.length,2,'modo manual preserva reserva incompleta');

  reset(base);
  live.participants = [{manualParticipantId:'a1',categoryId:'a',category:'Azul'}];
  retry = true;
  const first = await call({fillToCapacity:true});
  assert.equal(reads,2,'retry relê o torneio');
  assert.equal(nonceCalls,200,'retry reutiliza os mesmos nonces');
  assert.equal(first.added,7);
  assert.equal(first.remaining,0);
  assert.equal(first.tournament.competitorsCount,8);
  assert.equal(live.competitorsCount,8,'resumo persistido corresponde à resposta');
  assert.deepEqual(live.placeholderReservations.map(p => p.categoryId), ['a','a','a','b','b','b','b']);
  assert(live.placeholderReservations.every(p => p.category && p.categories[0] === p.category));
  assert.equal(new Set(live.placeholderReservations.map(p => p.manualParticipantId)).size,7);
  retry = false;
  const oldWrites = writes;
  const again = await call({fillToCapacity:true});
  assert.equal(again.added,0);
  assert.equal(writes,oldWrites,'segundo clique não grava');

  reset({...base, creationTemplate:{id:'super8_individual',version:1},
    categoryDefinitions:[{id:'super8-current',label:'Super 8'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',
      categoryId:'stale-category',category:'Super 8'}]});
  const super8Fill = await call({fillToCapacity:true});
  assert.equal(super8Fill.added,7,'Super 8 com uma inscrição completa sete vagas restantes');
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'super8-current'),
    'vagas recebem a única categoria vigente, não o ID legado');

  reset({...base, creationTemplate:undefined, fmt2:{disputa:'dupla',parceria:'super_eight'},
    categoryDefinitions:[{id:'super8-current',label:'Geral'}], maxParticipants:8,
    maxParticipantsPerCategory:8, maxParticipantsByCategory:{}, participants:[{uid:'organizer-uid',displayName:'Organizador',
      categoryId:'stale-category'}]});
  const legacySuper8Fill = await call({fillToCapacity:true});
  assert.equal(legacySuper8Fill.added,7,'Super 8 legado sem creationTemplate completa as sete vagas pelo fmt2 salvo');
  assert(live.placeholderReservations.every(entry => entry.categoryId === 'super8-current'),
    'vagas legadas usam a única categoria vigente');

  reset({...base, groups:[{id:'legacy'}]});
  await assert.rejects(call({fillToCapacity:true}), /antes do primeiro sorteio/);
  assert.equal(writes,0);
  reset({...base, canonicalRegistrationMigration:null});
  await assert.rejects(call({fillToCapacity:true}), /elenco canônico/);
  assert.equal(writes,0);
  console.log('✓ callable: transação, retry, categorias, idempotência e bloqueios');
})().catch(error => { console.error(error); process.exitCode=1; });
