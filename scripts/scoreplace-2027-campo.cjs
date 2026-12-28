'use strict';
// Leitura administrativa explícita. Nunca imprime identificadores ou documentos brutos.
const path=require('node:path');
const {createRequire}=require('node:module');
const {estimateP75,BUCKETS}=require('../functions/field-vitals-core');
async function main(){
 const [project,day]=process.argv.slice(2);
 if(!project||!/^\d{4}-\d{2}-\d{2}$/.test(day||'')||new Date(day).toString()==='Invalid Date')
  throw Error('Uso: node scripts/scoreplace-2027-campo.cjs PROJETO AAAA-MM-DD');
 const req=createRequire(path.resolve(__dirname,'../functions/index.js'));
 const admin=req('firebase-admin'),app=admin.initializeApp({projectId:project});
 try{
  const snap=await app.firestore().collection('fieldVitalsHistograms').where('day','==',day).limit(1201).get();
  if(snap.size>1200)throw Error('Limite de leitura excedido');
  const groups=new Map();
  for(const doc of snap.docs){
   const {route,width,metric,counts}=doc.data();
   if(!Object.hasOwn(BUCKETS,metric))continue;
   const key=[route,width,metric].join('|');
   if(!groups.has(key))groups.set(key,{route,width,metric,counts:{}});
   const g=groups.get(key);
   for(const [k,v] of Object.entries(counts||{}))g.counts[k]=(g.counts[k]||0)+v;
  }
  const result=[...groups.values()].map(({route,width,metric,counts})=>({route,width,metric,...estimateP75(metric,counts)}));
  console.log(JSON.stringify({day,minimum:20,method:'Intervalo do bucket que contém o p75; amostra de adesão',result},null,2));
 }finally{await app.delete()}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
