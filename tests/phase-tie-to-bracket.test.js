'use strict';
const assert = require('node:assert/strict');
global.window = global;
require('../js/views/format2.js');
require('../js/views/tournament-titles.js');
const engine = require('../js/views/phases-engine.js');
const tie = require('../functions-autodraw/phase-tie-core');

const mapping = [
  { dest: 'line_a', rankFrom: 1, rankTo: 2 },
  { dest: 'line_b', rankFrom: 3, rankTo: 4 }
];
const nextPhase = { fixedPairs: true, pairingStrategy: 'top', source: { scope: 'per_group', mapping } };
const rows = ['A', 'B', 'C', 'D'].map((name, index) => ({ uid: name, name, wins: index ? 1 : 3 }));
const pool = [{ id: 'group-0', rows }];
const compare = () => {
  const cmp = (a, b) => b.wins - a.wins;
  cmp.originalOrder = { A: 0, B: 1, C: 2, D: 3 };
  return cmp;
};

function entrants(name, decision) {
  const group = { name, standings: decision.orderedPools[0].rows };
  return engine.buildEntrantsByDest([group], mapping, true, g => g.standings, 'top', { scope: 'per_group' });
}
function pairs(byDest, dest) {
  return (byDest[dest] || []).map(team => (team.participants || []).map(p => p.name).join('+'));
}

const tournamentDraw = {};
const direct = tie.resolvePhaseTies(tournamentDraw, 0, pool, nextPhase, compare, null, 1, true);
assert.equal(direct.status, 'ready');
const oldOrder = entrants('Qualquer nome 1', direct);
assert.deepEqual(pairs(oldOrder, 'line_a'), ['A+B']);
assert.deepEqual(pairs(oldOrder, 'line_b'), ['C+D']);

const tournamentTriangular = {};
let flow = tie.resolvePhaseTies(tournamentTriangular, 0, pool, nextPhase, compare, null, 1);
assert.equal(flow.status, 'choice');
flow = tie.resolvePhaseTies(tournamentTriangular, 0, pool, nextPhase, compare,
  { type: 'play', decisionId: flow.tie.decisionId }, 1);
const triangularId = flow.tie.decisionId;
for (const scores of [[4, 5], [4, 5]]) {
  const nextMatch = flow.decision.matches.find(match => !match.winnerKey);
  assert.ok(nextMatch, 'a próxima simples surge após o resultado anterior');
  flow = tie.resolvePhaseTies(tournamentTriangular, 0, pool, nextPhase, compare,
    { type: 'score', decisionId: flow.tie.decisionId,
      matchId: nextMatch.id, sets: [{ p1: scores[0], p2: scores[1] }] }, 1);
}
assert.equal(flow.status, 'ready');
assert.equal(tournamentTriangular.phaseTieDecisions['0'][triangularId].matches.length, 2,
  'duas simples resolveram a vaga restante sem pedir confirmação');
const afterPlay = entrants('Outro nome sem regra especial', flow);
assert.deepEqual(pairs(afterPlay, 'line_a'), ['A+D']);
assert.deepEqual(pairs(afterPlay, 'line_b'), ['C+B']);

// A escolha presencial grava somente um atleta; o corte leva o primeiro já
// classificado e quem foi escolhido entre os empatados.
const refereeTournament = { fmt2:{tieResolution:'referee_draw'} };
const refereeRows = [
  {uid:'luiz',name:'Luiz Neves',wins:3},
  {uid:'charles',name:'Charles Dokter',wins:1},
  {uid:'rodrigo',name:'Rodrigo Barth',wins:1},
  {uid:'ronaldo',name:'Ronaldo Silva',wins:1}
];
const refereeNext = {fixedPairs:true,pairingStrategy:'top',source:{scope:'per_group',
  qualifyTopN:2,mapping:[{dest:'main',rankFrom:1,rankTo:2}]}};
let refereeFlow = tie.resolvePhaseTies(refereeTournament,0,[{id:'group-0',group:{name:'Grupo 3',category:'Masc D+/C-'},rows:refereeRows}],
  refereeNext,()=>((a,b)=>b.wins-a.wins),null,1,false,null,'2026-12-18T10:00:00Z',{persistRefereeDraw:true});
assert.equal(refereeFlow.status,'pending');
refereeFlow = tie.resolvePhaseTies(refereeTournament,0,[{id:'group-0',group:{name:'Grupo 3',category:'Masc D+/C-'},rows:refereeRows}],
  refereeNext,()=>((a,b)=>b.wins-a.wins),
  {type:'choice',decisionId:refereeFlow.tie.decisionId,chosenKey:'uid:rodrigo'},1,false,null,'2026-12-18T10:01:00Z');
const selectedEntrants = engine.buildEntrantsByDest([{name:'Grupo 3',standings:refereeFlow.orderedPools[0].rows}],
  refereeNext.source.mapping,true,group=>group.standings,'top',{scope:'per_group'});
assert.deepEqual(pairs(selectedEntrants,'main'),['Luiz Neves+Rodrigo Barth'],
  'a próxima chave inclui somente o primeiro garantido e quem a direção escolheu');
assert.equal(refereeTournament.phaseTieDecisions['0']['group-0:1:3'].selectedKey,'uid:rodrigo');
assert.equal(Object.hasOwn(refereeTournament.phaseTieDecisions['0']['group-0:1:3'],'order'),false,
  'o registro do sorteio não inventa uma ordem entre os que não avançaram');
assert.deepEqual(refereeFlow.orderedPools[0].rows.map(row=>row.name),
  ['Luiz Neves','Rodrigo Barth','Charles Dokter','Ronaldo Silva'],
  'a ordem restante só serve para preservar o empate e não muda a vaga');
for (const chosenKey of ['uid:charles','uid:rodrigo','uid:ronaldo']) {
  const tournament = { fmt2:{tieResolution:'referee_draw'} };
  const pending = tie.resolvePhaseTies(tournament,0,[{id:'group-0',group:{name:'Grupo 3'},rows:refereeRows}],
    refereeNext,()=>((a,b)=>b.wins-a.wins),null,1,false,null,'2026-12-18T10:02:00Z',{persistRefereeDraw:true});
  const choice = tie.resolvePhaseTies(tournament,0,[{id:'group-0',group:{name:'Grupo 3'},rows:refereeRows}],
    refereeNext,()=>((a,b)=>b.wins-a.wins),
    {type:'choice',decisionId:pending.tie.decisionId,chosenKey},1,false,null,'2026-12-18T10:03:00Z');
  const next = engine.buildEntrantsByDest([{name:'Grupo 3',standings:choice.orderedPools[0].rows}],
    refereeNext.source.mapping,true,group=>group.standings,'top',{scope:'per_group'});
  const selected = refereeRows.find(row=>'uid:'+row.uid===chosenKey).name;
  assert.deepEqual(pairs(next,'main'),['Luiz Neves+'+selected],
    'qualquer um dos três pode ser escolhido e apenas ele ocupa a vaga do empate');
}

// A chave antecipada deve reler a escolha persistida. Antes, o comando usava
// a ordem bruta do empate e podia chamar quem o árbitro não classificou.
const official = {
  phases:[{}, {fixedPairs:true,pairingStrategy:'top',source:{scope:'per_group',
    mapping:[{dest:'main',rankFrom:1,rankTo:2}]}}],
  groups:[{name:'Masc B- C+ · Grupo 1',category:'Masc B- C+',matches:[{winner:'A'}]}],
  phaseTieDecisions:{'0':{'group-0:1:2':{
    status:'complete',reason:'referee-in-person-choice',
    contenders:['uid:kevin','uid:fabio'],selectedKey:'uid:fabio',qualifierSlots:1
  }}}
};
const officialRows = [
  {uid:'gustavo',name:'Gustavo Toledo'},
  {uid:'kevin',name:'Kevin Bree'},
  {uid:'fabio',name:'Fábio Ruggiero'},
  {uid:'wilson',name:'Wilson'}
];
const resolved = engine.resolveOfficialGroupSlot(official,1,'Masc B- C+',
  'Masc B- C+ · Grupo 1',()=>officialRows);
assert.deepEqual((resolved.participants||[]).map(p=>p.name),['Gustavo Toledo','Fábio Ruggiero']);
console.log('phase-tie-to-bracket: ok');
