const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
const http=require('node:http');
const root=path.resolve(__dirname,'../prototypes/scoreplace-2027');
const port=18901;
const server=http.createServer((req,res)=>{
 const file=({'/':'index.html','/style.css':'style.css','/app.js':'app.js'})[req.url];
 if(!file){res.writeHead(404);return res.end();}
 const fs=require('node:fs');
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');
 fs.createReadStream(path.join(root,file)).pipe(res);
});
(async()=>{
 await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.goto('http://127.0.0.1:'+port);
   assert.equal(await page.locator('main h1').innerText(),'Início');
   await page.getByRole('button',{name:'Ver torneios'}).click();
   assert.equal(await page.locator('main h1').innerText(),'Torneios');
   await page.getByRole('button',{name:'Abrir'}).first().click();
   assert.equal(await page.locator('main h1').innerText(),'Super 8');
   await page.getByRole('button',{name:'Voltar'}).click();
   assert.equal(await page.locator('main h1').innerText(),'Torneios');
   await page.getByRole('button',{name:'Notificações'}).click();
   await page.locator('#theme').selectOption('azul');
   assert.equal(await page.locator('body').getAttribute('data-theme'),'azul');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('Protótipo 2027: navegação, temas e largura OK');
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
