'use strict';
const assert=require('assert');
const {REQUIRED_FUNCTIONS,REGIONS,buildReadyDocument}=require('../scripts/end-court-readiness-core');

const commit='a'.repeat(40),regionalDigest='b'.repeat(64),centralDigest='c'.repeat(64);
const requiredManifest={schema:1,backendCommit:commit,functions:[...REQUIRED_FUNCTIONS]};
const receipt={schema:1,entries:Object.fromEntries(REQUIRED_FUNCTIONS.map(name=>[name,{backendCommit:commit,
  deployedAt:'2026-11-22T00:00:00.000Z',result:'success',mode:'only'}]))};
const exportedNames=new Set(REQUIRED_FUNCTIONS);
const rows=(version,regions)=>regions.map((region,index)=>({name:`sp-op-end-court-${version}`,region,
  target:'endMatchOnCourt',commit,sourceDigest:regionalDigest,image:`gcr.io/scoreplace/app@sha256:${String(index+1).repeat(64)}`,
  url:`https://${version}-${region}.example.invalid`,revision:`${version}-${region}-revision`,
  env:{SP_SOURCE_DIGEST:regionalDigest,SP_OPERATION_REGION:region}}));
const regionalManifests={v2:rows('v2',REGIONS.v2),v3:rows('v3',REGIONS.v3)};
const valid=()=>buildReadyDocument({requiredManifest,receipt,exportedNames,regionalManifests,
  sourceDigest:regionalDigest,centralSourceDigest:centralDigest});
const result=valid();
assert.deepStrictEqual(result,{ready:true,sourceDigest:regionalDigest,centralSourceDigest:centralDigest,
  sourceCommit:commit,verifiedVersions:['v2','v3'],regions:['us-east1','us-east4','us-south1','us-central1','southamerica-east1']});

let writes=0;
function writeOnlyAfterValidation(args){const document=buildReadyDocument(args);writes++;return document;}
const base={requiredManifest,receipt,exportedNames,regionalManifests,sourceDigest:regionalDigest,centralSourceDigest:centralDigest};
for(const functions of [REQUIRED_FUNCTIONS.slice(1),[...REQUIRED_FUNCTIONS,'extra'],
  [...REQUIRED_FUNCTIONS.slice(1),'endMatchOnCourt','endMatchOnCourt']]) {
  assert.throws(()=>writeOnlyAfterValidation({...base,requiredManifest:{...requiredManifest,functions}}));
}
assert.throws(()=>writeOnlyAfterValidation({...base,receipt:{schema:1,entries:{}}}),/receipt|publicação/i);
assert.strictEqual(writes,0,'receipt ausente ou conjunto errado não pode gravar ready:true');
assert.throws(()=>writeOnlyAfterValidation({...base,regionalManifests:{...regionalManifests,v2:regionalManifests.v2.slice(1)}}),/incompleto/i);
const duplicate={...regionalManifests,v3:[...regionalManifests.v3,regionalManifests.v3[0]]};
assert.throws(()=>writeOnlyAfterValidation({...base,regionalManifests:duplicate}),/duplicado/i);
const badDigest={...regionalManifests,v2:regionalManifests.v2.map((row,i)=>i?row:{...row,sourceDigest:'d'.repeat(64)})};
assert.throws(()=>writeOnlyAfterValidation({...base,regionalManifests:badDigest}),/não confere/i);
assert.strictEqual(writes,0);
assert.strictEqual(writeOnlyAfterValidation(base).ready,true);
assert.strictEqual(writes,1,'só o conjunto integral e confirmado habilita readiness');
// A nova publicação pode declarar outros alvos, mas cada um precisa do próprio
// recibo do mesmo corte. Funções de resumo de um corte anterior não são
// dependência do encerramento de quadra.
const expanded={...requiredManifest,functions:[...REQUIRED_FUNCTIONS,'uploadTournamentImage']};
const expandedExports=new Set([...exportedNames,'uploadTournamentImage']);
assert.throws(()=>buildReadyDocument({...base,requiredManifest:expanded,exportedNames:expandedExports}),
  /publicação central não confirmada/,'alvo adicional sem recibo não habilita readiness');
const expandedReceipt={...receipt,entries:{...receipt.entries,uploadTournamentImage:{
  backendCommit:commit,deployedAt:'2026-11-24T12:00:00.000Z',result:'success',mode:'only'}}};
assert.strictEqual(buildReadyDocument({...base,requiredManifest:expanded,exportedNames:expandedExports,
  receipt:expandedReceipt}).ready,true);
assert.throws(()=>buildReadyDocument({...base,requiredManifest:expanded,exportedNames:expandedExports,
  receipt:{...expandedReceipt,entries:{...expandedReceipt.entries,uploadTournamentImage:{
    ...expandedReceipt.entries.uploadTournamentImage,backendCommit:'d'.repeat(40)}}}}),/publicação central/);
assert.throws(()=>buildReadyDocument({...base,requiredManifest:{...requiredManifest,functions:['uploadTournamentImage']},
  exportedNames:expandedExports,receipt:expandedReceipt}),/incluir endMatchOnCourt/);
console.log('✓ readiness exige recibos do corte atual e oito linhas regionais verificadas');

const {nextDocument}=require('../scripts/end-court-cut-state');
const {readyForExecution}=require('../functions-autodraw/court-readiness-digests');
const publicSource='d'.repeat(64),publicCentral='e'.repeat(64);
const compatibility={source:publicSource,central:publicCentral};
const actual = Object.fromEntries(Object.entries(regionalManifests).map(([version,rows])=>
  [version,rows.map(row=>({...row,compat:compatibility}))]));
const publicConfigs=Object.fromEntries(Object.entries(actual).map(([version,rows])=>[version,{
  services:{[rows[0].name]:{digest:publicSource,centralSourceDigest:publicCentral,
    urls:Object.fromEntries(rows.map(row=>[row.region,row.url]))}}
}]));
const dual=buildReadyDocument({...base,regionalManifests:actual,publicConfigs});
assert(dual.ready && dual.sourceDigest===publicSource && dual.centralSourceDigest===publicCentral);
assert(readyForExecution(dual,centralDigest,regionalDigest));
assert(readyForExecution(result,centralDigest,regionalDigest));
assert(!readyForExecution(dual,publicCentral,publicSource));
for (const value of [undefined,'',23,'z'.repeat(64),publicCentral]) {
  assert(!readyForExecution({...dual,writerCentralSourceDigest:value},centralDigest,regionalDigest));
}
const {writerSourceDigest,...incomplete}=dual;
assert(!readyForExecution(incomplete,centralDigest,regionalDigest));
assert.throws(()=>buildReadyDocument({...base,publicConfigs}),/Contrato de cliente/);

const id='15ff7db2-5441-48b3-8f95-9fb03b65bd36', other='25ff7db2-5441-48b3-8f95-9fb03b65bd36';
const pending=nextDocument(result,'invalidate',id,null,1);
assert.equal(pending.ready,false);
assert.equal(nextDocument(pending,'invalidate',id,null,2),null);
assert.throws(()=>nextDocument(pending,'invalidate',other,null,2),/outro corte/);
assert.throws(()=>nextDocument(pending,'ready',undefined,result,2),/pendente/);
const cancelled=nextDocument(pending,'cancel-cut',id,null,2);
assert.equal(cancelled.cutStatus,'cancelled');
assert.equal(cancelled.ready,false);
assert.equal(nextDocument(cancelled,'cancel-cut',id,null,3),null);
assert.throws(()=>nextDocument(pending,'cancel-cut',other,null,2),/UUID/);
const readyCut=nextDocument(pending,'ready',id,dual,2);
assert.throws(()=>nextDocument(readyCut,'cancel-cut',id,null,3),/pendente/);
assert.equal(nextDocument(readyCut,'close-cut',id,null,3).ready,false);
assert.equal(nextDocument(pending,'close-cut',id,null,3),null);

const {withReadinessCut}=require('../scripts/rollout-tournament-contingency-writers');
(async () => {
  const snapshot={};
  const calls=[];
  const record=name=>async()=>{calls.push(name)};
  const run={snapshot,persist:()=>{},close:async()=>{calls.push('close');throw Error('Firestore indisponível')},
    deploy:record('deploy'),promote:record('promote'),open:record('open'),
    confirmed:async()=>{calls.push('verify');throw Error('falha de verificação')},rollback:record('rollback')};
  await assert.rejects(withReadinessCut(run),/Firestore indisponível/);
  assert.deepEqual(calls,['deploy','promote','open','verify','close']);
  assert.equal(snapshot.closeRequired,true);
  calls.length=0;
  await withReadinessCut({...run,close:record('close'),confirmed:record('verify')});
  assert.deepEqual(calls,['close','deploy','promote','open','verify']);
  assert.equal(snapshot.closeRequired,false);
})().catch(error=>{console.error(error);process.exitCode=1;});
