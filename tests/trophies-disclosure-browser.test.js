'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of ['dark','light']) for (const width of [320,390,1440]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      await page.setContent('<!doctype html><html data-theme="' + theme + '"><body><main id="view"></main></body></html>');
      for (const css of ['css/style.css','css/components.css','css/trophies.css'])
        await page.addStyleTag({path:path.join(root,css)});
      await page.evaluate(() => {
        window._log=()=>{}; window._spCor=c=>c; window._renderBackHeader=()=>'';
        window._t=()=> 'conquistados';
        window.AppStore={currentUser:{uid:'fixture'}};
        window.TROPHY_CATALOG_BY_CATEGORY={
          perfil:[{id:'a',title:'A',desc:'A'},{id:'b',title:'B',hidden:true}],
          casual:[{id:'c',title:'C',hidden:true}]
        };
        window._loadUserTrophies=async()=>({trophies:{a:{tier:'bronze'}}});
      });
      await page.addScriptTag({path:path.join(root,'js/views/trophies-view.js')});
      await page.evaluate(()=>window.renderTrophiesPage(document.getElementById('view')));
      const details=page.locator('[data-trophy-category]');
      await details.first().waitFor();
      assert.equal(await details.count(),1);
      assert.match(await details.first().locator('summary').innerText(),/1\/1 conquistados/);
      assert.equal(await details.first().evaluate(e=>e.open),false);
      const summary=details.first().locator('summary');
      assert((await summary.boundingBox()).height>=44);
      await summary.focus();
      await page.keyboard.press('Enter');
      assert.equal(await details.first().evaluate(e=>e.open),true);
      await page.evaluate(()=>window.renderTrophiesPage(document.getElementById('view')));
      await details.first().waitFor();
      assert.equal(await details.first().evaluate(e=>e.open),true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.close();
    }
    console.log('✓ troféus: categorias, privacidade, teclado e largura');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
