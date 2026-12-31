'use strict';
const assert = require('node:assert/strict');
const protocol = require('../js/views/tournament-contingency-protocol');
const receipts = require('../functions-autodraw/operation-receipt-core');
const { classifySequence, parseEnvelope, projectPrecondition } = protocol;
const lineup = [[{identity:'uid:u1',name:'Ana'},{identity:'manual:slot_2',name:'Kelly'}],
  [{identity:'manual:slot_3',name:'Ronaldo'},{identity:'uid:u4',name:'Bia'}]];
const game = {
  phaseIndex: 1, scoreP1: 7, scoreP2: 6, winner: 'p1',
  sets: [{ gamesP1: 7, gamesP2: 6, tiebreak: { pointsP1: 7, pointsP2: 5 } }]
};
const precondition = projectPrecondition(game, lineup);
const input = {
  schemaVersion:1, sessionId:'ABCDEF01-1234-4000-A000-000000000001',
  deviceId:'abcdef01-1234-4000-a000-000000000002', seq:1,
  operationId:'ABCDEF01-1234-4000-A000-000000000003', type:'score', matchId:'jogo-3',
  precondition, payload:{ s1:7, s2:6, sets:[{ gamesP1:7, gamesP2:6 }] }
};

assert.deepEqual(protocol.SUPPORTED_TYPES,['score','match-wo','roster-slot','start','finish','presence','court','phase-advance']);
const envelope = parseEnvelope(input);
assert.equal(envelope.operationId, input.operationId.toLowerCase());
assert.equal(envelope.sessionId, input.sessionId.toLowerCase());
assert.equal(Object.isFrozen(envelope.payload.sets[0]), true);
input.payload.sets[0].gamesP1 = 2;
assert.equal(envelope.payload.sets[0].gamesP1, 7);
assert.throws(() => parseEnvelope({ ...input, schemaVersion:2 }), {code:'schema-unsupported'});
assert.throws(() => parseEnvelope({ ...input, type:'wo' }), {code:'operation-unsupported'});
assert.throws(() => parseEnvelope({...input, tournament:game}), {code:'envelope-shape'});
assert.throws(() => parseEnvelope({...input, precondition:{...precondition, snapshot:game}}), {code:'precondition-ineligible'});
assert.throws(() => parseEnvelope({...input, precondition:null}), {code:'precondition-ineligible'});
assert.throws(() => parseEnvelope({...input, precondition:{...precondition, lineup:null}}), {code:'precondition-ineligible'});
assert.throws(() => parseEnvelope({...input, precondition:{...precondition, lineup:[['name:Kelly'], ['uid:u1']]}}),
  {code:'precondition-ineligible'});

for (const id of [input.operationId, '', 'abcdef01-1234-5000-a000-000000000003',
  'abcdef01-1234-4000-f000-000000000003', input.operationId + 'x']) {
  assert.equal((() => {
    try { parseEnvelope({ ...input, operationId:id }); return true; }
    catch (error) { return false; }
  })(), receipts.UUID_V4_RE.test(id), 'aceitação do UUID de recibo');
}

const getter = {};
Object.defineProperty(getter,'score',{ enumerable:true, get() { throw Error('getter executado'); } });
const dense = Array(1);
for (const payload of [getter, { nested:JSON.parse('{"__proto__":{}}') },
  { date:new Date() }, { array:dense }, { number:Infinity }, { number:NaN },
  { number:-0 }, { value:undefined }, { value:1n }, { fn(){} }]) {
  assert.throws(() => parseEnvelope({ ...input, payload }), {code:'envelope-json'});
}
const count = value => 1 + (value && typeof value === 'object'
  ? Object.values(value).reduce((total, entry) => total + count(entry), 0) : 0);
const emptyEnvelope = { ...input, payload:{ items:[] } };
const remaining = 256 - count(emptyEnvelope);
assert.doesNotThrow(() => parseEnvelope({ ...input, payload:{ items:Array(remaining).fill(null) } }));
assert.throws(() => parseEnvelope({ ...input, payload:{ items:Array(remaining + 1).fill(null) } }),
  {code:'envelope-limit'});
assert.throws(() => parseEnvelope({ ...input, payload:{ text:'ç'.repeat(17000) } }), {code:'envelope-limit'});

assert.deepEqual(classifySequence(0,envelope), {kind:'next'});
assert.deepEqual(classifySequence(-1,envelope), {kind:'reject',reason:'cursor-invalid'});
assert.deepEqual(classifySequence(0,{...envelope,seq:2}), {kind:'reject',reason:'gap'});
assert.deepEqual(classifySequence(1,envelope), {kind:'reject',reason:'receipt-missing'});
assert.deepEqual(classifySequence(0,envelope,envelope), {kind:'reject',reason:'receipt-ahead'});
assert.deepEqual(classifySequence(1,envelope,envelope), {kind:'replay'});
for (const key of ['sessionId','deviceId','seq','operationId']) {
  assert.deepEqual(classifySequence(1,envelope,{...envelope,[key]:'alterado'}),
    {kind:'reject',reason:'receipt-mismatch'}, key);
}
const last = {...envelope,seq:Number.MAX_SAFE_INTEGER};
assert.deepEqual(classifySequence(Number.MAX_SAFE_INTEGER - 1,last), {kind:'next'});
assert.deepEqual(classifySequence(Number.MAX_SAFE_INTEGER,last,last), {kind:'replay'});
assert.deepEqual(classifySequence(Number.MAX_SAFE_INTEGER + 1,last,last), {kind:'reject',reason:'cursor-invalid'});

assert.deepEqual(projectPrecondition({...game, resultAt:2, TV:'mudou', photoUrl:'x'},
  [[{identity:'uid:u1',name:'Novo'},lineup[0][1]],lineup[1]]), precondition);
assert.deepEqual(projectPrecondition({...game,sets:[{...game.sets[0],tiebreak:{p1:7,p2:5}}]},lineup), precondition);
assert.equal(projectPrecondition({...game,sets:[{...game.sets[0],tiebreak:{pointsP1:7,p1:6,p2:5}}]},lineup), null);
assert.equal(projectPrecondition({...game,scoreP1:NaN},lineup), null);
assert.equal(projectPrecondition({...game,scoreP1:-0},lineup).scoreP1, 0);
assert.equal(projectPrecondition({...game,isBye:true},lineup), null);
assert.equal(projectPrecondition(game, [[{identity:'name:Kelly'}],lineup[1]]), null);
assert.notDeepEqual(projectPrecondition(game, [[...lineup[0]].reverse(),lineup[1]]), precondition);
for (const patch of [{phaseIndex:2},{scoreP1:6},{winner:'p2'},{pendingResult:{proposedBy:'u2'}},
  {wo:true,woAbsentSide:'p2',woAbsent:'Bia'}]) {
  assert.notDeepEqual(projectPrecondition({...game,...patch},lineup), precondition);
}
console.log('✓ Modo Quadra: envelope imutável, sequência, repetição e precondição do jogo');
