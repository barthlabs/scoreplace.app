'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const draw = require('../functions-autodraw/draw-core');
const tieCore = require('../functions-autodraw/phase-tie-core');

const W = draw._window;
const cfg = W.FORMAT2.defaultConfig('Beach Tennis');
cfg.disputa = 'dupla';
cfg.parceria = 'fixa';
cfg.classifAtiva = false;
Object.assign(cfg.eliminatoria, {
  ativa:true, openReiRainha:true, openingGroupSource:'formed',
  formationCategoryRules:[{category:'A',groupFormation:{mode:'size',value:4},
    rounds:3,allowRepeatPartners:false,destination:'elimination'}],
  formationQualificationCategoryRules:[{category:'A',perGroup:2}]
});
const t = { id:'synthetic-formed-opening', sport:'Beach Tennis', fmt2:cfg,
  combinedCategories:['A'], participants:Array.from({length:8}, (_, i) => ({
    uid:'synthetic-' + i, displayName:'Athlete ' + i, category:'A', categories:['A'], ligaActive:true
  })), rulesContractVersion:2, storageCanonico:true, status:'closed', matches:[], rounds:[] };
assert.equal(draw.compileFromFmt2(t).ok, true);
assert.deepEqual(t.phases[1].officialGroupBracketOrder, ['A']);
const phaseWithoutOrder=structuredClone(t);
delete phaseWithoutOrder.phases[1].officialGroupBracketOrder;
assert.equal(draw.drawInitial(phaseWithoutOrder,{idStamp:0}).ok,true);
assert.equal(phaseWithoutOrder.matches.filter(m=>m.phaseIndex===0).length,6,
  'a rodada preliminar é gerada pela fase 0 sem a ordem oficial da eliminatória');
assert.equal(phaseWithoutOrder.matches.filter(m=>m.phaseIndex===1).length,0,
  'a geometria eliminatória antecipada depende da extensão da fase 1');
assert.equal(draw.drawInitial(t, {idStamp:1}).ok, true);
const groupMatches = t.matches.length;
assert.equal(groupMatches, 6);

const source = fs.readFileSync('functions-autodraw/index.js', 'utf8');
const start = source.indexOf('function _phaseBracketSignature(');
const end = source.indexOf('/* Grava o torneio respeitando', start);
assert(start >= 0 && end > start);
const HttpsError = class extends Error { constructor(code, message) { super(message); this.code = code; } };
const mixedBracketEnv = {};
const op = vm.runInNewContext(source.slice(start, end) +
  '\n({prepare:_prepareOfficialPhasePlan,install:_installFormedOpeningEliminationAtDraw,reconcile:_reconcileOfficialPhasePlan,activate:_activateOfficialPhasePlanOnCall,signature:_phaseBracketSignature})', {
  drawWindow:{_phasesEngine:W._phasesEngine,_collectAllMatches:W._collectAllMatches,
    _assignGlobalGameNumbers:W._assignGlobalGameNumbers,_schAplicarGrade:()=>0},
  createHash, Buffer, _phaseTieCore:tieCore, HttpsError, process:{env:mixedBracketEnv},
  hasDrawnBracket:tour => !!(tour && tour.matches && tour.matches.length),
  phaseStandingsFn:(group, tour, opts) => W._phasesEngine.standingsDaFaseAnterior(group, tour, opts, true, 0)
});
assert.equal(op.prepare({id:'synthetic-no-phase'}, 1), false);
assert.equal(op.install(t), true);
const elimination = t.matches.filter(m => m.phaseIndex === 1);
assert.equal(elimination.length, 1, 'eliminação é uma partida real, não apenas uma prévia');
assert.equal(t.matches.length, groupMatches + elimination.length);
assert.equal(elimination[0].p1, 'TBD');
assert.equal(elimination[0].p2, 'TBD');
assert.equal(elimination[0].p1GroupSourceMembers, 2);
assert.equal(elimination[0].p2GroupSourceMembers, 2);
assert.deepEqual([elimination[0].p1GroupSource, elimination[0].p2GroupSource], ['A','B']);
assert.equal(elimination[0].courtCalledAt, undefined);
assert.equal(t.currentPhaseIndex || 0, 0, 'jogos futuros não ficam operacionais');
assert.equal(W._phasesEngine.pendingMatches(t).length, groupMatches,
  'jogos eliminatórios futuros não entram nas pendências da rodada preliminar');
assert.equal(W._phasesEngine.phaseComplete(t), false);
const id = elimination[0].id;
assert.equal(op.install(t), true);
assert.equal(t.matches.filter(m => m.id === id).length, 1, 'sorteio repetido não duplica ID');
const before = structuredClone(t);
op.reconcile(t, before, {});
assert.equal(t.matches.find(m => m.id === id).p1, 'TBD');
assert.equal(t.matches.find(m => m.id === id).p2, 'TBD');
assert.equal(t.matches.filter(m => m.id === id).length, 1);
assert.equal(op.activate(t, t.matches.find(m => m.phaseIndex === 0), '2030-01-01T00:00:00Z').length, 0);
const groupA = t.matches.filter(m => m.phaseIndex === 0 && m.groupName === 'Grupo A');
groupA.forEach((m, i) => Object.assign(m, {
  scoreP1:6, scoreP2:i, winner:m.p1, winnerUids:m.team1Uids
}));
assert.equal(W._phasesEngine.pendingMatches(t).length, groupMatches - groupA.length,
  'a pendência acompanha somente os jogos preliminares ainda sem resultado');
op.reconcile(t, before, {});
const filled = t.matches.find(m => m.id === id);
assert.notEqual(filled.p1, 'TBD', 'classificação preenche a vaga já gravada');
assert.equal(filled.p2, 'TBD', 'outro grupo segue pendente');
assert.equal(filled.team1Uids.length, 2, 'dupla classificada recebe as identidades reais');
assert.equal(t.matches.filter(m => m.id === id).length, 1, 'placar não recria a partida');
const otherCfg = structuredClone(cfg);
otherCfg.eliminatoria.formationQualificationCategoryRules = [{category:'A',perGroup:4}];
const other = {id:'synthetic-other-cut',sport:'Beach Tennis',fmt2:otherCfg,
  combinedCategories:['A'],participants:t.participants.map(person => ({...person})),
  rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
assert.equal(draw.compileFromFmt2(other).ok, true);
assert.equal(other.phases[1].officialGroupBracketOrder, undefined);
assert.equal(draw.drawInitial(other, {idStamp:2}).ok, true,
  'outro corte válido continua sorteando os confrontos');
assert.equal(op.install(other), false, 'corte sem geometria oficial segue a transição normal');
assert.equal(other.matches.filter(m => m.phaseIndex === 1).length, 0);
const priorCfg = structuredClone(cfg);
priorCfg.classifAtiva = true;
priorCfg.grupos = 2;
const prior = {id:'synthetic-prior-stage',sport:'Beach Tennis',fmt2:priorCfg,
  combinedCategories:['A'],participants:t.participants.map(person => ({...person})),
  rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
assert.equal(draw.compileFromFmt2(prior).ok, true);
assert.equal(prior.phases.length, 3);
assert.equal(draw.drawInitial(prior, {idStamp:3}).ok, true);
assert.equal(op.install(prior), false, 'classificatória anterior mantém o avanço normal');
assert.equal(prior.matches.filter(m => m.phaseIndex > 0).length, 0);

{
  const G = W.ScoreplacePhaseGridPlan;
  const advanceStart=source.indexOf('function _buildPhaseTieRuntime(');
  const advanceEnd=source.indexOf('exports.advanceTournamentPhase = onCall',advanceStart);
  assert(advanceStart>0 && advanceEnd>advanceStart);
  const warnings=[];
  let unavailablePositions=false;
  const run=vm.runInNewContext(source.slice(advanceStart,advanceEnd)+'\n_materializeInterleavedReadyCategories;', {
    drawWindow:W, console:{warn:(...args)=>warnings.push(args[0])},
    _phaseGridPlan:{...W.ScoreplacePhaseGridPlan,technicalPositions:(...args)=>{
      if(unavailablePositions) throw new Error('Grade indisponível no ensaio');
      return W.ScoreplacePhaseGridPlan.technicalPositions(...args);
    }},
    _standingsAdapter:require('../functions-autodraw/vendor/standings-core'),
    _phaseTieCore:tieCore,
    phaseStandingsFn:(group,t,opts,monarch)=>W._phasesEngine.standingsDaFaseAnterior(group,t,opts,monarch,0),
    HttpsError:class extends Error { constructor(code,message){super(message);this.code=code;} }
  });
  const categories=['A','E','G'], sizes=[16,8,16];
  const fmt2=W.FORMAT2.defaultConfig('Beach Tennis');
  Object.assign(fmt2,{classifAtiva:false,disputa:'dupla',parceria:'fixa',tieResolution:'draw_order'});
  Object.assign(fmt2.eliminatoria,{ativa:true,openReiRainha:true,reiRainhaCut:2,openingGroupSource:'formed',politicaDaChave:'bye',
    terceiro:true,formacao:'performance',semeadura:'performance',linhas:1,dupla:false,
    formationCategoryRules:categories.map(category=>({category,groupFormation:{mode:'size',value:4},rounds:3,allowRepeatPartners:false,destination:'elimination'})),
    formationQualificationCategoryRules:categories.map(category=>({category,perGroup:category==='E'?4:2}))});
  const t={id:'synthetic-mixed-cut',sport:'Beach Tennis',fmt2,teamSize:2,combinedCategories:categories,
    maxParticipantsByCategory:Object.fromEntries(categories.map((name,i)=>[name,sizes[i]])),
    participants:categories.flatMap((category,index)=>Array.from({length:sizes[index]},(_,i)=>({
      uid:category+i,displayName:category+'-'+i,category,categories:[category],ligaActive:true
    }))),courtCount:6,gameDuration:25,callTime:5,warmupTime:5,setupScope:'first_round',
    rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
  const days=[{day:'2026-12-19',startTime:'09:00',endTime:'19:00'}];
  t.scheduleWindow={mode:'organizer',days};
  t.startDate='2026-12-19T09:00'; t.endDate='2026-12-19T19:00';
  t.officialGroupsByCategory=Object.fromEntries(categories.map(category=>{
    const roster=t.participants.filter(person=>person.category===category);
    return [category,Array.from({length:roster.length/4},(_,index)=>
      roster.slice(index*4,index*4+4).map(person=>person.displayName))];
  }));
  const integral=structuredClone(t);
  integral.fmt2.eliminatoria.formationQualificationCategoryRules.forEach(rule=>{rule.perGroup=2;});
  assert.equal(draw.compileFromFmt2(integral).ok,true);
  assert.equal(W._autoStructuredOpeningEligible(integral),true);
  assert.equal(draw.drawInitial(integral,{idStamp:1}).ok,true);
  assert.equal(op.install(integral),true);
  assert.equal(op.signature(integral,1),'4862338739d6dffc6a10664aa96f268ad2ab13acc77c2f388e79b69c6d037b94',
    'a assinatura da chave integral permanece a mesma da base anterior');
  const complete=structuredClone(integral);
  const verifiedSchedule=G.suggestProjected(complete,days,W);
  assert(!verifiedSchedule.error,verifiedSchedule.error);
  complete.scheduleWindow.interleavedPlan=verifiedSchedule.plan;
  W._schAplicarGrade(complete);
  W._assignGlobalGameNumbers(complete);
  const stamp='2026-12-19T13:01:00Z';
  delete complete.phaseStartedAt?.['1'];
  const phaseOne=complete.matches.filter(m=>m.phaseIndex===1 && !m.isBye && !m.isSitOut);
  const gamesBefore=JSON.stringify(complete.matches);
  assert(phaseOne.some(match=>match.isThirdPlace),'a fixture inclui disputa de terceiro');
  complete.phaseCategoryMaterialized=Object.fromEntries(categories.map(category=>[category,{
    at:stamp,count:phaseOne.filter(match=>match.category===category).length
  }]));
  complete.matches.filter(m=>m.phaseIndex===0).forEach(m=>{m.scoreP1=6;m.scoreP2=4;m.winner=m.p1;});
  assert(W._phasesEngine.phaseComplete(complete),'todos os jogos classificatórios têm resultado');
  for (const invalidate of [
    candidate=>{candidate.matches=candidate.matches.filter(m=>m.id!==phaseOne.find(m=>m.isThirdPlace).id);},
    candidate=>{candidate.matches.find(m=>m.phaseIndex===1).id='unplanned-game';},
    candidate=>{candidate.matches.find(m=>m.phaseIndex===0 && m.category==='E').pendingResult={proposedBy:'synthetic'};},
    candidate=>{delete candidate.matches.find(m=>m.phaseIndex===0 && m.category==='G').winner;},
    candidate=>{candidate.phaseTieDecisions={'0':{synthetic:{status:'pending'}}};},
    candidate=>{candidate.scheduleWindow.interleavedPlan.schema=1;},
    candidate=>{delete candidate.phaseBracketPlanVersion; delete candidate.phaseBracketPlanV1;}
  ]) {
    const candidate=structuredClone(complete);
    invalidate(candidate);
    const before=JSON.stringify(candidate);
    assert.deepEqual(Array.from(run(candidate,candidate.id,stamp)),[]);
    assert.equal(JSON.stringify(candidate),before,'marcador isolado não prova conclusão');
  }
  assert.notEqual(JSON.stringify(complete.matches),gamesBefore);
  const decided=JSON.stringify(complete.matches);
  assert.deepEqual(Array.from(run(complete,complete.id,stamp)),[]);
  assert.equal(complete.currentPhaseIndex,1);
  assert.equal(complete._phaseMaterialized,1);
  assert.equal(complete.phaseStartedAt['1'],stamp);
  assert.equal(JSON.stringify(complete.matches),decided,'avanço da fase não reconstrói jogos');
  const finalState=JSON.stringify(complete);
  assert.deepEqual(Array.from(run(complete,complete.id,'2026-12-19T14:00:00Z')),[]);
  assert.equal(JSON.stringify(complete),finalState);
  assert.equal(draw.compileFromFmt2(t).ok,true);
  assert.deepEqual(Array.from(t.phases[1].officialGroupBracketOrder),categories);
  assert.equal(W._autoStructuredOpeningEligible(t),false,
    'o corte misto requer revisão de sorteio pelo organizador');
  const orphanRule=structuredClone(t.phases[1]);
  orphanRule.source.qualificationCategoryRules=orphanRule.source.qualificationCategoryRules.filter(rule=>rule.category!=='G');
  assert.equal(W._phasesEngine.officialBracketForCategory(orphanRule,'A'),true);
  assert.equal(W._phasesEngine.officialBracketForCategory(orphanRule,'G'),false,
    'um documento antigo incompleto não retira vagas resolvidas das outras categorias');

  const missingCut=structuredClone(t.fmt2);
  missingCut.eliminatoria.formationQualificationCategoryRules=
    missingCut.eliminatoria.formationQualificationCategoryRules.filter(rule=>rule.category!=='G');
  assert.match(W.FORMAT2.qualificationError(missingCut,categories,category=>t.maxParticipantsByCategory[category],t.sport),
    /Confira as categorias/);
  assert.notEqual(op.signature(t,1),op.signature(integral,1));
  const beforeProjection=JSON.stringify(t);
  const projected=G.suggestProjected(t,days,W);
  assert(!projected.error,projected.error);
  assert.equal(JSON.stringify(t),beforeProjection,'a agenda não substitui os nomes cadastrados');
  const alias=structuredClone(t);
  alias.camisOfficialGroups=alias.officialGroupsByCategory;
  delete alias.officialGroupsByCategory;
  assert.equal(G.suggestProjected(alias,days,W).plan.inputSignature,projected.plan.inputSignature);
  const incomplete=structuredClone(t);
  incomplete.officialGroupsByCategory.E[1].pop();
  assert.match(G.suggestProjected(incomplete,days,W).error,/Confira os quartetos oficiais e as vagas de E/);
  t.scheduleWindow.interleavedPlan=projected.plan;
  const receipt=G.categoryCutReviewStamp(t,projected.plan,W);
  assert(receipt);
  const legacyManual=structuredClone(t);
  legacyManual.participants.forEach(person=>{ delete person.uid; });
  assert(G.categoryCutReviewStamp(legacyManual,projected.plan,W),
    'inscrições manuais antigas com nomes distintos continuam revisáveis');
  legacyManual.participants[1].displayName=legacyManual.participants[0].displayName;
  let ambiguous=false;
  const markAmbiguous=()=>{ ambiguous=true; };
  assert.equal(G.categoryCutReviewStamp(legacyManual,projected.plan,W,markAmbiguous),null,
    'quem foi inscrito só por nome não tem outra identidade para distinguir homônimos');
  assert(ambiguous);
  const distinctIds=structuredClone(t);
  distinctIds.participants[1].displayName=distinctIds.participants[0].displayName;
  ambiguous=false;
  assert.equal(G.categoryCutReviewStamp(distinctIds,projected.plan,W,markAmbiguous),null,
    'o grupo que usa um nome ambíguo não pode selecionar um UID arbitrariamente');
  assert(ambiguous);
  const nameIndependentContext={...W,_officialOpeningGroups:()=>null};
  ambiguous=false;
  assert(G.categoryCutReviewStamp(distinctIds,projected.plan,nameIndependentContext,markAmbiguous),
    'o elenco com UIDs distintos dispensa nomes únicos quando não há grupo por nome');
  assert.equal(ambiguous,false);
  const officialSubset=W._officialOpeningGroups(t);
  officialSubset.A=officialSubset.A.slice(1);
  const subsetContext={...W,_officialOpeningGroups:()=>officialSubset};
  assert(G.categoryCutReviewStamp(distinctIds,projected.plan,subsetContext,markAmbiguous),
    'um nome repetido fora das atribuições por nome não torna o recibo ambíguo');
  assert.equal(ambiguous,false);
  const changedGrade=structuredClone(projected.plan);
  changedGrade.blocks[0].startTime='09:01';
  assert.notEqual(G.categoryCutReviewStamp(t,changedGrade,W),receipt);
  const changedCuts=structuredClone(t);
  changedCuts.fmt2.eliminatoria.formationQualificationCategoryRules.find(row=>row.category==='E').perGroup=2;
  assert.notEqual(G.categoryCutReviewStamp(changedCuts,projected.plan,W),receipt);
  const changedRoster=structuredClone(t);
  changedRoster.participants[0].uid='synthetic-replacement';
  assert.notEqual(G.categoryCutReviewStamp(changedRoster,projected.plan,W),receipt);
  const changedGroups=structuredClone(t);
  changedGroups.officialGroupsByCategory.A[0].reverse();
  assert.notEqual(G.categoryCutReviewStamp(changedGroups,projected.plan,W),receipt);
  const incompleteRoster=structuredClone(t);
  incompleteRoster.participants.pop();
  assert.equal(G.categoryCutReviewStamp(incompleteRoster,projected.plan,W),null);
  assert.equal(draw.drawInitial(t,{idStamp:1}).ok,true);
  const beforeMixedPlan = structuredClone(t);
  assert.throws(() => op.install(t), {
    code:'failed-precondition',
    message:'O sorteio com corte misto está temporariamente indisponível.'
  });
  assert.deepEqual(t, beforeMixedPlan);

  const inProgressWithoutPlan = structuredClone(t);
  op.reconcile(inProgressWithoutPlan, beforeMixedPlan, {phasePlanResume:true});
  assert.deepEqual(inProgressWithoutPlan, beforeMixedPlan);

  mixedBracketEnv.SP_ENABLE_MIXED_PHASE_BRACKET = '1';
  try {
    assert.equal(op.install(t),true);
  } finally {
    delete mixedBracketEnv.SP_ENABLE_MIXED_PHASE_BRACKET;
  }
  const afterActivation = structuredClone(t);
  assert.equal(op.signature(t,1), t.phaseBracketPlanV1.signature);
  const afterRollback = structuredClone(t);
  op.reconcile(afterRollback, afterActivation, {});
  assert.equal(afterRollback.phaseBracketPlanV1.signature, afterActivation.phaseBracketPlanV1.signature);
  assert.deepEqual(afterRollback.matches, afterActivation.matches);

  const unaffected=m=>m.category!=='E';
  const officialGames=t.phaseBracketPlanV1.matches;
  assert.deepEqual(JSON.parse(JSON.stringify(officialGames)),
    JSON.parse(JSON.stringify(integral.phaseBracketPlanV1.matches.filter(unaffected))));
  assert(officialGames.every(unaffected));
  const preview=W._sumulaUpcomingBracket(t,1);
  assert.match(preview.pending,/Classificação pendente · E/);
  assert.deepEqual(Array.from(preview.categories,bucket=>bucket.category),['A','G']);
  const withoutCanonicalSchedule = structuredClone(t);
  delete withoutCanonicalSchedule.scheduleWindow.interleavedPlan;
  assert.equal(W._phasesEngine.prepareOfficialGroupBracket(withoutCanonicalSchedule,1,'other'),null,
    'plano parcial depende da grade canônica para avançar as categorias separadamente');
  const badCrossovers=structuredClone(t.fmt2);
  badCrossovers.eliminatoria.officialGroupBracketGroupOrder={E:[2,1]};
  assert.throws(()=>W.FORMAT2.compileToPhases(badCrossovers,{categories,officialGroupCounts:{A:4,E:2,G:4}}),
    /retire a ordem oficial/);
  const reserved=structuredClone(t);
  reserved.externalOfficialDraw={finalReservations:[{category:'E',officialGameNumber:99}]};
  assert.throws(()=>op.install(reserved),/Revise a reserva de final oficial/);
  const opening=t.matches.filter(m=>m.phaseIndex===0 && m.category==='E');
  assert.equal(opening.length,6);
  opening.forEach((m,i)=>Object.assign(m,{
    scoreP1:6,scoreP2:i%3,winner:m.p1,winnerUids:m.team1Uids,resultAt:100+i
  }));
  assert.deepEqual(Array.from(run(t,t.id,'2026-12-19T13:00:00Z')),['E']);
  const playoffs=t.matches.filter(m=>m.phaseIndex===1 && m.category==='E' && !m.isBye);
  assert.equal(playoffs.length,4);
  assert.equal(new Set(playoffs.map(m=>m.id)).size,4);
  assert(playoffs.every(m=>m.scheduledAt && m.court && Number.isInteger(Number(m._gameNum || m.scheduledGameNumber))));
  const afterAdvance=W._sumulaUpcomingBracket(t,1);
  assert.equal(afterAdvance.pending,undefined);
  assert.deepEqual(Array.from(afterAdvance.categories.find(bucket=>bucket.category==='E').matches,m=>m.id),
    playoffs.map(m=>m.id));
  t.phaseBracketPlanV1.matches.push({...playoffs[0],p1:'TBD'});
  const merged=W._sumulaUpcomingBracket(t,1).categories.find(bucket=>bucket.category==='E').matches;
  assert.equal(merged.filter(match=>match.id===playoffs[0].id).length,1);
  assert.equal(merged.find(match=>match.id===playoffs[0].id).p1,playoffs[0].p1);
  t.phaseBracketPlanV1.matches.pop();
  assert.deepEqual(Array.from(run(t,t.id,'2026-12-19T13:01:00Z')),[]);
  assert.equal(t.matches.filter(m=>m.phaseIndex===1 && m.category==='E' && !m.isBye).length,4);
  const semifinals=playoffs.filter(m=>m.round===1);
  const final=playoffs.find(m=>m.round===2 && !m.isThirdPlace);
  const third=playoffs.find(m=>m.isThirdPlace);
  assert.equal(semifinals.length,2);
  assert(final && third);
  assert(semifinals.every(m=>m.nextMatchId===final.id && m.loserNextMatchId===third.id),
    'as duas semifinais encaminham ganhadores à final e perdedores ao terceiro lugar');
  const resultCore = require('../functions-autodraw/result-core');
  t.creatorUid='organizador';
  const applyScore=match=>resultCore.applyResult(t,{
    matchId:match.id, payload:{s1:6,s2:4}, actor:{uid:t.creatorUid},
    forceApply:true, now:Date.parse('2026-12-19T14:00:00Z')
  });
  semifinals.forEach(semi=>{
    const win=semi.p1, lose=semi.p2;
    const result=applyScore(semi);
    assert.equal(result.ok,true,result.reason);
    assert.equal(final[semi.nextSlot],win);
    assert.equal(third[semi.loserNextSlot],lose);
  });
  assert.equal(applyScore(final).ok,true);
  assert.equal(applyScore(third).ok,true);
  assert.notEqual(t.status,'finished','outras categorias ainda têm partidas pendentes');

  const mixedComplete=structuredClone(t);
  mixedComplete.matches.filter(match=>match.phaseIndex===0).forEach(match=>{
    match.winner=match.p1; match.scoreP1=6; match.scoreP2=4;
  });
  mixedComplete.phaseCategoryMaterialized=Object.fromEntries(categories.map(category=>[category,{
    at:stamp,count:mixedComplete.matches.filter(match=>match.phaseIndex===1 && match.category===category).length
  }]));
  const commonBlocks=candidate=>candidate.scheduleWindow.interleavedPlan.blocks;
  const isCommonBlock=block=>block.category==='E' && block.phaseIndex===1;
  const commonMatches=candidate=>candidate.matches.filter(match=>match.category==='E' && match.phaseIndex===1);
  for (const invalidate of [
    candidate=>{candidate.scheduleWindow.interleavedPlan.blocks=commonBlocks(candidate).filter(block=>!isCommonBlock(block));},
    candidate=>{commonBlocks(candidate).filter(isCommonBlock).forEach(block=>{block.optional=true;});},
    candidate=>{const block=commonBlocks(candidate).find(isCommonBlock); commonBlocks(candidate).push({...block});},
    candidate=>{const block=commonBlocks(candidate).find(isCommonBlock); block.optional=true; block.games++;},
    candidate=>{commonMatches(candidate)[0].round=99;},
    candidate=>{commonMatches(candidate)[0].isBye=true;},
    candidate=>{commonMatches(candidate)[0].isTieBreak=true;},
    candidate=>{commonMatches(candidate)[0].id=commonMatches(candidate)[1].id;},
    candidate=>{candidate.phaseBracketPlanV1.matches=candidate.phaseBracketPlanV1.matches.filter(match=>match.category!=='A');},
    candidate=>{candidate.phaseBracketPlanV1.matches.push({...commonMatches(candidate)[0],id:'partial-official-plan'});}
  ]) {
    const candidate=structuredClone(mixedComplete);
    invalidate(candidate);
    const before=JSON.stringify(candidate), count=warnings.length;
    assert.deepEqual(Array.from(run(candidate,candidate.id,stamp)),[]);
    assert.equal(JSON.stringify(candidate),before,'grade parcial não pode promover nem sobrescrever');
    assert.equal(warnings.length,count+1);
    assert.equal(warnings.at(-1),'interleaved-phase-schedule-unverified');
  }
  const withOptional=structuredClone(mixedComplete);
  const slot=commonBlocks(withOptional).find(isCommonBlock);
  commonBlocks(withOptional).push({...slot,sequence:991,optional:true});
  const beforeUnavailable=JSON.stringify(withOptional);
  unavailablePositions=true;
  assert.deepEqual(Array.from(run(withOptional,withOptional.id,stamp)),[]);
  assert.equal(JSON.stringify(withOptional),beforeUnavailable,'exceção do verificador não muda o torneio');
  assert.equal(warnings.at(-1),'interleaved-phase-schedule-unverified');
  unavailablePositions=false;
  const mixedMatches=JSON.stringify(withOptional.matches);
  assert.deepEqual(Array.from(run(withOptional,withOptional.id,stamp)),[]);
  assert.equal(withOptional.currentPhaseIndex,1,'posição opcional ausente não impede avanço');
  assert.equal(JSON.stringify(withOptional.matches),mixedMatches,'chave mista materializada é reutilizada');

}

console.log('✓ sorteio de quartetos formados instala eliminatória real pendente, estável e única');
