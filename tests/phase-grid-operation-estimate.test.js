'use strict';
const assert=require('node:assert/strict'),{G,w}=require('./universal-phase-grid.test'),frozen=require('./fixtures/phase-grid-timing-v1.json');
const t=structuredClone(frozen.t),D=frozen.days;
G.assertPlan(t,frozen.plan,D,w);
const oldTiles=G.expand(frozen.plan,t),oldFinal=oldTiles.find(tile=>tile.kind==='elimination' && tile.round===2);
assert.equal(oldFinal.duration,25,'plano antigo mantém preparação conforme contrato congelado');
const proposed=G.suggestProjected(t,D,w);assert(!proposed.error,proposed.error);assert.equal(proposed.plan.timingVersion,2);
G.assertPlan(t,proposed.plan,D,w);assert(proposed.tiles.filter(tile=>tile.kind==='elimination').every(tile=>tile.duration===35));
const before=JSON.stringify(t),start=performance.now(),estimate=G.estimateOperation(t,w),elapsed=performance.now()-start;
assert.equal(estimate.matches,92);assert.equal(estimate.minutes,440);assert.equal(estimate.realCount,48);assert.equal(estimate.pairCount,0);
const defaultDays=[{day:'2000-01-01',startTime:'00:00',endTime:'23:59'}];
const defaultProjection=G.suggestProjected(t,defaultDays,w);
const expectedEnd=defaultProjection.tiles.reduce((last,tile)=>Math.max(last,Date.parse(tile.day+'T'+tile.startTime+':00Z')+tile.duration*60000),0);
assert.equal(estimate.endAtLocal,new Date(expectedEnd).toISOString().slice(0,16),'fim civil corresponde ao último bloco, inclusive os paralelos');
assert.equal(G.estimateOperation(t,w),estimate,'segundo acesso do snapshot reutiliza cálculo');assert.equal(JSON.stringify(t),before,'estimativa sem datas nunca grava/muda torneio');
const published={...t,sorteioDrawId:'published',scheduleWindow:{days:D,interleavedPlan:frozen.plan}};
assert.equal(G.estimateOperation(published,w).minutes,430,'publicado preserva horários v1');assert.equal(published.scheduleWindow.interleavedPlan.timingVersion,undefined);
const publishedTiles=G.expand(frozen.plan,published);
const publishedEnd=publishedTiles.reduce((last,tile)=>Math.max(last,Date.parse(tile.day+'T'+tile.startTime+':00Z')+tile.duration*60000),0);
assert.equal(G.estimateOperation(published,w).endAtLocal,new Date(publishedEnd).toISOString().slice(0,16),'depois do sorteio usa o plano salvo');
const draft={...t,scheduleWindow:{days:D,interleavedPlan:frozen.plan}};assert.equal(G.estimateOperation(draft,w).minutes,440,'proposta não sorteada adota política nova');
const broken=structuredClone(t);broken.maxParticipantsByCategory['Categoria B']=3;assert(G.estimateOperation(broken,w).error,'não inventa47jogos se configuração inválida');
// A ficha pública precisa contar as chaves independentes até a decisão do título,
// inclusive o terceiro lugar, e usar a agenda de quadras em vez de uma chave
// fictícia contendo todas as duplas de todas as categorias.
const categories=['A','B','C','D','E','F','G'],sizes=[16,16,32,16,8,16,16];
const format=w.FORMAT2.defaultConfig('Beach Tennis');
Object.assign(format,{classifAtiva:false,disputa:'dupla',parceria:'fixa'});
Object.assign(format.eliminatoria,{ativa:true,openReiRainha:false,reiRainhaCut:2,
  politicaDaChave:'repescagem',terceiro:true,formacao:'performance',semeadura:'performance',linhas:1,dupla:false});
const eventDays=[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'},
  {day:'2026-12-20',startTime:'09:00',endTime:'19:00'}];
const event={fmt2:format,sport:'Beach Tennis',teamSize:2,combinedCategories:categories,
  maxParticipantsByCategory:Object.fromEntries(categories.map((name,index)=>[name,sizes[index]])),
  courtCount:6,gameDuration:25,callTime:5,warmupTime:5,setupScope:'first_round',
  scheduleWindow:{days:eventDays}};
const projected=G.project(event,w);
assert.deepEqual(categories.map(name=>projected.jobs.filter(job=>job.category===name).reduce((sum,job)=>sum+job.games,0)),
  [8,8,16,8,4,8,8],'sete chaves incluem final e terceiro lugar por categoria');
const full=G.estimateOperation(event,w);
assert.equal(full.matches,60);
assert.equal(full.minutes,350,'6 quadras e etapas por categoria: 5h50, não 7h35 de uma chave única');
assert.equal(full.endAtLocal,'2026-12-19T14:50');
const opening=structuredClone(event);opening.fmt2.eliminatoria.openReiRainha=true;
const openingProjection=G.project(opening,w);
assert.deepEqual([0,1].map(index=>openingProjection.jobs.filter(job=>job.phaseIndex===index).reduce((sum,job)=>sum+job.games,0)),
  [90,29],'Rei/Rainha: 30 grupos × 3 jogos; eliminatória inclui semifinais, finais e terceiros lugares');
assert.deepEqual(categories.map(name=>[0,1].map(index=>openingProjection.jobs.filter(job=>job.category===name && job.phaseIndex===index)
  .reduce((sum,job)=>sum+job.games,0))),
  [[12,4],[12,4],[24,8],[12,4],[6,1],[12,4],[12,4]],
  'quartetos de 8/16/32 pessoas geram 6/12/24 preliminares e toda a chave até a final');
const openingForecast=G.estimateOperation(opening,w);
assert.equal(openingForecast.matches,119);
assert.deepEqual(openingForecast.phaseMatches,[{label:'Rei/Rainha',matches:90},{label:'Eliminatória',matches:29}]);
assert.equal(openingForecast.minutes,600);
assert.equal(openingForecast.pairCount,0,'rodízio não é rotulado como 60 duplas fixas');
assert.equal(openingForecast.format,'Rei/Rainha + Eliminatórias');
// Mantém a final direta nas regras gerais, com duas semifinais em uma categoria.
const smallCategory=categories[sizes.indexOf(8)];
const mixedCut=structuredClone(opening);
const defaultCut=mixedCut.fmt2.eliminatoria.reiRainhaCut;
const expandedCut=4;
mixedCut.fmt2.eliminatoria.formationQualificationCategoryRules=categories.map(category=>({
  category,perGroup:category===smallCategory ? expandedCut : defaultCut
}));
const openingSnapshot=JSON.stringify(opening);
const mixedSnapshot=JSON.stringify(mixedCut);
const mixedProjection=G.project(mixedCut,w);
const unchangedPositions=jobs=>jobs
  .filter(job=>job.phaseIndex===0 || job.category!==smallCategory)
  .map(job=>[job.category,job.phaseIndex,G.positionKey(job),job.games,job.display])
  .sort((a,b)=>a[2].localeCompare(b[2]));
assert.deepEqual(unchangedPositions(mixedProjection.jobs),unchangedPositions(openingProjection.jobs),
  'mudar o corte de uma categoria preserva a abertura inteira e as chaves das outras categorias');
const smallCategoryStages=jobs=>jobs
  .filter(job=>job.category===smallCategory && job.phaseIndex===1)
  .map(job=>job.display.stage).sort();
assert.deepEqual(smallCategoryStages(openingProjection.jobs),['Final']);
const smallGroupCount=opening.maxParticipantsByCategory[smallCategory]/4;
const advancingPairs=smallGroupCount*expandedCut/2;
const semifinals=advancingPairs/2;
const thirdPlace=opening.fmt2.eliminatoria.terceiro && semifinals===2 ? ['3º lugar'] : [];
const expectedStages=[...Array(semifinals).fill('Semifinal'),'Final',...thirdPlace].sort();
assert.deepEqual(smallCategoryStages(mixedProjection.jobs),expectedStages,
  'quatro classificados por grupo geram duas semifinais e as decisões previstas');
const addedMatches=advancingPairs-1+thirdPlace.length-(smallGroupCount*defaultCut/2-1);
const mixedForecast=G.estimateOperation(mixedCut,w);
assert.equal(mixedForecast.matches,openingForecast.matches+addedMatches);
assert.deepEqual(mixedForecast.phaseMatches,[
  openingForecast.phaseMatches[0],
  {label:'Eliminatória',matches:openingForecast.phaseMatches[1].matches+addedMatches}
]);
for (const candidate of [opening,mixedCut]) {
  const schedule=G.suggestProjected(candidate,eventDays,w);
  assert(!schedule.error,schedule.error);
  G.assertPlan(candidate,schedule.plan,eventDays,w);
}
assert.equal(JSON.stringify(opening),openingSnapshot);
assert.equal(JSON.stringify(mixedCut),mixedSnapshot);
assert.deepEqual(Array.from(G.categoryCutReview(opening,openingProjection),row=>row.category),[categories[sizes.indexOf(32)],smallCategory]);
function reviewForGroupCounts(counts, categoryOrder=categories) {
  const configured={...opening,combinedCategories:categoryOrder};
  const jobs=categories.slice(0,counts.length).flatMap((category,index)=>[
    ...Array.from({length:counts[index]},(_,groupNumber)=>({category,phaseIndex:0,kind:'groups',groupNumber})),
    {category,phaseIndex:1,kind:'elimination',games:4,display:{stage:'Semifinal'}}
  ]);
  return Array.from(G.categoryCutReview(configured,{jobs}),row=>row.category).sort();
}
assert.deepEqual(reviewForGroupCounts([4,4,2]),[categories[2]]);
const tiedGroupCounts=[4,4,2,2,8];
assert.deepEqual(reviewForGroupCounts(tiedGroupCounts),categories.slice(0,5).sort());
assert.deepEqual(reviewForGroupCounts(tiedGroupCounts,[...categories].reverse()),categories.slice(0,5).sort());
assert.deepEqual(reviewForGroupCounts([2,4,8]),categories.slice(0,3).sort());

const expandSmall=G.categoryCutOption(opening,smallCategory,4,w);
assert(!expandSmall.error,expandSmall.error);
assert.equal(expandSmall.firstStage,'Semifinal');
assert.equal(expandSmall.thirdPlace,true);
assert.equal(expandSmall.games,expectedStages.length);
assert.equal(G.estimateOperation({...opening,fmt2:expandSmall.fmt2},w).matches,mixedForecast.matches);
const reduceSmall=G.categoryCutOption(mixedCut,smallCategory,2,w);
assert.equal(reduceSmall.firstStage,'Final');
assert.equal(reduceSmall.games,1);
assert.equal(reduceSmall.thirdPlace,false);
assert.equal(G.estimateOperation({...mixedCut,fmt2:reduceSmall.fmt2},w).matches,openingForecast.matches);
const officialReservation={...opening,externalOfficialDraw:{finalReservations:[{category:smallCategory}]}};
assert.match(G.categoryCutOption(officialReservation,smallCategory,4,w).error,/reserva de final/);
assert.equal(JSON.stringify(opening),openingSnapshot);
assert.equal(JSON.stringify(mixedCut),mixedSnapshot);
console.log('✓ corte por categoria: '+openingForecast.matches+' jogos com final direta, '+mixedForecast.matches+' com semifinais');

// Duas categorias iniciam juntas às 09:00 e dividem seis quadras (4 + 2).
// A chave de uma categoria começa assim que seu próprio Rei/Rainha termina;
// a preliminar da outra ainda pode estar em andamento.
const parallel=structuredClone(opening);
parallel.combinedCategories=categories.slice(0,2);
parallel.maxParticipantsByCategory=Object.fromEntries(parallel.combinedCategories.map(name=>[name,16]));
parallel.scheduleWindow={days:eventDays.slice(0,1),
  categoryWindows:parallel.combinedCategories.map(category=>({category,day:'2026-12-19',startTime:'09:00',endTime:'19:00'})),
  categoryCourts:[{category:parallel.combinedCategories[0],day:'2026-12-19',courts:[1,2,3,4]},
    {category:parallel.combinedCategories[1],day:'2026-12-19',courts:[5,6]}]};
const parallelPlan=G.suggestProjected(parallel,parallel.scheduleWindow.days,w);
assert(!parallelPlan.error,parallelPlan.error);
const otherEvent=structuredClone(parallel);otherEvent.id='tour_outro';otherEvent.name='Outro evento';
const otherPlan=G.suggestProjected(otherEvent,otherEvent.scheduleWindow.days,w);
assert(!otherPlan.error,otherPlan.error);
assert.deepEqual(otherPlan.tiles.map(tile=>[tile.category,tile.phaseIndex,tile.day,tile.startTime,tile.court]),
  parallelPlan.tiles.map(tile=>[tile.category,tile.phaseIndex,tile.day,tile.startTime,tile.court]),
  'a mesma configuração produz a mesma grade em outro torneio');
function phaseBounds(category,index){
  const tiles=parallelPlan.tiles.filter(tile=>tile.category===category && tile.phaseIndex===index);
  return [Math.min(...tiles.map(tile=>G.minutes(tile.startTime))),
    Math.max(...tiles.map(tile=>G.minutes(tile.startTime)+tile.duration))];
}
assert.deepEqual(phaseBounds(categories[0],0),[540,625]);
assert.deepEqual(phaseBounds(categories[0],1),[625,695],
  'eliminatória inicia às 10:25, sem esperar o Rei/Rainha das outras categorias');
assert.deepEqual(phaseBounds(categories[1],0),[540,710],
  'a segunda categoria continua jogando em duas quadras');
assert.deepEqual(phaseBounds(categories[1],1),[710,780]);
const solo=structuredClone(opening);
solo.combinedCategories=[categories[0]];
solo.maxParticipantsByCategory={[categories[0]]:16};
solo.scheduleWindow={days:eventDays.slice(0,1),categoryWindows:[{category:categories[0],day:'2026-12-19',startTime:'09:00',endTime:'19:00'}]};
const soloPlan=G.suggestProjected(solo,solo.scheduleWindow.days,w);
assert(!soloPlan.error,soloPlan.error);
const soloOpening=soloPlan.tiles.filter(tile=>tile.phaseIndex===0);
const soloElimination=soloPlan.tiles.filter(tile=>tile.phaseIndex===1);
assert.deepEqual([...new Set(soloOpening.map(tile=>tile.court))],[1,2,3,4], 'quatro grupos usam quatro de seis quadras');
assert.equal(Math.min(...soloElimination.map(tile=>G.minutes(tile.startTime))),625,
  'com uma categoria só, a eliminatória começa às 10:25');
const savedDraftShape=structuredClone(opening);
savedDraftShape.fmt2.eliminatoria.reiRainhaCut=4;
savedDraftShape.fmt2.eliminatoria.semeadura='grupos';
savedDraftShape.fmt2.eliminatoria.formationQualificationCategoryRules=categories.map(category=>({category,perGroup:2}));
assert.equal(w.FORMAT2.groupCrossError(savedDraftShape.fmt2),'',
  'cruzar grupos usa a abertura Rei/Rainha mesmo sem classificatória separada');
assert.equal(G.estimateOperation(savedDraftShape,w).matches,119,
  'corte por categoria de dois prevalece sobre o valor geral antigo de quatro');
savedDraftShape.fmt2.eliminatoria.formacao='equilibrio';
assert.equal(w.FORMAT2.normalize(savedDraftShape.fmt2,savedDraftShape.sport).eliminatoria.formacao,'performance',
  'com dois classificados por grupo a única dupla possível é 1º + 2º');
const bothPairs=structuredClone(opening);bothPairs.fmt2.eliminatoria.reiRainhaCut=4;
const bothPairProjection=G.project(bothPairs,w);
assert.deepEqual([0,1].map(index=>bothPairProjection.jobs.filter(job=>job.phaseIndex===index).reduce((sum,job)=>sum+job.games,0)),
  [90,60],'quatro classificados por grupo preservam os 90 jogos de abertura e ampliam a chave');
assert.equal(G.estimateOperation(bothPairs,w).matches,150);
assert.deepEqual(G.estimateOperation(bothPairs,w).phaseMatches,[{label:'Rei/Rainha',matches:90},{label:'Eliminatória',matches:60}]);
const browserWindow=require('./headless').window;
browserWindow.ScoreplacePhaseGridPlan={estimateOperation:()=>openingForecast};
const card=browserWindow._buildDurationForecast(opening);
assert.match(card,/120 participantes · 119 jogos/);
assert.match(card,/90 jogos Rei\/Rainha \+ 29 jogos Eliminatória/);
assert.doesNotMatch(card,/60 duplas/,'rodízio não expõe pares fixos fictícios no cartão');
browserWindow.ScoreplacePhaseGridPlan={estimateOperation:tournament=>G.estimateOperation(tournament,w)};
browserWindow.AppStore={currentUser:{uid:'organizer'}};
browserWindow._isUserOrgOrCoHost=()=>true;
const savedIntent={...event,editorDraftV1:{fmt2:savedDraftShape.fmt2,fields:{}}};
const previewCard=browserWindow._buildDurationForecast(savedIntent);
assert.match(previewCard,/Estimativa da edição/);
assert.match(previewCard,/119 jogos/,'organização vê a previsão da configuração salva na edição');
browserWindow._isUserOrgOrCoHost=()=>false;
assert.match(browserWindow._buildDurationForecast(savedIntent),/60 jogos/,
  'leitores públicos continuam vendo somente o formato ativo');
console.log('✓ estimativa: 92 jogos, 7h20, preparo35/35, legado congelado7h10, memoização e zero mutações ('+elapsed.toFixed(1)+'ms inicial)');
