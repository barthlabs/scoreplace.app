#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { sourceDescriptor, sourceDigest } = require('./operation-source-digest');
const { candidateDecision, checkServed, servedRevisionName } = require('./check-served-operation-revision');
const gate = require('./check-tournament-contingency-writers');
const run = promisify(execFile);
const root = path.resolve(__dirname,'..');
const project = 'scoreplace-app';
const checkpoint = path.join(root,'.claude/tmp/quadra-regional-rollout.json');
const lock = path.join(os.tmpdir(),'scoreplace-quadra-promocao.lock');
const key = item => item.name + '/' + item.region;
const hex = value => /^[a-f0-9]{64}$/.test(value || '');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
function write(file,value) {
  fs.writeFileSync(file+'.next',JSON.stringify(value,null,2)+'\n',{mode:0o600});
  fs.renameSync(file+'.next',file);
}
const gcloud = async args => (await run('gcloud',[...args,'--project',project,'--quiet'],
  {cwd:root,maxBuffer:12*1024*1024})).stdout;
const describe = async item => JSON.parse(await gcloud(['run','services','describe',item.name,'--region',item.region,'--format=json']));
const revision = async (item,name) => JSON.parse(await gcloud(['run','revisions','describe',name,'--region',item.region,'--format=json']));
const environment = config => Object.fromEntries((config?.spec?.containers?.[0]?.env || [])
  .filter(field=>field.name.startsWith('SP_OPERATION_') || field.name==='SP_SOURCE_DIGEST')
  .map(field=>[field.name,field.value]));

function routes() {
  const active = [], unrouted = [];
  for (const service of gate.serviceInventory()) {
    const item = gate.candidate(service);
    if (!item) continue;
    const list = gate.withoutRoute(service,item) ? unrouted : active;
    list.push(item);
  }
  const expected = gate.expectedKeys();
  for (const item of active) expected.delete(key(item));
  assert.equal(expected.size,0,'Rotas esperadas ausentes: '+[...expected].join(', '));
  return {active,unrouted:unrouted.map(key).sort()};
}

function checkRoutes(snapshot) {
  const actual = routes();
  assert.deepEqual(actual.unrouted,snapshot.unrouted,'O conjunto de serviços sem rota mudou.');
  assert.deepEqual(actual.active.map(key).sort(),snapshot.items.map(key).sort(),'O inventário de escritores mudou.');
}

function compatibility(item,env,web) {
  const cfg = /-v2$/.test(item.name) ? web.v2.services[item.name] : web.v3.services[item.name];
  const source = cfg?.digest || env.SP_OPERATION_COMPAT_DIGEST || env.SP_SOURCE_DIGEST;
  assert(hex(source),'Identificador legado inválido: '+key(item));
  const central = cfg?.centralSourceDigest;
  if (central) assert(hex(central),'Identificador central legado inválido: '+key(item));
  return {source,...(central ? {central} : {})};
}

async function capture(commit) {
  const inventory = routes();
  const web = {v2:read(path.join(root,'operation-regions.json')),v3:read(path.join(root,'operation-regions-v3.json'))};
  const items=[];
  await batch(inventory.active,async item=>{
    const service = await describe(item);
    const original = servedRevisionName(service);
    const previous = await revision(item,original);
    const image = previous.spec?.containers?.[0]?.image;
    assert(image?.includes('@sha256:'),'Imagem anterior sem digest: '+key(item));
    assert.equal(service.status?.url,item.url,'URL mudou: '+key(item));
    const digest = sourceDigest(item.target,commit,sourceDescriptor(item.codebase,commit,true));
    items.push({...item,original,originalImage:image,compat:compatibility(item,environment(previous),web),digest});
  },6);
  return {schema:1,commit,unrouted:inventory.unrouted,items};
}

async function stage(item,snapshot,cache,image) {
  const found = await describe(item);
  const served = servedRevisionName(found);
  assert.equal(served,item.original,'Tráfego alterado antes do estágio: '+key(item));
  if (item.staged) {
    const current = await revision(item,item.staged.revision);
    return candidateDecision(found,current,{...item.staged,region:item.region,sourceDigest:item.digest,previousRevision:item.original,url:item.url}).image;
  }
  const env = ['SP_SOURCE_DIGEST='+item.digest,'SP_OPERATION_REGION='+item.region,'SP_OPERATION_COMPAT_DIGEST='+item.compat.source];
  if (item.compat.central) env.push('SP_OPERATION_COMPAT_CENTRAL_DIGEST='+item.compat.central);
  const args = ['run','deploy',item.name,'--region',item.region,'--no-traffic','--update-env-vars',env.join(',')];
  if (image) args.push('--image',image);
  else {
    const archive = path.join(cache,item.codebase+'.tar');
    if (!fs.existsSync(path.join(cache,item.codebase))) {
      execFileSync('git',['archive','--output='+archive,snapshot.commit,item.codebase],{cwd:root});
      execFileSync('tar',['-xf',archive,'-C',cache]);
    }
    const runtime = read(path.join(cache,item.codebase,'package.json')).engines.node;
    args.push('--source',path.join(cache,item.codebase),'--function',item.target,'--base-image','nodejs'+runtime,'--no-automatic-updates');
  }
  await gcloud(args);
  const updated = await describe(item);
  const candidate = await revision(item,updated.status.latestCreatedRevisionName);
  const decision = candidateDecision(updated,candidate,{previousRevision:item.original,region:item.region,
    sourceDigest:item.digest,url:item.url,image});
  const actual = environment(candidate);
  assert.equal(actual.SP_OPERATION_COMPAT_DIGEST,item.compat.source);
  assert.equal(actual.SP_OPERATION_COMPAT_CENTRAL_DIGEST,item.compat.central);
  item.staged={revision:decision.revision,image:decision.image};
  write(checkpoint,snapshot);
  console.log('✓ preparada '+key(item));
  return decision.image;
}

async function batch(list,fn,limit=4) {
  for (let i=0;i<list.length;i+=limit) {
    const results = await Promise.allSettled(list.slice(i,i+limit).map(fn));
    const errors = results.filter(result=>result.status==='rejected').map(result=>result.reason.message);
    if (errors.length) throw new Error(errors.join('\n'));
  }
}

async function transition(item,from,to) {
  const token = (await gcloud(['auth','print-access-token'])).trim();
  const endpoint = 'https://run.googleapis.com/v2/projects/'+project+'/locations/'+item.region+'/services/'+item.name;
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const service = await fetch(endpoint,{headers,signal:AbortSignal.timeout(15000)}).then(async response=>{
    assert(response.ok,'Falha ao ler tráfego de '+key(item));
    return response.json();
  });
  const traffic=service.trafficStatuses || [];
  assert(traffic.length===1 && traffic[0].percent===100 && !traffic[0].tag && !!service.etag,
    'Tráfego sem revisão inequívoca: '+key(item));
  const actual = traffic[0].revision?.split('/').pop();
  if (actual===to) return;
  assert.equal(actual,from,'Tráfego concorrente em '+key(item));
  const reply=await fetch(endpoint+'?updateMask=traffic',{method:'PATCH',headers,signal:AbortSignal.timeout(20000),
    body:JSON.stringify({name:service.name,etag:service.etag,
      traffic:[{type:'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION',revision:to,percent:100}]})});
  assert(reply.ok,'Promoção rejeitada em '+key(item)+', HTTP '+reply.status);
  const started=Date.now();
  while (Date.now()-started<90000) {
    const next=await describe(item);
    const current=next.status?.traffic;
    if (current?.length && servedRevisionName(next)===to) return;
    await new Promise(resolve=>setTimeout(resolve,1800));
  }
  throw new Error('Tráfego ainda sem confirmação: '+key(item));
}

async function verify(item) {
  const service = await describe(item);
  const rev = await revision(item,item.staged.revision);
  checkServed(service,rev,{...item,...item.staged,sourceDigest:item.digest});
  assert.equal(environment(rev).SP_OPERATION_COMPAT_DIGEST,item.compat.source,'Sonda legada mudou.');
  assert.equal(environment(rev).SP_OPERATION_COMPAT_CENTRAL_DIGEST,item.compat.central,'Sonda central legada mudou.');
  const response=await fetch(item.url,{method:'POST',headers:{'content-type':'application/json'},
    body:'{"data":{"probe":true}}',signal:AbortSignal.timeout(15000)});
  const body=await response.json();
  assert([401,403].includes(response.status) && /^unauthenticated$/i.test(body.error?.status || ''),'Sonda anônima inválida: '+key(item));
}

function publishRegionalManifests(snapshot) {
  for (const version of ['v2','v3']) {
    const file=path.join(root,'.claude/tmp/operation-regions-manifest-'+version+'.json');
    const matches = new Map(snapshot.items.map(item=>[key(item),item]));
    const rows = read(file).map(row=>{
      const item=matches.get(key(row));
      if (!item) return row;
      return {...row, ...item.staged, commit:snapshot.commit, sourceDigest:item.digest,
        compat:item.compat, env:{SP_SOURCE_DIGEST:item.digest,SP_OPERATION_REGION:item.region}};
    });
    write(file,rows);
  }
}

async function withReadinessCut({snapshot,persist,close,deploy,promote,open,confirmed,rollback}) {
  if (snapshot.closeRequired) {
    await close();
    snapshot.closeRequired = false;
    persist();
  }
  const started=Date.now();
  await deploy();
  await promote();
  assert(Date.now()-started < 15*60*1000,'Janela do encerramento em bloco excedida.');
  snapshot.closeRequired = true;
  persist();
  try {
    await open();
    await confirmed();
  } catch (error) {
    await close();
    snapshot.closeRequired = false;
    persist();
    await rollback();
    throw error;
  }
  snapshot.closeRequired = false;
  persist();
}

async function finishEndCourtCut(snapshot,group) {
  assert(process.env.GOOGLE_APPLICATION_CREDENTIALS,'Credencial oficial de publicação exigida.');
  snapshot.cutId ||= randomUUID();
  const persist=()=>write(checkpoint,snapshot);
  persist();
  const readiness = (...args)=>run(process.execPath,['scripts/end-court-readiness.js',...args],
    {cwd:root,timeout:5*60*1000});
  await withReadinessCut({
    snapshot,persist,close:()=>readiness('--close-cut',snapshot.cutId),
    async deploy() {
      const file=read(path.join(root,'.backend-requerido-end-court.json'));
      assert.equal(file.backendCommit,snapshot.commit,'Fonte central não corresponde ao corte.');
      const receipt=read(path.join(root,'.backend-publicado-autodraw-funcoes.json'));
      if (receipt.entries.endMatchOnCourt?.backendCommit===snapshot.commit) {
        await readiness('--invalidate',snapshot.cutId);
        return;
      }
      const {stdout,stderr}=await run('bash',['scripts/deploy-functions.sh','autodraw','--only','endMatchOnCourt'],
        {cwd:root,env:{...process.env,SP_END_COURT_CUT_ID:snapshot.cutId},timeout:12*60*1000,maxBuffer:8*1024*1024});
      process.stdout.write(stdout);
      process.stderr.write(stderr);
    },
    async promote() {
      await batch(group,async item=>{
        await transition(item,item.original,item.staged.revision);
        await verify(item);
      });
      publishRegionalManifests(snapshot);
    },
    open:()=>readiness('--ready','.backend-requerido-end-court.json',snapshot.cutId),
    rollback:()=>batch(group,item=>transition(item,item.staged.revision,item.original)),
    async confirmed() {
      await batch(group,verify);
      checkRoutes(snapshot);
    }
  });
}

async function main(mode) {
  assert(['--stage','--promote-other','--promote-end-court-cut','--verify'].includes(mode),'Modo regional inválido.');
  const {commit}=gate.currentSources();
  const snapshot=fs.existsSync(checkpoint) ? read(checkpoint) : await capture(commit);
  assert.equal(snapshot.commit,commit,'Retome no commit exato.');
  write(checkpoint,snapshot);
  checkRoutes(snapshot);
  if (mode==='--stage') {
    const cache=fs.mkdtempSync(path.join(os.tmpdir(),'quadra-cloud-source-'));
    try {
      const targets=[...new Set(snapshot.items.map(item=>item.target))];
      await batch(targets,async target=>{
        const items=snapshot.items.filter(item=>item.target===target);
        const first=items.find(item=>item.region==='us-east1' && item.name.includes('-v2'));
        assert(first,'Escritor de construção ausente: '+target);
        const image=await stage(first,snapshot,cache);
        await batch(items.filter(item=>item!==first),item=>stage(item,snapshot,cache,image),3);
      },2);
    } finally { fs.rmSync(cache,{recursive:true,force:true}); }
    return;
  }
  assert(snapshot.items.every(item=>item.staged),'As revisões ainda não estão todas preparadas.');
  if (mode==='--verify') {
    await batch(snapshot.items,verify);
    checkRoutes(snapshot);
    publishRegionalManifests(snapshot);
    return;
  }
  const group=snapshot.items.filter(item=>(item.target==='endMatchOnCourt') === (mode!=='--promote-other'));
  if (mode==='--promote-end-court-cut') {
    await finishEndCourtCut(snapshot,group);
    return;
  }
  assert(!snapshot.closeRequired,'Confirme o fechamento da readiness antes de alterar o tráfego.');
  const promoted=[];
  try {
    await batch(group,async item=>{
      promoted.push(item);
      await transition(item,item.original,item.staged.revision);
      await verify(item);
      console.log('✓ tráfego confirmado '+key(item));
    });
    checkRoutes(snapshot);
  } catch (error) {
    for (const item of promoted.reverse()) {
      await transition(item,item.staged.revision,item.original).catch(failure=>console.error(failure.message));
    }
    throw error;
  }
}

if (require.main===module) {
  let held=false;
  Promise.resolve().then(()=>{
    fs.mkdirSync(lock);
    held=true;
    fs.writeFileSync(path.join(lock,'pid'),String(process.pid));
    return main(process.argv[2]);
  }).catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>{
    if (held) fs.rmSync(lock,{recursive:true,force:true});
  });
}
module.exports={compatibility,withReadinessCut};
