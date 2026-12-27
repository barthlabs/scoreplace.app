'use strict';
const assert = require('node:assert/strict');
const {buildFinalReport, adaptTournament, reportWriteAction, resolveStoredReport} = require('./tournament-final-report-core');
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
assert.equal(dated.report.durationMs, null);
assert.equal(dated.report.administrativeClosedAt, Date.parse('2026-12-26T12:00:00Z'));

const tied = buildFinalReport(adaptTournament({matches:[{id:'draw',resultAt:123,scoreP1:4,scoreP2:4}],
  titleAwards:[{scope:'overall',winnerName:'Nome sem identidade'}]}, p => p.uid));
assert.equal(tied.report.completedMatches,1);
assert.equal(tied.report.titleWinnerCounts,null);

const firstGame = buildFinalReport(adaptTournament({tournamentStarted:true, finishedAt:5000,
  matches:[{id:'a',startedAt:3000},{id:'b',startedAt:2000},{id:'bye',isBye:true,startedAt:1000}]}, p => p.uid));
assert.equal(firstGame.report.actualStart,2000);
assert.equal(firstGame.report.actualEnd,null);
assert.equal(firstGame.report.durationMs,null);

assert.equal(dated.report.startSource,'tournament');
assert.equal(firstGame.report.startSource,'first_match_startedAt');
const conflict = buildFinalReport(adaptTournament({matches:[{id:'x'}],
  rounds:[{matches:[{id:'x',winner:'a'}]}]}, p => p.uid));
assert.equal(conflict.report.completedMatches,null);
assert(conflict.errors.includes('matches: ID com fatos conflitantes'));

const closed = {status:'finished', finishedAt:'2026-12-26T12:00:00Z'};
const nowClosed = {...closed, finishedAt:Date.parse(closed.finishedAt)};
assert.equal(reportWriteAction({status:'active'}, closed, nowClosed, false, undefined), 'create');
assert.equal(reportWriteAction(closed, closed, nowClosed, false), 'skip');
assert.equal(reportWriteAction(null, closed, nowClosed, false), 'skip');
assert.equal(reportWriteAction({status:'active'}, closed, {...nowClosed, finishedAt:nowClosed.finishedAt+1000}, false), 'skip');
assert.equal(reportWriteAction(closed, closed, nowClosed, true, 4), 'update');
assert.equal(reportWriteAction(closed, {...closed,lastResultAt:1}, {...nowClosed,lastResultAt:2}, true, 4), 'update');
assert.equal(reportWriteAction(closed, closed, {...nowClosed, finishedAt:nowClosed.finishedAt+1}, true, 2), 'skip');
assert.equal(reportWriteAction(closed, closed, {...nowClosed, status:'active'}, true, 2), 'skip');
for (const version of [undefined, 1, 2, 3]) {
  assert.equal(reportWriteAction(closed, closed, nowClosed, true, version), 'skip');
}
assert.equal(reportWriteAction({status:'active'}, closed, {status:'active'}, false), 'skip');
assert.equal(reportWriteAction({status:'active'}, {status:'finished'}, {status:'finished'}, false), 'skip');
assert.equal(reportWriteAction({status:'active', finishedAt:1000}, closed, nowClosed, false), 'create');

const finalMatch = {id:'terceiro', winner:'A', startedAt:1600};
const tournament = {
  participants:[{uid:'atleta-a'}, {uid:'atleta-b'}],
  finishedAt:5000, startDate:'2026-12-19', endDate:'2026-12-20',
  matches:[{id:'base', winner:'A', startedAt:3000}, finalMatch,
    {id:'bye', isBye:true, winner:'A', startedAt:1000}, {id:'folga', isSitOut:true, winner:'B'},
    {id:'pendente', winner:'B', pendingResult:{}}],
  phaseRounds:{2:{rounds:[{matches:[{id:'fase', resultAt:3800, scoreP1:4, scoreP2:4}]}]}},
  thirdPlaceMatch:finalMatch,
  rodadas:[{jogos:[{id:'rodada-legada', winner:'A', startedAt:2000}]}],
  groups:[{rounds:[[{id:'grupo-legado', winner:'B'}]]}],
  grupos:[{matches:[{id:'único-no-formato-antigo', winner:'B'}]}],
};
const normalized = input => buildFinalReport(adaptTournament(input, p => p.uid));
const dayOne=Date.parse('2026-12-19T12:00:00Z');
const lastSportResult=Date.parse('2026-12-20T21:00:00Z');
const administrativeClose=Date.parse('2026-12-27T12:00:00Z');
const paineirasShape={
  startDate:'2026-12-19',endDate:'2026-12-20',finishedAt:administrativeClose,
  participants:Array.from({length:120},(_,index)=>({uid:'synthetic-'+index})),
  matches:Array.from({length:122},(_,index)=>({
    id:'fixture-'+index,winner:'p1',startedAt:dayOne+index*1000,
    resultAt:index===121 ? lastSportResult : dayOne+(index+1)*1000
  }))
};
const clock=normalized(paineirasShape);
assert.deepEqual(clock.errors,[]);
assert.equal(clock.report.participants,120);
assert.equal(clock.report.completedMatches,122);
assert.equal(clock.report.administrativeClosedAt,administrativeClose);
assert.equal(clock.report.lastResultAt,lastSportResult);
assert.equal(clock.report.actualEnd,null);
assert.equal(clock.report.durationMs,null);
const beforeOfficialStart=normalized({
  finishedAt:administrativeClose,tournamentStarted:dayOne+1007,
  matches:[{id:'first',winner:'p1',startedAt:dayOne,resultAt:dayOne+1000}]
}).report;
assert.equal(beforeOfficialStart.actualStart,dayOne+1007);
assert.equal(beforeOfficialStart.lastResultAt,dayOne+1000);
assert.equal(beforeOfficialStart.durationMs,null);

for (const mark of [null, dayOne-1, administrativeClose+1, Math.floor(dayOne/1000), 'sem fuso']) {
  const changed=structuredClone(paineirasShape);
  changed.matches[121].resultAt=mark;
  assert.equal(normalized(changed).report.lastResultAt,null);
}
const missedFinish=normalized({...paineirasShape,finishedAt:null});
assert.equal(missedFinish.report.administrativeClosedAt,null);
assert.equal(missedFinish.report.lastResultAt,null);
const duplicatedClock=normalized({...paineirasShape,rounds:[{matches:[
  {...paineirasShape.matches[121],resultAt:lastSportResult-1}
]}]});
assert.equal(duplicatedClock.report.completedMatches,122);
assert.equal(duplicatedClock.report.lastResultAt,null);
const pendingClock=structuredClone(paineirasShape);
pendingClock.matches[121].pendingResult={};
assert.equal(normalized(pendingClock).report.lastResultAt,null);
const typedClock=structuredClone(paineirasShape);
typedClock.matches[121].resultAt={toMillis:()=>lastSportResult};
assert.equal(normalized(typedClock).report.lastResultAt,lastSportResult);

const corrected = normalized(tournament);
assert.deepEqual(corrected.errors, []);
assert.equal(corrected.report.version, 4);
assert.equal(corrected.report.completedMatches, 6);
assert.equal(normalized({...tournament, thirdPlaceMatch:{...finalMatch}}).report.completedMatches, 6);
assert.equal(corrected.report.actualStart, 1600);
assert.equal(corrected.report.durationMs, null);
assert.equal(normalized({...tournament,tournamentStarted:3000}).report.actualStart, 3000);
assert.equal(normalized({}).report.completedMatches, null);
const correctionConflict = normalized({...tournament, thirdPlaceMatch:{...finalMatch, pendingResult:{}}});
assert.match(correctionConflict.errors.join('\n'), /ID com fatos conflitantes/);

const manual = ['Ana','Bia','Cris','Dani','Eva','Fabi','Gabi','Helo'].map(name => ({name}));
const final = {id:'final',phaseIndex:1,category:'Feminino',bracket:'main',
  p1:'Ana / Bia', p2:'Cris / Dani',winner:'Ana / Bia',scoreP1:6,scoreP2:3};
const bronze = {id:'third',phaseIndex:1,category:'Feminino',bracket:'thirdplace',
  p1:'Eva / Fabi',p2:'Gabi / Helo',winner:'Gabi / Helo',scoreP1:1,scoreP2:6};
const sample = {status:'finished',rulesContractVersion:2,participants:manual,
  matches:[final,bronze],titleAwards:[{scope:'category',label:'Feminino',sourceMatchId:'final',winnerName:'Ana / Bia'}]};
const podiumReport = buildFinalReport(adaptTournament(sample,p=>p.name));
const podiums = podiumReport.report.podiums;
assert.deepEqual(podiums,[{category:'Feminino',tier:'',positions:[
  {rank:1,names:['Ana','Bia']},{rank:2,names:['Cris','Dani']},{rank:3,names:['Gabi','Helo']}
]}]);
function project(t) { return buildFinalReport(adaptTournament(t,p=>p.name)).report.podiums; }
assert.equal(project({...sample,matches:[final]})[0].positions.length,2);
for (const patch of [{status:'active'},{rulesContractVersion:1},{isSandbox:true},{testModeEnabled:true},
  {participants:[...manual,{name:'Ana'}]},
  {matches:[{...final,p2:'Ana / Dani'},bronze]},
  {matches:[{...final,scoreP1:3,scoreP2:6},bronze]}]) {
  assert.deepEqual(project({...sample,...patch}),[]);
}
const seriesFirst = {...final,seriesBestOf:3,seriesGameNumber:1};
const seriesLast = {...final,id:'final-S2',seriesBestOf:3,seriesGameNumber:2,seriesRootId:'final'};
const series = {...sample,matches:[seriesFirst,seriesLast,bronze],
  titleAwards:[{...sample.titleAwards[0],sourceMatchId:seriesLast.id}]};
assert.deepEqual(project(series),podiums);
assert.deepEqual(project({...series,matches:[{...seriesFirst,winner:'Cris / Dani',scoreP1:2,scoreP2:6},seriesLast]}),[]);
const another={...final,id:'final2',bracket:'prata',tierLabel:'Prata'};
const multi={...sample,matches:[final,bronze,another],titleAwards:[...sample.titleAwards,
  {...sample.titleAwards[0],sourceMatchId:another.id,label:'Feminino · Prata'}]};
assert.deepEqual(project(multi).map(section=>section.tier),['','Prata']);
const withConflict = project({...multi,matches:[...multi.matches,{...final,winner:'Cris / Dani',scoreP1:2,scoreP2:6}]});
assert.equal(withConflict.length,1);
assert.equal(withConflict[0].positions.length,2,'bronze sem chave explícita não é atribuído à linha restante');
const ranking = {...sample,matches:[],participants:manual.map(p=>({...p,uid:p.name})),
  titleAwards:[{scope:'category',label:'Feminino',winnerName:'Ana',winnerUids:['Ana'],rank:1},
    {scope:'category',label:'Feminino',winnerName:'Bia',winnerUids:['Bia'],rank:2}]};
assert.deepEqual(project(ranking)[0].positions,[{rank:1,names:['Ana']},{rank:2,names:['Bia']}]);

(async () => {
  const v4 = {report:corrected.report, highlights:[{metric:'participants', value:2}]};
  assert.deepEqual(await resolveStoredReport(v4, () => { throw Error('não deve recalcular v4'); }), v4);
  const {podiums:absent,...historicalReport} = corrected.report;
  const v3 = {report:{...historicalReport,version:3},highlights:v4.highlights};
  const enriched = await resolveStoredReport(v3, async()=>podiumReport);
  assert.deepEqual(enriched,{report:{...historicalReport,version:4,podiums},highlights:v4.highlights});
  assert.equal(v3.report.version,3);
  assert.equal(v3.report.podiums,undefined);
  const v2 = {report:{...corrected.report,version:2,actualEnd:5000,durationMs:3400},highlights:[{metric:'duration',value:1}]};
  const v2Stamp=JSON.stringify(v2);
  const rebuiltV2=await resolveStoredReport(v2, async()=>normalized(tournament));
  assert.equal(rebuiltV2.report.version,4);
  assert.equal(rebuiltV2.report.completedMatches,6);
  assert(!rebuiltV2.highlights.some(item=>item.metric==='duration'));
  const fallbackV2=await resolveStoredReport(v2, async()=>correctionConflict);
  assert.equal(fallbackV2.report.actualEnd,undefined);
  assert.equal(fallbackV2.report.durationMs,undefined);
  assert(!fallbackV2.highlights.some(item=>item.metric==='duration'));
  assert.equal(JSON.stringify(v2),v2Stamp,'leitura legada não sobrescreve objeto persistido');
  const v1 = {
    report:{...corrected.report, version:1, completedMatches:2, actualStart:3000, durationMs:2000},
    highlights:[{metric:'completedMatches', value:2}, {metric:'uniqueSpectators', value:200}],
  };
  // O callback representa o torneio dividido após hidratação, incluindo o mapa
  // de partidas da fase posterior. A camada de decisão não conhece Firestore.
  let reads = 0;
  for (const stored of [null, v1]) {
    const rebuilt = await resolveStoredReport(stored, async () => { reads++; return normalized(tournament); });
    assert.equal(rebuilt.report.completedMatches, 6);
    assert(rebuilt.highlights.some(item => item.metric === 'completedMatches' && item.value === 6));
  }
  assert.equal(reads, 2);
  const previous = JSON.stringify(v1);
  const partial = await resolveStoredReport(v1, async () => correctionConflict);
  assert.equal(partial.report.version, 1);
  assert.equal(partial.report.participants, 2);
  for (const key of ['completedMatches','actualStart','actualEnd','startSource','durationMs','delayMs']) {
    assert(!Object.hasOwn(partial.report, key), key);
  }
  assert.deepEqual(partial.highlights.map(item => item.metric), ['participants']);
  assert.equal(JSON.stringify(v1), previous);
  assert.equal(await resolveStoredReport(null, async () => correctionConflict), null);
  await assert.rejects(resolveStoredReport(v1, async () => { throw Error('leitura indisponível'); }), /leitura indisponível/);
  console.log('✓ relatório final: partidas canônicas, conflitos e consulta de snapshots legados');
})().catch(error => { console.error(error); process.exitCode = 1; });
