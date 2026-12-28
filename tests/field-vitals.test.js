'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const core=require('../functions/field-vitals-core');
const root=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(root,'js/field-vitals.js'),'utf8');
const shell=fs.readFileSync(path.join(root,'index.html'),'utf8');
const storeScript=shell.indexOf('src="js/store.js?');
assert.ok(storeScript>=0 && shell.indexOf('src="js/field-vitals.js?')>storeScript);
const store=fs.readFileSync(path.join(root,'js/store.js'),'utf8');
const declaration=store.match(/^window\.SP_FLAGS = \{[\s\S]*?^\};/m);
assert.ok(declaration,'o shell tem configuração versionada');
const configContext={window:{}};
vm.runInNewContext(declaration[0],configContext);
assert.equal(configContext.window.SP_FLAGS['field-vitals']?.on,false);
const good={route:'dashboard',width:'small',metrics:[{name:'LCP',value:2500},{name:'CLS',value:.1}]};
assert.deepEqual(core.validate(good).metrics,[{name:'LCP',bucket:'1'},{name:'CLS',bucket:'1'}]);
for(const bad of [
 {...good,route:'tournaments/secret'}, {...good,width:'phone'}, {...good,uid:'x'},
 {...good,metrics:[]},{...good,metrics:[{name:'LCP',value:Infinity}]},
 {...good,metrics:[{name:'CLS',value:-1}]},{...good,metrics:[{name:'INP',value:60001}]},
 {...good,metrics:[{name:'LCP',value:1},{name:'LCP',value:2}]},
 {...good,metrics:[{name:'LCP',value:1,uid:'x'}]}
])assert.throws(()=>core.validate(bad));
assert.notEqual(core.rateKey('secret','u','2026-01-01'),core.rateKey('secret','u','2026-01-02'));
assert.equal(core.estimateP75('LCP',{'1':19}).interval,null);
assert.deepEqual(core.estimateP75('LCP',{'1':20}).interval,[1000,2500]);
function fixture({flags = {'field-vitals':{on:true}}, hash = '#meus-torneios/private-id?x=9', stored = new Map(), submit} = {}) {
  const events = {};
  const observers = [];
  const calls = [];
  const warnings = [];
  const checkbox = {checked:false};
  const auth = {currentUser:null, onAuthStateChanged(handler) { this.changed = handler; }};
  const window = {
    SP_FLAGS:flags,
    _flag:()=>stored.get('spflag_field-vitals')==='1',
    console:{warn:(...args) => warnings.push(args)},
    document:{visibilityState:'visible',getElementById:id => id === 'profile-field-vitals' ? checkbox : null,addEventListener:(name, fn) => events[name] = fn},
    location:{hash},innerWidth:390,
    localStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},
    addEventListener:(name, fn)=>events[name]=fn,setTimeout:fn=>fn(),
    firebase:{apps:[{}], auth:()=>auth, app:()=>({options:{projectId:'demo-scoreplace-field'}})},
    webVitals:{onLCP:fn=>observers.push(fn),onINP:fn=>observers.push(fn),onCLS:fn=>observers.push(fn)},
    FirestoreDB:{_callFn(name,payload,options) {
      calls.push({name,payload,options});
      return submit ? submit() : Promise.resolve();
    }}
  };
  vm.runInNewContext(source, {window});
  function signIn(uid) {
    auth.currentUser = uid ? {uid} : null;
    auth.changed?.(auth.currentUser);
  }
  return {window,auth,events,observers,calls,warnings,signIn,stored,checkbox};
}

const key = 'sp_field_vitals_consent_v1:a';
for (const flags of [configContext.window.SP_FLAGS,null,{},'field-vitals',{'field-vitals':{on:'true',test:true}}]) {
  const disabled = fixture({flags, stored:new Map([[key,'yes'],['spflag_field-vitals','1']])});
  disabled.signIn('a');
  assert.equal(disabled.window._flag(),true,'o override local usado por outras flags está presente');
  assert.equal(disabled.window.FieldVitals.isAvailable(),false);
  assert.equal(disabled.auth.changed,undefined);
  assert.equal(disabled.observers.length,0);
  assert.equal(disabled.window.FieldVitals.setConsent(true),false);
}

const newConsent = fixture();
newConsent.signIn('a');
assert.equal(newConsent.observers.length,0);
assert.equal(newConsent.window.FieldVitals.setConsent(true),true);
assert.equal(newConsent.observers.length,0);

const revoked = fixture({stored:newConsent.stored});
revoked.signIn('a');
assert.equal(revoked.observers.length,3);
revoked.observers[0]({name:'LCP',value:1234});
assert.equal(revoked.window.FieldVitals.setConsent(false),true);
revoked.events.pagehide();
assert.equal(revoked.calls.length,0);

const otherTab = fixture({stored:new Map([[key,'yes']])});
otherTab.signIn('a');
const local = otherTab.window.localStorage;
assert.equal(otherTab.checkbox.checked,true);
otherTab.events.storage({storageArea:{},key,newValue:null});
otherTab.events.storage({storageArea:local,key:'sp_field_vitals_consent_v1:b',newValue:null});
otherTab.observers[0]({name:'LCP',value:1000});
otherTab.events.pagehide();
assert.equal(otherTab.calls.length,1);
assert.equal(otherTab.checkbox.checked,true);

otherTab.observers[1]({name:'INP',value:100});
otherTab.stored.delete(key);
otherTab.events.storage({storageArea:local,key,newValue:null});
assert.equal(otherTab.checkbox.checked,false);
otherTab.events.pagehide();
assert.equal(otherTab.calls.length,1);
otherTab.stored.set(key,'yes');
otherTab.events.storage({storageArea:local,key,newValue:'yes'});
assert.equal(otherTab.checkbox.checked,true);
otherTab.observers[1]({name:'INP',value:100});
otherTab.events.pagehide();
assert.equal(otherTab.calls.length,1);

const cleared = fixture({stored:new Map([[key,'yes']])});
cleared.signIn('a');
cleared.observers[0]({name:'LCP',value:1000});
cleared.stored.clear();
cleared.events.storage({storageArea:cleared.window.localStorage,key:null,newValue:null});
assert.equal(cleared.checkbox.checked,false);
cleared.events.pagehide();
assert.equal(cleared.calls.length,0);

const scoped = fixture({stored:new Map([[key,'yes']])});
scoped.signIn('a');
scoped.observers[0]({name:'LCP',value:1234});
scoped.events.pagehide();
assert.equal(scoped.calls.length,1);
assert.equal(scoped.calls[0].payload.route,'tournaments');
assert.equal(scoped.calls[0].payload.width,'small');
assert.equal(JSON.stringify(scoped.calls[0].payload).includes('private-id'),false);
assert.equal(scoped.window.FieldVitals.route('#tournaments/path?query=123'),'tournaments');
assert.equal(scoped.window.FieldVitals.route('#meus-torneios?query=123'),'tournaments');
assert.equal(scoped.window.FieldVitals.route('#unknown/private-id'),null);
assert.equal(scoped.calls[0].options.canSend(),true);
scoped.observers[1]({name:'INP',value:120});
scoped.auth.currentUser={uid:'b'};
assert.equal(scoped.calls[0].options.canSend(),false);
scoped.events.pagehide();
scoped.signIn('b');
scoped.events.pagehide();
assert.equal(scoped.calls.length,1);

const unknown = fixture({hash:'#unknown/sensitive-id',stored:new Map([[key,'yes']])});
unknown.signIn('a');
assert.equal(unknown.observers.length,0);

async function checkDelivery() {
  const unavailable=fixture({
    stored:new Map([[key,'yes']]),
    submit:() => Promise.reject(Object.assign(new Error('HTTP 404 em private-id'), {
      code: 'functions/not-found'
    }))
  });
  unavailable.signIn('a');
  unavailable.observers[0]({name:'LCP',value:1234});
  unavailable.events.pagehide();
  await Promise.resolve();
  unavailable.observers[0]({name:'LCP',value:2000});
  unavailable.events.pagehide();
  assert.equal(unavailable.calls.length,1);
  assert.deepEqual(unavailable.warnings, [['A amostra das métricas de desempenho não foi enviada.']]);

  const failedToStart = fixture({
    stored: new Map([[key, 'yes']]),
    submit: () => { throw new Error('Falha síncrona em private-id'); }
  });
  failedToStart.signIn('a');
  failedToStart.observers[0]({name:'LCP', value:1234});
  failedToStart.events.pagehide();
  assert.deepEqual(failedToStart.warnings, unavailable.warnings);

  const databaseSource=fs.readFileSync(path.join(root,'js/firebase-db.js'),'utf8');
  const start=databaseSource.indexOf('  async _callFn(');
  const end=databaseSource.indexOf('\n  },',start);
  assert(start>=0&&end>start);
  const transportFixture=fixture({stored:new Map([[key,'yes']])});
  transportFixture.signIn('a');
  let notifyTokenRequest;
  const tokenRequest = new Promise(resolve=>notifyTokenRequest=resolve);
  transportFixture.window.firebase.appCheck=()=>({
    getToken:()=>new Promise(resolve=>notifyTokenRequest(resolve))
  });
  transportFixture.auth.currentUser.getIdToken=async()=> 'synthetic-token';
  const requests=[];
  const callFn=vm.runInNewContext('({'+databaseSource.slice(start,end+4)+'})._callFn',{
    window:transportFixture.window,fetch:async(...args)=>{
      requests.push(args);
      return {ok:true,json:async()=>({result:{ok:true}})};
    }
  });
  const pending=[];
  transportFixture.window.FirestoreDB={
    _centralCallableUrl:()=>'http://127.0.0.1:8188',
    _callFn(...args) {
      const request=callFn.apply(this,args);
      pending.push(request);
      return request;
    }
  };
  transportFixture.observers[0]({name:'LCP',value:1500});
  transportFixture.events.pagehide();
  assert.equal(pending.length,1);
  const releaseAppCheck = await Promise.race([
    tokenRequest,
    pending[0].then(()=>{throw Error('A chamada terminou antes de pedir App Check.');})
  ]);
  transportFixture.signIn('b');
  releaseAppCheck({token:'synthetic-check'});
  assert.equal(await pending[0],null);
  assert.equal(requests.length,0);

  let finish;
  const dispatched=fixture({stored:new Map([[key,'yes']]),submit:()=>new Promise(resolve=>finish=resolve)});
  dispatched.signIn('a');
  dispatched.observers[0]({name:'LCP',value:1200});
  dispatched.events.pagehide();
  dispatched.signIn('b');
  finish({ok:true});
  await Promise.resolve();
  dispatched.observers[1]({name:'INP',value:100});
  dispatched.events.pagehide();
  assert.equal(dispatched.calls.length,1);
  console.log('✓ consentimento por conta, rotas agregadas e cancelamento antes do envio');
}

checkDelivery().catch(error=>{console.error(error);process.exitCode=1});

const crypto=require('node:crypto');
const vendor=fs.readFileSync(path.join(root,'js/vendor/web-vitals-4.2.4.iife.js'));
assert.deepEqual(vendor,fs.readFileSync(require.resolve('web-vitals').replace(/web-vitals\.umd\.cjs$/,'web-vitals.iife.js')));
assert.ok(fs.readFileSync(path.join(root,'js/vendor/README.md'),'utf8').includes(crypto.createHash('sha256').update(vendor).digest('hex')));
console.log('✓ vendor web-vitals idêntico à dependência e SHA-256 registrado');
