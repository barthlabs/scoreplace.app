'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('@playwright/test');

const source = fs.readFileSync(path.join(__dirname,'../js/views/tv-live.js'),'utf8');
const begin = source.indexOf('  function isDetachedTvWindow(tv) {');
const end = source.indexOf('  function showMonitorPicker(tournament) {',begin);
assert(begin >= 0 && end > begin);
const guard = { window:{}, popup:null, popupDetachedAtOpen:false };
vm.runInNewContext(source.slice(begin,end)+'\nwindow.isDetachedTvWindow=isDetachedTvWindow; window.tvWindowOnScreen=tvWindowOnScreen;',guard);
const detached = { closed:false, locationbar:{visible:false} };
guard.popup = detached;
assert.equal(guard.window.isDetachedTvWindow(detached),false);
guard.popupDetachedAtOpen = true;
assert.equal(guard.window.isDetachedTvWindow(detached),true);
assert.equal(guard.window.isDetachedTvWindow({closed:false}),false);
detached.closed = true;
assert.equal(guard.window.isDetachedTvWindow(detached),false);
const targetScreen={availLeft:1600,availTop:0,availWidth:1280,availHeight:720};
const movedWindow={screenX:64,screenY:64};
assert.equal(guard.window.tvWindowOnScreen(movedWindow,targetScreen),false,'TV ainda está na tela do controle');
movedWindow.screenX=1650;
assert.equal(guard.window.tvWindowOnScreen(movedWindow,targetScreen),true,'mover a TV depois da abertura libera o próximo clique');

(async () => {
  const browser = await chromium.launch({channel:'chromium'});
  try {
    const context = await browser.newContext({viewport:null});
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const origin = 'https://tv.example.test';
    const {targetInfo} = await cdp.send('Target.getTargetInfo');
    const permission = {permission:{name:'window-management'},origin,browserContextId:targetInfo.browserContextId};
    const {screenInfo} = await cdp.send('Emulation.addScreen',{left:1600,top:0,width:1280,height:720,label:'HDMI virtual'});
    await cdp.send('Browser.setPermission',{...permission,setting:'granted'});
    await context.route(origin+'/**',route => route.request().resourceType()==='script'
      ? route.fulfill({path:'js/domain/match-timing.js',contentType:'application/javascript'})
      : route.fulfill({contentType:'text/html',body:'<button id="tv">No ar</button><button id="full">Tela cheia controle</button>'}));
    await page.goto(origin);
    await page.evaluate(() => {
      window.ScoreplaceMatchDay = {matchDay(){},timestamp(){},localDay(){},eventZone(){}};
      window._currentBracketTournament={id:'other-format',name:'Outro torneio'};
      window._collectAllMatches=()=>[];
      document.querySelector('#tv').onclick=()=>window._tvLiveToggle();
      document.querySelector('#full').onclick=()=>document.fullscreenElement
        ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      window.showToast=message=>{window.__tvLastToast=message;};
    });
    await page.addScriptTag({path:'js/views/tv-live.js'});
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    const countBefore=context.pages().length;
    await page.locator('#tv').click();
    await page.locator('#tv-monitor-picker').waitFor();
    assert.equal(context.pages().length,countBefore,'primeiro clique só abre o seletor no controle');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    await page.getByRole('button',{name:/Tela principal/}).click();
    assert.equal(context.pages().length,countBefore,'mesma tela não abre TV');
    assert.match(await page.locator('#tv-monitor-picker p').innerText(),/já contém o controle/);
    const opening=page.waitForEvent('popup');
    await page.getByRole('button',{name:/HDMI virtual/}).click();
    const tv=await opening;
    assert.equal(await tv.title(),'TV · Outro torneio');
    assert.equal(await page.locator('#tv-monitor-picker').count(),0);
    assert.equal(await page.evaluate(()=>!!window._tvLiveControlFullscreenWatch),true);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,'controle preserva fullscreen no Chromium');
    const controlWindow=(await cdp.send('Browser.getWindowForTarget')).windowId;
    const tvCdp=await context.newCDPSession(tv);
    assert.notEqual((await tvCdp.send('Browser.getWindowForTarget')).windowId,controlWindow);
    assert.equal(await tv.locator('#tv-monitor-picker').count(),0,'seletor nunca aparece na TV');
    const position=await tv.evaluate(()=>({x:screenX,y:screenY}));
    assert.ok(position.x>=1600 && position.x<2880,'popup começa no monitor escolhido');
    await page.evaluate(()=>window._tvLiveToggle());
    await tv.waitForEvent('close').catch(()=>{});
    await page.locator('#tv').click();
    await page.getByRole('button',{name:'Cancelar'}).click();
    assert.equal(await page.locator('#tv-monitor-picker').count(),0);
    assert.equal(context.pages().length,1);
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
    await cdp.send('Emulation.removeScreen',{screenId:screenInfo.id});
    await page.locator('#tv').click();
    await page.getByRole('button',{name:'Detectar novamente'}).waitFor();
    await page.evaluate(()=>{window.open=()=>null;});
    await page.getByRole('button',{name:/Tela principal/}).click();
    assert.equal(await page.locator('#tv-monitor-picker').count(),0,'popup bloqueado limpa seletor');
    assert.match(await page.evaluate(()=>window.__tvLastToast),/Permita abrir/);
    console.log('✓ seletor no controle, tela secundária e preservação de fullscreen em Chromium');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
