'use strict';
// Renderização das views reais com identidade e dados sintéticos, sem Firebase.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const os=require('node:os');
const {measure,WARMUP,SAMPLES}=require('./scoreplace-2027-browser-measure.cjs');
const {window:W}=require('../tests/render-harness');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
vm.runInContext(read('js/views/dashboard.js'),W);
W.AppStore.currentUser={uid:'fixture-ana',displayName:'Ana Silva'};
W.AppStore.tournaments=[];
W.AppStore.getVisibleTournaments=()=>[];
W.AppStore.getMyOrganized=()=>[];
W.AppStore.getMyParticipations=()=>[];
const capture=route=>{
 W.location.hash=route;
 const container={innerHTML:''};
 W.renderDashboard(container);
 return container.innerHTML;
};
const views={inicio:capture('#dashboard'),torneios:capture('#meus-torneios')};
assert.match(views.inicio,/sp-home-hero/);
assert.match(views.torneios,/Criar novo torneio/);
const fixture={id:'fixture-t',name:'Super 8 de teste',sport:'Beach Tennis',status:'open',
 participants:[],creatorUid:'fixture-ana',isPublic:true};
W.AppStore.tournaments=[fixture];
W.AppStore.getVisibleTournaments=()=>[fixture];
W.AppStore.getMyOrganized=()=>[fixture];
W.AppStore.getMyParticipations=()=>[fixture];
W.AppStore.publicDiscovery=[fixture];
W._dashFilter='explorar';
views.torneiosComDados=capture('#meus-torneios');
assert.match(views.torneiosComDados,/Super 8 de teste/);

const list={innerHTML:''};
W.document.getElementById=id=>id==='notif-list'?list:null;
W.FirestoreDB={
 getNotifications:async()=>[{_id:'fixture-notif',type:'result',read:true,
  message:'Ana confirmou o resultado',createdAt:Date.now(),
  scoreboard:{p1:'Renata Esberard / Adriana Xu',p2:'Mariana Ciocci / Arnaldo Menezes',
    sets:[{p1:6,p2:4},{p1:4,p2:6},{p1:10,p2:8,superTiebreak:true}],winner:'p1'}}],
 getUnreadNotifications:async()=>[],getUnreadNotificationCount:async()=>0
};
W.ScoreplaceNotificationScore=require('../js/domain/notification-score.js');
vm.runInContext(read('js/views/notifications-view.js'),W);
(async()=>{
 W.renderNotifications({innerHTML:''});
 await new Promise(r=>setImmediate(r));
 views.notificacoes=list.innerHTML;
 assert.match(views.notificacoes,/sp-notif-score/);
 const axePath=require.resolve('../prototypes/scoreplace-2027/react-pilot/node_modules/axe-core/axe.min.js');
 const accessibility=process.argv.includes('--axe');
 const measurement=process.argv.includes('--measure');
 const css=['paleta','style','components','layout','bracket','phase-grid-editor','responsive','trophies'].map(n=>read('css/'+n+'.css')).join('\n');
 const catalog=process.argv.includes('--catalog');
 const catalogDir=path.join(root,'output/scoreplace-2027/catalogo');
 if(catalog) fs.mkdirSync(catalogDir,{recursive:true});
 const browser=await chromium.launch();
 try{
  const results=[];
  for(const width of [320,390,768,1440]){
   const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block'});
   const externalRequests=[];
   await ctx.route('**/*',r=>{
    if(/^https?:/i.test(r.request().url())) externalRequests.push(r.request().url());
    return r.abort();
   });
   for(const theme of ['default','light']) for(const [name,html] of Object.entries(views)){
    const page=await ctx.newPage();
    await page.setContent('<!doctype html><html lang="pt-BR"><head><title>ScorePlace — jornada de teste</title></head><body><main style="max-width:1100px;margin:auto;padding:12px">'+html+'</main></body></html>');
    if(theme==='light') await page.evaluate(()=>document.documentElement.dataset.theme='light');
    await page.addStyleTag({content:css});
    await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important}'});
    const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
      text:document.body.innerText.length,buttons:document.querySelectorAll('button,a[href]').length}));
    if(name==='inicio'){
     const expected=['Partida casual','Torneios','Presença'];
     for(const label of expected){
      await page.keyboard.press('Tab');
      const focused=await page.evaluate(()=>({text:document.activeElement.textContent.trim(),visible:document.activeElement.matches(':focus-visible')}));
      assert.equal(focused.text,label,'Ordem de teclado em Início');
      assert.ok(focused.visible,'Foco visível em Início');
     }
    }
    if(name==='torneios'){
     const create=page.locator('#btn-create-tournament-in-box');
     assert.equal(await create.getAttribute('type'),'button');
     assert.equal((await create.textContent()).trim(),'Criar novo torneio');
    }
    const timings=measurement ? await measure(page,html) : undefined;
    let violations;
    if(accessibility){
     await page.addScriptTag({path:axePath});
     violations=await page.evaluate(async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target),details:v.nodes.map(n=>n.failureSummary)})));
    }

    if(accessibility) assert.equal(violations.filter(v=>['serious','critical'].includes(v.impact)).length,0, name+' apresenta violações graves axe em '+width+' px / '+theme);
    results.push({view:name,theme,...metrics,...(measurement?{timings}:{}),...(accessibility?{violations}:{})});
    assert.ok(metrics.text>0,name+' sem conteúdo');
    assert.ok(metrics.scroll<=width+1,name+' transbordou em '+width);
    if(catalog && theme==='default' && (width===390 || width===1440)){
     await page.locator('main').screenshot({path:path.join(catalogDir,name+'-'+width+'.png'),animations:'disabled'});
    }
    await page.close();
   }
   assert.equal(externalRequests.length,0,'Tentativas de rede externa no ensaio');
   await ctx.close();
  }
  process.stdout.write(JSON.stringify({scope:'Views reais, dados sintéticos, sem sessão remota. CSS local.',
   ...(measurement?{measurement:{browser:browser.version(),os:os.platform(),warmup:WARMUP,samples:SAMPLES,
    percentile:'nearest-rank',deviceScaleFactor:1,reducedMotion:'reduce',externalRequests:0,
    limits:'Inserção de HTML pré-gerado e dois quadros; teclado sintético até dois quadros. Não mede INP de campo.'}}:{}),results},null,2)+'\n');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
