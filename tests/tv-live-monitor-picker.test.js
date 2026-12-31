'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ channel:'chromium' });
  const origin = 'https://tv.example.test';
  const html = fs.readFileSync('tv-live.html', 'utf8');
  async function setup(context, { fakeFullscreen = false, stalePage = false, screenPermission = 'granted' } = {}) {
    await context.route(origin + '/**', route => {
      if (!route.request().url().includes('/tv-live.html'))
        return route.fulfill({ contentType:'text/html', body:'<button id="tv">No ar</button><button id="full">Tela cheia controle</button>' });
      if (stalePage) return route.fulfill({ contentType:'text/html', body:`<script>window.opener.postMessage({type:'scoreplace-tv-ready',nonce:location.hash.slice(1)},location.origin)</script>` });
      const body = fakeFullscreen ? html.replace('</head>', `<script>
        Object.defineProperty(document,'fullscreenElement',{configurable:true,get(){return window.__tvFullscreen||null}});
        Object.defineProperty(window,'screenX',{configurable:true,get(){return window.__tvX||0}});
        Object.defineProperty(window,'screenY',{configurable:true,get(){return window.__tvY||0}});
        document.documentElement.requestFullscreen=function(options){
          window.__tvRequestedScreen=options.screen.label;
          window.__tvX=options.screen.left;window.__tvY=options.screen.top;
          window.__tvFullscreen=document.documentElement;return Promise.resolve();
        };
      </script></head>`) : html;
      return route.fulfill({ contentType:'text/html', body });
    });
    const page = await context.newPage();
    page.__errors = [];
    page.on('pageerror', error => page.__errors.push(error.message));
    await page.goto(origin);
    await page.evaluate(() => {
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
    for (const path of ['match-day','match-timing','court-occupancy','next-match','tv-result-visibility']) {
      await page.addScriptTag({ path:'js/domain/' + path + '.js' });
    }
    await page.addScriptTag({ path:'js/views/tv-live.js' });
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await cdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'HDMI virtual' });
    await cdp.send('Browser.setPermission', { permission:{ name:'window-management' }, origin,
      browserContextId:targetInfo.browserContextId, setting:screenPermission });
    return page;
  }
  async function open(page) {
    const opening = page.waitForEvent('popup');
    await page.locator('#tv').click();
    return opening;
  }
  try {
    const context = await browser.newContext({ viewport:null });
    const page = await setup(context);
    await page.locator('#full').click();
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true);
    const tv = await open(page);
    assert.match(tv.url(), /\/tv-live\.html\?v=.*#/);
    assert.equal(await page.locator('#tv-monitor-picker').count(), 0, 'o seletor não cobre o controle');
    assert.match(await page.evaluate(() => window.__tvOpenFeatures), /popup,width=600,height=500/);
    await tv.getByRole('button', { name:/HDMI virtual/ }).first().waitFor();
    assert.equal(await tv.getByRole('button', { name:/Tela principal/ }).isDisabled(), true);
    await tv.getByRole('button', { name:/HDMI virtual/ }).first().click();
    await page.waitForFunction(() => /TV aberta sem tela cheia/.test(window.__tvNotification || ''), null, { timeout:8000 });
    assert.equal(tv.isClosed(), false, 'fullscreen negado mantém TV aberta');
    assert.equal(await tv.title(), 'TV · Torneio sintético');
    assert.match(await tv.locator('#tv-root').innerHTML(), /Torneio sintético/);
    assert.equal(await tv.locator('#tv-monitor-picker').count(), 0, 'seletor sai do painel final');
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true, 'controle permanece cheio');
    assert.deepEqual(page.__errors, []);
    await context.setOffline(true);
    await page.evaluate(() => {
      window._warn = (_message,error) => { window.__tvRefreshError = error.message; };
      window.ScoreplaceContingencyUI = {localActive:()=>true, liveState:()=>null, tvLabel:()=> 'Modo Quadra · atualização local'};
      window._currentBracketTournament = {id:'synthetic',name:'Chave atualizada neste aparelho'};
      window._tvLiveRefresh();
    });
    await tv.locator('#tv-root [role=status]').filter({hasText:'Modo Quadra · atualização local'}).waitFor({timeout:5000}).catch(async error => {
      throw new Error((await page.evaluate(() => window.__tvRefreshError)) || error.message);
    });
    assert.match(await tv.locator('#tv-root').innerHTML(), /Chave atualizada neste aparelho/);
    await context.close();

    const granted = await browser.newContext({ viewport:null });
    const grantedPage = await setup(granted, { fakeFullscreen:true });
    await grantedPage.locator('#full').click();
    const grantedTv = await open(grantedPage);
    await grantedTv.getByRole('button', { name:/HDMI virtual/ }).first().waitFor();
    await grantedTv.getByRole('button', { name:/HDMI virtual/ }).first().click();
    await grantedTv.locator('#tv-monitor-picker').waitFor({ state:'detached' });
    assert.equal(await grantedTv.evaluate(() => window.__tvRequestedScreen), 'HDMI virtual');
    assert.equal(await grantedTv.evaluate(() => !!document.fullscreenElement), true);
    assert.equal(await grantedPage.evaluate(() => !!document.fullscreenElement), true);
    assert.equal(await grantedTv.locator('#tv-picker-style').count(), 0);
    await granted.close();

    const cancelled = await browser.newContext({ viewport:null });
    const cancelledPage = await setup(cancelled);
    const cancelledTv = await open(cancelledPage);
    await cancelledTv.getByRole('button', { name:'Cancelar' }).click();
    await cancelledPage.waitForFunction(() => !window._tvLiveWindow);
    assert.equal(cancelledTv.isClosed(), true);
    await cancelled.close();

    const stale = await browser.newContext({ viewport:null });
    const stalePage = await setup(stale, { stalePage:true });
    const staleTv = await open(stalePage);
    await stalePage.waitForFunction(() => /desatualizada/.test(window.__tvNotification || ''));
    assert.equal(staleTv.isClosed(), true, 'HTML antigo é recusado imediatamente');
    await stale.close();

    const denied = await browser.newContext({ viewport:null });
    const deniedPage = await setup(denied, { screenPermission:'denied' });
    const deniedTv = await open(deniedPage);
    await deniedTv.waitForLoadState('load');
    await deniedTv.getByText(/negou a detecção/).waitFor({ timeout:5000 });
    assert.equal(deniedTv.isClosed(), false, 'sem permissão mostra retry no popup');
    await denied.close();

    console.log('✓ seletor no popup; gesto local; fallback; cache antigo; cancelamento; controle preservado');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
