'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('js/views/phase-grid-editor.js','utf8');
const state={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'20:00'},{day:'2026-12-20',startTime:'09:00',endTime:'20:00'}],categoryWindows:[],categoryDistribution:[],categoryCourts:[],categoryOpenings:[{category:'A',day:'2026-12-19',startTime:'09:00',courts:[1]}]},valuesByDay:{},categoryByKey:{},courtsByKey:{},distributionByCategory:{},globalStartBaseline:'09:00',globalEndBaseline:'20:00',locked:false};
const window={ScoreplacePhaseGridPlan:{minutes(value){const [h,m]=String(value).split(':').map(Number);return h*60+m;},
  gameStarts(tile){const start=this.minutes(tile.startTime);return tile.games===3?[start,start+35,start+60]:[start];},
  groupLabel(tile){return String(tile.groupNumber);}},_estimatedGameHoursState:state,
  _getCreateFormCategoryData(){return {combinedCategories:['A','B','C','D']};}};
const document={getElementById(id){return id==='tourn-court-count'?{value:'6'}:null;},addEventListener(){}};
vm.runInNewContext(source,{window,document,Date,Set,Array,Object,Number,String,Math,JSON,encodeURIComponent,decodeURIComponent});
let html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19','2026-12-20'],courtCount:6,state});
assert.match(html,/Grade de categorias/);assert.match(html,/category-grid-lane/);
assert.doesNotMatch(html,/Cruzar grupos exige/,'erro esportivo não ocupa a grade');
let refreshed=0;window._phaseGridSuggest=()=>{refreshed++;return {tiles:[]};};window._renderEstimatedGameHours=()=>{};window._estimatedGameDays=()=>['2026-12-19','2026-12-20'];
window._categoryGridAdd({dataset:{category:encodeURIComponent('A')}});
assert.equal(state.categoryByKey['A\0'+'2026-12-19'].startTime,'09:00');
assert.equal(state.categoryByKey['A\0'+'2026-12-19'].endTime,'20:00');
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19','2026-12-20'],courtCount:6,state});
assert.match(html,/Quadra 6/);
assert.match(html,/data-time="09:00" style="top:0px"/,'09:00 aparece exatamente na primeira linha do dia');
state.courtsByKey['A\0'+'2026-12-19']=[1,2];
window._categoryGridMoveControl({dataset:{field:'day'},value:'2026-12-20',closest(){return {dataset:{category:encodeURIComponent('A'),day:'2026-12-19'},querySelector(){return {value:'09:00'};}};}});
assert.equal(state.categoryByKey['A\0'+'2026-12-19'],null);
assert.equal(state.categoryByKey['A\0'+'2026-12-20'].startTime,'09:00');
assert.deepEqual(state.courtsByKey['A\0'+'2026-12-20'],[1,2]);
assert.equal(state.courtsByKey['A\0'+'2026-12-19'],null);
assert.equal(state.openingsByCategory.A.day,'2026-12-20');
assert.equal(state.saved.categoryOpenings.length,1);
window._phaseCallOrderState={tiles:[{category:'A',day:'2026-12-20',startTime:'09:00',duration:45,games:2,court:1},{category:'A',day:'2026-12-20',startTime:'09:00',duration:45,games:2,court:2}]};
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19','2026-12-20'],courtCount:6,state});
assert.match(html,/4 jogos · 09:00–09:45/);
assert.ok(refreshed>=2);
['B','C','D'].forEach(category=>window._categoryGridAdd({dataset:{category:encodeURIComponent(category)}}));
const assigned=['B','C','D'].map(category=>state.courtsByKey[category+'\0'+'2026-12-19']);
assert.ok(assigned.every(courts=>courts && courts.length>=1));
const parallelState={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'20:00'}],categoryWindows:[],categoryCourts:[]},
  valuesByDay:{},categoryByKey:{},courtsByKey:{},distributionByCategory:{},globalStartBaseline:'09:00',globalEndBaseline:'20:00',locked:false};
for(const category of ['A','B','C','D']) parallelState.categoryByKey[category+'\0'+'2026-12-19']={category,day:'2026-12-19',startTime:'09:00',endTime:'20:00'};
window._estimatedGameHoursState=parallelState;
window._phaseCallOrderState=null;
let previewCourts=[];
window._phaseGridSuggest=()=>{
  const tiles=[];
  for(const category of ['A','B','C','D']){
    const courts=window._estimatedGameHoursState.courtsByKey[category+'\0'+'2026-12-19'] || [];
    previewCourts.push(...courts);
    for(const court of courts) tiles.push({category,day:'2026-12-19',startTime:'09:00',duration:35*Math.ceil(6/courts.length),games:Math.ceil(6/courts.length),court});
  }
  return {tiles};
};
const before=JSON.stringify(parallelState);
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:6,state:parallelState});
assert.equal(JSON.stringify(parallelState),before,'prévia não altera a agenda salva');
assert.deepEqual([...new Set(previewCourts)].sort(),[1,2,3,4,5,6]);
assert.match(html,/6 jogos · 09:00–10:45/);
assert.match(html,/6 jogos · 09:00–12:30/);
assert.doesNotMatch(html,/Término a calcular/);
assert.match(html,/Quadra 1<\/span>.*Quadra 6<\/span>/,'as seis quadras aparecem na grade');
assert.equal((html.match(/class="category-grid-position"/g)||[]).length,4,'quatro categorias têm resumos separados da linha do tempo');
window._phaseCallOrderState={tiles:[{category:'A',day:'2026-12-19',startTime:'09:00',duration:75,court:1}]};
window._categoryGridAfterControl({value:'A',closest(){return {dataset:{category:encodeURIComponent('B'),day:'2026-12-19'}};}});
assert.equal(parallelState.categoryByKey['B\0'+'2026-12-19'].startTime,'10:45');
assert.equal(parallelState.timingOrders[0].boundary,'after_end');
assert.equal(parallelState.timingOrders[0].before,'A');
window._phaseCallOrderState={tiles:[
  {category:'A',day:'2026-12-19',startTime:'09:00',duration:75,court:1},
  {category:'B',day:'2026-12-19',startTime:'10:45',duration:45,court:2},
  {category:'C',day:'2026-12-19',startTime:'09:00',duration:45,court:3},
  {category:'D',day:'2026-12-19',startTime:'09:00',duration:45,court:4}
]};
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:6,state:parallelState});
assert.match(html,/data-category="B" data-day="2026-12-19" data-court="2"[^>]+style="top:168px;/,'bloco da categoria seguinte aparece depois do término na quadra projetada');
window._phaseGridSuggest=()=>({tiles:[{category:'A',day:'2026-12-19',startTime:'09:00',duration:60,court:1},
  {category:'B',day:'2026-12-19',startTime:parallelState.categoryByKey['B\0'+'2026-12-19'].startTime,duration:30,court:2}]});
window._categoryGridRefresh();
assert.equal(parallelState.categoryByKey['B\0'+'2026-12-19'].startTime,'10:00','recalcula o início após a duração da anterior mudar');
parallelState.categoryByKey['B\0'+'2026-12-19'].startTime='09:00';
parallelState.timingOrders=[];
const oneCourtState=JSON.parse(JSON.stringify(parallelState));
window._estimatedGameHoursState=oneCourtState;
window._phaseCallOrderState=null;
window._phaseGridSuggest=()=>({error:'Cruzar grupos exige classificatória em grupos com rodízio.'});
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:2,state:oneCourtState});
assert.match(html,/4 categorias começam às 09:00/,'excesso de categorias não muda horário nem sobrepõe quadras');
assert.doesNotMatch(html,/Cruzar grupos exige/,'falha de formato fica fora dos cartões');
assert.match(html,/Início 09:00/,'sem projeção, não inventa duração');
const magnetState=JSON.parse(JSON.stringify(parallelState));
magnetState.categoryByKey['B\0'+'2026-12-19']=null;
magnetState.categoryByKey['C\0'+'2026-12-19']=null;
magnetState.categoryByKey['D\0'+'2026-12-19']=null;
magnetState.courtsByKey={};
window._estimatedGameHoursState=magnetState;
let droppedTime;
window._categoryGridRefresh=()=>{droppedTime=magnetState.categoryByKey['A\0'+'2026-12-19'].startTime;};
function drop(clientY,target,category='A',clientX=50){window._categoryGridDrop({preventDefault(){},currentTarget:{dataset:{day:'2026-12-19'},getBoundingClientRect(){return {top:100,left:0,width:600};}},target,clientY,clientX,dataTransfer:{getData(){return JSON.stringify({category,day:'2026-12-19'});}}});}
drop(143.2,{closest(){return null;}});
assert.equal(droppedTime,'09:27','fora do raio magnético, conserva o minuto escolhido');
drop(111.2,{closest(){return null;}});
assert.equal(droppedTime,'09:00','próximo ao início do dia, atrai para 09:00');
drop(120,{closest(){return {dataset:{time:'09:00'}};}});
assert.equal(droppedTime,'09:00','drop no marcador 09:00 conserva exatamente 09:00');
window._categoryGridDragTiles=[{category:'A',day:'2026-12-19',startTime:'09:00',duration:75,court:1}];
drop(213.6,{closest(){return null;}},'B');
assert.equal(magnetState.categoryByKey['B\0'+'2026-12-19'].startTime,'10:15','perto do fim atrai para depois da categoria');
assert.equal(magnetState.timingOrders[0].boundary,'after_end','a ordem magnética persiste');
magnetState.openingsByCategory.A.courts=[1,2,3,4];
drop(111.2,{closest(){return null;}},'B',550);
assert.equal(magnetState.categoryByKey['B\0'+'2026-12-19'].startTime,'09:00','perto do início alinha categorias');
assert.equal(magnetState.timingOrders.length,0,'alinhamento substitui ordem posterior');
const reservedState=JSON.parse(JSON.stringify(parallelState));
reservedState.categoryByKey['C\0'+'2026-12-19']=null;reservedState.categoryByKey['D\0'+'2026-12-19']=null;
reservedState.courtsByKey={['A\0'+'2026-12-19']:[1,2],['B\0'+'2026-12-19']:null};
window._estimatedGameHoursState=reservedState;
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:2,state:reservedState});
assert.match(html,/deixam 1 categoria sem quadra livre/,'quadras fixadas não deixam a outra categoria usar todas implicitamente');
window._estimatedGameHoursState=parallelState;
let drawWarning;
window._findTournamentById=()=>({id:'tour-draft',currentPhaseIndex:0,editorDraftV1:{issues:['group_cross_incomplete']}});
window.showAlertDialog=(...args)=>{drawWarning=args;};
assert.equal(window._openMonarchPreDrawReview('tour-draft'),false);
assert.match(drawWarning[1],/classificatória em duplas com rodízio/);
const historical=JSON.parse(JSON.stringify(parallelState));historical.locked=true;
window._estimatedGameHoursState=historical;
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:6,state:historical});
assert.match(html,/data-field="afterCategory"[^>]*disabled/,'agenda já sorteada não oferece ordem editável');
const historicalBefore=JSON.stringify(historical);
drop(213.6,{closest(){return null;}},'B');
assert.equal(JSON.stringify(historical),historicalBefore,'arrasto não altera agenda histórica bloqueada');
const solo={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}],categoryWindows:[],categoryCourts:[]},
  valuesByDay:{},categoryByKey:{['A\0'+'2026-12-19']:{category:'A',day:'2026-12-19',startTime:'09:00',endTime:'19:00'}},
  courtsByKey:{},globalStartBaseline:'09:00',globalEndBaseline:'19:00',locked:false};
window._estimatedGameHoursState=solo;
window._phaseCallOrderState={tiles:[1,2,3,4].map(groupNumber=>({category:'A',day:'2026-12-19',phaseIndex:0,kind:'groups',groupNumber,
  startTime:'09:00',duration:85,games:3,court:groupNumber})).concat([1,2,3,4].map((_,index)=>({category:'A',day:'2026-12-19',phaseIndex:1,
  kind:'elimination',startTime:index<2?'10:25':'11:00',duration:35,games:1,court:index%2+1,
  display:{stage:index<2?'Semifinal':index===2?'Final':'3º lugar'}})))};
html=window._categoryAllocationGridHtml({categories:['A','B','C','D'],days:['2026-12-19'],courtCount:6,state:solo});
assert.equal((html.match(/class="category-grid-block(?: category-grid-block-elimination)?" draggable="true" data-category="A"/g)||[]).length,3,
  'os jogos aparecem em blocos de fase legíveis e inteiramente arrastáveis');
assert.equal((html.match(/class="category-grid-block category-grid-block-elimination" draggable="true" data-category="A"/g)||[]).length,2,
  'semifinais e decisões têm tonalidade diferente em duas quadras');
assert.match(html,/A · Semifinal/);assert.match(html,/A · Final e 3º lugar/);
assert.match(html,/category-grid-phase-elimination/,'o resumo distingue a eliminatória');
assert.match(html,/09:00 · Grupo 1 na quadra 1/);
assert.match(html,/type="range" min="1" max="4" value="4"/,'não oferece mais quadras que grupos simultâneos');
window._phaseCallOrderState=null;
window._phaseGridSuggest=()=>({tiles:[]});
window._estimatedGameDays=()=>['2026-12-19'];
window._categoryGridAdd({dataset:{category:'B'}});
assert.deepEqual(solo.courtsByKey['A\0'+'2026-12-19'],[1,2,3]);
assert.deepEqual(solo.courtsByKey['B\0'+'2026-12-19'],[4,5,6]);
window._categoryGridSetCourtCount({dataset:{category:'A',day:'2026-12-19'},value:'4'});
assert.deepEqual(solo.courtsByKey['A\0'+'2026-12-19'],[1,2,3,4], 'organizador amplia a primeira categoria para quatro quadras');
assert.deepEqual(solo.courtsByKey['B\0'+'2026-12-19'],[5,6], 'a segunda recebe as duas quadras restantes');
const capacityState={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}],categoryWindows:[],categoryCourts:[]},
  valuesByDay:{},categoryByKey:{},courtsByKey:{},globalStartBaseline:'09:00',globalEndBaseline:'19:00',locked:false};
window._estimatedGameHoursState=capacityState;
window._f2GetConfig=()=>({classifAtiva:false,eliminatoria:{openReiRainha:true}});
document.getElementById=id=>({
  'tourn-court-count':{value:'6'},'tourn-custom-category-capacity':{checked:true},
  'tourn-max-by-category':{value:JSON.stringify({A:8,B:16})}
})[id] || null;
window._categoryGridAdd({dataset:{category:'A'}});
assert.deepEqual(capacityState.courtsByKey['A\0'+'2026-12-19'],[1,2], 'dois quartetos usam só duas quadras quando a categoria está sozinha');
window._categoryGridAdd({dataset:{category:'B'}});
assert.deepEqual(capacityState.courtsByKey['A\0'+'2026-12-19'],[1,2]);
assert.deepEqual(capacityState.courtsByKey['B\0'+'2026-12-19'],[3,4,5,6], 'quatro quartetos recebem as outras quatro quadras');
capacityState.categoryByKey['B\0'+'2026-12-19']=null;
capacityState.courtsByKey={};capacityState.autoCourtsByKey={};
document.getElementById=id=>({'tourn-court-count':{value:'6'},'tourn-custom-category-capacity':{checked:true},
  'tourn-max-by-category':{value:JSON.stringify({A:32})}})[id] || null;
window._categoryGridAdd({dataset:{category:'A'}});
assert.equal(capacityState.courtsByKey['A\0'+'2026-12-19'],undefined,
  'se os grupos podem usar todas as seis quadras, não persiste uma restrição redundante inválida');
const overlap=JSON.parse(JSON.stringify(capacityState));
overlap.categoryByKey['B\0'+'2026-12-19']={category:'B',day:'2026-12-19',startTime:'10:00',endTime:'19:00'};
overlap.courtsByKey={};overlap.autoCourtsByKey={};
window._estimatedGameHoursState=overlap;
window._phaseCallOrderState={tiles:[{category:'A',day:'2026-12-19',startTime:'09:00',duration:150,court:1}]};
window._categoryGridAdd({dataset:{category:'A'}});
assert.deepEqual(overlap.courtsByKey['A\0'+'2026-12-19'],[1,2,3]);
assert.deepEqual(overlap.courtsByKey['B\0'+'2026-12-19'],[4,5,6],
  'início diferente ainda divide quadras enquanto a primeira categoria estiver em andamento');
overlap.categoryByKey['B\0'+'2026-12-19'].startTime='12:00';
window._categoryGridAdd({dataset:{category:'A'}});
assert.equal(overlap.courtsByKey['B\0'+'2026-12-19'],undefined,
  'categoria posterior ao término pode reutilizar as seis quadras');
const lanes={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}],categoryWindows:[],categoryCourts:[]},
  valuesByDay:{},categoryByKey:{['A\0'+'2026-12-19']:{category:'A',day:'2026-12-19',startTime:'09:00',endTime:'19:00'}},
  courtsByKey:{['A\0'+'2026-12-19']:[1,2,3,4]},openingsByCategory:{A:{category:'A',day:'2026-12-19',startTime:'09:00',courts:[1,2,3,4]}},
  globalStartBaseline:'09:00',globalEndBaseline:'19:00'};
window._estimatedGameHoursState=lanes;
window._getCreateFormCategoryData=()=>({combinedCategories:['A','B','C']});
window._estimatedGameDays=()=>['2026-12-19'];
window._categoryGridRefresh=()=>{};
window._categoryGridDragTiles=[1,2,3,4].map(groupNumber=>({category:'B',day:'2026-12-19',phaseIndex:0,kind:'groups',groupNumber,
  startTime:'09:00',duration:85,games:3,court:groupNumber}));
window._categoryGridDrop({preventDefault(){},currentTarget:{dataset:{day:'2026-12-19'},getBoundingClientRect(){return {top:100,left:0,width:600};}},
  target:{closest(){return {dataset:{time:'09:00'}};}},clientY:100,clientX:450,
  dataTransfer:{getData(){return JSON.stringify({category:'B',day:''});}}});
assert.equal(lanes.openingsByCategory.B.courts.join(','),'5,6', 'soltar na quinta coluna fixa a abertura nas quadras 5 e 6');
assert.equal(lanes.courtsByKey['B\0'+'2026-12-19'].join(','),'5,6','todos os grupos masculinos ficam nas quadras escolhidas até terminar a categoria');
assert.equal(lanes.openingsByCategory.A.courts.join(','),'1,2,3,4','a abertura feminina permanece nas quadras 1 a 4');
window._phaseCallOrderState={tiles:[
  ...[1,2,3,4].map(court=>({category:'A',day:'2026-12-19',phaseIndex:0,kind:'groups',groupNumber:court,startTime:'09:00',duration:85,games:3,court})),
  ...[5,6].map((court,index)=>({category:'B',day:'2026-12-19',phaseIndex:0,kind:'groups',groupNumber:index+1,startTime:'09:00',duration:85,games:3,court})),
  ...[5,6].map((court,index)=>({category:'B',day:'2026-12-19',phaseIndex:0,kind:'groups',groupNumber:index+3,startTime:'10:25',duration:85,games:3,court}))
]};
lanes.categoryByKey['C\0'+'2026-12-19']={category:'C',day:'2026-12-19',startTime:'11:00',endTime:'19:00'};
window._categoryGridMoveControl({dataset:{field:'startTime'},value:'11:00',closest(){return {dataset:{category:'C',day:'2026-12-19'},querySelector(){return {value:'11:00'};}};}});
assert.equal(lanes.courtsByKey['C\0'+'2026-12-19'],undefined,
  'categoria posterior não fica artificialmente presa à abertura das anteriores');
html=window._categoryAllocationGridHtml({categories:['A','B','C'],days:['2026-12-19'],courtCount:6,state:lanes});
assert.match(html,/09:00 · Grupo 1 na quadra 5/);
assert.match(html,/10:25 · Grupo 3 na quadra 5/);
assert.match(html,/12 jogos · 09:00–11:50/,'o resumo masculino cobre os quatro grupos até o fim dos jogos');
assert.equal((html.match(/class="category-grid-block" draggable="true" data-category="B"/g)||[]).length,2,
  'os doze jogos masculinos aparecem em dois blocos, cada um com dois grupos');
assert.match(html,/data-category="B" data-day="2026-12-19" data-court="5"[^>]+style="top:0px;left:66\.66666666666667%/,
  'primeira onda masculina aparece nas quadras 5 e 6 sem esconder o feminino');
assert.match(html,/data-category="B" data-day="2026-12-19" data-court="5"[^>]+style="top:136px;left:66\.66666666666667%/,
  'segunda onda masculina permanece nas quadras 5 e 6 às 10:25');
assert.doesNotMatch(html,/A quadra 1 foi atribuída/);
const previewState={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}],categoryWindows:[],categoryCourts:[]},
  valuesByDay:{},categoryByKey:{['A\0'+'2026-12-19']:{category:'A',day:'2026-12-19',startTime:'09:00',endTime:'19:00'}},
  courtsByKey:{['A\0'+'2026-12-19']:[1,2,3,4]},globalStartBaseline:'09:00',globalEndBaseline:'19:00'};
let projectedPreview;
const previewWindow={ScoreplacePhaseGridPlan:{minutes:window.ScoreplacePhaseGridPlan.minutes,
  suggestProjected(t,days,context,projection){projectedPreview={t,days,projection};return {plan:{},tiles:projection.jobs};}},
  _estimatedGameHoursState:previewState,_estimatedGameDays:()=>['2026-12-19'],
  _getCreateFormCategoryData:()=>({combinedCategories:['A','B']}),
  _f2GetConfig:()=>({classifAtiva:false,eliminatoria:{openReiRainha:true}}),
  _f2ProjectCurrentPhases:()=>({tournament:{},phases:[{}],jobs:[{category:'A',games:12},{category:'B',games:12}],capacities:[16,16]}),
  _readEstimatedGameHours:()=>({mode:'organizer',days:[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}],
    categoryWindows:[previewState.categoryByKey['A\0'+'2026-12-19']],categoryCourts:[{category:'A',day:'2026-12-19',courts:[1,2,3,4]}]})};
const previewDocument={getElementById(id){return ({'tourn-court-count':{value:'6'},'tourn-max-per-category':{value:'16'},
  'tourn-game-duration':{value:'25'},'tourn-call-time':{value:'5'},'tourn-warmup-time':{value:'5'}})[id] || null;},addEventListener(){}};
vm.runInNewContext(source,{window:previewWindow,document:previewDocument,Date,Set,Array,Object,Number,String,Math,JSON,encodeURIComponent,decodeURIComponent});
const onlyPlaced=previewWindow._phaseGridSuggest({previewOnly:true,quiet:true});
assert.equal(onlyPlaced.tiles.length,1,'a prévia não ocupa quadras com uma categoria ainda fora da grade');
assert.deepEqual(Array.from(projectedPreview.t.combinedCategories),['A']);
assert.deepEqual(Array.from(projectedPreview.projection.capacities),[16]);
const balancedCategories=['Fem BA','Fem BC','Fem CD','Fem D','Masc BA','Masc BC','Masc CD'];
const balancedState={mode:'organizer',autoCourtPriority:true,saved:{days:[
  {day:'2026-12-19',startTime:'09:00',endTime:'19:00'},
  {day:'2026-12-20',startTime:'09:00',endTime:'19:00'}],categoryWindows:[]},
  categoryByKey:{},distributionByCategory:{},globalStartBaseline:'09:00',globalEndBaseline:'19:00'};
const balancedWindow={ScoreplacePhaseGridPlan:window.ScoreplacePhaseGridPlan,
  _getCreateFormCategoryData:()=>({combinedCategories:balancedCategories})};
const balancedDocument={documentElement:{lang:'pt-BR'},addEventListener(){},getElementById(id){return id==='tourn-max-by-category'?
  {value:JSON.stringify(Object.fromEntries(balancedCategories.map((name,index)=>[name,[16,16,32,16,8,16,16][index]])))}:null;}};
vm.runInNewContext(source,{window:balancedWindow,document:balancedDocument,Date,Set,Array,Object,Number,String,Math,JSON,encodeURIComponent,decodeURIComponent,Intl});
const balancedHtml=balancedWindow._categoryAllocationGridHtml({categories:balancedCategories,days:['2026-12-19','2026-12-20'],courtCount:6,state:balancedState});
assert.equal((balancedHtml.match(/class="category-grid-priority"/g)||[]).length,1,'os boxes vêm antes das grades');
assert.equal((balancedHtml.match(/class="category-grid-day-stack"/g)||[]).length,2,'cada data tem seu box');
assert.equal((balancedHtml.match(/class="category-grid-priority-item"/g)||[]).length,7);
assert.doesNotMatch(balancedHtml,/category-grid-priority-item[^>]*>[^<]*<[^>]*>.*?Previsto/);
assert.equal((balancedHtml.match(/class="category-grid-day"/g)||[]).length,2,'as duas grades ficam abaixo da pilha');
assert.deepEqual(balancedCategories.map(name=>['2026-12-19','2026-12-20'].find(day=>
  !!balancedState.categoryByKey[name+'\0'+day])),
  ['2026-12-19','2026-12-19','2026-12-19','2026-12-20','2026-12-20','2026-12-20','2026-12-20'],
  'a primeira divisão usa carga estimada, mantendo a ordem e equilibrando os dias');
const sequenceState={mode:'organizer',saved:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'12:00'}],categoryWindows:[],categoryCourts:[]},
  categoryByKey:{['A\0'+'2026-12-19']:{category:'A',day:'2026-12-19',startTime:'09:00',endTime:'12:00'}},
  courtsByKey:{},globalStartBaseline:'09:00',globalEndBaseline:'12:00',locked:false};
window._estimatedGameHoursState=sequenceState;
window._phaseCallOrderState={tiles:['09:00','09:30','10:00','10:45'].map((startTime,index)=>({
  id:'seq-'+index,category:'A',day:'2026-12-19',phaseIndex:0,kind:'groups',round:1,
  groupNumber:index+1,startTime,duration:30,games:1,court:1}))};
html=window._categoryAllocationGridHtml({categories:['A'],days:['2026-12-19'],courtCount:2,state:sequenceState});
assert.equal((html.match(/data-seq="start"/g)||[]).length,1);
assert.equal((html.match(/data-seq="middle"/g)||[]).length,1);
assert.equal((html.match(/data-seq="end"/g)||[]).length,1);
assert.equal((html.match(/data-seq="single"/g)||[]).length,1,'pausa quebra o bloco');
assert.match(html,/aria-label="A · Rei\/Rainha · 3 jogos · 09:00–10:30"/);
assert.match(html,/data-seq="middle"[^>]*title="A · Rei\/Rainha · 1 jogo · 09:30–10:00"/);
assert.equal((html.match(/class="category-grid-block-remove"/g)||[]).length,0);
assert.equal((html.match(/category-grid-block-remove/g)||[]).length,2,'um X por sequência e outro no run isolado');
console.log('Grade de categorias: dias, arrasto/controle, duração e dados preservados');
