'use strict';
const assert = require('node:assert/strict');
const {chromium}=require('@playwright/test');

(async()=>{
  const browser=await chromium.launch({channel:'chromium'});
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
      window.showToast=message=>window.__tvLastToast=message;
      document.querySelector('#tv').onclick=()=>window._tvLiveToggle();
      document.querySelector('#full').onclick=()=>document.documentElement.requestFullscreen();
      const realOpen=window.open.bind(window);
      window.open=(...args)=>{window.__tvOpenFeatures=args[2];return realOpen(...args);};
    });
    await page.addScriptTag({path:'js/views/tv-live.js'});
    await page.evaluate(()=>{
      window._tvLiveIsComplete=()=>true;
      window._tvLiveBuildSnapshot=()=>({});
      window._tvLiveBodyHtml=()=>'<div class="test-tv-board">TV pronta</div>';
    });
    return page;
  }
  async function permissions(context,page,{windowManagement='granted',fullscreen='granted'}={}) {
    const cdp=await context.newCDPSession(page);
    const {targetInfo}=await cdp.send('Target.getTargetInfo');
    await cdp.send('Emulation.addScreen',{left:1600,top:0,width:1280,height:720,label:'HDMI virtual'});
    await cdp.send('Browser.setPermission',{permission:{name:'window-management'},origin,
      browserContextId:targetInfo.browserContextId,setting:windowManagement});
    await cdp.send('Browser.setPermission',{permission:{name:'fullscreen',allowWithoutGesture:true},origin,
      browserContextId:targetInfo.browserContextId,setting:fullscreen});
    return cdp;
  }
  try {
    const context=await browser.newContext({viewport:null});
    const page=await setup(context);
    await permissions(context,page);
    await page.locator('#full').click();
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    const opening=page.waitForEvent('popup');
    await page.locator('#tv').click();
    const tv=await opening;
    await tv.getByRole('button',{name:/HDMI virtual/}).first().waitFor();
    assert((await tv.evaluate(()=>window.screenX))<1600,'seletor abre na tela do controle');
    await tv.evaluate(()=>window.opener.postMessage({type:'scoreplace-tv-selection',nonce:'antigo',status:'ok'},location.origin));
    assert.equal(await tv.locator('#tv-monitor-picker').count(),1,'nonce antigo não libera a TV');
    assert.equal(await page.locator('#tv-monitor-picker').count(),0,'seletor visual fica sobre a tela do controle');
    assert.match(tv.url(),/\/tv-live\.html\?v=/);
    assert.equal(await tv.evaluate(()=>locationbar.visible),false);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
    assert.equal(await tv.getByRole('button',{name:/Tela principal/}).isDisabled(),true);
    await tv.evaluate(()=>{
      window.__order=[];
      window.__position=window.screenX;
      Object.defineProperty(window,'screenX',{configurable:true,get:()=>window.__position});
      const move=window.moveTo.bind(window),resize=window.resizeTo.bind(window);
      window.moveTo=(...args)=>{window.__order.push(['move',navigator.userActivation.isActive]);window.__position=args[0];return move(...args);};
      window.resizeTo=(...args)=>{window.__order.push(['resize',navigator.userActivation.isActive]);return resize(...args);};
      const full=document.documentElement.requestFullscreen.bind(document.documentElement);
      document.documentElement.requestFullscreen=(...args)=>{
        window.__order.push(['fullscreen',navigator.userActivation.isActive,args.length]);
        return full(...args).then(value=>{window.__order.push(['resolved']);return value;},error=>{window.__order.push(['rejected',error.message]);throw error;});
      };
    });
    await tv.getByRole('button',{name:/HDMI virtual/}).first().click();
    try { await tv.locator('.test-tv-board').waitFor({timeout:5000}); }
    catch (error) { throw new Error('TV não iniciou: '+JSON.stringify(await tv.evaluate(()=>({
      text:document.querySelector('#tv-monitor-picker p')?.textContent,
      full:!!document.fullscreenElement,position:window.screenX,order:window.__order
    }))),{cause:error}); }
    assert.deepEqual(await tv.evaluate(()=>window.__order.slice(0,3).map(row=>row[0])),['move','resize','fullscreen']);
    assert.deepEqual(await tv.evaluate(()=>window.__order.slice(0,3).map(row=>row[1])),[true,true,true],
      'movimento e fullscreen usam o mesmo clique no popup');
    assert.deepEqual(await tv.evaluate(()=>window.__order[2][2]),0,'pedido de fullscreen sem opções');
    assert.equal(await tv.evaluate(()=>!!document.fullscreenElement),true);
    assert.equal(await tv.evaluate(()=>window.screenX),1600);
    assert.equal(await tv.locator('#tv-fullscreen-action').count(),0);
    assert.equal(await tv.locator('#tv-monitor-picker').count(),0);
    assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,'controle conserva tela cheia');
    const closed=tv.waitForEvent('close');
    await page.evaluate(()=>window._tvLiveToggle());
    await closed;

    const wrongOpening=page.waitForEvent('popup');
    await page.locator('#tv').click();
    const wrongTv=await wrongOpening;
    await wrongTv.getByRole('button',{name:/HDMI virtual/}).first().waitFor();
    await wrongTv.evaluate(()=>{
      window.__fullscreenCalls=0;
      Object.defineProperty(window,'screenX',{configurable:true,get:()=>0});
      const full=document.documentElement.requestFullscreen.bind(document.documentElement);
      document.documentElement.requestFullscreen=(...args)=>{window.__fullscreenCalls++;return full(...args);};
    });
    await wrongTv.getByRole('button',{name:/HDMI virtual/}).first().click();
    await wrongTv.getByText(/não moveu a TV/).waitFor();
    assert.equal(await wrongTv.locator('#tv-monitor-picker').count(),1);
    assert.equal(await wrongTv.getByRole('button',{name:/HDMI virtual/}).first().isDisabled(),false);
    assert.equal(await wrongTv.evaluate(()=>window.__fullscreenCalls),0,
      'não pede tela cheia antes de confirmar a posição escolhida');
    assert.equal(await wrongTv.evaluate(()=>!!document.fullscreenElement),false);
    const wrongClosed=wrongTv.waitForEvent('close');
    await wrongTv.getByRole('button',{name:'Cancelar'}).click();
    await wrongClosed;
    await context.close();

    const deniedContext=await browser.newContext({viewport:null});
    const deniedPage=await setup(deniedContext);
    await permissions(deniedContext,deniedPage,{windowManagement:'denied'});
    const deniedOpening=deniedPage.waitForEvent('popup');
    await deniedPage.locator('#tv').click();
    const deniedTv=await deniedOpening;
    await deniedTv.getByText(/negou o gerenciamento/).waitFor();
    assert.equal(await deniedTv.getByRole('button',{name:/HDMI virtual/}).count(),0);
    assert.equal(await deniedTv.getByRole('button',{name:/janela manualmente/}).count(),0);
    assert.equal(deniedTv.isClosed(),false,'seletor continua aberto após negar gerenciamento');
    const deniedClosed=deniedTv.waitForEvent('close');
    await deniedTv.keyboard.press('Escape').catch(()=>{});
    await deniedClosed;
    await deniedPage.evaluate(()=>{window.__realTvOpen=window.open;window.open=()=>null;});
    await deniedPage.locator('#tv').click();
    assert.match(await deniedPage.evaluate(()=>window.__tvLastToast),/Permita abrir uma janela/);
    await deniedPage.evaluate(()=>{window.open=window.__realTvOpen;});
    await deniedContext.route(origin+'/tv-live.html*',route=>route.fulfill({contentType:'text/html',
      body:'<!doctype html><title>TV sem handshake</title>'}));
    const staleOpening=deniedPage.waitForEvent('popup');
    await deniedPage.locator('#tv').click();
    const staleTv=await staleOpening;
    await staleTv.evaluate(()=>window.opener.postMessage({type:'scoreplace-tv-ready',nonce:'antigo'},location.origin));
    assert.equal(staleTv.isClosed(),false,'nonce de outra abertura não inicia a TV');
    await staleTv.waitForEvent('close',{timeout:7000});
    assert.match(await deniedPage.evaluate(()=>window.__tvLastToast),/não carregou/);
    await deniedContext.close();

    const blockedContext=await browser.newContext({viewport:null});
    const blockedPage=await setup(blockedContext);
    await permissions(blockedContext,blockedPage);
    const blockedOpening=blockedPage.waitForEvent('popup');
    await blockedPage.locator('#tv').click();
    const blockedTv=await blockedOpening;
    await blockedTv.getByRole('button',{name:/HDMI virtual/}).first().waitFor();
    await blockedTv.evaluate(()=>{
      let position=window.screenX;
      Object.defineProperty(window,'screenX',{configurable:true,get:()=>position});
      const move=window.moveTo.bind(window);
      window.moveTo=(x,y)=>{position=x;move(x,y);};
      document.documentElement.requestFullscreen=()=>Promise.reject(new Error('recusado no teste'));
    });
    await blockedTv.getByRole('button',{name:/HDMI virtual/}).first().click();
    try { await blockedTv.getByText(/bloqueou a tela cheia/).waitFor({timeout:5000}); }
    catch (error) { throw new Error('Bloqueio não apareceu: '+JSON.stringify(await blockedTv.evaluate(()=>({
      text:document.querySelector('#tv-monitor-picker p')?.textContent,
      full:!!document.fullscreenElement,position:window.screenX
    }))),{cause:error}); }
    assert.equal(await blockedTv.getByRole('button',{name:/HDMI virtual/}).first().isDisabled(),false);
    assert.equal(await blockedTv.evaluate(()=>!!document.fullscreenElement),false);
    assert.equal(await blockedTv.locator('.test-tv-board').count(),0);
    await blockedContext.close();
    console.log('✓ seletor sobre o controle, gesto no popup, tela cheia e falhas seguras');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
