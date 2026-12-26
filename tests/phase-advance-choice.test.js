'use strict';
const assert = require('node:assert/strict');
const core = require('../functions-autodraw/phase-advance-choice-core');
const receipts = require('../functions-autodraw/operation-receipt-core');
class ErrorType extends Error { constructor(code, message) { super(message); this.code=code; } }
const fixture = () => ({currentPhaseIndex:0, phases:[
  {kind:'classification',rounds:3}, {kind:'elimination',rounds:1}, {kind:'elimination',rounds:1}
]});
const echoes = () => [{classificationRounds:3},{classificationRounds:1},{classificationRounds:1}];
const decision = {from:0,to:1,option:'playin'};
let t=fixture();
core.apply(t,echoes(),decision,ErrorType);
assert.equal(t.phases[1].bracketResolution,'playin');
assert.equal(t.phases[0].rounds,3);
t=fixture();let old=echoes();old[1].bracketResolution='bye';old[2].bracketResolution='exclusion';
core.apply(t,old,null,ErrorType);assert.equal(t.phases[1].bracketResolution,'bye');
assert.equal(t.phases[2].bracketResolution,undefined);
t=fixture();t.phases[2].bracketResolution='bye';
core.apply(t,echoes(),null,ErrorType); // ausência não diverge
t=fixture();old=echoes();old[0].classificationRounds=2;
assert.throws(()=>core.apply(t,old,decision,ErrorType),/rodadas/);
assert.equal(t.phases[1].bracketResolution,undefined);
t=fixture();t.phases[1].elimination={bracketType:'double'};
assert.throws(()=>core.apply(t,echoes(),{...decision,option:'bye'},ErrorType),/inválida/);
t=fixture();t.phaseRounds=[null,{rounds:[{matches:[{}]}]}];
assert.throws(()=>core.apply(t,echoes(),decision,ErrorType),/materializada/);
t=fixture();assert.throws(()=>core.apply(t,echoes(),{...decision,to:2},ErrorType),/materializada/);
assert.throws(()=>core.apply(t,echoes(),{...decision,option:'arbitrary'},ErrorType),/inválida/);
// Simulação da releitura transacional e da chave de idempotência usada pelo handler.
const envelope={operationId:'123e4567-e89b-42d3-a456-426614174000',actorUid:'organizer',
  parentPath:'tournaments/tour_test',kind:'phase-advance',target:'0',action:'advance',payload:decision};
const prepared=receipts.prepare(envelope);
const saved=receipts.document(prepared,{ok:true,phaseIndex:1});
assert(receipts.matches(saved,receipts.prepare(envelope)));
assert(!receipts.matches(saved,receipts.prepare({...envelope,payload:{...decision,option:'bye'}})));
t=fixture();core.apply(t,echoes(),decision,ErrorType);t.currentPhaseIndex=1;t.phases[1].materializedAt='now';
assert.throws(()=>core.apply(t,[],{...decision,option:'bye'},ErrorType),/materializada/);
assert.equal(t.phases[1].bracketResolution,'playin');
assert.equal(receipts.replay(saved).phaseIndex,1);
console.log('✓ avanço: decisão, eco, legado, revisão e recibo');

// Exercita o painel real com UUID nativo e fallback criptográfico.
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const panelSource = fs.readFileSync(path.join(__dirname,'../js/views/tournaments-draw-prep.js'),'utf8')
  .match(/    window\._handleUnifiedOption = function[\s\S]*?\n    \};/)[0];
for (const crypto of [require('node:crypto').webcrypto,
  {getRandomValues: a => require('node:crypto').webcrypto.getRandomValues(a)}]) {
  const tournament = {...fixture(), _phaseResInfo:{nextIdx:1}};
  let advanced = false;
  const window = {crypto, _findTournamentById:()=>tournament, _clearPhaseResInfo:()=>{},
    _advanceMultiPhase:()=>{advanced=true;}};
  vm.runInNewContext(panelSource,{window,Uint8Array,document:{getElementById:()=>null,body:{style:{}}}});
  window._handleUnifiedOption('tour_test','playin');
  const d=window._phaseAdvanceDecisions.tour_test;
  assert(advanced && /^[0-9a-f-]{36}$/.test(d.operationId));
  assert.equal(tournament._phaseAdvanceDecision,undefined);
  const server=fixture();
  core.apply(server,echoes(),{from:d.from,to:d.to,option:d.option},ErrorType);
  assert.equal(server.phases[1].bracketResolution,'playin');
}
