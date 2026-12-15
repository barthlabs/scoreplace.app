'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('@playwright/test');

const source = fs.readFileSync(path.join(__dirname,'../js/views/tv-live.js'),'utf8');
const controlSource = fs.readFileSync(path.join(__dirname,'../js/views/tournaments.js'),'utf8');
const controlBegin=controlSource.indexOf('window._syncTournamentControlFullscreen = function () {');
const controlEnd=controlSource.indexOf("if (typeof document !== 'undefined'",controlBegin);
assert(controlBegin>=0&&controlEnd>controlBegin);
const fullscreenControl={document:{fullscreenElement:{},querySelectorAll:()=>[]},window:{
  _tvLiveControlFullscreenWatch:true,_tvLiveControlFullscreenWarned:false,notifications:0,
  showNotification(){this.notifications++;}
}};
vm.runInNewContext(controlSource.slice(controlBegin,controlEnd),fullscreenControl);
for(let i=0;i<2;i++){
  fullscreenControl.document.fullscreenElement={};
  fullscreenControl.window._syncTournamentControlFullscreen();
  fullscreenControl.document.fullscreenElement=null;
  fullscreenControl.window._syncTournamentControlFullscreen();
}
assert.equal(fullscreenControl.window.notifications,2,'cada saída do fullscreen do controle gera orientação de retomada');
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
      const originalScreens=window.getScreenDetails.bind(window);
      window.getScreenDetails=()=>originalScreens().then(details=>{window.__controlScreensPrimed=true;return details;});
      const originalOpen=window.open.bind(window);
      window.open=(...args)=>{window.__tvOpenFeatures=args[2];return originalOpen(...args);};
      document.querySelector('#tv').onclick=()=>window._tvLiveToggle();
      document.querySelector('#full').onclick=()=>document.fullscreenElement
        ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      window.showToast=message=>{window.__tvLastToast=message;};
    });
    await page.addScriptTag({path:'js/views/tv-live.js'});
    await page.waitForFunction(()=>window.__controlScreensPrimed===true);
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    const countBefore=context.pages().length;
    const opening=page.waitForEvent('popup');
    await page.locator('#tv').click();
    const tv=await opening;
    await tv.locator('#tv-monitor-picker').waitFor();
    assert.match(await page.evaluate(()=>window.__tvOpenFeatures),/left=1664,top=64/,
      'popup real recebe as coordenadas da tela secundária no próprio window.open');
    await tv.getByRole('button',{name:'Detectar telas'}).click();
    assert.equal(context.pages().length,countBefore+1,'um clique abre somente a janela destacada da TV');
    assert.equal(await page.locator('#tv-monitor-picker').count(),0,'seletor não cobre o controle');
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,'controle permanece em tela cheia');
    await tv.getByRole('button',{name:/Tela principal/}).click();
    assert.match(await tv.locator('#tv-monitor-picker p').innerText(),/já contém o controle/);
    await tv.getByRole('button',{name:/HDMI virtual/}).click();
    assert.equal(context.pages().length,countBefore+1,'seleção usa a janela já aberta');
    assert.equal(await tv.title(),'TV · Outro torneio');
    assert.equal(await tv.locator('#tv-monitor-picker').count(),0);
    assert.equal(await page.evaluate(()=>!!window._tvLiveControlFullscreenWatch),true);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,'controle preserva tela cheia depois da seleção');
    const controlWindow=(await cdp.send('Browser.getWindowForTarget')).windowId;
    const tvCdp=await context.newCDPSession(tv);
    assert.notEqual((await tvCdp.send('Browser.getWindowForTarget')).windowId,controlWindow);
    const position=await tv.evaluate(()=>({x:screenX,y:screenY,fullscreen:!!document.fullscreenElement}));
    // A emulação do Chromium mantém screenX=0 mesmo com fullscreen na tela virtual.
    assert.equal(position.fullscreen,true,'TV entra em tela cheia ao escolher o monitor');
    await page.evaluate(()=>window._tvLiveToggle());
    await tv.waitForEvent('close').catch(()=>{});
    await cdp.send('Emulation.removeScreen',{screenId:screenInfo.id});
    const retryStart=await page.evaluate(()=>({x:screenX,y:screenY}));
    const retryOpening=page.waitForEvent('popup');
    await page.locator('#tv').click();
    const pending=await retryOpening;
    assert.match(await page.evaluate(()=>window.__tvOpenFeatures),
      new RegExp('left='+(retryStart.x+64)+',top='+(retryStart.y+64)),
      'monitor removido invalida o cache e popup volta às coordenadas do controle');
    await pending.getByRole('button',{name:'Cancelar'}).click();
    assert.equal(context.pages().length,1,'cancelar fecha só a janela pendente');
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
    await page.evaluate(()=>{window.open=()=>null;});
    await page.locator('#tv').click();
    assert.equal(context.pages().length,1,'popup bloqueado não abre TV');
    assert.match(await page.evaluate(()=>window.__tvLastToast),/Permita abrir/);
    const deniedContext=await browser.newContext({viewport:null});
    const deniedPage=await deniedContext.newPage();
    const deniedCdp=await deniedContext.newCDPSession(deniedPage);
    const deniedTarget=(await deniedCdp.send('Target.getTargetInfo')).targetInfo;
    await deniedCdp.send('Browser.setPermission',{permission:{name:'window-management'},origin,
      browserContextId:deniedTarget.browserContextId,setting:'denied'});
    await deniedContext.route(origin+'/**',route=>route.fulfill({contentType:'text/html',
      body:'<button id="tv">No ar</button>'}));
    await deniedPage.goto(origin);
    await deniedPage.evaluate(()=>{
      window.ScoreplaceMatchDay={matchDay(){},timestamp(){},localDay(){},eventZone(){}};
      window._currentBracketTournament={id:'denied-format',name:'Sem permissão'};
      const originalOpen=window.open.bind(window);
      window.open=(...args)=>{window.__tvOpenFeatures=args[2];return originalOpen(...args);};
      document.querySelector('#tv').onclick=()=>window._tvLiveToggle();
    });
    await deniedPage.addScriptTag({path:'js/views/tv-live.js'});
    const deniedStart=await deniedPage.evaluate(()=>({x:screenX,y:screenY}));
    const deniedOpening=deniedPage.waitForEvent('popup');
    await deniedPage.locator('#tv').click();
    const deniedTv=await deniedOpening;
    assert.match(await deniedPage.evaluate(()=>window.__tvOpenFeatures),
      new RegExp('left='+(deniedStart.x+64)+',top='+(deniedStart.y+64)),
      'sem permissão, popup real conserva as coordenadas do controle');
    await deniedTv.getByRole('button',{name:'Detectar telas'}).click();
    assert.match(await deniedTv.locator('#tv-monitor-picker p').innerText(),/Não foi possível detectar/);
    assert.equal(await deniedTv.getByRole('button',{name:'Detectar telas'}).count(),1,
      'permissão negada deixa nova tentativa visível');
    await deniedTv.getByRole('button',{name:'Cancelar'}).click();
    assert.equal(deniedContext.pages().length,1,'cancelar após negação não deixa TV órfã');
    await deniedContext.close();
    console.log('✓ seletor na TV, uma janela, fullscreen automático e controle preservado em Chromium');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
