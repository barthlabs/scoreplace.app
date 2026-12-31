'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'js/store.js'),'utf8');
const start=source.indexOf('  hydrateMatchResults(tournamentId, opts) {');
const end=source.indexOf('\n  // E05: o replay',start);
assert(start>=0&&end>start,'recorte de hidratação permanece válido');
/* A hidratação usa a aplicação autoritativa do jogo físico. */
const cIni=source.indexOf('  _applyPhysicalResultOnMatch: function (m, result) {');
const cFim=source.indexOf('\n  },',cIni)+4;
const storeCode='({'+source.slice(start,end).replace(/[\s,]*$/,'')+',\n'+source.slice(cIni,cFim).replace(/[\s,]*$/,'')+'})';
const dash=fs.readFileSync(path.join(root,'js/views/dashboard.js'),'utf8');
const ds=dash.indexOf('  var _dashResultTournaments = [];\n  try {');
const de=dash.indexOf('\n  /* ⛔ `organizadosCount`',ds);
const helpers = dash.slice(dash.indexOf('function _dashboardTimestamp('), dash.indexOf('function renderDashboard('));
const dashCode=helpers + dash.slice(ds,de);
const drain=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
(async()=>{
 const query=deferred();let reads=0,saves=0;
 const ctx={window:{FirestoreDB:{loadMatchResults(){reads++;return query.promise;}},_collectAllMatches:t=>t.matches}};
 const store=vm.runInNewContext(storeCode,ctx);store.currentUser={uid:'a'};store.tournaments=[{id:'t',matches:[{id:'m'}]}];store._saveToCache=()=>saves++;store._matchResultFields=['scoreP1'];
 const old=store.tournaments[0];const p=store.hydrateMatchResults('t');assert.equal(p,store.hydrateMatchResults('t'));assert.equal(reads,1);
 const fresh={id:'t',matches:[{id:'m',roster:'fresh'}]};store.tournaments=[fresh];query.resolve({m:{scoreP1:6}});assert.equal(await p,true);assert.equal(fresh.matches[0].scoreP1,6);assert.equal(fresh.matches[0].roster,'fresh');assert.equal(old.matches[0].scoreP1,undefined);assert.equal(saves,1);
 for(const change of ['account','delete']){
  const d=deferred();ctx.window.FirestoreDB.loadMatchResults=()=>d.promise;const pending=store.hydrateMatchResults('t');
  if(change==='account')store.currentUser={uid:'b'};else store.tournaments=[];
  d.resolve({m:{scoreP1:99}});assert.equal(await pending,false);assert.equal(saves,1);
 }
 let attempts=0,paints=0;const d=deferred();const tournament={id:'t',updatedAt:'2026-09-11',status:'active'};
 const c={window:{AppStore:{hydrateMatchResults(){attempts++;return attempts===1?d.promise:Promise.resolve(true);}},_dashPedirRepintura(){paints++;}},_dashMyTournaments:[tournament]};
 vm.runInNewContext(dashCode,c);vm.runInNewContext(dashCode,c);await drain();assert.equal(attempts,1);assert.equal(tournament._resultsHydrated,undefined);
 d.reject(new Error('offline'));await drain();assert.equal(tournament._resultsHydrating,false);vm.runInNewContext(dashCode,c);await drain();assert.equal(attempts,2);assert.equal(tournament._resultsHydrated,undefined,'⛔ L8.P5: o caller NÃO carimba a marca — quem grava o escopo é hydrateMatchResults, no torneio relido');assert.equal(paints,1);
 const seen=[];const list=Array.from({length:7},(_,i)=>({id:String(i),status:'active',updatedAt:'2026-09-'+String(i+1).padStart(2,'0')}));list.push({id:'sandbox',status:'active',updatedAt:'2026-09-30'});
 vm.runInNewContext(dashCode,{window:{AppStore:{hydrateMatchResults(id){seen.push(id);return Promise.resolve(true);}},_isSandboxRef:id=>id==='sandbox'},_dashMyTournaments:list});await drain();assert.deepEqual(seen,['6','5','4','3','2']);
 const acorn=require('acorn'), cacheMethods={};
 function walk(n){if(!n||typeof n!=='object')return; if(n.type==='Property'&&['_saveToCache','_loadFromCache'].includes(n.key&&n.key.name))cacheMethods[n.key.name]=source.slice(n.start,n.end);for(const k of Object.keys(n)){const v=n[k];if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')walk(v);}}
 walk(acorn.parse(source,{ecmaVersion:'latest',sourceType:'script'}));
 let saved='';const storage={setItem(k,v){saved=v;},getItem(){return saved;}};
 const cacheStore=vm.runInNewContext('({'+Object.values(cacheMethods).join(',')+'})',{localStorage:storage,window:{_dropSandboxForNonDev:x=>x,_marcaPartesQueFaltam:()=>false},Date});
 cacheStore.tournaments=[{id:'t',_resultsHydrating:true,_resultsHydrated:'completa'}];cacheStore._saveToCache();
 assert.equal(JSON.parse(saved).tournaments[0]._resultsHydrating,undefined);assert.equal(JSON.parse(saved).tournaments[0]._resultsHydrated,undefined,'escopo em string também sai do cache');assert.equal(cacheStore.tournaments[0]._resultsHydrating,true);
 saved=JSON.stringify({ts:Date.now(),tournaments:[{id:'t',_resultsHydrating:true,_resultsHydrated:'parcial'}]});assert.equal(cacheStore._loadFromCache(),false);
 assert.equal(cacheStore.tournaments[0]._resultsHydrating,true);assert.equal(cacheStore.tournaments[0]._resultsHydrated,'completa',
   'cache local não altera o estado operacional: somente a confirmação remota pode fazê-lo');
 console.log('✅ L8: retry, coalescência, snapshot fresco, troca de conta, remoção, datas ISO e sandbox');
})().catch(e=>{console.error(e);process.exitCode=1;});
