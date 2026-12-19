'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const order = require('../js/domain/phase-call-order.js');
const grid = require('../js/domain/phase-grid-plan.js');
const plan = require('./fixtures/camis-interleaved-plan.js');
assert.equal(order.categoryTitle('Masc D+/C-'), 'Masc D+/C-');
assert.equal(order.categoryTitle('Fem B+ A-'), 'Fem B+/A-');
assert.equal(order.categoryTitle('Masc C-/D+'), 'Masc D+/C-');
assert.equal(order.categoryTitle('Masc C+ B-'), 'Masc C+/B-');
assert.equal(order.categoryTitle('Fem C+ B-'), 'Fem C+/B-');
assert.equal(order.categoryTitle('Fem C- D+'), 'Fem D+/C-');
assert.equal(order.categoryTitle('Fem D-'), 'Fem D-');
const t = { scheduleWindow:{ interleavedPlan:{...plan, editorVersion:2} }, phaseCategoryMaterialized:{} };
const categories = [['Fem Diamante',24,8], ['Fem Ouro',48,16], ['Fem Prata',36,12]];
const matches = categories.flatMap(([category, groups, elimination]) => [
  ...Array.from({length:groups}, (_, i) => ({ id:category+'-g'+i, category, phaseIndex:0 })),
  ...Array.from({length:elimination}, (_, i) => ({ id:category+'-e'+i, category, phaseIndex:1 }))
]);
const game = (category, phase) => matches.find(m => m.category === category && m.phaseIndex === phase);
matches.forEach(m => { m.p1 = 'Dupla A'; m.p2 = 'Dupla B'; });
const done = m => !!m.resultAt;
assert.deepEqual(order.stages(t).map(s => [s.category, s.kind, s.parallel]), [
  ['Fem Diamante','groups',false], ['Fem Ouro','groups',false],
  ['Fem Diamante','elimination',false], ['Fem Ouro','elimination',true],
  ['Fem Prata','groups',false], ['Fem Prata','elimination',false]
]);
assert(order.valid(order.stages(t)));
// A chamada segue a sequência numerada da grade, inclusive quando a reserva
// de horário de uma eliminatória cai depois da próxima classificatória.
const orderTournament = { scheduleWindow:{ categoryPriority:[{day:'2026-12-19',categories:['Fem BA','Masc DC','Masc CB']}]} };
const plannedSemiFem = { id:'fsemi', category:'Fem BA', phaseIndex:1, scheduledGameNumber:19, scheduledAt:'2026-12-19T15:00:00Z' };
const plannedSemiMasc = { id:'msemi', category:'Masc DC', phaseIndex:1, scheduledGameNumber:21, scheduledAt:'2026-12-19T15:00:00Z' };
const plannedThirdFem = { id:'fthird', category:'Fem BA', phaseIndex:1, scheduledGameNumber:23, scheduledAt:'2026-12-19T16:00:00Z' };
const plannedThirdMasc = { id:'mthird', category:'Masc DC', phaseIndex:1, scheduledGameNumber:24, scheduledAt:'2026-12-19T16:00:00Z' };
const nextMenClassification = { id:'mcb', category:'Masc CB', phaseIndex:0, scheduledGameNumber:25, scheduledAt:'2026-12-19T12:00:00Z' };
const plannedOrder = [plannedSemiFem,plannedSemiMasc,plannedThirdFem,plannedThirdMasc,nextMenClassification];
plannedOrder.sort((a,b)=>order.compareSuggested(orderTournament,plannedOrder,a,b));
assert.deepEqual(plannedOrder.map(m=>m.id), ['fsemi','msemi','fthird','mthird','mcb']);
const priorityRegression = { scheduleWindow:{ categoryPriority:[{day:'2026-12-19',categories:['Fem BA','Masc DC','Masc CB']}] } };
const wrongNumberOrder = [
  {id:'cb-21',category:'Masc CB',phaseIndex:0,scheduledGameNumber:21,scheduledAt:'2026-12-19T13:25:00Z'},
  {id:'cb-24',category:'Masc CB',phaseIndex:0,scheduledGameNumber:24,scheduledAt:'2026-12-19T13:25:00Z'},
  {id:'dc-27',category:'Masc DC',phaseIndex:0,scheduledGameNumber:27,scheduledAt:'2026-12-19T13:25:00Z'}
];
wrongNumberOrder.sort((a,b)=>order.compareSuggested(priorityRegression,wrongNumberOrder,a,b));
assert.deepEqual(wrongNumberOrder.map(m=>m.id),['dc-27','cb-21','cb-24'],
  'prioridade Masc D+/C− antes de Masc C+/B− prevalece sobre os números 21, 24 e 27');
const twoDayPriority = { scheduleWindow:{ categoryPriority:[
  {day:'2026-12-19',categories:['Fem BA','Masc DC','Masc CB']},
  {day:'2026-12-20',categories:['Masc BA','Fem CD']}
]} };
const acrossDays = [
  {id:'next-day-first-category',category:'Masc BA',phaseIndex:0,scheduledAt:'2026-12-20T12:00:00Z'},
  {id:'today-last-category',category:'Masc CB',phaseIndex:0,scheduledAt:'2026-12-19T13:25:00Z'},
  {id:'today-dc',category:'Masc DC',phaseIndex:0,scheduledAt:'2026-12-19T13:25:00Z'}
];
acrossDays.sort((a,b)=>order.compareSuggested(twoDayPriority,acrossDays,a,b));
assert.deepEqual(acrossDays.map(m=>m.id),['today-dc','today-last-category','next-day-first-category'],
  'prioridade de categoria vale dentro do dia e nunca antecipa jogo de outro dia');
assert(order.compareSuggested(twoDayPriority,[],
  {id:'undated-later-priority',category:'Masc BA',phaseIndex:0,scheduledGameNumber:65},
  {id:'undated-earlier-number',category:'Masc DC',phaseIndex:0,scheduledGameNumber:27}) > 0,
  'sem data identificada, a prioridade diária não substitui a ordem do jogo');
const sequencePlan = {schema:2,day:'2026-12-19',blocks:[
  {category:'Fem BA',kind:'groups',day:'2026-12-19',startTime:'08:00'},
  {category:'Masc DC',kind:'groups',day:'2026-12-19',startTime:'10:00'},
  {category:'Fem BA',kind:'elimination',day:'2026-12-19',startTime:'12:00'},
  {category:'Masc DC',kind:'elimination',day:'2026-12-19',startTime:'14:00'},
  {category:'Masc CB',kind:'groups',day:'2026-12-19',startTime:'16:00'}
]};
const explicitTournament={scheduleWindow:{categoryPriority:[{day:'2026-12-19',categories:['Fem BA','Masc DC','Masc CB']}],
  interleavedPlan:sequencePlan,phaseCallOrder:[
    {category:'Fem BA',kind:'groups'}, {category:'Masc DC',kind:'groups'},
    {category:'Fem BA',kind:'elimination'}, {category:'Masc DC',kind:'elimination'},
    {category:'Masc CB',kind:'groups'}
  ]}};
const stagedQueue=[
  {id:'cb-g21',category:'Masc CB',phaseIndex:0,scheduledGameNumber:21},
  {id:'f-semi-50',category:'Fem BA',phaseIndex:1,scheduledGameNumber:50},
  {id:'dc-semi-51',category:'Masc DC',phaseIndex:1,scheduledGameNumber:51},
  {id:'dc-group-27',category:'Masc DC',phaseIndex:0,scheduledGameNumber:27},
  {id:'f-group-1',category:'Fem BA',phaseIndex:0,scheduledGameNumber:1}
];
stagedQueue.sort((a,b)=>order.compareSuggested(explicitTournament,stagedQueue,a,b));
assert.deepEqual(stagedQueue.map(m=>m.id),['f-group-1','dc-group-27','f-semi-50','dc-semi-51','cb-g21'],
  'ordem explícita coloca classificatórias Fem BA/Masc DC, eliminatórias das duas e só então Masc CB');
const inferredTournament={scheduleWindow:{categoryPriority:[{day:'2026-12-19',categories:['Fem BA','Masc DC','Masc CB']}],
  interleavedPlan:sequencePlan}};
const inferredQueue=stagedQueue.slice().filter(m=>m.id!=='f-group-1').concat([
  {id:'f-group-1',category:'Fem BA',phaseIndex:0,scheduledGameNumber:1}
]);
inferredQueue.sort((a,b)=>order.compareSuggested(inferredTournament,inferredQueue,a,b));
assert.deepEqual(inferredQueue.map(m=>m.id),['f-group-1','dc-group-27','f-semi-50','dc-semi-51','cb-g21'],
  'plano schema 2 fornece a sequência por etapas mesmo sem phaseCallOrder salvo');
const manualEarlier = { id:'manual-early', scheduledGameNumber:19, scheduledAt:'2026-12-19T15:00:00Z' };
const manualLater = { id:'manual-late', scheduledGameNumber:20, scheduledAt:'2026-12-19T14:00:00Z' };
assert(order.compareSuggested(orderTournament,[],manualEarlier,manualLater,(t,m)=>({callOrder:m.id==='manual-early'?2:1})) > 0,
  'callOrder manual explícito precede número e horário da grade');
const organizerRescheduledEarlier = {id:'rescheduled-20',scheduledGameNumber:20,scheduledAt:'2026-12-19T09:00:00Z'};
const organizerRescheduledLater = {id:'rescheduled-19',scheduledGameNumber:19,scheduledAt:'2026-12-19T15:00:00Z'};
assert(order.compareSuggested(orderTournament,[],organizerRescheduledLater,organizerRescheduledEarlier) < 0,
  'a numeração planejada conserva a sequência mesmo se horários de reserva divergem');
const slotNumberOverride = {id:'slot-number',scheduledGameNumber:30,_gameNum:30,scheduledAt:'2026-12-19T15:00:00Z'};
assert(order.compareSuggested(orderTournament,[],slotNumberOverride,manualEarlier,
  (t,m)=>m.id==='slot-number'?{scheduledGameNumber:18}:{} ) < 0,
  'número previsto resolvido pelo slot é usado antes do número local');
const withoutPlannedNumber = { id:'unplanned', scheduledAt:'2026-12-19T08:00:00Z' };
assert(order.compareSuggested(orderTournament,[],withoutPlannedNumber,plannedSemiFem) > 0,
  'jogo sem posição planejada não ultrapassa jogos numerados');
const mixedQueue = [
  {id:'manual-a', scheduledAt:'2026-12-19T12:00:00Z', scheduledGameNumber:19},
  {id:'manual-b', scheduledAt:'2026-12-19T09:00:00Z', scheduledGameNumber:20},
  {id:'ordinary-c', scheduledAt:'2026-12-19T10:00:00Z'}
];
const resolveMixed = (t,m) => m.id==='manual-a' ? {callOrder:1} : m.id==='manual-b' ? {callOrder:2} : {};
function permutations(values) {
  if (values.length < 2) return [values];
  return values.flatMap((value,index)=>permutations(values.filter((_,i)=>i!==index)).map(rest=>[value,...rest]));
}
const mixedOrders = permutations(mixedQueue).map(items=>items.slice()
  .sort((a,b)=>order.compareSuggested(orderTournament,items,a,b,resolveMixed)).map(m=>m.id).join(','));
assert.equal(new Set(mixedOrders).size,1,'ordem total dá o mesmo resultado em qualquer ordem de entrada');
assert.equal(mixedOrders[0],'manual-a,manual-b,ordinary-c');
const dateSlotQueue = [
  {id:'slot-a'},
  {id:'next-day-b', day:'2026-12-20'},
  {id:'slot-c'},
  {id:'undated-d'}
];
const resolveDateSlot = (t,m)=>m.id==='next-day-b'?{callOrder:1,scheduledAt:'2026-12-20T10:00:00Z'}:
  (m.id==='slot-a'||m.id==='slot-c')
    ? {scheduledAt:m.id==='slot-a'?'2026-12-19T10:00:00Z':'2026-12-19T08:00:00Z'} : {};
const dateOrders = permutations(dateSlotQueue).map(items=>items.slice()
  .sort((a,b)=>order.compareSuggested(orderTournament,items,a,b,resolveDateSlot)).map(m=>m.id).join(','));
assert.equal(new Set(dateOrders).size,1,'datas do slot também entram como chave individual estável');
assert.equal(dateOrders[0],'slot-c,slot-a,next-day-b,undated-d');
const externalOrderTournament = { externalOfficialDraw:true };
assert(order.compareSuggested(externalOrderTournament,[],{scheduledGameNumber:20,scheduledAt:'2026-12-19T10:00:00Z'},
  {scheduledGameNumber:10,scheduledAt:'2026-12-19T09:00:00Z'}) > 0,
  'sorteio externo continua respeitando a reserva de horário');
const invalid = order.stages(t).map(s => ({...s}));
invalid.splice(1, 0, invalid.splice(2, 1)[0]);
invalid[1].parallel = true;
assert(!order.valid(invalid), 'a eliminatória não pode dividir a onda com sua própria classificatória');
t.scheduleWindow.phaseCallOrder = invalid;
assert(order.valid(order.stages(t)), 'uma ordem salva inválida usa a grade padrão');
delete t.scheduleWindow.phaseCallOrder;
assert(order.allowed(t,matches,game('Fem Diamante',0),done));
assert(order.covers(t,game('Fem Diamante',0)));
assert(!order.covers(t,{ id:'extra', category:'Extra', phaseIndex:0 }), 'jogo fora da grade mantém a checagem de data');
assert(!order.allowed(t,matches,game('Fem Prata',0),done));
const silverOpened = { ...game('Fem Prata',1), id:'silver-opened', officialGroupBracket:true,
  courtCalledAt:'2026-11-13T21:30:00Z' };
const silverNext = { ...game('Fem Prata',1), id:'silver-next', officialGroupBracket:true };
assert(!order.allowed(t,matches,silverNext,done),
  'antes da primeira chamada da Prata, a grade conserva a ordem das etapas');
assert(order.allowed(t,[...matches,silverOpened],silverNext,done),
  'após a primeira chamada oficial da Prata, o próximo confronto definido entra na fila');
assert(!order.allowed(t,[...matches,silverOpened],{...silverNext,p2:'TBD'},done),
  'partida com adversário ainda indefinido não pode ser chamada');
const earlyOuro = {...game('Fem Ouro',1), officialGroupBracket:true};
assert(order.allowed(t,matches,earlyOuro,done),
  'confronto Ouro oficial com duas duplas conhecidas pode ser chamado antes dos outros grupos terminarem');
assert(!order.allowed(t,matches,{ id:'prata-tb', category:'Fem Prata', isTieBreak:true, phaseIndex:0 },done));
matches.filter(m => m.category === 'Fem Diamante' && m.phaseIndex === 0).forEach(m => m.resultAt='x');
assert(order.allowed(t,matches,game('Fem Ouro',0),done),
  'Ouro começa após os 24 jogos Diamante, sem exigir sua chave materializada');
assert(order.allowed(t,matches,game('Fem Diamante',1),done),
  'Diamante definida entra na fila mesmo com grupos Ouro em andamento');
const pendingTie = { category:'Fem Diamante', status:'pending' };
t.phaseTieDecisions = { '0': { 'diamante-a1:1:2':pendingTie } };
assert(order.allowed(t,matches,game('Fem Ouro',0),done),
  'classificatória Ouro pode ocupar as outras quadras enquanto a simples Diamante aguarda');
assert(order.allowed(t,matches,game('Fem Diamante',1),done),
  'desempate de outro grupo não bloqueia um confronto Diamante já definido');
matches.filter(m => m.category === 'Fem Ouro' && m.phaseIndex === 0).forEach(m => m.resultAt='x');
assert(order.allowed(t,matches,game('Fem Diamante',1),done),
  'confronto Diamante com duas duplas definidas segue apesar do desempate de outro grupo');
const dependentElimination = { ...game('Fem Diamante',1), p2:'A definir' };
assert(!order.allowed(t,matches,dependentElimination,done),
  'confronto dependente da simples aguarda a dupla ainda indefinida');
delete t.phaseTieDecisions;
t.phaseCategoryMaterialized['Fem Diamante'] = {at:'x'};
t.phaseCategoryMaterialized['Fem Ouro'] = {at:'x'};
const model = fs.readFileSync('js/views/bracket-model.js', 'utf8');
const collectStart = model.indexOf('window._collectAllMatches = function _collectAllMatches');
const collectEnd = model.indexOf('\n  };', collectStart);
assert(collectStart > 0 && collectEnd > collectStart);
const context = { window:{} };
vm.createContext(context);
vm.runInContext(model.slice(collectStart, collectEnd + 5), context);
const mixedStorage = { matches:matches, rounds:[{matches:matches.map(m => ({...m, resultAt:undefined}))}],
  groups:[{ rounds:[{ matches:matches.map(m => ({...m, resultAt:undefined})) }] }] };
const duplicated = context.window._collectAllMatches(mixedStorage);
assert.equal(duplicated.length, matches.length * 3);
assert(order.allowed(t,duplicated,game('Fem Diamante',1),done));
assert(order.allowed(t,duplicated,game('Fem Ouro',1),done));
assert(!order.allowed(t,matches,game('Fem Prata',0),done));
matches.filter(m => m.phaseIndex === 1 && m.category !== 'Fem Prata').forEach(m => m.resultAt='x');
assert(order.allowed(t,matches,game('Fem Prata',0),done));
// A organização pode optar por sequenciar as eliminatórias em vez de dividi-las.
t.scheduleWindow.phaseCallOrder = order.stages(t).map(s => ({...s}));
t.scheduleWindow.phaseCallOrder[3].parallel = false;
matches.filter(m => m.category === 'Fem Diamante' && m.phaseIndex === 1).forEach(m => delete m.resultAt);
matches.filter(m => m.category === 'Fem Ouro' && m.phaseIndex === 1).forEach(m => delete m.resultAt);
assert(order.allowed(t,matches,game('Fem Diamante',1),done));
assert(!order.allowed(t,matches,game('Fem Ouro',1),done));
// A grade editada não pode exigir fases futuras para liberar o primeiro jogo.
// Fases cujas janelas se sobrepõem dividem as quadras de propósito.
const proposal = grid.suggest({ days:[{day:'2026-11-13',startTime:'08:00',endTime:'21:00'}],
  courts:8, gameDuration:30, callTime:5, warmupTime:5, eliminationPlayMinutes:25,
  categories:[{name:'Fem Diamante',groups:8},{name:'Fem Ouro',groups:16},{name:'Fem Prata',groups:12}] });
assert.equal(proposal.error, undefined);
const planned = { gameDuration:30, callTime:5, warmupTime:5, phaseCategoryMaterialized:{},
  scheduleWindow:{ interleavedPlan:{...proposal.plan, editorVersion:2} } };
const plannedMatches = categories.flatMap(([category, groups, elimination]) => [
  ...Array.from({length:groups}, (_, i) => ({ id:category+'-planned-g'+i, category, phaseIndex:0 })),
  ...Array.from({length:elimination}, (_, i) => ({ id:category+'-planned-e'+i, category, phaseIndex:1 }))
]);
plannedMatches.forEach(m => { m.p1 = 'Dupla A'; m.p2 = 'Dupla B'; });
const plannedGame = (category, phase) => plannedMatches.find(m => m.category === category && m.phaseIndex === phase);
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Diamante',0),done));
assert(!order.allowed(planned, plannedMatches, plannedGame('Fem Ouro',0),done));
plannedMatches.filter(m => m.category === 'Fem Diamante' && m.phaseIndex === 0).forEach(m => m.resultAt='x');
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Ouro',0),done));
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Diamante',1),done),
  'Diamante não aguarda o fechamento da classificatória Ouro');
planned.phaseCategoryMaterialized['Fem Diamante'] = {at:'x'};
plannedMatches.filter(m => m.category === 'Fem Ouro' && m.phaseIndex === 0).forEach(m => m.resultAt='x');
planned.phaseCategoryMaterialized['Fem Ouro'] = {at:'x'};
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Diamante',1),done));
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Ouro',1),done));
assert(!order.allowed(planned, plannedMatches, plannedGame('Fem Prata',0),done),
  'Prata espera as eliminatórias Diamante e Ouro, mesmo com janelas sobrepostas');
plannedGame('Fem Prata',0).courtCalledAt = '2026-11-13T18:30:00Z';
assert(order.allowed(planned, plannedMatches, plannedMatches.find(m => m.category === 'Fem Prata' && m.phaseIndex === 0 && !m.courtCalledAt),done),
  'após a organização iniciar a Prata, os próximos grupos podem ser chamados sem aguardar todos os placares da Ouro');
delete plannedGame('Fem Prata',0).courtCalledAt;
plannedMatches.filter(m => m.phaseIndex === 1 && m.category !== 'Fem Prata')
  .forEach(m => { m.resultAt = 'x'; });
assert(order.allowed(planned, plannedMatches, plannedGame('Fem Prata',0),done));
const sameTime = { ...planned, phaseCategoryMaterialized:{}, scheduleWindow:{
  interleavedPlan:{ ...proposal.plan, editorVersion:2, blocks:proposal.plan.blocks.map(block =>
    block.kind === 'elimination' && block.category === 'Fem Diamante'
      ? { ...block, startTime:'08:00' } : block) }
} };
const simultaneousMatches = plannedMatches.map(match => ({...match}));
simultaneousMatches.filter(match => match.category === 'Fem Diamante' && match.phaseIndex === 0)
  .forEach(match => { delete match.resultAt; });
assert(!order.allowed(sameTime, simultaneousMatches, plannedGame('Fem Diamante',1), done),
  'eliminatória não pode começar junto com sua própria classificatória inconclusa');
simultaneousMatches.filter(match => match.category === 'Fem Diamante' && match.phaseIndex === 0)
  .forEach(match => { match.resultAt = 'x'; });
sameTime.phaseCategoryMaterialized['Fem Diamante'] = {at:'x'};
assert(order.allowed(sameTime, simultaneousMatches, plannedGame('Fem Diamante',1), done));
console.log('Fila libera Ouro após jogos Diamante e aguarda desempate antes da eliminatória');
