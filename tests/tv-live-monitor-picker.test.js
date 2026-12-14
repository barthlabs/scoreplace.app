'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('@playwright/test');

const tvSource=fs.readFileSync(path.join(__dirname,'../js/views/tv-live.js'),'utf8');
const guardStart=tvSource.indexOf('  function isDetachedTvWindow(tv) {');
const guardEnd=tvSource.indexOf('  function chooseMonitor(tv, enterFullscreen) {',guardStart);
assert(guardStart>=0 && guardEnd>guardStart);
const guardContext={window:{},popup:null,popupDetachedAtOpen:false};
vm.runInNewContext(tvSource.slice(guardStart,guardEnd)+'\nwindow.isDetachedTvWindow=isDetachedTvWindow;',guardContext);
const verifiedPopup={closed:false,locationbar:{visible:false},screenX:100,outerWidth:700};
guardContext.popup=verifiedPopup;
assert.equal(guardContext.window.isDetachedTvWindow(verifiedPopup),false,
  'janela sem prova na abertura não pode mover o painel');
guardContext.popupDetachedAtOpen=true;
verifiedPopup.locationbar.visible=true;
verifiedPopup.screenX=0;
verifiedPopup.outerWidth=1280;
assert.equal(guardContext.window.isDetachedTvWindow(verifiedPopup),true,
  'a janela verificada na abertura continua válida quando o navegador muda BarProp e geometria');
assert.equal(guardContext.window.isDetachedTvWindow({closed:false}),false,
  'outra aba não herda a prova da janela da TV');
verifiedPopup.closed=true;
assert.equal(guardContext.window.isDetachedTvWindow(verifiedPopup),false,
  'uma janela fechada não pode ser movida');

(async () => {
  const browser = await chromium.launch({ channel:'chromium' });
  try {
    const context = await browser.newContext({ viewport:null });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const origin = 'https://tv.example.test';
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    const permission = { permission:{ name:'window-management' }, origin, browserContextId:targetInfo.browserContextId };
    const { screenInfo } = await cdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'HDMI virtual' });
    await cdp.send('Browser.setPermission', { ...permission, setting:'granted' });
    await context.route(origin + '/**', route => route.request().resourceType() === 'script'
      ? route.fulfill({ path:'js/domain/match-timing.js', contentType:'application/javascript' })
      : route.fulfill({ contentType:'text/html', body:'<button id="tv">No ar</button><button id="fullscreen">Tela cheia controle</button>' }));
    await page.goto(origin);
    await page.evaluate(() => {
      window.ScoreplaceMatchDay = { matchDay() {}, timestamp() {}, localDay() {}, eventZone() {} };
      window._currentBracketTournament = { id:'other-format', name:'Outro torneio' };
      window._collectAllMatches = () => [];
      document.querySelector('#tv').onclick = () => window._tvLiveToggle();
      document.querySelector('#fullscreen').onclick = () => document.fullscreenElement
        ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    });
    await page.addScriptTag({ path:'js/views/tv-live.js' });
    async function openTv() {
      const popup = page.waitForEvent('popup');
      await page.locator('#tv').click();
      return popup;
    }
    const originalWindow=await cdp.send('Browser.getWindowForTarget');
    // Regression: an old attached tab must never become the TV through a named target.
    const oldTabEvent=page.waitForEvent('popup');
    await page.evaluate(()=>window.open('about:blank','scoreplace-live-tv-other-format'));
    const oldTab=await oldTabEvent;
    const oldCdp=await context.newCDPSession(oldTab);
    assert.equal((await oldCdp.send('Browser.getWindowForTarget')).windowId,originalWindow.windowId);
    await page.evaluate(()=>{
      window.__realOpen=window.open;
      window.open=(url,name)=>window.__realOpen(url,name,'');
      window.showToast=message=>{window.__tvLastToast=message;};
    });
    const attachedEvent=page.waitForEvent('popup');
    await page.locator('#tv').click();
    const attached=await attachedEvent;
    if (!attached.isClosed()) await attached.waitForEvent('close',{timeout:5000});
    assert.equal(attached.isClosed(),true,'TV aberta como aba anexada é recusada imediatamente');
    assert.match(await page.evaluate(()=>window.__tvLastToast),/janela destacada/);
    assert.deepEqual((await cdp.send('Browser.getWindowForTarget')).bounds,originalWindow.bounds,
      'a tentativa em aba não move o painel de controle');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
    await page.evaluate(()=>{window.open=window.__realOpen;});
    await page.bringToFront();
    await page.locator('#fullscreen').click();
    assert.equal(await page.evaluate(()=>document.fullscreenElement===document.documentElement),true,
      'não verificado: o controle precisa entrar em fullscreen real antes de abrir a TV');
    const tv = await openTv();
    const tvCdp=await context.newCDPSession(tv);
    assert.notEqual((await tvCdp.send('Browser.getWindowForTarget')).windowId,originalWindow.windowId,'TV is a separate browser window, not an attached tab');
    assert.equal(await oldTab.title(),'','old tab is left untouched');
    await oldTab.close();
    await tv.getByRole('button', { name:/Tela principal/ }).click();
    assert.equal(await tv.evaluate(()=>!!document.fullscreenElement),false,
      'TV não disputa a mesma tela física do controle');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,
      'escolher a tela principal não remove a tela cheia do controle');
    await tv.getByRole('button', { name:/HDMI virtual/ }).click();
    await tv.waitForFunction(async () => document.fullscreenElement === document.documentElement &&
      (await getScreenDetails()).currentScreen.label === 'HDMI virtual');
    assert.equal(await tv.title(), 'TV · Outro torneio');
    assert.deepEqual((await cdp.send('Browser.getWindowForTarget')).bounds,originalWindow.bounds,'control window stays on its original monitor and retains its bounds');
    await tv.locator('#tv-monitor-picker').waitFor({ state:'detached' });
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true,
      'controle permanece em tela cheia enquanto a TV ocupa o segundo monitor');
    assert.equal(new URL(page.url()).pathname, '/');
    await tv.close();
    await page.locator('#fullscreen').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false,
      'não verificado: o controle precisa sair do fullscreen real para testar a tela manual');
    await cdp.send('Emulation.removeScreen', { screenId:screenInfo.id });
    const hotplug = await openTv();
    await hotplug.getByRole('button', { name:'Detectar novamente' }).waitFor();
    assert.equal(await hotplug.locator('[data-tv-monitor="1"]').count(), 0);
    await cdp.send('Emulation.addScreen', { left:1600, top:0, width:1280, height:720, label:'Projetor' });
    await hotplug.getByRole('button', { name:'Detectar novamente' }).click();
    await hotplug.getByRole('button', { name:/Projetor/ }).waitFor();
    await hotplug.close();
    await cdp.send('Browser.setPermission', { ...permission, setting:'denied' });
    const manual = await openTv();
    await manual.evaluate(()=>{
      window.__realFullscreen=document.documentElement.requestFullscreen;
      document.documentElement.requestFullscreen=()=>Promise.reject(new Error('test refusal'));
    });
    await manual.locator('[data-tv-monitor="manual"]').click();
    await manual.getByText('O navegador recusou a tela cheia.',{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
    assert.equal(manual.isClosed(),false,'failed fullscreen preserves TV and allows retry');
    await manual.evaluate(()=>{document.documentElement.requestFullscreen=window.__realFullscreen;});
    await manual.locator('[data-tv-monitor="manual"]').click();
    await manual.waitForFunction(() => document.fullscreenElement === document.documentElement);
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false);
    await manual.close();
    const cancelled = await openTv();
    const closed = cancelled.waitForEvent('close');
    await cancelled.locator('[data-tv-monitor="cancel"]').click();
    await closed;
    assert.equal(await page.locator('#tv').isVisible(), true);
    await page.evaluate(()=>{window.open=()=>null;});
    await page.locator('#tv').click();
    assert.equal(await page.locator('#tv').isVisible(),true,'blocked popup leaves controls intact');
    assert.equal(context.pages().length,1,'repeated open/close leaves no duplicate TV windows');
    console.log('✓ TV em fullscreen real no HDMI virtual e na tela manual, com controle independente');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
