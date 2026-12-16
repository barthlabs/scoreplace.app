'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ channel:'chromium' });
  const origin = 'https://tv.example.test';
  async function setup(context) {
    await context.route(origin + '/**', route => route.request().url().includes('/tv-live.html')
      ? route.fulfill({ path:'tv-live.html', contentType:'text/html' })
      : route.fulfill({ contentType:'text/html', body:'<button id="tv">No ar</button><button id="full">Tela cheia controle</button>' }));
    const page = await context.newPage();
    page.__errors = [];
    page.on('pageerror', error => page.__errors.push(error.message));
    await page.goto(origin);
    await page.evaluate(() => {
      window.ScoreplaceMatchDay = { matchDay(){}, timestamp(){}, localDay(){}, eventZone(){} };
      window._currentBracketTournament = { id:'synthetic', name:'Torneio sintético' };
      window._findTournamentById = () => window._currentBracketTournament;
      window._collectAllMatches = () => [];
      window.showToast = message => window.__tvLastToast = message;
      document.querySelector('#tv').onclick = () => window._tvLiveToggle();
      document.querySelector('#full').onclick = () => document.documentElement.requestFullscreen();
      const realOpen = window.open.bind(window);
      window.open = (...args) => { window.__tvOpenFeatures = args[2]; return realOpen(...args); };
    });
    await page.addScriptTag({ path:'js/views/tv-live.js' });
    return page;
  }
  try {
    const context = await browser.newContext({ viewport:null });
    const page = await setup(context);
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await cdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'HDMI virtual' });
    await cdp.send('Browser.setPermission', { permission:{ name:'window-management' }, origin,
      browserContextId:targetInfo.browserContextId, setting:'granted' });
    await page.locator('#full').click();
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true);
    await page.locator('#tv').click();
    await page.getByRole('button', { name:/HDMI virtual/ }).waitFor({ timeout:3000 });
    assert.equal(await page.locator('#tv-monitor-picker').count(), 1, 'seletor no controle');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true, 'seletor preserva tela cheia');
    assert.equal(await page.getByRole('button', { name:/Tela principal/ }).isDisabled(), true);
    assert.equal(await page.evaluate(() => window.__tvOpenFeatures), undefined, 'NO AR não abre janela sobre o controle');
    const opening = page.waitForEvent('popup');
    await page.getByRole('button', { name:/HDMI virtual/ }).click();
    const tv = await opening;
    assert.match(await page.evaluate(() => window.__tvOpenFeatures), /popup,fullscreen,left=1600,top=0,width=1280,height=720/);
    assert.match(tv.url(), /\/tv-live\.html\?v=/);
    assert.equal(await tv.locator('#tv-monitor-picker').count(), 0, 'TV não contém seletor nem botão de tela cheia');
    assert.deepEqual(await tv.evaluate(() => [screenX, screenY, outerWidth, outerHeight]), [1600, 0, 1280, 720]);
    assert.equal(await tv.locator('#tv-fullscreen-action').count(), 0);
    assert.equal(await tv.evaluate(() => innerHeight < screen.height - 24), true,
      'Chromium headless ignora fullscreen e conserva barra de 67 px');
    await page.getByText(/não abriu a TV em tela cheia/).waitFor({ timeout:8000 });
    assert.equal(tv.isClosed(), true, 'falha fecha a TV parcial');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true, 'controle permanece em tela cheia');
    await page.getByRole('button', { name:'Cancelar' }).click();
    assert.deepEqual(page.__errors, [], 'falha de fullscreen não gera exceção no controle');
    await context.close();

    const denied = await browser.newContext({ viewport:null });
    const deniedPage = await setup(denied);
    const deniedCdp = await denied.newCDPSession(deniedPage);
    const deniedTarget = await deniedCdp.send('Target.getTargetInfo');
    await deniedCdp.send('Browser.setPermission', { permission:{ name:'window-management' }, origin,
      browserContextId:deniedTarget.targetInfo.browserContextId, setting:'denied' });
    await deniedPage.locator('#tv').click();
    await deniedPage.getByText(/negou a detecção/).waitFor();
    assert.equal(await deniedPage.evaluate(() => window.__tvOpenFeatures), undefined, 'sem permissão não abre TV');
    assert.deepEqual(deniedPage.__errors, []);
    await denied.close();
    console.log('✓ seletor no controle; popup direto na tela escolhida; fullscreen ignorado e permissão negada falham com segurança');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
