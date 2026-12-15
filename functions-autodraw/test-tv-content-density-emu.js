'use strict';
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const fetch = require('node-fetch');
admin.initializeApp({projectId:'demo-scoreplace'});
const db = admin.firestore();
const base = 'http://127.0.0.1:' + (process.env.FUNCTIONS_EMULATOR_PORT || '5001') + '/demo-scoreplace/us-central1/';
const authUrl = 'http://' + (process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099') +
  '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key';
async function token(uid) {
  const email=uid+'@teste.local';
  await admin.auth().createUser({uid,email,password:'senha-de-teste-123'});
  const response=await fetch(authUrl,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email,password:'senha-de-teste-123',returnSecureToken:true})});
  const body=await response.json();
  assert.ok(body.idToken);
  return body.idToken;
}
async function call(data,auth) {
  const response=await fetch(base+'saveTvContentDensity',{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth},body:JSON.stringify({data})});
  return {status:response.status,body:await response.json()};
}
(async()=>{
  const owner=await token('tv-owner'),stranger=await token('tv-stranger');
  const id='tour_1234567890123_'+'a'.repeat(32);
  const ref=db.collection('tournaments').doc(id);
  const root={id,creatorUid:'tv-owner',name:'Teste de densidade',matches:[],status:'open'};
  await ref.set(root);
  const sub=ref.collection('tvPresentation').doc('current');
  assert.equal((await call({tournamentId:'sb_test',density:{courts:'large'}},owner)).body.error.status,'INVALID_ARGUMENT');
  assert.equal((await call({tournamentId:id,density:{courts:'large'}},stranger)).body.error.status,'PERMISSION_DENIED');
  assert.equal((await call({tournamentId:id,density:{rankings:'huge'}},owner)).body.error.status,'INVALID_ARGUMENT');
  const first=await call({tournamentId:id,density:{courts:'compact',rankings:'large'}},owner);
  assert.equal(first.status,200,JSON.stringify(first.body));
  assert.deepEqual((await sub.get()).data(),{courts:'compact',rankings:'large',results:'normal',upcoming:'normal'});
  const second=await call({tournamentId:id,density:{courts:'compact'}},owner);
  assert.equal(second.status,200,JSON.stringify(second.body));
  assert.deepEqual((await sub.get()).data(),{courts:'compact',rankings:'normal',results:'normal',upcoming:'normal'});
  const repeated=await call({tournamentId:id,density:{courts:'compact'}},owner);
  assert.equal(repeated.status,200,JSON.stringify(repeated.body));
  assert.deepEqual((await sub.get()).data(),{courts:'compact',rankings:'normal',results:'normal',upcoming:'normal'});
  assert.deepEqual((await ref.get()).data(),root,'a callable não altera o documento principal');
  console.log('✓ callable da densidade: autorização, validação, substituição e raiz intacta');
})().catch(error=>{console.error(error);process.exitCode=1});
