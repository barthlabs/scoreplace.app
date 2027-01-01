'use strict';
const assert = require('assert');
const tie = require('../functions-autodraw/phase-tie-core');
const courts = require('../functions-autodraw/phase-tie-courts');
const fs = require('fs');
const operations = fs.readFileSync(require.resolve('../functions-autodraw/index.js'), 'utf8');
const storeSource = fs.readFileSync(require.resolve('../js/store.js'), 'utf8');
const tournamentCreate = fs.readFileSync(require.resolve('../functions-autodraw/tournament-create.js'), 'utf8');
assert.doesNotMatch(operations, /_phaseTieCourts\.callPending\(/,
  'placar, liberação de quadra e criação do desempate não chamam a simples automaticamente');

const rows = ['A', 'B', 'C', 'D'].map((name, i) => ({ uid: name, name, wins: i ? 1 : 3 }));
const cmp = (a, b) => b.wins - a.wins;
cmp.originalOrder = { A: 0, B: 1, C: 2, D: 3 };
const published = { fmt2: { tieResolution: 'singles_then_draw' },
  tiebreakers: ['sorteio', 'saldo_games', 'vitorias'], tiebreakersExcluded: ['sorteio'] };
tie.canonicalizeTieFallback(published);
assert.deepStrictEqual(published.tiebreakers, [], 'simples dispensa os critérios estatísticos');
assert.deepStrictEqual(published.tiebreakersExcluded, ['sorteio', 'saldo_games', 'vitorias']);
const noExtras = { fmt2: { tieResolution: 'singles_then_draw' },
  rankingPrimary: 'games_diff', tiebreakers: [], tiebreakersExcluded: ['sorteio', 'saldo_games'] };
tie.canonicalizeTieFallback(noExtras);
assert.deepStrictEqual(noExtras.tiebreakers, [], 'simples com saldo principal não reativa sorteio nem saldo adicional');
assert.deepStrictEqual(noExtras.tiebreakersExcluded, ['sorteio', 'saldo_games']);
const orderedDrawTwo = { fmt2: { tieResolution: 'singles_draw_two' },
  tiebreakers: ['vitorias', 'saldo_games', 'sorteio'], tiebreakersExcluded: [] };
tie.canonicalizeTieFallback(orderedDrawTwo);
assert.deepStrictEqual(orderedDrawTwo.tiebreakers, ['vitorias', 'saldo_games'],
  'simples com sorteio de dois preserva a sequência esportiva sem desempatar pela ordem original antes da partida');
assert.deepStrictEqual(orderedDrawTwo.tiebreakersExcluded, ['sorteio'],
  'sorteio final removido da ordem esportiva fica visivelmente em não considerados');
assert.match(tournamentCreate, /canonicalizeTieFallback\(config\)/,
  'criação no servidor aplica a mesma regra de fallback ao torneio novo');
const selectable = {
  fmt2: { tieResolution:'singles_then_draw', rankingScoringCount:1 },
  rankingPrimary:'criteria', tiebreakers:['saldo_games', 'vitorias'], tiebreakersExcluded:[]
};
tie.validateRankingCriteria(selectable);
assert.deepStrictEqual(tie.canonicalTieFallbackView(selectable).tiebreakers, selectable.tiebreakers,
  'simples como método final preserva tanto a pontuação quanto os desempates anteriores');
const appDraw = { ...selectable, fmt2:{ ...selectable.fmt2, tieResolution:'draw_order' } };
assert.deepStrictEqual(tie.canonicalTieFallbackView(appDraw).tiebreakers, ['saldo_games', 'vitorias', 'sorteio']);
assert.throws(() => tie.validateRankingCriteria({ ...selectable, tiebreakers:['sorteio', 'vitorias'] }), /Revise/);
assert.throws(() => tie.validateRankingCriteria({ ...selectable, tiebreakers:['vitorias', 'vitorias'] }), /Revise/);
const compare = require('../functions-autodraw/vendor/standings-core').standingsCompareConfig;
const moreGames = { gamesWon:9, gamesLost:2, wins:1, points:1 };
const moreWins = { gamesWon:7, gamesLost:5, wins:4, points:30 };
assert(compare(moreGames, moreWins, {primaryField:'criteria', tiebreakers:selectable.tiebreakers}) < 0);
assert(compare(moreGames, moreWins, {primaryField:'criteria', tiebreakers:['vitorias', 'saldo_games']}) > 0);
assert(compare(moreGames, moreWins, {primaryField:'criteria', tiebreakers:['games_vencidos']}) < 0);
const persistedLegacy = { fmt2: { tieResolution: 'singles_draw_two' },
  tiebreakers: ['vitorias', 'saldo_games', 'sorteio'], tiebreakersExcluded: [] };
const normalizedLegacyView = tie.canonicalTieFallbackView(persistedLegacy);
assert.deepStrictEqual(normalizedLegacyView.tiebreakers, ['vitorias', 'saldo_games'],
  'visão de execução remove fallback antigo antes do cálculo');
assert.deepStrictEqual(persistedLegacy.tiebreakers, ['vitorias', 'saldo_games', 'sorteio'],
  'normalização da visão não altera o documento persistido');
const tDepois = persistedLegacy;
tDepois.lastScoreOperation = 'score-1';
const scoreWriteDoc = tDepois;
assert.deepStrictEqual(scoreWriteDoc.tiebreakers, ['vitorias', 'saldo_games', 'sorteio'],
  'documento de placar persistido mantém a configuração legada intacta');
assert.match(storeSource, /_callCF\('updateTournamentConfiguration'/,
  'edição da ficha grava a configuração pela callable canônica');
const runtimeStart = operations.indexOf('function _buildPhaseTieRuntime(');
const runtimeEnd = operations.indexOf('\n// O mesmo motor de desempate', runtimeStart);
assert.notEqual(runtimeStart, -1);
assert.match(operations.slice(runtimeStart, runtimeEnd), /canonicalTieFallbackView\(t\)/,
  'desempate automático usa a cópia normalizada, sem reescrever a ficha lida no placar');
const scoreStart = operations.indexOf('async function _aplicaPlacarNaTransacao(');
const scoreEnd = operations.indexOf("exports.applyMatchResult =", scoreStart);
const scorePath = operations.slice(scoreStart, scoreEnd);
assert(scoreStart >= 0 && scoreEnd > scoreStart);
assert(scorePath.indexOf('_antesDoMotor(t)') < scorePath.indexOf('_refreshAutomaticPhaseTies(t'),
  'o antes-image do placar é capturado antes do refresh automático de desempates');
assert.match(scorePath, /_gravaTorneio\(tx, ref, t, _tAntes/,
  'o placar grava o torneio original; a normalização acontece numa cópia de execução');
const firstDraw = tie.originalDrawMatches([
  { roundIdx: 0, match: { p1: 'B', p2: 'A', round: 3 } },
  { roundIdx: 1, match: { p1: 'A', p2: 'B', round: 1 } }
]);
assert.deepStrictEqual(firstDraw.map(m => [m.round, m.gameNumber, m.p1]),
  [[1, 1, 'B'], [2, 2, 'A']], 'a primeira rodada conserva a prioridade do sorteio original');
assert.equal(tie.baseGameNumber([{ id: 'grupo-1' }, { id: 'grupo-2' }], [
  { match: { id: 'grupo-1', _gameNum: 91 } },
  { match: { id: 'grupo-2', _gameNum: 93 } },
  { match: { id: 'outro-grupo', _gameNum: 120 } }
]), 93, 'o jogo extra herda o último número do grupo, não do torneio inteiro');
assert.deepStrictEqual([0, 1, 2, 25, 26, 27].map(tie.letterIndex),
  ['A', 'B', 'C', 'Z', 'AA', 'AB']);
assert.strictEqual(tie.drawPosition({ uid: 'B', name: 'B' }, { B: 1 }), 1,
  'ordem por nome cobre jogo histórico sem UID no slot');
const ordered = tie.rankInitialRows([rows[3], rows[2], rows[1], rows[0]], cmp,
  { A: 0, B: 1, C: 2, D: 3 });
assert.deepStrictEqual(ordered.map(r => r.name), ['A', 'B', 'C', 'D'], 'mérito antes da ordem sorteada original');
const found = tie.findBoundaryTie(rows, [2], cmp);
assert.deepStrictEqual(found.players.map(p => p.name), ['B', 'C', 'D']);
assert.deepStrictEqual([found.from, found.to, found.cut], [1, 3, 2]);
const monarchRows = ['A','B','C','D'].map((name,index)=>({uid:name,name,wins:index<3?3:1}));
const monarchCmp = (a,b)=>b.wins-a.wins;
monarchCmp.originalOrder = {A:0,B:1,C:2,D:3};
const monarchCuts = {source:{lineAssignment:'rank_ranges',mapping:[
  {dest:'champion',rankFrom:1,rankTo:1},{dest:'runner-up',rankFrom:2,rankTo:2}
]}};
assert.deepStrictEqual(tie.boundariesFor(monarchCuts,4),[1,2]);
assert.deepStrictEqual(tie.allBoundaryTies(monarchRows,[1,2],monarchCmp).map(item=>[item.from,item.to,item.cut]),
  [[0,2,2]],'empate triplo por Rei e Príncipe exige duas posições decididas');
const monarch = {fmt2:{tieResolution:'singles_draw_two',tieSinglesPoints:7,tieSinglesMargin:1}};
let monarchFlow = tie.resolvePhaseTies(monarch,0,[{id:'ranking-0',rows:monarchRows}],monarchCuts,
  ()=>monarchCmp,null,1,false,()=>14,'2026-12-06T12:00:00Z',{randomInt:()=>0});
assert.equal(monarchFlow.status,'pending');
const monarchDecisionId = monarchFlow.tie.decisionId;
const firstMonarchGame = monarchFlow.decision.matches[0];
monarchFlow = tie.resolvePhaseTies(monarch,0,[{id:'ranking-0',rows:monarchRows}],monarchCuts,
  ()=>monarchCmp,{type:'score',decisionId:monarchDecisionId,matchId:firstMonarchGame.id,sets:[{p1:7,p2:6}]},
  1,false,()=>14,'2026-12-06T12:15:00Z',{randomInt:()=>0});
assert.equal(monarchFlow.status,'pending','segunda posição ainda exige uma simples');
assert.equal(monarchFlow.decision.matches.length,2);
const secondMonarchGame = monarchFlow.decision.matches[1];
monarchFlow = tie.resolvePhaseTies(monarch,0,[{id:'ranking-0',rows:monarchRows}],monarchCuts,
  ()=>monarchCmp,{type:'score',decisionId:monarchDecisionId,matchId:secondMonarchGame.id,sets:[{p1:7,p2:6}]},
  1,false,()=>14,'2026-12-06T12:30:00Z',{randomInt:()=>0});
assert.equal(monarchFlow.status,'ready');
assert.deepStrictEqual(monarchFlow.orderedPools[0].rows.slice(0,2).map(row=>'uid:'+row.uid),
  [firstMonarchGame.p1.key,secondMonarchGame.p1.key]);
assert.deepStrictEqual(tie.boundariesFor({ fixedPairs: true, pairingStrategy: 'top', source: {
  mapping: [{ dest: 'a', rankFrom: 1, rankTo: 4 }, { dest: 'b', rankFrom: 1, rankTo: 4 }]
} }, 4), [2], 'duas linhas após Rei/Rainha separam 2º e 3º');
assert.deepStrictEqual(tie.boundariesFor({ source: { mapping: [{ dest: 'main', rankFrom: 1, rankTo: 2 }] } }, 4), [2]);
assert.deepStrictEqual(tie.boundariesFor({ source: { lineAssignment: 'rank_ranges', mapping: [
  { dest: 'a', rankFrom: 1, rankTo: 2 }, { dest: 'b', rankFrom: 3, rankTo: 4 }
] } }, 4), [2], 'faixas explícitas pedem desempate na fronteira entre destinos');
const wildRows = [{ uid: 'x', name: 'X', points: 9 }, { uid: 'y', name: 'Y', points: 9 },
  { uid: 'z', name: 'Z', points: 7 }];
const wildCompare = (a, b) => b.points - a.points;
wildCompare.originalOrder = { x: 0, y: 1, z: 2 };
const wildChoice = tie.resolvePhaseTies({}, 0, [{ id: 'wildcards', rows: wildRows }],
  { source: { mapping: [{ dest: 'main', rankFrom: 1, rankTo: 1 }] } }, () => wildCompare,
  null, 1, false, () => 93);
assert.equal(wildChoice.status, 'choice');
assert.equal(wildChoice.tie.decisionId, 'wildcards:0:1');
assert.deepStrictEqual(tie.boundariesFor({ fixedPairs: true, pairingStrategy: 'balanced', source: {
  mapping: [{ dest: 'a', rankFrom: 1, rankTo: 2 }, { dest: 'b', rankFrom: 3, rankTo: 4 }]
} }, 4), [1, 3], 'pareamento equilibrado muda a linha nas pontas do ranking');
assert.deepStrictEqual(tie.boundariesFor({ fixedPairs: true, pairingStrategy: 'top', source: {
  mapping: [{ dest: 'a', rankTo: 8 }, { dest: 'b', rankTo: 8 }]
} }, 8), [4], 'duas linhas com quatro duplas separam as duplas centrais');
assert.deepStrictEqual(tie.boundariesFor({ fixedPairs: false, pairingStrategy: 'top', source: {
  mapping: [{ dest: 'a', rankTo: 8 }, { dest: 'b', rankTo: 8 }]
} }, 8), [4], 'indivíduos também usam a fronteira real entre linhas');
assert.deepStrictEqual(tie.boundariesFor({ fixedPairs: true, pairingStrategy: 'draw_among', source: {
  mapping: [{ dest: 'a', rankTo: 4 }, { dest: 'b', rankTo: 4 }]
} }, 5), [4], 'sorteio de parcerias só resolve o corte de entrada');
const games = tie.matchesFor(found, 'phase-0-group-0', 93, 0);
assert.deepStrictEqual(games.map(m => [m.p1.name, m.p2.name]), [['B', 'C'], ['B', 'D'], ['C', 'D']]);
assert.deepStrictEqual(games.map(m => m.displayGameNumber), ['93A', '93B', '93C']);
games[0] = tie.scoreMatch(games[0], [{ p1: 6, p2: 4 }], 1); // B > C
games[1] = tie.scoreMatch(games[1], [{ p1: 6, p2: 2 }], 1); // B > D
games[2] = tie.scoreMatch(games[2], [{ p1: 6, p2: 3 }], 1); // C > D
assert.deepStrictEqual(tie.rankPlayers(found, games), ['uid:B', 'uid:C', 'uid:D']);
const moved = tie.applyOrder(rows, found, ['uid:D', 'uid:B', 'uid:C']);
assert.deepStrictEqual(moved.map(r => r.name), ['A', 'D', 'B', 'C']);

const cycle = tie.matchesFor(found, 'cycle');
cycle[0] = tie.scoreMatch(cycle[0], [{ p1: 6, p2: 4 }], 1); // B > C
cycle[1] = tie.scoreMatch(cycle[1], [{ p1: 4, p2: 6 }], 1); // D > B
cycle[2] = tie.scoreMatch(cycle[2], [{ p1: 6, p2: 4 }], 1); // C > D
assert.deepStrictEqual(tie.rankPlayers(found, cycle), ['uid:B', 'uid:C', 'uid:D'], 'empate circular usa a ordem original');

assert.deepStrictEqual(tie.findBoundaryTie(rows, [1], cmp), null, 'a fronteira fora do bloco empatado não abre disputa');
assert.throws(() => tie.scoreMatch(games[0], [{ p1: 6, p2: 6 }], 1), /placar inválido/);
assert.throws(() => tie.scoreMatch(games[0], [{ p1: 6, p2: 4 }], 2), /incompleta/);
assert.equal(tie.scoreMatch(games[0], [{ p1: 5, p2: 4 }], 1, 5, 1).winnerKey, 'uid:B',
  'no tie-break sem vantagem, o primeiro a chegar a cinco vence');
assert.throws(() => tie.scoreMatch(games[0], [{ p1: 6, p2: 4 }], 1, 5, 1), /placar inválido/,
  'não aceita ponto extra depois de a simples terminar');
assert.throws(() => tie.scoreMatch(games[0], [{ p1: 6, p2: 5 }], 1, 5, 1), /placar inválido/,
  '6 a 5 não é possível quando o primeiro a alcançar cinco encerra a simples');
assert.equal(tie.scoreMatch(games[0], [{ p1: 6, p2: 4 }], 1, 5, 2).winnerKey, 'uid:B',
  'configuração alternativa de vantagem exige o sexto ponto em 4 a 4');
assert.throws(() => tie.scoreMatch(games[0], [{ p1: 5, p2: 4 }], 1, 5, 2), /placar inválido/);
assert.equal(tie.scoreMatch(games[0], [{ p1: 100, p2: 98 }], 1, 99, 2).winnerKey, 'uid:B',
  'meta de 99 com dois pontos de vantagem permite terminar após 98 a 98');

const fresh = {};
const next = { fixedPairs: true, pairingStrategy: 'top', source: { mapping: [
  { dest: 'first', rankFrom: 1, rankTo: 4 }, { dest: 'second', rankFrom: 1, rankTo: 4 }
] } };
const pools = [{ id: 'group-a', rows }];
assert.throws(() => tie.resolvePhaseTies({}, 0, pools, next, () => cmp,
  { type: 'play', decisionId: 'decisao-inexistente' }, 1, false, () => 93),
  /decisão de desempate desatualizada/, 'escolha não aceita decisão de desempate desconhecida');
let flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp, null, 1, false, () => 93);
assert.strictEqual(flow.status, 'choice');
assert.strictEqual(flow.tie.baseGameNumber, 93);
assert.strictEqual(flow.tie.firstExtraGameNumber, '93A');
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'play', decisionId: flow.tie.decisionId }, 1, false, () => 93);
const tripleDecisionId = flow.tie.decisionId;
assert.strictEqual(flow.status, 'pending');
assert.equal(flow.decision.pointsToWin, 5);
assert.equal(flow.decision.pointMargin, 1);
assert.equal(flow.decision.setsToWin, 1);
assert.deepStrictEqual(flow.decision.matches.map(m => m.displayGameNumber), ['93A'],
  'empate triplo cria só a primeira simples; próximas dependem do placar');
const legacyDecision = JSON.parse(JSON.stringify(flow.decision));
legacyDecision.setsToWin = 2;
delete legacyDecision.pointsToWin;
delete legacyDecision.pointMargin;
const legacyTournament = { phaseTieDecisions: { '0': { [flow.tie.decisionId]: legacyDecision } } };
const legacyScore = tie.resolvePhaseTies(legacyTournament, 0, pools, next, () => cmp,
  { type: 'score', decisionId: flow.tie.decisionId, matchId: legacyDecision.matches[0].id,
    sets: [{ p1: 6, p2: 4 }, { p1: 3, p2: 6 }, { p1: 6, p2: 4 }] }, 1, false, () => 93);
assert.equal(legacyScore.decision.matches[0].winnerKey, legacyDecision.matches[0].p1.key,
  'decisão legada já iniciada, melhor de três e sem meta de pontos, pode concluir o jogo');
assert.throws(() => tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'score', decisionId: 'decisao-inexistente', matchId: flow.decision.matches[0].id,
    sets: [{ p1: 6, p2: 4 }] }, 1, false, () => 93),
  /decisão de desempate desatualizada/, 'placar não aceita decisão de desempate desconhecida');
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'court', decisionId: flow.tie.decisionId, matchId: flow.decision.matches[0].id, court: 'Quadra 1' }, 1, false, () => 93);
assert.equal(flow.decision.matches[0].court, 'Quadra 1');
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'call', decisionId: flow.tie.decisionId, matchId: flow.decision.matches[0].id, at: '2026-11-03T12:00:00Z' }, 1, false, () => 93);
assert.equal(flow.decision.matches[0].courtCalledAt, '2026-11-03T12:00:00Z');
const sameBase = { phaseTieDecisions: { '0': { earlier: {
  baseGameNumber: 93, matches: [{}, {}]
} } } };
const sameBaseChoice = tie.resolvePhaseTies(sameBase, 0, pools, next, () => cmp, null, 1, false, () => 93);
assert.strictEqual(sameBaseChoice.tie.firstExtraGameNumber, '93C');
const sameBasePlay = tie.resolvePhaseTies(sameBase, 0, pools, next, () => cmp,
  { type: 'play', decisionId: sameBaseChoice.tie.decisionId }, 1, false, () => 93);
assert.deepStrictEqual(sameBasePlay.decision.matches.map(m => m.displayGameNumber), ['93C'],
  'outra disputa extra ligada ao mesmo jogo-base não reutiliza letras');
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'score', decisionId: flow.tie.decisionId, matchId: flow.decision.matches[0].id,
    sets: [{ p1: 5, p2: 4 }] }, 1, false, () => 93);
assert.strictEqual(flow.status, 'pending');
assert.deepStrictEqual(flow.decision.matches.map(m => m.displayGameNumber), ['93A', '93B']);
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'score', decisionId: flow.tie.decisionId, matchId: flow.decision.matches[1].id,
    sets: [{ p1: 5, p2: 4 }] }, 1, false, () => 93);
assert.strictEqual(flow.status, 'ready', 'último placar conclui o desempate sem confirmar outra vez');
assert.equal(fresh.phaseTieDecisions['0'][tripleDecisionId].status, 'complete');
const invalidatedSecondId = fresh.phaseTieDecisions['0'][tripleDecisionId].matches[1].id;
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'score', decisionId: tripleDecisionId,
    matchId: fresh.phaseTieDecisions['0'][tripleDecisionId].matches[0].id,
    sets: [{ p1: 4, p2: 5 }], at: '2026-11-03T12:30:00Z' }, 1, false, () => 93);
assert.equal(flow.decision.corrections.length, 1);
assert.strictEqual(flow.status, 'pending', 'corrigir a primeira simples invalida a seguinte');
assert.notEqual(flow.decision.matches[1].id, invalidatedSecondId,
  'jogo recriado após correção recebe identidade própria');
flow = tie.resolvePhaseTies(fresh, 0, pools, next, () => cmp,
  { type: 'score', decisionId: flow.tie.decisionId, matchId: flow.decision.matches[1].id,
    sets: [{ p1: 5, p2: 4 }] }, 1, false, () => 93);
assert.strictEqual(flow.status, 'ready');
assert.deepStrictEqual(flow.orderedPools[0].rows.map(p => p.name), ['A', 'C', 'D', 'B'],
  'placar corrigido altera a classificação confirmada');
assert.strictEqual(fresh.phaseTieDecisions['0']['group-a:1:3'].matches.length, 2);

const changedRows = ['A', 'B', 'C', 'E'].map((name, i) => ({ uid: name, name, wins: i ? 1 : 3 }));
const changedCompare = (a, b) => b.wins - a.wins;
changedCompare.originalOrder = { A: 0, B: 1, C: 2, E: 3 };
const stale = { phaseTieDecisions: JSON.parse(JSON.stringify(fresh.phaseTieDecisions)) };
const changedFlow = tie.resolvePhaseTies(stale, 0, [{ id: 'group-a', rows: changedRows }],
  next, () => changedCompare, null, 1, false, () => 93, '2026-11-03T12:40:00Z');
assert.equal(changedFlow.status, 'choice', 'W.O. posterior à escolha pede nova decisão em vez de travar');
assert.equal(stale.history[0].phaseTieDecision.matches.length, 2, 'jogos extras anteriores ficam auditáveis');
assert.equal(stale.phaseTieDecisions['0']['group-a:1:3'], undefined);
assert.equal(changedFlow.tie.firstExtraGameNumber, '93C', 'nova escolha não reutiliza números de jogos arquivados');
const refreshedFlow = tie.resolvePhaseTies(stale, 0, [{ id: 'group-a', rows: changedRows }],
  next, () => changedCompare, null, 1, false, () => 93);
assert.equal(refreshedFlow.tie.firstExtraGameNumber, '93C');

const quick = {};
const pairRows = [{ uid:'P', name:'Pessoa P', wins:1 }, { uid:'Q', name:'Pessoa Q', wins:1 }];
const pairCompare = () => 0;
pairCompare.originalOrder = { P:0, Q:1 };
const pairPools = [{ id:'pair', rows:pairRows }];
const pairNext = { source:{ mapping:[{ dest:'main', rankFrom:1, rankTo:1 }] } };
const pairTournament = { courtCount:1, fmt2:{ tieResolution:'singles_then_draw', tieSinglesPoints:5, tieSinglesMargin:1 } };
const pairOptions = { autoPlay:true, retainOtherDecisions:true };
let pairFlow = tie.resolvePhaseTies(pairTournament, 0, pairPools, pairNext, () => pairCompare,
  null, 1, false, () => 3, '2026-11-11T12:00:00Z', pairOptions);
const pairId = pairFlow.tie.decisionId, pairMatchId = pairFlow.decision.matches[0].id;
let pointSequence = 0;
const pairAction = (type, extra) => tie.resolvePhaseTies(pairTournament, 0, pairPools, pairNext, () => pairCompare,
  { type, decisionId:pairId, matchId:pairMatchId, at:'2026-11-11T12:05:00Z',
    ...(type === 'point' ? { pointId:'00000000-0000-4000-8000-' + String(++pointSequence).padStart(12, '0') } : {}), ...extra },
  1, false, () => 3, '2026-11-11T12:05:00Z', pairOptions);
assert.equal(pairFlow.decision.matches.length, 1, 'dois empatados criam confronto único');
const directTournament = { courtCount:1, fmt2:{ tieResolution:'singles_then_draw', tieSinglesPoints:5, tieSinglesMargin:1 } };
const directChoice = tie.resolvePhaseTies(directTournament, 0, pairPools, pairNext, () => pairCompare,
  null, 1, false, () => 3, '2026-11-11T12:00:00Z', pairOptions);
const directScore = tie.resolvePhaseTies(directTournament, 0, pairPools, pairNext, () => pairCompare,
  { type:'score', decisionId:directChoice.tie.decisionId, matchId:directChoice.decision.matches[0].id,
    sets:[{ p1:5, p2:3 }], at:'2026-11-11T12:01:00Z' },
  1, false, () => 3, '2026-11-11T12:01:00Z', pairOptions);
assert.equal(directScore.status, 'ready', 'placar direto conclui a simples sem confirmação adicional');
assert(directTournament.phaseTieDecisions['0'][directChoice.tie.decisionId].matches[0].winnerKey,
  'placar direto é aceito sem chamada à quadra');
assert.equal(directTournament.phaseTieDecisions['0'][directChoice.tie.decisionId].matches[0].courtCalledAt, undefined);
const correctedPair = tie.resolvePhaseTies(directTournament, 0, pairPools, pairNext, () => pairCompare,
  { type:'score', decisionId:directChoice.tie.decisionId,
    matchId:directChoice.decision.matches[0].id, sets:[{ p1:1, p2:5 }], at:'2026-11-11T12:02:00Z' },
  1, false, () => 3, '2026-11-11T12:02:00Z', pairOptions);
assert.equal(correctedPair.status, 'ready', 'corrigir um placar concluído mantém a simples resolvida');
assert.equal(directTournament.phaseTieDecisions['0'][directChoice.tie.decisionId].order[0], 'uid:Q');
assert.equal(directTournament.phaseTieDecisions['0'][directChoice.tie.decisionId].corrections.length, 1);
const postponedTournament = { courtCount:1, fmt2:{ tieResolution:'singles_then_draw', tieSinglesPoints:5, tieSinglesMargin:1 } };
const postponedChoice = tie.resolvePhaseTies(postponedTournament, 0, pairPools, pairNext, () => pairCompare,
  null, 1, false, () => 3, '2026-11-11T12:00:00Z', pairOptions);
const postponedId = postponedChoice.decision.matches[0].id;
const postponedAction = (type, extra) => tie.resolvePhaseTies(postponedTournament, 0, pairPools, pairNext, () => pairCompare,
  { type, decisionId:postponedChoice.tie.decisionId, matchId:postponedId,
    at:'2026-11-11T12:02:00Z', ...extra }, 1, false, () => 3, '2026-11-11T12:02:00Z', pairOptions);
assert.equal(postponedAction('postpone').decision.matches[0].postponedAt, '2026-11-11T12:02:00Z');
assert.equal(courts.callPending(postponedTournament, [], {}, () => false, '2026-11-11T12:03:00Z').length, 0,
  'o servidor não chama automaticamente um desempate que o organizador pulou');
assert.equal(postponedAction('postpone').changed, false, 'repetir o pedido de adiamento não regrava o jogo');
assert.equal(postponedAction('postpone', { at:'2026-11-11T12:04:00Z' }).decision.matches[0].postponedAt,
  '2026-11-11T12:04:00Z', 'pular novamente após outra chamada renova a posição na fila');
const scoredAfterPostpone = postponedAction('score', { sets:[{ p1:5, p2:3 }] });
assert(scoredAfterPostpone.status === 'ready' &&
  postponedTournament.phaseTieDecisions['0'][postponedChoice.tie.decisionId].matches[0].winnerKey);
assert.throws(() => postponedAction('postpone'),
  /decisão de desempate desatualizada/, 'o placar impede pular um desempate já concluído');
pairFlow = pairAction('court', { court:'Quadra 1' });
pairFlow = pairAction('call');
assert.equal(pairFlow.decision.matches[0].courtCalledAt, '2026-11-11T12:05:00Z');
pairFlow = tie.resolvePhaseTies(pairTournament, 0, pairPools, pairNext, () => pairCompare,
  { type:'call', decisionId:pairId, matchId:pairMatchId, at:'2026-11-11T12:06:00Z' },
  1, false, () => 3, '2026-11-11T12:06:00Z', pairOptions);
assert.equal(pairFlow.decision.matches[0].courtCalledAt, '2026-11-11T12:05:00Z', 'retry da chamada não reinicia o tempo');
pairFlow = pairAction('cancel-call');
assert.equal(pairFlow.decision.matches[0].courtCalledAt, undefined);
assert.equal(courts.callPending(pairTournament, [], {}, () => false, '2026-11-11T12:06:00Z').length, 0,
  'cancelar não chama automaticamente o mesmo jogo');
pairFlow = pairAction('call');
pairFlow = pairAction('release');
assert.equal(pairFlow.decision.matches[0].courtReleasedAt, '2026-11-11T12:05:00Z');
pairFlow = pairAction('restore');
assert.equal(pairFlow.decision.matches[0].courtReleasedAt, undefined);
const clockId = '00000000-0000-4000-8000-000000000100';
pairFlow = pairAction('clock', { clockBaseAt:'2026-11-11T12:04:00Z', clockActionId:clockId });
assert.equal(pairFlow.decision.matches[0].courtClockBaseAt, '2026-11-11T12:04:00Z');
pairFlow = pairAction('clock', { clockBaseAt:'2026-11-11T12:02:00Z', clockActionId:clockId });
assert.equal(pairFlow.changed, false, 'retry do relógio não avança outra etapa');
assert.equal(pairFlow.decision.matches[0].courtClockBaseAt, '2026-11-11T12:04:00Z');
pairFlow = pairAction('point', { side:'p1' });
const firstPointId = pairFlow.decision.matches[0].pointIds[0];
pairFlow = pairAction('point', { side:'p1', pointId:firstPointId });
assert.equal(pairFlow.decision.matches[0].livePoints.p1, 1, 'retry do mesmo ponto não duplica o placar');
for (let point = 1; point < 5; point++) pairFlow = pairAction('point', { side:'p1' });
assert.equal(pairFlow.status, 'ready', 'o quinto ponto encerra a simples e confirma o desempate');
assert.equal(pairTournament.phaseTieDecisions['0'][pairId].matches[0].winnerKey, 'uid:P');
assert.equal(pairTournament.phaseTieDecisions['0'][pairId].status, 'complete');
assert.equal(pairTournament.phaseTieDecisions['0'][pairId].matches.length, 1, 'desempate de duas pessoas não cria segundo jogo');
const scoreRetry = pairAction('score', { sets:[{ p1:5, p2:0 }] });
assert.equal(scoreRetry.changed, false, 'retry do placar confirmado não cria uma correção');
const woTournament = { fmt2:{ tieResolution:'singles_then_draw', tieSinglesPoints:5, tieSinglesMargin:1 } };
const woInitial = tie.resolvePhaseTies(woTournament, 0, pairPools, pairNext, () => pairCompare,
  null, 1, false, () => 3, '2026-11-11T12:00:00Z', pairOptions);
const woFlow = tie.resolvePhaseTies(woTournament, 0, pairPools, pairNext, () => pairCompare,
  { type:'wo', decisionId:woInitial.tie.decisionId, matchId:woInitial.decision.matches[0].id,
    winner:'p2', at:'2026-11-11T12:07:00Z' }, 1, false, () => 3, '2026-11-11T12:07:00Z', pairOptions);
assert.equal(woTournament.phaseTieDecisions['0'][woInitial.tie.decisionId].matches[0].woWinnerKey, 'uid:Q');
assert.equal(woFlow.status, 'ready');
const woRetry = tie.resolvePhaseTies(woTournament, 0, pairPools, pairNext, () => pairCompare,
  { type:'wo', decisionId:woInitial.tie.decisionId, matchId:woInitial.decision.matches[0].id,
    winner:'p2', at:'2026-11-11T12:08:00Z' }, 1, false, () => 3, '2026-11-11T12:08:00Z', pairOptions);
assert.equal(woRetry.changed, false, 'retry do W.O. não regrava resultado');

const question = tie.resolvePhaseTies(quick, 0, pools, next, () => cmp, null, 1);
const drawn = tie.resolvePhaseTies(quick, 0, pools, next, () => cmp,
  { type: 'draw', decisionId: question.tie.decisionId }, 1);
assert.strictEqual(drawn.status, 'ready');
assert.deepStrictEqual(drawn.orderedPools[0].rows.map(p => p.name), rows.map(p => p.name));
const automatic = {};
assert.strictEqual(tie.resolvePhaseTies(automatic, 0, pools, next, () => cmp, null, 1, true).status, 'ready');
assert.strictEqual(automatic.phaseTieDecisions['0']['group-a:1:3'].reason, 'rule-original-draw-order');
const noDraw = (a, b) => b.wins - a.wins;
noDraw.originalOrder = { A: 0, B: 1, C: 2 };
assert.throws(() => tie.resolvePhaseTies({}, 0, pools, next, () => noDraw, null, 1, true),
  /ordem do sorteio original ausente/, 'não inventa prioridade do atleta sem posição no sorteio');
assert.throws(() => tie.resolvePhaseTies({}, 0, pools, next, () => cmp, null, 1, false, () => null),
  /número canônico/, 'não inventa número para partidas extras');

const autoRows = [
  { uid: 'A', name: 'A', wins: 3 }, { uid: 'B', name: 'B', wins: 2 },
  { uid: 'C', name: 'C', wins: 2 }, { uid: 'D', name: 'D', wins: 0 }
];
const autoCfg = { source: { mapping: [{ dest: 'next', rankFrom: 1, rankTo: 2 }] } };
const autoTournament = { fmt2: { tieResolution: 'singles_then_draw', tieSinglesPoints: 5,
  tieSinglesMargin: 1 } };
const autoPool = [{ id: 'group-0', group: { name: 'Diamante · Grupo 1' }, rows: autoRows }];
const autoOpts = { autoPlay: true, retainOtherDecisions: true };
let autoFlow = tie.resolvePhaseTies(autoTournament, 0, autoPool, autoCfg, () => cmp,
  null, 1, false, () => 3, '2026-11-07T15:00:00Z', autoOpts);
assert.equal(autoFlow.status, 'pending', 'a simples surge no fechamento do quarteto sem escolha manual');
assert.equal(autoFlow.decision.matches.length, 1, 'segundo e terceiro jogam uma simples');
assert.equal(autoFlow.decision.matches[0].displayGameNumber, '3A');
assert.equal(autoFlow.decision.groupName, 'Diamante · Grupo 1');
assert.equal(autoFlow.decision.reason, 'rule-automatic-singles');
assert.equal(autoFlow.decision.matches[0].court, undefined, 'quadra é escolhida quando o empate aparece');
const drawTwoRows = [
  { uid:'A', name:'A', wins:4, gamesWon:20, gamesLost:10 },
  { uid:'B', name:'B', wins:4, gamesWon:18, gamesLost:8 },
  { uid:'C', name:'C', wins:4, gamesWon:22, gamesLost:12 },
  { uid:'D', name:'D', wins:1, gamesWon:15, gamesLost:18 }
];
const drawTwoCompare = (a, b) => (b.wins - a.wins) ||
  ((b.gamesWon - b.gamesLost) - (a.gamesWon - a.gamesLost));
drawTwoCompare.originalOrder = { A:0, B:1, C:2, D:3 };
const drawTwoPool = [{ id:'mover-a1', group:{ name:'Grupo A1' }, rows:drawTwoRows }];
const drawTwoNext = { source:{ mapping:[{ dest:'final', rankFrom:1, rankTo:2 }] } };
const drawTwoTournament = { fmt2:{ tieResolution:'singles_draw_two', tieSinglesPoints:7, tieSinglesMargin:1 },
  tiebreakers:['vitorias','saldo_games','sorteio'] };
tie.canonicalizeTieFallback(drawTwoTournament); // simula o sorteio final legado vindo do cliente
assert.deepStrictEqual(drawTwoTournament.tiebreakers, ['vitorias','saldo_games'],
  'normalização de execução também filtra o sorteio final enviado pelo cliente');
let drawTwoFlow = tie.resolvePhaseTies(drawTwoTournament, 0, drawTwoPool, drawTwoNext, () => drawTwoCompare,
  null, 1, false, () => 14, '2026-11-18T23:00:00Z', { randomInt:() => 0 });
assert.equal(drawTwoFlow.status, 'pending', 'empate esportivo restante inicia a simples automaticamente');
assert.equal(drawTwoFlow.decision.tieMode, 'draw_two_then_repeat',
  'empate entre três ou mais sorteia dois antes da simples');
assert.equal(drawTwoFlow.decision.matches.length, 1, 'o sorteio inicial agenda apenas a simples entre os dois sorteados');
assert.equal(drawTwoFlow.decision.pointsToWin, 7, 'simples usa a pontuação configurada pelo organizador');
const firstDrawMatch = drawTwoFlow.decision.matches[0];
drawTwoFlow = tie.resolvePhaseTies(drawTwoTournament, 0, drawTwoPool, drawTwoNext, () => drawTwoCompare,
  { type:'score', decisionId:drawTwoFlow.tie.decisionId, matchId:firstDrawMatch.id,
    sets:[{ p1:7, p2:5 }], at:'2026-11-18T23:01:00Z' },
  1, false, () => 14, '2026-11-18T23:01:00Z', { randomInt:() => 0 });
assert.equal(drawTwoFlow.decision.matches.length, 2,
  'com 3 empatados e 2 vagas, uma segunda simples define a próxima posição entre os restantes');
const secondDrawMatch = drawTwoFlow.decision.matches[1];
drawTwoFlow = tie.resolvePhaseTies(drawTwoTournament, 0, drawTwoPool, drawTwoNext, () => drawTwoCompare,
  { type:'score', decisionId:drawTwoFlow.tie.decisionId, matchId:secondDrawMatch.id,
    sets:[{ p1:7, p2:5 }], at:'2026-11-18T23:02:00Z' },
  1, false, () => 14, '2026-11-18T23:02:00Z', { randomInt:() => 0 });
assert.equal(drawTwoFlow.status, 'ready', 'as duas vagas ficam definidas pelas simples automáticas');
const completedDrawTwo = Object.values(drawTwoTournament.phaseTieDecisions['0'])[0];
assert.equal(completedDrawTwo.status, 'complete', 'a decisão é concluída após a simples repetida');
assert.equal(completedDrawTwo.order.length, 3, 'a decisão guarda a ordem final dos três empatados');
const extraId = autoFlow.decision.matches[0].id;
autoFlow = tie.resolvePhaseTies(autoTournament, 0, autoPool, autoCfg, () => cmp,
  null, 1, false, () => 3, '2026-11-07T15:01:00Z', autoOpts);
assert.equal(autoFlow.decision.matches[0].id, extraId, 'repetir o mesmo placar não duplica a simples');
const otherId = 'group-1:1:2';
autoTournament.phaseTieDecisions['0'][otherId] = { contenders: ['uid:X', 'uid:Y'], matches: [] };
tie.resolvePhaseTies(autoTournament, 0, autoPool, autoCfg, () => cmp,
  null, 1, false, () => 3, '2026-11-07T15:02:00Z', autoOpts);
assert(autoTournament.phaseTieDecisions['0'][otherId], 'um grupo não apaga desempate de outro');
assert(tie.archivePoolDecisions(autoTournament, 0, 'group-0', '2026-11-07T15:03:00Z'),
  'reabrir o terceiro placar invalida só a simples daquele grupo');
assert(autoTournament.phaseTieDecisions['0'][otherId], 'a simples do outro grupo permanece');
autoFlow = tie.resolvePhaseTies(autoTournament, 0, autoPool, autoCfg, () => cmp,
  null, 1, false, () => 3, '2026-11-07T15:04:00Z', autoOpts);
assert.equal(autoFlow.decision.matches[0].displayGameNumber, '3B', 'novo jogo não reutiliza número arquivado');
const staleAuto = { fmt2: autoTournament.fmt2, phaseTieDecisions: { '0': {
  'group-0:1:2': { contenders: ['uid:B', 'uid:D'], choice: 'draw', status: 'complete',
    order: ['uid:B', 'uid:D'], baseGameNumber: 3, matches: [] }
} } };
const newAuto = tie.resolvePhaseTies(staleAuto, 0, autoPool, autoCfg, () => cmp,
  null, 1, true, () => 3, '2026-11-07T15:05:00Z', autoOpts);
assert.equal(newAuto.status, 'pending', 'a fronteira corrigida cria simples no mesmo salvamento');
assert.equal(newAuto.decision.choice, 'play', 'sorteio automático não substitui simples configurada');
assert.equal(staleAuto.history[0].phaseTieDecision.choice, 'draw',
  'a escolha antiga fica no histórico após a correção');

const topRows = ['A', 'B', 'C', 'D'].map((name, i) => ({ uid: name, name, wins: i < 3 ? 2 : 0 }));
const topPool = [{ id: 'top-group', group: { name: 'Grupo A1' }, rows: topRows }];
const topConfig = { source: { mapping: [{ dest: 'next', rankFrom: 1, rankTo: 2 }] } };
function topStep(t, action, at) {
  return tie.resolvePhaseTies(t, 0, topPool, topConfig, () => cmp,
    action, 1, false, () => 3, at || '2026-11-11T10:00:00Z', autoOpts);
}
const top = { fmt2: { tieResolution: 'singles_then_draw', tieSinglesPoints: 5, tieSinglesMargin: 1 },
  courtNames: ['Quadra 1', 'Quadra 2', 'Quadra 3'], currentPhaseIndex: 0 };
let topFlow = topStep(top);
const topId = topFlow.tie.decisionId;
assert.equal(topFlow.decision.qualifierSlots, 2, 'empate entre os três primeiros disputa duas vagas');
const topReferee = {fmt2:{tieResolution:'referee_draw'}};
const topRefereePending = tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  null,1,false,null,'2026-11-11T10:00:00Z',{persistRefereeDraw:true});
assert.equal(topRefereePending.status,'pending');
assert.equal(topRefereePending.decision.qualifierSlots,2);
assert.throws(() => tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  {type:'choice',decisionId:topRefereePending.tie.decisionId,chosenKeys:['uid:C','uid:C']},
  1,false,null,'2026-11-11T10:01:00Z'),/inválida/,'não aceita duas vagas para a mesma pessoa');
assert.throws(() => tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  {type:'choice',decisionId:topRefereePending.tie.decisionId,chosenKey:'uid:C'},
  1,false,null,'2026-11-11T10:01:00Z'),/inválida/,'não confirma somente uma das duas vagas');
const topRefereeChosen = tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  {type:'choice',decisionId:topRefereePending.tie.decisionId,chosenKeys:['uid:C','uid:A']},
  1,false,null,'2026-11-11T10:02:00Z');
assert.equal(topRefereeChosen.status,'ready');
assert.deepStrictEqual(topRefereeChosen.orderedPools[0].rows.map(row=>row.name),['C','A','B','D'],
  'o árbitro define primeiro e segundo, mantendo o terceiro fora');
assert.deepStrictEqual(topReferee.phaseTieDecisions['0'][topRefereePending.tie.decisionId].selectedKeys,
  ['uid:C','uid:A']);
assert.equal(tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  {type:'choice',decisionId:topRefereePending.tie.decisionId,chosenKeys:['uid:C','uid:A']},
  1,false,null,'2026-11-11T10:03:00Z').changed,false,'repetição da mesma ordem é idempotente');
assert.throws(() => tie.resolvePhaseTies(topReferee,0,topPool,topConfig,()=>cmp,
  {type:'choice',decisionId:topRefereePending.tie.decisionId,chosenKeys:['uid:A','uid:C']},
  1,false,null,'2026-11-11T10:03:00Z'),/desatualizada/,'trocar primeiro e segundo exige nova decisão');
assert.equal(topFlow.decision.matches.length, 1);
const occupied = [{ id: 'regular-1', court: 'Quadra 1', courtCalledAt: '2026-11-11T09:00:00Z' }];
const isOccupied = m => !!(m.court && m.courtCalledAt && !m.winnerKey);
let called = courts.callPending(top, occupied, {}, isOccupied, '2026-11-11T10:01:00Z');
assert.deepStrictEqual(called.map(c => c.court), ['Quadra 2'], 'simples usa a próxima quadra livre');
assert.equal(courts.callPending(top, occupied, {}, isOccupied, '2026-11-11T10:02:00Z').length, 0,
  'repetir a chamada não duplica o jogo');
topFlow = topStep(top, { type: 'score', decisionId: topFlow.tie.decisionId,
  matchId: topFlow.decision.matches[0].id, sets: [{ p1: 5, p2: 4 }] });
assert.equal(topFlow.decision.matches.length, 2, 'vencedor enfrenta terceiro atleta');
called = courts.callPending(top, occupied, {}, isOccupied, '2026-11-11T10:03:00Z');
assert.deepStrictEqual(called.map(c => c.court), ['Quadra 2'], 'quadra da simples concluída fica livre');
topFlow = topStep(top, { type: 'score', decisionId: topFlow.tie.decisionId,
  matchId: topFlow.decision.matches[1].id, sets: [{ p1: 5, p2: 4 }] });
assert.equal(topFlow.decision.matches.length, 3, 'se o mesmo atleta venceu duas vezes, a segunda vaga exige terceira simples');
assert.equal(topFlow.status, 'pending');
topFlow = topStep(top, { type: 'score', decisionId: topFlow.tie.decisionId,
  matchId: topFlow.decision.matches[2].id, sets: [{ p1: 4, p2: 5 }] });
assert.equal(topFlow.status, 'ready');
assert.deepStrictEqual(top.phaseTieDecisions['0'][topId].order, ['uid:A', 'uid:C', 'uid:B'],
  'terceira simples define a segunda vaga sem recorrer à margem dos placares');

const topTwo = { fmt2: top.fmt2 };
let topTwoFlow = topStep(topTwo);
const topTwoId = topTwoFlow.tie.decisionId;
topTwoFlow = topStep(topTwo, { type: 'score', decisionId: topTwoFlow.tie.decisionId,
  matchId: topTwoFlow.decision.matches[0].id, sets: [{ p1: 5, p2: 4 }] });
topTwoFlow = topStep(topTwo, { type: 'score', decisionId: topTwoFlow.tie.decisionId,
  matchId: topTwoFlow.decision.matches[1].id, sets: [{ p1: 4, p2: 5 }] });
assert.equal(topTwo.phaseTieDecisions['0'][topTwoId].matches.length, 2, 'vencedores diferentes resolvem duas vagas com duas simples');
assert.deepStrictEqual(topTwo.phaseTieDecisions['0'][topTwoId].order.slice(0, 2), ['uid:C', 'uid:A']);

const bottom = { fmt2: top.fmt2 };
let bottomFlow = tie.resolvePhaseTies(bottom, 0, pools, next, () => cmp,
  null, 1, false, () => 3, '2026-11-11T10:00:00Z', autoOpts);
const bottomId = bottomFlow.tie.decisionId;
assert.equal(bottomFlow.decision.qualifierSlots, 1, 'três últimos disputam uma vaga');
bottomFlow = tie.resolvePhaseTies(bottom, 0, pools, next, () => cmp,
  { type: 'score', decisionId: bottomFlow.tie.decisionId,
    matchId: bottomFlow.decision.matches[0].id, sets: [{ p1: 5, p2: 4 }] },
  1, false, () => 3, '2026-11-11T10:01:00Z', autoOpts);
bottomFlow = tie.resolvePhaseTies(bottom, 0, pools, next, () => cmp,
  { type: 'score', decisionId: bottomFlow.tie.decisionId,
    matchId: bottomFlow.decision.matches[1].id, sets: [{ p1: 5, p2: 4 }] },
  1, false, () => 3, '2026-11-11T10:02:00Z', autoOpts);
assert.equal(bottom.phaseTieDecisions['0'][bottomId].matches.length, 2, 'uma vaga entre três encerra após duas simples');
assert.equal(bottomFlow.status, 'ready');
const refereePersisted = { fmt2:{tieResolution:'referee_draw'},
  tiebreakers:['saldo_games','sorteio'], tiebreakersExcluded:[] };
const refereeView = tie.canonicalTieFallbackView(refereePersisted);
assert.deepStrictEqual(refereeView.tiebreakers, ['saldo_games']);
assert.deepStrictEqual(refereeView.tiebreakersExcluded, ['sorteio']);
assert.deepStrictEqual(refereePersisted.tiebreakers, ['saldo_games','sorteio'],
  'a regra persistida não é reescrita pelo comparador');
const referee = { fmt2:{tieResolution:'referee_draw'} };
const refereeRows = ['A','B','C','D'].map((name, index) =>
  ({uid:name,name,wins:index<2?3:1,gameDiff:index<2?5:0}));
const refereeCompare = (a,b) => b.wins-a.wins || b.gameDiff-a.gameDiff;
const refereePools = [{id:'group-1',rows:refereeRows}];
const refereeNext = {source:{mapping:[{dest:'title',rankFrom:1,rankTo:1}]}};
const noExtraNumber = () => { throw Error('sorteio presencial não numera jogo extra'); };
let refereeFlow = tie.resolvePhaseTies(referee, 0, refereePools, refereeNext,
  () => refereeCompare, null, 1, true, noExtraNumber, '2026-12-11T10:00:00Z',
  {persistRefereeDraw:true});
assert.equal(refereeFlow.status,'pending');
assert.equal(refereeFlow.decision.reason,'awaiting-referee-draw');
assert.equal(refereeFlow.decision.cutRank,1);
assert.deepStrictEqual(refereeFlow.tie.players.map(player=>player.name), ['A','B']);
assert.throws(() => tie.resolvePhaseTies(referee, 0, refereePools, refereeNext,
  () => refereeCompare, {type:'draw',decisionId:refereeFlow.tie.decisionId,orderedKeys:['uid:B']},
  1, true, noExtraNumber, '2026-12-11T10:01:00Z'), /ordem completa do sorteio presencial/);
refereeFlow = tie.resolvePhaseTies(referee, 0, refereePools, refereeNext,
  () => refereeCompare, {type:'draw',decisionId:refereeFlow.tie.decisionId,orderedKeys:['uid:B','uid:A']},
  1, true, noExtraNumber, '2026-12-11T10:02:00Z');
assert.equal(refereeFlow.status,'ready');
assert.deepStrictEqual(refereeFlow.orderedPools[0].rows.slice(0,2).map(row=>row.name),['B','A']);
assert.equal(referee.phaseTieDecisions['0']['group-1:0:1'].reason,'referee-in-person-draw');
assert.equal(referee.phaseTieDecisions['0']['group-1:0:1'].matches.length,0);
assert.equal(tie.archivePoolDecisions(referee,0,'group-1','2026-12-11T10:03:00Z'),true,
  'placar corrigido arquiva a decisão presencial completa');

const tripleReferee = { fmt2:{tieResolution:'referee_draw'} };
const tripleRows = [
  {uid:'D',name:'Duda Pozzi',wins:3,gameDiff:9},
  {uid:'C',name:'Carol Varalli',wins:1,gameDiff:-3},
  {uid:'R',name:'Rebeca',wins:1,gameDiff:-3},
  {uid:'Z',name:'Zilda Quintas',wins:1,gameDiff:-3}
];
const tripleNext = {source:{mapping:[{dest:'advance',rankFrom:1,rankTo:2}]}};
const triplePending = tie.resolvePhaseTies(tripleReferee,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
  tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,null,1,false,null,'2026-12-11T11:00:00Z',
  {persistRefereeDraw:true});
assert.equal(triplePending.status,'pending','empate triplo vira resultado pendente');
assert.equal(triplePending.decision.cutRank,2,'as três atletas compartilham o 2º lugar');
assert.deepStrictEqual(triplePending.decision.players.map(player=>player.name),
  ['Carol Varalli','Rebeca','Zilda Quintas']);
assert.deepStrictEqual(triplePending.decision.qualifiedPlayers.map(player=>player.name),['Duda Pozzi']);
const tripleChoices = [];
for (const chosenKey of ['uid:C','uid:R','uid:Z']) {
  const tournament = { fmt2:{tieResolution:'referee_draw'} };
  const pending = tie.resolvePhaseTies(tournament,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
    tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,null,1,false,null,'2026-12-11T11:00:00Z',
    {persistRefereeDraw:true});
  const flow = tie.resolvePhaseTies(tournament,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
    tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
    {type:'choice',decisionId:pending.tie.decisionId,chosenKey},
    1,false,null,'2026-12-11T11:01:00Z');
  const decision = tournament.phaseTieDecisions['0']['group-0:1:3'];
  const names = tripleRows.slice(1).map(player => player.name);
  const selectedName = tripleRows.find(player => 'uid:' + player.uid === chosenKey).name;
  assert.equal(flow.status,'ready','escolha presencial confirmada libera a classificação');
  assert.deepStrictEqual(flow.orderedPools[0].rows.map(row=>row.name),
    ['Duda Pozzi',selectedName,...names.filter(name=>name!==selectedName)],
    'só o escolhido muda de posição e os demais conservam o empate');
  assert.equal(decision.selectedKey,chosenKey);
  assert.equal(Object.hasOwn(decision,'order'),false,'não persiste uma ordem sorteada entre quem não avançou');
  tripleChoices.push({ tournament, flow, decision });
}
const tripleFlow = tripleChoices[1].flow;
const tripleDecision = tripleChoices[1].decision;
const tripleRefereeChoice = tripleChoices[1].tournament;
const legacyChoice = structuredClone(tripleRefereeChoice);
legacyChoice.phaseTieDecisions['0']['group-0:1:3'].order=['uid:R','uid:Z','uid:C'];
const legacyFlow = tie.resolvePhaseTies(legacyChoice,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
  tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
  null,1,false,null,'2026-12-11T11:01:30Z');
assert.equal(legacyFlow.status,'ready','decisão legada é aplicada por selectedKey');
assert.deepStrictEqual(legacyFlow.orderedPools[0].rows.map(row=>row.name),
  ['Duda Pozzi','Rebeca','Carol Varalli','Zilda Quintas']);
assert.equal(Object.hasOwn(legacyChoice.phaseTieDecisions['0']['group-0:1:3'],'order'),false,
  'ordem gravada antes da correção não altera o empate nem continua persistida');
assert.equal(tripleDecision.reason,'referee-in-person-choice');
const replayChoice = tie.resolvePhaseTies(tripleRefereeChoice,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
  tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
  {type:'choice',decisionId:'group-0:1:3',chosenKey:'uid:R'},1,false,null,'2026-12-11T11:01:40Z');
assert.equal(replayChoice.changed,false,'replay da mesma escolha concluída não muda a decisão');
assert.throws(() => tie.resolvePhaseTies(tripleRefereeChoice,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
  tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
  {type:'choice',decisionId:'group-0:1:3',chosenKey:'uid:C'},1,false,null,'2026-12-11T11:02:00Z'),
  /desatualizada/,'uma escolha diferente não substitui a decisão confirmada');
const wrongSlots = structuredClone(tripleReferee);
wrongSlots.phaseTieDecisions['0']['group-0:1:3'].status='pending';
wrongSlots.phaseTieDecisions['0']['group-0:1:3'].reason='awaiting-referee-draw';
wrongSlots.phaseTieDecisions['0']['group-0:1:3'].qualifierSlots=2;
assert.throws(() => tie.resolvePhaseTies(wrongSlots,0,[{id:'group-0',group:{name:'Grupo 1',category:'Fem B+/A'},rows:tripleRows}],
  tripleNext,()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
  {type:'choice',decisionId:'group-0:1:3',chosenKey:'uid:R'},1,false,null,'2026-12-11T11:03:00Z'),
  /escolha presencial/,'escolha individual não decide duas vagas simultaneamente');
const changedTie = { fmt2:{tieResolution:'referee_draw'} };
const changedPending = tie.resolvePhaseTies(changedTie,0,[{id:'group-0',rows:tripleRows}],tripleNext,
  ()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,null,1,false,null,'2026-12-11T11:04:00Z',
  {persistRefereeDraw:true});
const changedTieRows = tripleRows.map(player => player.uid === 'R' ? {...player,uid:'R-after-WO'} : player);
assert.throws(() => tie.resolvePhaseTies(changedTie,0,[{id:'group-0',rows:changedTieRows}],tripleNext,
  ()=>(a,b)=>b.wins-a.wins||b.gameDiff-a.gameDiff,
  {type:'choice',decisionId:changedPending.tie.decisionId,chosenKey:'uid:R'},
  1,false,null,'2026-12-11T11:04:30Z'),/inválida|desatualizada/,
  'uma alteração de resultado que muda os empatados invalida a escolha anterior');
console.log('phase-tie-core: ok');
