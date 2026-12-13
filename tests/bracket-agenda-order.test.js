const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/views/bracket.js'), 'utf8');
const begin = source.indexOf('function _bracketAgendaCompare(');
const end = source.indexOf('function _bracketToggleEmptySourceRounds(', begin);
assert(begin >= 0 && end > begin, 'funções reais da agenda estão no bracket.js');
const context = {
  window: { _collectAllMatches: t => (t.matches || []).concat(...(t.rounds || []).map(r => r.matches || [])) },
  _matchCardTimestamp: value => Date.parse(value), Intl, Date, Number, String, Set
};
vm.createContext(context);
vm.runInContext(source.slice(begin, end), context);
const utilSource=fs.readFileSync(path.join(root,'js/views/tournaments-utils.js'),'utf8');
vm.runInContext(utilSource.slice(utilSource.indexOf('window._openingPhaseDisplayName = function'),
  utilSource.indexOf('window._buildProgressInner = function')),context);
assert.equal(context.window._openingPhaseDisplayName({phases:[{name:'Rodada de abertura',
  classification:{structure:'groups',partnerRotation:'groups'}}]},0),'Classificatória Rei/Rainha',
  'nome legado é corrigido apenas na leitura');
assert.equal(context.window._openingPhaseDisplayName({phases:[{name:'Rodada de abertura',
  classification:{structure:'round_robin'}}]},0),'Rodada de abertura',
  'outra estrutura conserva o nome salvo');

assert.strictEqual(context._bracketBundleMonarchInGeneral({externalOfficialDraw:{schema:1}},false),false,
  'sorteio externo mantém cada jogo na rodada da hora e quadra agendadas');
assert.strictEqual(context._bracketBundleMonarchInGeneral({},false),true,
  'quarteto normal ainda pode reunir seus jogos na Geral');
assert.strictEqual(context._bracketBundleMonarchInGeneral({},true),false,
  'Próximos jogos continua mostrando confrontos individuais');
assert(source.includes('if (_bracketBundleMonarchInGeneral(tournament, onlyReady))'),
  'a montagem da Geral aplica a decisão testada antes de reunir os grupos');

const entries = [
  { at: 1000, num: 3, court: 'Quadra 4', position: 0 },
  { at: 1000, num: 2, court: 'Quadra 5', position: 1 },
  { at: 1000, num: 1, court: 'Quadra 6', position: 2 }
];
entries.sort(context._bracketAgendaCompare);
assert.deepStrictEqual(entries.map(e => e.num), [1, 2, 3]);
const firstRound=[
  {at:1000,num:1,court:'Quadra 5'},
  {at:1000,num:31,court:'Quadra 1'},
  {at:1000,num:53,court:'Quadra 2'},
  {at:1000,num:2,court:'Quadra 6'},
  {at:1000,num:41,court:'Quadra 4'},
  {at:1000,num:30,court:'Quadra 3'}
];
firstRound.sort(context._bracketCourtAgendaCompare);
assert.deepStrictEqual(firstRound.map(e=>e.court),['Quadra 1','Quadra 2','Quadra 3','Quadra 4','Quadra 5','Quadra 6'],
  'a primeira rodada aparece na ordem das seis quadras mesmo com números PDF embaralhados');
entries[0].court = 'Quadra 9';
entries.sort(context._bracketAgendaCompare);
assert.deepStrictEqual(entries.map(e => e.num), [1, 2, 3], 'redesignar quadra não move o jogo');
assert.deepStrictEqual([
  { at: 1000, num: 0, court: 'Quadra 6' },
  { at: 1000, num: 0, court: 'Quadra 4' }
].sort(context._bracketAgendaCompare).map(e => e.court), ['Quadra 4', 'Quadra 6'], 'legado usa quadra');
const start = Date.parse('2026-10-22T18:00:00-03:00');
const courtGames = [
  { id:'a', scheduledAt:new Date(start).toISOString(), court:'2', scheduledGameNumber:31 },
  { id:'b', scheduledAt:new Date(start).toISOString(), court:'4', scheduledGameNumber:53 },
  { id:'c', scheduledAt:new Date(start+30*60000).toISOString(), court:'2', scheduledGameNumber:2 },
  { id:'d', scheduledAt:new Date(start+30*60000).toISOString(), court:'4', scheduledGameNumber:1 }
];
const courtTournament={courtNames:['2','4'],matches:courtGames};
const visible=[{id:'c',actualAt:start+30*60000,court:'2',num:2}];
const courtRounds=context._bracketCourtRoundOrdinals(courtTournament,visible,'America/Sao_Paulo');
assert.deepStrictEqual([courtRounds.a,courtRounds.b,courtRounds.c,courtRounds.d],[1,1,2,2],
  'a rodada conta a ocupação de cada quadra, sem usar o número original');
assert.strictEqual(courtRounds.c,2,'filtro de categoria não renumera a segunda ocupação');
const mixedCourt=context._bracketCourtRoundOrdinals({matches:[
  {id:'n1',scheduledAt:new Date(start).toISOString(),court:'2',scheduledGameNumber:1},
  {id:'n2',scheduledAt:new Date(start+30*60000).toISOString(),court:'Quadra 2',scheduledGameNumber:2}
]},[],'America/Sao_Paulo');
assert.equal(mixedCourt.n2,2,'quadra numérica e rótulo Quadra N formam uma só sequência');
const seriesMatches = [
  {id:'g1a',scheduledAt:new Date(start).toISOString(),court:'Quadra 1',scheduledGameNumber:1},
  {id:'g1b',scheduledAt:new Date(start+30*60000).toISOString(),court:'Quadra 2',scheduledGameNumber:2},
  {id:'g1c',scheduledAt:new Date(start+60*60000).toISOString(),court:'Quadra 1',scheduledGameNumber:3},
  {id:'g2a',scheduledAt:new Date(start+90*60000).toISOString(),court:'Quadra 1',scheduledGameNumber:4},
  {id:'g2b',scheduledAt:new Date(start+120*60000).toISOString(),court:'Quadra 1',scheduledGameNumber:5},
  {id:'g2c',scheduledAt:new Date(start+150*60000).toISOString(),court:'Quadra 1',scheduledGameNumber:6},
  {id:'free',scheduledAt:new Date(start+45*60000).toISOString(),court:'Quadra 2',scheduledGameNumber:7}
];
const sessions={byId:{g1a:'g1a',g1b:'g1a',g1c:'g1a',g2a:'g2a',g2b:'g2a',g2c:'g2a'},anchors:[
  {id:'g1a',actualAt:start,court:'Quadra 1',num:1},
  {id:'g2a',actualAt:start+90*60000,court:'Quadra 1',num:4}
]};
const seriesRounds=context._bracketCourtRoundOrdinals({matches:seriesMatches},[], 'America/Sao_Paulo',sessions);
assert.deepStrictEqual([seriesRounds.g1a,seriesRounds.g1b,seriesRounds.g1c,seriesRounds.g2a,seriesRounds.g2b,seriesRounds.g2c,seriesRounds.free],
  [1,1,1,2,2,2,1], 'quarteto ocupa uma rodada; jogo remanejado não consome outra quadra');
assert.equal(context._bracketCourtRoundOrdinals({matches:seriesMatches},[], 'America/Sao_Paulo').g2a,3,
  'sem mapa, próximos jogos conserva ordinais individuais');
const sixCourts=[];
const morning=Date.parse('2026-10-22T09:00:00-03:00');
for(let round=0;round<20;round++) for(let court=1;court<=6;court++) {
  if(round===19 && court>2) continue;
  sixCourts.push({id:'r'+round+'c'+court,scheduledAt:new Date(morning+round*30*60000).toISOString(),
    court:'Quadra '+court,scheduledGameNumber:119-round*6-court});
}
const whole=context._bracketCourtRoundOrdinals({matches:sixCourts},[], 'America/Sao_Paulo');
assert.equal(sixCourts.length,116);
assert.deepStrictEqual([whole.r0c1,whole.r0c6,whole.r1c1,whole.r1c6,whole.r19c1,whole.r19c2],
  [1,1,2,2,20,20],'os 116 confrontos ocupam 20 rodadas independentemente dos números impressos');

const quartetPhase={classification:{structure:'groups',partnerRotation:'groups'}};
const groupGames=(group,court,offset)=>[0,1,2].map((n)=>({
  id:'q'+group+'-'+n,isMonarch:true,phaseIndex:0,category:'Categoria A',monarchGroup:group,
  scheduledAt:new Date(morning+offset*60000+n*20*60000).toISOString(),court:'Quadra '+court,
  scheduledGameNumber:group*3+n+1,team1Uids:['u'+group+'a','u'+group+'b'],team2Uids:['u'+group+'c','u'+group+'d']
}));
const quartetMatches=Array.from({length:12},(_,i)=>groupGames(i,i%6+1,i<6?0:90)).flat();
const quartetTournament={phases:[quartetPhase],matches:quartetMatches};
const quartetSessions=context._bracketMonarchSessionsFromAll(quartetTournament,'America/Sao_Paulo');
const quartetRounds=context._bracketCourtRoundOrdinals(quartetTournament,[], 'America/Sao_Paulo',quartetSessions);
assert.equal(quartetSessions.anchors.length,12);
for(let court=0;court<6;court++) {
  for(let game=0;game<3;game++) {
    assert.equal(quartetRounds['q'+court+'-'+game],1,'primeiro quarteto ocupa Rodada 1');
    assert.equal(quartetRounds['q'+(court+6)+'-'+game],2,'segundo quarteto ocupa Rodada 2');
  }
}
assert.equal(context._bracketCourtRoundOrdinals(quartetTournament,[{id:'q6-2',actualAt:morning+130*60000,court:'Quadra 1',num:21}],
  'America/Sao_Paulo',quartetSessions)['q6-2'],2,'filtro não renumera a agenda completa');
assert.equal(context._bracketMonarchSessionsFromAll({...quartetTournament,externalOfficialDraw:{schema:1}},'America/Sao_Paulo').anchors.length,0,
  'sorteio externo conserva os horários individuais');
assert.equal(context._bracketMonarchSessionsFromAll({...quartetTournament,superEight:true},'America/Sao_Paulo').anchors.length,0,
  'Super 8 não forma trinca operacional');
const withoutHour=groupGames(20,1,0);delete withoutHour[0].scheduledAt;
assert.equal(context._bracketMonarchSessionsFromAll({phases:[quartetPhase],matches:withoutHour},'America/Sao_Paulo').anchors.length,0,
  'trinca sem horário fica fora do mapa');
const withoutCourt=groupGames(21,1,0);withoutCourt[0].court='';
assert.equal(context._bracketMonarchSessionsFromAll({phases:[quartetPhase],matches:withoutCourt},'America/Sao_Paulo').anchors.length,0,
  'trinca sem quadra âncora fica fora do mapa');
const movedCourt=groupGames(22,1,0);movedCourt[1].court='Quadra 2';
const movedSessions=context._bracketMonarchSessionsFromAll({phases:[quartetPhase],matches:movedCourt},'America/Sao_Paulo');
assert.equal(movedSessions.byId['q22-1'],'q22-0','jogo remanejado permanece no bloco do quarteto');
assert.equal(context._bracketCourtRoundOrdinals({phases:[quartetPhase],matches:movedCourt},[],
  'America/Sao_Paulo',movedSessions)['q22-1'],1);

const split = require(path.join(root, 'js/views/tournament-split-core.js'));
const matches = Array.from({ length: 96 }, (_, i) => ({
  id: 'm' + (i + 1), scheduledGameNumber: i + 1,
  category: i % 2 ? 'Fem Power' : 'Fem Light',
  scheduledAt: i < 48 ? '2026-10-22T18:00:00-03:00' : '2026-10-23T18:00:00-03:00'
}));
const tournament = { id: 't', _nJogos: 96, matches, rounds: [{ matches: [matches[0]] }] };
const parts = split.dividir(tournament);
const full = split.remontar(parts);
const first = context._bracketAgendaExpected(full, '2026-10-22', '', 'America/Sao_Paulo');
assert.strictEqual(first.count, 48, '48 jogos do primeiro dia, sem duplicar ID em rounds');
assert.strictEqual(first.complete, true);
assert.strictEqual(context._bracketAgendaExpected(full, '2026-10-22', 'Fem Light', 'America/Sao_Paulo').count, 24);
assert.strictEqual(context._bracketAgendaExpected(full, '2026-10-23', '', 'America/Sao_Paulo').count, 48);
const partial = split.remontar(Object.assign({}, parts, { matches: parts.matches.slice(0, 48) }));
partial._nJogos = 96;
assert.strictEqual(context._bracketAgendaExpected(partial, '2026-10-22', '', 'America/Sao_Paulo').complete, false,
  'subcoleção parcial não passa por foto completa');
assert(source.includes('entries.sort(_bracketAgendaCompare)') &&
  source.includes('groups[key].sort(_bracketCourtAgendaCompare)') &&
  !source.includes('waitingEntries.sort(_bracketAgendaCompare)'), 'a fila única e as colunas usam o mesmo comparador');
assert(source.includes('data-scheduled-game-number="${_plannedGameNumber > 0 ? _plannedGameNumber : \'\'}"'),
  'o DOM diferencia o número canônico do contador legado');
console.log('✓ agenda por ocupação da quadra e contagem de torneio dividido');
