'use strict';
const assert=require('node:assert/strict');
const {buildFinalReport}=require('./tournament-final-report-core');
const {recipients,modeFor,allowed,eligible,deliver}=require('./tournament-report-delivery');
const t={status:'finished',creatorUid:'a',adminUids:['a','b'],coHosts:[{uid:'c',status:'active'},{uid:'d',status:'inactive'}]};
assert.deepEqual(recipients(t,'dev'),['a','b','c','dev']);
assert(allowed(t,'dev','dev'));
assert(!allowed(t,'d','dev'));
assert(!allowed({...t,isSandbox:true},'a','dev'));
assert(!allowed({...t,notificationsMuted:true},'a','dev'));
assert(!allowed({...t,status:'active'},'a','dev'));
assert.equal(modeFor(10000,400),'attachment');
assert.equal(modeFor(50000,400),'link');
assert.equal(modeFor(601*1024,1),'link');

const closure=Date.parse('2026-12-27T00:00:00Z');
const prior=Date.parse('2026-12-20T18:00:00Z');
assert(!eligible(buildFinalReport({actual:{end:closure}}).report));
assert(!eligible(buildFinalReport({administrativeClosedAt:prior,lastResultAt:closure}).report));
assert(eligible(buildFinalReport({administrativeClosedAt:closure,lastResultAt:prior}).report));
assert(!eligible({version:2,actualEnd:prior}));
assert(eligible({version:2,actualEnd:closure}));
assert(eligible({version:4,administrativeClosedAt:closure,podiums:[]}));
assert(!eligible({version:4,administrativeClosedAt:prior,podiums:[]}));
assert(!eligible({version:99,actualEnd:closure,administrativeClosedAt:closure}));
assert(!eligible({actualEnd:closure}));
assert(!allowed(t,'a','dev',()=>true));
async function verifyLegacyDelivery() {
  const tournament = {status:'finished', finishedAt:closure, name:'Fixture', coHosts:[
    {uid:'active-host', status:'active'}, {uid:'inactive-host', status:'inactive'}
  ]};
  const initial = {fingerprint:'legacy', highlights:[],
    report:{version:2,actualEnd:closure,durationMs:183*3600000}};
  const rows = new Map([
    ['tournaments/legacy', tournament], ['tournaments/legacy/finalReports/current', initial],
    ['users/active-host', {}], ['users/inactive-host', {}], ['users/developer', {}]
  ]);
  const doc = path => ({
    path,
    collection: name => ({doc:id => doc(path + '/' + name + '/' + id)}),
    get: async () => ({exists:rows.has(path), data:() => rows.get(path)})
  });
  const db = {
    collection: name => ({doc:id => doc(name + '/' + id)}),
    runTransaction: async callback => callback({
      get: ref => ref.get(),
      getAll: (...refs) => Promise.all(refs.map(ref => ref.get())),
      create: (ref, data) => { assert(!rows.has(ref.path)); rows.set(ref.path, data); },
      update: (ref, data) => rows.set(ref.path, {...rows.get(ref.path), ...data})
    })
  };
  const auth = {getUsers: async accounts => ({users:accounts.map(({uid}) =>
    ({uid,email:uid+'@example.invalid',emailVerified:true}))})};
  const args = {db,auth,tid:'legacy',initial,developer:'developer',isSynthetic:()=>false,
    render:async()=>Buffer.from('%PDF-fixture'),serverTimestamp:()=>1};
  rows.set('tournaments/legacy',{...tournament,finishedAt:closure+1});
  await deliver(args);
  assert(!rows.has('tournaments/legacy/finalReports/delivery'),'fechamento revisto invalida evento antigo');
  rows.set('tournaments/legacy',{...tournament,finishedAt:null});
  await deliver(args);
  assert(!rows.has('tournaments/legacy/finalReports/delivery'));
  rows.set('tournaments/legacy',tournament);
  await deliver(args);
  await deliver(args);
  const v3={fingerprint:'new-version', highlights:[],
    report:buildFinalReport({administrativeClosedAt:closure,lastResultAt:prior}).report};
  rows.set('tournaments/legacy/finalReports/current',v3);
  await deliver({...args,initial:v3});
  assert.equal(rows.get('tournaments/legacy/finalReports/delivery').fingerprint,'legacy');
  const addresses = [...rows.entries()].filter(([path]) => path.startsWith('mail/')).map(([,entry]) => entry.to);
  assert.deepEqual(addresses.sort(), ['active-host@example.invalid', 'developer@example.invalid']);
}
verifyLegacyDelivery().then(() => {
  console.log('✓ elegibilidade, fila idempotente e coorganizador ativo sem creatorUid');
}).catch(error => { console.error(error); process.exitCode = 1; });
