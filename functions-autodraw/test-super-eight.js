'use strict';
const assert = require('node:assert/strict');
const draw = require('./draw-core.js');
const format = draw._window.FORMAT2;
const cfg = format.defaultConfig('beach_tennis');
cfg.parceria = 'super_eight'; cfg.eliminatoria.ativa = false;
cfg.superEightDrawMode = 'single'; // o formulário seleciona sorteio único ao escolher Super 8
cfg.rodadas.n = 7; // seleção inicial mantém o ciclo tradicional completo
const compiled = format.compileToPhases(cfg, { sport: 'beach_tennis' });
assert.equal(compiled.topLevel.superEight, true);
assert.equal(compiled.phases[0].superEight, true);
assert.equal(compiled.phases[0].rounds, 7);
assert.equal(compiled.phases.length, 1);
assert.equal(draw._window._requiresMonarchPreDrawReview({ superEight:true, phases:compiled.phases,
  scheduleWindow:{ mode:'organizer', days:[] } }), false,
  'Super 8 não exige grade de horários nem categorias para abrir o sorteio');
cfg.rodadas.n = 5; // opção configurável para a rotação curta
const five = format.compileToPhases(cfg, { sport: 'beach_tennis' });
assert.equal(five.topLevel.superEightRounds, 5);
assert.equal(five.phases[0].rounds, 5);
assert.equal(five.phases.length, 1);
cfg.rodadas.n = 7;
const rotationCfg = format.defaultConfig('beach_tennis');
rotationCfg.parceria = 'rotation_groups_8'; rotationCfg.rodadas.n = 5; rotationCfg.classificados = 2;
const rotationCompiled = format.compileToPhases(rotationCfg, { sport: 'beach_tennis' });
assert.equal(rotationCompiled.phases.length, 2);
assert.equal(rotationCompiled.phases[0].classification.partnerRotation, 'unique_8');
assert.equal(rotationCompiled.phases[0].classification.rotationRounds, 5);
draw._window.ScoreplaceSuperEight = require('./vendor/super-eight-core.js');
const eightCore = draw._window.ScoreplaceSuperEight;
const athleteIds = Array.from({ length:8 }, (_, i) => 'a' + i);
assert.equal(eightCore.build(athleteIds, 8).roundsCount, 7,
  'o Super 8 puro nunca estende o ciclo além das sete rodadas que mantêm o limite individual');
for (let gamesPerAthlete = 1; gamesPerAthlete <= 28; gamesPerAthlete++) {
  // Acima de sete, este bloco testa apenas o helper genérico com repetição
  // habilitada; não é o contrato do template Super 8 puro.
  const plan = gamesPerAthlete <= 7
    ? eightCore.build(athleteIds, gamesPerAthlete)
    : eightCore.buildWithRepeats(athleteIds, gamesPerAthlete, () => 0.5);
  const opponentsByAthlete = new Map(athleteIds.map(athlete => [
    athlete, new Map(athleteIds.filter(opponent => opponent !== athlete).map(opponent => [opponent, 0]))
  ]));
  const partners = new Map();
  assert.equal(plan.rounds.length, gamesPerAthlete);
  plan.rounds.forEach(round => {
    assert.equal(round.length, 2);
    assert.deepEqual(round.flat(2).slice().sort(), athleteIds,
      'cada rodada tem as oito pessoas uma única vez');
    round.forEach(([left, right]) => {
      for (const team of [left, right]) {
        const key = team.slice().sort().join(':');
        partners.set(key, (partners.get(key) || 0) + 1);
      }
      // Conte cada adversário como pessoa. A dupla dele não entra na chave:
      // para você, é o mesmo adversário independentemente de quem jogou com ele.
      for (const a of left) for (const b of right) {
        opponentsByAthlete.get(a).set(b, opponentsByAthlete.get(a).get(b) + 1);
        opponentsByAthlete.get(b).set(a, opponentsByAthlete.get(b).get(a) + 1);
      }
    });
  });
  const individualOpponentCounts = [...opponentsByAthlete.values()].flatMap(counts => [...counts.values()]);
  if (gamesPerAthlete <= 7) {
    assert(individualOpponentCounts.every(count => count <= 2),
      'nenhum adversário individual cruza a rede mais de duas vezes em ' + gamesPerAthlete + ' jogos');
  }
  assert.equal(Math.max(...individualOpponentCounts), Math.ceil(2 * gamesPerAthlete / 7),
    'cada adversário individual segue a distribuição equilibrada em ' + gamesPerAthlete + ' jogos');
  assert.equal(Math.max(...partners.values()), Math.ceil(gamesPerAthlete / 7),
    'parceiros atingem o limite matemático mínimo em ' + gamesPerAthlete + ' jogos');
  if (gamesPerAthlete === 7) {
    assert([...opponentsByAthlete.values()].every(counts => [...counts.values()].every(count => count === 2)),
      'em sete jogos, cada atleta enfrenta cada um dos outros sete exatamente duas vezes, qualquer que seja o parceiro');
    assert.equal(partners.size, 28);
  }
}
const rotationPool = Array.from({ length: 16 }, (_, i) => ({ uid: 'r' + i, displayName: 'Rotação ' + i }));
const rotationGroups = draw._window._phasesEngine.genGroupsFromPool(rotationPool, {
  gruposCount: 1, groupFormation: { mode: 'count', value: 2 },
  classification: { partnerRotation: 'unique_8', rotationRounds: 5 }
}, 'rotation-test');
assert.equal(rotationGroups.groups.length, 2, '16 atletas geram dois grupos de oito');
assert.equal(rotationGroups.matches.length, 20, 'cinco rodadas geram dez jogos por grupo');
rotationGroups.groups.forEach(group => {
  assert.equal(group.players.length, 8);
  assert.equal(group.matches.length, 10);
  assert.equal(group.superEightLetters.length, 8);
  assert.deepEqual(group.superEightLetters.map(row => row.letter).sort(), ['A','B','C','D','E','F','G','H']);
  const partnerPairs = new Set(), appearances = new Map(group.players.map(player => [player.uid, 0]));
  group.matches.forEach(match => {
    for (const playerUid of match.team1Uids.concat(match.team2Uids)) appearances.set(playerUid, appearances.get(playerUid) + 1);
    for (const side of [match.team1Uids, match.team2Uids]) {
      const key = side.slice().sort().join(':');
      assert.equal(partnerPairs.has(key), false, 'parceiros não repetem dentro do grupo');
      partnerPairs.add(key);
    }
  });
  assert.deepEqual(Array.from(appearances.values()), Array(8).fill(5));
});
const fourRotationGroups = draw._window._phasesEngine.genGroupsFromPool(
  Array.from({ length: 32 }, (_, i) => ({ uid: 'g' + i, displayName: 'Grupo ' + i })), {
    gruposCount: 1, groupFormation: { mode: 'count', value: 4 },
    classification: { partnerRotation: 'unique_8', rotationRounds: 5 }
  }, 'rotation-four-groups');
assert.deepEqual(fourRotationGroups.groups.map(group => group.players.length), [8, 8, 8, 8],
  'organizador pode escolher quatro grupos para 32 atletas mantendo o rodízio A–H');
assert.throws(() => draw._window._phasesEngine.genGroupsFromPool(rotationPool.slice(0, 10), {
  gruposCount: 1, groupFormation: { mode: 'count', value: 2 },
  classification: { partnerRotation: 'unique_8', rotationRounds: 5 }
}, 'rotation-invalid'), /oito atletas/);
assert.throws(() => draw._window._phasesEngine.genGroupsFromPool(rotationPool, {
  gruposCount: 1, groupFormation: { mode: 'count', value: 4 },
  classification: { partnerRotation: 'unique_8', rotationRounds: 5 }
}, 'rotation-invalid-size'), /exatamente oito atletas/,
'formação genérica permite quatro grupos, mas o algoritmo A–H exige oito atletas em cada grupo');
console.log('✓ rodízio configurável: 16 atletas separados por categoria em dois grupos, cinco partidas e letras A–H');
cfg.superEightDrawMode = 'single';
const single = format.compileToPhases(cfg, { sport: 'beach_tennis' });
assert.equal(single.topLevel.superEightDrawMode, 'single');
assert.equal(single.phases[0].superEightDrawMode, 'single');
assert.equal(single.topLevel.drawIntervalDays, undefined);
const t = {
  id: 'eight-cycle', name: 'Evento livre', format: 'Liga', status: 'open',
  ligaRoundFormat: 'rei_rainha', drawMode: 'rei_rainha', ligaDrawMode: 'standard',
  superEight: true, teamSize: 2, enrollmentMode: 'individual',
  participants: Array.from({ length: 8 }, (_, i) => ({
    uid: 'u' + i, displayName: 'Atleta ' + i, ligaActive: true
  })), rounds: [], standings: []
};
const pairs = new Set();
for (let round = 1; round <= 7; round++) {
  const result = draw.generateLigaRound(t, new Date('2026-11-03T12:00:00Z'));
  assert.equal(result.ok, true, 'rodada ' + round + ': ' + result.reason);
  const col = t.rounds[round - 1];
  assert.equal(col.monarchGroups.length, 1);
  assert.equal(col.monarchGroups[0].players.length, 8);
  assert.equal(col.matches.length, 2);
  assert.deepEqual(col.matches.flatMap(m => m.team1Uids.concat(m.team2Uids)).sort(),
    t.participants.map(p => p.uid).sort());
  col.matches.forEach(m => {
    pairs.add(m.team1Uids.slice().sort().join(':'));
    pairs.add(m.team2Uids.slice().sort().join(':'));
    m.winner = m.p1; m.winnerUids = m.team1Uids.slice(); m.scoreP1 = 6; m.scoreP2 = 3;
  });
}
assert.equal(pairs.size, 28);
assert.equal(t.superEightOrders._default_.length, 8);
const placeholders = { ...t, id:'eight-with-placeholders', rounds:[], standings:[], superEightOrders:null,
  participants:[{ uid:'kelly', displayName:'Kelly', ligaActive:true }, ...Array.from({ length:7 }, (_, i) => ({
    manualParticipantId:'manual-' + (i + 1), name:'Jogador ' + String(i + 1).padStart(2, '0'),
    displayName:'Jogador ' + String(i + 1).padStart(2, '0'), isPlaceholder:true, genericPlaceholderReservation:true, ligaActive:true
  }))] };
assert.equal(draw.generateLigaRound(placeholders, new Date('2026-11-21T09:00:00Z')).ok, true);
const namedPlayers = placeholders.rounds[0].matches.flatMap(m => m.team1.concat(m.team2)).sort();
assert.deepEqual(namedPlayers, ['Kelly', ...Array.from({ length:7 }, (_, i) =>
  'Jogador ' + String(i + 2).padStart(2, '0'))].sort(),
  'confrontos usam a sequência real das inscrições, inclusive reservas já existentes');
const initialWithReservations = { ...placeholders, id:'eight-initial-reservations',
  phases:single.phases, superEightDrawMode:'single', storageCanonico:true, rulesContractVersion:2,
  rounds:[], matches:[], standings:[], superEightOrders:null };
assert.equal(draw._window._buildPhase0Pool(initialWithReservations, true, 1).length, 8,
  'reservas genéricas participam do pool do sorteio inicial');
const initialResult = draw.drawInitial(initialWithReservations, { idStamp: 1795251600000 });
assert.equal(initialResult.ok, true, 'sorteio inicial aceita placeholders reservados: ' + initialResult.reason);
assert.equal(initialResult.matchCount, 14, 'sorteio único gera os 14 confrontos');
assert.equal(initialWithReservations.matches.length, 14);
assert.deepEqual([...new Set(initialWithReservations.matches.map(m => m.round))], [1,2,3,4,5,6,7]);
assert.equal(initialWithReservations.matches.every(m => m.groupName === 'Super 8' && m.monarchGroup === 0), true);
const initialPairs = new Set();
for (const round of [1,2,3,4,5,6,7]) {
  const games = initialWithReservations.matches.filter(m => m.round === round);
  assert.equal(games.length, 2);
  assert.deepEqual(games.flatMap(m => m.team1.concat(m.team2)).sort(), namedPlayers);
  games.forEach(m => [m.team1, m.team2].forEach(team => initialPairs.add(team.slice().sort().join(':'))));
}
assert.equal(initialPairs.size, 28, 'cada parceria ocorre uma única vez');
assert.deepEqual(initialWithReservations.matches.filter(m => m.round === 1).flatMap(m => m.team1.concat(m.team2)).sort(), namedPlayers,
  'cada rodada inclui Kelly e as sete reservas genéricas');

// Fluxo completo de pontuação do Super 8: os resultados passam pelo mesmo
// mutador usado por applyMatchResult, e a classificação lê os sete placares
// do objeto em memória. Calculamos o saldo esperado independentemente do agregador.
const scoredSuperEight = { ...initialWithReservations, id:'eight-scored-games-diff',
  rankingPrimary:'games_diff', tiebreakers:[], matches:initialWithReservations.matches.map(m => ({ ...m,
    team1:m.team1.slice(), team2:m.team2.slice(), team1Uids:m.team1Uids.slice(), team2Uids:m.team2Uids.slice() })) };
const expectedGamesDiff = new Map(namedPlayers.map(name => [name, 0]));
scoredSuperEight.matches.forEach((m, index) => {
  // Placar de um set válido de tênis: 6–0..6–4, 7–5 ou 7–6. Alterna
  // vencedores e margens para separar a ordem por saldo, vitórias e games ganhos.
  const winnerGames = index % 3 === 0 ? 7 : 6;
  const loserGames = index % 3 === 0 ? 5 + (index % 2) : ((index * 3 + index * index) % 5);
  const p1Wins = (index * 7 + index * index * 3) % 5 < 2;
  const gamesP1 = p1Wins ? winnerGames : loserGames;
  const gamesP2 = p1Wins ? loserGames : winnerGames;
  const saved = draw._window._applyResultToTournament(scoredSuperEight, m.id,
    { s1:gamesP1, s2:gamesP2, useSets:true, isFixedSet:true });
  assert(saved, 'o mutador canônico deve aplicar cada resultado');
  const delta = gamesP1 - gamesP2;
  m.team1.forEach(name => {
    expectedGamesDiff.set(name, expectedGamesDiff.get(name) + delta);
  });
  m.team2.forEach(name => {
    expectedGamesDiff.set(name, expectedGamesDiff.get(name) - delta);
  });
});
assert(scoredSuperEight.matches.every(m => m.winner && m.sets?.length === 1),
  'os 14 resultados ficam materializados como partidas concluídas');
const scoredGroup = { players:namedPlayers, playersUids:namedPlayers.map(() => null), matches:scoredSuperEight.matches };
const scoredStandings = draw._window._computeMonarchStandings(scoredGroup, scoredSuperEight);
assert.equal(scoredStandings.length, 8);
for (const row of scoredStandings) {
  assert.equal(row.gamesWon - row.gamesLost, expectedGamesDiff.get(row.name), 'saldo individual confere com a soma independente: ' + row.name);
}
const expectedByName = [...expectedGamesDiff.entries()].sort((a,b) => a[0].localeCompare(b[0]));
const actualByScore = scoredStandings.map(row => [row.name, row.gamesWon - row.gamesLost]);
for (let i = 1; i < actualByScore.length; i++) {
  const previousExpected = expectedGamesDiff.get(actualByScore[i - 1][0]);
  const currentExpected = expectedGamesDiff.get(actualByScore[i][0]);
  if (previousExpected !== currentExpected) assert(previousExpected > currentExpected,
    'saldo games_diff ordena apenas participantes com saldos diferentes');
}
assert.deepEqual([...actualByScore].sort((a,b) => a[0].localeCompare(b[0])),
  expectedByName,
  'cada participante conserva seu saldo individual sem presumir desempate alfabético');
assert(new Set(expectedGamesDiff.values()).size > 1,
  'placares de teste produzem saldos diferentes para classificar');
assert.equal([...expectedGamesDiff.values()].reduce((sum,value) => sum + value,0), 0,
  'os saldos das oito pessoas somam zero, sem games perdidos ou ganhos pelo caminho');
const correction = scoredSuperEight.matches[0];
const oldDelta = correction.scoreP1 - correction.scoreP2;
draw._window._applyResultToTournament(scoredSuperEight, correction.id,
  { s1:4, s2:6, useSets:true, isFixedSet:true });
const newDelta = correction.scoreP1 - correction.scoreP2;
assert.notEqual(newDelta, oldDelta, 'o placar corrigido precisa alterar o saldo do jogo');
correction.team1.forEach(name => expectedGamesDiff.set(name, expectedGamesDiff.get(name) + newDelta - oldDelta));
correction.team2.forEach(name => expectedGamesDiff.set(name, expectedGamesDiff.get(name) - newDelta + oldDelta));
const afterCorrection = draw._window._computeMonarchStandings(scoredGroup, scoredSuperEight);
afterCorrection.forEach(row => assert.equal(row.gamesWon - row.gamesLost, expectedGamesDiff.get(row.name),
  'correção substitui o placar anterior, sem somá-lo novamente: ' + row.name));
assert.equal(correction.winner, correction.p2, 'a correção troca o vencedor do primeiro jogo');

// Inscrições canônicas chegam ao motor apenas com UID. O nome vivo deve estar
// no contexto da transação, mesmo quando o documento pai tem participants: [].
const uidOnlyRoster = () => ({ ...placeholders, id:'eight-uid-only',
  participants:[{ uid:'kelly' }, ...placeholders.participants.slice(1).map(p => ({ ...p }))],
  phases:single.phases, superEightDrawMode:'single', storageCanonico:true, rulesContractVersion:2,
  rounds:[], matches:[], standings:[], superEightOrders:null });
assert.throws(() => draw.drawInitial(uidOnlyRoster(), { idStamp:1795251600000 }), /exatamente oito/,
  'a inscrição só-UID reproduz a falha quando o servidor não carrega o nome');
const uidOnlyDraw = uidOnlyRoster();
const uidOnlyResult = draw._window._spRodaComNomes({ kelly:'Kelly Barth' }, {}, () =>
  draw.drawInitial(uidOnlyDraw, { idStamp:1795251600000 }));
assert.equal(uidOnlyResult.ok, true);
assert.equal(uidOnlyResult.matchCount, 14);
assert.deepEqual(uidOnlyDraw.matches.filter(m => m.round === 1).flatMap(m => m.team1.concat(m.team2)).sort(),
  ['Kelly Barth', ...Array.from({ length:7 }, (_, i) => 'Jogador ' + String(i + 2).padStart(2, '0'))].sort());
const secondRoundGame = uidOnlyDraw.matches.find(m => m.round === 2);
const secondRoundWinnerBefore = secondRoundGame.winner;
const wrongRoundResult = draw.closeRoundCore(uidOnlyDraw, 0, {
  matchId: secondRoundGame.id,
  payload: { winner:'Jogador 02', scoreP1:6, scoreP2:0 }
});
assert.equal(wrongRoundResult.ok, false);
assert.equal(wrongRoundResult.reason, 'result-outside-round');
assert.equal(secondRoundGame.winner, secondRoundWinnerBefore,
  'fechar R1 não aplica placar a jogo de R2');
uidOnlyDraw.rankingPrimary = 'games_diff';
uidOnlyDraw.tiebreakers = [];
const finalPlayerNames = [...new Set(uidOnlyDraw.matches.flatMap(match => match.team1.concat(match.team2)))];
const completedGamesDiff = new Map(finalPlayerNames.map(name => [name, 0]));
for (let round = 1; round <= 7; round++) {
  const games = uidOnlyDraw.matches.filter(m => m.round === round);
  assert.equal(games.length, 2, 'rodada ' + round + ' tem exatamente dois jogos simultâneos');
  const blockedBeforeAnyResult = draw.closeRoundCore(uidOnlyDraw, round - 1);
  assert.equal(blockedBeforeAnyResult.ok, false, 'rodada ' + round + ' não fecha antes dos dois placares');
  assert.equal(blockedBeforeAnyResult.reason, 'round-incomplete');
  const gamesScores = games.map((m,index) => {
    const gameIndex = (round - 1) * 2 + index;
    const winnerGames = gameIndex % 3 === 0 ? 7 : 6;
    const loserGames = gameIndex % 3 === 0 ? 5 + (gameIndex % 2) : ((gameIndex * 3 + gameIndex * gameIndex) % 5);
    const p1Wins = (gameIndex * 7 + gameIndex * gameIndex * 3) % 5 < 2;
    const scoreP1 = p1Wins ? winnerGames : loserGames;
    const scoreP2 = p1Wins ? loserGames : winnerGames;
    const saved = draw._window._applyResultToTournament(uidOnlyDraw, m.id,
      { s1:scoreP1, s2:scoreP2, useSets:true, isFixedSet:true });
    assert(saved, 'placar da partida ' + m.id + ' é aplicado pelo mutador canônico');
    const delta = m.scoreP1 - m.scoreP2;
    m.team1.forEach(name => completedGamesDiff.set(name, completedGamesDiff.get(name) + delta));
    m.team2.forEach(name => completedGamesDiff.set(name, completedGamesDiff.get(name) - delta));
    if (index === 0) {
      const blockedAfterOneResult = draw.closeRoundCore(uidOnlyDraw, round - 1);
      assert.equal(blockedAfterOneResult.ok, false,
        'rodada ' + round + ' continua bloqueada enquanto o segundo jogo está pendente');
      assert.equal(blockedAfterOneResult.reason, 'round-incomplete');
      const nextRound = uidOnlyDraw.matches.filter(candidate => candidate.round === round + 1);
      assert(nextRound.every(candidate => !candidate.winner),
        'rodada ' + (round + 1) + ' continua sem resultados enquanto um jogo da rodada ' + round + ' está pendente');
    }
    return m;
  });
  assert.equal(gamesScores.filter(m => m.winner).length, 2,
    'os dois resultados da rodada ' + round + ' foram lançados antes do fecho');
  const closed = draw.closeRoundCore(uidOnlyDraw, round - 1);
  assert.equal(closed.ok, true, 'fecha a rodada ' + round);
  assert.equal(closed.branch, round === 7 ? 'classificationFinished' : 'nextRound');
}
assert.deepEqual(uidOnlyDraw.superEightClosedRounds, [1,2,3,4,5,6,7]);
assert.equal(uidOnlyDraw.status, 'finished');
assert.equal(uidOnlyDraw.matches.length, 14, 'as sete rodadas conservam exatamente 14 jogos');
assert.deepEqual([...new Set(uidOnlyDraw.matches.map(match => match.round))], [1,2,3,4,5,6,7],
  'o Super 8 encerra depois da sétima rodada, sem criar rodada oito');
const finalStandings = draw._window._computeMonarchStandings(
  { players:finalPlayerNames, playersUids:finalPlayerNames.map(() => null), matches:uidOnlyDraw.matches }, uidOnlyDraw);
assert.equal(finalStandings.length, 8);
assert.deepEqual(finalStandings.map(row => [row.name, row.gamesWon - row.gamesLost]),
  [...completedGamesDiff.entries()].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  'classificação final calculada pelo fluxo de sete rodadas respeita saldo de games');
const reservedCycle = { ...t, id:'eight-reserved-cycle',
  participants:placeholders.participants.map(p => ({ ...p })), rounds:[], standings:[], superEightOrders:null };
const reservedPairs = new Set();
for (let round = 1; round <= 7; round++) {
  const result = draw.generateLigaRound(reservedCycle, new Date('2026-11-21T09:00:00Z'));
  assert.equal(result.ok, true, 'placeholder segue ativo na rodada ' + round + ': ' + result.reason);
  const matches = reservedCycle.rounds[round - 1].matches;
  assert.deepEqual(matches.flatMap(m => m.team1.concat(m.team2)).sort(), namedPlayers,
    'as oito vagas participam da rodada ' + round);
  matches.forEach(m => {
    reservedPairs.add(m.team1.slice().sort().join(':'));
    reservedPairs.add(m.team2.slice().sort().join(':'));
    m.winner = m.p1; m.scoreP1 = 6; m.scoreP2 = 3;
  });
}
assert.equal(reservedPairs.size, 28, 'cada placeholder faz parceria com todos uma vez');
const shuffled = { ...t, id:'eight-seeded', superEightDrawMode:'single',
  rounds:[], standings:[], superEightOrders:null };
draw._window._generateReiRainhaRoundForPlayers(shuffled, null, 1, { rnd: () => 0 });
assert.notDeepEqual(shuffled.superEightOrders._default_.map(p => p.uid),
  t.superEightOrders._default_.map(p => p.uid), 'sorteio inicial embaralha os oito atletas');
const successive = { ...t, id:'eight-successive', superEightDrawMode:'rounds',
  rounds:[], standings:[], superEightOrders:null, superEightRoundOrder:null };
const successivePairs = new Set();
for (let round = 1; round <= 7; round++) {
  const result = draw.generateLigaRound(successive, new Date('2026-11-03T12:00:00Z'));
  assert.equal(result.ok, true);
  successive.rounds[round - 1].matches.forEach(m => {
    successivePairs.add(m.team1Uids.slice().sort().join(':'));
    successivePairs.add(m.team2Uids.slice().sort().join(':'));
  });
}
assert.equal(successivePairs.size, 28);
assert.deepEqual(successive.superEightRoundOrder._default_.slice().sort(), [0,1,2,3,4,5,6]);
const oneDraw = { ...t, id:'eight-single', superEightDrawMode:'single', drawManual:false,
  drawFirstDate:'2026-11-21', drawFirstTime:'10:00', drawIntervalDays:null,
  phases:[{ ...single.phases[0], drawManual:false, drawFirstDate:'2026-11-21', drawFirstTime:'10:00' }],
  rounds:[], standings:[], superEightOrders:null };
assert.equal(draw._window._isLigaAutoDraw(oneDraw), true);
assert.equal(draw.generateLigaRound(oneDraw, new Date('2026-11-21T10:00:00Z')).ok, true);
assert.equal(draw._window._nextOwedDrawMs(oneDraw), null, 'sorteio único não agenda novo sorteio');
oneDraw.rounds[0].matches.forEach(m => { m.winner = m.p1; m.winnerUids = m.team1Uids.slice(); m.scoreP1 = 6; m.scoreP2 = 3; });
const closed = draw.closeRoundCore(oneDraw, 0);
assert.equal(closed.ok, true);
assert.equal(closed.branch, 'nextRound');
assert.equal(oneDraw.rounds.length, 2, 'sorteio único libera a próxima rodada ao concluir a anterior');
const bad = { ...t, rounds: [], participants: t.participants.slice(0, 7), superEightOrders: null };
assert.throws(() => draw._window._generateReiRainhaRoundForPlayers(bad, null, 1), /exatamente oito/);
console.log('✓ servidor gera sete rodadas com 14 partidas e 28 parcerias únicas');
