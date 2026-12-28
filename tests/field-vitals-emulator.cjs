'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const core=require('../functions/field-vitals-core');
const admin=require('../functions/node_modules/firebase-admin');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc}=require('firebase/firestore');
(async()=>{
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8188', 'Exige o emulador local dedicado');
 const projectId='demo-scoreplace-field';
 const app=admin.initializeApp({projectId});
 const db=app.firestore();
 const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8188,
  rules:fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8')}});
 try{
  await env.clearFirestore();
  const batch=core.validate({route:'dashboard',width:'small',metrics:[{name:'LCP',value:2500},{name:'CLS',value:.1}]});
  const now=Date.now();
  const results=await Promise.allSettled(Array.from({length:6},()=>core.recordBatch(db,admin.firestore.FieldValue,admin.firestore.Timestamp,'test-key','fixture-user',batch,now)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,5);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason instanceof core.RateLimitError).length,1);
  const hist=await db.collection('fieldVitalsHistograms').get();
  const totals={};
  for(const doc of hist.docs){const v=doc.data();totals[v.metric]=(totals[v.metric]||0)+v.counts['1']}
  assert.deepEqual(totals,{CLS:5,LCP:5});
  const client=env.authenticatedContext('fixture-user').firestore();
  await assertFails(getDoc(doc(client,'fieldVitalsHistograms',hist.docs[0].id)));
  await assertFails(setDoc(doc(client,'fieldVitalsLimits','forbidden'),{count:1}));
  console.log('✓ emulador: concorrência, limite, histogramas e regras privadas');
 }finally{await env.cleanup();await app.delete()}
})().catch(e=>{console.error(e);process.exitCode=1});
