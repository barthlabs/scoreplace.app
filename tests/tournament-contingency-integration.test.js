'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('@playwright/test');
const project = path.resolve(__dirname,'..');

function scan(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry => {
    const name = path.join(dir,entry.name);
    return entry.isDirectory() && entry.name !== 'vendor' ? scan(name) :
      entry.isFile() && name.endsWith('.js') && fs.readFileSync(name,'utf8').includes('commitResultTx(') ?
        [path.relative(project,name)] : [];
  });
}
assert.deepEqual(scan(path.join(project,'js')).sort(),[
  'js/store.js','js/views/bracket-ui.js','js/views/bracket.js','js/views/tournaments-draw.js'
]);

async function test(browserType) {
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext();
    const origin = 'https://quadra.test/';
    let probe = 'invalid', probeCount = 0;
    let releaseProbe;
    await context.route(origin+'**',async route => {
      if (new URL(route.request().url()).pathname === '/version.txt') {
        probeCount++;
        if (probe === 'failed') return route.abort();
        if (probe === 'held') await new Promise(resolve=>{releaseProbe=resolve;});
        await route.fulfill({status:200,body:probe === 'invalid' ? 'captive portal' : '3.1.10'}).catch(()=>{});
        return;
      }
      return route.fulfill({status:200,contentType:'text/html',
        body:'<!doctype html><header class="topbar">ScorePlace</header><main></main>'});
    });
    const page = await context.newPage();
    const source = ['js/domain/tournament-contingency-db.js','js/domain/tournament-contingency-sync.js',
      'js/domain/tournament-contingency-web.js','js/views/tournament-contingency-protocol.js',
      'js/views/tournament-contingency-ui.js'];
    async function start(hash = '#bracket/fixture') {
      await page.goto(origin+hash);
      await page.evaluate(() => {
        let user = {uid:'org'};
        window.calls = [];
        window.listeners = [];
        window.packageVersion = 'a'.repeat(64);
        window.tournament = { id:'fixture',creatorUid:'org',status:'active',name:'Torneio fixture',
          matches:[{ id:'j1', p1ManualId:'a',p2ManualId:'b' }] };
        window.firebase = { apps:[{}],auth:()=>({
          get currentUser() { return user; },
          onAuthStateChanged(fn) {
            window.changeAccount = uid => { user = {uid}; fn(user); };
            queueMicrotask(()=>fn(user));
            return ()=>{ delete window.changeAccount; };
          }
        }) };
        window._openTournamentRouteId = hash => hash === '#bracket/fixture' ? 'fixture' : null;
        window._findTournamentById = () => tournament;
        window._findMatch = (t,id)=>t.matches.find(m=>m.id===id);
        window._woMatchLineup = () => [[{identity:'manual:a'}],[{identity:'manual:b'}]];
        window._applyResultToTournament = (t,id,p)=>Object.assign(window._findMatch(t,id),{scoreP1:p.s1,scoreP2:p.s2});
        window._isRemoteFirestoreSnapshot = snapshot => !snapshot.metadata.fromCache;
        window._t = (key,params)=>key+(params?.count ? ':'+params.count : '');
        window.FirestoreDB = { _tRef() {
          return { collection(){return this;},onSnapshot(_opts,callback){listeners.push(callback);return ()=>{};} };
        } };
        window.AppStore = {_commitResultOnline:()=>{calls.push('legacy');return true;}};
        window._callCF = async (name,data) => {
          calls.push(name);
          if (name==='getTournamentContingencyPackage') return {data:{
            schemaVersion:1,tournamentId:'fixture',ownerUid:'org',baseVersion:window.packageVersion,
            generatedAt:'2026-01-01T10:00:00Z',tournament
          }};
          if (name==='prepareTournamentContingency') return {data:{
            ok:true,sessionId:data.sessionId,deviceId:data.deviceId,baseVersion:data.baseVersion,cursor:0
          }};
          if (name==='replayTournamentOfflineScore') {
            if (window.deferReplay) await new Promise(resolve=>{window.finishReplay=resolve;});
            if (window.conflictReplay) throw Object.assign(new Error('mudou'),{details:{reason:'match-conflict'}});
            return {data:{ok:true,seq:data.envelope.seq}};
          }
          throw Error('rota inesperada');
        };
      });
      for (const script of source) await page.addScriptTag({path:path.join(project,script)});
      const disabled = await page.evaluate(() => ({ inactive:window._startTournamentContingencyUI({enabled:false})===null,
        listeners:window.listeners.length,calls:window.calls.length }));
      assert.deepEqual(disabled,{inactive:true,listeners:0,calls:0});
      await page.evaluate(() => window._startTournamentContingencyUI({enabled:true,wo:false,roster:false,operations:false}));
    }

    await start();
    await page.waitForFunction(() => document.querySelector('.sp-contingency-status')?.dataset.state === 'ready');
    await page.evaluate(() => {
      window.tournament.name = 'Nome que chegou online';
      window.packageVersion = 'b'.repeat(64);
      window.listeners.forEach(listener => listener({metadata:{fromCache:false}}));
    });
    await page.waitForFunction(() => ScoreplaceContingencyUI.projection('fixture')?.name === 'Nome que chegou online');
    await context.setOffline(true);
    await page.evaluate(() => dispatchEvent(new Event('offline')));
    await page.waitForFunction(() => document.querySelector('.sp-contingency-status')?.dataset.state === 'offline');
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.wo('fixture',{matchId:'j1'})),false);
    const result = await page.evaluate(() => ScoreplaceContingencyUI.submit('fixture','j1',{s1:6,s2:2}));
    assert.deepEqual(result,{persisted:'local'});
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.projection('fixture').matches[0].scoreP1),6);
    assert(!await page.evaluate(() => calls.includes('legacy') || calls.includes('applyTournamentWO')));
    assert.match(await page.locator('.sp-contingency-status').textContent(),/contingency.offline.*contingency.count:1/);

    await context.setOffline(false);
    await start('#dashboard');
    await page.evaluate(() => dispatchEvent(new Event('offline')));
    await page.waitForFunction(() => !!window.ScoreplaceContingencyUI?.projection('fixture'));
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.projection('fixture').matches[0].scoreP1),6);
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.projection('fixture').name),'Nome que chegou online');
    await page.locator('.sp-contingency-status a').click();
    await page.waitForFunction(() => location.hash === '#bracket/fixture');
    await page.evaluate(() => window.changeAccount('outra-conta'));
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.projection('fixture')),null);
    assert.equal(await page.evaluate(() => ScoreplaceContingencyUI.submit('fixture','j1',{s1:2,s2:6})),false);
    await page.evaluate(() => window.changeAccount('org'));
    await page.waitForFunction(() => ScoreplaceContingencyUI.projection('fixture')?.matches[0].scoreP1 === 6);
    assert.match(await page.locator('.sp-contingency-status').textContent(),/contingency.count:1/);
    const notice = page.locator('.sp-contingency-status');
    await page.evaluate(()=>{window.deferReplay=true;});
    probe = 'ok';
    await page.evaluate(()=>dispatchEvent(new Event('online')));
    await page.waitForFunction(()=>typeof window.finishReplay === 'function');
    assert.match(await notice.textContent(),/contingency.pending/);
    assert.doesNotMatch(await notice.textContent(),/contingency.offline/);
    assert.equal(await page.evaluate(()=>ScoreplaceContingencyUI.tvLabel('fixture')),'contingency.pending');
    await page.evaluate(()=>{window.deferReplay=false;window.finishReplay();});
    await page.waitForFunction(()=>!ScoreplaceContingencyUI.localActive('fixture'));
    assert.equal(await page.evaluate(()=>ScoreplaceContingencyUI.armed('fixture')),true);

    probe = 'held';
    await page.evaluate(()=>dispatchEvent(new Event('focus')));
    await expectProbe();
    await page.evaluate(()=>dispatchEvent(new Event('offline')));
    const finish = releaseProbe;
    releaseProbe = null;
    finish();
    await page.waitForFunction(()=>document.querySelector('.sp-contingency-status').dataset.state==='offline');
    assert.equal(await page.evaluate(()=>ScoreplaceContingencyUI.armed('fixture')),true);

    await page.evaluate(async ()=>{
      window.conflictReplay=true;
      await ScoreplaceContingencyUI.submit('fixture','j1',{s1:9,s2:7});
    });
    probe = 'ok';
    await page.evaluate(()=>dispatchEvent(new Event('online')));
    await page.waitForFunction(()=>document.querySelector('.sp-contingency-status').dataset.state==='conflict');
    assert.doesNotMatch(await notice.textContent(),/contingency.offline/);
    assert.equal(await page.evaluate(()=>ScoreplaceContingencyUI.projection('fixture').matches[0].scoreP1),9);
    assert.equal(await page.evaluate(()=>ScoreplaceContingencyUI.tvLabel('fixture')),'contingency.conflict');

    probe = 'failed';
    const before = probeCount;
    await page.evaluate(()=>dispatchEvent(new Event('focus')));
    await page.waitForFunction(()=>document.querySelector('.sp-contingency-status').textContent.includes('contingency.offline'));
    assert(probeCount >= before+2,'a queda é detectada sem evento offline');

    async function expectProbe() {
      for (let attempt=0; attempt<100 && !releaseProbe; attempt++) await new Promise(resolve=>setTimeout(resolve,20));
      assert.equal(typeof releaseProbe,'function');
    }
    console.log('✓ '+browserType.name()+': reconexão, sincronização, conflito, nova queda e ping vencido');
  } finally { await browser.close(); }
}

(async () => {
  await test(chromium);
  await test(webkit);
})().catch(error=>{ console.error(error); process.exitCode=1; });
