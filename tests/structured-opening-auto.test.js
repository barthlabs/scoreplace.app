'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const draw=require('../functions-autodraw/draw-core');
const W=draw._window;
const cfg=W.FORMAT2.defaultConfig('Beach Tennis');
cfg.disputa='dupla';cfg.parceria='fixa';cfg.classifAtiva=false;
Object.assign(cfg.eliminatoria,{ativa:true,openReiRainha:true,openingGroupSource:'formed',
  openingMatchOrderMode:'structured',formationCategoryRules:[{category:'A',groupFormation:{mode:'size',value:4},rounds:3,allowRepeatPartners:false,destination:'elimination'}],
  formationQualificationCategoryRules:[{category:'A',perGroup:2}]});
const t={id:'synthetic-structured-opening',sport:'Beach Tennis',fmt2:cfg,combinedCategories:['A'],
  participants:Array.from({length:8},(_,i)=>({uid:'synthetic-'+i,displayName:'Athlete '+i,category:'A',categories:['A'],ligaActive:true})),
  officialGroupsByCategory:{A:[{players:['Athlete 0','Athlete 1','Athlete 2','Athlete 3']},
    {players:['Athlete 4','Athlete 5','Athlete 6','Athlete 7']}]},
  rulesContractVersion:2,storageCanonico:true,status:'closed',matches:[],rounds:[]};
assert.equal(draw.compileFromFmt2(t).ok,true);
assert.equal(W._autoStructuredOpeningEligible(t),true);
for(const change of [
  x=>{x.fmt2.eliminatoria.openingMatchOrderMode='free';},
  x=>{x.officialGroupsByCategory.A[1].players.pop();},
  x=>{x.phases[1].officialGroupBracketOrder=[];},
  x=>{x.editorDraftV1={revision:'draft'};},
  x=>{x.stagedDraw=true;},
  x=>{x.teamCompetition={enabled:true};},
  x=>{x.teamCompetition={schedule:{enabled:true}};},
  x=>{x.status='open';}
]) {const copy=structuredClone(t);change(copy);assert.equal(W._autoStructuredOpeningEligible(copy),false);}
const drawn=structuredClone(t);
assert.equal(draw.drawInitial(drawn,{idStamp:123}).ok,true);
assert.equal(drawn.matches.filter(m=>m.phaseIndex===0).length,6);
assert.equal(drawn.matches.filter(m=>m.phaseIndex===1).length,0,
  'o motor inicial separa a preparação da chave futura para o passo da callable');
const server=fs.readFileSync('functions-autodraw/index.js','utf8');
const planStart=server.indexOf('function _phaseBracketSignature(');
const planEnd=server.indexOf('/* Grava o torneio respeitando',planStart);
assert(planStart>=0&&planEnd>planStart);
const operations=vm.runInNewContext(server.slice(planStart,planEnd)+'\n({install:_installFormedOpeningEliminationAtDraw})',{
  drawWindow:{_phasesEngine:W._phasesEngine,_collectAllMatches:W._collectAllMatches,
    _assignGlobalGameNumbers:W._assignGlobalGameNumbers,_schAplicarGrade:()=>0},
  createHash,Buffer,_phaseTieCore:require('../functions-autodraw/phase-tie-core'),
  HttpsError:class extends Error{},hasDrawnBracket:tour=>!!tour.matches?.length,
  phaseStandingsFn:()=>[]
});
assert.equal(operations.install(drawn),true);
assert.equal(drawn.matches.filter(m=>m.phaseIndex===1).length,1,
  'a callable materializa também o card real da eliminatória futura');
const officialDraw=structuredClone(t);
officialDraw.participants=officialDraw.participants.map((p,i)=>({...p,uid:null,manualParticipantId:'official-slot-'+i}));
officialDraw.officialGroupsByCategory.A[0].players=['Athlete 2','Athlete 3','Athlete 0','Athlete 1'];
officialDraw.officialGroupNamesByCategory={A:['Grupo 1','Grupo 2']};
assert.equal(draw.drawInitial(officialDraw,{idStamp:321}).ok,true);
const opening=officialDraw.matches.filter(m=>m.phaseIndex===0&&m.groupIdx===0);
assert.deepEqual(opening.map(m=>m.team1),[['Athlete 2','Athlete 3'],['Athlete 2','Athlete 0'],['Athlete 2','Athlete 1']],
  'as posições oficiais vencem a ordem das inscrições nos três jogos');
assert.deepEqual(opening.map(m=>m.team1SlotIds),[
  ['manual:official-slot-2','manual:official-slot-3'],
  ['manual:official-slot-2','manual:official-slot-0'],
  ['manual:official-slot-2','manual:official-slot-1']],
  'cada nome conserva a identidade manual da posição oficial');
const officialFunctions=vm.runInNewContext(server.slice(server.indexOf('function _officialDrawProtected('),
  server.indexOf('exports.drawRound = onCall('))+'\n({protectedDraw:_officialDrawProtected,assertMatches:_assertOfficialOpeningMatches})',{
  drawWindow:W,hasDrawnBracket:x=>!!x.matches?.length,HttpsError:class extends Error{constructor(code,message){super(message);this.code=code;}}
});
assert.doesNotThrow(()=>officialFunctions.assertMatches(officialDraw));
assert.equal(officialFunctions.protectedDraw(officialDraw),true,'chave publicada fica protegida');
assert.equal(officialFunctions.protectedDraw({...officialDraw,matches:[],_nJogos:119}),true,
  'contador de torneio dividido também impede novo sorteio');
const missingMotor=vm.runInNewContext(server.slice(server.indexOf('function _officialDrawProtected('),
  server.indexOf('function _assertOfficialOpeningMatches('))+'\n_officialDrawProtected',{drawWindow:null,
  HttpsError:class extends Error{constructor(code,message){super(message);this.code=code;}}});
assert.throws(()=>missingMotor(officialDraw),/Motor dos grupos oficiais indisponível/,
  'motor ausente falha fechado antes de ressorteio');
assert.equal(missingMotor({matches:[{id:'ordinary'}]}),false,
  'a ausência do motor de grupos não bloqueia torneio sem grupos oficiais');
const corrupted=structuredClone(officialDraw);corrupted.matches[0].team1[0]='Another athlete';
assert.throws(()=>officialFunctions.assertMatches(corrupted),/Confronto diverge/);
const wrongSlot=structuredClone(officialDraw);wrongSlot.matches[0].team1SlotIds[0]='manual:wrong';
assert.throws(()=>officialFunctions.assertMatches(wrongSlot),/Identidade da posição/);
const incomplete=structuredClone(officialDraw);incomplete.officialGroupsByCategory.A[0].players.pop();
assert.equal(draw.drawInitial(incomplete,{idStamp:322}).ok,false,'quarteto oficial incompleto não produz nova chave');
const entry=server.slice(server.indexOf('exports.drawRound = onCall('),server.indexOf('// ─── Convite de dupla',server.indexOf('exports.drawRound = onCall(')));
const fresh=entry.indexOf('const t = await _leTorneio(tx, ref, tId);');
const existing=entry.indexOf('if (hasDrawnBracket(t)) return { ok:true, already:true };',fresh);
const clear=entry.indexOf('t.checkedIn = {}; t.absent = {};',fresh);
assert(fresh>=0 && existing>fresh && clear>existing,
  'a segunda aba detecta a chave existente na transação antes de limpar presenças');
assert(entry.indexOf('if (autoStructured && (allowRedraw || decisions))')>=0,
  'a intenção automática rejeita re-sorteio e decisões');
assert(entry.includes("mode:'preDraw'"), 'a rota automática ativa fotografia pré-sorteio pelo servidor');
assert(entry.includes('preDrawRehearsalWaiver: autoStructured && uid === _rehearsal.OWNER_UID && _tAntes.creatorUid === uid'),
  'dispensa só na transação automática com criador desenvolvedor fresco');
assert(entry.indexOf('const t = await _leTorneio(tx, ref, tId);') < entry.indexOf('const _tAntes = _antesDoMotor(t);') &&
  entry.indexOf('const _tAntes = _antesDoMotor(t);') < entry.indexOf('preDrawRehearsalWaiver:'),
  'mudança de criador entre pré-leitura e transação é avaliada no documento fresco');
assert(entry.indexOf('preDrawRehearsalWaiver:') > entry.indexOf('const _stageInitial ='),
  'ramo de rascunho não recebe dispensa');

const source=fs.readFileSync('js/views/tournaments-draw.js','utf8');
const start=source.indexOf('window._structuredOpeningPreparation =');
const end=source.indexOf('// Espelha _callDrawRound',start);
assert(start>0&&end>start);
const calls=[];const callbacks=[];let resolve;
const pending=new Promise(r=>{resolve=r;});
const context={window:{_findTournamentById:()=>t,_souOrganizador:()=>true,
  _autoStructuredOpeningEligible:W._autoStructuredOpeningEligible,_elencoCarregado:()=>true,
  _callDrawRound:payload=>{calls.push(payload);return pending;},
  crypto:{randomUUID:()=> '12345678-1234-4234-8234-123456789abc'},
  FirestoreDB:{_ehSandbox:()=>false},_ensureTournamentLoaded:(id,cb)=>callbacks.push(cb),
  location:{hash:'#tournaments/'+t.id},scrollY:0,scrollTo:()=>{}},
  document:{getElementById:()=>null},sessionStorage:{values:new Map(),getItem(k){return this.values.get(k);},setItem(k,v){this.values.set(k,v);}},
  renderTournaments:()=>{},Promise};
context.window.window=context.window;
vm.runInNewContext(source.slice(start,end),context);
context.window._prepareStructuredOpeningOnce(t.id,false);
context.window._prepareStructuredOpeningOnce(t.id,false);
assert.equal(calls.length,1);
context.window._souOrganizador=()=>false;
context.window._prepareStructuredOpeningOnce(t.id,true);
assert.equal(calls.length,1,'participante comum não prepara jogos');
assert.equal(calls[0].autoStructured,true);
assert.equal(calls[0].allowRedraw,undefined);
assert.equal(calls[0].decisions,undefined);
resolve({data:{ok:true}});
setImmediate(()=>{assert.equal(callbacks.length,1);assert.equal(context.window._structuredOpeningPreparation[t.id].ready,true);console.log('✓ abertura estruturada prepara jogos uma vez, sem sorteio livre');});
