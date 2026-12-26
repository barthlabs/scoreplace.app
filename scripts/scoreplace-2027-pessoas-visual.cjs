'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
process.chdir(path.resolve(__dirname, '..'));
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SP_CHROMIUM_EXECUTABLE || undefined });
  try {
    const css = ['css/style.css', 'css/components.css'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
    const view = fs.readFileSync('js/views/todas-pessoas.js', 'utf8');
    for (const theme of ['dark', 'light']) for (const width of [320, 390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      try {
        await page.setContent('<html data-theme="' + theme + '"><style>' + css + '</style><body><main id="app"></main></body></html>');
        await page.evaluate(() => {
          window.location.hash = 'todas-pessoas';
          window.AppStore = { currentUser: { uid: 'me', preferredLocations: [{ name: 'Clube' }] } };
          window.FirestoreDB = { listInvitableUsers: async () => [
            { uid: 'a', displayName: 'Ana', preferredLocations: [{ name: 'Clube' }] },
            { uid: 'b', displayName: 'Bia' }
          ] };
          window._filterBarState = { todasPessoas: {} };
          window._gridPessoas = 'display:grid;grid-template-columns:1fr;';
          window._explorePersonCard = u => '<article>' + u.displayName + '</article>';
        });
        await page.addScriptTag({ content: view });
        await page.evaluate(() => window.renderAllPeoplePage(document.querySelector('#app')));
        const summary = page.locator('details.sp-disclosure > summary');
        await summary.waitFor();
        assert.equal(await page.locator('details.sp-disclosure').evaluate(d => d.open), false);
        await summary.focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('details.sp-disclosure').evaluate(d => d.open), true);
        await page.evaluate(() => window._todasPessoasAplicarFiltro());
        assert.equal(await page.locator('details.sp-disclosure').evaluate(d => d.open), true);
        await page.keyboard.press('Tab');
        const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }));
        assert(dimensions.scroll <= dimensions.width, JSON.stringify({ theme, width, dimensions }));
        console.log(JSON.stringify({ theme, width, ...dimensions }));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
