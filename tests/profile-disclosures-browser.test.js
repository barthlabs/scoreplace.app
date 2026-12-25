'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const source = fs.readFileSync(require.resolve('../js/views/auth.js'),'utf8');
const start = source.indexOf('function _enableProfileDisclosures(form)');
const end = source.indexOf('window.setupProfileModal =',start);
assert.ok(start > 0 && end > start);
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:800}});
    await page.setContent('<form id="profile"><div class="pf-card"><div class="pf-card-h">Contato</div><div class="pf-card-bd"><input id="name"></div></div><div class="pf-card" data-profile-disclosure><div class="pf-card-h">Jogo</div><div class="pf-card-bd"><input id="skill" required></div></div></form>');
    await page.addScriptTag({content:source.slice(start,end)});
    await page.evaluate(() => {
      const input = document.getElementById('skill');
      input.addEventListener('input', () => { window.edited = true; });
      _enableProfileDisclosures(document.getElementById('profile'));
      _enableProfileDisclosures(document.getElementById('profile'));
    });
    const summary = page.locator('details summary');
    assert.equal(await summary.count(),1);
    assert.equal(await page.locator('#name').isVisible(),true);
    assert.equal(await page.locator('#skill').isVisible(),false);
    await summary.click();
    await page.locator('#skill').fill('A');
    await summary.click();
    await summary.click();
    assert.equal(await page.locator('#skill').inputValue(),'A');
    assert.equal(await page.evaluate(()=>window.edited),true);
    await page.locator('#skill').fill('');
    await summary.click();
    await page.evaluate(()=>document.getElementById('profile').reportValidity());
    assert.equal(await page.locator('#skill').isVisible(),true);
    console.log('✓ perfil: expansão, edição e validação preservadas');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
