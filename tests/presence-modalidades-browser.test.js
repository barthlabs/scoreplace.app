'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
(async()=>{
  const browser=await chromium.launch();
  try {
    for(const theme of ['dark','light']) for(const width of [320,390,1440]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      await page.setContent('<!doctype html><html data-theme="'+theme+'"><body><main id="view"></main></body></html>');
      for(const file of ['css/style.css','css/components.css']) await page.addStyleTag({path:path.join(root,file)});
      await page.evaluate(()=>{
        window.AppStore={currentUser:{uid:'fixture',preferredSports:'Beach Tennis'},tournaments:[]};
        window.PresenceDB={normalizeSport:s=>s,dayKey:()=> '2026-12-26'};
      });
      await page.addScriptTag({path:path.join(root,'js/views/presence.js')});
      await page.evaluate(()=>window.renderPresence(document.getElementById('view')));
      const details=page.locator('.sp-presence-sports');
      assert.equal(await details.evaluate(e=>e.open),true);
      await details.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await details.evaluate(e=>e.open),false);
      await page.keyboard.press('Enter');
      const beach=details.locator('[data-sport="Beach Tennis"]');
      await beach.focus();
      await page.keyboard.press('Space');
      assert.equal(await beach.getAttribute('aria-pressed'),'true','última modalidade permanece');
      assert.equal(await beach.evaluate(e=>document.activeElement===e),true,'foco preservado');
      const tennis=details.locator('[data-sport="Tênis"]');
      await tennis.focus();
      await page.keyboard.press('Space');
      assert.equal(await tennis.getAttribute('aria-pressed'),'true');
      assert.equal(await details.evaluate(e=>e.open),true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.close();
    }
    console.log('✓ modalidades de presença: teclado, foco, seleção e largura');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
