'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('@playwright/test');
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    await page.setContent('<div id="tv-layout-editor" style="display:flex;flex-wrap:wrap;gap:8px"><select data-tv-screen-list><option>Tela principal · padrão</option></select><select data-tv-phase><option>Classificatória Rei/Rainha</option></select><select data-tv-background-mode><option>Cores do torneio</option></select><select data-tv-template-list><option>Rei/Rainha · grupos</option></select></div>');
    await page.addStyleTag({path:path.join(__dirname,'../css/style.css')});
    for (const theme of ['dark','light']) {
      await page.evaluate(t => document.documentElement.setAttribute('data-theme',t),theme);
      const values = await page.locator('#tv-layout-editor select').evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node), box = node.getBoundingClientRect();
        return {font:parseFloat(style.fontSize),height:box.height,width:box.width,right:box.right,color:style.color,bg:style.backgroundColor};
      }));
      assert.equal(values.length,4);
      values.forEach(value => {
        assert.ok(value.font >= 16 && value.height >= 44,JSON.stringify(value));
        assert.ok(value.right <= 390,JSON.stringify(value));
        assert.notEqual(value.color,value.bg);
      });
    }
    console.log('✓ seletores da TV legíveis e contidos em 390 px nos dois temas');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
