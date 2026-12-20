'use strict';
const assert = require('node:assert/strict');
global.window = global;
const titles = require('../js/views/tournament-titles.js');
const teamCore = require('../js/domain/team-competition.js');
const realEngine = require('../js/views/phases-engine.js');
const engine = { phaseComplete: () => true, prevPhaseGroups: t => t.groups || [], groupTeamStandings: g => g.standings };
const resolve = (t, overrides = {}) => titles.resolve(t, { engine, teamCore, standings: () => t.standings || [], ...overrides });
const moveerRows = ['Ana','Bia','Cris','Dani'].map((name,index)=>({uid:'u'+index,name}));
const moveerTie = {'ranking-0:1:2':{status:'complete',contenders:['uid:u1','uid:u2'],order:['uid:u2','uid:u1']}};
assert.deepEqual(titles.orderedRowsAfterTies(moveerRows,'ranking-0',moveerTie).rows.map(row=>row.name),
  ['Ana','Cris','Bia','Dani'],'desempate confirmado pelo segundo lugar altera a ordem final');
const refereeRows = [
  {uid:'luiz',name:'Luiz Neves'}, {uid:'charles',name:'Charles Dokter'},
  {uid:'rodrigo',name:'Rodrigo Barth'}, {uid:'ronaldo',name:'Ronaldo Silva'},
  {uid:'next',name:'Depois'}
];
const refereeChoice = {'ranking-0:1:3':{status:'complete',reason:'referee-in-person-choice',
  tieMode:'referee_draw',qualifierSlots:1,contenders:['uid:charles','uid:rodrigo','uid:ronaldo'],
  selectedKey:'uid:rodrigo'}};
const refereeRanking = titles.orderedRowsAfterTies(refereeRows,'ranking-0',refereeChoice);
assert.deepEqual(refereeRanking.rows.map(row=>row.name),
  ['Luiz Neves','Rodrigo Barth','Charles Dokter','Ronaldo Silva','Depois']);
assert.deepEqual(refereeRanking.rows.map(row=>refereeRanking.rankById['uid:'+row.uid]),[1,2,3,3,5],
  'o escolhido fica em segundo, os demais empatam em terceiro e a colocação seguinte é quinta');
assert.equal(refereeRanking.error,undefined,
  'a escolha única sem ordem completa continua válida para a classificação');
const firstPlaceTie={'ranking-0:0:2':{status:'complete',reason:'referee-in-person-choice',
  tieMode:'referee_draw',qualifierSlots:2,contenders:['uid:u0','uid:u1','uid:u2'],
  selectedKeys:['uid:u2','uid:u0'],selectedKey:'uid:u2'}};
const firstPlaceRanking=titles.orderedRowsAfterTies(moveerRows,'ranking-0',firstPlaceTie);
assert.deepEqual(firstPlaceRanking.rows.map(row=>row.name),['Cris','Ana','Bia','Dani']);
assert.deepEqual(firstPlaceRanking.rankById,{'uid:u2':1,'uid:u0':2,'uid:u1':3,'uid:u3':4},
  'empate triplo no primeiro classifica duas pessoas na ordem presencial');
assert.deepEqual(titles.orderedRowsAfterTies([{name:'',displayName:'Somente rótulo'}],'ranking-1',{}).rankById,
  {'name:':1},'a chave pública usa name vazio, sem substituir por displayName');
const moveerFinal = {id:'tour_1795032904592_b767e74d477070775d1086045c6bfe12',
  phases:[{kind:'classification',classification:{rotationCategoryRules:[{category:'Masculina A'}]}}],
  currentPhaseIndex:0,phaseTieDecisions:{0:moveerTie},fmt2:{tieResolution:'singles_draw_two',
    titleRankingAwards:[{rank:1,titleName:'Rei da Categoria'},{rank:2,titleName:'Príncipe da Categoria'}]}};
const moveerAwards = resolve(moveerFinal,{engine:{phaseComplete:()=>true,
  rotationRankingPools:()=>[{id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows,titleTie:false}]}});
assert.equal(moveerAwards.ok,true);
assert.deepEqual(moveerAwards.titles.map(award=>[award.winnerName,award.rank || 1]),
  [['Ana',1],['Cris',2]],'Rei e Príncipe seguem a simples do segundo lugar');
const invalidMarkedRanking = {...moveerFinal, fmt2:{...moveerFinal.fmt2,
  teamCompetition:{enabled:true,rankingDecisionVersion:1,aggregation:'invalid',classificationUnit:'team'}}};
assert.deepEqual(resolve(invalidMarkedRanking,{engine:{phaseComplete:()=>true,
  rotationRankingPools:()=>[{id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows,titleTie:false}]}}),
  {ok:false,reason:'ranking-decision-invalid',titles:[]},
  'política marcada inválida não atribui títulos pela classificação individual antecipada');
assert.deepEqual(resolve({...moveerFinal,id:'tour_synthetic_other'},{engine:{phaseComplete:()=>true,
  rotationRankingPools:()=>[{id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows,titleTie:false}]}}).titles,
  moveerAwards.titles,'dois IDs diferentes com a mesma política recebem os mesmos títulos');
const legacyRanking = resolve({...moveerFinal,fmt2:{tieResolution:'singles_draw_two'}},{engine:{phaseComplete:()=>true,
  rotationRankingPools:()=>[{id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows,titleTie:false}]}});
assert.deepEqual(legacyRanking.titles.map(a=>a.titleName),
  ['Rei da Categoria','Príncipe da Categoria'], 'documento histórico sem campo mantém os dois títulos até a migração');
const genericRanking = resolve({...moveerFinal,id:'tour_synthetic_other',fmt2:{tieResolution:'singles_draw_two'}},
  {engine:{phaseComplete:()=>true,rotationRankingPools:()=>[
    {id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows,titleTie:false}]}});
assert.equal(genericRanking.titles.length,1,
  'outro ID sem política explícita mantém apenas o primeiro lugar');
assert.deepEqual(resolve({...moveerFinal,phaseTieDecisions:{},fmt2:{tieResolution:'singles_draw_two'}},{engine:{phaseComplete:()=>true,
  rotationRankingPools:()=>[{id:'ranking-0',group:{category:'Masculina A'},rows:moveerRows.slice(0,1),titleTie:false}]}}).titles.length,
  1,'pool com um atleta não impede o título existente');
const moveerFemale = {
 id:moveerFinal.id,phases:[{kind:'classification'},{kind:'elimination'}],currentPhaseIndex:1,
 matches:[{id:'female-final',phaseIndex:1,category:'Feminina A',bracket:'main',
  p1:'Ana / Bia',p2:'Cris / Dani',team1Uids:['u0','u1'],team2Uids:['u2','u3'],
  winner:'Ana / Bia',winnerUids:['u0','u1']}]
};
const femaleTitles=resolve(moveerFemale,{engine:{phaseComplete:()=>true,
 prevPhaseGroups:()=>[{category:'Feminina A',matches:[{team1Uids:['u0','u1'],team2Uids:['u2','u3']}]}],
 standingsDaFaseAnterior:()=>moveerRows}});
assert.equal(femaleTitles.ok,true);
assert.deepEqual(femaleTitles.titles.map(award=>[award.titleName,award.winnerName]),
 [['Rainha da Categoria','Ana'],['Princesa da Categoria','Bia']],
 'a dupla vencedora da final feminina gera dois títulos individuais conforme a ordem do grupo');
assert.deepEqual(resolve({...moveerFemale,id:'tour_synthetic_other',fmt2:moveerFinal.fmt2},{engine:{phaseComplete:()=>true,
 prevPhaseGroups:()=>[{category:'Feminina A',matches:[{team1Uids:['u0','u1'],team2Uids:['u2','u3']}]}],
 standingsDaFaseAnterior:()=>moveerRows}}).titles.map(award=>award.winnerName),
 ['Ana / Bia'],'a política de ranking não ativa a conversão da final por dupla');
const femaleTie = {...moveerFemale,phaseTieDecisions:{0:{'group-0:0:1':{
 status:'complete',contenders:['uid:u0','uid:u1'],order:['uid:u1','uid:u0']}}}};
const tiedFemaleTitles=resolve(femaleTie,{engine:{phaseComplete:()=>true,
 prevPhaseGroups:()=>[{category:'Feminina A',matches:[{team1Uids:['u0','u1'],team2Uids:['u2','u3']}]}],
 standingsDaFaseAnterior:()=>moveerRows}});
assert.deepEqual(tiedFemaleTitles.titles.map(award=>award.winnerName),['Bia','Ana'],
 'a simples no grupo feminino também define qual vencedora é Rainha e qual é Princesa');
const explicitPairPolicy = [{category:'Mista A',source:'previous_classification',
  firstTitle:'Líder da categoria',secondTitle:'Vice da categoria'}];
const pairFinal = {...moveerFemale,id:'tour_synthetic_pair',
  fmt2:{finalPairIndividualAwards:explicitPairPolicy},
  matches:[{...moveerFemale.matches[0],category:'Mista A'}]};
const pairEngine = {phaseComplete:()=>true,
  prevPhaseGroups:()=>[{category:'Mista A',matches:[{team1Uids:['u0','u1'],team2Uids:['u2','u3']}]}],
  standingsDaFaseAnterior:()=>moveerRows};
const explicitPairTitles = resolve(pairFinal,{engine:pairEngine});
assert.deepEqual(explicitPairTitles.titles.map(award=>[award.titleName,award.winnerName]),
  [['Líder da categoria','Ana'],['Vice da categoria','Bia']],
  'categoria sem prefixo de gênero usa política explícita em outro ID');
assert.deepEqual(resolve({...pairFinal,id:moveerFemale.id},{engine:pairEngine}).titles,
  explicitPairTitles.titles,'política explícita prevalece também no ID histórico');
assert.deepEqual(resolve({...moveerFemale,fmt2:{finalPairIndividualAwards:[]}},{engine:{...pairEngine,
  prevPhaseGroups:()=>[{category:'Feminina A',matches:[{team1Uids:['u0','u1'],team2Uids:['u2','u3']}]}]}})
  .titles.map(award=>award.winnerName),['Ana / Bia'],
  'lista vazia explícita desliga a conversão no ID histórico');
const correctedPair = {...pairFinal,matches:[{...pairFinal.matches[0],
  winner:'Cris / Dani',winnerUids:['u2','u3']}]};
assert.deepEqual(resolve(correctedPair,{engine:pairEngine}).titles.map(award=>[
  award.winnerName,award.individualConversionSkipped]),
  [['Cris / Dani','winning-pair-not-top-two']],
  'correção que muda a dupla vencedora recalcula prêmio da dupla sem títulos individuais errados');
const correctedRanking = resolve(correctedPair,{engine:{...pairEngine,
  standingsDaFaseAnterior:()=>[moveerRows[2],moveerRows[3],moveerRows[0],moveerRows[1]]}});
assert.deepEqual(correctedRanking.titles.map(award=>award.winnerName),['Cris','Dani'],
  'quando a classificação corrigida confirma a nova dupla, os títulos individuais são recalculados');
assert.equal(resolve({...pairFinal,matches:[{...pairFinal.matches[0],team1Uids:[],winnerUids:[]}]},
  {engine:pairEngine}).titles[0].individualConversionSkipped,'winner-identity-unavailable');

const gf = { id: 'final', phaseIndex: 1, bracket: 'grandfinal', p1: 'A', p2: 'B',
  p1Uid: 'uA', p2Uid: 'uB', winner: 'A' };
const elimination = { phases: [{ kind: 'classification' }, { kind: 'elimination' }],
  currentPhaseIndex: 1, matches: [gf] };
assert.deepEqual(resolve(elimination).titles.map(x => [x.scope, x.winnerName, x.winnerUids]),
  [['overall', 'A', ['uA']]]);
assert.deepEqual(resolve({ ...elimination, matches: [{ ...gf, p1: 'Mesmo nome', p2: 'Mesmo nome',
  winner: 'Mesmo nome', winnerUid: 'uB', winnerUids: ['uB'] }] }).titles.map(x => x.winnerUids), [['uB']]);
assert.equal(resolve({ ...elimination, currentPhaseIndex: 0 }).reason, 'more-phases');
assert.equal(resolve({ ...elimination, matches: [{ ...gf, winner: null }] },
  { engine: { phaseComplete: () => false } }).reason, 'phase-incomplete');

const independent = { phases: [{ kind: 'elimination' }], currentPhaseIndex: 0, matches: [
  { id: 'a', bracket: 'gold', tierLabel: 'Mar', p1: 'A', p2: 'B', winner: 'A', p1Uid: 'uA' },
  { id: 'b', bracket: 'silver', tierLabel: 'Serra', p1: 'C', p2: 'D', winner: 'D', p2Uid: 'uD' }
] };
assert.deepEqual(resolve(independent).titles.map(x => [x.scope, x.label, x.winnerName]),
  [['line', 'Mar', 'A'], ['line', 'Serra', 'D']]);
const categorized = { phases: [{ kind: 'classification' }, { kind: 'elimination' }],
  currentPhaseIndex: 1, matches: [
    { id: 'diamante', phaseIndex: 1, category: 'Fem Diamante', bracket: 'main',
      p1: 'Ana / Bia', p2: 'Cris / Dani', winner: 'Ana / Bia' },
    { id: 'ouro', phaseIndex: 1, category: 'Fem Ouro', bracket: 'main',
      p1: 'Eva / Fê', p2: 'Gi / Hê', winner: 'Gi / Hê' },
    { id: 'prata', phaseIndex: 1, category: 'Fem Prata', bracket: 'main',
      p1: 'Isa / Ju', p2: 'Ka / Lu', winner: 'Isa / Ju' }
  ] };
assert.deepEqual(resolve(categorized).titles.map(x => [x.scope, x.label, x.winnerName]), [
  ['category', 'Fem Diamante', 'Ana / Bia'],
  ['category', 'Fem Ouro', 'Gi / Hê'],
  ['category', 'Fem Prata', 'Isa / Ju']
], 'finais de categorias diferentes na mesma chave geram três títulos');
assert.deepEqual(resolve({ ...independent, matches: [independent.matches[0], {
  id: 'c-bye', bracket: 'line3', tierLabel: 'Vale', p1: 'E', p2: 'BYE (Avança Direto)',
  winner: 'E', isBye: true, p1Uid: 'uE'
}] }).titles.map(x => x.winnerName), ['A', 'E']);

const groups = { phases: [{ kind: 'classification', classification: { structure: 'groups' }, gruposCount: 2 }],
  currentPhaseIndex: 0, groups: [
    { name: 'Grupo Leste', standings: [{ name: 'L1', uid: 'uL1' }] },
    { name: 'Grupo Oeste', standings: [{ name: 'O1', uid: 'uO1' }] }
  ] };
assert.deepEqual(resolve(groups).titles.map(x => [x.scope, x.label, x.winnerName]),
  [['group', 'Grupo Leste', 'L1'], ['group', 'Grupo Oeste', 'O1']]);
const groupedTie = { ...groups, groups: [{ name: 'Grupo Leste', standings: [
  { name: 'L1', uid: 'uL1' }, { name: 'L2', uid: 'uL2' }
] }, groups.groups[1]], phaseTieDecisions: { 0: { 'group-0:0:1': {
  status: 'complete', contenders: ['uid:uL1', 'uid:uL2'], order: ['uid:uL2', 'uid:uL1']
} } } };
assert.deepEqual(resolve(groupedTie).titles.map(x => x.winnerName), ['L2', 'O1'],
  'cada grupo independente respeita seu próprio desempate confirmado');
assert.equal(titles.resolve(groups, { engine: { phaseComplete: () => true } }).reason,
  'standings-unavailable', 'sem motor de tabela a resolução retorna erro controlado');
const playedGroups = { phases: groups.phases, currentPhaseIndex: 0, groups: [
  { name: 'A', players: ['A1', 'A2'], matches: [{ id: 'a', p1: 'A1', p2: 'A2', winner: 'A1', scoreP1: 6, scoreP2: 4 }] },
  { name: 'B', players: ['B1', 'B2'], matches: [{ id: 'b', p1: 'B1', p2: 'B2', winner: 'B2', scoreP1: 3, scoreP2: 6 }] }
] };
assert.equal(realEngine.phaseComplete(playedGroups), true);
assert.deepEqual(resolve(playedGroups, { engine: realEngine }).titles.map(x => x.winnerName), ['A1', 'B2']);
assert.deepEqual(resolve({ phases: [{ kind: 'classification', classification: { structure: 'round_robin' } }],
  currentPhaseIndex: 0, standings: [{ name: 'Líder', uid: 'u1' }] }).titles.map(x => x.winnerName), ['Líder']);
const titleTie = { phases: [{ kind: 'classification', classification: { structure: 'round_robin' } }],
  currentPhaseIndex: 0, standings: [{ name: 'Líder', uid: 'u1' }, { name: 'Rival', uid: 'u2' }],
  phaseTieDecisions: { 0: { 'overall:0:1': { status: 'review' } } } };
assert.equal(resolve(titleTie).reason, 'tie-pending',
  'encerramento não atribui título antes de confirmar o desempate extra');
const decidedTitleTie = { ...titleTie, phaseTieDecisions: { 0: { 'overall:0:1': {
  status: 'complete', contenders: ['uid:u1', 'uid:u2'], order: ['uid:u2', 'uid:u1']
} } } };
assert.deepEqual(resolve(decidedTitleTie).titles.map(x => x.winnerName), ['Rival'],
  'simples confirmada prevalece sobre a ordem anterior da tabela');
assert.equal(resolve({ ...decidedTitleTie, standings: [{ name: 'Líder', uid: 'u1' }] }).reason,
  'tie-order-invalid', 'desempate cuja classificação mudou não atribui campeão errado');

const teamBase = { phases: [{ kind: 'classification', classification: { structure: 'groups' }, gruposCount: 1 }],
  currentPhaseIndex: 0, competitionTeams: [{ id: 't1', name: 'Time Um' }, { id: 't2', name: 'Time Dois' }],
  teamCompetition: { enabled: true, classificationUnit: 'team', aggregation: 'overall' },
  matches: [
    { id: 'f', bracket: 'group', category: 'Feminino', p1: 'F1', p2: 'F2', p1CompetitionTeamId: 't1', p2CompetitionTeamId: 't2', winner: 'F1' },
    { id: 'm', bracket: 'group', category: 'Masculino', p1: 'M1', p2: 'M2', p1CompetitionTeamId: 't2', p2CompetitionTeamId: 't1', winner: 'M1' },
    { id: 'f2', bracket: 'group', category: 'Feminino', p1: 'F3', p2: 'F4', p1CompetitionTeamId: 't1', p2CompetitionTeamId: 't2', winner: 'F3' }
  ] };
assert.deepEqual(resolve(teamBase).titles.map(x => [x.scope, x.winnerId]), [['overall', 't1']]);
const tiedTeams = { ...teamBase, matches: [], teamCompetition: {
  ...teamBase.teamCompetition, tiebreakers: ['sorteio']
} };
assert.equal(resolve(tiedTeams).reason, 'team-tie-unresolved',
  'nome alfabético do time não concede título quando falta a ordem do sorteio');
assert.deepEqual(resolve({ ...tiedTeams, teamCompetition: {
  ...tiedTeams.teamCompetition, tieDrawOrder: ['t2', 't1']
} }).titles.map(x => x.winnerId), ['t2'],
  'ordem de sorteio registrada pelo organizador define o time campeão');
const categoryTeams = { ...teamBase, teamCompetition: { ...teamBase.teamCompetition, aggregation: 'per_category' } };
assert.deepEqual(resolve(categoryTeams).titles.map(x => [x.scope, x.label, x.winnerId]),
  [['category', 'Feminino', 't1'], ['category', 'Masculino', 't2']]);
const teamGroups = { ...teamBase, phases: [{ kind: 'classification', classification: { structure: 'groups' }, gruposCount: 2 }], competitionTeams: [
  { id: 't1', name: 'Time Um' }, { id: 't2', name: 'Time Dois' },
  { id: 't3', name: 'Time Três' }, { id: 't4', name: 'Time Quatro' }
], groups: [
  { name: 'Praia', matches: [
    { id: 'g1f', category: 'Feminino', p1: 'A / B', p2: 'C / D',
      p1CompetitionTeamId: 't1', p2CompetitionTeamId: 't2', winner: 'A / B' },
    { id: 'g1m', category: 'Masculino', p1: 'E / F', p2: 'G / H',
      p1CompetitionTeamId: 't1', p2CompetitionTeamId: 't2', winner: 'E / F' }
  ] },
  { name: 'Serra', matches: [
    { id: 'g2f', category: 'Feminino', p1: 'I / J', p2: 'K / L',
      p1CompetitionTeamId: 't3', p2CompetitionTeamId: 't4', winner: 'I / J' },
    { id: 'g2f2', category: 'Feminino', p1: 'Q / R', p2: 'S / T',
      p1CompetitionTeamId: 't3', p2CompetitionTeamId: 't4', winner: 'Q / R' },
    { id: 'g2m', category: 'Masculino', p1: 'M / N', p2: 'O / P',
      p1CompetitionTeamId: 't3', p2CompetitionTeamId: 't4', winner: 'O / P' }
  ] }
] };
assert.deepEqual(resolve(teamGroups).titles.map(x => [x.scope, x.label, x.winnerId]),
  [['group', 'Praia', 't1'], ['group', 'Serra', 't3']],
  'times de grupos independentes recebem campeões por grupo, sem campeão geral');
const drawnTeamGroups = { ...teamGroups, teamCompetition: {
  ...teamGroups.teamCompetition, tiebreakers: ['sorteio'],
  tieDrawOrder: ['t2', 't1', 't4', 't3']
}, groups: teamGroups.groups.map(group => ({ ...group, matches: group.matches.map(match => ({
  ...match, winner: null
})) })) };
assert.deepEqual(resolve(drawnTeamGroups).titles.map(x => x.winnerId), ['t2', 't4'],
  'ordem global do sorteio é aplicada separadamente aos times de cada grupo');
const objectTeams = { ...teamGroups, groups: teamGroups.groups.map(g => ({ ...g,
  matches: g.matches.map(m => ({ ...m, team1Obj: { competitionTeamId: m.p1CompetitionTeamId },
    team2Obj: { competitionTeamId: m.p2CompetitionTeamId },
    p1CompetitionTeamId: undefined, p2CompetitionTeamId: undefined })) })) };
assert.deepEqual(resolve(objectTeams).titles.map(x => x.winnerId), ['t1', 't3'],
  'times identificados só pelos objetos das partidas ainda disputam os títulos por grupo');
const unknownTeam = { ...teamGroups, groups: [teamGroups.groups[0], {
  ...teamGroups.groups[1], matches: teamGroups.groups[1].matches.map(m => ({ ...m,
    p1CompetitionTeamId: undefined, team1Obj: undefined }))
}] };
assert.equal(resolve(unknownTeam).reason, 'standings-unavailable',
  'identidade ausente em um grupo impede a publicação parcial de campeões');
assert.equal(realEngine.phaseComplete(teamGroups), true);
assert.deepEqual(resolve(teamGroups, { engine: realEngine }).titles.map(x => [x.scope, x.label, x.winnerId]),
  [['group', 'Praia', 't1'], ['group', 'Serra', 't3']],
  'o resolvedor usa os grupos do motor real, não uma tabela de teste');
assert.equal(resolve({ ...teamGroups, groups: [teamGroups.groups[0]] }).reason,
  'standings-unavailable', 'grupo ausente impede título parcial');
assert.deepEqual(resolve({ ...teamGroups, teamCompetition: {
  ...teamGroups.teamCompetition, aggregation: 'per_category'
} }).titles.map(x => [x.scope, x.label, x.winnerId]), [
  ['group', 'Praia · Feminino', 't1'], ['group', 'Praia · Masculino', 't1'],
  ['group', 'Serra · Feminino', 't3'], ['group', 'Serra · Masculino', 't4']
], 'categoria escolhida pela organização não mistura grupos independentes');
const pairGroups = { ...teamGroups, competitionPairs: [{ id: 'ghost', name: 'AAA / BBB' }],
  teamCompetition: { ...teamGroups.teamCompetition, classificationUnit: 'pair',
    scoring: { win: -1, draw: -1, loss: 0 } } };
assert.equal(resolve(pairGroups).reason, 'team-tie-unresolved',
  'pontuação negativa que empata líderes não atribui título por nome');
assert.equal(teamCore.pairStandings([], pairGroups.groups[0].matches,
  pairGroups.teamCompetition).some(row => row.id === 'ghost'), false,
  'dupla inscrita fora do grupo não entra na tabela local');
const realPairs = { ...teamGroups, competitionPairs: [
  { id: 'a', name: 'A / B' }, { id: 'b', name: 'C / D' },
  { id: 'c', name: 'I / J' }, { id: 'd', name: 'K / L' },
  { id: 'ghost', name: 'AAA / BBB' }
], teamCompetition: { ...teamGroups.teamCompetition, classificationUnit: 'pair' },
groups: teamGroups.groups.map((g, gi) => ({ ...g, matches: [
  { ...g.matches[0], p1PairId: gi ? 'c' : 'a', p2PairId: gi ? 'd' : 'b' }
] })) };
assert.deepEqual(resolve(realPairs).titles.map(x => [x.label, x.winnerId]),
  [['Praia', 'a'], ['Serra', 'c']],
  'duplas reais são pontuadas pelos jogos do próprio grupo e mantêm seus IDs');
const tiedPairs = { ...realPairs, groups: realPairs.groups.map(group => ({ ...group,
  matches: group.matches.map(match => ({ ...match, winner: null })) })) };
assert.equal(resolve(tiedPairs).reason, 'team-tie-unresolved',
  'duplas empatadas não ganham título pela ordem alfabética');
assert.deepEqual(resolve({ ...tiedPairs, teamCompetition: { ...tiedPairs.teamCompetition,
  tiebreakers: ['sorteio'], tieDrawOrder: ['b', 'a', 'd', 'c'] } }).titles.map(x => x.winnerId), ['b', 'd'],
  'a ordem original registrada desempata duplas dentro de cada grupo');
assert.equal(resolve(tiedPairs, { teamCore: { ...teamCore,
  hasUnresolvedTopTie: undefined } }).reason, 'standings-unavailable',
  'sem a verificação de empate, não se concede título por duplas');
console.log('✓ títulos resolvidos por final, linha, grupo, ranking e time/categoria');
