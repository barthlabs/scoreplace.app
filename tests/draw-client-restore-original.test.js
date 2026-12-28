'use strict';
// L7: snapshots de preparação são somente UI. O cliente não pode restaurar
// participantes no Firestore antes de pedir o sorteio canônico à Function.
const fs=require('fs');let bad=0;const ok=(v,m)=>{console.log((v?'✓ ':'✗ ')+m);if(!v)bad++;};
const src=fs.readFileSync('js/views/tournaments-draw.js','utf8');
const a=src.indexOf('window.generateDrawFunction = function'),b=src.indexOf('// Build nextMatchId links',a),part=src.slice(a,b);
ok(/delete window\._drawPrepSnapshots/.test(part),'prévia de preparação é descartada após a decisão de UI');
ok(!/AppStore\.mutate\(String\(tId\)/.test(part) && !/_prepSnap\.participants|_prepSnap\.waitlist|_prepSnap\.teamOrigins/.test(part),'cliente não restaura elenco antes do sorteio');
ok(/_callDrawRound\(\{ tournamentId: String\(tId\), sandbox:!!\(window\.FirestoreDB[\s\S]*?allowRedraw: _redraw, decisions: _decisions, operationId: _drawOperationId,\s*\.\.\.\(_preDrawReview \? \{preDrawReview:_preDrawReview\} : \{\}\) \}\)/.test(part),'cliente envia destino sandbox, intenção declarativa e semente auditável ao drawRound');
process.exitCode=bad?1:0;

const assert=require('node:assert/strict');
const vm=require('node:vm');
const draw=new vm.Script(part);
async function testCutReviewRecovery() {
  for (const situation of ['refreshed','read-failed','left-before-error','left-during-read']) {
    const window={location:{hash:'#tournaments/test'},_findTournamentById:()=>({id:'test',format:'Fase de Grupos + Eliminatórias'}),
      _isMulticategoria:()=>false,_requiresMonarchPreDrawReview:()=>true,
      _monarchDrawReviewApproved:{test:true},_t:()=> 'Review the qualifiers.'};
    const events=[];
    let pendingRead;
    window._callDrawRound=payload=>{
      events.push('call');
      assert.equal(Object.hasOwn(payload,'preDrawReview'),false);
      if (situation==='left-before-error') window.location.hash='#dashboard';
      return Promise.reject({message:'Confira os classificados.',details:{i18nKey:'phaseGrid.categoryCutReviewRequired'}});
    };
    window._phaseGridDrawFinished=()=>events.push('finished');
    window._ensureTournamentLoaded=(id,callback,forceFresh)=>{
      events.push('read');
      assert.equal(id,'test');
      assert.equal(forceFresh,true);
      pendingRead=callback;
    };
    window._openMonarchPreDrawReview=id=>{assert.equal(id,'test');events.push('review');return true;};
    draw.runInNewContext({window,showNotification:(_title,message)=>events.push(message)});
    window.generateDrawFunction('test');
    await new Promise(resolve=>setImmediate(resolve));
    if (situation==='left-during-read') window.location.hash='#dashboard';
    if (pendingRead) pendingRead(situation==='read-failed' ? null : {id:'test'});
    assert.equal(window._lastSaveError.message,'Review the qualifiers.');
    assert.deepEqual(events,({
      refreshed:['call','finished','read','review'],
      'read-failed':['call','finished','read','Review the qualifiers.'],
      'left-before-error':['call','finished','Review the qualifiers.'],
      'left-during-read':['call','finished','read']
    })[situation]);
  }
  console.log('✓ revisão de corte recusada lê estado fresco, reabre na rota certa e nunca repete sorteio');
}
testCutReviewRecovery().catch(error=>{console.error(error);process.exitCode=1;});
