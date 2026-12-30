'use strict';
const assert=require('node:assert/strict');
const draw=require('../functions-autodraw/draw-core');
const validate=require('../functions-autodraw/format-intent-validation-core').validateNewFormatIntent;
const F=draw._window.FORMAT2;

function config(size,rounds,cut=2) {
  const cfg=F.defaultConfig('Beach Tennis');
  cfg.disputa='dupla';cfg.parceria='fixa';cfg.classifAtiva=false;
  cfg.eliminatoria.ativa=true;cfg.eliminatoria.openReiRainha=true;
  cfg.eliminatoria.formationCategoryRules=[{category:'A',groupFormation:{mode:'size',value:size},rounds,
    allowRepeatPartners:false,destination:'elimination'}];
  cfg.eliminatoria.formationQualificationCategoryRules=[{category:'A',perGroup:cut}];
  return cfg;
}
for(const [size,rounds,people] of [[4,3,8],[8,7,8],[12,3,12]]) {
  const cfg=config(size,rounds);
  assert.doesNotThrow(()=>validate(structuredClone(cfg),Error,null,2,['A'],()=>people));
  const compiled=F.compileToPhases(cfg,{sport:'Beach Tennis',categories:['A']});
  assert.equal(compiled.phases.length,2);
  assert.equal(compiled.phases[0].kind,'classification');
  assert.equal(compiled.phases[0].reiRainha,false);
  assert.equal(compiled.phases[0].classification.structure,'groups');
  assert.equal(compiled.phases[0].classification.rotationCategoryRules[0].groupFormation.value,size);
  assert.equal(compiled.phases[1].source.type,'previous_phase');
  assert.deepEqual(JSON.parse(JSON.stringify(compiled.phases[1].source.qualificationCategoryRules)),[{category:'A',perGroup:2}]);
  assert.equal(F.qualificationError(cfg,['A'],()=>people,'Beach Tennis'),'');
  assert.equal(compiled.topLevel.drawMode,'sorteio');
  assert.equal(compiled.topLevel.format,'Fase de Grupos + Eliminatórias');
  assert.match(F.summary(cfg),new RegExp(size+' pessoas por grupo'));
  for(const id of ['sintetico-a','sintetico-b']) {
    const t={id,sport:'Beach Tennis',fmt2:structuredClone(cfg),combinedCategories:['A'],
      participants:Array.from({length:people},(_,i)=>({uid:id+'-'+i,displayName:'Atleta '+i,category:'A',categories:['A'],ligaActive:true})),
      rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
    assert.equal(draw.compileFromFmt2(t).ok,true);
    assert.equal(draw.drawInitial(t,{idStamp:1}).ok,true);
    assert.equal(t.matches.filter(m=>m.phaseIndex===0).length,people*rounds/4);
    assert.equal(t.fmt2.classifAtiva,false);
    if(size===4 && id==='sintetico-a') {
      t.matches.filter(m=>m.phaseIndex===0).forEach((m,i)=>Object.assign(m,
        {scoreP1:6,scoreP2:i%4,winner:m.p1,winnerUids:m.team1Uids}));
      const engine=draw._window._phasesEngine;
      const advanced=engine.materializeNextPhase(t,g=>engine.standingsDaFaseAnterior(g,t,{},true,0),
        'direct-open-advance',{agoraIso:'2030-01-01',rnd:()=>0.63});
      assert.equal(advanced.ok,true,JSON.stringify(advanced));
      assert(t.matches.some(m=>m.phaseIndex===1 && m.team1Uids?.length===2 && m.team2Uids?.length===2));
    }
  }
}
const legacy=config(4,3);delete legacy.eliminatoria.formationCategoryRules;
delete legacy.eliminatoria.formationQualificationCategoryRules;
const old=F.compileToPhases(legacy,{sport:'Beach Tennis'});
assert.equal(old.phases[0].reiRainha,true);
assert.equal(old.topLevel.drawMode,'rei_rainha');
assert.doesNotThrow(()=>validate(structuredClone(legacy),Error,null,2,['A'],()=>8));
const forbidden=config(4,3);forbidden.rotationCategoryRules=[{category:'A',groupFormation:{mode:'size',value:8},rounds:3,
  allowRepeatPartners:false,destination:'elimination'}];
assert.throws(()=>validate(forbidden,Error,null,2,['A'],()=>8));
const noOpening=config(4,3);noOpening.eliminatoria.openReiRainha=false;
assert.throws(()=>validate(noOpening,Error,null,2,['A'],()=>8));
console.log('✓ Abertura configurável direta: geometria, cotas, sorteio, validação e legado.');

for (const [size, cut] of [[4, 2], [8, 4]]) {
  const cfg = config(size, 3, cut);
  cfg.eliminatoria.openingGroupSource = 'draw';
  cfg.eliminatoria.reiRainhaCut = cut;
  if (size === 4) {
    delete cfg.eliminatoria.formationCategoryRules;
    delete cfg.eliminatoria.formationQualificationCategoryRules;
  }
  assert.doesNotThrow(() => validate(structuredClone(cfg), Error, null, 2, ['A'], () => 32));
  const tournament = {id:'quick-elimination-32',sport:'Beach Tennis',fmt2:cfg,combinedCategories:['A'],
    participants:Array.from({length:32},(_,i)=>({uid:'u'+i,displayName:'Atleta '+i,category:'A',categories:['A'],ligaActive:true})),
    rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
  assert.equal(draw.compileFromFmt2(tournament).ok, true);
  assert.equal(draw.drawInitial(tournament, {idStamp:1}).ok, true);
  const opening = tournament.matches.filter(match => match.phaseIndex === 0);
  assert.equal(opening.length, 24);
  opening.forEach((match, i) => Object.assign(match, {scoreP1:6,scoreP2:i%4,winner:match.p1,winnerUids:match.team1Uids}));
  const engine = draw._window._phasesEngine;
  const next = engine.materializeNextPhase(tournament,
    group => engine.standingsDaFaseAnterior(group,tournament,{},true,0),
    'quick-elimination-fixed-pairs',{agoraIso:'2030-01-01',rnd:()=>0.63});
  assert.equal(next.ok, true, JSON.stringify(next));
  assert.equal(tournament.matches.filter(match => match.phaseIndex === 1 &&
    match.team1Uids?.length === 2 && match.team2Uids?.length === 2).length, 4);
}
