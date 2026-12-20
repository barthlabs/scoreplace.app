/* L7.P1.18 — quadra é uma intenção CF; o cliente não grava jogo. */
'use strict'; const fs=require('fs');
const vm=require('vm');
;(async () => {
const src=fs.readFileSync('js/views/bracket.js','utf8');
const begin=src.indexOf('window._assignMatchCourt = function'); const end=src.indexOf('// ─── Formação de duplas',begin);
let fail=0; function ok(v,s){if(v)console.log('✓ '+s);else{fail++;console.error('✗ '+s)}}
const body=src.slice(begin,end);
ok(body.includes("_callCF('assignMatchCourt'"), 'atribuição despacha assignMatchCourt para a Function');
ok(!body.includes('AppStore.mutate') && !body.includes('saveTournament'), 'atribuição não persiste fotografia pelo cliente');
const cf=fs.readFileSync('functions-autodraw/index.js','utf8');
ok(cf.includes('exports.assignMatchCourt = onCall') && cf.includes('_isTournamentAdmin(t, uid)'), 'Function exige organização no documento fresco');
ok(cf.includes("exports.assignMatchCourt = onCall({ invoker: 'public' }") && cf.includes("if (!uid) throw new HttpsError('unauthenticated'"),
  'preflight CORS alcança a callable, que continua exigindo login');
ok(cf.includes("const m = drawWindow._findMatch(t, matchId)") && cf.includes('_gravaTorneio(tx, ref, t, antes'), 'Function encontra jogo e grava pelo plano canônico');
ok(cf.includes('const activeMove =') && cf.includes('swapWithMatchId'), 'Function permite mover ou inverter jogo em quadra');
ok(src.includes('data-active-court-change') && src.includes('sp-match-court'), 'operação oferece troca de quadra em jogo ativo');
ok(src.includes("typeof m.scoreP1 === 'number' && m.scoreP1 > 0") && src.includes("typeof m.scoreP2 === 'number' && m.scoreP2 > 0"),
  'placar numérico desativa o seletor de pré-chamada sem impedir a transferência do jogo ativo');
ok(body.includes("confirmCall: true") && body.includes('select.value'), 'OK envia a quadra escolhida e a intenção de chamada na mesma operação');
ok(cf.includes('if (confirmCall && !court)') && /if \(confirmCall && !m\.courtCalledAt\)\s*\{\s*m\.courtCalledAt = agoraIso;/.test(cf),
  'servidor exige quadra e registra o instante da chamada');
ok(cf.includes('atual === court && (!confirmCall || m.courtCalledAt)'), 'chamada repetida não regrava nem reinicia o relógio');
ok(/if \(confirmCall && !m\.courtCalledAt\)\s*\{\s*m\.courtCalledAt = agoraIso;/.test(cf), 'troca de quadra preserva o início original da chamada');
const courtBlockStart=cf.indexOf("const atual = String(m.court || '');",cf.indexOf('exports.assignMatchCourt = onCall'));
const courtBlockEnd=cf.indexOf('const b = _gravaTorneio',courtBlockStart);
ok(courtBlockStart>=0 && courtBlockEnd>courtBlockStart, 'regra real da chamada localizada na Function');
if(courtBlockStart>=0 && courtBlockEnd>courtBlockStart){
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const phaseResumeCalls=[];
  const apply=new AsyncFunction('m','court','confirmCall','agoraIso','_drawFail','tId','matchId','t','drawWindow','_matchTiming','sandbox','_courtOccupancy','_agenda','released','commitReply','uid','_rehearsal','_phaseCallOrder','_activateOfficialPhasePlanOnCall','_reconcileOfficialPhasePlan','jaEmJogo','swapWithMatchId','expectedCourt',
    'function _antesDoMotor(){return {}}\n' + cf.slice(courtBlockStart,courtBlockEnd)+' return {ok:true,changed:true,courtCalledAt:m.courtCalledAt||null};');
  const _matchTiming=require('../js/domain/match-timing.js');
  const occupancy=require('../js/domain/court-occupancy.js');
  const agenda=require('../functions-autodraw/agenda-core.js');
  const testApply=(m,court,confirmCall,agoraIso,fail,tId,matchId,t,drawWindow) =>
    apply(m,court,confirmCall,agoraIso,fail,tId,matchId,t,
      drawWindow ? { ...drawWindow, ScoreplaceNextMatch: drawWindow.ScoreplaceNextMatch || { conflictsWithActive: () => false, knownSide: side => !!side && side !== 'TBD' } } :
        {_collectAllMatches:()=>[m], ScoreplaceNextMatch: { conflictsWithActive: () => false, knownSide: side => !!side && side !== 'TBD' }},
      _matchTiming,true,occupancy,agenda,{},reply=>reply,'owner',require('../functions-autodraw/tournament-rehearsal.js'),require('../js/domain/phase-call-order.js'),()=>[],
      (_tournament,_before,ctx)=>phaseResumeCalls.push(ctx),!!(m.startedAt || m.resultAt || m.winner), '', String(m.court || ''));
  const m={court:'Quadra 4'};
  const event={callTime:5,courtNames:['Quadra 4','Quadra 5']};
  const fail=()=>new Error('precondition');
  await testApply(m,'Quadra 4',true,'2026-10-19T18:00:00Z',fail,'t','j',event);
  ok(m.courtCalledAt==='2026-10-19T18:00:00Z','OK inicial carimba a chamada');
  const repeat=await testApply(m,'Quadra 4',true,'2026-10-19T18:01:00Z',fail,'t','j',event);
  ok(repeat.changed===false && m.courtCalledAt==='2026-10-19T18:00:00Z','OK repetido conserva o início');
  ok(phaseResumeCalls.some(ctx=>ctx && ctx.phasePlanResume===true), 'chamada operacional permite retomar o plano de fase legado');
  await testApply(m,'Quadra 5',false,'2026-10-19T18:02:00Z',fail,'t','j',event);
  ok(m.court==='Quadra 5' && m.courtCalledAt==='2026-10-19T18:00:00Z','mudar quadra durante chamada conserva o relógio');
  await testApply(m,'Quadra 5',true,'2026-10-19T18:03:00Z',fail,'t','j',event);
  ok(m.courtCalledAt==='2026-10-19T18:00:00Z','novo OK não reinicia a chamada');
  await testApply(m,'Quadra 4',false,'2026-10-19T18:05:00Z',fail,'t','j',event);
  ok(m.court==='Quadra 4' && m.courtCalledAt==='2026-10-19T18:00:00Z','após a chamada, troca de quadra preserva relógio');
  let removal=false;
  try { await testApply(m,'',false,'2026-10-19T18:04:00Z',fail,'t','j',event); } catch (_) { removal=true; }
  ok(removal && m.courtCalledAt==='2026-10-19T18:00:00Z','chamada não pode ser reiniciada ao remover a quadra');
  const first={id:'j1',court:'Quadra 8',scheduledAt:'2026-10-22T18:00:00Z'};
  const second={id:'j2',court:'Quadra 9',scheduledAt:'2026-10-22T18:00:00Z'};
  const later={id:'j3',court:'Quadra 9',scheduledAt:'2026-10-22T18:35:00Z'};
  const t={courtNames:['Quadra 8','Quadra 9'],games:[first,second,later]};
  const drawWindow={_collectAllMatches: tournament=>tournament.games};
  await testApply(first,'Quadra 9',false,'2026-10-22T17:00:00Z',fail,'t','j1',t,drawWindow);
  ok(first.court==='Quadra 9' && second.court==='Quadra 8' && later.court==='Quadra 9',
    'troca quadras de dois jogos futuros no mesmo horário sem mexer em rodada posterior');
  second.courtCalledAt='2026-10-22T17:01:00Z';
  await testApply(first,'Quadra 8',false,'2026-10-22T17:02:00Z',fail,'t','j1',t,drawWindow);
  ok(first.court==='Quadra 8' && second.court==='Quadra 8' && second.courtCalledAt==='2026-10-22T17:01:00Z',
    'escolher quadra ocupada prepara a chamada sem encerrar o jogo atual');
  const plan=require('./fixtures/camis-interleaved-plan.js');
  const prata={id:'prata-1',category:'Fem Prata',phaseIndex:0,court:'Quadra 8'};
  const concentrated={scheduleWindow:{interleavedPlan:plan},games:[prata]};
  await testApply(prata,'Quadra 8',true,'2026-10-22T17:00:00Z',fail,'t','prata-1',concentrated,drawWindow);
  ok(!!prata.courtCalledAt,'Function permite chamada manual fora da ordem prevista na planilha');
  const unresolved={id:'elimination-1',category:'Fem Ouro',phaseIndex:1,p1:'TBD',p2:'Dupla definida',court:'Quadra 7'};
  let dependency=false;
  try { await testApply(unresolved,'Quadra 7',true,'2026-10-22T17:00:00Z',fail,'t','elimination-1',
    {games:[unresolved]}, {_collectAllMatches: tournament=>tournament.games}); }
  catch (_) { dependency=true; }
  ok(dependency && !unresolved.courtCalledAt,'Function recusa eliminatória com dupla ainda indefinida');
  const serverDraw=require('../functions-autodraw/draw-core.js');
  const busyAthlete={id:'after-tie',p1:'Ana / Eva',p2:'Clara / Dora',court:'Quadra 2'};
  const tieTournament={games:[busyAthlete],phaseTieDecisions:{'0':{decision:{matches:[{
    id:'tie-1',court:'Quadra 1',courtCalledAt:'2026-11-14T12:00:00Z',
    p1:{name:'Ana'},p2:{name:'Bia'},winnerKey:null
  }]}}}};
  const realValidation={_collectAllMatches:tournament=>tournament.games,
    ScoreplaceNextMatch:serverDraw._window.ScoreplaceNextMatch};
  let tieConflict='';
  try { await testApply(busyAthlete,'Quadra 2',true,'2026-11-14T12:10:00Z',
    (code,message)=>new Error(message),'t','after-tie',tieTournament,realValidation); }
  catch (error) { tieConflict=error.message; }
  ok(/já está em quadra/.test(tieConflict) && !busyAthlete.courtCalledAt,
    'Function recusa chamar Ana em outra quadra enquanto disputa desempate');
}
ok(src.includes('data-start-ms') && src.includes('_matchCardTimestamp(m.courtClockBaseAt || m.courtCalledAt)') && src.includes('_matchCardTimestamp(m.startedAt)'),
  'card usa chamada para espera e início real para jogo ao vivo');
ok(fs.readFileSync('js/views/chaves-adapter.js','utf8').includes("'court', 'courtCalledAt',"), 'recálculo preserva a chamada');
const formatSource=body.match(/window\._spFormatElapsed = function\(start, now\) \{[\s\S]*?\n\};/);
ok(!!formatSource, 'formatador do relógio encontrado');
if(formatSource){
  const ctx={window:{}}; vm.runInNewContext(formatSource[0],ctx);
  ok(ctx.window._spFormatElapsed(1000,1000)==='00:00:00' &&
    ctx.window._spFormatElapsed(1000,3662000)==='01:01:01' &&
    ctx.window._spFormatElapsed(1000,0)==='00:00:00', 'relógio usa hh:mm:ss e não mostra tempo negativo');
}
process.exit(fail?1:0);
})().catch(err => { console.error(err); process.exit(1); });
