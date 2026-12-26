'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const venues = read('js/views/venues.js');
const analytics = read('js/views/tournaments-analytics.js');
const css = read('css/components.css');
assert.match(venues, /'<details class="sp-disclosure sp-venue-options">' \+\s*'<summary>' \+\s*'<span>📜 Histórico de atualizações/);
assert.equal((analytics.match(/<details class="sp-disclosure" style="margin-top:10px;"><summary><span>📋 Torneios Disputados/g)||[]).length, 5);
assert.match(analytics, /<details class="sp-disclosure" data-log-lazy="1">/);
assert.match(analytics, /querySelector\('\[data-log-lazy\]'\)/);
assert.match(analytics, /_det\.addEventListener\('toggle'/);
assert.match(analytics, /if \(!_det\.open \|\| _corpo\.firstChild\) return/);
assert.match(analytics, /<details style="margin-top:8px;"><summary style="cursor:pointer;font-size:0.75rem/);
assert.match(css, /\.sp-disclosure > summary:focus-visible/);
assert.match(css, /\.sp-disclosure\[open\] > summary::after/);
console.log('✓ históricos: componente compartilhado e montagem sob demanda preservados');

if (process.env.SP_DISCLOSURE_BROWSER === '1') (async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({headless:true});
  try {
    const palettes = read('css/paleta.css') + '\n' + read('css/style.css') + '\n' + css;
    const summaries = [...analytics.matchAll(/('<details class="sp-disclosure" style="margin-top:10px;"><summary><span>📋 Torneios Disputados \(' \+ (?:stats|s)\.tournamentsPlayed \+ '\)<\/span><\/summary>)/g)]
      .map(m => Function('stats','s','return '+m[1]+"'")({tournamentsPlayed:123},{tournamentsPlayed:123}));
    assert.equal(summaries.length, 5);
    for (const width of [390,1440]) for (const theme of ['dark','light']) {
      const page = await browser.newPage({viewport:{width,height:850}});
      await page.setContent('<html data-theme="'+theme+'"><head><style>'+palettes+'</style></head><body>'+
        '<details class="sp-disclosure sp-venue-options"><summary><span>📜 Histórico de atualizações</span></summary><p>Atualizado por uma pessoa com nome muito comprido</p></details>'+
        summaries.map(s=>s+'<div>Conteúdo</div></details>').join('')+'</body></html>');
      const contrast = await page.evaluate(() => {
        const root=getComputedStyle(document.documentElement);
        const color=getComputedStyle(document.querySelector('summary')).color;
        const canvas=document.createElement('canvas').getContext('2d');
        const rgb=c=>{canvas.fillStyle=c;return canvas.fillStyle.match(/[\da-f]{2}/gi).slice(-3).map(x=>parseInt(x,16)/255)};
        const lum=c=>rgb(c).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
        return ['--bg-dark','--bg-darker'].map(k=>{const a=[lum(color),lum(root.getPropertyValue(k).trim())].sort((x,y)=>y-x);return (a[0]+.05)/(a[1]+.05)});
      });
      for (const ratio of contrast) assert.ok(ratio>=4.5, theme+' contraste '+ratio);
      const items=page.locator('details');
      assert.equal(await items.count(),6);
      for (let i=0;i<6;i++) {
        const summary=items.nth(i).locator('summary');
        await summary.focus();
        await page.keyboard.press('Enter');
        assert.equal(await items.nth(i).evaluate(el=>el.open),true);
        await page.keyboard.press('Space');
        assert.equal(await items.nth(i).evaluate(el=>el.open),false);
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.close();
    }
    console.log('✓ históricos: teclado e largura em Chromium');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
