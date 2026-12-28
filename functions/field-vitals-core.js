'use strict';
const crypto=require('node:crypto');
const ROUTES=['dashboard','tournaments','notifications','profile','explore','presence','casual','other'];
const WIDTHS=['small','medium','large'];
const BUCKETS={LCP:[1000,2500,4000,10000,60000],INP:[100,200,500,1000,60000],CLS:[0.05,0.1,0.25,1,10]};
function validate(data){
 if(!data || typeof data!=='object' || Array.isArray(data) || Object.keys(data).some(k=>!['route','width','metrics'].includes(k)))throw Error('Payload inválido');
 const {route,width,metrics}=data;
 if(!ROUTES.includes(route)||!WIDTHS.includes(width)||!Array.isArray(metrics)||metrics.length<1||metrics.length>3)throw Error('Dimensões inválidas');
 const seen=new Set();
 const values=metrics.map(m=>{
  if(!m||typeof m!=='object'||Object.keys(m).some(k=>!['name','value'].includes(k))||!Object.hasOwn(BUCKETS,m.name)||seen.has(m.name)||typeof m.value!=='number'||!Number.isFinite(m.value)||m.value<0||m.value>BUCKETS[m.name].at(-1))throw Error('Métrica inválida');
  seen.add(m.name);
  return {name:m.name,bucket:String(BUCKETS[m.name].findIndex(v=>m.value<=v))};
 });
 return {route,width,metrics:values};
}
function rateKey(secret,uid,day){return crypto.createHmac('sha256',secret).update(uid+'\0'+day).digest('hex')}
function utcDay(now){return new Date(now).toISOString().slice(0,10)}
function estimateP75(name,counts,min=20){
 if(!BUCKETS[name])throw Error('Métrica inválida');
 const buckets=BUCKETS[name], ns=buckets.map((_,i)=>Number(counts?.[String(i)]||0));
 if(ns.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('Contagem inválida');
 const total=ns.reduce((a,b)=>a+b,0);if(total<min)return {total,interval:null};
 let sum=0;for(let i=0;i<ns.length;i++){sum+=ns[i];if(sum>=Math.ceil(total*.75))return {total,interval:[i?buckets[i-1]:0,buckets[i]]}}
 return {total,interval:null};
}
class RateLimitError extends Error {}
async function recordBatch(db,fieldValue,timestamp,secret,uid,batch,now){
 const day=utcDay(now),key=rateKey(secret,uid,day),rate=db.collection('fieldVitalsLimits').doc(key);
 const shard=crypto.randomInt(16).toString(16);
 await db.runTransaction(async tx=>{
  const prior=await tx.get(rate),count=prior.exists?Number(prior.data().count||0):0;
  if(count>=5)throw new RateLimitError('Limite diário atingido');
  tx.set(rate,{count:count+1,expiresAt:timestamp.fromMillis(now+2*86400000)});
  for(const metric of batch.metrics){
   const id=[day,batch.route,batch.width,metric.name,shard].join('_');
   tx.set(db.collection('fieldVitalsHistograms').doc(id),{
    day,route:batch.route,width:batch.width,metric:metric.name,
    counts:{[metric.bucket]:fieldValue.increment(1)},total:fieldValue.increment(1),
    expiresAt:timestamp.fromMillis(now+90*86400000)
   },{merge:true});
  }
 });
}
module.exports={ROUTES,WIDTHS,BUCKETS,validate,rateKey,utcDay,estimateP75,recordBatch,RateLimitError,MAX_BATCHES:5};
