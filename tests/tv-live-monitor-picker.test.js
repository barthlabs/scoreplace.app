'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('@playwright/test');

const source = fs.readFileSync(path.join(__dirname, '../js/views/tv-live.js'), 'utf8');
const controlSource = fs.readFileSync(path.join(__dirname, '../js/views/tournaments.js'), 'utf8');
const controlBegin = controlSource.indexOf('window._syncTournamentControlFullscreen = function () {');
const controlEnd = controlSource.indexOf("if (typeof document !== 'undefined'", controlBegin);
assert(controlBegin >= 0 && controlEnd > controlBegin);
const fullscreenControl = { document:{fullscreenElement:{},querySelectorAll:()=>[]}, window:{
  _tvLiveControlFullscreenWatch:true,_tvLiveControlFullscreenWarned:false,notifications:0,
  showNotification(){ this.notifications++; }
} };
vm.runInNewContext(controlSource.slice(controlBegin,controlEnd),fullscreenControl);
for (let i=0;i<2;i++) {
  fullscreenControl.document.fullscreenElement={};
  fullscreenControl.window._syncTournamentControlFullscreen();
  fullscreenControl.document.fullscreenElement=null;
  fullscreenControl.window._syncTournamentControlFullscreen();
}
assert.equal(fullscreenControl.window.notifications,2);

const begin=source.indexOf('  function isDetachedTvWindow(tv) {');
const end=source.indexOf('  function closePendingPicker() {',begin);
assert(begin>=0&&end>begin);
const guard={window:{},popup:null,popupDetachedAtOpen:false};
vm.runInNewContext(source.slice(begin,end)+
  '\nwindow.isDetachedTvWindow=isDetachedTvWindow;window.tvWindowOnScreen=tvWindowOnScreen;',guard);
const detached={closed:false};
guard.popup=detached;
assert.equal(guard.window.isDetachedTvWindow(detached),false);
guard.popupDetachedAtOpen=true;
assert.equal(guard.window.isDetachedTvWindow(detached),true);
detached.closed=true;
assert.equal(guard.window.isDetachedTvWindow(detached),false);

(async()=>{
  const browser=await chromium.launch({channel:process.env.TV_BROWSER_CHANNEL || 'chromium'});
  const origin='https://tv.example.test';
  async function setup(context) {
    await context.route(origin+'/**',route=>route.request().url().includes('/tv-live.html')
      ? route.fulfill({path:'tv-live.html',contentType:'text/html'})
      : route.request().resourceType()==='script'
        ? route.fulfill({path:'js/domain/match-timing.js',contentType:'application/javascript'})
        : route.fulfill({contentType:'text/html',body:'<button id="tv">No ar</button><button id="full">Tela cheia controle</button>'}));
    const page=await context.newPage();
    await page.goto(origin);
    await page.evaluate(()=>{
      window.ScoreplaceMatchDay={matchDay(){},timestamp(){},localDay(){},eventZone(){}};
      window._currentBracketTournament={id:'other-format',name:'Outro torneio'};
      window._findTournamentById=()=>window._currentBracketTournament;
      window._collectAllMatches=()=>[];
      const realOpen=window.open.bind(window);
      window.open=(...args)=>{window.__tvOpenFeatures=args[2];return realOpen(...args);};
      document.querySelector('#tv').onclick=()=>window._tvLiveToggle();
      document.querySelector('#full').onclick=()=>document.fullscreenElement
        ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      window.showToast=message=>{window.__tvLastToast=message;};
    });
    await page.addScriptTag({path:'js/views/tv-live.js'});
    await page.evaluate(()=>{
      window._tvLiveIsComplete=()=>true;
      window._tvLiveBuildSnapshot=()=>({});
      window._tvLiveBodyHtml=()=>'<div class="test-tv-board">TV pronta</div>';
    });
    return page;
  }
  try {
    const context=await browser.newContext({viewport:null});
    const page=await setup(context);
    const cdp=await context.newCDPSession(page);
    const {targetInfo}=await cdp.send('Target.getTargetInfo');
    const {screenInfo}=await cdp.send('Emulation.addScreen',
      {left:1600,top:0,width:1280,height:720,label:'HDMI virtual'});
    await cdp.send('Browser.setPermission',{permission:{name:'window-management'},origin,
      browserContextId:targetInfo.browserContextId,setting:'granted'});
    await cdp.send('Browser.setPermission',{permission:{name:'fullscreen',allowWithoutGesture:true},origin,
      browserContextId:targetInfo.browserContextId,setting:'granted'});
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    const before=context.pages().length;
    await page.locator('#tv').click();
    await page.getByRole('dialog',{name:'Onde mostrar a tela No ar?'}).waitFor();
    await page.getByRole('button',{name:/HDMI virtual/}).waitFor();
    assert.equal(context.pages().length,before,'nenhum popup antes de escolher o monitor');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    assert.equal(await page.getByRole('button',{name:/Tela principal/}).isDisabled(),true);
    const opening=page.waitForEvent('popup');
    await page.getByRole('button',{name:/HDMI virtual/}).click();
    const tv=await opening;
    assert.match(await page.evaluate(()=>window.__tvOpenFeatures),/popup,fullscreen,left=1600,top=0,width=1280,height=720/);
    assert.equal(context.pages().length,before+1);
    assert.equal(await page.locator('#tv-monitor-picker').count(),0);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    assert.match(tv.url(),/\/tv-live\.html\?v=/);
    assert.equal(await tv.title(),'TV · Outro torneio');
    assert.equal(await tv.evaluate(()=>!!document.fullscreenElement),true,
      'a TV entra em tela cheia sem clique na janela nova');
    assert.equal(await tv.locator('#tv-fullscreen-action').count(),0,
      'a TV não oferece botão de tela cheia');
    await tv.locator('.test-tv-board').waitFor();
    assert.equal(await tv.evaluate(()=>!!window.opener),true,'heartbeat mantém o controle como opener');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,
      'controle continua em tela cheia depois da TV');
    const closing=tv.waitForEvent('close');
    await page.evaluate(()=>window._tvLiveToggle());
    await closing;
    await page.evaluate(()=>{
      const open=window.open;
      window.open=(...args)=>{
        const tv=open(...args);
        Object.defineProperty(tv,'screenX',{configurable:true,get:()=>0});
        return tv;
      };
    });
    await page.locator('#tv').click();
    await page.getByRole('button',{name:/HDMI virtual/}).waitFor();
    const wrongOpening=page.waitForEvent('popup');
    await page.getByRole('button',{name:/HDMI virtual/}).click();
    const wrongTv=await wrongOpening;
    assert.equal(await page.getByRole('button',{name:/HDMI virtual/}).isDisabled(),true,
      'a escolha desativa novos cliques enquanto a posição da TV é verificada');
    await wrongTv.waitForEvent('close');
    assert.match(await page.evaluate(()=>window.__tvLastToast),/abriu a TV em outra tela/);
    assert.equal(await page.locator('#tv-monitor-picker').count(),1,
      'uma TV na tela errada fecha sem sumir com o seletor do controle');
    await page.getByRole('button',{name:'Cancelar'}).click();
    await cdp.send('Emulation.removeScreen',{screenId:screenInfo.id});
    await page.locator('#tv').click();
    await page.getByRole('dialog',{name:'Onde mostrar a tela No ar?'}).waitFor();
    await page.getByRole('button',{name:/Tela principal/}).waitFor();
    assert.equal(context.pages().length,before);
    await page.getByRole('button',{name:'Cancelar'}).click();
    assert.equal(await page.locator('#tv-monitor-picker').count(),0);
    assert.equal(context.pages().length,before);
    await page.locator('#full').click();
    await page.evaluate(()=>{window.getScreenDetails=()=>Promise.reject(new Error('denied'));});
    await page.locator('#tv').click();
    await page.getByText(/Não foi possível detectar as telas/).waitFor();
    assert.equal(await page.getByRole('button',{name:/Abrir a TV em janela manualmente/}).count(),0);
    await page.getByRole('button',{name:'Cancelar'}).click();
    await context.close();

    const deniedContext=await browser.newContext({viewport:null});
    const deniedPage=await setup(deniedContext);
    const deniedCdp=await deniedContext.newCDPSession(deniedPage);
    const {targetInfo:deniedTarget}=await deniedCdp.send('Target.getTargetInfo');
    await deniedCdp.send('Emulation.addScreen',
      {left:1600,top:0,width:1280,height:720,label:'HDMI virtual'});
    await deniedCdp.send('Browser.setPermission',{permission:{name:'window-management'},origin,
      browserContextId:deniedTarget.browserContextId,setting:'granted'});
    await deniedCdp.send('Browser.setPermission',{permission:{name:'fullscreen',allowWithoutGesture:true},origin,
      browserContextId:deniedTarget.browserContextId,setting:'denied'});
    await deniedPage.locator('#tv').click();
    await deniedPage.getByRole('button',{name:/HDMI virtual/}).waitFor();
    const deniedOpening=deniedPage.waitForEvent('popup');
    await deniedPage.getByRole('button',{name:/HDMI virtual/}).click();
    const deniedTv=await deniedOpening;
    await deniedTv.waitForEvent('close');
    assert.match(await deniedPage.evaluate(()=>window.__tvLastToast),/bloqueou a tela cheia automática/);
    assert.equal(await deniedPage.locator('#tv-monitor-picker').count(),1,
      'bloqueio deixa o seletor e o aviso no controle');
    assert.equal(await deniedPage.getByRole('button',{name:/HDMI virtual/}).isDisabled(),false);

    await deniedCdp.send('Browser.setPermission',{permission:{name:'fullscreen',allowWithoutGesture:true},origin,
      browserContextId:deniedTarget.browserContextId,setting:'granted'});
    await deniedContext.route(origin+'/tv-live.html*',route=>route.fulfill({contentType:'text/html',
      body:'<!doctype html><title>TV sem handshake</title>'}));
    const staleOpening=deniedPage.waitForEvent('popup');
    await deniedPage.getByRole('button',{name:/HDMI virtual/}).click();
    const staleTv=await staleOpening;
    await staleTv.evaluate(()=>window.opener.postMessage({type:'scoreplace-tv-ready',nonce:'antigo'},location.origin));
    assert.equal(await staleTv.isClosed(),false,'ready de outra tentativa não libera a TV');
    await staleTv.waitForEvent('close',{timeout:7000});
    assert.match(await deniedPage.evaluate(()=>window.__tvLastToast),/não carregou/);
    assert.equal(await deniedPage.getByRole('button',{name:/HDMI virtual/}).isDisabled(),false,
      'timeout reabilita a escolha no controle');
    await deniedContext.close();
    console.log('✓ seletor no controle, detecção automática, janela única e tela cheia preservada');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
