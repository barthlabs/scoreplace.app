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
  const browser=await chromium.launch({channel:'chromium'});
  const origin='https://tv.example.test';
  async function setup(context) {
    await context.route(origin+'/**',route=>route.request().resourceType()==='script'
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
      window._tvLiveBodyHtml=()=>'<button id="tv-fullscreen-action" type="button">⛶ Tela cheia</button>';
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
    assert.match(await page.evaluate(()=>window.__tvOpenFeatures),/left=1664,top=64/);
    assert.equal(context.pages().length,before+1);
    assert.equal(await page.locator('#tv-monitor-picker').count(),0);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    assert.equal(await tv.title(),'TV · Outro torneio');
    const fullscreen=await tv.evaluate(()=>!!document.fullscreenElement);
    if (!fullscreen) {
      await tv.locator('#tv-fullscreen-action').waitFor();
      await tv.locator('#tv-fullscreen-action').click();
      assert.equal(await tv.evaluate(()=>!!document.fullscreenElement),true,
        'um clique na própria TV completa a tela cheia');
    }
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,
      'controle continua em tela cheia depois da TV');
    const closing=tv.waitForEvent('close');
    await page.evaluate(()=>window._tvLiveToggle());
    await closing;
    await page.evaluate(()=>{
      window.open=()=>({closed:false,screenX:0,screenY:0,
        locationbar:{visible:false},moveTo(){},resizeTo(){},
        close(){this.closed=true;window.__fakeTvClosed=true;}});
    });
    await page.locator('#tv').click();
    await page.getByRole('button',{name:/HDMI virtual/}).waitFor();
    await page.getByRole('button',{name:/HDMI virtual/}).click();
    assert.equal(await page.getByRole('button',{name:/HDMI virtual/}).isDisabled(),true,
      'a escolha desativa novos cliques enquanto a posição da TV é verificada');
    await page.waitForFunction(()=>window.__fakeTvClosed===true);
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
    assert.equal(await page.getByRole('button',{name:/Abrir a TV em janela manualmente/}).count(),1);
    await page.getByRole('button',{name:'Cancelar'}).click();
    await page.evaluate(()=>{window.open=()=>null;});
    await page.locator('#tv').click();
    await page.getByRole('button',{name:/Abrir a TV em janela manualmente/}).click();
    assert.match(await page.evaluate(()=>window.__tvLastToast),/Permita abrir/);
    await page.getByRole('button',{name:'Cancelar'}).click();
    await context.close();
    console.log('✓ seletor no controle, detecção automática, janela única e tela cheia preservada');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
