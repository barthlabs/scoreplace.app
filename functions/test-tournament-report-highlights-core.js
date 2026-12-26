'use strict';
const assert = require('node:assert/strict');
const {selectHighlights} = require('./tournament-report-highlights-core');
const {buildFinalReport} = require('./tournament-final-report-core');
const base = {report:{participants:3,completedMatches:2,durationMs:60000,titleWinnerCounts:[2],
  spectators:{uniqueCount:20,sessions:30}},errors:[]};
const before = JSON.stringify(base), selected = selectHighlights(base);
assert.deepEqual(selected.items.map(x=>x.metric),['participants','completedMatches','duration','titles','uniqueSpectators','viewingSessions']);
assert.equal(selected.items[2].value,1);
assert.equal(selected.items[3].value,1);
assert(Object.isFrozen(selected) && Object.isFrozen(selected.items) && selected.items.every(Object.isFrozen));
assert.equal(JSON.stringify(base),before);
for (const n of [19,20,21]) {
  const out=selectHighlights({...base,report:{...base.report,spectators:{uniqueCount:n,sessions:0}}});
  assert.equal(out.items.some(x=>x.metric==='uniqueSpectators'),n>=20);
}
for (const n of [29,30,31]) {
  const out=selectHighlights({...base,report:{...base.report,spectators:{uniqueCount:0,sessions:n}}});
  assert.equal(out.items.some(x=>x.metric==='viewingSessions'),n>=30);
}
for (const ms of [59999,60000,null]) {
  const out=selectHighlights({...base,report:{...base.report,durationMs:ms}});
  assert.equal(out.items.some(x=>x.metric==='duration'),ms===60000);
}
for (const bad of [null,0,-1,'50',true,20.5,NaN,Infinity]) {
  assert.throws(()=>selectHighlights(base,{minUnique:bad}),TypeError);
}
for (const bad of ['3',true,20.5,NaN,Infinity,-1]) {
  assert.throws(()=>selectHighlights({...base,report:{...base.report,participants:bad}}),TypeError);
}
assert.throws(()=>selectHighlights(null),TypeError);
assert.throws(()=>selectHighlights({errors:[]}),TypeError);
assert.throws(()=>selectHighlights({...base,report:{...base.report,durationMs:-1}}),TypeError);
assert.deepEqual(selectHighlights({...base,errors:['erro']}).items,[]);
assert.deepEqual(selectHighlights({report:{participants:0,completedMatches:0,titleWinnerCounts:[],durationMs:null,spectators:null},errors:[]}).items,[]);
const privateReport=buildFinalReport({participants:['private-person'],spectators:{uniqueIds:['private-viewer'],sessions:35}});
assert(!JSON.stringify(selectHighlights(privateReport)).includes('private-'));
console.log('✓ destaques agregados para revisão');
