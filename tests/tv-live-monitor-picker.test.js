'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ channel:'chromium' });
  const origin = 'https://tv.example.test';
  async function setup(context, fakeFullscreen = false) {
    await context.route(origin + '/**', route => route.request().url().includes('/tv-live.html')
      ? route.fulfill({ body: fakeFullscreen
        ? fs.readFileSync('tv-live.html', 'utf8').replace('</head>', `<script>
          Object.defineProperty(document, 'fullscreenElement', { configurable:true, get(){ return window.__tvFullscreen || null; } });
          document.documentElement.requestFullscreen = function(options) {
            window.__tvRequestedScreen = options && options.screen && options.screen.label;
            window.__tvFullscreen = document.documentElement;
            return Promise.resolve();
          };
        </script></head>`)
        : fs.readFileSync('tv-live.html', 'utf8'), contentType:'text/html' })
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
      window.showNotification = (title, message) => window.__tvNotification = title + ': ' + message;
      document.querySelector('#tv').onclick = () => window._tvLiveToggle();
      document.querySelector('#full').onclick = () => document.documentElement.requestFullscreen();
      const realOpen = window.open.bind(window);
      window.open = (...args) => {
        window.__tvOpenFeatures = args[2];
        const opened = realOpen(...args);
        if (window.__dropControlFullscreenOnOpen) document.exitFullscreen();
        return opened;
      };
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
    await page.waitForFunction(() => /bloqueou a tela cheia automática/.test(window.__tvNotification || ''), null, { timeout:8000 });
    assert.equal(tv.isClosed(), false, 'bloqueio de fullscreen não fecha a transmissão');
    assert.equal(await tv.title(), 'TV · Torneio sintético');
    assert.equal(await tv.locator('#tv-root').count(), 1);
    assert.match(await tv.locator('#tv-root').innerHTML(), /Torneio sintético/, 'a TV identifica o torneio enquanto carrega');
    assert.equal(await page.locator('#tv-monitor-picker').count(), 0, 'seletor sai após iniciar TV');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true, 'controle permanece em tela cheia');
    assert.deepEqual(page.__errors, [], 'falha de fullscreen não gera exceção no controle');
    await context.close();

    const granted = await browser.newContext({ viewport:null });
    const grantedPage = await setup(granted, true);
    const grantedCdp = await granted.newCDPSession(grantedPage);
    const { targetInfo: grantedTarget } = await grantedCdp.send('Target.getTargetInfo');
    await grantedCdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'HDMI virtual' });
    await grantedCdp.send('Browser.setPermission', { permission:{ name:'window-management' }, origin,
      browserContextId:grantedTarget.browserContextId, setting:'granted' });
    await grantedPage.locator('#full').click();
    await grantedPage.locator('#tv').click();
    await grantedPage.getByRole('button', { name:/HDMI virtual/ }).first().waitFor();
    const grantedOpening = grantedPage.waitForEvent('popup');
    await grantedPage.getByRole('button', { name:/HDMI virtual/ }).first().click();
    const grantedTv = await grantedOpening;
    await grantedPage.locator('#tv-monitor-picker').waitFor({ state:'detached' });
    assert.equal(await grantedTv.evaluate(() => window.__tvRequestedScreen), 'HDMI virtual');
    assert.equal(await grantedTv.locator('#tv-fullscreen-action').count(), 0);
    assert.equal(await grantedPage.evaluate(() => !!document.fullscreenElement), true,
      'controle segue em tela cheia quando a TV aceita a solicitação');
    await granted.close();

    const exited = await browser.newContext({ viewport:null });
    const exitedPage = await setup(exited, true);
    const exitedCdp = await exited.newCDPSession(exitedPage);
    const exitedTarget = await exitedCdp.send('Target.getTargetInfo');
    await exitedCdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'HDMI virtual' });
    await exitedCdp.send('Browser.setPermission', { permission:{ name:'window-management' }, origin,
      browserContextId:exitedTarget.targetInfo.browserContextId, setting:'granted' });
    await exitedPage.locator('#full').click();
    await exitedPage.evaluate(() => { window.__dropControlFullscreenOnOpen = true; });
    await exitedPage.locator('#tv').click();
    await exitedPage.getByRole('button', { name:/HDMI virtual/ }).first().waitFor();
    const exitedOpening = exitedPage.waitForEvent('popup');
    await exitedPage.getByRole('button', { name:/HDMI virtual/ }).first().click();
    const exitedTv = await exitedOpening;
    await exitedPage.locator('#tv-monitor-picker').waitFor({ state:'detached' });
    assert.equal(exitedTv.isClosed(), false, 'saída da tela cheia do controle não fecha a TV');
    assert.equal(await exitedPage.evaluate(() => !!document.fullscreenElement), false);
    assert.equal(await exitedPage.evaluate(() => window._tvLiveControlFullscreenWatch), true,
      'controle continua monitorado para avisar a saída de tela cheia');
    await exited.close();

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
    console.log('✓ seletor no controle; popup direto na tela escolhida; TV continua ativa se fullscreen for negado');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
