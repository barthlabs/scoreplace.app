'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const PROJECT='scoreplace-app';
const METRICS={read:'read_count',write:'write_count',delete:'delete_count'};
async function collect({fetchImpl,token,now=()=>new Date()}) {
  const end=now(), start=new Date(end.getTime()-86400000);
  const result={project:PROJECT,startUtc:start.toISOString(),endUtc:end.toISOString(),metrics:{}};
  for (const [name,metric] of Object.entries(METRICS)) {
    let sum=0, count=0, page='', failed=false;
    const seen=new Set();
    do {
      const query=new URLSearchParams({
        filter:'metric.type = "firestore.googleapis.com/document/'+metric+'"',
        'interval.startTime':result.startUtc,'interval.endTime':result.endUtc,
        'aggregation.alignmentPeriod':'86400s','aggregation.perSeriesAligner':'ALIGN_SUM',
        'aggregation.crossSeriesReducer':'REDUCE_SUM',view:'FULL'
      });
      if (page) query.set('pageToken',page);
      try {
        const response=await fetchImpl('https://monitoring.googleapis.com/v3/projects/'+PROJECT+'/timeSeries?'+query,
          {headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
        if (!response.ok) throw Error('http');
        const body=await response.json();
        for (const series of body.timeSeries || []) for (const point of series.points || []) {
          const v=point.value || {};
          const raw=v.int64Value ?? v.doubleValue;
          if (raw == null || raw === '' || !Number.isFinite(Number(raw))) throw Error('value');
          sum+=Number(raw);count++;
        }
        page=body.nextPageToken || '';
        if (page && seen.has(page)) throw Error('pagination');
        if (page) seen.add(page);
      } catch { failed=true; break; }
    } while (page);
    result.metrics[name]=failed ? {value:null,status:'erro'} :
      count ? {value:sum,status:'ok'} : {value:null,status:'indisponível'};
  }
  return result;
}
async function main() {
  const key=process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(os.homedir(),'.config/scoreplace/deploy-sa.json');
  let credentials;
  try { credentials=JSON.parse(fs.readFileSync(key,'utf8')); } catch { throw Error('credencial indisponível'); }
  if (credentials.type!=='service_account') throw Error('conta de serviço obrigatória');
  const {GoogleAuth}=require('google-auth-library');
  const auth=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/monitoring.read']});
  let token;
  try { token=(await (await auth.getClient()).getAccessToken()).token; } catch { throw Error('autenticação indisponível'); }
  if (!token) throw Error('autenticação indisponível');
  const result=await collect({fetchImpl:fetch,token});
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
  if (Object.values(result.metrics).some(m=>m.status==='erro')) process.exitCode=1;
}
if (require.main===module) main().catch(()=>{console.error('Coleta indisponível. Verifique a conta de serviço e a permissão de monitoramento.');process.exitCode=1;});
module.exports={collect};
