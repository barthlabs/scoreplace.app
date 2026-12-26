'use strict';
const assert = require('node:assert/strict');
const {buildFinalReport} = require('./tournament-final-report-core');
const fixture = {
  planned:{start:1000}, actual:{start:1500,end:4500},
  participants:['private-player','private-player','other'],
  matches:[{id:'private-match',status:'completed',isBye:false},
    {id:'private-match',status:'completed',isBye:false},
    {id:'bye',status:'completed',isBye:true},{id:'open',status:'pending',isBye:false}],
  titles:[{scopeId:'overall',winnerIds:['private-player','other']},{scopeId:'category',winnerIds:['other']}],
  spectators:{uniqueIds:['private-viewer','private-viewer'],sessions:3}
};
const {report,errors} = buildFinalReport(fixture);
assert.deepEqual(errors, []);
assert.equal(report.participants,2);
assert.equal(report.completedMatches,1);
assert.deepEqual(report.titleWinnerCounts,[2,1]);
assert.deepEqual(report.spectators,{uniqueCount:1,sessions:3});
assert.equal(report.durationMs,3000);
assert.equal(report.delayMs,500);
assert(!JSON.stringify(report).includes('private-'));
assert.equal(buildFinalReport().report.spectators,null);
assert.equal(buildFinalReport({participants:[],matches:[],titles:[],spectators:{uniqueIds:[],sessions:0}}).report.spectators.uniqueCount,0);
assert.equal(buildFinalReport({matches:[{id:'x',status:'completed'}]}).report.completedMatches,null);
assert.equal(buildFinalReport({actual:{start:2000,end:1000}}).report.durationMs,null);
assert(buildFinalReport({actual:{start:'invalid'}}).errors.length);
assert(buildFinalReport({titles:[{scopeId:'x',winnerIds:['a']},{scopeId:'x',winnerIds:['b']}]}).errors.length);
assert(buildFinalReport({participants:['',null]}).errors.length);
assert.equal(buildFinalReport({planned:{start:2000},actual:{start:1000}}).report.delayMs,0);
assert(buildFinalReport({matches:[{id:'x',status:'completed',isBye:false},{id:'x',status:'pending',isBye:false}]}).errors.length);
assert(buildFinalReport(null).errors.length);
console.log('✓ relatório final agregado');
const {adaptTournament} = require('./tournament-final-report-core');
const adapted=adaptTournament({participants:[{uid:'a'},{uid:'a'}],
  matches:[{id:'1',winner:'p1'},{id:'2',isBye:true,winner:'p1'}],
  rounds:[{matches:[{id:'1',winner:'p1'},{id:'3',winner:'p2',pendingResult:{}}]}],
  titleAwards:[{scope:'overall',winnerId:'a'}]},p=>p.uid);
const ar=buildFinalReport(adapted);
assert.equal(ar.report.participants,1);
assert.equal(ar.report.completedMatches,1);
assert.deepEqual(ar.report.titleWinnerCounts,[1]);
assert.equal(ar.report.spectators,null);

const dated = buildFinalReport(adaptTournament({
  tournamentStarted:Date.parse('2026-12-26T10:00:00Z'),
  finishedAt:'2026-12-26T12:00:00Z'
}, p => p.uid));
assert.deepEqual(dated.errors, []);
assert.equal(dated.report.actualStart, Date.parse('2026-12-26T10:00:00Z'));
assert.equal(dated.report.durationMs, 7200000);

const tied = buildFinalReport(adaptTournament({matches:[{id:'draw',resultAt:123,scoreP1:4,scoreP2:4}],
  titleAwards:[{scope:'overall',winnerName:'Nome sem identidade'}]}, p => p.uid));
assert.equal(tied.report.completedMatches,1);
assert.equal(tied.report.titleWinnerCounts,null);

const firstGame = buildFinalReport(adaptTournament({tournamentStarted:true, finishedAt:5000,
  matches:[{id:'a',startedAt:3000},{id:'b',startedAt:2000},{id:'bye',isBye:true,startedAt:1000}]}, p => p.uid));
assert.equal(firstGame.report.actualStart,2000);
assert.equal(firstGame.report.durationMs,3000);

assert.equal(dated.report.startSource,'tournament');
assert.equal(firstGame.report.startSource,'first_match_startedAt');
const conflict = buildFinalReport(adaptTournament({matches:[{id:'x'}],
  rounds:[{matches:[{id:'x',winner:'a'}]}]}, p => p.uid));
assert.equal(conflict.report.completedMatches,null);
assert(conflict.errors.includes('matches: ID com fatos conflitantes'));

const { reportWriteAction } = require('./tournament-final-report-core');
const closed = {status:'finished', finishedAt:'2026-12-26T12:00:00Z'};
const nowClosed = {...closed, finishedAt:Date.parse(closed.finishedAt)};
assert.equal(reportWriteAction({status:'active'}, closed, nowClosed, false), 'create');
assert.equal(reportWriteAction(closed, closed, nowClosed, false), 'skip');
assert.equal(reportWriteAction(null, closed, nowClosed, false), 'skip');
assert.equal(reportWriteAction({status:'active'}, closed, {...nowClosed, finishedAt:nowClosed.finishedAt+1000}, false), 'skip');
assert.equal(reportWriteAction(closed, closed, nowClosed, true), 'update');
assert.equal(reportWriteAction({status:'active'}, closed, {status:'active'}, false), 'skip');
assert.equal(reportWriteAction({status:'active'}, {status:'finished'}, {status:'finished'}, false), 'skip');
assert.equal(reportWriteAction({status:'active', finishedAt:1000}, closed, nowClosed, false), 'create');
