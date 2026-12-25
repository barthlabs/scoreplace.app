const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const http=require('node:http');
const fs=require('node:fs');
const root=path.resolve(__dirname,'../prototypes/scoreplace-2027');
let axe;
try { axe=require.resolve('axe-core',{paths:[process.cwd(),path.join(root,'react-pilot')]}); }
catch { throw new Error('axe-core ausente. Execute npm ci --prefix prototypes/scoreplace-2027/react-pilot'); }
const server=http.createServer((req,res)=>{
 const file=({'/':'index.html','/style.css':'style.css','/app.js':'app.js'})[new URL(req.url,'http://localhost').pathname];
 if(!file){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
 fs.createReadStream(path.join(root,file)).pipe(res);
});
function lum(hex){assert.match(hex,/^[0-9a-f]{6}$/i,'Esperada cor hexadecimal de seis dígitos');const rgb=hex.match(/\w\w/g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]}
function contrast(a,b){const x=[lum(a),lum(b)].sort((a,b)=>b-a);return (x[0]+.05)/(x[1]+.05)}
(async()=>{
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true});

  for(const width of [390,1440]) for(const theme of ['azul','claro']) for(const state of ['normal','vazio','carregando','erro']){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.goto(url+'/?estado='+state);
   await page.locator('#theme').selectOption(theme);
   const colors=await page.evaluate(()=>['--text','--muted','--surface','--bg','--focus','--on','--action'].map(k=>getComputedStyle(document.body).getPropertyValue(k).trim().slice(1)));
   const [text,muted,surface,bg,focus,on,action]=colors;
   for(const color of [text,muted]) for(const background of [surface,bg]) assert.ok(contrast(color,background)>=4.5);
   assert.ok(contrast(focus,surface)>=3);
   assert.ok(contrast(on,action)>=4.5);
   if(theme==='claro') for(const color of [text,muted]) assert.ok(contrast(color,'eee9f7')>=4.5);
   async function check(){
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.addScriptTag({path:axe});
    const result=await page.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
    assert.deepEqual(result.violations.map(v=>v.id),[]);
    // As superfícies deste protótipo são sólidas. Contraste incompleto exige revisão.
    assert.deepEqual(result.incomplete.filter(v=>v.id==='color-contrast').map(v=>v.id),[]);
   }
   assert.deepEqual(await page.locator('nav button').allTextContents(),['Início','Torneios','Notificações']);
   assert.equal(await page.locator('.backbar').isVisible(),state!=='normal');
   assert.equal(await page.locator('main').getAttribute('aria-busy'),String(state==='carregando'));
   if(state==='normal'){
    assert.equal(await page.locator('.hero section').count(),3);
    await check();
    await page.getByRole('button',{name:'Ver torneios'}).click();
   }else{
    assert.ok((await page.getByRole('status').innerText()).length>0);
    await check();
    await page.getByRole('button',{name:'Início'}).click();
    assert.equal(await page.locator('.hero section').count(),3);
    await page.getByRole('button',{name:'Ver torneios'}).click();
   }
   assert.equal(await page.getByRole('button',{name:'Voltar'}).isVisible(),true);
   await check();
   await page.getByRole('button',{name:'Criar novo torneio'}).click();
   await page.getByRole('button',{name:'Eliminatória · 16'}).click();
   assert.equal(await page.locator('[name=count]').inputValue(),'16');
   assert.equal(await page.locator('[name=category]').getAttribute('required'),null);
   await check();
   await page.locator('[name=name]').fill('Copa de teste');
   await page.locator('[name=name]').press('Escape');
   assert.equal(await page.locator('main h1').innerText(),'Criar novo torneio');
   await page.getByRole('button',{name:'Salvar prévia'}).click();
   assert.ok((await page.getByRole('status').innerText()).length>0);
   await check();
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('main h1').innerText(),'Criar novo torneio');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('main h1').innerText(),'Torneios');
   await page.getByRole('button',{name:'Abrir'}).first().click();
   await page.getByText('Últimos resultados').click();
   await check();
   await page.getByRole('button',{name:'Voltar'}).click();
   if(state!=='normal'){
    await page.goto(url+'/?estado='+state+'&pagina=notificacoes');
    await page.locator('#theme').selectOption(theme);
    assert.ok((await page.getByRole('status').innerText()).length>0);
    await check();
   }else{
    await page.getByRole('button',{name:'Notificações'}).click();
    await check();
   }
   await page.getByRole('button',{name:'Início'}).click();
   await page.locator('#theme').focus();
   await page.keyboard.press('Tab');
   assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Criar partida');
   assert.equal(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'solid');
   await page.close();
  }
  console.log('Protótipos: dois temas, quatro estados, duas larguras, navegação e axe OK');
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
