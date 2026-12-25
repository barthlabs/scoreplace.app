'use strict';
const assert=require('node:assert/strict');
const {collect}=require('../scripts/scoreplace-2027-monitoramento.cjs');
(async()=>{
 const calls=[];
 const fetchImpl=async url=>{
  const u=new URL(url);calls.push(u);
  if (u.searchParams.get('filter').includes('write_count')) return {ok:true,json:async()=>({})};
  if (u.searchParams.get('filter').includes('delete_count')) return {ok:false,json:async()=>({error:'Bearer secret user@example.com'})};
  const next=u.searchParams.has('pageToken');
  return {ok:true,json:async()=>({timeSeries:[{points:[{value:{int64Value:next?'0':'12'}}]}],...(next?{}:{nextPageToken:'page2'})})};
 };
 const result=await collect({fetchImpl,token:'secret',now:()=>new Date('2026-12-25T12:00:00Z')});
 assert.equal(result.startUtc,'2026-12-24T12:00:00.000Z');
 assert.deepEqual(result.metrics.read,{value:12,status:'ok'});
 assert.deepEqual(result.metrics.write,{value:null,status:'indisponível'});
 assert.deepEqual(result.metrics.delete,{value:null,status:'erro'});
 assert.equal(calls.length,4);
 const zero=await collect({token:'secret',fetchImpl:async()=>({ok:true,json:async()=>({timeSeries:[{points:[{value:{doubleValue:0}}]}]})})});
 assert.deepEqual(zero.metrics.read,{value:0,status:'ok'});
 const loop=await collect({token:'secret',fetchImpl:async()=>({ok:true,json:async()=>({nextPageToken:'repetido'})})});
 assert.equal(loop.metrics.read.status,'erro');
 const invalid=await collect({token:'secret',fetchImpl:async()=>({ok:true,json:async()=>({timeSeries:[{points:[{value:{int64Value:'inválido'}}]}]})})});
 assert.equal(invalid.metrics.read.status,'erro');
 assert.doesNotMatch(JSON.stringify([result,loop,invalid]),/token|Bearer|secret|@/i);
 console.log('✓ agregação, paginação, ausência, zero e erro sanitizado');
})().catch(e=>{console.error(e);process.exitCode=1;});
