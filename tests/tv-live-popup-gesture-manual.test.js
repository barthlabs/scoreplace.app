'use strict';
// Ensaio isolado em Chrome visível. Não integra npm test nem acessa scoreplace.app.
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');

(async () => {
  if (process.env.CI || process.platform === 'linux' && !process.env.DISPLAY) {
    console.log('↷ Chrome visível indisponível; teste físico omitido');
    return;
  }
  const browser = await chromium.launch({ channel:'chromium', headless:false });
  try {
    const context = await browser.newContext();
    const origin = 'https://tv.example.test';
    await context.route(origin + '/**', route => route.request().url().includes('/tv-live.html')
      ? route.fulfill({ path:'tv-live.html', contentType:'text/html' })
      : route.fulfill({ contentType:'text/html', body:'<button id="tv">NO AR</button>' }));
    const page = await context.newPage();
    await page.goto(origin);
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.setPermission', { permission:{name:'window-management'}, origin,
      browserContextId:targetInfo.browserContextId, setting:'granted' });
    await page.evaluate(() => {
      window.ScoreplaceMatchDay = { matchDay(){}, timestamp(){}, localDay(){}, eventZone(){} };
      window._currentBracketTournament = { id:'synthetic', name:'Torneio sintético' };
      window._findTournamentById = () => window._currentBracketTournament;
      window._collectAllMatches = () => [];
      window.showNotification = (title, message) => window.__notice = title + ': ' + message;
      document.getElementById('tv').onclick = () => window._tvLiveToggle();
    });
    await page.addScriptTag({ path:'js/views/tv-live.js' });
    const opening = page.waitForEvent('popup');
    await page.locator('#tv').click();
    const tv = await opening;
    await tv.getByRole('button',{name:/Tela principal/}).waitFor();
    assert.match(tv.url(), /\/tv-live\.html\?v=.*#/);
    await tv.getByRole('button',{name:/Tela principal/}).click();
    await tv.waitForFunction(() => !!document.fullscreenElement);
    await page.waitForFunction(() => typeof window._tvLiveRefresh === 'function');
    assert.equal(await tv.locator('#tv-monitor-picker').count(), 0);
    assert.match(await tv.locator('#tv-root').innerText(), /Torneio sintético/);
    assert.equal(await page.evaluate(() => window.__notice || ''), '');
    console.log('✓ Chrome visível: clique no popup abriu a página própria em tela cheia real');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
