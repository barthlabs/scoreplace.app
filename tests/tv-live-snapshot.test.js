const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
let nowMs = Date.now();
class TestDate extends Date { static now() { return nowMs; } }
const parentHandlers = {};
const windowHandlers = {};
function dispatchWindow(name, event) { (windowHandlers[name] || []).slice().forEach(fn => fn(event)); }
const parentIntervals = [];
const parentActiveIntervals = new Set();
const liveButton = { attributes: {}, style: {}, setAttribute(name, value) { this.attributes[name] = value; } };
const window = { _collectAllMatches: t => t.matches, _tourLogoSrc: t => t.logoUrl || t.logoData || t.logo,
  _personAvatarHtml: (uid, name) => '<img class="tv-player-photo" src="photo-' + encodeURIComponent(uid || name) + '" alt="">',
  addEventListener(name, fn) { (windowHandlers[name] ||= []).push(fn); if (!parentHandlers[name]) parentHandlers[name] = fn; },
  removeEventListener(name, fn) { windowHandlers[name] = (windowHandlers[name] || []).filter(item => item !== fn); },
  location: { origin: 'https://scoreplace.app' },
  _tournamentUrl: id => `https://scoreplace.app/#tournaments/${id}`,
  _qrCodeUrl: url => `https://qr.example/?data=${encodeURIComponent(url)}` };
let pickerClick, pickerElement;
const document = { fullscreenElement:null, body:{appendChild(){}}, addEventListener(){}, removeEventListener(){},
  createElement() { return {style:{},innerHTML:'',appendChild(){},remove(){},
    addEventListener(name,fn){if(name==='click') { pickerClick=fn; pickerElement=this; }},removeEventListener(){},
    querySelector(){return {focus(){},textContent:''};},querySelectorAll(){return [];} }; },
  querySelectorAll: selector => selector === '[data-tv-live-button]' ? [liveButton] : [] };
const context = vm.createContext({ window, document, Date:TestDate, Number, String, Array, Set, URL, TextEncoder,
  setTimeout: (fn, ms) => {
    if (ms <= 120) fn();
    return 1;
  },
  clearTimeout() {},
  setInterval: fn => { parentIntervals.push(fn); parentActiveIntervals.add(parentIntervals.length); return parentIntervals.length; },
  clearInterval: id => { parentActiveIntervals.delete(id); } });
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/team-competition.js'), 'utf8'), context);
window.ScoreplaceTeamCompetition = context.ScoreplaceTeamCompetition;
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/match-timing.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/next-match.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/match-day.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/tv-result-visibility.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/tv-layout-core.js'), 'utf8'), context);
const directBracketSource = fs.readFileSync(path.join(root, 'js/views/bracket.js'), 'utf8');
vm.runInContext(directBracketSource.slice(directBracketSource.indexOf('window._directBracketSlotSource = function'),
  directBracketSource.indexOf('// A mesma vaga pendente', directBracketSource.indexOf('window._directBracketSlotSource = function'))), context);
const dashSource = fs.readFileSync(path.join(root, 'js/views/dashboard.js'), 'utf8');
vm.runInContext(dashSource.slice(dashSource.indexOf('window._dashboardNextMatchCompare = function'), dashSource.indexOf('// A tela só solicita o fecho')), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/views/super-eight-core.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/scheduled-elimination-preview.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/group-alternation.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/views/tv-live.js'), 'utf8'), context);
function openNoAr(screen) {
  screen ||= {availLeft:1600,availTop:0,availWidth:1280,availHeight:720};
  screen = { ...screen, left:screen.availLeft, top:screen.availTop,
    width:screen.availWidth, height:screen.availHeight };
  window._tvLiveToggle();
  if (window._testReadyPopup && window._testPopupUrl) {
    const nonce=new URL(window._testPopupUrl).hash.slice(1);
    dispatchWindow('message',{source:window._testReadyPopup,origin:window.location.origin,
      data:{type:'scoreplace-tv-ready',nonce,capability:'picker-v1'}});
    window._testReadyPopup.screenX=screen.left;
    window._testReadyPopup.screenY=screen.top;
    dispatchWindow('message',{source:window._testReadyPopup,origin:window.location.origin,
      data:{type:'scoreplace-tv-selection',nonce,status:'fullscreen',screen:{left:screen.left,top:screen.top,width:screen.width,height:screen.height}}});
  }
}
const tvSource=fs.readFileSync(path.join(root,'js/views/tv-live.js'),'utf8');
const pendingRefereeDraw=new Function(tvSource.slice(tvSource.indexOf('  function pendingRefereeDraw('),
  tvSource.indexOf('  function refereeChoiceBlock('))+'\nreturn pendingRefereeDraw;')();
const onAirTies=new Function(tvSource.slice(tvSource.indexOf('  function refereeChoiceBlock('),
  tvSource.indexOf('  function rankingSections(',tvSource.indexOf('  function onAirTies(')))+
  '\nreturn onAirTies;')();
const onAirChoiceOnly=new Function(tvSource.slice(tvSource.indexOf('  function refereeChoiceBlock('),
  tvSource.indexOf('  function onAirTies('))+'\nreturn onAirChoiceOnly;')();
const tiedRows=(names,played=3)=>names.map((name,index)=>({key:'p'+index,name,wins:1,played,
  gamesWon:10,gamesLost:12}));
assert(onAirTies(tiedRows(['A','B']),{tiebreakers:['vitorias','saldo_games']},null,2).standings.every(row=>row.tieRank==null),
  'empate dentro das vagas de avanço não fica amarelo');
const belowCutoffRows=tiedRows(['A','B','C','D']);
belowCutoffRows[0].wins=3;belowCutoffRows[0].gamesWon=20;
belowCutoffRows[1].wins=2;belowCutoffRows[1].gamesWon=18;
assert(onAirTies(belowCutoffRows,{tiebreakers:['vitorias','saldo_games']},null,2).standings.slice(2).every(row=>row.tieRank==null),
  'empate abaixo das vagas de avanço não fica amarelo');
const boundaryRows=tiedRows(['A','B','C']);boundaryRows[0].wins=2;boundaryRows[0].gamesWon=15;
const boundaryTie=onAirTies(boundaryRows,{tiebreakers:['vitorias','saldo_games']},null,2);
assert.deepEqual(Array.from(boundaryTie.standings,row=>row.tieRank),[null,2,2],
  'só empate que cruza o limite de classificação fica amarelo');
const refereeRows=tiedRows(['A','B','C','D']).map((row,index)=>Object.assign(row,{key:'key-'+index}));
const refereeTie=onAirTies(refereeRows,{tiebreakers:['vitorias','saldo_games']},{
  contenders:['key-1','key-2','key-3'],cutRank:2,tieMode:'referee_draw',status:'pending',reason:'awaiting-referee-draw'},2);
assert.deepEqual(Array.from(refereeTie.standings,row=>row.tieRank),[null,2,2,2],
  'decisão persistida pinta os três empatados que disputam a segunda vaga');
const settledRows=tiedRows(['Luiz','Charles','Rodrigo','Ronaldo']).map((row,index)=>Object.assign(row,{key:'settled-'+index,
  wins:index===0?3:1,gamesWon:index===0?20:10,gamesLost:index===0?2:12}));
const topThreeRows=tiedRows(['Ana','Bia','Cris','Dora']).map((row,index)=>Object.assign(row,{
  key:'top-'+index,wins:index===3?0:2,gamesWon:index===3?0:12,gamesLost:index===3?12:6}));
const topThreeDecision={contenders:['top-0','top-1','top-2'],selectedKeys:['top-2','top-0'],
  selectedKey:'top-2',cutRank:1,qualifierSlots:2,status:'complete',
  reason:'referee-in-person-choice',tieMode:'referee_draw'};
assert.deepEqual(Array.from(onAirTies(topThreeRows,{tiebreakers:['vitorias','saldo_games']},
  topThreeDecision,2).standings,row=>[row.name,row.position,row.inAdvance]),[
  ['Cris',1,true],['Ana',2,true],['Bia',3,false],['Dora',4,undefined]],
  'a TV mostra as duas classificadas na ordem definida pelo árbitro');
assert.deepEqual(Array.from(onAirChoiceOnly(topThreeRows,topThreeDecision,2),row=>[row.name,row.position]),
  [['Cris',1],['Ana',2],['Bia',3],['Dora',undefined]],
  'o recorte de classificação da tela No Ar usa a mesma ordem');
const settledTie=onAirTies(settledRows,{tiebreakers:['vitorias','saldo_games']},{
  contenders:['settled-1','settled-2','settled-3'],qualifiedPlayers:[{name:'Luiz'}],
  selectedKey:'settled-2',cutRank:2,qualifierSlots:1,status:'complete',reason:'referee-in-person-choice',tieMode:'referee_draw'},2);
assert.deepEqual(Array.from(settledTie.standings,row=>[row.name,row.position,row.tieRank]),[
  ['Luiz',1,null],['Rodrigo',2,null],['Charles',3,null],['Ronaldo',3,null]],
  'após confirmar, só o escolhido fica em segundo e os outros dividem o terceiro sem amarelo');
const multiCategoryDecision={status:'complete',reason:'referee-in-person-choice',tieMode:'referee_draw',
  category:'Fem B+/A−',groupName:'Nome interno diferente',poolId:'group-4',contenders:['zilda-1','zilda-2','zilda-3'],
  selectedKey:'zilda-3',cutRank:2,qualifierSlots:1};
const tournamentWithEarlierCategories={phaseTieDecisions:{0:{'group-4:1:3':multiCategoryDecision}}};
const zildaRows=[['Duda','zilda-0',3,20,2],['Carol','zilda-1',1,10,12],
  ['Rebeca','zilda-2',1,10,12],['Zilda','zilda-3',1,10,12]].map(([name,key,wins,gamesWon,gamesLost])=>
    ({name,key,wins,gamesWon,gamesLost,losses:2,played:3}));
assert.equal(pendingRefereeDraw(tournamentWithEarlierCategories,0,'Fem B+/A−',0,'Grupo 1',2,zildaRows),multiCategoryDecision,
  'a TV encontra o desempate pelo trio de identidades mesmo com poolId global e rótulo divergente');
const settledZilda=onAirTies(zildaRows,{tiebreakers:['vitorias','saldo_games']},
  pendingRefereeDraw(tournamentWithEarlierCategories,0,'Fem B+/A−',0,'Grupo 1',2,zildaRows),2);
assert.deepEqual(Array.from(settledZilda.standings,row=>[row.name,row.position,row.inAdvance,row.selectedByDraw]),[
  ['Duda',1,undefined,undefined],['Zilda',2,true,true],['Carol',3,false,false],['Rebeca',3,false,false]],
  'a decisão do grupo de uma categoria posterior move a escolhida para o corte e deixa as outras empatadas abaixo');
const manualZildaRows=zildaRows.map(row=>({...row,key:'manual:'+row.name.toLowerCase().replace(/ /g,'-')}));
const manualZildaDecision={...multiCategoryDecision,contenders:['name:Carol','name:Rebeca','name:Zilda'],selectedKey:'name:Zilda'};
const settledManualZilda=onAirChoiceOnly(manualZildaRows,manualZildaDecision,2);
assert.deepEqual(Array.from(settledManualZilda,(row,index)=>[row.name,row.position||index+1,row.inAdvance,row.selectedByDraw]),[
  ['Duda',1,undefined,undefined],['Zilda',2,true,true],['Carol',3,false,false],['Rebeca',3,false,false]],
  'a TV reconcilia a chave name: do sorteio com a identidade manual atual e coloca Zilda em segundo');
const settledManualZildaOnAir=onAirTies(manualZildaRows,{tiebreakers:['vitorias','saldo_games']},manualZildaDecision,2);
assert.deepEqual(Array.from(settledManualZildaOnAir.standings,row=>[row.name,row.position,row.inAdvance,row.selectedByDraw]),[
  ['Duda',1,undefined,undefined],['Zilda',2,true,true],['Carol',3,false,false],['Rebeca',3,false,false]],
  'a tabela da TV aplica o sorteio salvo com chaves name: às linhas atuais manual:');
assert.equal(settledManualZildaOnAir.ties.length,0,
  'a TV não recria o empate de segundo depois de aplicar a escolha do organizador');
const ambiguousManualRows=manualZildaRows.map(row=>({...row}));
ambiguousManualRows.push({...ambiguousManualRows[3],key:'manual:another-zilda'});
assert.equal(onAirChoiceOnly(ambiguousManualRows,manualZildaDecision,2).some(row=>row.selectedByDraw),false,
  'a TV não aplica o sorteio quando o nome legado aponta para mais de uma atleta');
const monarchGroupName=new Function(tvSource.slice(tvSource.indexOf('  function monarchGroupName('),
  tvSource.indexOf('  function rankingSections(',tvSource.indexOf('  function monarchGroupName(')))+
  '\nreturn monarchGroupName;')();
const quartetTv={phases:[{classification:{structure:'groups',partnerRotation:'groups'}}]};
for(const category of ['Categoria A','Categoria B'])
  assert.equal(monarchGroupName(quartetTv,{isMonarch:true,phaseIndex:0,category,monarchGroup:0,scheduledGroupLabel:'C2'}),
    'Grupo 1','cada categoria reinicia a numeração visual do quarteto');
assert.equal(monarchGroupName(quartetTv,{isMonarch:true,phaseIndex:0,category:'Categoria A',monarchGroup:2,scheduledGroupLabel:'C2'}),
  'Grupo 3','código técnico não vira nome da TV');
assert.equal(monarchGroupName({...quartetTv,superEight:true},{isMonarch:true,phaseIndex:0,monarchGroup:2,scheduledGroupLabel:'C2'}),
  'C2','Super 8 conserva o rótulo agendado');
window._isNeonTournament = tournament => tournament.id === 'tour_1790628592058_c342a1e8f5068424887f1702a1633a44';

const teams = ['VORTEX', 'BLAST', 'ECLIPSE', 'VENOM', 'PANIC', 'PHANTOM', 'VOLT', 'BLACKOUT']
  .map((name, i) => ({ id: `t${i}`, name, hue: i * 42 }));
const match = (id, court, a, b, extra = {}) => ({ id, _gameNum: id, court, category: 'Fem Light', scheduledAt: '2026-10-22T18:00:00Z',
  p1: `${a} 1 / Parceira`, p2: `${b} 1 / Parceira`, p1CompetitionTeamId: teams.find(t => t.name === a).id,
  p2CompetitionTeamId: teams.find(t => t.name === b).id, ...extra });
const t = { id: 'neon-test', name: 'NEON NIGHTMARE', logo: 'logo.png', courtNames: [4, 5, 6, 7, 8, 9].map(n => `Quadra ${n}`),
  competitionTeams: teams, teamCompetition: { enabled: true, aggregation: 'overall', classificationUnit: 'team', ranking: 'games_diff' },
  matches: [
    match(1, 'Quadra 4', 'VORTEX', 'BLAST', { courtCalledAt: '2026-10-22T21:00:00Z' }),
    match(2, 'Quadra 5', 'ECLIPSE', 'VENOM', { courtCalledAt: '2026-10-22T21:02:00Z', startedAt: '2026-10-22T21:03:00Z', scoreP1: 4, scoreP2: 3 }),
    match(3, 'Quadra 6', 'PANIC', 'PHANTOM', { scheduledAt: '2026-10-22T21:00:00Z' }),
    match(4, 'Quadra 4', 'VORTEX', 'VENOM', { winner: 'p1', scoreP1: 6, scoreP2: 3, resultAt: '2026-10-22T20:00:00Z' }),
    match(5, 'Quadra 5', 'BLAST', 'PANIC', { winner: 'p2', scoreP1: 2, scoreP2: 6, resultAt: '2026-10-22T20:30:00Z' }),
    match(6, 'Quadra 6', 'VOLT', 'BLACKOUT', { winner: 'p1', sets: [{ gamesP1: 7, gamesP2: 5 }], resultAt: '2026-10-22T20:20:00Z' }),
    match(7, 'Quadra 7', 'PHANTOM', 'VORTEX', { winner: 'p2', scoreP1: 1, scoreP2: 6, resultAt: '2026-10-22T19:00:00Z' })
  ] };
const snapshot = window._tvLiveBuildSnapshot(t, Date.parse('2026-10-22T21:02:10Z'));
assert.doesNotMatch(window._tvLiveBodyHtml(snapshot),/Aguardando chamada/,
  'quadras vazias da TV padrão não mostram aviso de espera');
const quartetGames = [1,2,3].map((number) => ({id:'quartet-'+number,_gameNum:number,
  scheduledGameNumber:number,category:'Fem B',phaseIndex:0,round:1,monarchGroup:0,
  isMonarch:true,groupName:'Grupo 1',team1:['Atleta 1','Atleta 2'],team2:['Atleta 3','Atleta 4'],
  court:'Quadra 1',...(number===1?{courtCalledAt:'2026-10-22T21:00:00Z'}:{})}));
const quartet = {key:'quartet',name:'Grupo 1',matches:quartetGames,
  roster:{players:['Atleta 1','Atleta 2','Atleta 3','Atleta 4'],matches:quartetGames}};
const priorQuartetGroup = window._bracketOperationsGroup;
const priorQuartetStandings = window._computeMonarchStandings;
window._bracketOperationsGroup = (_t,game) => quartetGames.some(item=>item.id===game.id)?quartet:null;
window._computeMonarchStandings = () => quartet.roster.players.map((name,index)=>({name,key:String(index),
  wins:0,losses:0,played:0,gamesWon:0,gamesLost:0}));
const quartetBoard = window._tvLiveBuildSnapshot({...t,id:'quartet-tv',teamCompetition:{enabled:false},
  courtNames:['Quadra 1','Quadra 2'],matches:quartetGames,
  phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
    rotationCategoryRules:[{category:'Fem B',groupFormation:{mode:'size',value:4},rounds:3}]}},
    {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]},
  Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
assert.equal(quartetBoard.groupQuartetOnAir,true,'quarteto em quadra seleciona painel de grupos');
assert.equal(quartetBoard.moveerRows.length,1,'o centro contém somente o grupo chamado');
assert.equal(quartetBoard.moveerRows[0].standings.length,4,'a tabela contém as quatro pessoas do grupo');
assert.doesNotMatch(window._tvLiveBodyHtml(quartetBoard),/tv-moveer-standing-brand|data-tv-brand="standing"/,
  'o painel de quarteto não mostra patrocinadores');
assert.doesNotMatch(window._tvLiveBodyHtml(quartetBoard),/tv-moveer-idle-court[\s\S]*?tv-moveer-brand/,
  'quadra livre do quarteto não recebe arte de patrocinador');
const emptyQuartetCourt=window._tvLiveBodyHtml(quartetBoard).match(/<article class="tv-court empty[^>]*data-tv-court="Quadra 2"[^>]*>([\s\S]*?)<\/article>/);
assert(emptyQuartetCourt,'quadra 2 vazia permanece no painel');
assert.match(emptyQuartetCourt[1],/^<div class="tv-court-top"><h2>Quadra 2<\/h2><\/div>$/,
  'quadra livre usa só o mesmo cabeçalho do jogo ativo');
assert.doesNotMatch(window._tvLiveBodyHtml(quartetBoard),/Aguardando chamada/,
  'TV não adiciona texto de espera nas quadras livres');
const hiddenCourtBoard=JSON.parse(JSON.stringify(quartetBoard));
hiddenCourtBoard.tvLayout.card.court=false;
const hiddenEmptyCourt=window._tvLiveBodyHtml(hiddenCourtBoard).match(/<article class="tv-court empty[^>]*data-tv-court="Quadra 2"[^>]*>([\s\S]*?)<\/article>/);
assert(hiddenEmptyCourt,'a quadra vazia continua presente quando o título está oculto');
assert.equal(hiddenEmptyCourt[1],'','a opção de ocultar quadra deixa o cartão vazio sem texto');
const countBoard = window._tvLiveBuildSnapshot({...t,id:'quartet-tv-count',teamCompetition:{enabled:false},
  courtNames:['Quadra 1','Quadra 2'],matches:quartetGames,maxParticipantsByCategory:{'Fem B':4},
  phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
    rotationCategoryRules:[{category:'Fem B',groupFormation:{mode:'count',value:1},rounds:3}]}},
    {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]},
  Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
assert.equal(countBoard.moveerRows.length,1,'formação por quantidade de grupos também mostra quarteto ativo');
const priorQuartetCutoff=window._phaseClassifiedCount;
window._phaseClassifiedCount=()=>2;
const sixGroups=Array.from({length:6},(_,index)=>{
  const category='Categoria '+(index+1),court='Quadra '+(index+1);
  const games=Array.from({length:3},(_,game)=>({id:'six-'+index+'-'+game,_gameNum:index+1+game*6,
    scheduledGameNumber:index+1+game*6,category,phaseIndex:0,round:1,monarchGroup:0,
    isMonarch:true,groupName:'Grupo 1',court,scheduledAt:'2026-10-22T21:00:00Z',
    team1:['Pessoa 1','Pessoa 2'],team2:['Pessoa 3','Pessoa 4'],
    ...(game===0?{courtCalledAt:'2026-10-22T21:00:00Z'}:{})}));
  return {key:'six-'+index,name:'Grupo 1',roster:{players:['Pessoa 1','Pessoa 2','Pessoa 3','Pessoa 4']},matches:games};
});
window._bracketOperationsGroup=(_t,game)=>sixGroups.find(group=>group.matches.some(item=>item.id===game.id))||null;
window._computeMonarchStandings=group=>group.players.map((name,index)=>({name:name+' '+index,key:String(index),
  wins:0,losses:0,played:0,gamesWon:0,gamesLost:0}));
const sixTournament={...t,id:'six-quartet-tv',teamCompetition:{enabled:false},
  courtNames:Array.from({length:6},(_,index)=>'Quadra '+(index+1)),
  matches:sixGroups.flatMap(group=>group.matches),
  officialGroupNamesByCategory:Object.fromEntries(sixGroups.map((group,index)=>['Categoria '+(index+1),['Grupo 1']])),
  phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
    rotationCategoryRules:sixGroups.map((group,index)=>({category:'Categoria '+(index+1),
      groupFormation:{mode:'size',value:4},rounds:3}))}},
    {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]};
const sixBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
assert.equal(sixBoard.groupVariant,true,'seis quartetos ativam o desenho de três colunas');
assert.equal(sixBoard.moveerRows.length,6,'a coluna central mostra os seis grupos em quadra');
assert(sixBoard.moveerRows.every(group=>group.standings.length===4 && group.cutoff===2 && group.rounds===3),
  'cada tabela tem quatro atletas, duas vagas e três jogos');
const fourFemGroups=Array.from({length:4},(_,groupIndex)=>({key:'four-fem-'+groupIndex,
  name:'Grupo '+(groupIndex+1),roster:{players:['Atleta A','Atleta B','Atleta C','Atleta D']},
  matches:Array.from({length:3},(_,gameIndex)=>({id:'four-fem-'+groupIndex+'-'+gameIndex,
    category:'Fem B+/A−',phaseIndex:0,round:1,monarchGroup:groupIndex,isMonarch:true,
    groupName:'Grupo '+(groupIndex+1),team1:['Atleta A','Atleta B'],team2:['Atleta C','Atleta D'],
    ...(groupIndex===0?{winner:'p1',resultAt:'2026-10-22T20:00:00Z'}:{scheduledAt:'2026-10-22T22:30:00Z'})}))}));
const priorFourFemGroup=window._bracketOperationsGroup;
window._bracketOperationsGroup=(_t,game)=>fourFemGroups.find(group=>group.matches.some(item=>item.id===game.id))||null;
const fourFemBoard=window._tvLiveBuildSnapshot({...sixTournament,id:'four-fem-persistence',
  courtNames:['Quadra 1','Quadra 2'],combinedCategories:['Fem B+/A−'],
  matches:fourFemGroups.flatMap(group=>group.matches),
  phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
    rotationCategoryRules:[{category:'Fem B+/A−',groupFormation:{mode:'size',value:4},rounds:3}]}},
    {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]},
  Date.parse('2026-10-22T22:10:01Z'),{moveerOnAir:true});
assert.deepEqual(Array.from(fourFemBoard.moveerRows,row=>row.label),['Grupo 1','Grupo 2','Grupo 3','Grupo 4'],
  'grupo 1 concluído há mais de uma hora não some nem desloca os grupos 2–4 ainda não iniciados');
assert.equal(fourFemBoard.moveerRows[0].visible,true,'o grupo concluído continua visível durante o dia');
assert.equal(fourFemBoard.moveerAllFinished,false,'a categoria continua em andamento enquanto há grupos pendentes');
const testModeMatches=fourFemGroups.flatMap(group=>group.matches)
  .map(game=>({...game,scheduledAt:game.monarchGroup===0 && /-2$/.test(game.id)
    ? '2026-10-24T14:00:00Z' : '2026-10-23T14:00:00Z',
    ...(game.monarchGroup===0 && /-(?:0|1)$/.test(game.id)?{courtCalledAt:'2026-10-22T15:00:00Z'}:{})}));
const testModeGroups=fourFemGroups.map(group=>({...group,matches:testModeMatches.filter(game=>game.monarchGroup===Number(group.key.slice(-1)))}));
const testModeTournament={...sixTournament,id:'four-fem-test-mode',testModeEnabled:true,
  tvLayout:window.ScoreplaceTvLayout.groupVariantPreset(),
  scheduleWindow:{...sixTournament.scheduleWindow,days:[{day:'2026-10-23'}]},
  combinedCategories:['Fem B+/A−'],matches:testModeMatches,
  phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
    rotationCategoryRules:[{category:'Fem B+/A−',groupFormation:{mode:'size',value:4},rounds:3}]}},
    {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]};
const priorTestGroup=window._bracketOperationsGroup;
window._bracketOperationsGroup=(_t,game)=>testModeGroups.find(group=>group.matches.some(item=>item.id===game.id))||null;
const simulatedBoard=window._tvLiveBuildSnapshot(testModeTournament,Date.parse('2026-10-22T15:30:00Z'),{moveerOnAir:true});
assert.deepEqual(Array.from(simulatedBoard.moveerRows,row=>row.label),['Grupo 1','Grupo 2','Grupo 3','Grupo 4'],
  'chamadas feitas hoje no modo TESTE não removem nem renumeram o Grupo 1 do dia simulado de amanhã');
const realBoard=window._tvLiveBuildSnapshot({...testModeTournament,testModeEnabled:false},
  Date.parse('2026-10-22T15:30:00Z'),{moveerOnAir:true});
assert.deepEqual(Array.from(realBoard.moveerRows,row=>row.label),['Grupo 1'],
  'fora do modo TESTE, a classificação continua seguindo o dia real da chamada');
window._bracketOperationsGroup=priorTestGroup;
window._bracketOperationsGroup=priorFourFemGroup;
const waveOriginalGroup = window._bracketOperationsGroup;
const waveNames = ['Fem Alfa','Masc Alfa','Fem Beta','Masc Beta'];
function categoryWave(times, options={}) {
  const names=options.names || waveNames;
  const groups=names.map((category,index)=>({key:'wave-'+index,name:'Grupo 1',
    roster:{players:['Pessoa 1','Pessoa 2','Pessoa 3','Pessoa 4']},
    matches:Array.from({length:3},(_,game)=>({id:'wave-'+index+'-'+game,category,phaseIndex:0,
      monarchGroup:0,isMonarch:true,groupName:'Grupo 1',scheduledAt:times[index],
      team1:['Pessoa 1','Pessoa 2'],team2:['Pessoa 3','Pessoa 4']}))}));
  window._bracketOperationsGroup=(_t,game)=>groups.find(group=>group.matches.some(item=>item.id===game.id))||null;
  const tournament={...sixTournament,id:'wave-tv',combinedCategories:names.slice(),
    gameDuration:options.gameDuration || 30,
    phases:[{kind:'classification',gameDuration:options.phaseDuration,
      scoring:options.scoring,classification:{structure:'groups',partnerRotation:'groups',
        rotationCategoryRules:names.map(category=>({category,groupFormation:{mode:'size',value:4},rounds:3}))}},
      {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}],
    matches:groups.flatMap(group=>group.matches)};
  return {groups,tournament,snapshot:window._tvLiveBuildSnapshot(tournament,Date.parse('2026-10-22T16:00:00Z'))};
}
const simultaneous=categoryWave(Array(4).fill('2026-10-22T15:00:00Z'));
assert.deepEqual(Array.from(simultaneous.snapshot.moveerRows,row=>row.category),
  waveNames, 'categorias simultâneas preservam a ordem em que foram configuradas');
const sequence=categoryWave(['2026-10-22T12:00:00Z','2026-10-22T13:00:00Z',
  '2026-10-22T14:00:00Z','2026-10-22T15:00:00Z']);
assert.deepEqual(Array.from(sequence.snapshot.moveerRows,row=>row.category),waveNames,
  'categorias intercaladas em faixas distintas preservam a sequência oficial');
const boundary=categoryWave(['2026-10-22T14:00:00Z','2026-10-22T14:30:00Z',
  '2026-10-22T15:00:00Z','2026-10-22T15:30:00Z']);
assert.deepEqual(Array.from(boundary.snapshot.moveerRows,row=>row.category),waveNames,
  'contato exato entre fim e início não significa simultaneidade');
const chain=categoryWave(['2026-10-22T14:00:00Z','2026-10-22T14:20:00Z',
  '2026-10-22T14:40:00Z','2026-10-22T15:00:00Z']);
assert.deepEqual(Array.from(chain.snapshot.moveerRows,row=>row.category),
  waveNames, 'categorias pendentes seguem a ordem dos horários previstos');
const separated=categoryWave(['2026-10-22T14:00:00Z','2026-10-22T16:00:00Z',
  '2026-10-22T14:00:00Z','2026-10-22T17:00:00Z']);
assert.deepEqual(Array.from(separated.snapshot.moveerRows,row=>row.category),
  ['Fem Alfa','Fem Beta','Masc Alfa','Masc Beta'],
  'categorias previstas para o mesmo horário preservam sua ordem configurada');
const mixed=categoryWave(Array(4).fill('2026-10-22T15:00:00Z'),
  {names:['Fem Alfa','Misto','Masc Alfa','Fem Beta']});
assert.deepEqual(Array.from(mixed.snapshot.moveerRows,row=>row.category),
  ['Fem Alfa','Misto','Masc Alfa','Fem Beta'], 'categorias de gêneros diferentes não são reagrupadas');
const noTime=categoryWave(['2026-10-22T15:00:00Z',null,'2026-10-22T15:00:00Z','2026-10-22T15:00:00Z']);
noTime.groups[1].matches.forEach(game=>{game.requiredDay='2026-10-22';});
assert.deepEqual(Array.from(window._tvLiveBuildSnapshot(noTime.tournament,Date.parse('2026-10-22T16:00:00Z')).moveerRows,row=>row.category),
  ['Fem Alfa','Fem Beta','Masc Beta','Masc Alfa'], 'categoria sem horário fica depois das categorias agendadas');
const phaseDuration=categoryWave(['2026-10-22T14:00:00Z','2026-10-22T14:45:00Z',
  '2026-10-22T14:50:00Z','2026-10-22T14:55:00Z'],{gameDuration:20,phaseDuration:60});
assert.deepEqual(Array.from(phaseDuration.snapshot.moveerRows,row=>row.category),
  waveNames, 'duração da fase prevalece sobre duração global');
const priorExpectedSets=window._setsEsperadosDe;
window._setsEsperadosDe=n=>n===2?2.5:1;
const multiSet=categoryWave(['2026-10-22T14:00:00Z','2026-10-22T14:45:00Z',
  '2026-10-22T14:50:00Z','2026-10-22T14:55:00Z'],{scoring:{setsToWin:2}});
assert.deepEqual(Array.from(multiSet.snapshot.moveerRows,row=>row.category),
  waveNames, 'duração considera os sets previstos pela fase');
if(priorExpectedSets===undefined)delete window._setsEsperadosDe;else window._setsEsperadosDe=priorExpectedSets;
const moreGroups=categoryWave(Array(4).fill('2026-10-22T15:00:00Z'));
for(const index of [10,2]) {
  const group={key:'lexical-'+(10-index),name:'Grupo '+(index+1),roster:moreGroups.groups[0].roster,
    matches:moreGroups.groups[0].matches.map((game,position)=>({...game,id:'numeric-'+index+'-'+position,
      monarchGroup:index,groupName:'Grupo '+(index+1)}))};
  moreGroups.groups.push(group);moreGroups.tournament.matches.push(...group.matches);
}
const moreOrder=window._tvLiveBuildSnapshot(moreGroups.tournament,Date.parse('2026-10-22T16:00:00Z'));
assert.deepEqual(Array.from(moreOrder.moveerRows.filter(row=>row.category==='Fem Alfa'),row=>row.label),
  ['Grupo 1','Grupo 3','Grupo 11'], 'grupos da categoria ficam juntos em ordem numérica oficial');
const entered=categoryWave(Array(4).fill('2026-10-22T15:00:00Z'));
entered.groups[2].matches.forEach(game=>{game.courtCalledAt='2026-10-22T14:00:00Z';});
entered.groups[0].matches.forEach(game=>{game.courtCalledAt='2026-10-22T14:10:00Z';});
entered.groups[3].matches.forEach(game=>{game.courtCalledAt='2026-10-22T14:20:00Z';});
assert.deepEqual(Array.from(window._tvLiveBuildSnapshot(entered.tournament,Date.parse('2026-10-22T16:00:00Z')).moveerRows,row=>row.category),
  ['Fem Beta','Fem Alfa','Masc Beta','Masc Alfa'], 'categorias já chamadas seguem a ordem real de entrada; as demais ficam depois');
const advancedCall=categoryWave(['2026-10-22T15:00:00Z','2026-10-22T15:00:00Z',
  '2026-10-23T15:00:00Z','2026-10-22T15:00:00Z']);
advancedCall.groups[2].matches[0].court='Quadra 3';
advancedCall.groups[2].matches[0].courtCalledAt='2026-10-22T14:00:00Z';
assert.deepEqual(Array.from(window._tvLiveBuildSnapshot(advancedCall.tournament,Date.parse('2026-10-22T16:00:00Z')).moveerRows,row=>row.category),
  ['Fem Beta','Fem Alfa','Masc Alfa','Masc Beta'],
  'chamada antecipada usa o dia real tanto para manter o grupo visível quanto para ordenar a categoria pela entrada');
window._bracketOperationsGroup=waveOriginalGroup;
const sixHtml=window._tvLiveBodyHtml(sixBoard);
assert.equal((sixHtml.match(/class="tv-fast8-standing"/g)||[]).length,6,'o HTML contém seis tabelas');
assert.doesNotMatch(sixHtml,/tv-moveer-standing-brand|data-tv-brand="standing"|tv-moveer-idle-court[\s\S]*?tv-moveer-brand/,
  'quartetos não exibem patrocinadores');
sixGroups.forEach(group=>delete group.matches[0].courtCalledAt);
const morningBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T12:00:00Z'));
assert(morningBoard.moveerRows.every(row=>row.visible),'todas as rodadas pendentes do dia ficam disponíveis para rolagem');
assert.equal((window._tvLiveBodyHtml(morningBoard).match(/class="tv-fast8-standing"/g)||[]).length,6);
const beforeWindow=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T20:29:59Z'));
assert(beforeWindow.moveerRows.every(row=>row.visible),'grupo pendente do dia não depende da janela de meia hora');
const windowStart=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T20:30:00Z'));
assert(windowStart.moveerRows.every(row=>row.visible),'30 minutos antes os grupos previstos entram juntos');
const originalFirstTimes=sixGroups[0].matches.map(game=>game.scheduledAt);
sixGroups[0].matches.forEach(game=>{game.scheduledAt='2026-10-22T10:00:00Z';});
const realOverdue=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:02:10Z'));
assert.equal(realOverdue.moveerRows.find(row=>row.category==='Categoria 1').visible,true,
  'sem modo teste, grupo pendente atrasado do dia real permanece na TV');
sixGroups[0].matches.forEach((game,index)=>{game.scheduledAt=originalFirstTimes[index];});
const beforeCallBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T20:59:00Z'));
assert.equal(beforeCallBoard.groupVariant,true,'sem layout salvo a TV escolhe o mesmo painel de grupos do editor');
assert.equal(beforeCallBoard.moveerRows.length,6,'as seis classificações aparecem antes da primeira chamada');
assert(beforeCallBoard.moveerRows.every(group=>group.completedRound===0),'antes da chamada os três jogos estão pendentes');
sixGroups.forEach(group=>group.matches[0].courtCalledAt='2026-10-22T21:00:00Z');
sixGroups[0].matches[0].resultAt='2026-10-22T21:09:00Z';
sixGroups[0].matches[0].winner='p1';
const betweenBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:10:00Z'),{moveerOnAir:true});
assert.equal(betweenBoard.moveerRows.length,6,'a classificação não desaparece entre jogos da trinca');
assert.equal(betweenBoard.moveerRows.find(row=>row.category==='Categoria 1').completedRound,1,'o progresso segue os jogos canônicos concluídos');
sixGroups[0].matches[1].court='Quadra 2';
const changedCourtBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:10:00Z'),{moveerOnAir:true});
assert.equal(changedCourtBoard.moveerRows.length,6,'remanejar a próxima quadra não remove o grupo do dia');
sixGroups[0].matches[1].court='Quadra 1';
sixGroups[0].matches.forEach(game=>{game.resultAt='2026-10-22T21:09:00Z';game.winner='p1';});
const nextGroup={key:'six-next',name:'Grupo 2',roster:{players:['Pessoa 1','Pessoa 2','Pessoa 3','Pessoa 4']},
  matches:Array.from({length:3},(_,index)=>({id:'six-next-'+index,_gameNum:37+index,scheduledGameNumber:37+index,
    category:'Categoria 1',phaseIndex:0,round:1,monarchGroup:1,isMonarch:true,groupName:'Grupo 2',
    scheduledCourt:'Quadra 1',scheduledAt:'2026-10-22T22:00:00Z',
    team1:['Pessoa 1','Pessoa 2'],team2:['Pessoa 3','Pessoa 4']}))};
sixGroups.push(nextGroup);
sixTournament.matches.push(...nextGroup.matches);
const nextWaveBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:10:00Z'),{moveerOnAir:true});
assert.equal(nextWaveBoard.moveerRows.length,7,'grupo encerrado permanece ao lado do grupo seguinte do mesmo dia');
assert(nextWaveBoard.moveerRows.some(row=>row.label==='Grupo 2'),'a tabela nova usa o nome oficial do grupo');
assert.match(window._tvLiveBodyHtml(nextWaveBoard),/Grupo 2<\/h3>/,
  'próximo grupo do mesmo dia entra na rolagem antes da sua rodada');
const nextTimes=nextGroup.matches.map(game=>game.scheduledAt);
nextGroup.matches.forEach(game=>{delete game.scheduledAt;});
assert(!window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:10:00Z')).moveerRows.some(row=>
  row.category==='Categoria 1'&&row.label==='Grupo 2'), 'grupo sem nenhum dia agendado fica fora');
nextGroup.matches[0].requiredDay='2026-10-22';
assert(window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:10:00Z')).moveerRows.some(row=>
  row.category==='Categoria 1'&&row.label==='Grupo 2'&&row.visible), 'um jogo com dia definido inclui o grupo');
delete nextGroup.matches[0].requiredDay;
nextGroup.matches.forEach((game,index)=>{game.scheduledAt=nextTimes[index];});
const extraGroups=Array.from({length:7},(_,index)=>({
  key:'extra-'+index,name:'Grupo '+(index+3),roster:{players:['Pessoa A','Pessoa B','Pessoa C','Pessoa D']},
  matches:Array.from({length:3},(_,game)=>({id:'extra-'+index+'-'+game,_gameNum:40+index*3+game,
    category:'Categoria 1',phaseIndex:0,round:1,monarchGroup:index+2,isMonarch:true,
    groupName:'Grupo '+(index+3),court:'Quadra 1',scheduledAt:index===6?'2026-10-23T21:00:00Z':'2026-10-22T22:00:00Z',
    team1:['Pessoa A','Pessoa B'],team2:['Pessoa C','Pessoa D']}))}));
extraGroups[0].matches.forEach((game,index)=>{game.round=index+1;});
sixGroups.push(...extraGroups);
sixTournament.matches.push(...extraGroups.flatMap(group=>group.matches));
const crowdedBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(crowdedBoard.moveerRows.length,13,'todos os 13 quartetos do dia permanecem na fonte da TV');
const crowdedGroupSource=window._bracketOperationsGroup;
window._bracketOperationsGroup=(_t,game)=>{
  const group=sixGroups.find(item=>item.matches.some(match=>match.id===game.id));
  return group && {...group,matches:group.matches.map(match=>_t.matches.find(item=>item.id===match.id)).filter(Boolean)};
};
const crowdedCompleted=window._tvLiveBuildSnapshot({...sixTournament,id:'crowded-groups-completed',
  matches:sixTournament.matches.filter(game=>String(game.scheduledAt||'').startsWith('2026-10-22'))
    .map(game=>({...game,winner:'p1',resultAt:'2026-10-22T22:00:00Z'}))},
  Date.parse('2026-10-22T22:10:00Z'),{moveerOnAir:true});
window._bracketOperationsGroup=crowdedGroupSource;
assert.equal(crowdedCompleted.moveerRows.filter(row=>row.visible).length,13,
  'treze grupos concluídos no mesmo dia permanecem visíveis, sem limite de seis');
assert.equal((window._tvLiveBodyHtml(crowdedCompleted).match(/class="tv-fast8-standing"/g)||[]).length,13,
  'o painel desenha mais de seis grupos concluídos dentro da área rolável');
const queueTournament={...sixTournament,matches:sixTournament.matches.map(game=>{
  const copy={...game};
  if (/^six-[0-5]-0$/.test(String(copy.id))) delete copy.courtCalledAt;
  if (/^six-0-/.test(String(copy.id))) { delete copy.resultAt; delete copy.winner; }
  return copy;
})};
const calledQueueBoard=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(calledQueueBoard.nextGames.length,7,
  'grupos já chamados ou encerrados não ocupam vagas entre os próximos jogos');
assert(calledQueueBoard.nextGames.every(game=>!/^six-[0-5]-/.test(String(game.source?.id))),
  'nenhum dos três jogos dos seis quartetos já chamados é anunciado de novo');
assert.equal(calledQueueBoard.nextGames[0]?.number,37,
  'a próxima chamada começa no primeiro jogo do próximo grupo, não no jogo 2 da quadra');
window._bracketOperationsSelect=()=>({next:sixTournament.matches.find(game=>game.id==='six-1-1'),
  queue:[],active:[],pending:[],waitingForTie:false});
const emptyOperationalQueue=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(emptyOperationalQueue.nextGames[0]?.number,37,
  'fila operacional vazia com jogo 2 chamado ainda anuncia o primeiro grupo pendente');
delete window._bracketOperationsSelect;
const originalQueueGroup = window._bracketOperationsGroup;
window._bracketOperationsGroup=(_t,game)=>{
  const original=sixGroups.find(group=>group.matches.some(item=>item.id===game.id));
  return original && {...original,matches:original.matches.map(item=>
    _t.matches.find(candidate=>candidate.id===item.id)||item)};
};
const queueBoard=window._tvLiveBuildSnapshot(queueTournament,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(queueBoard.nextGames.length,12,'seis quadras anunciam doze grupos pendentes, não doze partidas');
assert(queueBoard.nextGames.every(game=>game.series?.length===3),
  'cada chamada de quarteto mostra seus três jogos dentro de uma única vaga da fila');
assert(new Set(queueBoard.nextGames.map(game=>game.category)).size>1,
  'a janela de doze chamadas atravessa as categorias do dia');
const priorQuartetOccupancy=window.ScoreplaceCourtOccupancy;
vm.runInContext(fs.readFileSync(path.join(root,'js/domain/court-occupancy.js'),'utf8'),context);
const officialQuartet={...queueTournament,externalOfficialDraw:{schema:2},
  matches:queueTournament.matches.filter(game=>!/^extra-[2-6]-/.test(String(game.id)))
    .map(game=>game.id==='extra-0-0'
    ? {...game,court:'Quadra 2',scheduledCourt:'Quadra 2'}
    : game.id==='extra-1-0' ? {...game,court:'Quadra 1',scheduledCourt:'Quadra 1'} : game)};
const officialQuartetBoard=window._tvLiveBuildSnapshot(officialQuartet,
  Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
const firstOfficialIndex=officialQuartetBoard.nextGames.findIndex(game=>game.number===40);
const secondOfficialIndex=officialQuartetBoard.nextGames.findIndex(game=>game.number===43);
assert(firstOfficialIndex>=0 && secondOfficialIndex>=0 && secondOfficialIndex<firstOfficialIndex,
  'com horário igual, a ordem oficial das quadras prevalece sobre o número do jogo na TV: '+
  officialQuartetBoard.nextGames.map(game=>game.number).join(','));
if(priorQuartetOccupancy===undefined)delete window.ScoreplaceCourtOccupancy;
else window.ScoreplaceCourtOccupancy=priorQuartetOccupancy;
const eliminationQueue={...queueTournament,
  scheduleWindow:{interleavedPlan:{}},
  matches:queueTournament.matches.filter(game=>!/^extra-[45]-/.test(String(game.id))).concat({
    id:'preview-elimination',scheduledGameNumber:90,category:'Categoria 1',phaseIndex:1,round:1,
    p1:'Vencedor do Grupo 1',p2:'Vencedor do Grupo 2',scheduledAt:'2026-10-22T23:00:00Z'
  })};
const eliminationBoard=window._tvLiveBuildSnapshot(eliminationQueue,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(eliminationBoard.nextGames.length,12,'a eliminatória preenche a décima segunda vaga após onze grupos');
assert.equal(eliminationBoard.nextGames.at(-1).number,90);
assert.match(eliminationBoard.nextGames.at(-1).a,/Vencedor do Grupo 1/);
assert.equal(eliminationBoard.nextGames.at(-1).blocked,true,'vaga futura não vira confronto chamável sem atletas definidos');
const earlyElimination={...queueTournament,scheduleWindow:{interleavedPlan:{}},
  matches:queueTournament.matches.concat({...eliminationQueue.matches.at(-1),_gameNum:19,
    scheduledGameNumber:19,scheduledAt:'2026-10-22T21:00:00Z'})};
window._bracketOperationsSelect=()=>({next:earlyElimination.matches.at(-1),
  queue:[earlyElimination.matches.at(-1)],active:[],pending:[],waitingForTie:false});
const earlyBoard=window._tvLiveBuildSnapshot(earlyElimination,Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(earlyBoard.nextGame?.number,1,'prévia operacional da semifinal não substitui a próxima sessão pendente');
assert.equal(earlyBoard.nextGames[0]?.number,1,'semifinal projetada não ultrapassa o próximo quarteto classificatório');
assert.equal(earlyBoard.nextGames.length,12,'a janela tem duas posições por quadra');
assert(!earlyBoard.nextGames.some(game=>game.number===19),'semifinal antes da hora fica fora da janela de doze');
const earlyHtml=window._tvLiveBodyHtml(earlyBoard);
assert.match(earlyHtml,/tv-upcoming-pinned[^]*?tv-upcoming-first[^]*?JOGO 1/,
  'o destaque dourado acompanha o próximo grupo, não a semifinal');
delete window._bracketOperationsSelect;
const nearBoard=window._tvLiveBuildSnapshot({...eliminationQueue,
  matches:eliminationQueue.matches.map(game=>game.id==='preview-elimination'?{...game,_gameNum:19,
    scheduledGameNumber:19,scheduledAt:'2026-10-22T21:00:00Z'}:game)},
  Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(nearBoard.nextGames.at(-1)?.number,19,'semifinal aparece quando entra na janela de doze posições');
assert.equal(nearBoard.nextGames.at(-1)?.blocked,true,'prévia de semifinal não vira chamada');
const completedClassification={...eliminationQueue,matches:eliminationQueue.matches.map(game=>
  Number(game.phaseIndex||0)===0?{...game,winner:'p1',resultAt:'2026-10-22T21:30:00Z'}:
    {...game,p1:'Dupla A',p2:'Dupla B'})};
window._bracketOperationsSelect=()=>({next:completedClassification.matches.at(-1),
  queue:[completedClassification.matches.at(-1)],active:[],pending:[],waitingForTie:false});
const eliminationReadyBoard=window._tvLiveBuildSnapshot(completedClassification,
  Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(eliminationReadyBoard.nextGame?.number,90,'sem grupos pendentes, a semifinal definida continua sendo a próxima chamada');
assert.equal(eliminationReadyBoard.nextGames[0]?.number,90,'a semifinal definida ocupa a primeira posição da TV');
const blockedQuartets={...earlyElimination,matches:earlyElimination.matches.map(game=>
  Number(game.phaseIndex||0)>0?{...game,p1:'Dupla A',p2:'Dupla B'}:game)};
const priorConflict=window.ScoreplaceNextMatch.conflictsWithActive;
window.ScoreplaceNextMatch.conflictsWithActive=game=>Number(game.phaseIndex||0)===0;
window._bracketOperationsSelect=()=>({next:blockedQuartets.matches.at(-1),
  queue:[blockedQuartets.matches.at(-1)],active:[],pending:[],waitingForTie:false});
const blockedQuartetsBoard=window._tvLiveBuildSnapshot(blockedQuartets,
  Date.parse('2026-10-22T21:45:00Z'),{moveerOnAir:true});
assert.equal(blockedQuartetsBoard.nextGames[0]?.number,19,
  'sem quarteto chamável, a semifinal definida continua destacada mesmo com outros grupos previstos');
window.ScoreplaceNextMatch.conflictsWithActive=priorConflict;
delete window._bracketOperationsSelect;
window._bracketOperationsGroup=originalQueueGroup;
assert(!crowdedBoard.moveerRows.some(row=>row.label==='Grupo 9'),'grupo de outro dia não entra');
assert(!window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z')).moveerRows.some(row=>
  row.category==='Categoria 1'&&row.label==='Grupo 9'), 'torneio real também exclui grupo de outro dia');
const crowdedHtml=window._tvLiveBodyHtml(crowdedBoard);
assert.equal((crowdedHtml.match(/class="tv-fast8-standing"/g)||[]).length,13,'a tela mantém todos os grupos visíveis em ordem fixa');
assert.equal((crowdedHtml.match(/class="tv-standing-category-title"/g)||[]).length,6,
  'categoria aparece uma vez no box que contém seus grupos');
assert.equal(crowdedBoard.moveerRows.filter(row=>row.visible).length,13,
  'fonte mantém os treze grupos visíveis para rolagem contínua');
assert.equal(JSON.stringify(crowdedBoard.moveerRows.filter(row=>row.visible).map(row=>row.category+' / '+row.label)),
  JSON.stringify([...crowdedBoard.moveerRows.filter(row=>row.visible)].sort((a,b)=>
    Number(a.category.replace('Categoria ',''))-Number(b.category.replace('Categoria ','')) ||
    Number(a.label.replace('Grupo ',''))-Number(b.label.replace('Grupo ','')))
    .map(row=>row.category+' / '+row.label)),
  'categoria e número oficial mantêm a posição independentemente do estado');
const afterHour=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T22:10:01Z'));
assert.equal(JSON.stringify(afterHour.moveerRows.filter(row=>row.visible).map(row=>row.category+' / '+row.label)),
  JSON.stringify(crowdedBoard.moveerRows.filter(row=>row.visible).map(row=>row.category+' / '+row.label)),
  'grupos concluídos permanecem na lista durante todo o dia, sem deslocar os seguintes');
assert.equal(afterHour.moveerRows.find(row=>row.category==='Categoria 1'&&row.label==='Grupo 1').visible,true,
  'classificação encerrada há mais de uma hora permanece no dia');
const onHour=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T22:09:00Z'));
assert.equal(onHour.moveerRows.find(row=>row.category==='Categoria 1'&&row.label==='Grupo 1').visible,true,
  'classificação encerrada segue visível independentemente da hora');
const simulatedDay=window._tvLiveBuildSnapshot({...sixTournament,testModeEnabled:true,
  scheduleWindow:{days:[{day:'2026-10-22',startTime:'09:00',endTime:'22:00'}]}},
  Date.parse('2026-12-14T21:45:00Z'));
assert.equal(simulatedDay.operationalDay,'2026-10-22','modo teste usa o primeiro dia configurado');
assert.equal(simulatedDay.moveerRows.find(row=>row.label==='Grupo 2').visible,true,
  'modo teste projeta a hora local atual no primeiro dia do torneio');
assert.equal(simulatedDay.moveerRows.find(row=>row.category==='Categoria 1'&&row.label==='Grupo 1').visible,true,
  'modo teste mantém a visibilidade ligada ao dia operacional, não à idade do resultado');
const nextDay=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-23T21:00:00Z'));
assert(nextDay.moveerRows.every(row=>row.days.includes('2026-10-23')||!row.visible),
  'o segundo dia não mostra classificações do primeiro');
delete sixGroups[0].matches[1].resultAt;
const undatedFinish=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T23:00:00Z'));
assert.equal(undatedFinish.moveerRows.find(row=>row.category==='Categoria 1'&&row.label==='Grupo 1').visible,true,
  'resultado concluído sem timestamp não faz a classificação sumir no mesmo dia');
sixGroups[0].matches[1].resultAt='2026-10-22T21:09:00Z';
nextGroup.matches.forEach(game=>{delete game.scheduledAt;game.requiredDay='2026-10-22';});
const unscheduled=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z'));
assert.equal(unscheduled.moveerRows.find(row=>row.label==='Grupo 2').visible,true,
  'grupo com dia mas sem horário entra como pendente do dia');
nextGroup.matches[0].courtCalledAt='2026-10-22T21:45:00Z';
const calledWithoutTime=window._tvLiveBuildSnapshot(sixTournament,Date.parse('2026-10-22T21:45:00Z'));
assert.equal(calledWithoutTime.moveerRows.find(row=>row.label==='Grupo 2').visible,true,
  'grupo sem horário aparece depois de chamado no dia');
delete nextGroup.matches[0].courtCalledAt;
assert.match(crowdedHtml,/--tv-standing-rows:7/,'treze grupos permanecem em sete fileiras para rolagem');
assert.match(crowdedHtml,/tv-quartet-variant/,'a densidade é exclusiva do Rei/Rainha');
if(process.env.SP_TV_CAPTURE_QUARTET) fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET,
  window._tvLivePreviewDocument(crowdedBoard));
if (process.env.SP_TV_CAPTURE_SERIES) {
  const series = [1,2,3].map(number => ({ number, status:number===1?'active':'pending',
    a:'Alessandra Feltrini Massa / Camila Rodrigues',
    b:'Fernanda Albuquerque / Mariana Carradore', scoreA:'0', scoreB:'0' }));
  fs.writeFileSync(process.env.SP_TV_CAPTURE_SERIES, window._tvLivePreviewDocument({
    ...crowdedBoard, courts:[{ name:'Quadra 1', number:1, a:series[0].a, b:series[0].b,
      category:'Fem B+ A', phase:'Classificatória', series,
      timerStart:Date.parse('2026-10-22T21:45:00Z'), ta:{color:'#60a5fa',name:''}, tb:{color:'#f59e0b',name:''}, scoreA:'0',scoreB:'0' },...crowdedBoard.courts.slice(1)]
  }));
}
for (const [count, variable] of [1,3,4,8].map(count=>[count,`SP_TV_CAPTURE_QUARTET_${count}`])) {
  if (process.env[variable]) fs.writeFileSync(process.env[variable],
    window._tvLivePreviewDocument({...crowdedBoard,moveerRows:crowdedBoard.moveerRows.filter(row=>row.visible).slice(0,count)}));
}
if (process.env.SP_TV_CAPTURE_QUARTET_13) fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET_13,
  window._tvLivePreviewDocument({...crowdedBoard,moveerRows:crowdedBoard.moveerRows.filter(row=>row.visible)
    .map(row=>({...row,started:true,finished:false}))}));
if (process.env.SP_TV_CAPTURE_QUARTET_16) {
  const protectedRows=crowdedBoard.moveerRows.filter(row=>row.visible).map(row=>({...row,started:true,finished:false}));
  const fourCategories=[...new Set(protectedRows.map(row=>row.category))].slice(0,4);
  const sixteenRows=fourCategories.flatMap(category=>{
    const rows=protectedRows.filter(row=>row.category===category).slice(0,4);
    return Array.from({length:4},(_,index)=>rows[index] || {...rows[0],label:'Grupo '+(index+1)});
  });
  fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET_16,
    window._tvLivePreviewDocument({...crowdedBoard,moveerRows:sixteenRows}));
  if (process.env.SP_TV_CAPTURE_QUARTET_15) fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET_15,
    window._tvLivePreviewDocument({...crowdedBoard,moveerRows:sixteenRows.slice(0,15)}));
  if (process.env.SP_TV_CAPTURE_QUARTET_17) fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET_17,
    window._tvLivePreviewDocument({...crowdedBoard,moveerRows:[...sixteenRows,
      {...sixteenRows[0],category:'Categoria Extra',label:'Grupo 1'}]}));
}
window._phaseClassifiedCount=priorQuartetCutoff;
window._bracketOperationsGroup=priorQuartetGroup;
window._computeMonarchStandings=priorQuartetStandings;
const officialTv = window._tvLiveBuildSnapshot({ ...t, teamCompetition:{ enabled:false },
  matches:[
    match(77, 'Quadra 4', 'VORTEX', 'BLAST', { category:'Fem A', officialGameNumber:1,
      officialGroupLabel:'G1', courtCalledAt:'2026-10-22T21:00:00Z' }),
    match(78, 'Quadra 5', 'ECLIPSE', 'VENOM', { category:'Masc A', officialGameNumber:2,
      officialGroupLabel:'G1', courtCalledAt:'2026-10-22T21:00:00Z' })
  ] }, Date.parse('2026-10-22T21:02:10Z'));
assert.equal(officialTv.courts[0].number, 77, 'o identificador global continua na TV');
assert.equal(officialTv.courts[0].officialNumber, 1, 'o número oficial é separado');
assert.equal(officialTv.courts[1].officialNumber, 2, 'o número cronológico não se repete entre categorias');
assert.match(window._tvLiveBodyHtml(officialTv), /JOGO 1[\s\S]*Fem A[\s\S]*JOGO 2[\s\S]*Masc A/,
  'a TV apresenta o número cronológico e a categoria');
const officialChoices = window._tvLiveBuildSnapshot({ ...t, teamCompetition:{ enabled:false }, matches:[
  match('official-fem-c-g1-030', 'Quadra 1', 'VORTEX', 'BLAST',
    {category:'Fem C', officialGameNumber:53, officialGroupLabel:'G1'}),
  match('other-category-030', 'Quadra 2', 'ECLIPSE', 'VENOM',
    {category:'Fem B', officialGameNumber:53, scheduledGroupLabel:'G2'}),
  match('third-place', 'Quadra 3', 'PANIC', 'PHANTOM',
    {category:'Fem A', officialGameNumber:119, isThirdPlace:true})
] }, Date.parse('2026-10-22T21:02:10Z')).matchChoices;
assert.equal(officialChoices[0].label,'JOGO 53 · Fem C · G1',
  'o número original é independente do ID técnico');
assert.equal(officialChoices[1].label,'JOGO 53 · Fem B · G2',
  'categoria e grupo distinguem números repetidos');
assert.equal(officialChoices[2].label,'JOGO 119 · Fem A · 3º lugar',
  'final sem grupo mantém o sufixo de colocação');
const priorOccupancy=window.ScoreplaceCourtOccupancy;
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/court-occupancy.js'), 'utf8'), context);
const officialQueue=window._tvLiveBuildSnapshot({...t,teamCompetition:{enabled:false},
  externalOfficialDraw:{schema:2},matches:[
    match(53,'Quadra 5','VORTEX','BLAST',{_gameNum:1,scheduledGameNumber:2,
      officialGameNumber:53,scheduledAt:'2026-12-06T12:00:00Z'}),
    match(31,'Quadra 4','ECLIPSE','VENOM',{_gameNum:30,scheduledGameNumber:1,
      officialGameNumber:31,scheduledAt:'2026-12-06T12:00:00Z'})
  ]},Date.parse('2026-12-06T11:59:00Z'));
assert.equal(officialQueue.nextGame.officialNumber,31,
  'a TV anuncia primeiro a reserva oficial, mesmo se o número técnico anterior diverge');
const savedIdMap=window._idMapGet;
const presentNames=Object.fromEntries(['ECLIPSE 1','VENOM 1','Parceira'].map(name=>[name,true]));
window._idMapGet=(_t,checkedIn,person)=>checkedIn[String(typeof person==='string'?person:person.name)];
const presenceQueue={...t,teamCompetition:{enabled:false},externalOfficialDraw:{schema:2},
  checkedIn:presentNames,matches:[
    match(31,'Quadra 1','VORTEX','BLAST',{scheduledGameNumber:1,officialGameNumber:31,
      scheduledAt:'2026-12-06T12:00:00Z'}),
    match(30,'Quadra 2','ECLIPSE','VENOM',{scheduledGameNumber:2,officialGameNumber:30,
      scheduledAt:'2026-12-06T12:00:00Z'})
  ]};
assert.equal(window._tvLiveBuildSnapshot(presenceQueue,Date.parse('2026-12-06T11:59:00Z')).nextGame.officialNumber,31,
  'fallback da TV conserva a primeira quadra, mesmo com presença completa só na segunda');
delete window.ScoreplaceCourtOccupancy;
const withoutOccupancy=window._tvLiveBuildSnapshot(presenceQueue,Date.parse('2026-12-06T11:59:00Z'));
assert.equal(withoutOccupancy.nextGame,null,'sem ocupação a TV não recomenda confronto externo');
assert.equal(withoutOccupancy.nextGames.length,0,'sem ocupação a lista da TV não sugere partidas externas');
if(priorOccupancy===undefined)delete window.ScoreplaceCourtOccupancy;else window.ScoreplaceCourtOccupancy=priorOccupancy;
if(savedIdMap===undefined)delete window._idMapGet;else window._idMapGet=savedIdMap;
assert.equal(snapshot.matchChoices[0].label,'JOGO 1 · Fem Light',
  'torneios sem número oficial conservam o rótulo anterior');
window._categoryFinalPlacements = () => [{ category:'Fem Light', lineLabel:'Ouro', entries:[
  { pos:5, name:'JOGADORA DEFINIDA', stats:{wins:4,losses:2,gamesWon:26,gamesLost:18} },
  { pos:5, name:'PARCEIRA DEFINIDA', stats:{wins:3,losses:2,gamesWon:23,gamesLost:17} },
  { pos:6, name:'OUTRA DEFINIDA', stats:{wins:2,losses:3,gamesWon:12,gamesLost:17} }
], displayEntries:[
  { pos:5, name:'JOGADORA DEFINIDA / PARCEIRA DEFINIDA', isPair:true, stats:{wins:4,losses:2,gamesWon:26,gamesLost:18} },
  { pos:6, name:'OUTRA DEFINIDA', stats:{wins:2,losses:3,gamesWon:12,gamesLost:17} }
] }];
const withPlacements = window._tvLiveBuildSnapshot(t, Date.parse('2026-10-22T21:02:10Z'));
const scrollHtml = window._tvLiveBodyHtml(withPlacements);
assert(scrollHtml.indexOf('tv-final-standings') > scrollHtml.lastIndexOf('class="tv-result '),
  'classificação final entra após o último placar no mesmo scroll');
assert.match(scrollHtml, /CLASSIFICAÇÃO FINAL · POSIÇÕES DEFINIDAS[\s\S]*5º[\s\S]*JOGADORA DEFINIDA/,
  'bloco mostra as colocações definitivas disponíveis');
assert.match(scrollHtml, /Fem Light · Ouro/,
  'a classificação final da TV identifica a linha Ouro/Prata');
assert.match(scrollHtml, /class="tv-final-row"><b>5º<\/b><span>JOGADORA DEFINIDA \/ PARCEIRA DEFINIDA<\/span><span>4<\/span><span>2<\/span><span>\+8<\/span><span>59%<\/span>/,
  'a dupla fixa ocupa uma posição e uma linha na TV');
assert.doesNotMatch(scrollHtml, /class="tv-final-row"><b>5º<\/b><span>PARCEIRA DEFINIDA<\/span>/,
  'a parceira não recebe uma segunda linha na mesma posição');
assert.match(scrollHtml, /<span>Dupla \/ Atleta<\/span>/,
  'o cabeçalho identifica as duplas fixas e quem ficou individualmente na classificatória');
assert.match(scrollHtml, /<span>V<\/span><span>D<\/span><span>Saldo<\/span><span>%<\/span>/,
  'a classificação final repete os critérios da tabela de grupos');
assert.match(scrollHtml, /<span>4<\/span><span>2<\/span><span>\+8<\/span><span>59%<\/span>/,
  'vitórias, derrotas, saldo e percentual vêm dos mesmos games do grupo');
const customScrollHtml = window._tvLiveBodyHtml({ ...withPlacements, tvLayout:window.ScoreplaceTvLayout.defaults() });
assert(customScrollHtml.indexOf('tv-final-standings') > customScrollHtml.lastIndexOf('class="tv-result '),
  'o layout configurável usa o mesmo bloco após os placares');
window._categoryFinalPlacements = () => [{ category:'Fem Light', entries:[
  { pos:3, name:'JOGADORA DEFINIDA' }
] }];
assert.match(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot(t, Date.parse('2026-10-22T21:02:10Z'))),
  /3º[\s\S]*JOGADORA DEFINIDA/, 'bloco acompanha a nova classificação a cada atualização');
delete window._categoryFinalPlacements;
const roundLogo = window._tvLiveBuildSnapshot({ ...t, logoShape:'circle', logoRadius:50 },
  Date.parse('2026-10-22T21:02:10Z'));
assert.equal(roundLogo.logoRadius,'50%','a TV recebe o formato circular cadastrado');
assert.match(window._tvLiveBodyHtml(roundLogo), /class="tv-theme tv-logo-circle" style="--tv-logo-radius:50%/,
  'o cabeçalho da TV usa a máscara circular');
assert.equal(window._tvLiveIsComplete({ ...t, _nJogos: 8 }), false, 'NO AR recusa fotografia com um jogo faltando');
assert.equal(window._tvLiveIsComplete({ ...t, _nJogos: 7 }), true, 'NO AR aceita os sete IDs canônicos completos');
const multiPhaseConfig = { enabled:true, aggregation:'per_category', classificationUnit:'pair' };
const plannedLaterPhase = { enabled:true, aggregation:'overall', classificationUnit:'team',
  schedule:{ enabled:true, modeChosen:true, mode:'structured' } };
const unrelatedMultiPhase = window._tvLiveBuildSnapshot({ ...t, id:'other-tournament',
  teamCompetition:multiPhaseConfig, phases:[{ teamCompetition:multiPhaseConfig }, { teamCompetition:plannedLaterPhase }] });
assert.equal(unrelatedMultiPhase.rankings[0].title, 'Fem Light',
  'torneio multifase comum preserva o escopo por categoria já usado na TV');
const futureOnly = window._tvLiveBuildSnapshot({ ...t, id:'future-only', teamCompetition:null,
  phases:[{ teamCompetition:{ enabled:false } }, { teamCompetition:plannedLaterPhase }] });
assert.equal(futureOnly.rankings.length, 0,
  'regra de time de uma fase futura não cria tabela de times na fase atual');
const neonMultiPhase = window._tvLiveBuildSnapshot({ ...t,
  id:'tour_1790628592058_c342a1e8f5068424887f1702a1633a44',
  name:'NEON NIGHTMARE – THE TOURNAMENT',
  teamCompetition:multiPhaseConfig, phases:[{ teamCompetition:multiPhaseConfig }, { teamCompetition:plannedLaterPhase }] });
assert.equal(neonMultiPhase.rankings[0].title, 'Times',
  'Neon usa a configuração planejada e a classificação geral por time');
assert.equal(snapshot.courts.length, 6);
assert.equal(snapshot.courts[0].number, 1);
assert.equal(snapshot.courts[0].scoreA, '0', 'a chamada mostra o mesmo placar inicial da chave');
assert.equal(snapshot.courts[0].timerStart, Date.parse('2026-10-22T21:00:00Z'));
assert.equal(snapshot.courts[0].latest, false, 'borda dourada fica só na transição mais recente');
assert.equal(snapshot.courts[1].timerStart, Date.parse('2026-10-22T21:02:00Z'));
assert.equal(snapshot.courts[1].latest, true, 'jogo chamado por último é destacado antes de outra transição');
assert.equal(snapshot.courts[1].scoreA, '4');
assert.equal(snapshot.courts[2].number, undefined, 'jogo só agendado não ocupa TV');
window._matchWinnerSide = match => match.winner === 'p1' ? 1 : match.winner === 'p2' ? 2 : 0;
const monarchTv = { ...t, id: 'monarch-tv', courtNames: ['Quadra 1'], teamCompetition: { enabled: false }, matches: [
  match(31, 'Quadra 1', 'VORTEX', 'BLAST', { isMonarch:true, monarchGroup:0, round:1, phaseIndex:0,
    groupName:'Grupo A1', startedAt:'2026-10-22T20:10:28Z', resultAt:'2026-10-22T20:15:00Z', winner:'p1', scoreP1:6, scoreP2:3 }),
  match(32, 'Quadra 1', 'VORTEX', 'VENOM', { isMonarch:true, monarchGroup:0, round:1, phaseIndex:0,
    courtCalledAt:'2026-10-22T21:00:00Z', scoreP1:4, scoreP2:2 }),
  match(33, 'Quadra 1', 'BLAST', 'VENOM', { isMonarch:true, monarchGroup:0, round:1, phaseIndex:0 })
] };
const monarchSnapshot = window._tvLiveBuildSnapshot(monarchTv, Date.parse('2026-10-22T21:03:00Z'));
const assignedSnapshot = window._tvLiveBuildSnapshot({...monarchTv,matches:monarchTv.matches.map(m=>({...m,scheduledGroupLabel:'B1'}))}, Date.parse('2026-10-22T21:03:00Z'));
assert.equal(assignedSnapshot.courts[0].phase,'Classificatória · B1');
assert.equal(assignedSnapshot.results[0].groupName,'Grupo B1');
assert.equal(monarchSnapshot.courts[0].phase, 'Classificatória · Grupo A1', 'quadra da TV identifica o grupo');
assert.equal(monarchSnapshot.results[0].seriesPosition, '1 de 3');
assert.equal(monarchSnapshot.results[0].groupName, 'Grupo A1');
assert.equal(monarchSnapshot.results[0].stage, 'Classificatória');
assert.equal(monarchSnapshot.results[0].duration, '00:04:32');
const estimatedMonarch = window._tvLiveBuildSnapshot({ ...monarchTv,
  matches:monarchTv.matches.map((game, index) => index === 0 ? { ...game, estimatedDurationMs:25 * 60000 } : game)
}, Date.parse('2026-10-22T21:03:00Z'));
assert.equal(estimatedMonarch.results[0].duration, '≈00:25:00',
  'o resultado mostra a duração rateada da série antiga, não os segundos do lançamento tardio');
assert.deepEqual(monarchSnapshot.courts[0].series.map(game => game.status), ['done', 'active', 'waiting'],
  'TV conserva os três jogos do quarteto na quadra');
assert.equal(monarchSnapshot.courts[0].series[0].scoreA, '6', 'resultado concluído aparece na série');
assert.equal(monarchSnapshot.courts[0].series[0].winnerSide, 1, 'o lado vencedor acompanha o resultado concluído');
assert.equal(monarchSnapshot.courts[0].series[1].scoreA, '4', 'placar atual aparece na série');
assert.equal(monarchSnapshot.courts[0].series[2].scoreA, '', 'jogo ainda não iniciado não inventa placar');
assert.deepEqual(monarchSnapshot.courts[0].series.map(game => !!game.latestUpdate), [false,true,false],
  'borda da última atualização fica no jogo chamado, não na quadra inteira');
const monarchHtml = window._tvLiveBodyHtml(monarchSnapshot);
assert.match(monarchHtml, /\d\d:15 · JOGO 31 \(1 de 3\) · Fem Light · Classificatória · Grupo A1 \(00:04:32\)/,
  'resultado da série mostra horário, posição, categoria, grupo e duração na mesma linha');
const quartetCourtHtml = window._tvLiveBodyHtml({...monarchSnapshot,groupQuartetOnAir:true});
const activeCourtHtml = quartetCourtHtml.match(/<article class="tv-court tv-court-active[\s\S]*?<\/article>/)?.[0] || '';
assert.match(activeCourtHtml, /JOGO 32/, 'a quadra mostra o jogo ativo do quarteto');
assert.doesNotMatch(activeCourtHtml, /JOGO 31|JOGO 33|tv-series-game/,
  'a quadra não empilha o jogo encerrado nem o jogo seguinte');
assert.deepEqual(window._tvLiveBuildSnapshot({ ...monarchTv, matches:monarchTv.matches.map((m, i) =>
  i === 0 ? { ...m, resultAt:'2026-10-22T21:02:00Z' } : m) }, Date.parse('2026-10-22T21:03:00Z'))
  .courts[0].series.map(game => !!game.latestUpdate), [true,false,false],
  'um placar mais recente transfere a borda para a linha do resultado');
assert.match(activeCourtHtml, /VORTEX/);
assert.match(activeCourtHtml, /VENOM/);
function quartetVisibleCourt(matches) {
  const state=window._tvLiveBuildSnapshot({...monarchTv,matches},Date.parse('2026-10-22T21:03:00Z'));
  const html=window._tvLiveBodyHtml({...state,groupQuartetOnAir:true});
  return html.match(/<article class="tv-court tv-court-active[\s\S]*?<\/article>/)?.[0] || '';
}
const firstCalled={...monarchTv.matches[0],resultAt:null,winner:null,courtCalledAt:'2026-10-22T21:00:00Z'};
const secondWaiting={...monarchTv.matches[1],courtCalledAt:null};
assert.match(quartetVisibleCourt([firstCalled,secondWaiting,monarchTv.matches[2]]),/JOGO 31/,
  'antes do primeiro encerramento a quadra mostra só o jogo 1');
const thirdCalled={...monarchTv.matches[2],courtCalledAt:'2026-10-22T21:02:00Z'};
const secondDone={...monarchTv.matches[1],resultAt:'2026-10-22T21:01:00Z',winner:'p1'};
const thirdHtml=quartetVisibleCourt([monarchTv.matches[0],secondDone,thirdCalled]);
assert.match(thirdHtml,/JOGO 33/,'após o segundo encerramento a quadra mostra o jogo 3');
assert.doesNotMatch(thirdHtml,/JOGO 31|JOGO 32/,'o jogo 3 substitui os anteriores no cartão');
assert.equal(snapshot.nextGame.number, 3, 'jogo agendado e ainda não chamado aparece como próximo');
window._bracketOperationsSelect = () => null;
assert.equal(window._tvLiveBuildSnapshot(t).nextGame.number, 3,
  'TV preserva seleção anterior se a faixa operacional ainda não estiver completa');
window._bracketOperationsSelect = () => ({ next: t.matches[4] });
assert.equal(window._tvLiveBuildSnapshot(t).nextGame.number, 5,
  'TV respeita a seleção compartilhada quando o adiamento está disponível');
delete window._bracketOperationsSelect;
const queue = { ...t, matches: [
  match(30, 'Quadra 4', 'VORTEX', 'BLAST', { scheduledAt:'2026-10-22T18:00:00Z', courtCalledAt:'2026-10-22T18:01:00Z' }),
  match(29, 'Quadra 5', 'ECLIPSE', 'VENOM', { scheduledAt:'2026-10-22T18:00:00Z', winner:'p1' }),
  match(28, 'Quadra 6', 'PANIC', 'PHANTOM', { scheduledAt:'2026-10-22T18:00:00Z', p2:'TBD' }),
  match(20, 'Quadra 7', 'VOLT', 'BLACKOUT', { scheduledAt:'2026-10-23T18:00:00Z' }),
  match(21, 'Quadra 8', 'VORTEX', 'ECLIPSE', { scheduledAt:'2026-10-23T18:00:00Z' })
] };
assert.equal(window._tvLiveBuildSnapshot(queue).nextGame.number, 20,
  'após retomar o segundo dia, exclui jogo chamado, finalizado e adversário indefinido; desempata por número');
const emptyQueue = { ...queue, matches: queue.matches.slice(0, 3) };
assert.equal(window._tvLiveBuildSnapshot(emptyQueue).nextGame, null, 'sem jogo elegível após recarregar não inventa confronto');
{
  const {G,scenario,D,w,F}=require('./universal-phase-grid.test');
  const projected=scenario(['Categoria B','Categoria C'],[16,32],[8,8],[7,7],[4,2]);
  const proposal=G.suggestProjected(projected,D,w);
  assert.equal(proposal.plan.totalGames,92);
  projected.id='planned-elimination-tv';projected.courtNames=Array.from({length:6},(_,i)=>'Quadra '+(i+1));
  projected.phases=F.compileToPhases(projected.fmt2,{sport:projected.sport,categories:projected.combinedCategories}).phases;
  projected.currentPhaseIndex=0;
  projected.scheduleWindow={days:D,interleavedPlan:proposal.plan};
  projected.matches=Array.from({length:84},(_,i)=>({id:'group-'+(i+1),phaseIndex:0,
    scheduledGameNumber:i+1,category:i<28?'Categoria B':'Categoria C',
    p1:'Dupla A '+i,p2:'Dupla B '+i,scheduledAt:'2026-12-01T18:00:00Z',
    ...(i<78?{winner:'p1',scoreP1:7,scoreP2:0,resultAt:'2026-12-01T09:00:00Z'}:{})}));
  window.ScoreplacePhaseGridPlan={...G,describeProjectedTiles:(t,tiles)=>G.describeProjectedTiles(t,tiles,w)};
  try {
    const preview=window._tvLiveBuildSnapshot(projected);
    assert.deepEqual(Array.from(preview.nextGames,g=>g.number),[79,80,81,82,83,84,29,30,31,32,89,90],
      'seis quadras mostram no máximo doze próximos jogos, incluindo as eliminatórias');
    assert.equal(preview.nextGames[6].stage,'Semifinal');
    assert.equal(preview.nextGames[6].a,'Vencedor do Grupo B1');
    assert.equal(preview.nextGames[6].b,'3º/4º do Grupo B2');
    assert.equal(preview.nextGames.at(-1).number,90,
      'as finais ficam fora da faixa enquanto ainda há classificatórios à frente');
    assert.equal(preview.nextGames[6].blocked,true);
    assert.match(window._tvLiveBodyHtml(preview),/JOGO 29[\s\S]*Vencedor do Grupo B1/);
    const moveerPreview=window._tvLiveBuildSnapshot({...projected,
      id:'tour_1795032904592_b767e74d477070775d1086045c6bfe12'});
    assert.deepEqual(Array.from(moveerPreview.nextGames,game=>game.number),[79,80,81,82,83,84,29,30,31,32,89,90],
      'MOVEER conserva a sequência operacional de doze e não antecipa finais fora da janela');
    const twelveLeft={...projected,matches:projected.matches.map((m,i)=>i>=72&&i<78
      ? (({winner,scoreP1,scoreP2,resultAt,...pending})=>pending)(m) : m)};
    const twelveSnapshot=window._tvLiveBuildSnapshot(twelveLeft);
    assert.equal(twelveSnapshot.nextGames.length,12);
    assert(twelveSnapshot.nextGames.every(g=>Number(g.number)<=84),
      'com doze chamadas classificatórias restantes, nenhuma eliminatória entra no No ar');
    const elevenLeft={...twelveLeft,matches:twelveLeft.matches.map((m,i)=>i===72
      ? {...m,winner:'p1',scoreP1:7,scoreP2:0,resultAt:'2026-12-01T09:00:00Z'} : m)};
    const elevenSnapshot=window._tvLiveBuildSnapshot(elevenLeft);
    assert.equal(elevenSnapshot.nextGames.length,12);
    assert.equal(elevenSnapshot.nextGames.at(-1).number,29,
      'com onze chamadas restantes, a primeira semifinal preenche só a décima segunda vaga');
    const classesDone={...projected,matches:projected.matches.map(m=>m.winner?m:{...m,winner:'p1',scoreP1:7,scoreP2:0,resultAt:'2026-12-01T09:00:00Z'})};
    const finalsSnapshot=window._tvLiveBuildSnapshot(classesDone);
    assert.equal(finalsSnapshot.nextGames.at(-1).stage,'Final');
    assert.match(finalsSnapshot.nextGames.at(-1).a,/Vencedor do jogo \d+/);
    window._phasesEngine={prevPhaseGroups:()=>[{category:'Categoria B',groupIdx:0,
      matches:[{winner:'p1'}],players:['Primeira','Segunda','Terceira','Quarta']} ]};
    window._computeMonarchStandings=group=>group.players.map(name=>({name}));
    const partiallyResolved=window._tvLiveBuildSnapshot(projected);
    assert.equal(partiallyResolved.nextGames[6].a,'Vencedor do Grupo B1',
      'semifinal ainda prevista conserva a origem mesmo com classificação calculável');
    assert.equal(partiallyResolved.nextGames[6].b,'3º/4º do Grupo B2',
      'grupo ainda aberto conserva a origem da vaga');
    delete window._phasesEngine;delete window._computeMonarchStandings;
  } finally { delete window.ScoreplacePhaseGridPlan; }
}
const pendingTie = { ...emptyQueue, phaseTieDecisions: { 0: { 'group-0:1:2': {
  status: 'pending', matches: [{ displayGameNumber: '93A', p1: { name: 'Atleta B' }, p2: { name: 'Atleta C' }, winnerKey: null }]
} } } };
assert.equal(window._tvLiveBuildSnapshot(pendingTie).nextGame.a, 'Atleta B',
  'TV anuncia a simples de desempate mesmo sem jogo na tabela da fase');
assert.equal(window._tvLiveBuildSnapshot(pendingTie).nextGame.number, '93A');
assert.match(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot(pendingTie)), /Desempate da classificatória/);
const calledTie = { ...pendingTie, phaseTieDecisions: { 0: { 'group-0:1:2': {
  status: 'pending', matches: [{ id: 'tie-93A', displayGameNumber: '93A',
    p1: { name: 'Atleta B' }, p2: { name: 'Atleta C' }, winnerKey: null,
    court: 'Quadra 8', courtCalledAt: '2026-10-22T21:00:00Z' }]
} } } };
assert.equal(window._tvLiveBuildSnapshot(calledTie, Date.parse('2026-10-22T21:02:10Z'))
  .courts.find(card => card.name === 'Quadra 8').number, '93A',
  'partida extra chamada aparece na quadra da TV');
window._bracketOperationsSelect = () => ({ next:null, queue:[], waitingForTie:true });
const waitingTieSnapshot = window._tvLiveBuildSnapshot(calledTie, Date.parse('2026-10-22T21:02:10Z'));
assert.equal(waitingTieSnapshot.nextGames.length, 0,
  'TV não antecipa Ouro enquanto a simples chamada aguarda resultado');
assert.match(window._tvLiveBodyHtml(waitingTieSnapshot), /Aguardando a definição do desempate/);
delete window._bracketOperationsSelect;
vm.runInContext(fs.readFileSync(path.join(root, 'js/domain/court-occupancy.js'), 'utf8'), context);
const samePlayerQueue = { ...queue, matches: [
  match(19, 'Quadra 4', 'VORTEX', 'BLAST', { p1:'Atleta ativa / Parceira A', p2:'Adversaria A / Adversaria B', team1Uids:['same-uid','pair-a'], courtCalledAt:'2026-10-23T18:00:00Z' }),
  match(20, 'Quadra 5', 'VOLT', 'BLACKOUT', { p1:'Atleta ativa / Parceira B', p2:'Adversaria C / Adversaria D', team1Uids:['same-uid','pair-b'], scheduledAt:'2026-10-23T18:10:00Z' }),
  match(21, 'Quadra 6', 'PANIC', 'PHANTOM', { p1:'Livre A / Livre B', p2:'Livre C / Livre D', scheduledAt:'2026-10-23T18:20:00Z' })
] };
assert.equal(window._tvLiveBuildSnapshot(samePlayerQueue).nextGame.number, 21,
  'TV pula próximo jogo quando uma atleta já disputa outra partida');
assert.match(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot(emptyQueue)), /Próximos jogos ainda não definidos/);
const fourFuture = { ...t, matches: [20, 21, 22, 23, 24].map(n => match(n, 'Quadra 4', 'VORTEX', 'BLAST')) };
const assignedGames={...t,phases:[{kind:'classification',classification:{partnerRotation:'groups'}}],
  scheduleWindow:{interleavedPlan:{schema:2}},matches:[20,21].map((n,i)=>match(n,'Quadra '+(i+1),'VORTEX','BLAST',
    {isMonarch:true,monarchGroup:0,round:1,scheduledGroupLabel:'B1',p1:'Dupla '+n+' A',p2:'Dupla '+n+' B'}))};
const assignedQueue=window._tvLiveBuildSnapshot(assignedGames);
assert.deepEqual(Array.from(assignedQueue.nextGames,g=>[g.number,g.groupName,!!g.series]),[[20,'B1',false],[21,'B1',false]]);
const fourSnapshot = window._tvLiveBuildSnapshot(fourFuture);
assert.equal(fourSnapshot.nextGames.map(g => g.number).join(','), '20,21,22,23,24', 'TV anuncia toda a fila na ordem para rolagem automática');
assert.match(window._tvLiveBodyHtml(fourSnapshot), /PRÓXIMOS JOGOS[\s\S]*data-tv-autoscroll="upcoming"[\s\S]*JOGO 20[\s\S]*JOGO 23/);
const camisQueue = { ...t, id:'camis-tv-queue', competitionTeams:[], teamCompetition:{ enabled:false },
  matches:[...Array.from({ length:8 }, (_, i) => ({ id:'diamond-' + i, _gameNum:1 + i * 3,
    category:'Fem Diamante', p1:'Diamante ' + i + ' A', p2:'Diamante ' + i + ' B',
    court:'Quadra ' + (i + 1), courtCalledAt:'2026-10-22T18:00:00Z', scheduledAt:'2026-10-22T18:00:00Z' })),
    ...Array.from({ length:4 }, (_, group) => Array.from({ length:3 }, (_, game) => ({
      id:'gold-' + group + '-' + game, _gameNum:25 + group * 3 + game, category:'Fem Ouro',
      isMonarch:true, monarchGroup:group, round:1, phaseIndex:0,
      p1:'Ouro ' + group + ' A', p2:'Ouro ' + group + ' B', scheduledAt:'2026-10-22T19:40:00Z'
    }))).flat()] };
const camisQueueSnapshot = window._tvLiveBuildSnapshot(camisQueue);
assert.equal(camisQueueSnapshot.nextGames.map(g => g.number).join(','), '25,28,31,34',
  'TV mostra quatro grupos Ouro sem anunciar o segundo jogo antes do primeiro');
const publishedDiamond = { ...camisQueue, id:'camis-published-diamond',
  scheduleWindow:{ interleavedPlan:{ schema:1, editorVersion:2, blocks:[] } },
  phaseCategoryMaterialized:{ 'Fem Diamante':{ at:'2026-11-13T12:39:00Z' } },
  matches:[camisQueue.matches[8], ...[73, 74, 75, 76].map(number => ({
    id:'diamond-elimination-' + number, _gameNum:number, scheduledGameNumber:number,
    category:'Fem Diamante', phaseIndex:1, round:1, court:'Quadra 1',
    p1:'Dupla Diamante A ' + number, p2:'Dupla Diamante B ' + number,
    scheduledAt:'2026-11-13T16:00:00.000Z'
  })), ...[2,2,3,3].map((round,index) => ({ id:'diamond-later-'+index,
    category:'Fem Diamante',phaseIndex:1,round,p1:'TBD',p2:'TBD' }))] };
window._bracketOperationsSelect = tournament => ({ next:tournament.matches[0], queue:[tournament.matches[0]], waitingForTie:false });
const publishedSnapshot = window._tvLiveBuildSnapshot(publishedDiamond);
assert.deepEqual(Array.from(publishedSnapshot.nextGames, game => game.number), [25, 73, 74, 75, 76],
  'TV anuncia as quartas Diamante já definidas enquanto a última chamada Ouro segue na frente');
assert.equal(publishedSnapshot.nextGames[0].stage, 'Classificatória');
assert.equal(publishedSnapshot.nextGames[1].stage, 'Quartas de final');
assert.match(window._tvLiveBodyHtml(publishedSnapshot), /JOGO 73 · <span class="tv-upcoming-category">Fem Diamante<\/span> · <span class="tv-upcoming-stage">Quartas de final<\/span>/);
const goldQuarterPreview = { ...publishedDiamond, id:'camis-ouro-quarters',
  phaseCategoryMaterialized:{ 'Fem Ouro':{ at:'2026-11-13T18:30:00Z' } },
  matches:[publishedDiamond.matches[0],
    { id:'ouro-r1', _gameNum:85, category:'Fem Ouro', phaseIndex:1, round:1,
      p1:'Dupla A', p2:'Dupla B', court:'Quadra 8', courtCalledAt:'2026-11-13T18:30:00Z', scheduledAt:'2026-11-13T18:30:00Z', nextMatchId:'ouro-qf-waiting', nextSlot:'p1' },
    { id:'ouro-qf-called', _gameNum:91, category:'Fem Ouro', phaseIndex:1, round:2,
      p1:'Dupla C', p2:'Dupla D', court:'Quadra 4', courtCalledAt:'2026-11-13T19:00:00Z', scheduledAt:'2026-11-13T19:00:00Z', roundName:'Quartas de final', nextMatchId:'ouro-semi-2', nextSlot:'p1' },
    { id:'ouro-qf-waiting', _gameNum:92, category:'Fem Ouro', phaseIndex:1, round:2,
      p1:'TBD', p2:'TBD', court:'Quadra 6', scheduledAt:'2026-11-13T19:00:00Z', nextMatchId:'ouro-semi-2', nextSlot:'p2' },
    { id:'ouro-semi', _gameNum:93, category:'Fem Ouro', phaseIndex:1, round:3,
      p1:'TBD', p2:'TBD', court:'Quadra 1', scheduledAt:'2026-11-13T20:00:00Z', nextMatchId:'ouro-final', nextSlot:'p1', loserNextMatchId:'ouro-third', loserNextSlot:'p1' },
    { id:'ouro-semi-2', _gameNum:94, category:'Fem Ouro', phaseIndex:1, round:3,
      p1:'TBD', p2:'TBD', court:'Quadra 2', scheduledAt:'2026-11-13T20:00:00Z', nextMatchId:'ouro-final', nextSlot:'p2', loserNextMatchId:'ouro-third', loserNextSlot:'p2' },
    { id:'ouro-final', _gameNum:113, category:'Fem Ouro', phaseIndex:1, round:4,
      p1:'TBD', p2:'TBD', court:'Quadra 1', scheduledAt:'2026-11-13T21:00:00Z' },
    { id:'ouro-third', _gameNum:114, category:'Fem Ouro', phaseIndex:1, round:4,
      isThirdPlace:true, p1:'TBD', p2:'TBD', court:'Quadra 2', scheduledAt:'2026-11-13T21:00:00Z' }] };
const goldQuarterSnapshot = window._tvLiveBuildSnapshot(goldQuarterPreview);
assert.deepEqual(Array.from(goldQuarterSnapshot.nextGames, game => game.number), [25, 92, 93, 94, 113, 114],
  'TV anuncia as quartas restantes e as etapas futuras da Ouro com vagas a definir');
assert.equal(goldQuarterSnapshot.nextGames[1].stage, 'Quartas de final');
assert.equal(goldQuarterSnapshot.nextGames[4].stage, 'Final');
assert.equal(goldQuarterSnapshot.nextGames[5].stage, '3º lugar');
assert.equal(goldQuarterSnapshot.nextGames[1].a, 'Vencedor do jogo 85');
assert.equal(goldQuarterSnapshot.nextGames[3].a, 'Vencedor do jogo 91');
assert.equal(goldQuarterSnapshot.nextGames[3].b, 'Vencedor do jogo 92');
assert.equal(goldQuarterSnapshot.nextGames[4].a, 'Vencedor do jogo 93');
assert.equal(goldQuarterSnapshot.nextGames[5].a, 'Perdedor do jogo 93');
assert.match(window._tvLiveBodyHtml(goldQuarterSnapshot), /JOGO 92[\s\S]*Vencedor do jogo 85/);
delete window._bracketOperationsSelect;
const camisQueueHtml = window._tvLiveBodyHtml(camisQueueSnapshot);
assert.doesNotMatch(camisQueueHtml.split('<section class="tv-courts"')[1].split('</section>')[0], /tv-team-tag|>Time</,
  'quadras Camis não exibem faixa de time sem equipe cadastrada');
assert.match(camisQueueHtml, /tv-player-photo[^>]*>Diamante 3 A<\/span>/,
  'atletas da quadra aparecem com foto ou avatar');
assert.doesNotMatch(camisQueueHtml.split('class="tv-upcoming"')[1].split('</section>')[0], /tv-result-team|>Time</,
  'jogos de duplas não inventam um time');
assert.match(camisQueueHtml, /tv-upcoming-category">Fem Ouro/,
  'categoria aparece com a cor própria no cabeçalho do próximo jogo');
assert.match(camisQueueHtml, /tv-upcoming-group[\s\S]*Grupo A2[\s\S]*JOGO 25[\s\S]*JOGO 26[\s\S]*JOGO 27/,
  'três jogos do mesmo grupo aparecem em um único bloco');
assert.equal((camisQueueHtml.match(/class="tv-upcoming-item tv-upcoming-group(?: tv-upcoming-first)?"/g) || []).length, 4,
  'quatro grupos aparecem em quatro boxes, sem repetir um grupo por jogo');
assert.equal((camisQueueHtml.match(/class="tv-upcoming-item tv-upcoming-group tv-upcoming-first"/g) || []).length, 1,
  'somente o próximo grupo recebe a borda dourada');
assert.equal((camisQueueHtml.match(/Grupo A2 ·/g) || []).length, 1,
  'o primeiro grupo aparece apenas uma vez na lista');
const customLayout = window.ScoreplaceTvLayout.defaults();
customLayout.sections.qr.visible = false;
customLayout.card.score = false;
const customSnapshot = window._tvLiveBuildSnapshot({ ...t, tvLayout: customLayout });
assert.match(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot({ ...t,logoShape:'circle',tvLayout:customLayout })),
  /class="tv-theme tv-logo-circle" style="--tv-logo-radius:50%/,
  'o logo circular também alcança a tela personalizada');
const phaseTwoLayout = window.ScoreplaceTvLayout.defaults(); phaseTwoLayout.background = '#123456';
const phaseScreens = vm.runInContext('JSON.parse(' + JSON.stringify(JSON.stringify([
  { phaseIndex: 0, layout: customLayout }, { phaseIndex: 1, layout: phaseTwoLayout }
])) + ')', context);
assert.equal(window._tvLiveBuildSnapshot({ ...t, currentPhaseIndex: 1, tvLayout: customLayout, tvScreens: phaseScreens }).tvLayout.background, '#123456',
  'TV escolhe automaticamente a tela da fase em andamento');
assert.equal(window._tvLiveBuildSnapshot({ ...t, currentPhaseIndex: 2, tvLayout: customLayout, tvScreens: phaseScreens }).tvLayout.background, customLayout.background,
  'fase sem tela própria mantém a tela base');
assert.equal(window._tvLiveBuildSnapshot({ ...t, currentPhaseIndex: 1, tvLayout: customLayout,
  tvScreens: phaseScreens, tvActiveScreen: 0 }).tvLayout.background, customLayout.background,
  'tela principal explicitamente escolhida continua no ar mesmo após mudar de fase');
assert.equal(window._tvLiveBuildSnapshot({ ...t, currentPhaseIndex: 1,
  tvScreens: phaseScreens, tvActiveScreen: 0 }).tvLayout.background, customLayout.background,
  'escolha explícita da principal funciona mesmo em torneio legado sem tvLayout');
assert.equal(window._tvLiveBuildSnapshot({ ...t, currentPhaseIndex: 0, tvLayout: customLayout,
  tvScreens: phaseScreens, tvActiveScreen: 1 }).tvLayout.background, '#123456',
  'organizador troca para outra tela durante a mesma fase');
const customHtml = window._tvLiveBodyHtml(customSnapshot);
assert.match(customHtml, /tv-custom-board/);
const camisLayout = window.ScoreplaceTvLayout.defaults();
Object.assign(camisLayout.sections.header, {x:0,y:0,w:98.5,h:6.5});
Object.assign(camisLayout.sections.courts, {x:0,y:7,w:67,h:89.5});
Object.assign(camisLayout.sections.upcoming, {x:67,y:52,w:23.5,h:44.5});
Object.assign(camisLayout.sections.results, {x:67,y:7,w:31.5,h:44});
Object.assign(camisLayout.sections.qr, {x:90.5,y:64,w:8,h:32.5});
for (const id of Object.keys(camisLayout.sections)) {
  if (!['header','courts','upcoming','results','qr'].includes(id)) camisLayout.sections[id].visible = false;
}
const monarchPairPhases = [{ kind:'classification', classification:{ pairing:{ strategy:'monarch_groups' } } },
  { kind:'elimination', fixedPairs:true, source:{ type:'previous_phase', scope:'per_group', qualifyTopN:2 } }];
const camisSnapshot = window._tvLiveBuildSnapshot({ ...t,
  id:'tour_1793804848447_94bfe2282535789667cb35f1080024ee', tvLayout:camisLayout,
  phases:monarchPairPhases }, Date.parse('2026-10-22T21:02:10Z'));
const camisHtml = window._tvLiveBodyHtml(camisSnapshot);
const realDateNow = Date.now;
try {
  Date.now = () => 0;
  assert.equal(window._tvLiveBodyHtml(camisSnapshot), camisHtml,
    'o snapshot Rei/Rainha mantém o mesmo HTML com outro relógio do sistema');
} finally { Date.now = realDateNow; }
assert.match(camisHtml, /tv-custom-board tv-custom-board-event/);
assert.match(camisHtml, /tv-custom-header" style="left:0%;top:0%;width:100%;/,
  'cabeçalho CAMIS alcança a borda direita');
assert.match(camisHtml, /tv-custom-courts" style="left:0%;top:[^"]+%;width:[^"]+%;height:[^"]+%"/);
assert.match(camisHtml, /tv-qr-tournament-logo-event[\s\S]*tv-qr-code[\s\S]*tv-qr-brand/,
  'logo, QR e chamada continuam juntos na coluna CAMIS');
const cult = { ...t, id:'cult-same-format', name:'Cult', courtNames:['Quadra 1','Quadra 2','Quadra 3','Quadra 4'],
  combinedCategories:['Categoria A','Categoria B'], tvLayout:null, tvScreens:null,
  phases:monarchPairPhases };
const cultSnapshot = window._tvLiveBuildSnapshot(cult);
assert(cultSnapshot.tvLayout, 'o mesmo formato recebe o painel de operação sem depender do ID');
assert.equal(cultSnapshot.courts.length, 4, 'o número de quadras segue o torneio novo');
assert.match(window._tvLiveBodyHtml(cultSnapshot), /tv-custom-board-event/, 'o painel de evento funciona com outro torneio');
assert.doesNotMatch(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot({ ...t, tvLayout:camisLayout })),
  /tv-custom-board-event/, 'outro formato com a mesma geometria não recebe estilos de evento');
const cultCustom = window.ScoreplaceTvLayout.defaults();
assert.equal(window._tvLiveBuildSnapshot({ ...cult, tvLayout:cultCustom }).tvLayout.sections.courts.w,
  cultCustom.sections.courts.w, 'layout escolhido pelo organizador prevalece sobre o padrão do formato');
const otherFormat = window._tvLiveBuildSnapshot({ ...cult, phases:[] });
assert.equal(otherFormat.tvLayout, null, 'outros formatos não recebem o painel por engano');
assert.match(customHtml, /tv-custom-qr/, 'QR permanece mesmo se um layout antigo o ocultou');
assert.doesNotMatch(customHtml, /class="tv-score"/);
assert.match(customHtml, /tv-custom-rankings/);
assert.deepEqual(Array.from(window._tvLiveBuildSnapshot({ ...t, combinedCategories:['Fem Diamante','Fem Ouro','Fem Prata'] })
  .brackets, section => section.category).slice(0, 3), ['Fem Diamante','Fem Ouro','Fem Prata'],
  'editor oferece chaves das três categorias antes de publicar eliminatórias');
const finals = [
  match(198, 'Quadra 1', 'VORTEX', 'BLAST', { bracket:'gold', round:3, scoreP1:6, scoreP2:2, winner:'p1' }),
  match(199, 'Quadra 2', 'ECLIPSE', 'VENOM', { bracket:'gold', round:3, isThirdPlace:true, scoreP1:4, scoreP2:6, winner:'p2' }),
  match(200, 'Quadra 3', 'PANIC', 'PHANTOM', { bracket:'silver', round:3, scoreP1:3, scoreP2:6, winner:'p2' }),
  match(201, 'Quadra 4', 'VOLT', 'BLACKOUT', { bracket:'silver', round:3, isThirdPlace:true, scoreP1:5, scoreP2:7, winner:'p2' })
];
const finalsLayout = window.ScoreplaceTvLayout.finalsPreset(window.ScoreplaceTvLayout.defaults(), finals);
const finalsSnapshot = window._tvLiveBuildSnapshot({ ...t, matches:finals, tvLayout:finalsLayout,
  classifFinalDaLinha:{ gold:[{ name:'VORTEX 1 / Parceira', pos:1 }], silver:[{ name:'PHANTOM 1 / Parceira', pos:1 }] } });
assert.equal(finalsSnapshot.selectedMatches.live1.number, 198);
assert.equal(finalsSnapshot.selectedMatches.live4.number, 201);
assert.equal(finalsSnapshot.lineStandings.standing1.rows[0].name, 'VORTEX 1 / Parceira');
assert.deepEqual(Array.from(finalsSnapshot.lineStandings.standing1.rows.slice(0, 4), row => row.pos), [1, 2, 3, 4],
  'final e disputa de terceiro lugar atualizam as quatro primeiras posições');
assert.equal(finalsSnapshot.lineStandings.standing2.rows[0].name, 'PHANTOM 1 / Parceira',
  'a classificação prata usa o resultado da sua própria final');
const pendingFinals = finals.map(game => ({ ...game, winner:null, scoreP1:null, scoreP2:null }));
const pendingStandings = window._tvLiveBuildSnapshot({ ...t, matches:pendingFinals, tvLayout:finalsLayout,
  classifFinalDaLinha:{ gold:[{ name:'VORTEX 1 / Parceira', pos:1 }] } });
assert.equal(pendingStandings.lineStandings.standing1.rows.some(row => row.pos <= 4), false,
  'posição salva antiga não antecipa vencedor de final ainda não encerrada');
const finalOnly = finals.map(game => game.isThirdPlace ? { ...game, winner:null, scoreP1:null, scoreP2:null } : game);
const finalOnlyStandings = window._tvLiveBuildSnapshot({ ...t, matches:finalOnly, tvLayout:finalsLayout });
assert.deepEqual(Array.from(finalOnlyStandings.lineStandings.standing1.rows.filter(row => row.pos <= 4), row => row.pos), [1, 2],
  'primeiro e segundo surgem assim que a final é confirmada, sem esperar o terceiro lugar');
const thirdOnly = finals.map(game => !game.isThirdPlace ? { ...game, winner:null, scoreP1:null, scoreP2:null } : game);
const thirdOnlyStandings = window._tvLiveBuildSnapshot({ ...t, matches:thirdOnly, tvLayout:finalsLayout });
assert.deepEqual(Array.from(thirdOnlyStandings.lineStandings.standing2.rows.filter(row => row.pos <= 4), row => row.pos), [3, 4],
  'terceiro e quarto surgem assim que sua disputa é confirmada, mesmo com a final pendente');
const leagueLayout = window.ScoreplaceTvLayout.defaults();
leagueLayout.sections.standing1.visible = true;
leagueLayout.sections.standing1.source = 'gold';
const leagueStandings = window._tvLiveBuildSnapshot({ ...t, matches:finals, tvLayout:leagueLayout,
  classifFinalDaLinha:{ gold:[{ name:'Líder salvo', pos:1 }, { name:'Quinto salvo', pos:5 }] } });
assert.deepEqual(Array.from(leagueStandings.lineStandings.standing1.rows, row => row.name), ['Líder salvo', 'Quinto salvo'],
  'sem cards de final selecionados, a TV preserva a classificação salva e não inventa pódio');
const finalsHtml = window._tvLiveBodyHtml(finalsSnapshot);
assert.match(finalsHtml, /tv-custom-live1[\s\S]*<section class="tv-focus-card tv-focus-gold"><h2 class="tv-focus-phase">OURO · FINAL<\/h2><div class="tv-focus-match"[^>]*>[\s\S]*JOGO 198/);
assert.match(finalsHtml, /tv-custom-live2[\s\S]*<section class="tv-focus-card tv-focus-gold"><h2 class="tv-focus-phase tv-focus-third">OURO · 3º LUGAR<\/h2><div class="tv-focus-match"[^>]*>[\s\S]*JOGO 199/);
assert.match(finalsHtml, /tv-custom-live3[\s\S]*<section class="tv-focus-card tv-focus-silver"><h2 class="tv-focus-phase">PRATA · FINAL<\/h2>/);
assert.match(finalsHtml, /tv-custom-live4[\s\S]*<section class="tv-focus-card tv-focus-silver"><h2 class="tv-focus-phase tv-focus-third">PRATA · 3º LUGAR<\/h2>/);
assert.doesNotMatch(finalsHtml, /Aplicar W\.O\.|Ao Vivo|Criar grupo dos jogos/, 'TV não exibe comandos de operação');
const setFinals = finals.map((game, index) => index === 0 ? { ...game, winner:'p1',
  sets:[{ gamesP1:6, gamesP2:3 }, { gamesP1:6, gamesP2:4 }] } : game);
const setSnapshot = window._tvLiveBuildSnapshot({ ...t, matches:setFinals,
  scoring:{ type:'sets', setsToWin:2 }, tvLayout:finalsLayout });
assert.equal(setSnapshot.selectedMatches.live1.bestOf, 3);
assert.equal(setSnapshot.selectedMatches.live1.setColumns.length, 2);
const setHtml = window._tvLiveBodyHtml(setSnapshot);
assert.match(setHtml, /MELHOR DE 3/);
assert.match(setHtml, /tv-focus-sets-head/);
assert.match(setHtml, /tv-focus-set tv-focus-set-win">6<\/span>/);
assert.match(setHtml, /tv-focus-set tv-focus-set-loss">3<\/span>/);
assert.match(finalsHtml, /tv-custom-standing2[\s\S]*CLASSIFICAÇÃO · PRATA/);
assert.match(finalsHtml, /tv-focus-standing-gold[\s\S]*data-tv-autoscroll="standing1"/);
assert.match(finalsHtml, /tv-focus-standing-silver[\s\S]*data-tv-autoscroll="standing2"/);
assert.ok(finalsHtml.indexOf('tv-custom-standing2') < finalsHtml.indexOf('tv-custom-qr'), 'QR é pintado por cima das tabelas');
const paletteLayout = window.ScoreplaceTvLayout.defaults();
paletteLayout.sections.logo.visible = true;
window._tournamentCoverBackground = tournament => ({ css: tournament.coverColor });
const paletteSnapshot = window._tvLiveBuildSnapshot({ ...t, coverColor: '#a12345',
  coverGradientColor: '#fedcba', titleColor: '#eeddcc', tvLayout: paletteLayout });
const paletteHtml = window._tvLiveBodyHtml(paletteSnapshot);
assert.match(paletteHtml, /background:#a12345/, 'fundo acompanha a cor escolhida no torneio');
assert.match(paletteHtml, /--tv-primary:#a12345;--tv-secondary:#fedcba;--tv-title:#eeddcc/, 'cores do torneio entram na TV');
assert.match(paletteHtml, /tv-custom-logo.*tv-placed-logo/, 'logo pode ser posicionado independentemente');
assert.equal((paletteHtml.match(/src="logo\.png"/g) || []).length, 2,
  'logo independente permanece na caixa própria e aparece acima do QR');
assert.match(paletteHtml, /tv-custom-qr[\s\S]*tv-qr-has-logo[\s\S]*tv-qr-tournament-logo[\s\S]*tv-qr-code/,
  'a marca do torneio precede o QR na caixa da TV');
assert.match(window._tvLiveBodyHtml(snapshot), /tv-qr-tournament-logo[\s\S]*tv-qr-code/,
  'layout padrão também exibe a marca acima do QR');
const overlayLayout = window.ScoreplaceTvLayout.defaults();
overlayLayout.sections.results.x = 60; overlayLayout.sections.results.w = 39;
overlayLayout.sections.qr.x = 90;
const overlayHtml = window._tvLiveBodyHtml(window._tvLiveBuildSnapshot({ ...t, tvLayout: overlayLayout }));
assert.match(overlayHtml, /tv-results-list" style="padding-right:[1-9][0-9]*%"/,
  'resultados reservam uma faixa legível onde o QR se sobrepõe');
paletteLayout.backgroundMode = 'custom'; paletteLayout.background = '#112233';
assert.match(window._tvLiveBodyHtml(window._tvLiveBuildSnapshot({ ...t, coverColor: '#a12345', tvLayout: paletteLayout })),
  /tv-custom-board" style="background:#112233"/, 'fundo manual sobrepõe a paleta somente quando selecionado');
const upcomingHtml = window._tvLiveBodyHtml(snapshot).split('class="tv-upcoming"')[1].split('</section>')[0];
assert.match(upcomingHtml, /JOGO 3 · <span class="tv-upcoming-category">Fem Light<\/span>/);
assert.match(upcomingHtml, /PANIC 1/);
assert.doesNotMatch(upcomingHtml, /tv-result-side-score|tv-score/, 'próximo jogo não tem placar');
assert.equal(snapshot.results.length, 4, 'histórico acumula resultados para rolagem');
assert.equal(snapshot.results.map(r => r.number).join(','), '5,6,4,7', 'resultado novo entra no topo');
assert.equal(snapshot.resultDay, '2026-10-22');
assert.equal(snapshot.results[0].time, '17:30', 'horário de lançamento usa o fuso do torneio');
assert.equal(snapshot.results[0].id, '5', 'o resultado mais recente conserva a identidade para destaque na TV');
assert.match(window._tvLiveBodyHtml(snapshot), /class="tv-result tv-result-latest" data-result-id="5"/, 'último placar recebe borda dourada');
const nextDayResults = { ...t, matches: [
  match(40, 'Quadra 4', 'PANIC', 'PHANTOM', { resultAt:'2026-10-22T22:00:00Z', winner:'p1' }),
  match(41, 'Quadra 5', 'VOLT', 'BLACKOUT', { scheduledAt:'2026-10-23T21:00:00Z', resultAt:'2026-10-23T21:40:00Z', winner:'p2' })
] };
const daySnapshot = window._tvLiveBuildSnapshot(nextDayResults, Date.parse('2026-10-23T22:00:00Z'));
assert.equal(daySnapshot.resultDay, '2026-10-23');
assert.equal(daySnapshot.results.map(r => r.number).join(','), '41', 'TV mostra só placares do dia operacional');
const beforeFirstScore = { ...nextDayResults, matches: nextDayResults.matches.map(m => m.id === 41
  ? { ...m, winner: null, resultAt: null } : m) };
const waitingSnapshot = window._tvLiveBuildSnapshot(beforeFirstScore, Date.parse('2026-10-23T21:05:00Z'));
assert.equal(waitingSnapshot.resultDay, '2026-10-23', 'a TV muda para hoje mesmo antes do primeiro placar');
assert.equal(waitingSnapshot.results.length, 0, 'a TV não mostra placares de ontem enquanto hoje não há resultados');
const lateOldScore = { ...nextDayResults, matches: [...nextDayResults.matches,
  match(43, 'Quadra 6', 'ECLIPSE', 'VENOM', { requiredDay:'2026-10-22',
    resultAt:'2026-10-23T22:05:00Z', winner:'p1' })] };
assert.equal(window._tvLiveBuildSnapshot(lateOldScore, Date.parse('2026-10-23T22:10:00Z')).results.map(r => r.number).join(','),
  '41', 'placar tardio de ontem não devolve resultados antigos à TV');
const futureScore = { ...nextDayResults, matches: [...nextDayResults.matches,
  match(44, 'Quadra 7', 'BLAST', 'VOLT', { requiredDay:'2026-10-24', resultAt:'2026-10-23T21:50:00Z', winner:'p1' })] };
assert.equal(window._tvLiveBuildSnapshot(futureScore, Date.parse('2026-10-23T22:00:00Z')).resultDay,
  '2026-10-23', 'jogo concluído com data operacional futura não troca a TV');
const earlySimulation = { ...t, matches: [
  match(46, 'Quadra 1', 'VORTEX', 'BLAST', { requiredDay:'2026-11-13',
    resultAt:'2026-11-12T07:00:00Z', winner:'p1' })
] };
const earlySnapshot = window._tvLiveBuildSnapshot(earlySimulation, Date.parse('2026-11-12T07:05:00Z'));
assert.equal(earlySnapshot.resultDay, '2026-11-12', 'resultados da TV acompanham o dia corrente');
assert.equal(earlySnapshot.results.length, 0, 'placar de dia operacional futuro não aparece antes do dia previsto');
const noDay = { ...nextDayResults, matches: [...nextDayResults.matches,
  match(45, 'Quadra 8', 'VORTEX', 'PHANTOM', { scheduledAt:null, resultAt:'2026-10-23T22:02:00Z', winner:'p1' })] };
assert.equal(window._tvLiveBuildSnapshot(noDay, Date.parse('2026-10-23T22:05:00Z')).resultDay,
  '2026-10-23', 'jogo sem dia nem agendamento não define a data da TV');
const noResults = { ...t, matches:t.matches.map(m => ({ ...m, winner:null, resultAt:null, wo:false })) };
assert.equal(window._tvLiveBuildSnapshot(noResults, Date.parse('2026-10-23T22:05:00Z')).results.length,
  0, 'sem placares a lista permanece vazia');
assert.match(window._tvLiveBodyHtml(daySnapshot), /<h2>ÚLTIMOS RESULTADOS<\/h2><div class="tv-results-list"/, 'cabeçalho fica fora da área rolável');
assert.match(window._tvLiveBodyHtml(daySnapshot), /18:40 · JOGO 41/, 'hora local precede número do jogo');
const woWithoutTime = { ...t, matches: [match(42, 'Quadra 4', 'PANIC', 'PHANTOM',
  { wo: true, winner: 'p1', scheduledAt: '2026-10-23T21:00:00Z' })] };
const woSnapshot = window._tvLiveBuildSnapshot(woWithoutTime, Date.parse('2026-10-23T22:00:00Z'));
assert.equal(woSnapshot.results[0].number, 42, 'W.O. sem resultAt não desaparece da TV');
assert.equal(woSnapshot.results[0].time, 'Horário indisponível', 'TV não inventa horário de lançamento legado');
assert.doesNotMatch(window._tvLiveBodyHtml(woSnapshot), /tv-result-latest/, 'W.O. não recebe borda de placar lançado');
const scoredBeforeWo = { ...t, matches: [
  match(46, 'Quadra 4', 'PANIC', 'PHANTOM', { scheduledAt:'2026-10-23T19:00:00Z', scoreP1:6, scoreP2:3, resultAt:'2026-10-23T20:00:00Z', winner:'p1' }),
  match(47, 'Quadra 5', 'BLAST', 'VOLT', { wo:true, winner:'p1', scheduledAt:'2026-10-23T21:00:00Z' })
] };
assert.equal(window._tvLiveBuildSnapshot(scoredBeforeWo, Date.parse('2026-10-23T22:00:00Z')).results[0].number,
  46, 'último placar, não um W.O. posterior, ocupa o topo destacado');
assert.equal(snapshot.results[1].scoreA, '7');
assert.equal(snapshot.rankings.length, 1, 'classificação geral, sem categoria forçada');
assert.equal(snapshot.rankings[0].rows.length, 8);
assert.equal(snapshot.rankings[0].rows[0].name, 'VORTEX');
assert.equal(snapshot.rankings[0].rows[0].gamesDiff, 8);
assert.equal(snapshot.rankings[0].rows[0].gamesWon, 12);
assert.equal(snapshot.rankings[0].rows[0].wins, 2);
assert.equal(snapshot.rankings[0].rows[0].played, 2);
window._isEliminationPhase = (_t, index) => index === 1;
vm.runInContext("window.__bracketLayout=window.ScoreplaceTvLayout.defaults();window.__bracketLayout.bracketBoxes=['Diamante','Ouro','Prata'].map((category,index)=>({category,visible:true,x:index*30,y:10,w:29,h:70}));", context);
const bracketLayout = window.__bracketLayout;
const elimination = { ...t, combinedCategories:['Diamante','Ouro','Prata'], currentPhaseIndex:1,
  phases:[{ kind:'groups' }, { kind:'elimination' }], tvLayout:bracketLayout,
  matches:[
    { id:'d1', phaseIndex:1, category:'Diamante', round:1, p1:'Ana / Bia', p2:'Cris / Dani', winner:'p1', scoreP1:6, scoreP2:3, resultAt:'2026-10-22T20:00:00Z' },
    { id:'d2', phaseIndex:1, category:'Diamante', round:1, p1:'Eva / Fran', p2:'Gabi / Helo', court:'Quadra 4', courtCalledAt:'2026-10-22T21:00:00Z' },
    { id:'d3', phaseIndex:1, category:'Diamante', round:2, p1:'Vencedor d1', p2:'Vencedor d2' },
    { id:'o1', phaseIndex:1, category:'Ouro', round:1, p1:'Iara / Ju', p2:'Katia / Lu' },
    { id:'p1', phaseIndex:1, category:'Prata', round:1, p1:'Mara / Na', p2:'Olga / Pa' }
  ] };
const eliminationSnap = window._tvLiveBuildSnapshot(elimination, Date.parse('2026-10-22T21:01:00Z'));
assert.deepEqual(Array.from(eliminationSnap.brackets, part => part.category), ['Diamante','Ouro','Prata']);
assert.equal(eliminationSnap.brackets[0].activeRound, 1);
assert.equal(eliminationSnap.brackets[0].matches.find(m => m.id === 'd2').inCourt, true);
const eliminationHtml = window._tvLiveBodyHtml(eliminationSnap);
assert.equal((eliminationHtml.match(/<h2>ELIMINATÓRIAS · /g) || []).length, 3, 'um box independente por categoria');
assert.match(eliminationHtml, /tv-bracket-match-in-court/, 'jogo chamado ganha borda verde');
assert.match(eliminationHtml, /data-tv-autoscroll="bracket-Diamante"/, 'chave usa rolagem contínua');
const advancedElimination = { ...elimination, matches:elimination.matches.map(m => m.id === 'd2'
  ? { ...m, winner:'p1', scoreP1:6, scoreP2:4, resultAt:'2026-10-22T21:30:00Z' } : m) };
assert.equal(window._tvLiveBuildSnapshot(advancedElimination, Date.parse('2026-10-22T21:31:00Z')).brackets[0].activeRound,
  2, 'ao encerrar a rodada a categoria avança para a seguinte');
delete window._isEliminationPhase;
assert.deepEqual(JSON.parse(JSON.stringify(snapshot.timing)), { call: 0, warmup: 0, game: 0 });
const phaseBase = Date.parse('2026-10-22T21:00:00Z');
const phaseTournament = { ...t, callTime: 1, warmupTime: 1, gameDuration: 1, matches: [
  match(11, 'Quadra 4', 'VORTEX', 'BLAST', { courtCalledAt: new Date(phaseBase).toISOString() }),
  match(12, 'Quadra 5', 'ECLIPSE', 'VENOM', { courtCalledAt: new Date(phaseBase + 30000).toISOString() })
] };
function highlightedAt(seconds, tournament = phaseTournament) {
  const cards = window._tvLiveBuildSnapshot(tournament, phaseBase + seconds * 1000).courts;
  return cards.filter(card => card.latest).map(card => card.number);
}
assert.deepEqual(highlightedAt(45), [12], 'nova chamada toma a borda dourada');
assert.deepEqual(highlightedAt(61), [11], 'início do aquecimento toma a borda da chamada posterior');
assert.deepEqual(highlightedAt(91), [12], 'aquecimento posterior assume a borda');
assert.deepEqual(highlightedAt(121), [11], 'início do jogo assume a borda');
assert.deepEqual(highlightedAt(151), [12], 'outro jogo entrando em tempo de jogo assume a borda');
assert.deepEqual(highlightedAt(181), [11], 'início do atraso assume a borda');
assert.deepEqual(highlightedAt(211), [12], 'atraso mais recente assume a borda');
assert.deepEqual(highlightedAt(211, { ...phaseTournament, matches: [
  { ...phaseTournament.matches[0], winner: 'p1', resultAt: new Date(phaseBase + 200000).toISOString() },
  phaseTournament.matches[1]
] }), [12], 'resultado tira o jogo encerrado da disputa pela borda');
const timingCore = window.ScoreplaceMatchTiming;
const timing = timingCore.config(phaseTournament);
assert.equal(timingCore.text(timingCore.phaseAt(phaseBase, timing, phaseBase + 45000), phaseBase + 45000), 'Chamado 00:00:45');
assert.equal(timingCore.text(timingCore.phaseAt(phaseBase, timing, phaseBase + 90000), phaseBase + 90000), 'Aquecimento 00:00:30');
assert.equal(timingCore.text(timingCore.phaseAt(phaseBase, timing, phaseBase + 150000), phaseBase + 150000), 'Tempo de jogo 00:00:30');
assert.equal(timingCore.text(timingCore.phaseAt(phaseBase, timing, phaseBase + 210000), phaseBase + 210000), 'Atrasado 00:01:30',
  'a fase atrasada continua a contagem do jogo');
window._slotUidsPositional = (_match, slot) => slot === 'p1' ? ['uid-1', 'uid-2'] : ['uid-3', 'uid-4'];
window._resolveSideLive = (_tour, _raw, uids) => uids.map(uid => ({
  'uid-1': 'Maira Cavalcanti', 'uid-2': 'Juliana Penha',
  'uid-3': 'Flavia Cocozza', 'uid-4': 'Juliana Carneiro'
})[uid]).join(' / ');
const profileSnapshot = window._tvLiveBuildSnapshot({ ...t, matches: [
  match(10, 'Quadra 4', 'PANIC', 'PHANTOM', { courtCalledAt: '2026-10-22T21:00:00Z',
    p1: 'Jogador sem perfil (QLAn) / Jogador sem perfil (MjgO)',
    p2: 'Jogador sem perfil (JrqP) / Jogador sem perfil (hVw1)' })
] });
assert.equal(profileSnapshot.courts[0].a, 'Maira Cavalcanti / Juliana Penha', 'TV usa os nomes vivos dos slots');
assert.equal(profileSnapshot.courts[0].b, 'Flavia Cocozza / Juliana Carneiro');
const finishedSnapshot = window._tvLiveBuildSnapshot({ ...t, matches: [
  match(10, 'Quadra 4', 'PANIC', 'PHANTOM', { courtCalledAt: '2026-10-22T21:00:00Z',
    winner: 'p1', scoreP1: 6, scoreP2: 4, resultAt: '2026-10-22T21:35:00Z' })
] }, Date.parse('2026-10-22T21:36:00Z'));
assert.equal(finishedSnapshot.courts[0].number, undefined, 'resultado final libera o slot da quadra');
assert.equal(finishedSnapshot.results[0].scoreA, '6', 'resultado final passa aos últimos resultados');
delete window._slotUidsPositional;
delete window._resolveSideLive;
assert.equal(snapshot.qrUrl, 'https://scoreplace.app/open.html', 'sandbox não expõe ID na página pública');
assert.equal(window._tvLiveBuildSnapshot({ ...t, id:'tour_1790628592058_c342a1e8f5068424887f1702a1633a44' }).qrUrl,
  'https://scoreplace.app/open.html?t=tour_1790628592058_c342a1e8f5068424887f1702a1633a44');
const multi = { ...t, matches: [
  match(8, 'Quadra 4', 'VORTEX', 'BLAST', { courtCalledAt: '2026-10-22T21:00:00Z', startedAt: '2026-10-22T21:03:00Z',
    sets: [{ gamesP1: 6, gamesP2: 4 }, { gamesP1: 2, gamesP2: 3 }] }),
  match(9, 'Quadra 5', 'ECLIPSE', 'VENOM', { winner: 'p1', resultAt: '2026-10-22T21:30:00Z',
    sets: [{ gamesP1: 6, gamesP2: 4 }, { gamesP1: 3, gamesP2: 6 }, { gamesP1: 10, gamesP2: 8 }] })
] };
const multiSnapshot = window._tvLiveBuildSnapshot(multi, Date.parse('2026-10-22T21:36:00Z'));
assert.equal(multiSnapshot.courts[0].scoreA, '2', 'placar ao vivo usa set atual');
assert.equal(multiSnapshot.courts[0].scoreB, '3');
assert.equal(multiSnapshot.results[0].scoreA, '6 / 3 / 10', 'resultado mostra todos os sets');
assert.equal(multiSnapshot.results[0].scoreB, '4 / 6 / 8');
let toast = '';
t.matches[0].courtCalledAt = new Date(Date.now() - 15000).toISOString();
t.matches[1].courtCalledAt = new Date(Date.now() - 25000).toISOString();
window._currentBracketTournament = t;
window.open = () => null;
window.showToast = message => { toast = message; };
openNoAr();
assert.match(toast, /bloqueou a janela/, 'popup bloqueado informa no controle');
const tvRoot = { innerHTML: '' };
let popupHtml = '<!doctype html><html><head></head><body><div id="tv-root"></div><div id="tv-sponsor" hidden></div><div id="tv-connection"></div>';
let popupStyles = '';
let wakeRequests = 0;
const fullscreenHandlers = {};
const onFullscreen = (name, fn) => (fullscreenHandlers[name] ||= []).push(fn);
const tvTimer = { start:Date.now() - 15000, getAttribute() { return String(this.start); }, hasAttribute(name) { return name === 'data-tv-court-clock'; }, textContent:'', className:'', title:'',
  parentElement:{ classList:{ contains:name=>name==='tv-court-footer' } } };
t.callTime = 1;
t.warmupTime = 1;
t.gameDuration = 1;
window.screenX = 0; window.screenY = 0; window.outerWidth = 1440; window.outerHeight = 900;
const picker={innerHTML:'',_screens:[],remove(){},addEventListener(name,fn){if(name==='click'){pickerClick=fn;pickerElement=this;}},removeEventListener(){},
  querySelector(){return {focus(){},textContent:''};},querySelectorAll(){return [];} };
const fakePopup = { name:'scoreplace-live-tv-neon-test', closed: false,
  location:{pathname:'/tv-live.html'},
  locationbar:{visible:true},
  screenX:64, screenY:64, outerWidth:1024, outerHeight:640,
  moveTo(x,y){this.screenX=x;this.screenY=y;}, resizeTo(){},
  getScreenDetails(){return Promise.resolve({screens:picker._screens});},
  reportTvSelection(status,reason,screen){dispatchWindow('message',{source:this,origin:window.location.origin,
    data:{type:'scoreplace-tv-selection',nonce:new URL(window._testPopupUrl).hash.slice(1),status,reason,screen}});},
  postMessage(){},
  navigator: { wakeLock: { request: type => {
  assert.equal(type, 'screen'); wakeRequests++; return Promise.resolve({ addEventListener() {}, release: () => Promise.resolve() });
} } }, document: {
  visibilityState: 'visible', fullscreenElement:{},
  head:{appendChild(){},insertAdjacentHTML(_where,html){popupStyles+=html;},querySelector(){return null;}},
  body:{appendChild(element){if(element.id==='tv-monitor-picker') pickerElement=element;
    if(element.textContent && element.textContent.startsWith('(function(){'))
    popupHtml='<!doctype html><html><head>'+popupStyles+'</head><body><div id="tv-root"></div><div id="tv-sponsor" hidden></div><div id="tv-connection"></div><script>'+element.textContent+'</script></body></html>'; }},
  createElement(tag){return tag==='div' ? picker : {style:{},textContent:''};},
  documentElement: {requestFullscreen(){return Promise.resolve();}},
  addEventListener: onFullscreen,
  removeEventListener(){},
  getElementById: id => id === 'tv-root' ? tvRoot : id === 'tv-monitor-picker' ? picker : { addEventListener(){}, remove(){} },
  querySelector: () => null,
  querySelectorAll: selector => selector === '[data-tv-start]' ? [tvTimer] : []
}, focus() {}, close() { this.closed = true; } };
let openCalls = 0;
window._testReadyPopup=fakePopup;
fakePopup.opener=window;
window.open = (url,_target,features) => { openCalls++; window._testPopupUrl=url; fakePopup.closed=false;
  window._testOpenFeatures=features;
  fakePopup.screenX=64; fakePopup.screenY=64;
  popupStyles='';
  popupHtml='<!doctype html><html><head></head><body><div id="tv-root"></div><div id="tv-sponsor" hidden></div><div id="tv-connection"></div>'; return fakePopup; };
window._findTournamentById = () => t;
let matchListener, matchUnsubscribed = false;
let liveScoreListener, liveScoreUnsubscribed = false;
window._liveNowSubscribe = (callback, opts) => {
  assert.equal(opts.tournamentId, t.id, 'a TV consulta apenas o torneio aberto');
  liveScoreListener = callback;
  return () => { liveScoreUnsubscribed = true; };
};
window.FirestoreDB = { db: { collection() { return { doc() { return { collection() { return {
  onSnapshot(callback) { matchListener = callback; return () => { matchUnsubscribed = true; }; }
}; } }; } }; } } };
openNoAr();
const originalLogo=t.logo;
t.logo='';
window._tvLiveRefresh();
assert.match(tvRoot.innerHTML, /src="logo\.png"/, 'ausência transitória mantém o logo na TV aberta');
assert.equal(t.logo, '', 'a lembrança não altera o torneio carregado');
t.logo='logo-new.png';
window._tvLiveRefresh();
assert.match(tvRoot.innerHTML, /src="logo-new\.png"/, 'logo atualizado substitui o anterior');
t.logo=originalLogo;
window._tvLiveRefresh();
assert.match(tvRoot.innerHTML, /<h1>NEON NIGHTMARE<\/h1><time id="tv-now">/,
  'título e relógio da TV não têm botão intermediário');
assert.doesNotMatch(popupHtml, /tv-fullscreen-action|about:blank/,
  'documento da TV não traz botão nem URL vazia');
assert.equal(typeof matchListener, 'function', 'a tela assina os jogos canônicos');
const updated = { ...t.matches[2], courtCalledAt: new Date(Date.now() - 5000).toISOString() };
delete updated._gameNum;
matchListener({ docChanges: () => [{ type:'modified', doc: { id:String(updated.id), data: () => ({ jogo:updated }) } }] });
assert.equal(window._tvLiveBuildSnapshot(t).courts[2].number, 3,
  'chamada salva na subcoleção ocupa a quadra mesmo com o torneio em memória desatualizado');
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'abrir a janela ainda não liga NO AR sem confirmação da própria página');
assert.equal(window._tvLiveWindow, null, 'botão renderizado depois da abertura ainda nasce desligado');
assert.equal(wakeRequests, 1, 'NO AR solicita bloqueio de repouso da tela');
assert.match(tvTimer.textContent, /^Chamado 00:00:\d\d$/, 'a chamada aparece como Chamado hh:mm:ss');
assert.equal(tvTimer.className, 'tv-phase-call', 'chamada usa a fase azul');
tvTimer.start = Date.now() - 90000;
window._tvLiveRefresh();
assert.match(tvTimer.textContent, /^Aquecimento 00:00:\d\d$/, 'aquecimento recomeça em zero após a chamada');
assert.equal(tvTimer.className, 'tv-phase-warmup', 'aquecimento usa a fase amarela');
tvTimer.start = Date.now() - 150000;
window._tvLiveRefresh();
assert.match(tvTimer.textContent, /^00:00:\d\d$/, 'o cronômetro recomeça após o aquecimento sem texto que corte os segundos');
assert.equal(tvTimer.className, 'tv-phase-game', 'tempo de jogo usa a fase verde');
assert.match(popupHtml, /\.tv-court-footer strong\.tv-phase-game\{display:flex;justify-content:space-between/, 'o tempo de jogo ocupa a largura do rodapé');
assert.match(popupHtml, /\.tv-court-footer strong\.tv-phase-game::before\{content:"Jogo"/, 'Jogo fica à esquerda do cronômetro na TV');
tvTimer.start = Date.now() - 210000;
window._tvLiveRefresh();
assert.match(tvTimer.textContent, /^Atrasado 00:01:\d\d$/, 'o atraso preserva a contagem iniciada no tempo de jogo');
assert.equal(tvTimer.className, 'tv-phase-overdue', 'atraso usa a fase vermelha');
assert.match(tvRoot.innerHTML, /ÚLTIMOS RESULTADOS/);
assert.doesNotMatch(tvRoot.innerHTML, /CHAMADO|EM JOGO/);
assert.match(tvRoot.innerHTML, /class="tv-team-tag">VORTEX<\/span><div class="tv-players"><span><img class="tv-player-photo"[^>]*>VORTEX 1<\/span><span><img class="tv-player-photo"[^>]*>Parceira<\/span>/,
  'card da TV mantém etiqueta vertical do time e atletas em linhas, como na chave');
assert.match(tvRoot.innerHTML, /<h2>Quadra 4 · JOGO 1<\/h2><b class="tv-court-phase">Classificatória<\/b><span>Fem Light<\/span>/,
  'quadra e jogo ficam à esquerda, fase no centro e categoria à direita');
assert.match(tvRoot.innerHTML, /class="tv-court-footer"><strong data-tv-start="[^"]*" data-tv-court-clock>/,
  'timer aparece sozinho abaixo do confronto');
assert.doesNotMatch(tvRoot.innerHTML, /ÚLTIMOS 3 RESULTADOS/);
assert.match(tvRoot.innerHTML, /<article class="tv-court tv-court-active tv-court-latest" data-tv-court=/, 'slot da transição mais recente recebe destaque');
assert.match(popupHtml, /\.tv-result>div\.tv-result-match \.tv-result-left \.tv-result-players span\{text-align:left\}/,
  'os dois nomes à esquerda, inclusive o último, vencem a regra herdada por especificidade');
assert.match(popupHtml, /\.tv-result-right \.tv-result-players span\{text-align:right\}/,
  'os dois nomes à direita continuam alinhados à direita');
assert.match(popupHtml, /\.tv-result>div span:last-child\{text-align:right\}/,
  'a regra herdada da etiqueta vertical direita continua presente');
assert.doesNotMatch(popupHtml, /\.tv-court\.tv-court-active\{border:3px solid #22c55e\}/,
  'TV não destaca toda quadra ocupada em verde');
assert.match(popupHtml, /\.tv-court\.tv-court-latest\{border:3px solid #fbbf24/,
  'TV conserva o destaque dourado da transição mais recente');
assert.match(tvRoot.innerHTML, /<div class="tv-results-list" data-result-day="\d{4}-\d{2}-\d{2}"><\/div>/,
  'a janela No ar não reaproveita resultados antigos quando o dia atual não tem placares');
assert.match(tvRoot.innerHTML, /<span>GAMES<\/span><span class="tv-win">V<\/span><span class="tv-loss">D<\/span><span>J<\/span>/);
assert.match(tvRoot.innerHTML, /class="tv-ranking-team"[^>]*>VORTEX<\/strong><b>\+8<\/b><span>12 - 4<\/span><span class="tv-win">2<\/span><span class="tv-loss">0<\/span><span>2<\/span>/);
assert.doesNotMatch(tvRoot.innerHTML, /<h3>Times<\/h3>/, 'classificação geral usa somente o cabeçalho da tabela');
assert.match(tvRoot.innerHTML, /class="tv-qr-code"[^>]*open\.html/);
assert.match(tvRoot.innerHTML, /<svg class="tv-scoreplace-mark"[^>]*aria-label="Logo Scoreplace"/,
  'o QR da TV inclui o logo dentro do próprio HTML');
const beforeLiveMatches = t.matches, beforeLiveLayout = t.tvLayout, beforeLiveScoring = t.scoring;
t.matches = pendingFinals;
t.tvLayout = finalsLayout;
t.scoring = { type:'sets', setsToWin:2, countingType:'tennis' };
window._formatGamePoint = (points, _other, _tb, cfg) => {
  assert.equal(cfg.countingType, 'tennis', 'a TV usa a regra do placar do jogo');
  return ['0','15','30','40'][points];
};
liveScoreListener([{kind:'tournament', status:'live', tournamentId:t.id, matchId:'198',
  lastActivityAt:nowMs, state:{sets:[{gamesP1:2,gamesP2:1}], currentGameP1:2,
    currentGameP2:1, isTiebreak:false, isFinished:false}}]);
const liveFinal = window._tvLiveBuildSnapshot(t, nowMs).selectedMatches.live1;
assert.equal(liveFinal.setColumns[0].set.gamesP1, 2, 'final lê os games do placar ao vivo');
assert.equal(liveFinal.headline, 'AO VIVO · PONTOS 30 × 15', 'final lê os pontos e a conversão do tênis');
assert.match(tvRoot.innerHTML, /AO VIVO · PONTOS 30 × 15/, 'a janela aberta repinta ao receber um ponto');
const liveFinalHtml = window._tvLiveBodyHtml(window._tvLiveBuildSnapshot(t, nowMs));
assert.match(liveFinalHtml, /tv-focus-live-label">PONTOS<\/b>/,
  'final identifica uma coluna de pontos do game em tempo real');
assert.match(liveFinalHtml, /tv-focus-set tv-focus-set-win">2<\/span>[\s\S]*tv-focus-live-point" aria-label="Pontos do game">30<\/strong>/,
  'lado que está com 30 também mostra 2 games no set');
assert.match(liveFinalHtml, /tv-focus-set tv-focus-set-loss">1<\/span>[\s\S]*tv-focus-live-point" aria-label="Pontos do game">15<\/strong>/,
  'adversário mostra 15 pontos e 1 game no set');
liveScoreListener([{kind:'tournament', status:'live', tournamentId:t.id, matchId:'198',
  lastActivityAt:nowMs - 61000, state:{sets:[{gamesP1:2,gamesP2:1}], currentGameP1:2,
    currentGameP2:1, isTiebreak:false, isFinished:false}}]);
assert.doesNotMatch(window._tvLiveBuildSnapshot(t, nowMs).selectedMatches.live1.headline, /AO VIVO/,
  'placar sem sinal recente não aparece como ao vivo');
liveScoreListener([]);
t.matches = beforeLiveMatches; t.tvLayout = beforeLiveLayout; t.scoring = beforeLiveScoring;
delete window._formatGamePoint;
const childSource = popupHtml.match(/<script>\(function\(\)\{"use strict";[\s\S]*?<\/script>/);
assert(childSource, 'NO AR inclui um relógio próprio na janela, independente do intervalo da aba');
const childRoot = { innerHTML: '', querySelector: () => null };
const childWarning = { hidden: true };
const childOwner = { _findTournamentById: () => t, _tvLiveIsComplete: () => true, _tvLiveBuildSnapshot: window._tvLiveBuildSnapshot,
  _tvLiveBodyHtml: window._tvLiveBodyHtml,
  postMessage(data, origin) { parentHandlers.message({ data, origin, source:fakePopup }); } };
const childHandlers = {};
const childWindow = { opener: childOwner, ScoreplaceMatchTiming: timingCore, __tvParentBeat: 0,
  addEventListener(name, fn) { childHandlers[name] = fn; }, requestAnimationFrame() {} };
let childTick, childIntervalClears = 0;
const childDocument = { visibilityState:'visible', addEventListener() {}, getElementById: id => id === 'tv-root' ? childRoot : id === 'tv-connection' ? childWarning : null,
  querySelector: () => null,
  querySelectorAll: () => [] };
vm.runInNewContext(childSource[0].slice(8, -9), { window: childWindow, document: childDocument,
  setInterval: fn => { childTick = fn; return 1; }, clearInterval: () => { childIntervalClears++; }, Date, Number });
assert(childTick && childRoot.innerHTML.includes('CLASSIFICAÇÃO'), 'janela restaura conteúdo sem o timer da aba');
// Exercita o script real da janela com geometria de scroll controlada. Um
// avanço de 1 s inteiro seria visível como salto; 100 quadros devem acumular
// deslocamentos pequenos, inclusive quando scrollTop arredonda no browser.
let frameNow = 1000;
const frames = [];
const scrollListeners = {};
let reducedMotion = false;
let smoothList;
function makeResultNode(list, repeated = false, id = '', at = 0) {
  const classes = new Set();
  if (id) classes.add('tv-result-latest');
  const node = { repeated, cloneNode() { return makeResultNode(list, true, id, at); },
    setAttribute(name) { if (name === 'data-tv-repeat') this.repeated = true; },
    getAttribute(name) { return name === 'data-result-id' ? id : name === 'data-result-at' ? String(at) : null; },
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      remove(name) { classes.delete(name); }, contains(name) { return classes.has(name); } },
    querySelectorAll() { return []; }, removeAttribute() {},
    remove() { list.nodes.splice(list.nodes.indexOf(this), 1); } };
  Object.defineProperty(node, 'offsetTop', { get() { return list.nodes.indexOf(node) * 100; } });
  return node;
}
function makeList(day, count, height = 150, latestId = '', latestAt = 0) {
  const list = { day, clientHeight:height, scrollTop:0, nodes:[],
    getAttribute(name) { return name === 'data-result-day' ? this.day : null; },
    querySelectorAll(selector) { return this.nodes.filter(node => selector === '[data-tv-repeat]' ? node.repeated : !node.repeated); },
    querySelector(selector) { return selector === '[data-tv-repeat]' ? this.nodes.find(node => node.repeated)
      : selector === '.tv-result:not([data-tv-repeat])' ? this.nodes.find(node => !node.repeated) : null; },
    appendChild(node) { this.nodes.push(node); } };
  Object.defineProperty(list, 'scrollHeight', { get() { return list.nodes.length * 100; } });
  for (let i = 0; i < count; i++) list.nodes.push(makeResultNode(list, false, i === 0 ? latestId : '', i === 0 ? latestAt : 0));
  return list;
}
const smoothRoot = { querySelector: selector => selector === '.tv-results-list' ? smoothList : null };
Object.defineProperty(smoothRoot, 'innerHTML', { set(markup) {
  const day = (markup.match(/data-result-day="([^"]+)/) || [])[1] || '';
  const latest = markup.match(/class="tv-result tv-result-latest" data-result-id="([^"]*)" data-result-at="([^"]*)"/);
  smoothList = makeList(day, (markup.match(/class="tv-result(?: tv-result-latest)?"/g) || []).length +
    (markup.match(/class="tv-final-standings"/g) || []).length,
    150, latest ? latest[1] : '', latest ? Number(latest[2]) : 0);
} });
const smoothDocument = { visibilityState:'visible', fonts:null,
  addEventListener(name, fn) { scrollListeners[name] = fn; },
  getElementById(id) { return id === 'tv-root' ? smoothRoot : null; },
  querySelector(selector) { return selector === '.tv-results-list' ? smoothList : null; },
  querySelectorAll() { return []; } };
const smoothWindow = { __tvParentBeat:frameNow, opener:null,
  addEventListener(name, fn) { scrollListeners[name] = fn; },
  requestAnimationFrame(fn) { frames.push(fn); },
  matchMedia() { return { matches:reducedMotion }; } };
vm.runInNewContext(childSource[0].slice(8, -9), { window:smoothWindow, document:smoothDocument,
  setInterval() { return 1; }, clearInterval() {}, Date:{ now:() => frameNow }, Number });
const resultMarkup = (day, count, latestId = '', latestAt = 0) => '<div class="tv-results-list" data-result-day="' + day + '">' +
  (latestId ? '<div class="tv-result tv-result-latest" data-result-id="' + latestId + '" data-result-at="' + latestAt + '"></div>' : '<div class="tv-result"></div>') +
  '<div class="tv-result"></div>'.repeat(count - 1) + '</div>';
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-23', 4));
assert.equal(smoothList.nodes.length, 8, 'somente resultados que excedem a área recebem cópia visual');
const withFinalBlock = resultMarkup('2026-10-23', 2).replace(/<\/div>$/,
  '<section class="tv-final-standings"></section></div>');
smoothWindow.__tvReplaceMarkup(withFinalBlock);
assert.equal(smoothList.nodes.length, 6,
  'o bloco final também é copiado no fim do ciclo antes de voltar ao primeiro placar');
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-23', 4));
for (let i = 0; i < 100; i++) { frameNow += 16; frames.shift()(); }
assert(Math.abs(smoothList.scrollTop - 35.2) < .5, '100 quadros preservam a velocidade com animação limitada a 30 fps');
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-23', 4));
assert(Math.abs(smoothList.scrollTop - 35.2) < .5, 'refresh no mesmo dia preserva posição fracionária');
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-24', 4));
assert.equal(smoothList.scrollTop, 0, 'novo dia começa no primeiro resultado');
for (let i = 0; i < 1137; i++) { frameNow += 16; frames.shift()(); }
assert(smoothList.scrollTop < 1, 'ao atravessar o ciclo, o excedente é preservado sem voltar bruscamente a zero');
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-24', 1));
assert.equal(smoothList.nodes.length, 1, 'lista sem overflow não recebe cópia');
const beforeIdle = smoothList.scrollTop;
frameNow += 16; frames.shift()();
assert.equal(smoothList.scrollTop, beforeIdle, 'sem cópia, a lista não se move');
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-24', 4));
reducedMotion = true;
frameNow += 16; frames.shift()();
assert.equal(smoothList.scrollTop, 0, 'preferência de movimento reduzido paralisa a animação');
reducedMotion = false;
smoothDocument.visibilityState = 'hidden';
frameNow += 10000; frames.shift()();
smoothDocument.visibilityState = 'visible';
scrollListeners.visibilitychange();
frameNow += 16; frames.shift()();
assert(smoothList.scrollTop < 1, 'retorno de aba oculta não avança pelo tempo em segundo plano');
for (let i = 0; i < 300; i++) { frameNow += 16; frames.shift()(); }
const positionBeforeNew=smoothList.scrollTop;
smoothWindow.__tvReplaceMarkup(resultMarkup('2026-10-24', 4, 'fresh-score', frameNow));
assert(Math.abs(smoothList.scrollTop-positionBeforeNew)<1,'new result preserves cycle position');
assert(smoothList.nodes[0].classList.contains('tv-result-pinned'), 'placar novo fica fixo no topo da seção');
for (let i = 0; i < 100; i++) { frameNow += 16; frames.shift()(); }
assert(smoothList.nodes[0].classList.contains('tv-result-pinned'), 'mantém fixo até o ciclo alcançar o topo');
for (let i = 0; i < 1100; i++) { frameNow += 16; frames.shift()(); }
assert(!smoothList.nodes[0].classList.contains('tv-result-pinned'), 'ao retornar ao topo, jogo segue na posição normal sem mínimo arbitrário de tempo');
assert.equal(liveButton.attributes['aria-pressed'], 'true', 'heartbeat da página liga o botão');
assert.equal(window._tvLiveWindow, fakePopup, 'só página confirmada aparece como NO AR');
fakePopup.document.visibilityState = 'hidden';
childDocument.visibilityState = 'hidden';
childTick();
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'janela oculta desliga o indicador mesmo continuando aberta');
assert.equal(window._tvLiveWindow, null, 'renderizações da chave também veem a janela oculta como inativa');
fakePopup.document.visibilityState = 'visible';
childDocument.visibilityState = 'visible';
childTick();
assert.equal(liveButton.attributes['aria-pressed'], 'true', 'janela visível volta a indicar NO AR sem reabrir');
childOwner._findTournamentById = () => ({ ...t, name: 'Após recarregar' });
childTick();
assert.match(childRoot.innerHTML, /Após recarregar/, 'janela retoma o torneio quando a aba conclui o reload');
childWindow.opener = null;
childWindow.__tvLastSync = Date.now() - 11000;
childTick();
assert.equal(childWarning.hidden, false, 'janela avisa perda prolongada da conexão com a aba');
window._tvLiveToggle();
assert.equal(window._tvLiveRefresh, null, 'janela fechada solta o refresh em tempo real');
assert.equal(matchUnsubscribed, true, 'janela fechada encerra a assinatura dos jogos');
assert.equal(liveScoreUnsubscribed, true, 'janela fechada encerra a assinatura dos pontos');
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'fechar a página apaga o NO AR');
fakePopup.closed = false;
openNoAr({availLeft:1600,availTop:0,availWidth:1280,availHeight:720});
assert.equal(fakePopup.screenX,1600,'a janela abre na tela escolhida');
assert.doesNotMatch(popupHtml,/tv-fullscreen-action/,'janela reaberta também não oferece clique de tela cheia');
const reopenedGeneration = Number(popupHtml.match(/,gen=(\d+),origin=/)[1]);
assert(reopenedGeneration > childWindow.__tvGeneration, 'reabrir cria uma geração mais recente');
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'reabrir espera confirmação da nova página');
childHandlers.pagehide();
assert.equal(typeof window._tvLiveRefresh, 'function', 'pagehide da geração antiga não encerra a nova TV');
parentHandlers.message({ origin:'https://scoreplace.app', source:fakePopup,
  data:{ type:'scoreplace-tv-heartbeat', id:t.id, gen:reopenedGeneration, visible:true } });
assert.equal(liveButton.attributes['aria-pressed'], 'true', 'heartbeat da nova geração reativa o botão');
nowMs += 11000;
parentIntervals[0]();
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'heartbeat vencido desativa o indicador');
assert.equal(window._tvLiveWindow, null, 're-render da chave também verá estado inativo');
openNoAr();
const staleRecoveryGeneration = Number(popupHtml.match(/,gen=(\d+),origin=/)[1]);
assert.equal(openCalls, 3, 'clique sem heartbeat abre uma nova janela destacada');
assert(staleRecoveryGeneration > reopenedGeneration, 'recuperação substitui a geração anterior');
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'recuperação aguarda o novo heartbeat');
assert.equal(parentActiveIntervals.size, 2, 'só o monitor global e o refresh novo ficam ativos');
assert(parentActiveIntervals.has(parentIntervals.length), 'refresh antigo foi cancelado antes do novo');
childWindow.__tvGeneration = staleRecoveryGeneration;
childTick();
assert.equal(childIntervalClears, 1, 'script da geração antiga encerra seu único intervalo');
parentHandlers.message({ origin:'https://scoreplace.app', source:fakePopup,
  data:{ type:'scoreplace-tv-heartbeat', id:t.id, gen:reopenedGeneration, visible:true } });
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'heartbeat antigo não reativa a janela substituída');
parentHandlers.message({ origin:'https://scoreplace.app', source:fakePopup,
  data:{ type:'scoreplace-tv-heartbeat', id:t.id, gen:staleRecoveryGeneration, visible:true } });
assert.equal(liveButton.attributes['aria-pressed'], 'true', 'nova geração reativa a mesma janela');
const oldDocument = fakePopup.document;
Object.defineProperty(fakePopup, 'document', { configurable:true, get() { throw new Error('SecurityError'); } });
parentIntervals[0]();
assert.equal(liveButton.attributes['aria-pressed'], 'false', 'navegação cross-origin fica inativa sem lançar');
window._tvLiveRefresh();
assert.equal(window._tvLiveRefresh, null, 'refresh cross-origin interrompe o loop sem lançar');
Object.defineProperty(fakePopup, 'document', { configurable:true, writable:true, value:oldDocument });

const reloadHandlers = {}, reloadIntervals = [];
const reloadButton = { attributes:{}, style:{}, setAttribute(name,value){this.attributes[name]=value;} };
const reloadWindow = { location:{origin:'https://scoreplace.app'}, _currentBracketTournament:t,
  addEventListener(name,fn){reloadHandlers[name]=fn;} };
reloadWindow.ScoreplaceMatchDay = window.ScoreplaceMatchDay;
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/views/tv-live.js'), 'utf8'), {
  window:reloadWindow, document:{querySelectorAll:()=>[reloadButton]}, Date:TestDate, Number, String, Array, Set,
  setInterval:fn=>{reloadIntervals.push(fn);return reloadIntervals.length;}, clearInterval:()=>{} });
reloadHandlers.message({origin:'https://scoreplace.app',source:{name:'outra-janela',closed:false},
  data:{type:'scoreplace-tv-heartbeat',id:t.id,gen:reopenedGeneration,visible:true}});
assert.equal(!!reloadWindow._tvLiveWindow, false, 'após reload ignora heartbeat de janela com nome diferente');
reloadHandlers.message({origin:'https://scoreplace.app',source:fakePopup,
  data:{type:'scoreplace-tv-heartbeat',id:t.id,gen:reopenedGeneration,visible:true}});
assert.equal(reloadButton.attributes['aria-pressed'], 'true', 'após reload recupera a TV nomeada viva');
fakePopup.closed=false;
delete fakePopup.locationbar;
fakePopup.close();
reloadIntervals[0]();
assert.equal(reloadButton.attributes['aria-pressed'], 'false', 'após reload fechar a TV apaga o botão');
const liveSource = fs.readFileSync(path.join(root, 'js/views/tv-live.js'), 'utf8');
assert.doesNotMatch(popupHtml, /tv-fullscreen-action|about:blank/,
  'janela NO AR não oferece botão de tela cheia nem documento vazio');
assert.match(window._testOpenFeatures, /popup,width=600,height=500/,
  'NO AR abre a página própria antes do clique de escolha no popup');
assert.match(popupHtml, /root\.replaceChildren\.apply\(root,Array\.from\(draft\.childNodes\)\);fit\(\)/,
  'TV continua ajustando a grade após atualizar resultados e quadras');
assert.doesNotMatch(fs.readFileSync(path.join(root, 'js/views/tournaments.js'), 'utf8'), /window\._tvMode\(/,
  'ficha do torneio não exibe mais o modo antigo');
assert.doesNotMatch(fs.readFileSync(path.join(root, 'js/views/bracket-ui.js'), 'utf8'), /window\._tvMode =/,
  'implementação antiga removida');
const bracketSource = fs.readFileSync(path.join(root, 'js/views/bracket.js'), 'utf8');
const bracketClockStart = bracketSource.indexOf('window._spCourtClockHtml = function');
const bracketClockEnd = bracketSource.indexOf('// ─── Formação de duplas', bracketClockStart);
assert(bracketClockStart > 0 && bracketClockEnd > bracketClockStart, 'relógio da chave localizado');
let clockTick, clockNow = phaseBase + 45000;
const clockClasses = new Set(['sp-match-estimated-time', 'sp-match-phase-call']);
const clockParent = { title:'', querySelector: () => null, classList: {
  remove: (...names) => names.forEach(name => clockClasses.delete(name)),
  add: name => clockClasses.add(name)
} };
let courtLocked = false, okLocked = false;
const courtControl = { value:'Quadra 4', closest: () => ({ replaceWith: () => { courtLocked = true; } }) };
const okControl = { replaceWith: () => { okLocked = true; } };
const courtRow = { querySelector: selector => selector.includes('select') ? (courtLocked ? null : courtControl) : (okLocked ? null : okControl) };
const clockNode = { textContent:'', getAttribute: name => ({
  'data-start-ms': String(phaseBase), 'data-call-min':'1', 'data-warmup-min':'1', 'data-game-min':'1'
})[name], closest: selector => selector === '.sp-match-operational' ? courtRow : clockParent };
const bracketClockWindow = { ScoreplaceMatchTiming: timingCore, _safeHtml: String };
vm.runInNewContext(bracketSource.slice(bracketClockStart, bracketClockEnd), {
  window:bracketClockWindow, document:{ querySelectorAll: () => [clockNode], createElement: () => ({}) },
  Date:{ now: () => clockNow, parse: Date.parse }, setInterval: callback => { clockTick = callback; return 1; },
  Number, String
});
const clockHtml = bracketClockWindow._spCourtClockHtml(phaseBase, phaseTournament, clockNow);
assert.match(clockHtml, /sp-match-phase-call.*sp-match-clock-label">Chamado<.*sp-match-call-timer[^>]*>00:00:45/, 'chave nasce com fase e hora idênticas ao NO AR');
assert.doesNotMatch(clockHtml, /Reiniciar etapa do relógio|Próxima etapa do relógio/,
  'sem controles, o relógio não mostra REW nem FF');
const organizerClockHtml = bracketClockWindow._spCourtClockHtml(phaseBase, phaseTournament, clockNow, 'sb_tour', 'match-1', true);
const rewPosition = organizerClockHtml.indexOf('Reiniciar etapa do relógio');
const labelPosition = organizerClockHtml.indexOf('sp-match-clock-label">Chamado');
const ffPosition = organizerClockHtml.indexOf('Próxima etapa do relógio');
const timerPosition = organizerClockHtml.indexOf('>00:00:45</span>');
assert(rewPosition >= 0 && rewPosition < labelPosition && labelPosition < ffPosition && ffPosition < timerPosition,
  'no card do organizador: REW, fase, FF e HH:MM:SS');
const clockIcons = organizerClockHtml.match(/<svg[^>]*>[\s\S]*?<\/svg>/g) || [];
assert.equal(clockIcons.length, 2, 'os dois controles usam ícones');
assert(clockIcons.every(icon => /aria-hidden="true"/.test(icon) && /currentColor/.test(icon) && !/#[0-9a-f]{3,8}/i.test(icon)),
  'ícones decorativos usam a cor do tema');
const overdueClockHtml = bracketClockWindow._spCourtClockHtml(phaseBase, phaseTournament,
  phaseBase + 210000, 'sb_tour', 'match-1', true);
assert.doesNotMatch(overdueClockHtml, /Próxima etapa do relógio/,
  'FF desaparece quando o jogo já está atrasado');
assert(!courtLocked && !okLocked, 'quadra e OK permanecem editáveis durante a chamada');
for (const [seconds, label, colorClass] of [
  [90, 'Aquecimento 00:00:30', 'sp-match-phase-warmup'],
  [150, 'Tempo de jogo 00:00:30', 'sp-match-phase-game'],
  [210, 'Atrasado 00:01:30', 'sp-match-phase-overdue']
]) {
  clockNow = phaseBase + seconds * 1000;
  clockTick();
  assert.equal(clockNode.textContent, label.split(' ').at(-1), 'chave atualiza ' + label);
  assert(clockClasses.has(colorClass), 'chave atualiza a cor para ' + colorClass);
}
assert(courtLocked && okLocked, 'quadra e OK deixam de ser controles ao iniciar aquecimento');
const htmlSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert(htmlSource.indexOf('js/domain/match-timing.js') < htmlSource.indexOf('js/views/bracket.js') &&
  htmlSource.indexOf('js/views/bracket.js') < htmlSource.indexOf('js/views/tv-live.js'),
  'módulo de fases carrega antes da chave e do NO AR');
assert.match(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), /'\/js\/domain\/match-timing\.js'/,
  'relógio compartilhado está no precache para a chave funcionar offline');
assert.match(popupHtml, /\.tv-theme \.tv-qr-brand\{background:#fff;color:#111;/,
  'legenda do QR usa texto preto sobre fundo branco mesmo com o tema do torneio');
if (process.env.SP_TV_CAPTURE) fs.writeFileSync(process.env.SP_TV_CAPTURE,
  popupHtml.replace('<div id="tv-root"></div>', '<div id="tv-root">' + window._tvLiveBodyHtml(snapshot) + '</div>'));
if (process.env.SP_TV_CAPTURE_QUARTET_LIVE) fs.writeFileSync(process.env.SP_TV_CAPTURE_QUARTET_LIVE,
  popupHtml.replace('<div id="tv-root"></div>', '<div id="tv-root">' + window._tvLiveBodyHtml(calledQueueBoard) + '</div>'));
if (process.env.SP_TV_CAPTURE_CUSTOM) {
  const customTournament = { ...t, tvLayout: window.ScoreplaceTvLayout.defaults() };
  const customSnapshot = window._tvLiveBuildSnapshot(customTournament, Date.parse('2026-10-22T21:02:10Z'));
  fs.writeFileSync(process.env.SP_TV_CAPTURE_CUSTOM,
    popupHtml.replace('<div id="tv-root"></div>', '<div id="tv-root">' + window._tvLiveBodyHtml(customSnapshot) + '</div>'));
}
if (process.env.SP_TV_CAPTURE_CAMIS) fs.writeFileSync(process.env.SP_TV_CAPTURE_CAMIS,
  popupHtml.replace('<div id="tv-root"></div>', '<div id="tv-root">' + camisHtml + '</div>'));
assert.equal(require('node:crypto').createHash('sha256').update(window._tvLiveBodyHtml(snapshot)).digest('hex'),
  'cb55d41e655674c8bd9910bd7ffe45da060fdc004e0f464805a22fdf6b40a93c','Neon HTML includes the approved empty-court header without fullscreen control');
assert.equal(require('node:crypto').createHash('sha256').update(camisHtml).digest('hex'),
  'b6ccbdd97bbd69fd22e1fd3132ecc2128643d969abeb12d902d6db12efff4c18','Rei/Rainha HTML includes the approved empty-court header without fullscreen control');
{
  const real=require('./render-harness').window;
  window._super8StandingsGroups=real._super8StandingsGroups;
  window._computeMonarchStandings=real._computeMonarchStandings;
  window._phaseClassifiedCount=real._phaseClassifiedCount;
  const assignments=[['B1','Categoria B',1,1,[1,2]],['B2','Categoria B',2,2,[1,2]],['C1','Categoria C',1,1,[3,4]],['C2','Categoria C',2,1,[5,6]],['C3','Categoria C',3,2,[3,4]],['C4','Categoria C',4,2,[5,6]]]
    .map(([label,category,groupNumber,entry,courts])=>({label,category,groupNumber,entry,courts,phaseIndex:0}));
  const super8={id:'super8-six-courts',name:'Super 8',courtCount:6,courtNames:['Areia A','Areia B','Areia C','Areia D','Areia E','Areia F'],
    phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',rotationCategoryRules:['Categoria B','Categoria C'].map(category=>({category,groupFormation:{mode:'size',value:8}}))}}],
    scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:assignments}},matches:[]};
  super8.rankingPrimary='wins';super8.tiebreakers=['saldo_games','confronto_direto'];
  super8.phases.push({kind:'elimination',source:{mapping:[{dest:'main',rankFrom:1,rankTo:2}],qualificationCategoryRules:[{category:'Categoria B',perGroup:4},{category:'Categoria C',perGroup:2}]}});
  assignments.forEach(row=>{for(let round=1;round<=7;round++)for(let lane=0;lane<2;lane++) {
    const names=Array.from({length:8},(_,i)=>row.label+' player'+i);
    super8.matches.push({id:row.label+'-'+round+'-'+lane,isMonarch:true,phaseIndex:0,category:row.category,groupIdx:row.groupNumber-1,
      scheduledGroupLabel:row.label,round,scheduledGameNumber:super8.matches.length+1,
      p1:names.slice(lane*4,lane*4+2).join(' / '),p2:names.slice(lane*4+2,lane*4+4).join(' / '),
      team1:names.slice(lane*4,lane*4+2),team2:names.slice(lane*4+2,lane*4+4),
      team1Uids:names.slice(lane*4,lane*4+2),team2Uids:names.slice(lane*4+2,lane*4+4),
      ...(row.entry===1 && round===1?{court:super8.courtNames[row.courts[lane]-1],courtCalledAt:'2026-10-22T21:00:00Z',scoreP1:2,scoreP2:1}:{})});
  }});
  const idle={...super8,matches:super8.matches.map(({court,courtCalledAt,startedAt,...game})=>game)};
  {
    vm.runInContext(fs.readFileSync(path.join(root,'js/domain/group-alternation.js'),'utf8'),context);
    real.ScoreplaceGroupAlternation=window.ScoreplaceGroupAlternation;
    const fast=JSON.parse(JSON.stringify(super8));
    fast.phases[0].classification.rotationCategoryRules.forEach(rule=>rule.groupAlternation=true);
    fast.matches.forEach(m=>{
      const row=assignments.find(r=>r.label===m.scheduledGroupLabel);
      m.scheduledGameNumber=(m.round-1)*12+(row.entry-1)*6+assignments.filter(r=>r.entry===row.entry).indexOf(row)*2+Number(m.id.slice(-1))+1;
      m.scheduledAt=new Date(Date.parse('2026-10-22T21:00:00Z')+((m.round-1)*2+row.entry-1)*35*60000).toISOString();
    });
    const released=fast.matches.find(m=>m.id==='C2-1-0');
    Object.assign(released,{winner:released.p1,scoreP1:7,scoreP2:0,resultAt:'2026-10-22T21:04:00Z'});
    Object.assign(fast.matches.find(m=>m.id==='B2-1-0'),{court:'Areia E',courtCalledAt:'2026-10-22T21:05:00Z'});
    const originalStandingsGroups=window._super8StandingsGroups;
    window._super8StandingsGroups=(t,subset)=>subset.length===t.matches.length
      ? originalStandingsGroups(t,subset) : [];
    const board=window._tvLiveBuildSnapshot(fast,Date.parse('2026-10-22T21:06:00Z'));
    window._super8StandingsGroups=originalStandingsGroups;
    assert(board.courts[0].fast8Groups.every(group=>group.standings.length===8),
      'Fast 8 calcula a classificação pelo elenco canônico mesmo quando as partidas da quadra são apenas um subconjunto');
    assert(!board.courts.some(c=>c.super8Group || c.super8GroupMember));
    const externalFast=JSON.parse(JSON.stringify(fast));
    externalFast.id='external-fast8-board';
    externalFast.externalOfficialDraw={schema:2};
    externalFast.tvLayout=window.ScoreplaceTvLayout.groupVariantPreset();
    externalFast.scheduleWindow.officialCallPolicy={schema:1};
    externalFast.matches.forEach(game=>{
      delete game.court;delete game.courtCalledAt;delete game.startedAt;
      delete game.winner;delete game.resultAt;delete game.scoreP1;delete game.scoreP2;
      game.scheduledAt='2026-10-22T23:00:00Z';
    });
    const externalCandidates=[externalFast.matches.find(m=>m.id==='B1-1-0'),
      externalFast.matches.find(m=>m.id==='C1-1-0'),externalFast.matches.find(m=>m.id==='B2-1-0')];
    externalCandidates.forEach((game,index)=>Object.assign(game,{
      scheduledAt:'2026-10-22T21:00:00Z',scheduledCourt:index===0?'Areia A':index===1?'Areia C':'Areia B',
      scheduledGameNumber:index===0?90:index===1?1:2,officialGameNumber:index===0?30:index===1?1:2}));
    externalCandidates[2].court='Areia F';
    const previousSelection=window._bracketOperationsSelect;
    window._bracketOperationsSelect=()=>({next:externalCandidates[0],queue:externalCandidates.slice().reverse(),active:[],pending:[]});
    const externalBoard=window._tvLiveBuildSnapshot(externalFast,Date.parse('2026-10-22T20:59:00Z'));
    window._bracketOperationsSelect=previousSelection;
    assert.equal(externalBoard.groupVariant,true,'layout salvo mantém os grupos na TV externa');
    assert(externalBoard.courts[0].fast8Groups?.length,'painel de grupos permanece no sorteio externo');
    assert(!externalBoard.courts.some(card=>card.super8GroupMember),'grupo não aparece duplicado nas quadras');
    assert.equal(externalBoard.nextGames[0].number,externalCandidates[0].scheduledGameNumber,'primeira chamada do painel fica fixada');
    assert.equal(externalBoard.nextGames[0].fast8,undefined,'fila externa não recebe o selo Fast 8');
    assert.deepEqual(Array.from(externalBoard.nextGames.slice(1,3),game=>game.number),
      [externalCandidates[2].scheduledGameNumber,externalCandidates[1].scheduledGameNumber],
      'após o jogo fixado, horário e quadra prevalecem sobre número oficial e técnico');
    const previousPreview=window.ScoreplaceScheduledEliminationPreview.build;
    window.ScoreplaceScheduledEliminationPreview.build=()=>[{
      tileId:'future-final',number:119,officialNumber:119,category:'Categoria B',phaseIndex:1,stage:'Final',
      a:'Vencedor G1',b:'Vencedor G2',blocked:true,court:2,scheduledAt:Date.parse('2026-10-22T21:30:00Z')
    }];
    const previewBoard=window._tvLiveBuildSnapshot(externalFast,Date.parse('2026-10-22T20:59:00Z'));
    window.ScoreplaceScheduledEliminationPreview.build=previousPreview;
    assert.equal(previewBoard.nextGames[0].number,externalCandidates[0].scheduledGameNumber,
      'chamada operacional fica na frente mesmo com final prevista');
    assert.equal(previewBoard.nextGames[3].number,119,
      'final com horário numérico entra entre classificatórias pelo horário');
    assert.equal(previewBoard.nextGames[3].blocked,true,'final prevista permanece sem chamada');
    assert.equal(previewBoard.nextGames[3].a,'Vencedor G1',
      'TV conserva a origem do primeiro lado enquanto a final é prevista');
    assert.equal(previewBoard.nextGames[3].b,'Vencedor G2',
      'TV conserva a origem do segundo lado enquanto a final é prevista');
    const externalPlain={...externalFast,id:'external-fast8-plain',tvLayout:null};
    const externalPlainBoard=window._tvLiveBuildSnapshot(externalPlain,Date.parse('2026-10-22T20:59:00Z'));
    assert.equal(externalPlainBoard.groupVariant,false,'Fast 8 externo sem layout de grupo mantém o quadro comum');
    assert(!externalPlainBoard.courts[0].fast8Groups,'quadro comum não muda apenas por existir Fast 8');
    assert(!window._tvLiveBodyHtml(externalPlainBoard).includes('tv-fast8-board'),
      'HTML das quadras externas comuns não troca para o painel Fast 8');
    assert.deepEqual(Array.from(externalPlainBoard.nextGames.slice(0,3),game=>game.number),[90,2,1],
      'sem layout de grupo, a TV também ordena após a primeira chamada por horário e quadra');
    assert.equal(board.nextGames.length,12,'seis quadras anunciam doze jogos, incluindo o fixado');
    assert.equal(board.nextGames[0].number,board.nextGame.number);
    assert.equal(new Set(board.nextGames.map(g=>g.number)).size,12,'sem repetição na janela');
    const beforePreview=window.ScoreplaceScheduledEliminationPreview.build;
    const boundary=JSON.parse(JSON.stringify(fast));
    boundary.matches.forEach((game,index)=>{
      delete game.court;delete game.courtCalledAt;delete game.startedAt;
      if(index<73)Object.assign(game,{winner:game.p1,scoreP1:7,scoreP2:0,resultAt:'2026-10-22T21:04:00Z'});
      else for(const key of ['winner','scoreP1','scoreP2','resultAt'])delete game[key];
    });
    window.ScoreplaceScheduledEliminationPreview.build=()=>[{number:85,officialNumber:85,category:'Categoria B',
      phaseIndex:1,stage:'Final',a:'Vencedor do Grupo G1',b:'Vencedor do Grupo G2',blocked:true,
      scheduledAt:Date.parse('2026-10-22T23:00:00Z'),court:1}];
    const atBoundary=window._tvLiveBuildSnapshot(boundary,Date.parse('2026-10-22T21:06:00Z'));
    assert.equal(atBoundary.nextGames.length,12,'seis quadras mantêm a janela de doze posições');
    assert.equal(atBoundary.nextGames[11].number,85,'a final entra exatamente na última vaga da janela');
    const outside=JSON.parse(JSON.stringify(boundary));
    const earlier=outside.matches[72];
    for(const key of ['winner','scoreP1','scoreP2','resultAt'])delete earlier[key];
    const beforeBoundary=window._tvLiveBuildSnapshot(outside,Date.parse('2026-10-22T21:06:00Z'));
    assert(!beforeBoundary.nextGames.some(game=>game.number===85),'a final não aparece antes da janela');
    window.ScoreplaceScheduledEliminationPreview.build=beforePreview;
    const two=JSON.parse(JSON.stringify(fast));two.id='two-court-fast8';two.courtCount=2;two.courtNames=two.courtNames.slice(0,2);
    two.matches=two.matches.filter(m=>m.category==='Categoria B');
    two.scheduleWindow.interleavedPlan.groupAssignments=two.scheduleWindow.interleavedPlan.groupAssignments.filter(g=>g.category==='Categoria B');
    two.phases[0].classification.rotationCategoryRules=two.phases[0].classification.rotationCategoryRules.filter(g=>g.category==='Categoria B');
    two.matches.forEach(m=>{for(const k of ['court','courtCalledAt','startedAt','winner','resultAt','scoreP1','scoreP2'])delete m[k];});
    const twoCourts=window._tvLiveBuildSnapshot(two,Date.parse('2026-10-22T21:06:00Z'));
    assert.equal(twoCourts.nextGames.length,4,'duas quadras anunciam quatro jogos');
    assert.deepEqual(Array.from(twoCourts.nextGames,g=>g.number),[1,2,7,8],'limite preserva ordem do plano válido para duas quadras');
    const few=JSON.parse(JSON.stringify(fast));few.matches=few.matches.filter(m=>m.courtCalledAt || m.id==='B2-1-1');
    const fewBoard=window._tvLiveBuildSnapshot(few,Date.parse('2026-10-22T21:06:00Z'));
    assert(fewBoard.nextGames.length<=1,'não inventa jogos para completar a janela');
    assert.equal(board.courts[4].fast8Group,'B2','primeira quadra livre recebe outro grupo sem prendê-lo ao par original');
    assert.equal(board.courts[0].fast8Groups.length,6);
    const roundProgress=JSON.parse(JSON.stringify(fast));
    roundProgress.matches.filter(m=>m.scheduledGroupLabel==='B1' && (m.round<=2 || (m.round===3 && m.id.endsWith('-0'))))
      .forEach(m=>Object.assign(m,{winner:m.p1,scoreP1:7,scoreP2:0,resultAt:'2026-10-22T21:04:00Z'}));
    const progressSnapshot=window._tvLiveBuildSnapshot(roundProgress,Date.parse('2026-10-22T21:06:00Z'));
    const progressGroups=progressSnapshot.courts[0].fast8Groups;
    assert.equal(progressGroups.find(g=>g.label==='B1').completedRound,2,'jogo isolado da rodada 3 não conclui a rodada');
    assert.equal(progressGroups.find(g=>g.label==='B2').completedRound,0,'cada grupo conta apenas os próprios resultados');
    assert.match(window._tvLiveBodyHtml(progressSnapshot),/Grupo B1<\/h3><small>· Categoria B \(2\/7\)<\/small>/);
    const transition=JSON.parse(JSON.stringify(fast));transition.id='fast8-elimination-transition';
    transition.matches.forEach(m=>{
      delete m.court;delete m.courtCalledAt;
      if(m.scheduledGameNumber<84)Object.assign(m,{winner:m.p1,scoreP1:7,scoreP2:0,resultAt:'2026-10-22T21:04:00Z'});
      else Object.assign(m,{court:'Areia F',courtCalledAt:'2026-10-22T21:05:00Z'});
    });
    for(let i=0;i<6;i++)transition.matches.push({id:'elim-'+i,phaseIndex:1,round:i<4?1:2,
      category:i%2?'Categoria C':'Categoria B',scheduledGameNumber:85+i,
      scheduledAt:new Date(Date.parse('2026-10-22T22:00:00Z')+i*60000).toISOString(),p1:'TBD',p2:'TBD'});
    const transitionBoard=window._tvLiveBuildSnapshot(transition,Date.parse('2026-10-22T21:06:00Z'));
    assert.deepEqual(Array.from(transitionBoard.nextGames,g=>g.number),[85,86,87,88,89,90],
      'após a última chamada classificatória, semifinais e finais já numeradas continuam anunciadas');
    assert(transitionBoard.nextGames.every(g=>g.blocked),'semifinais sem as duas duplas continuam bloqueadas');
    assert.equal(transitionBoard.courts[0].fast8Groups.length,6,'classificações dos grupos permanecem na transição');
    assert.match(window._tvLiveBodyHtml(transitionBoard),/tv-upcoming-pinned[^]*JOGO 85/);
    const finalBoard=JSON.parse(JSON.stringify(transitionBoard));
    finalBoard.tournamentComplete=true;
    finalBoard.nextGames=[];
    finalBoard.finalPlacements=[{category:'Categoria B',entries:[{pos:1,name:'Campeã B'}]},
      {category:'Categoria C',entries:[{pos:1,name:'Campeã C'}]}];
    const finalHtml=window._tvLiveBodyHtml(finalBoard);
    assert.match(finalHtml,/CLASSIFICAÇÃO FINAL DO TORNEIO[^]*Campeã B[^]*Campeã C/);
    assert.match(finalHtml,/Torneio encerrado/);
    assert.doesNotMatch(finalHtml,/class="tv-fast8-board"/);
    const completed=JSON.parse(JSON.stringify(transition));completed.currentPhaseIndex=1;
    completed.phases[1].thirdPlacePolicy='optional_super8';completed.phases[1].thirdPlace=false;
    completed.matches.forEach(m=>Object.assign(m,{winner:m.p1,scoreP1:7,scoreP2:0,resultAt:'2026-10-22T23:00:00Z'}));
    completed.matches.push({id:'unused-third',label:'BUI.THIRDPLACEMATCH',phase:'thirdplace',p1:'TBD',p2:'TBD'});
    const completedBoard=window._tvLiveBuildSnapshot(completed,Date.parse('2026-10-22T23:05:00Z'));
    assert.equal(completedBoard.tournamentComplete,true,'marcador sem número não impede a classificação final');
    assert.equal(completedBoard.nextGames.length,0,'nenhuma partida fantasma permanece após as finais');
    const cultTemplate=window.ScoreplaceTvLayout.eventDayPreset();
    const cultDuring=window._tvLiveBuildSnapshot({...transition,tvLayout:cultTemplate},Date.parse('2026-10-22T21:06:00Z'));
    const originalFinalPlacements=window._categoryFinalPlacements;
    window._categoryFinalPlacements=()=>[{category:'Categoria B',entries:[{pos:1,name:'Campeã B'}]}];
    const cultFinished=window._tvLiveBuildSnapshot({...completed,tvLayout:cultTemplate},Date.parse('2026-10-22T23:05:00Z'));
    window._categoryFinalPlacements=originalFinalPlacements;
    assert.equal(cultDuring.tournamentComplete,false,'template CULT mantém a primeira tela durante o torneio');
    assert.match(window._tvLiveBodyHtml(cultDuring),/class="tv-fast8-board"/);
    assert.equal(cultFinished.tournamentComplete,true,'template CULT salvo reconhece o encerramento automaticamente');
    const cultFinishedHtml=window._tvLiveBodyHtml(cultFinished);
    assert.match(cultFinishedHtml,/class="tv-final-board"[^>]*><h2>CLASSIFICAÇÃO FINAL[^]*Campeã B/);
    assert.match(cultFinishedHtml,/tv-custom-results[^]*ÚLTIMOS RESULTADOS/);
    assert.match(cultFinishedHtml,/tv-custom-upcoming[^]*PRÓXIMOS JOGOS/);
    assert.deepEqual([cultFinished.tvLayout.sections.results.x,cultFinished.tvLayout.sections.upcoming.x],[67,67],
      'a segunda tela do CULT conserva os resultados e próximos jogos à direita');
    // Próximo 12: a cauda nunca volta aos jogos 7–11 de outras quadras.
    const forward=JSON.parse(JSON.stringify(fast));forward.id='forward-tv-window';
    forward.matches.forEach(m=>{for(const key of ['winner','resultAt','court','courtCalledAt','startedAt','courtClockBaseAt','scoreP1','scoreP2'])delete m[key];
      if(m.scheduledGameNumber<=6){m.winner=m.p1;m.resultAt='2026-10-22T21:01:00Z';}});
    const normal=JSON.parse(JSON.stringify(forward));
    normal.matches.filter(m=>m.scheduledGameNumber>=7&&m.scheduledGameNumber<=11).forEach(m=>Object.assign(m,{court:normal.courtNames[m.scheduledGameNumber-7],courtCalledAt:'2026-10-22T21:02:00Z'}));
    const readForward=t=>window._tvLiveBuildSnapshot(t,Date.parse('2026-10-22T21:06:00Z'));
    const numbers=snap=>Array.from(snap.nextGames,m=>m.number);
    // AA CC DD, depois B1 em outra quadra: B2 continua à frente de F.
    const grade=JSON.parse(JSON.stringify(fast));grade.id='grade-tv-ordered';
    grade.matches.forEach(m=>{for(const key of ['winner','resultAt','court','courtCalledAt','startedAt','courtClockBaseAt','scoreP1','scoreP2','courtReleasedAt'])delete m[key];
      if(m.scheduledGameNumber<=6)Object.assign(m,{court:grade.courtNames[m.scheduledGameNumber-1],courtCalledAt:'2026-10-22T21:00:00Z'});
      if(m.scheduledGameNumber===1||m.scheduledGameNumber===5)m.courtReleasedAt='2026-10-22T21:04:00Z';
      if(m.scheduledGameNumber===7)Object.assign(m,{court:grade.courtNames[0],courtCalledAt:'2026-10-22T21:05:00Z'});
    });
    const savedHelpers=Object.fromEntries(['_bracketOperationsSelect','_bracketCourtReleased','_bracketCourtReleaseCache','_bracketCourtPostponed','_bracketCourtPostponedReady','_bracketPostponedOrder'].map(k=>[k,window[k]]));
    const savedContext=Object.fromEntries(['_bracketOperationsGroup','_matchCardTimestamp'].map(k=>[k,{own:Object.prototype.hasOwnProperty.call(context,k),value:context[k]}]));
    try {
    const gradeReleased=Object.fromEntries(grade.matches.filter(m=>m.courtReleasedAt).map(m=>[m.id,m.courtReleasedAt]));
    window._bracketCourtReleased=()=>gradeReleased;window._bracketCourtReleaseCache={[grade.id]:{released:gradeReleased,lastReleasedByCourt:{[grade.courtNames[4]]:{releasedAt:'2026-10-22T21:04:00Z'}}}};
    delete window._bracketOperationsSelect;
    const gradeBefore=JSON.stringify(grade),gradeFallback=readForward(grade);
    assert.equal(gradeFallback.nextGame.number,8,'fallback anuncia segundo B, não F da quadra liberada');
    assert.deepEqual(numbers(gradeFallback),Array.from({length:12},(_,i)=>i+8));
    context._bracketOperationsGroup=()=>null;context._matchCardTimestamp=v=>Date.parse(v)||0;
    window._bracketCourtPostponed=()=>[];window._bracketCourtPostponedReady=()=>[];window._bracketPostponedOrder=list=>list;
    const selectStart=bracketSource.indexOf('window._bracketOperationsSelect = function'),selectEnd=bracketSource.indexOf('\nfunction _bracketReconcileOperationalOrder(',selectStart);
    vm.runInContext(bracketSource.slice(selectStart,selectEnd),context);
    assert.equal(window._bracketOperationsSelect(grade).next.scheduledGameNumber,8,'seletor real segue grade');
    assert.deepEqual(numbers(readForward(grade)),numbers(gradeFallback),'controle real e fallback anunciam os mesmos doze jogos');
    assert.equal(JSON.stringify(grade),gradeBefore);
    } finally {
    for(const [key,value] of Object.entries(savedHelpers)){if(value===undefined)delete window[key];else window[key]=value;}
    for(const [key,state] of Object.entries(savedContext)){if(state.own)context[key]=state.value;else delete context[key];}
    }

    assert.deepEqual(numbers(readForward(normal)),Array.from({length:12},(_,i)=>i+12),'12 seguido de 13–23, sem reanunciar os ativos');
    // Os jogos antigos já saíram da quadra e aguardam placar, não nova chamada.
    forward.matches.filter(m=>m.scheduledGameNumber>=7&&m.scheduledGameNumber<=11).forEach(m=>Object.assign(m,{courtCalledAt:'2026-10-22T21:01:00Z',courtReleasedAt:'2026-10-22T21:02:00Z'}));
    for(let i=0;i<5;i++)forward.matches.push({id:'holder-'+i,category:'Outra',phaseIndex:0,p1:'Holder '+i+' A',p2:'Holder '+i+' B',court:forward.courtNames[i],courtCalledAt:'2026-10-22T21:02:00Z'});
    const unchanged=JSON.stringify(forward),fallback=readForward(forward);
    assert.equal(fallback.nextGame.number,12,'quadra livre escolhe 12 mesmo com antigos ainda na fila');
    assert.deepEqual(numbers(fallback),Array.from({length:12},(_,i)=>i+12),'fallback sem seletor começa na âncora, não no início de waiting');
    assert.equal(JSON.stringify(forward),unchanged,'previsão não muda partidas nem a grade');
    const target=forward.matches.find(m=>m.scheduledGameNumber===12);
    window._bracketOperationsSelect=()=>({fast8:{},next:target,queue:forward.matches.filter(m=>m.scheduledGameNumber>6),active:[],pending:[],waitingForTie:false});
    const operational=readForward(forward);
    assert.deepEqual(numbers(operational),Array.from({length:12},(_,i)=>i+12),'âncora do controle vence a ordenação da projeção');
    const host=window._tvLiveBodyHtml(operational).split('<section class="tv-upcoming')[1].split('</section>')[0];
    assert.deepEqual(Array.from(host.matchAll(/<small>JOGO (\d+)/g),m=>Number(m[1])),Array.from({length:12},(_,i)=>i+12),'HTML mantém ordem e 12 artigos incluindo fixado');
    window._bracketOperationsSelect=()=>({fast8:{},next:forward.matches.find(m=>m.scheduledGameNumber===14),queue:forward.matches.filter(m=>m.scheduledGameNumber>6),active:[],pending:[],waitingForTie:false});
    assert.deepEqual(numbers(readForward(forward)),Array.from({length:12},(_,i)=>i+14),'controle aponta14 enquanto fallback seria12: TV segue14');
    const issued=forward.matches.find(m=>m.scheduledGameNumber===15);
    window._bracketOperationsSelect=()=>({fast8:{},next:target,queue:forward.matches.filter(m=>m.scheduledGameNumber>6),active:[issued],pending:[],waitingForTie:false});
    assert.deepEqual(numbers(readForward(forward)),[12,13,14,16,17,18,19,20,21,22,23,24],'ID ativo no controle não volta pela projeção');
    window._bracketOperationsSelect=()=>({fast8:{},next:null,queue:forward.matches,active:[],pending:[],waitingForTie:true});
    assert.equal(readForward(forward).nextGames.length,0,'aguardando desempate não reinicia waiting');
    delete window._bracketOperationsSelect;
    const noPlanned=JSON.parse(JSON.stringify(forward));noPlanned.matches.forEach(m=>{if(m.scheduledGameNumber){m._gameNum=m.scheduledGameNumber;delete m.scheduledGameNumber;}});
    assert.deepEqual(numbers(readForward(noPlanned)),Array.from({length:12},(_,i)=>i+12),'mesmo horário usa número visível quando não há scheduledGameNumber');
    const compare=window.ScoreplaceGroupAlternation.compareQueue;delete window.ScoreplaceGroupAlternation.compareQueue;
    assert.doesNotThrow(()=>readForward(forward),'bundle incompleto não derruba a TV');window.ScoreplaceGroupAlternation.compareQueue=compare;
    const counted=JSON.parse(JSON.stringify(fast));counted.maxParticipantsByCategory={};
    counted.phases[0].classification.rotationCategoryRules.forEach(rule=>{
      const count=counted.scheduleWindow.interleavedPlan.groupAssignments.filter(row=>row.category===rule.category).length;
      rule.groupFormation={mode:'count',value:count};counted.maxParticipantsByCategory[rule.category]=count*8;
    });
    const countBoard=window._tvLiveBuildSnapshot(counted,Date.parse('2026-10-22T21:06:00Z'));
    assert.equal(countBoard.courts[0].fast8Groups.length,6,'quantidade de grupos mantém o painel e as classificações');
    assert(countBoard.courts[0].fast8Groups.every(g=>g.standings.length===8));
    const mixed=JSON.parse(JSON.stringify(fast));mixed.phases[0].classification.rotationCategoryRules[1].groupAlternation=false;
    const mixedBoard=window._tvLiveBuildSnapshot(mixed,Date.parse('2026-10-22T21:06:00Z'));
    assert.equal(mixedBoard.courts[0].fast8Groups.length,6,'categoria normal mantém todos os grupos e classificações no painel misto');
    assert(mixedBoard.courts.some(c=>c.fast8Group==='C1'),'quadra da categoria normal mostra seu grupo atual');
    assert(board.courts[0].fast8Groups.every(g=>g.standings.length===8),'todas as classificações exibem oito atletas próprios');
    const html=window._tvLiveBodyHtml(board);
    assert.equal((html.match(/class="tv-fast8-court tv-fast8-active/g)||[]).length,6);
    assert.equal((html.match(/class="tv-fast8-standing"/g)||[]).length,6);
    assert.match(html,/Areia E · Grupo B2/);
    assert.equal((html.match(/class="tv-fast8-player-name"/g)||[]).length,24,'os quatro atletas aparecem em cada uma das seis quadras');
    assert.equal((html.match(/data-tv-court-clock/g)||[]).length,6,'Fast 8 marca os seis cronômetros de quadra');
    assert.doesNotMatch(html,/Areia A e Areia B/);
    assert.match(html,/tv-upcoming-pinned/);
    assert.doesNotMatch(html,/tv-upcoming-blocked|tv-series-player-busy|tv-super8-busy-label/);
    assert.match(html,/Areia [A-F]/);
    assert.doesNotMatch(html,/Próxima quadra livre/);
    const hidden=JSON.parse(JSON.stringify(board));
    Object.assign(hidden.tvLayout.card,{court:false,number:false,category:false,players:false,score:false,timer:false});
    const hiddenHtml=window._tvLiveBodyHtml(hidden).split('<div class="tv-fast8-courts">')[1].split('<div class="tv-fast8-rankings">')[0];
    assert.doesNotMatch(hiddenHtml,/<h2>[^<]*Areia|>JOGO |class="tv-fast8-players"|<strong>/,'Fast 8 preserva as opções de visibilidade dos cards');

    assert.equal(board.nextGame.number,fast.matches.find(m=>m.id==='B2-1-1').scheduledGameNumber);
    if (process.env.SP_TV_CAPTURE_FAST8) fs.writeFileSync(process.env.SP_TV_CAPTURE_FAST8,
      popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+html+'</div>'));
  }
  const groupLabels=snap=>Array.from(snap.courts.filter(c=>c.super8Group),c=>c.super8Group.label);
  const idleSnapshot=window._tvLiveBuildSnapshot(idle);
  assert.deepEqual(groupLabels(idleSnapshot),['B1','C1','C2'],'Super8 groups exist before any court is called');
  assert.equal(idleSnapshot.eventBoard,true);
  assert.equal(idleSnapshot.tvLayout.sections.rankings.visible,false,'Super8 operational board has no rankings pane');
  assert(idleSnapshot.tvLayout.sections.results.y < idleSnapshot.tvLayout.sections.upcoming.y,'results above upcoming');
  assert(idleSnapshot.tvLayout.sections.courts.x < idleSnapshot.tvLayout.sections.results.x,'courts on the left');
  assert.doesNotMatch(window._tvLiveBodyHtml(idleSnapshot),/class="tv-rankings"/);
  const reordered=window._tvLiveBuildSnapshot({...idle,scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:[...assignments].reverse()}}});
  assert.deepEqual(groupLabels(reordered),['B1','C1','C2'],'entry number wins over array order');
  const secondEntry={...idle,matches:idle.matches.map(game=>assignments.some(row=>row.entry===1 && row.label===game.scheduledGroupLabel)
    ? {...game,winner:game.p1,scoreP1:4,scoreP2:3,resultAt:'2026-10-22T21:00:00Z'} : game)};
  assert.deepEqual(groupLabels(window._tvLiveBuildSnapshot(secondEntry)),['B2','C3','C4'],'completed entry yields to next pending group');
  const laterActive={...idle,matches:idle.matches.map(game=>game.id==='B2-1-0'?{...game,court:'Areia A',courtCalledAt:'2026-10-22T21:00:00Z'}:game)};
  assert.equal(groupLabels(window._tvLiveBuildSnapshot(laterActive))[0],'B2','actual court call wins over pending earlier entry');
  const noDraw={...idle,matches:[],phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:
    ['Categoria B','Categoria C'].map(category=>({category,groupFormation:{mode:'size',value:8}}))}}]};
  const noDrawSnapshot=window._tvLiveBuildSnapshot(noDraw);
  assert.deepEqual(groupLabels(noDrawSnapshot),['B1','C1','C2']);
  assert(noDrawSnapshot.courts.filter(c=>c.super8Group).every(c=>c.super8Group.games.length===0));
  assert.match(window._tvLiveBodyHtml(noDrawSnapshot),/Aguardando sorteio/);
  const namedOnly={...idle,phases:noDraw.phases,matches:idle.matches.map(game=>({...game,team1Uids:[null,null],team2Uids:[null,null]}))};
  namedOnly.phases=super8.phases;
  const namedOnlySnapshot=window._tvLiveBuildSnapshot(namedOnly);
  assert.deepEqual(groupLabels(namedOnlySnapshot),['B1','C1','C2'],'configured Super8 recognizes name-only players with null UID placeholders');
  assert.equal(namedOnlySnapshot.tvLayout.sections.rankings.visible,false,'name-only groups use the Super8 board');
  assert.equal((window._tvLiveBodyHtml(namedOnlySnapshot).match(/>Livre<\/p>/g)||[]).length,6,'no call means six free courts, even with a complete planned grade');
  assert.doesNotMatch(window._tvLiveBodyHtml(namedOnlySnapshot),/class="tv-series-game tv-series-active/,'planned athletes are not court occupants');
  const simpleLabels={B1:'A',B2:'B',C1:'C',C2:'D',C3:'E',C4:'F'};
  const renamed={...namedOnly,scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:assignments.map(r=>({...r,label:simpleLabels[r.label]}))}},
    matches:namedOnly.matches.map(m=>({...m,scheduledGroupLabel:simpleLabels[m.scheduledGroupLabel]}))};
  assert.deepEqual(groupLabels(window._tvLiveBuildSnapshot(renamed)),['A','C','D'],'saved A–F labels reach the on-air court pairs without UID requirements');
  const renamedLater={...renamed,matches:renamed.matches.map(m=>['A','C','D'].includes(m.scheduledGroupLabel)?{...m,winner:m.p1,scoreP1:4,scoreP2:3,resultAt:'2026-10-22T21:00:00Z'}:m)};
  assert.deepEqual(groupLabels(window._tvLiveBuildSnapshot(renamedLater)),['B','E','F'],'second entry keeps the same six canonical display labels');
  const unconfiguredNames=window._tvLiveBuildSnapshot({...namedOnly,phases:[{kind:'classification',classification:{partnerRotation:'groups'}}]});
  assert.equal(unconfiguredNames.tvLayout,null,'without an explicit size-eight rule, missing identities do not invent a Super8 group');
  const fourPlayers={...noDraw,phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:
    ['Categoria B','Categoria C'].map(category=>({category,groupFormation:{mode:'size',value:4}}))}}]};
  assert.equal(window._tvLiveBuildSnapshot(fourPlayers).tvLayout,null,'ordinary four-player rotation keeps its own classic layout');
  assert.equal(window._tvLiveBuildSnapshot({...noDraw,scheduleWindow:{}}).tvLayout,null,'no court-pair assignment means no Super8 layout');
  const explicit=window.ScoreplaceTvLayout.defaults();explicit.background='#314159';
  assert.equal(window._tvLiveBuildSnapshot({...idle,tvLayout:explicit}).tvLayout.background,'#314159');
  const explicitScreens=vm.runInContext('JSON.parse('+JSON.stringify(JSON.stringify([{phaseIndex:0,layout:explicit}]))+')',context);
  assert.equal(window._tvLiveBuildSnapshot({...idle,tvScreens:explicitScreens}).tvLayout.background,'#314159');
  assert.equal(window._tvLiveBuildSnapshot({...idle,tvScreens:explicitScreens,tvActiveScreen:0}).tvLayout.background,'#314159');
  let groupSnapshot=window._tvLiveBuildSnapshot(super8,Date.parse('2026-10-22T21:02:10Z'));
  assert.equal(groupSnapshot.courts.length,6,'snapshot preserves all physical courts');
  assert.equal(groupSnapshot.courts.filter(c=>c.super8Group).length,3);
  assert.deepEqual(Array.from(groupSnapshot.courts.filter(c=>c.super8Group),c=>c.super8Group.label),['B1','C1','C2']);
  assert(groupSnapshot.courts.filter(c=>c.super8Group).every(c=>c.super8Group.games.length===14 && c.super8Group.rounds===7));
  assert(groupSnapshot.courts[0].super8Group.games.find(g=>g.round===2 && g.lane===0).blocked,'previsão da próxima rodada avisa atletas ainda em quadra');
  assert.doesNotMatch(window._tvLiveBodyHtml(groupSnapshot),/tv-series-player-busy|tv-upcoming-blocked|tv-super8-busy-label/,'TV pública não sinaliza conflito operacional');
  const freedSnapshot=window._tvLiveBuildSnapshot(idle);
  assert(freedSnapshot.courts.filter(c=>c.super8Group).every(c=>c.super8Group.games.every(g=>!g.blocked)),'previsão volta ao normal sem ocupantes');
  let groupHtml=window._tvLiveBodyHtml(groupSnapshot);
  assert.equal((groupHtml.match(/data-super8-group=/g)||[]).length,3);
  assert.equal((groupHtml.match(/data-tv-court=/g)||[]).length,6,'sponsors still target six physical courts');
  assert.match(groupHtml,/Areia A e Areia B · Grupo B1/);
  assert.match(groupHtml,/7 rodadas · 14 jogos/);
  assert.equal((groupHtml.match(/data-tv-autoscroll="super8:/g)||[]).length,0,'current and next are fixed, without an autoscroll loop');
  for(const card of groupSnapshot.courts.filter(c=>c.super8Group)) {
    const games=card.super8Group.games;
    assert.equal(games.filter(g=>g.lane===0).length,7);
    assert.equal(games.filter(g=>g.lane===1).length,7);
    assert.equal(new Set(games.map(g=>g.number)).size,14,'no duplicated matches between lanes');
    for(const lane of [0,1])assert.deepEqual(Array.from(games.filter(g=>g.lane===lane),g=>g.round),[1,2,3,4,5,6,7]);
  }
  for(const court of ['Areia A','Quadra fora do par']) {
    const conflict=window._tvLiveBuildSnapshot({...idle,matches:idle.matches.map(m=>m.scheduledGroupLabel==='B1' && m.round===1?{...m,court}:m)});
    const games=conflict.courts.find(c=>c.super8Group?.label==='B1').super8Group.games;
    assert.equal(games.filter(g=>g.lane===0).length,7,'court conflict does not duplicate or lose a game');
    assert.equal(games.filter(g=>g.lane===1).length,7);
  }
  const partial=window._tvLiveBuildSnapshot({...idle,matches:idle.matches.filter(m=>m.id!=='B1-1-1')});
  const partialGroup=partial.courts.find(c=>c.super8Group?.label==='B1').super8Group;
  assert.equal(partialGroup.loading,true,'structure preserves the group while its matches are incomplete');
  assert.equal(partialGroup.games.length,0,'partial matches are hidden without inventing seven games');
  assert.equal(partial.tvLayout.sections.rankings.visible,false,'incomplete match data cannot select the classic layout');
  assert.match(window._tvLiveBodyHtml(partial),/Carregando jogos/);
  const partialConflict=window._tvLiveBuildSnapshot({...idle,matches:idle.matches.filter(m=>m.id!=='B1-1-1').concat({id:'elim-conflict',phaseIndex:1,category:'Categoria B',p1:'Outra',p2:'Outra 2',court:'Areia A',courtCalledAt:'2026-10-22T21:00:00Z'})});
  assert(!partialConflict.courts.some(c=>c.super8Group?.label==='B1'),'partial group does not absorb an active elimination on the same court');
  const mixedIds=window._tvLiveBuildSnapshot({...namedOnly,matches:namedOnly.matches.map((g,i)=>i%2?g:{...g,team1Uids:idle.matches[i].team1Uids,team2Uids:idle.matches[i].team2Uids})});
  assert.deepEqual(groupLabels(mixedIds),groupLabels(namedOnlySnapshot),'mixed account links do not change the layout');
  const eightUidsFourStructure=window._tvLiveBuildSnapshot({...idle,phases:fourPlayers.phases});
  assert.equal(eightUidsFourStructure.tvLayout,null,'eight account IDs never override a size-four structure');

  assert.equal((groupHtml.match(/class="tv-series-game tv-series-active(?: tv-series-latest-update)?"/g)||[]).length,6);
  assert(groupSnapshot.courts.filter(c=>c.super8Group).every(c=>c.super8Group.standings.length===8));
  assert.equal(groupSnapshot.courts[0].super8Group.cutoff,4);
  const first=super8.matches.find(m=>m.id==='B1-1-0');first.winner=first.p1;first.scoreP1=4;first.scoreP2=3;
  const next=super8.matches.find(m=>m.id==='B1-2-0');next.court='Areia A';next.courtCalledAt='2026-10-22T21:03:00Z';
  groupSnapshot=window._tvLiveBuildSnapshot(super8,Date.parse('2026-10-22T21:04:00Z'));
  assert.equal(groupSnapshot.courts.find(c=>c.super8Group?.label==='B1').super8Group.games.filter(g=>g.status==='done').length,1);
  const ranked=groupSnapshot.courts.find(c=>c.super8Group?.label==='B1').super8Group.standings;
  assert.equal(ranked.filter(r=>r.wins===1&&r.gamesWon-r.gamesLost===1).length,2);
  assert.equal(ranked.filter(r=>r.losses===1&&r.gamesWon-r.gamesLost===-1).length,2);
  const conflict={id:'other-elim',phaseIndex:1,round:1,category:'Categoria B',p1:'Outro',p2:'Outro 2',court:'Areia B',courtCalledAt:'2026-10-22T21:05:00Z'};
  const mixed=window._tvLiveBuildSnapshot({...super8,matches:super8.matches.filter(m=>m.id!=='B1-1-1').concat(conflict)},Date.parse('2026-10-22T21:06:00Z'));
  assert(!mixed.courts.some(c=>c.super8Group?.label==='B1'),'do not merge an elimination with an active group');
  const customSuper8=window._tvLiveBuildSnapshot({...super8,tvLayout:window.ScoreplaceTvLayout.defaults()},Date.parse('2026-10-22T21:04:00Z'));
  assert.match(window._tvLiveBodyHtml(customSuper8),/data-super8-group=/,'custom layout uses same shared group renderer');
  const calledNames=window._tvLiveBuildSnapshot({...namedOnly,matches:namedOnly.matches.map(game=>({...game,...(game.round===1 && assignments.some(row=>row.entry===1 && row.label===game.scheduledGroupLabel)?{court:namedOnly.courtNames[assignments.find(row=>row.entry===1 && row.label===game.scheduledGroupLabel).courts[Number(game.id.split('-').pop())]-1],courtCalledAt:'2026-10-22T21:00:00Z'}:{})}))});
  const calledHtml=window._tvLiveBodyHtml(calledNames);
  assert.match(calledHtml,/<small>\(1\/7\)<\/small>/);assert.match(calledHtml,/<small>\(2\/7\)<\/small>/);assert.doesNotMatch(calledHtml,/<small>\(7\/7\)<\/small>/);
  assert.equal((calledHtml.match(/tv-series-side tv-series-right/g)||[]).length,12);
  assert.match(calledHtml,/tv-series-latest-update/);
  const oneCalled=window._tvLiveBuildSnapshot({...namedOnly,matches:namedOnly.matches.map(game=>game.id==='B1-1-0'?{...game,court:'Areia A',courtCalledAt:'2026-10-22T21:00:00Z'}:game)});
  assert.equal((window._tvLiveBodyHtml(oneCalled).match(/>Livre<\/p>/g)||[]).length,5);
  const oneCalledHtml=window._tvLiveBodyHtml(oneCalled);
  assert.equal((oneCalledHtml.match(/class="tv-super8-lane-header"/g)||[]).length,6);
  assert.equal((oneCalledHtml.match(/data-tv-start=/g)||[]).length,1,'one called court has one header clock');
  assert.equal((calledHtml.match(/data-tv-start=/g)||[]).length,6,'six called courts have six clocks');
  assert.equal((calledHtml.match(/data-tv-court-clock/g)||[]).length,6,'Super 8 marca os seis cronômetros de quadra');
  assert.doesNotMatch(calledHtml,/<small data-tv-start=/,'no clocks inside scrolling cards');
  assert.equal((window._tvLiveBodyHtml(namedOnlySnapshot).match(/data-tv-start=/g)||[]).length,0,'idle lanes do not invent a clock');
  const timerOff=JSON.parse(JSON.stringify(calledNames));timerOff.tvLayout.card.timer=false;
  assert.equal((window._tvLiveBodyHtml(timerOff).match(/data-tv-start=/g)||[]).length,0,'timer toggle still applies');
  const savedNow=nowMs,calledAt=Date.parse('2026-10-22T21:00:00Z');
  for(const [seconds,label] of [[30,'Chamado'],[90,'Aquecimento'],[150,'Jogo'],[200,'Atrasado']]) {
    nowMs=calledAt+seconds*1000;
    const preview=window._tvLivePreviewDocument({...oneCalled,timing:{call:1,warmup:1,game:1}});
    const header=preview.match(/class="tv-super8-lane-header">[\s\S]*?<\/div>/)[0];
    assert(header.includes((label === 'Jogo' ? '' : label+' ')+'00:'),'header preview uses canonical phase '+label);
  }
  nowMs=savedNow;
  const currentHeader=window._tvLiveBodyHtml(groupSnapshot).match(/class="tv-super8-lane-header">[\s\S]*?<\/div>/)[0];
  assert(currentHeader.includes('data-tv-start="'+Date.parse('2026-10-22T21:03:00Z')+'" data-tv-court-clock'),'new round updates its court header clock');
  const released=window._tvLiveBuildSnapshot({...namedOnly,matches:namedOnly.matches.map(game=>game.id==='B1-1-0'?{...game,court:'Areia A',courtCalledAt:'2026-10-22T21:00:00Z',courtReleasedAt:'2026-10-22T21:02:00Z'}:game)});
  assert.equal((window._tvLiveBodyHtml(released).match(/>Livre<\/p>/g)||[]).length,6);
  assert.equal(released.courts[0].super8Group.games.find(g=>g.round===1 && g.lane===0).status,'pending','encerrado sem placar não volta a waiting');
  const releasedNext=window._tvLiveBodyHtml(released).split('class="tv-super8-round tv-super8-next">')[1];
  assert.equal(releasedNext.match(/data-super8-round="(\d+)"/)[1],'2','sem alternância, a próxima formação avança de 1/7 para 2/7 após Encerra');
  const releaseProvider=window._bracketCourtReleased;
  window._bracketCourtReleased=()=>({'B1-1-0':'2026-10-22T21:02:00Z'});
  const releasedCanonical=window._tvLiveBuildSnapshot({...namedOnly,matches:namedOnly.matches.map(game=>game.id==='B1-1-0'?{...game,court:'Areia A',courtCalledAt:'2026-10-22T21:00:00Z'}:game)});
  assert.equal(releasedCanonical.courts[0].super8Group.games.find(g=>g.round===1 && g.lane===0).status,'pending','courtState canônico também exclui jogo liberado do próximo');
  assert.equal(window._tvLiveBodyHtml(releasedCanonical).split('class="tv-super8-round tv-super8-next">')[1].match(/data-super8-round="(\d+)"/)[1],'2');
  window._bracketCourtReleased=releaseProvider;

  assert.equal((calledHtml.match(/class="tv-super8-round tv-super8-round-called/g)||[]).length,3,'called pair is a native row in each group');
  assert.doesNotMatch(oneCalledHtml,/class="tv-super8-round tv-super8-round-called/,'single called court never highlights a free neighbor');
  assert.equal((window._tvLiveBodyHtml(groupSnapshot).match(/class="tv-super8-round tv-super8-round-called/g)||[]).length,2,'different active rounds do not get a joint border');
  if(process.env.SP_TV_CAPTURE_SUPER8_IDLE)fs.writeFileSync(process.env.SP_TV_CAPTURE_SUPER8_IDLE,popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+window._tvLiveBodyHtml(namedOnlySnapshot)+'</div>'));
  if(process.env.SP_TV_CAPTURE_SUPER8_SINGLE)fs.writeFileSync(process.env.SP_TV_CAPTURE_SUPER8_SINGLE,popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+oneCalledHtml+'</div>'));
  const advanced=JSON.parse(JSON.stringify(calledNames));
  advanced.courts.filter(c=>c.super8Group).forEach(c=>c.super8Group.games.forEach(g=>{g.status=g.round===3?'active':'waiting';}));
  if(process.env.SP_TV_CAPTURE_SUPER8_ADVANCED)fs.writeFileSync(process.env.SP_TV_CAPTURE_SUPER8_ADVANCED,popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+window._tvLiveBodyHtml(advanced)+'</div>'));
  if(process.env.SP_TV_CAPTURE_SUPER8) fs.writeFileSync(process.env.SP_TV_CAPTURE_SUPER8,
    popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+calledHtml+'</div>'));
}
// MOVEER: seis quadras à esquerda; até cinco grupos já iniciados no centro;
// a sexta célula alterna patrocinadores e a arte oficial. A classificação de
// categoria encerrada permanece no fluxo de resultados.
{
  const categories=['Fem C','Fem C','Fem B','Fem B','Masc C'];
  const rows=categories.map((category,i)=>({phaseIndex:0,category,groupNumber:category==='Masc C'?1:(i%2)+1,
    label:category==='Masc C'?'Grupo 1':'Grupo '+((i%2)+1),entry:i+1,courts:[1,2]}));
  const games=rows.map((row,i)=>({id:'moveer-'+i,_gameNum:i+1,category:row.category,groupIdx:row.groupNumber-1,
    phaseIndex:0,isMonarch:true,round:1,court:'Quadra '+(i+1),
    courtCalledAt:'2026-10-22T21:00:00Z',scheduledAt:'2026-10-22T21:00:00Z',
    p1:'Atleta A / Atleta B',p2:'Atleta C / Atleta D'}));
  games[0].scheduledGroupLabel='Fem C · Grupo 1';
  const moveer={id:'tour_1795032904592_b767e74d477070775d1086045c6bfe12',name:'Moveer FINALS',
    courtNames:Array.from({length:6},(_,i)=>'Quadra '+(i+1)),matches:games,
    combinedCategories:['Fem C','Fem B','Masc C'],scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:rows}},
    phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:[
      {category:'Fem C',rounds:5,groupFormation:{mode:'size',value:8}},
      {category:'Fem B',rounds:5,groupFormation:{mode:'size',value:8}},
      {category:'Masc C',rounds:7,groupFormation:{mode:'size',value:8}}]}}]};
  const priorGroups=window._super8StandingsGroups,priorStanding=window._computeMonarchStandings;
  const priorCutoff=window._phaseClassifiedCount,priorPlacements=window._categoryFinalPlacements;
  window._super8StandingsGroups=(t,source)=>source.filter(game=>game.isMonarch).map(game=>({phaseIndex:0,category:game.category,
    groupIdx:game.groupIdx,label:'Grupo '+(game.groupIdx+1),matches:source.filter(peer=>peer.isMonarch && peer.category===game.category && peer.groupIdx===game.groupIdx)}))
    .filter((group,index,groups)=>groups.findIndex(peer=>peer.category===group.category && peer.groupIdx===group.groupIdx)===index);
  window._computeMonarchStandings=()=>Array.from({length:8},(_,i)=>({key:'athlete-'+i,name:'Atleta '+(i+1),wins:0,losses:0,played:0,gamesWon:0,gamesLost:0}));
  window._phaseClassifiedCount=()=>2;
  window._categoryFinalPlacements=()=>[];
  const board=window._tvLiveBuildSnapshot(moveer,Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  const moveerFinished={...moveer,matches:games.map((game,index)=>index===0
    ? {...game,winner:'p1',resultAt:'2026-10-22T21:09:00Z'} : game)};
  const retainedMoveer=window._tvLiveBuildSnapshot(moveerFinished,Date.parse('2026-10-22T22:09:00Z'),{moveerOnAir:true});
  assert(retainedMoveer.moveerRows.some(row=>row.category==='Fem C'&&row.label==='Grupo 1'),
    'Mover mantém grupo concluído na classificação durante o dia');
  const expiredMoveer=window._tvLiveBuildSnapshot(moveerFinished,Date.parse('2026-10-22T22:09:01Z'),{moveerOnAir:true});
  assert(expiredMoveer.moveerRows.some(row=>row.category==='Fem C'&&row.label==='Grupo 1'),
    'Mover não expira a classificação do grupo após uma hora');
  const html=window._tvLiveBodyHtml(board);
  assert.equal(board.courts.length,6,'MOVEER conserva seis quadras físicas');
  assert.equal(board.courts[0].phase,'Classificatória · Grupo 1','a categoria aparece uma só vez no cabeçalho da quadra');
  assert.match(window._tvLivePreviewDocument(board),/\.tv-moveer-board \.tv-side-right \.tv-players>span\{flex-direction:row;text-align:left\}/,
    'fotos e nomes da quadra direita seguem a mesma orientação da esquerda');
  assert.equal((html.match(/class="tv-court /g)||[]).length,6,'MOVEER reutiliza os cards de quadra da TV CULT');
  assert.equal((html.match(/data-tv-brand="court-/g)||[]).length,1,'só a quadra livre recebe marca');
  assert.match(html,/<article class="tv-court empty tv-moveer-idle-court"[^>]*><div class="tv-court-top"><h2>[^<]+<\/h2><\/div><span class="tv-moveer-brand/,
    'quadra livre Moveer mantém a marca fora do cabeçalho');
  assert.doesNotMatch(html,/Aguardando chamada/,'quadra livre com marca não mostra aviso de espera');
  const staggeredBrands=window._tvLiveBodyHtml({...board,moveerAt:120000});
  const standingBrand=staggeredBrands.match(/data-tv-brand="standing">(<[^>]+>)/);
  const idleBrand=staggeredBrands.match(/data-tv-brand="court-[^"]+">(<[^>]+>)/);
  assert(standingBrand && idleBrand && standingBrand[1]!==idleBrand[1],
    'quadra livre e sexta classificação exibem patrocinadores diferentes');
  assert.equal(board.courts[0].moveerGroups.length,5,'início simultâneo mostra cinco grupos de três categorias');
  const noCourtBoard=window._tvLiveBuildSnapshot({...moveer,courtNames:[],courtCount:0,scheduleWindow:{interleavedPlan:{}},
    matches:games.map(game=>({...game,court:'',courtCalledAt:null,startedAt:null}))},
    Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  assert.equal(noCourtBoard.courts.length,0,'fixture confirma que não há quadras no caminho sem quadras');
  assert.equal(noCourtBoard.moveerRows.length,5,'classificações são calculadas mesmo sem cards de quadra');
  assert.equal((html.match(/class="tv-fast8-standing"/g)||[]).length,5,'painel central mostra cinco classificações');
  const sixGroupsHtml=window._tvLiveBodyHtml({...board,moveerRows:board.moveerRows.concat(board.moveerRows[0])});
  if(process.env.SP_TV_CAPTURE_MOVEER_OVERFLOW)fs.writeFileSync(process.env.SP_TV_CAPTURE_MOVEER_OVERFLOW,
    popupHtml.replace('<div id="tv-root"></div>','<div id="tv-root">'+sixGroupsHtml+'</div>'));
  assert.equal((sixGroupsHtml.match(/class="tv-fast8-standing"/g)||[]).length,6,
    'seis grupos excepcionais continuam renderizados após a célula reservada à marca');
  assert.match(sixGroupsHtml,/tv-moveer-standings-grid[\s\S]*tv-moveer-standing-brand/);
  assert.equal((html.match(/class="tv-moveer-standing-brand/g)||[]).length,1,'marca ocupa a sexta posição da classificação');
  assert.match(html,/class="tv-moveer-standings-grid"[\s\S]*class="tv-moveer-standing-brand/);
  assert.doesNotMatch(html,/tv-moveer-header-sponsor/,'cabeçalho não contém patrocinador');
  assert.equal((html.match(/class="tv-fast8-rankings"/g)||[]).length,0,'quadras não contêm segunda classificação');
  assert.match(html,/data-tv-autoscroll="rankings"/,'classificação central mantém rolagem');
  assert.equal(board.tvLayout.sections.courts.x,0);
  assert.equal(board.tvLayout.sections.courts.w,33);
  assert.equal(board.tvLayout.sections.rankings.x,33.4);
  assert.equal(board.tvLayout.sections.rankings.w,34.2);
  assert.deepEqual([board.tvLayout.sections.results.x,board.tvLayout.sections.results.y,board.tvLayout.sections.results.w,board.tvLayout.sections.results.h],[68,7,32,44]);
  assert.deepEqual([board.tvLayout.sections.upcoming.x,board.tvLayout.sections.upcoming.y,board.tvLayout.sections.upcoming.w,board.tvLayout.sections.upcoming.h],[68,52,22.7,44.5]);
  assert.deepEqual([board.tvLayout.sections.qr.x,board.tvLayout.sections.qr.y,board.tvLayout.sections.qr.w,board.tvLayout.sections.qr.h],[91.1,64,8.9,32.5]);
  const upcomingBox=html.match(/class="tv-custom-box tv-custom-upcoming" style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%/);
  const qrBox=html.match(/class="tv-custom-box tv-custom-qr" style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%/);
  assert(upcomingBox && qrBox,'próximos jogos e QR são renderizados');
  assert(Math.abs(Number(upcomingBox[1])-68.02)<.1 && Number(upcomingBox[3])>21,
    'Próximos jogos preservam largura legível sem alterar o layout salvo');
  assert(Number(qrBox[1])>Number(upcomingBox[1])+Number(upcomingBox[3]),
    'QR tem um vão próprio à direita dos próximos jogos');
  assert(board.tvLayout.sections.results.y<board.tvLayout.sections.upcoming.y,'resultados ficam acima de próximos jogos');
  const editorDraft=window.ScoreplaceTvLayout.defaults();
  editorDraft.sections.live1.visible=true;
  editorDraft.sections.standing1.visible=true;
  const editorBoard=window._tvLiveBuildSnapshot({...moveer,tvLayout:editorDraft},Date.parse('2026-10-22T21:02:10Z'));
  assert.equal(editorBoard.tvLayout.sections.live1.visible,true,'prévia do editor conserva o rascunho sem opção No ar');
  const sameGeometryEditor=window._tvLiveBuildSnapshot({...moveer,logo:'logo.png',tvLayout:board.tvLayout},Date.parse('2026-10-22T21:02:10Z'));
  assert.equal(sameGeometryEditor.groupVariant,true,'layout salvo da variação ativa os grupos');
  assert.match(window._tvLiveBodyHtml(sameGeometryEditor),/class="tv-custom-board tv-custom-board-event"/);
  const sameGeometryOther=window._tvLiveBuildSnapshot({...moveer,id:'tour-outro',logo:'logo.png',tvLayout:board.tvLayout},Date.parse('2026-10-22T21:02:10Z'));
  assert.match(window._tvLiveBodyHtml(sameGeometryOther),/class="tv-custom-board tv-custom-board-event"/,
    'outro Super 8 pode usar a geometria do modelo');
  assert.doesNotMatch(window._tvLiveBodyHtml(sameGeometryOther),/assets\/moveer-2026/,
    'outro torneio não recebe artes do MOVEER');
  const artBase='https://firebasestorage.googleapis.com/v0/b/scoreplace-app.firebasestorage.app/o/';
  const standingArt=artBase+'tournamentTvArt%2Ftour-outro%2Fclassificacao.png?alt=media';
  const courtArt=artBase+'tournamentTvArt%2Ftour-outro%2Fquadra.png?alt=media';
  const ownArt={enabled:true,mode:'sequential',mainDurationSeconds:30,placement:'group',slides:[
    {id:'rank',name:'Classificação',durationSeconds:12,target:'standing',assets:[standingArt]},
    {id:'idle',name:'Quadra livre',durationSeconds:12,target:'idleCourt',assets:[courtArt]}]};
  const ownArtVm=vm.runInContext('('+JSON.stringify(ownArt)+')',context);
  const ownArtBoard=window._tvLiveBuildSnapshot({...moveer,id:'tour-outro',logo:'logo.png',tvLayout:board.tvLayout,
    tvRotation:ownArtVm},Date.parse('2026-10-22T21:02:10Z'));
  const ownArtHtml=window._tvLiveBodyHtml(ownArtBoard);
  assert.equal(ownArtBoard.tvRotation.placement,'group','snapshot entrega a configuração validada ao renderer');
  assert.match(ownArtHtml,/classificacao\.png/,'sexta classificação mostra arte própria');
  assert.match(ownArtHtml,/quadra\.png/,'quadra livre mostra outra arte própria');
  assert.doesNotMatch(ownArtHtml,/assets\/moveer-2026/,'nenhuma arte MOVEER vaza ao outro torneio');
  const withLogo=window._tvLiveBuildSnapshot({...moveer,logo:'logo.png'},Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  assert.match(window._tvLiveBodyHtml(withLogo),/tv-qr-tournament-logo-event-image/,
    'janela No ar usa o QR do modelo CULT');
  const savedBoard=window._tvLiveBuildSnapshot({...moveer,tvLayout:editorDraft},Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  assert.equal(savedBoard.tvLayout.sections.live1.visible,false,'No ar usa seis quadras mesmo com layout salvo');
  assert.equal(savedBoard.tvLayout.sections.rankings.x,33.4,'No ar conserva a configuração salva para edição');
  assert.equal(Object.hasOwn(moveer,'_tvMoveerOnAir'),false,'opção de apresentação não altera o torneio');
  const layoutCore=window.ScoreplaceTvLayout;
  window.ScoreplaceTvLayout=null;
  const fallbackBoard=window._tvLiveBuildSnapshot(moveer,Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  window.ScoreplaceTvLayout=layoutCore;
  assert.equal(fallbackBoard.tvLayout.sections.rankings.x,33.6,'No ar usa a geometria padrão sem módulo de layout');
  assert.equal(fallbackBoard.tvLayout.sections.qr.visible,true);
  assert.match(html,/<header class="tv-header"><h1>Moveer FINALS<\/h1>/,
    'cabeçalho apresenta o nome do torneio sem marca espremida');
  assert(board.nextGames.length<=12,'chamada da TV nunca ultrapassa os doze próximos jogos');
  const eventHtml=window._tvLiveBodyHtml({...board,moveerAt:120000});
  assert.match(eventHtml,/tv-moveer-brand-event[\s\S]*tv-moveer-event-mark/,
    'carrossel mostra somente a marca do evento, sem a programação prévia');
  assert.doesNotMatch(eventHtml,/<img[^>]+event-logo-official\.jpeg/,
    'marca do evento ocupa o slot sem criar uma segunda imagem');
  for (const at of [19999,20000,22499,22500,39999,40000,42499,42500].map(n=>120000+n)) {
    const rotationHtml=window._tvLiveBodyHtml({...board,moveerAt:at,
      courts:Array.from({length:6},(_,index)=>({name:'Quadra '+(index+1)}))});
    const brands=[...rotationHtml.matchAll(/class="tv-moveer-brand(?: tv-moveer-brand-event)?" data-tv-brand="([^"]+)">(?:<span class="tv-moveer-event-mark"[^>]*>|<img src="([^"]+)"[^>]*>)/g)]
      .map(match=>({slot:match[1],asset:match[2] || 'event-logo-official.jpeg'}));
    assert.equal(brands.length,7,'seis quadras livres e classificação mostram sete marcas');
    assert.equal(new Set(brands.map(brand=>brand.slot)).size,7,'cada posição é distinta');
    assert.equal(new Set(brands.map(brand=>brand.asset)).size,7,'nenhuma marca se repete durante a virada da rotação');
  }
  const brandsAt=(courts,at,base=30)=>[...window._tvLiveBodyHtml({...board,moveerAt:at,courts,
    tvRotation:{mainDurationSeconds:base}}).matchAll(
    /class="tv-moveer-brand(?: tv-moveer-brand-event)?" data-tv-brand="([^"]+)">(?:<span class="tv-moveer-event-mark"[^>]*>|<img src="([^"]+)"[^>]*>)/g
  )].map(match=>({slot:match[1],asset:match[2] || 'event-logo-official.jpeg'}));
  const freeCourts=Array.from({length:6},(_,index)=>({name:'Quadra '+(index+1)}));
  const fixed=brandsAt(freeCourts,500000);
  const expectedCourtBrands=['relaxmedic.png','arborea.png','movida.png',
    'safra.png','serras.png','plie.png'];
  const unchangedCourtHtml=window._tvLiveBodyHtml({...board,moveerAt:500000,courts:freeCourts});
  assert.match(unchangedCourtHtml,/data-tv-court="Quadra 1"[^]*?<h2>Quadra 1<\/h2>/,
    'a arte muda de posição sem renomear o identificador da quadra');
  expectedCourtBrands.forEach((asset,index)=>{
    assert.equal(fixed.find(brand=>brand.slot==='court-'+index).asset,
      '/assets/moveer-2026/tv/'+asset,'a propaganda pertence à quadra '+(index+1));
  });
  assert.deepEqual(brandsAt(freeCourts,800000),fixed,'sete posições ficam paradas enquanto todas estão livres');
  assert.equal(fixed.find(brand=>brand.slot==='standing').asset,'event-logo-official.jpeg','marca do evento permanece na classificação');
  const oneBusy=freeCourts.map((court,index)=>index===2?{...court,number:1,a:'Dupla A',b:'Dupla B',
    ta:{color:'#ffffff'},tb:{color:'#ffffff'},scoreA:0,scoreB:0}:court);
  const first=brandsAt(oneBusy,900000);
  const beforeSwap=brandsAt(oneBusy,914999);
  const afterSwap=brandsAt(oneBusy,915000);
  assert.deepEqual(beforeSwap,first,'classificação espera o intervalo ajustado pela ocupação');
  assert.equal(afterSwap.length,6,'quadra ocupada deixa cinco patrocinadores e uma marca na classificação');
  assert.equal(afterSwap.filter((brand,index)=>brand.asset!==first[index].asset).length,1,
    'somente a classificação troca na primeira quadra ocupada');
  assert.equal(afterSwap.find(brand=>brand.slot==='standing').asset,'/assets/moveer-2026/tv/movida.png',
    'a classificação mostra primeiro o patrocinador retirado da quadra');
  const exposed=new Set(first.map(brand=>brand.asset));
  for(let step=1;step<=3;step++) {
    const current=brandsAt(oneBusy,900000+step*15000);
    assert.equal(new Set(current.map(brand=>brand.asset)).size,6,'nenhum logo se repete com quadra ocupada');
    assert.deepEqual(current.filter(brand=>brand.slot!=='standing'),first.filter(brand=>brand.slot!=='standing'),
      'os patrocinadores das quadras livres não mudam');
    current.forEach(brand=>exposed.add(brand.asset));
  }
  assert.equal(exposed.size,7,'todos os seis patrocinadores recebem exposição mesmo com uma quadra ocupada');
  const fasterStart=brandsAt(oneBusy,1000000,12);
  assert.deepEqual(brandsAt(oneBusy,1005999,12),fasterStart,'slider rápido ainda respeita o intervalo');
  assert.notDeepEqual(brandsAt(oneBusy,1006000,12),fasterStart,'slider reduz o intervalo observado na TV');
  const restored=brandsAt(freeCourts,1200000);
  assert.equal(new Set(restored.map(brand=>brand.asset)).size,7,'ao liberar a quadra, os sete logos voltam sem repetição');
  assert.deepEqual(brandsAt(freeCourts,1500000),restored,'com sete posições, a nova disposição fica parada');
  const twoBusy=oneBusy.map((court,index)=>index===4?{...court,number:2,a:'Dupla C',b:'Dupla D',
    ta:{color:'#ffffff'},tb:{color:'#ffffff'},scoreA:0,scoreB:0}:court);
  const fourRows=board.moveerRows.slice(0,4);
  const fourGroupBrands=(at)=>[...window._tvLiveBodyHtml({...board,moveerRows:fourRows,courts:twoBusy,moveerAt:at,
    tvRotation:{mainDurationSeconds:30}}).matchAll(
    /class="tv-moveer-brand(?: tv-moveer-brand-event)?" data-tv-brand="([^"]+)">(?:<span class="tv-moveer-event-mark"[^>]*>|<img src="([^"]+)"[^>]*>)/g
  )].map(match=>({slot:match[1],asset:match[2] || 'event-logo-official.jpeg'}));
  const fourStart=fourGroupBrands(1530000),fourNext=fourGroupBrands(1545000);
  assert.equal(fourStart.find(brand=>brand.slot==='event').asset,'event-logo-official.jpeg',
    'com quatro grupos, o logo oficial ocupa a quinta célula fixa');
  assert.equal(fourNext.find(brand=>brand.slot==='event').asset,'event-logo-official.jpeg',
    'o logo oficial não participa do rodízio');
  assert.notEqual(fourStart.find(brand=>brand.slot==='standing').asset,
    fourNext.find(brand=>brand.slot==='standing').asset,
    'a sexta célula alterna os patrocinadores das quadras ocupadas');
  assert.equal(new Set(fourStart.map(brand=>brand.asset)).size,fourStart.length,
    'nenhuma arte duplica as propagandas das quadras livres');
  const beforeSecond=brandsAt(oneBusy,1530000);
  const afterSecond=brandsAt(twoBusy,1530001);
  assert.deepEqual(afterSecond.filter(brand=>brand.slot!=='standing'),
    beforeSecond.filter(brand=>brand.slot!=='standing'&&brand.slot!=='court-4'),
    'ocupar outra quadra conserva os patrocinadores das quadras restantes');
  assert.equal(brandsAt(twoBusy,1540001).find(brand=>brand.slot==='standing').asset,
    '/assets/moveer-2026/tv/movida.png','com duas quadras ocupadas, o intervalo cai para dez segundos');
  assert.equal(brandsAt(twoBusy,1550001).find(brand=>brand.slot==='standing').asset,
    '/assets/moveer-2026/tv/serras.png','a segunda marca ausente também aparece na classificação');
  assert.match(window._tvLiveBodyHtml({...board,nextGames:[{number:42,category:'Fem C',stage:'Classificatória',
    a:'Dupla A',b:'Dupla B',ta:{color:'#fff'},tb:{color:'#fff'},fast8:false}]}),
    /tv-upcoming-pinned[^]*tv-upcoming-first/, 'o jogo imediato fica fixo com borda dourada mesmo sem fast8 no item');
  window._categoryFinalPlacements=()=>[{category:'Fem C',entries:[{pos:1,name:'Classificação ainda parcial'}]}];
  const partial=window._tvLiveBuildSnapshot(moveer,Date.parse('2026-10-22T21:03:00Z'),{moveerOnAir:true});
  assert.equal(partial.finalPlacements.length,0,'classificação parcial não entra nos últimos resultados');
  window._categoryFinalPlacements=()=>[{category:'Masc C',entries:[{pos:1,name:'Marcador sem jogo'}]}];
  const byeOnly={...moveer,matches:games.map(game=>game.category==='Masc C' ? {...game,isBye:true,winner:'p1',resultAt:'2026-10-22T21:03:00Z'} : game)};
  const byeBoard=window._tvLiveBuildSnapshot(byeOnly,Date.parse('2026-10-22T21:03:30Z'),{moveerOnAir:true});
  assert.equal(byeBoard.finalPlacements.length,0,'categoria só de bye não ganha classificação final');
  const oneGroupDone={...moveer,matches:games.map((game,index)=>index===0
    ? {...game,winner:'p1',resultAt:'2026-10-22T21:04:00Z'} : game)};
  const overlap=window._tvLiveBuildSnapshot(oneGroupDone,Date.parse('2026-10-22T21:05:00Z'),{moveerOnAir:true});
  assert.equal(overlap.courts[0].moveerGroups.filter(group=>group.category==='Fem C').length,2,
    'dois grupos da categoria permanecem no centro enquanto ela não termina');
  window._categoryFinalPlacements=()=>[{category:'Fem C',entries:[{pos:1,name:'Vencedora C'},{pos:2,name:'Vice C'}]}];
  const done={...moveer,matches:games.concat({id:'final-c',_gameNum:6,category:'Fem C',phaseIndex:1,
    p1:'Vencedora C',p2:'Vice C',winner:'p1',resultAt:'2026-10-22T21:10:00Z',scheduledAt:'2026-10-22T21:00:00Z'})};
  const after=window._tvLiveBuildSnapshot(done,Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(after.courts[0].moveerGroups.length,5,'categoria finalizada ocupa o espaço livre no painel central');
  assert(after.moveerRows.some(group=>group.category==='Fem C'),
    'a classificação recém-concluída continua visível');
  assert.equal(after.results.some(result=>result.category==='Fem C' && result.phaseIndex===0),false,
    'placares classificatórios da categoria da manhã saem dos últimos resultados');
  assert.equal(after.results.some(result=>result.category==='Fem C' && result.phaseIndex===1),true,
    'o placar da final permanece nos últimos resultados');
  const withClassificationResult={...done,matches:done.matches.map((game,index)=>index===0
    ? {...game,winner:'p1',scoreP1:6,scoreP2:3,resultAt:'2026-10-22T21:09:00Z'} : game)};
  for (const id of ['tour_1790000000000_0123456789abcdef0123456789abcdef',
    'tour_1790000000001_0123456789abcdef0123456789abcdef']) {
    const configured=window._tvLiveBuildSnapshot({...withClassificationResult,id,tvResultVisibility:{version:1,hidden:[{phaseIndex:0,category:'Fem C'}]}},
      Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
    assert.equal(configured.results.some(result=>result.category==='Fem C' && result.phaseIndex===0),false);
    assert.equal(configured.results.some(result=>result.category==='Fem C' && result.phaseIndex===1),true);
  }
  const legacyResults=window._tvLiveBuildSnapshot(withClassificationResult,Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(legacyResults.results.some(result=>result.category==='Fem C' && result.phaseIndex===0),false,
    'documento histórico sem escolha conserva a ocultação');
  const explicitAll=window._tvLiveBuildSnapshot({...withClassificationResult,tvResultVisibility:{version:1,hidden:[]}},
    Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(explicitAll.results.some(result=>result.category==='Fem C' && result.phaseIndex===0),true,
    'lista explícita vazia vence a exceção histórica');
  const invalidVisibility=window._tvLiveBuildSnapshot({...withClassificationResult,tvResultVisibility:{version:1,hidden:null}},
    Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(invalidVisibility.results.length,0,'configuração persistida inválida não publica seleção fabricada');
  assert.match(window._tvLiveBodyHtml(invalidVisibility),/Seleção de resultados indisponível/);
  assert.match(window._tvLiveBodyHtml(after),/CLASSIFICAÇÃO FINAL · POSIÇÕES DEFINIDAS[\s\S]*Vencedora C/,
    'categoria finalizada permanece acessível nos últimos resultados');
  const withoutGroupRows={...done,scheduleWindow:{}};
  const withoutGroupBoard=window._tvLiveBuildSnapshot(withoutGroupRows,Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(withoutGroupBoard.finalPlacements.length,1,
    'classificação final continua nos resultados quando a grade não tem linhas de grupo');
  const noGroupsOnAir=window._tvLiveBuildSnapshot({...moveer,scheduleWindow:{}},Date.parse('2026-10-22T21:02:10Z'),{moveerOnAir:true});
  assert.equal(noGroupsOnAir.moveerRows.length,5,'uma chamada mostra a classificação mesmo sem plano de quadras');
  assert.equal(noGroupsOnAir.groupVariant,true,'template MOVEER mantém seis quadras e espaço de marca antes de montar os grupos');
  assert.equal(noGroupsOnAir.tvLayout.sections.rankings.x,33.4,'MOVEER sem grupos mantém coluna central configurada');
  assert.match(window._tvLiveBodyHtml(noGroupsOnAir),/tv-moveer-standing-brand/);
  assert.match(window._tvLiveBodyHtml(noGroupsOnAir),/Grupo 1/,'classificação usa os grupos dos jogos canônicos');
  const otherBeforeDraw=window._tvLiveBuildSnapshot({...moveer,id:'tour-outro',logo:'logo.png',scheduleWindow:{},
    tvLayout:window.ScoreplaceTvLayout.groupVariantPreset()},Date.parse('2026-10-22T21:02:10Z'));
  assert.equal(otherBeforeDraw.groupVariant,true,'outro Super 8 conserva o template escolhido antes do sorteio');
  assert.doesNotMatch(window._tvLiveBodyHtml(otherBeforeDraw),/assets\/moveer-2026/);
  const pendingTie={...done,currentPhaseIndex:1,phaseTieDecisions:{0:{tie:{status:'pending',category:'Fem C'}}}};
  const pendingBoard=window._tvLiveBuildSnapshot(pendingTie,Date.parse('2026-10-22T21:11:00Z'),{moveerOnAir:true});
  assert.equal(pendingBoard.courts[0].moveerGroups.filter(group=>group.category==='Fem C').length,2,
    'desempate pendente em fase anterior mantém a categoria no centro');
  assert.equal(pendingBoard.finalPlacements.length,0,'desempate pendente bloqueia classificação final');
  const completed={...done,matches:done.matches.map(game=>({...game,winner:game.winner || 'p1',resultAt:game.resultAt || '2026-10-22T21:10:00Z'}))};
  const completeBoard=window._tvLiveBuildSnapshot(completed,Date.parse('2026-10-22T21:12:00Z'),{moveerOnAir:true});
  assert.equal(completeBoard.tournamentComplete,true);
  const completedHtml=window._tvLiveBodyHtml(completeBoard);
  assert.match(completedHtml,/tv-final-results[^]*JOGO 6[^]*CLASSIFICAÇÃO FINAL · POSIÇÕES DEFINIDAS/,
    'final e classificação aparecem no início da coluna de resultados');
  assert.doesNotMatch(completedHtml,/tv-final-results[^]*JOGO 1[^]*CLASSIFICAÇÃO FINAL · POSIÇÕES DEFINIDAS/,
    'resultados classificatórios antigos não ocupam a área fixa das finais');
  assert.doesNotMatch(window._tvLiveBodyHtml(completeBoard),/CLASSIFICAÇÃO FINAL DO TORNEIO/,
    'MOVEER concluído não substitui as quadras pelo quadro final global');
  if(process.env.SP_TV_CAPTURE_MOVEER)fs.writeFileSync(process.env.SP_TV_CAPTURE_MOVEER,
    window._tvLivePreviewDocument({...board,nextGames:Array.from({length:8},(_,index)=>({
      number:42+index,category:'Fem C',stage:'Classificatória',a:'Dupla A',b:'Dupla B',
      ta:{color:'#fff'},tb:{color:'#fff'},fast8:false
    }))}));
  window._super8StandingsGroups=priorGroups;window._computeMonarchStandings=priorStanding;
  window._phaseClassifiedCount=priorCutoff;window._categoryFinalPlacements=priorPlacements;
}
// A classificação da TV mantém todas as categorias do dia visíveis, antes e depois da chamada.
{
  const priorCompute=window._computeStandings;
  window._computeStandings=(_t,category)=>[{name:'Atleta '+category,wins:0,losses:0,played:0}];
  const match=(id,category,phase,scheduledAt,extra={})=>({id,_gameNum:id,scheduledGameNumber:id,
    category,phaseIndex:phase,scheduledAt,p1:'Atleta A',p2:'Atleta B',...extra});
  const tournament={id:'tv-category-windows',name:'Outro torneio',courtNames:['Quadra 1'],
    combinedCategories:['Fem A','Masc C','Fem Tarde'],phases:[{kind:'classification'},{kind:'elimination'}],
    matches:[
      match(1,'Fem A',0,'2026-12-17T12:00:00Z',{winner:'p1',resultAt:'2026-12-17T14:00:00Z'}),
      match(2,'Fem A',0,'2026-12-17T13:00:00Z',{winner:'p2',resultAt:'2026-12-17T14:30:00Z'}),
      match(3,'Fem A',1,'2026-12-17T15:00:00Z',{winner:'p1',resultAt:'2026-12-17T16:00:00Z'}),
      match(4,'Masc C',0,'2026-12-17T15:00:00Z'),
      match(5,'Fem Tarde',0,'2026-12-17T17:00:00Z')
    ]};
  const sectionsAt=time=>window._tvLiveBuildSnapshot(tournament,Date.parse(time)).rankings.map(row=>row.title);
  const beforeCall={...tournament,matches:tournament.matches.map(game=>({...game,winner:undefined,resultAt:undefined,completedAt:undefined}))};
  assert.deepEqual(window._tvLiveBuildSnapshot(beforeCall,Date.parse('2026-12-17T08:59:59Z')).rankings.map(row=>row.title).sort(),['Fem A','Masc C','Fem Tarde'].sort(),
    'antes da primeira chamada do dia, todas as categorias do dia informam a programação');
  const calledTournament={...tournament,matches:tournament.matches.map(game=>game.id===1
    ? {...game,courtCalledAt:'2026-12-17T12:00:00Z'}:game)};
  const sectionsCalledAt=time=>window._tvLiveBuildSnapshot(calledTournament,Date.parse(time)).rankings.map(row=>row.title);
  assert.deepEqual(sectionsCalledAt('2026-12-17T13:59:59Z').sort(),['Fem A','Masc C','Fem Tarde'].sort(),
    'a primeira chamada não oculta categorias posteriores do dia');
  assert.deepEqual(sectionsCalledAt('2026-12-17T15:59:59Z').sort(),['Fem A','Masc C','Fem Tarde'].sort(),
    'categorias futuras seguem visíveis depois que a programação começou');
  assert(sectionsAt('2026-12-17T15:00:00Z').includes('Fem A'),'classificação concluída permanece enquanto a final está pendente');
  assert.deepEqual(sectionsAt('2026-12-17T16:10:01Z').sort(),['Fem A','Masc C','Fem Tarde'].sort(),
    'o resultado da categoria concluída não remove seu grupo da classificação do dia');
  window._computeStandings=priorCompute;
}
console.log('✓ TV: 6 quadras chamadas, relógio, placar ao vivo, 3 resultados e saldo geral por time; MOVEER com grupos e patrocinadores');
