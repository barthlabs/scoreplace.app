'use strict';
// Somente carregamento local. Bloqueia requisições externas e service workers.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const port = 18899;
const url = 'http://127.0.0.1:' + port;
const pause = ms => new Promise(r => setTimeout(r, ms));
function ready() {
  return new Promise(resolve => {
    const req = http.get(url + '/index.html', res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => req.destroy());
  });
}
(async () => {
  if (await ready()) throw Error('Porta ocupada; medição cancelada.');
  const server = spawn('python3', ['-m','http.server',String(port),'--bind','127.0.0.1'], {cwd:root, stdio:'ignore'});
  let browser;
  try {
    for (let i=0;i<30 && !(await ready());i++) await pause(200);
    if (!(await ready())) throw Error('Servidor local indisponível.');
    browser = await chromium.launch({headless:true,args:['--disable-background-networking']});
    const samples = [];
    for (const width of [390,1440]) {
      for (let i=0;i<5;i++) {
        const context = await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
        let blocked = 0, errors = 0;
        await context.route('**/*', route => {
          if (new URL(route.request().url()).origin === url) return route.continue();
          blocked++; return route.abort();
        });
        const page = await context.newPage();
        page.on('pageerror', () => errors++);
        await page.addInitScript(() => {
          window.__spVitals = {lcp:null,cls:0};
          try { new PerformanceObserver(list => { for (const e of list.getEntries()) window.__spVitals.lcp = e.startTime; }).observe({type:'largest-contentful-paint',buffered:true}); } catch {}
          try { new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__spVitals.cls += e.value; }).observe({type:'layout-shift',buffered:true}); } catch {}
        });
        let failure = null;
        try { await page.goto(url + '/index.html', {waitUntil:'load',timeout:30000}); await pause(1200); }
        catch (e) { failure = e.message; }
        const metrics = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const resources = performance.getEntriesByType('resource');
          return {loadMs:nav?.loadEventEnd ?? null, transferBytes:resources.reduce((s,r)=>s+r.transferSize,nav?.transferSize||0),
            lcpMs:window.__spVitals?.lcp ?? null, cls:window.__spVitals?.cls ?? null};
        }).catch(()=>({}));
        samples.push({width,run:i+1,...metrics,blocked,errors,failure});
        await context.close();
      }
    }
    process.stdout.write(JSON.stringify({scope:'Local, cache frio por contexto, rede externa bloqueada. Inicialização apenas; sem autenticação ou dados remotos.',samples},null,2)+'\n');
  } finally { if(browser) await browser.close(); server.kill(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
