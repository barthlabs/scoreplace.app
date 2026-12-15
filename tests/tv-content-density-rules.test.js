'use strict';
const {rodarNoEmulador} = require('./emulador');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname,'..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sp-tv-density-rules-'));
const config = path.join(dir,'firebase.json');
const driver = path.join(dir,'driver.js');
const port = 8208;
fs.writeFileSync(config, JSON.stringify({firestore:{rules:path.join(root,'firestore.rules')},
  emulators:{firestore:{port},ui:{enabled:false},singleProjectMode:true}}));
fs.writeFileSync(driver, `
const project='demo-scoreplace-tv-density',base='http://127.0.0.1:${port}/v1/projects/'+project+'/databases/(default)/documents/';
const b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const token=uid=>b({alg:'none',typ:'JWT'})+'.'+b({iss:'https://securetoken.google.com/'+project,aud:project,sub:uid,user_id:uid,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,firebase:{identities:{},sign_in_provider:'google.com'}})+'.';
async function req(method,path,uid,body){const headers={'Content-Type':'application/json'};if(uid)headers.Authorization='Bearer '+(uid==='owner'?'owner':token(uid));const res=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined});return res.status;}
const str=x=>({stringValue:x});
(async()=>{
  for(const [id,flags] of [['pub',{isPublic:{booleanValue:true}}],['priv',{organizerOnly:{booleanValue:true}}]])
    await req('PATCH','tournaments/'+id,'owner',{fields:{creatorUid:str('organizer'),name:str(id),...flags}});
  const result={};
  result.absentPublic=await req('GET','tournaments/pub/tvPresentation/current',null);
  result.absentPrivate=await req('GET','tournaments/priv/tvPresentation/current',null);
  await req('PATCH','tournaments/pub/tvPresentation/current','owner',{fields:{courts:str('normal')}});
  await req('PATCH','tournaments/priv/tvPresentation/current','owner',{fields:{courts:str('normal')}});
  result.publicRead=await req('GET','tournaments/pub/tvPresentation/current',null);
  result.privateRead=await req('GET','tournaments/priv/tvPresentation/current',null);
  result.adminRead=await req('GET','tournaments/priv/tvPresentation/current','organizer');
  result.publicWrite=await req('PATCH','tournaments/pub/tvPresentation/current','organizer',{fields:{courts:str('large')}});
  result.list=await req('GET','tournaments/pub/tvPresentation',null);
  console.log('__JSON__'+JSON.stringify(result));
})().catch(error=>{console.error(error);process.exitCode=1});`);
try {
  const output = rodarNoEmulador(['emulators:exec','--only','firestore','--config',config,
    '--project','demo-scoreplace-tv-density','node '+JSON.stringify(driver)],
    {cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],
      env:{...process.env,PATH:'/opt/homebrew/opt/openjdk/bin:'+process.env.PATH}});
  const match = /__JSON__(\{.*\})/.exec(output);
  assert.ok(match,output.slice(-1000));
  const r = JSON.parse(match[1]);
  assert.equal(r.absentPublic,404);
  assert.equal(r.absentPrivate,403);
  assert.equal(r.publicRead,200);
  assert.equal(r.privateRead,403);
  assert.equal(r.adminRead,200);
  assert.equal(r.publicWrite,403);
  assert.equal(r.list,403);
  console.log('✓ densidade da TV: leitura pública, privacidade e escrita somente pela Function');
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
