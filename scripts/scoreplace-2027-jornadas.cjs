'use strict';
// Renderização das views reais com identidade e dados sintéticos, sem Firebase.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const os=require('node:os');
const {measure,WARMUP,SAMPLES}=require('./scoreplace-2027-browser-measure.cjs');
const {buildViews}=require('./scoreplace-2027-fixtures.cjs');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
(async()=>{
 const views=await buildViews();
 const accessibility=process.argv.includes('--axe');
 let axePath;
 if(accessibility){
  try{
   axePath=require.resolve('axe-core/axe.min.js',{paths:[root,path.join(root,'prototypes/scoreplace-2027/react-pilot')]});
  }catch(error){
   if(error.code!=='MODULE_NOT_FOUND') throw error;
   throw new Error('axe-core ausente. Execute npm ci --prefix prototypes/scoreplace-2027/react-pilot',{cause:error});
  }
 }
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
   for(const [name,html] of Object.entries(views)){
    const page=await ctx.newPage();
    await page.setContent('<!doctype html><html lang="pt-BR"><head><title>ScorePlace — jornada de teste</title></head><body class="sp-ds-navigation"><main style="max-width:1100px;margin:auto;padding:12px">'+html+'</main></body></html>');
    await page.addStyleTag({content:css});
    await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important}'});
    const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
      text:document.body.innerText.length,buttons:document.querySelectorAll('button,a[href]').length}));
    if(name==='inicio'){
     const expected=['Partida casual','Torneios','Presença','Fale com o desenvolvedor','Apoie','Convidar','Ler QR Code'];
     for(const label of expected){
      await page.keyboard.press('Tab');
      const focused=await page.evaluate(()=>{
       const el=document.activeElement,labelId=el.getAttribute('aria-labelledby');
       const text=el.getAttribute('aria-label') || (labelId && document.getElementById(labelId)?.textContent) || el.textContent;
       return {text:text.trim(),visible:el.matches(':focus-visible')};
      });
      assert.equal(focused.text,label,'Ordem de teclado em Início');
      assert.ok(focused.visible,'Foco visível em Início');
     }
    }
    if(name.startsWith('torneios')){
     const create=page.locator('#btn-create-tournament-in-box');
     assert.equal(await create.getAttribute('type'),'button');
     assert.equal((await create.textContent()).trim(),'Criar novo torneio');
     const visibleText=await page.locator('body').innerText();
     assert.doesNotMatch(visibleText,/\bundefined\b/,name+' exibe undefined em '+width+' px');
    }
    const timings=measurement ? await measure(page,html) : undefined;
    let violations;
    if(accessibility){
     await page.addScriptTag({path:axePath});
     const audit=await page.evaluate(async()=> {
      const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
       rules:{'label-content-name-mismatch':{enabled:true}}});
      const labelRules={runOnly:{type:'rule',values:['label-content-name-mismatch']}};
      const labelAudit=await axe.run(document,labelRules);
      const sentinel=document.createElement('button');
      sentinel.textContent='Texto visível para o controle de auditoria';
      sentinel.setAttribute('aria-label','Nome divergente');
      document.body.appendChild(sentinel);
      const negativeControl=await axe.run(sentinel,labelRules);
      sentinel.remove();
      const findings=[...result.violations,...labelAudit.violations.filter(rule=>!result.violations.some(other=>other.id===rule.id))];
      return {violations:findings.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target),details:v.nodes.map(n=>n.failureSummary)})),
       includesLabelCheck:negativeControl.violations.some(rule=>rule.id==='label-content-name-mismatch')};
     });
     violations=audit.violations;
     assert.ok(audit.includesLabelCheck,'Controle negativo confirma que o axe executou a regra de nome acessível');
    }

    if(accessibility){
     const serious=violations.filter(v=>['serious','critical'].includes(v.impact));
     assert.deepEqual(serious,[],name+' apresenta violações graves axe na aparência azul em '+width+' px');
    }
    results.push({view:name,theme:'default',...metrics,...(measurement?{timings}:{}),...(accessibility?{violations}:{})});
    assert.ok(metrics.text>0,name+' sem conteúdo');
    assert.ok(metrics.scroll<=width+1,name+' transbordou em '+width);
    if(catalog && (width===390 || width===1440)){
     await page.locator('main').screenshot({path:path.join(catalogDir,name+'-'+width+'.png'),animations:'disabled'});
    }
    await page.close();
   }
   assert.equal(externalRequests.length,0,'Tentativas de rede externa no ensaio');
   await ctx.close();
  }
  process.stdout.write(JSON.stringify({scope:'HTML inicial das views reais, dados sintéticos, sem sessão remota. CSS local. Casual e Presença em carregamento.',
   ...(measurement?{measurement:{browser:browser.version(),os:os.platform(),warmup:WARMUP,samples:SAMPLES,
    percentile:'nearest-rank',deviceScaleFactor:1,reducedMotion:'reduce',externalRequests:0,
    limits:'Inserção de HTML pré-gerado e dois quadros; teclado sintético até dois quadros. Não mede INP de campo.'}}:{}),results},null,2)+'\n');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
