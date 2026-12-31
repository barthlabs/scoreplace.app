'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tieCore = require('../functions-autodraw/phase-tie-core');
const titles = require('../js/views/tournament-titles.js');

// Executa a função real do callable em isolamento: importar index.js registraria
// Functions e segredos; copiar sua regra para o teste faria o teste ficar verde
// mesmo que o servidor mudasse.
const source = fs.readFileSync(require.resolve('../functions-autodraw/index.js'), 'utf8');
const start = source.indexOf('function _resolveFinalClassificationTie(');
const end = source.indexOf('\nexports.regularizeTournamentContingency =', start);
assert(start >= 0 && end > start);
class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const games = [{ match: { id: 'm93', p1: 'A', p2: 'B', p1Uid: 'A', p2Uid: 'B', _gameNum: 93 } }];
const engine = {
  phaseGames: t => t.matches ? t.matches.map(match => ({ match })) : games,
  prevPhaseGroups: t => t.groups || [],
  groupTeamStandings: g => g.standings
};
const drawWindow = {
  _phasesEngine: engine,
  ScoreplaceTournamentTitles: titles,
  _computeStandings: t => t.standings,
  _standingsCompareConfig: (a, b) => b.wins - a.wins,
  _standingsCompare: (a, b) => b.wins - a.wins,
  _standingsOrdemChave: matches => Object.fromEntries(matches.flatMap((match, index) =>
    [[String(match.p1Uid || match.p1), index * 2], [String(match.p2Uid || match.p2), index * 2 + 1]])),
  _standingsBuildH2H: () => ({}),
  _slotUids: (match, side) => [match[side + 'Uid']],
  _assignGlobalGameNumbers: () => {}
};
const context = { HttpsError, drawWindow, phaseCompleteFn: () => true,
  _phaseTieCore: tieCore, _courtOccupancy: { occupiesCourt: () => false } };
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);
const resolveTie = context._resolveFinalClassificationTie;
const tournament = () => ({
  phases: [{ kind: 'classification', classification: { structure: 'round_robin' },
    scoring: { setsToWin: 1 } }],
  currentPhaseIndex: 0, fmt2: { tieResolution: 'singles_then_draw' },
  tiebreakers: ['vitorias', 'sorteio'], courtNames: ['Quadra 1'],
  standings: [{ uid: 'A', name: 'A', wins: 1 }, { uid: 'B', name: 'B', wins: 1 }]
});
const now = '2026-11-03T12:00:00.000Z';
let t = tournament();
let flow = resolveTie(t, null, now);
assert.equal(flow.status, 'choice');
assert.equal(flow.tie.firstExtraGameNumber, '93A');
flow = resolveTie(t, { type: 'play', decisionId: flow.tie.decisionId }, now);
assert.equal(flow.status, 'pending');
assert.equal(flow.changed, true);
t = structuredClone(t); // a callable persiste a decisão; a próxima chamada relê o documento
const decisionId = flow.tie.decisionId;
const retryPlay = resolveTie(t, { type: 'play', decisionId }, now);
assert.equal(retryPlay.status, 'pending');
assert.equal(retryPlay.changed, false);
assert.equal(t.phaseTieDecisions['0'][decisionId].matches.length, 1);
assert.equal(flow.decision.matches[0].displayGameNumber, '93A');
const matchId = flow.decision.matches[0].id;
flow = resolveTie(t, { type: 'court', decisionId: flow.tie.decisionId,
  matchId, court: 'Quadra 1' }, now);
assert.equal(flow.decision.matches[0].court, 'Quadra 1');
flow = resolveTie(t, { type: 'score', decisionId: flow.tie.decisionId,
  matchId, sets: [{ p1: 4, p2: 5 }] }, now);
assert.equal(flow.status, 'ready', 'placar da simples define a classificação sem confirmar outra vez');
assert.equal(flow.changed, true);
t = structuredClone(t); // o placar extra precisa sobreviver à próxima transação
assert.equal(t.phaseTieDecisions['0'][decisionId].matches[0].winnerKey, 'uid:B');
assert.equal(t.phaseTieDecisions['0'][decisionId].status, 'complete');
const retryConfirm = resolveTie(t, { type: 'confirm', decisionId }, now);
assert.equal(retryConfirm.status, 'ready');
assert.equal(retryConfirm.changed, false);
assert.equal(titles.resolve(t, { engine: { phaseComplete: () => true },
  standings: () => t.standings }).titles[0].winnerName, 'B');
const corrected = structuredClone(t);
corrected.standings[0].wins = 2;
const cleared = resolveTie(corrected, null, now);
assert.equal(cleared.status, 'ready');
assert.equal(cleared.changed, true);
assert.equal(corrected.phaseTieDecisions['0'][decisionId], undefined);
assert.equal(corrected.history.at(-1).phaseTieDecision.matches[0].winnerKey, 'uid:B');
assert.equal(titles.resolve(corrected, { engine: { phaseComplete: () => true },
  standings: () => corrected.standings }).ok, true);
const changedRule = structuredClone(t);
changedRule.fmt2.tieResolution = 'none';
const archivedByRule = resolveTie(changedRule, null, now);
assert.equal(archivedByRule.status, 'ready');
assert.equal(archivedByRule.changed, true);
assert.equal(changedRule.phaseTieDecisions['0'], undefined);
assert.equal(changedRule.history.at(-1).phaseTieDecision.matches[0].winnerKey, 'uid:B');
const changedToTeams = structuredClone(t);
drawWindow.ScoreplaceTeamCompetition = { rankingConfigForTournament: () => ({ enabled: true }) };
const archivedByTeams = resolveTie(changedToTeams, null, now);
assert.equal(archivedByTeams.status, 'ready');
assert.equal(archivedByTeams.changed, true);
assert.equal(changedToTeams.phaseTieDecisions['0'], undefined);
drawWindow.ScoreplaceTeamCompetition = { rankingConfigForTournament: () => ({
  enabled: true, rankingDecisionError: 'invalid-explicit-ranking' }) };
assert.throws(() => resolveTie(tournament(), null, now),
  error => error.code === 'failed-precondition' && /classificação por times/i.test(error.message),
  'política marcada inválida impede encerramento por classificação individual');
delete drawWindow.ScoreplaceTeamCompetition;
const beforeLastPhase = structuredClone(t);
beforeLastPhase.phases.push({ kind: 'elimination' });
beforeLastPhase.fmt2.tieResolution = 'none';
beforeLastPhase.phaseTieDecisions['0'][decisionId].status = 'review';
assert.equal(resolveTie(beforeLastPhase, null, now).status, 'ready');
assert.equal(titles.resolve(beforeLastPhase, { engine: { phaseComplete: () => true },
  standings: () => beforeLastPhase.standings }).reason, 'more-phases',
  'fase não final nunca atribui título, antes de consultar decisões pendentes');
const incomplete = structuredClone(t);
context.phaseCompleteFn = () => false;
assert.throws(() => resolveTie(incomplete, null, now), /Conclua os jogos/,
  'fase incompleta permanece bloqueada até concluir os jogos');
context.phaseCompleteFn = () => true;

const automatic = tournament();
automatic.fmt2.tieResolution = 'draw_order';
assert.equal(resolveTie(automatic, null, now).status, 'ready');
assert.equal(titles.resolve(automatic, { engine: { phaseComplete: () => true },
  standings: () => automatic.standings }).titles[0].winnerName, 'A');
const untied = tournament();
untied.standings[0].wins = 2;
assert.equal(resolveTie(untied, null, now).status, 'ready');
assert.equal(untied.phaseTieDecisions, undefined);
const manualAthletes = tournament();
manualAthletes.standings.forEach(row => { delete row.uid; });
assert.equal(resolveTie(manualAthletes, null, now).status, 'choice');
assert.throws(() => resolveTie(tournament(), { type: 'score', decisionId: 'forged',
  matchId: 'm93', sets: [{ p1: 6, p2: 4 }] }, now), /desatualizada/);
const grouped = tournament();
grouped.phases[0].classification.structure = 'groups';
grouped.phases[0].gruposCount = 2;
grouped.groups = [
  { name: 'Leste', matches: [{ id: 'g93', p1: 'A', p2: 'B', p1Uid: 'A', p2Uid: 'B', _gameNum: 93 }],
    standings: [{ uid: 'A', name: 'A', wins: 1 }, { uid: 'B', name: 'B', wins: 1 }] },
  { name: 'Oeste', matches: [{ id: 'g94', p1: 'C', p2: 'D', p1Uid: 'C', p2Uid: 'D', _gameNum: 94 }],
    standings: [{ uid: 'C', name: 'C', wins: 2 }, { uid: 'D', name: 'D', wins: 1 }] }
];
grouped.matches = grouped.groups.flatMap(group => group.matches);
let groupFlow = resolveTie(grouped, null, now);
assert.equal(groupFlow.tie.decisionId, 'group-0:0:1');
groupFlow = resolveTie(grouped, { type: 'draw', decisionId: groupFlow.tie.decisionId }, now);
assert.equal(groupFlow.status, 'ready');
assert.deepEqual(titles.resolve(grouped, { engine: { ...engine, phaseComplete: () => true } })
  .titles.map(title => title.winnerName), ['A', 'C']);
// A política explícita, e não o ID, define a fronteira do vice.
const rotation = tournament();
rotation.id = 'tour_1790000000000_0123456789abcdef0123456789abcdef';
rotation.phases[0].classification.rotationCategoryRules = [{category:'Masc C',destination:'ranking',rounds:7}];
rotation.standings = [
  {uid:'A',name:'A',wins:2},
  {uid:'B',name:'B',wins:1},
  {uid:'C',name:'C',wins:1}
];
rotation.matches = [
  {id:'r93',p1:'A',p2:'B',p1Uid:'A',p2Uid:'B',_gameNum:93},
  {id:'r94',p1:'A',p2:'C',p1Uid:'A',p2Uid:'C',_gameNum:94}
];
engine.rotationRankingPools = t => [{id:'Masc C',rows:t.standings}];
assert.equal(resolveTie(rotation,null,now).status,'ready','torneio legado não passa a exigir desempate pelo vice');
rotation.fmt2.titleRankingAwards=[{rank:1,titleName:'Primeiro'},{rank:2,titleName:'Segundo'}];
assert.equal(resolveTie(rotation,null,now).status,'choice','política explícita exige desempate pelo vice');
rotation.id = 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
assert.equal(resolveTie(rotation,null,now).status,'choice','outro ID com política igual exige o mesmo desempate');
delete rotation.fmt2.titleRankingAwards;
assert.equal(resolveTie(rotation,null,now).status,'choice','documento histórico conserva o corte do vice até migração');
rotation.fmt2.titleRankingAwards=[{rank:1,titleName:'Primeiro'}];
assert.equal(resolveTie(rotation,null,now).status,'ready',
  'lista explícita só do primeiro lugar prevalece mesmo no ID histórico');
const mixed = structuredClone(rotation);
mixed.id = 'tour_synthetic_mixed';
mixed.fmt2.titleRankingAwards = [{rank:1,titleName:'Primeiro'},{rank:2,titleName:'Segundo'}];
mixed.fmt2.tieSinglesPoints = 7;
mixed.fmt2.tieSinglesMargin = 2;
mixed.phases = [
  {kind:'classification',classification:rotation.phases[0].classification,scoring:{setsToWin:2}},
  {kind:'elimination',scoring:{setsToWin:3}}
];
mixed.currentPhaseIndex = 1;
mixed.matches = rotation.matches.map(match => ({...match,phaseIndex:0})).concat({
  id:'final-other-category',phaseIndex:1,category:'Outra categoria',bracket:'main',
  p1:'Dupla Um',p2:'Dupla Dois',team1Uids:['D1','D2'],team2Uids:['D3','D4'],
  winner:'Dupla Um',winnerUids:['D1','D2']
});
const originalPhaseGames = engine.phaseGames;
engine.phaseGames = (t, index) => (t.matches || []).filter(match => (match.phaseIndex || 0) === index)
  .map(match => ({match}));
engine.rotationRankingPools = t => [{id:'ranking-mixed',group:{category:'Masc C',
  matches:t.matches.filter(match => !match.phaseIndex)},rows:t.standings}];
let mixedFlow = resolveTie(mixed,null,now);
assert.equal(mixedFlow.status,'choice','ranking de torneio misto exige desempate do vice no encerramento');
assert.equal(mixedFlow.tie.cut,2);
mixedFlow = resolveTie(mixed,{type:'play',decisionId:mixedFlow.tie.decisionId},now);
assert.equal(mixedFlow.status,'pending');
assert.equal(mixedFlow.decision.setsToWin,1,
  'a simples extra tem um set mesmo quando as fases usam dois e três sets');
assert.deepEqual([mixedFlow.decision.pointsToWin,mixedFlow.decision.pointMargin],[7,2]);
const mixedDecisionId = mixedFlow.tie.decisionId;
const mixedMatch = mixedFlow.decision.matches[0];
assert.throws(() => resolveTie(structuredClone(mixed),{type:'score',decisionId:mixedDecisionId,
  matchId:mixedMatch.id,sets:[{p1:7,p2:5},{p1:7,p2:5}]},now),
  {code:'failed-precondition'},'dois sets são recusados na simples extra');
mixedFlow = resolveTie(mixed,{type:'score',decisionId:mixedDecisionId,
  matchId:mixedMatch.id,sets:[{p1:7,p2:5}]},now);
assert.equal(mixedFlow.status,'ready');
assert(mixed.phaseTieDecisions['1'][mixedDecisionId],
  'a decisão operacional fica na fase atual para o painel de encerramento');
const mixedAwards = titles.resolve(mixed,{engine:{...engine,phaseComplete:()=>true}});
assert.equal(mixedAwards.ok,true);
assert.equal(mixedAwards.titles.find(award => award.titleName === 'Segundo').winnerUids[0],
  mixedMatch.p1.key.slice(4),'a decisão confirmada define o vice sem alterar a final de outra categoria');
assert(mixedAwards.titles.some(award => award.sourceMatchId === 'final-other-category'));
engine.phaseGames = originalPhaseGames;
delete engine.rotationRankingPools;
const refereeFinal = tournament();
refereeFinal.fmt2.tieResolution = 'referee_draw';
refereeFinal.rankingPrimary = 'wins';
refereeFinal.tiebreakers = ['saldo_games','sorteio'];
let refereeFinalFlow = resolveTie(refereeFinal,null,now);
assert.equal(refereeFinalFlow.status,'pending',
  'empate final com sorteio presencial persiste a decisão pendente');
assert.equal(refereeFinalFlow.tie.firstExtraGameNumber,undefined,
  'sorteio presencial não cria partida extra');
assert.equal(refereeFinalFlow.decision.matches.length,0,
  'a decisão pendente de sorteio não gera jogo extra');
const refereeDecisionId = refereeFinalFlow.tie.decisionId;
assert.throws(() => resolveTie(refereeFinal,{type:'draw',decisionId:refereeFinalFlow.tie.decisionId,
  orderedKeys:['uid:A']},now),{code:'failed-precondition'});
refereeFinalFlow = resolveTie(refereeFinal,{type:'choice',decisionId:refereeFinalFlow.tie.decisionId,
  chosenKey:'uid:B'},now);
assert.equal(refereeFinalFlow.status,'ready');
assert.deepEqual(refereeFinalFlow.orderedPools[0].rows.map(row=>row.name),['B','A']);
assert.equal(refereeFinal.phaseTieDecisions['0'][refereeDecisionId].selectedKey,'uid:B');
console.log('✓ encerramento: empate, simples, placar e título sem confirmação extra');
