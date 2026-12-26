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

assert(!eligible(buildFinalReport({actual:{end:null}}).report));
assert(!eligible(buildFinalReport({actual:{end:Date.parse('2026-06-01')}}).report));
assert(eligible(buildFinalReport({actual:{end:Date.parse('2026-12-27')}}).report));
assert(!allowed(t,'a','dev',()=>true));
async function verifyLegacyDelivery() {
  const tournament = {status:'finished', name:'Fixture', coHosts:[
    {uid:'active-host', status:'active'}, {uid:'inactive-host', status:'inactive'}
  ]};
  const initial = {fingerprint:'legacy', highlights:[],
    report:buildFinalReport({actual:{end:Date.parse('2026-12-27')}}).report};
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
  await deliver(args);
  await deliver(args);
  const addresses = [...rows.entries()].filter(([path]) => path.startsWith('mail/')).map(([,entry]) => entry.to);
  assert.deepEqual(addresses.sort(), ['active-host@example.invalid', 'developer@example.invalid']);
}
verifyLegacyDelivery().then(() => {
  console.log('✓ elegibilidade, fila idempotente e coorganizador ativo sem creatorUid');
}).catch(error => { console.error(error); process.exitCode = 1; });
