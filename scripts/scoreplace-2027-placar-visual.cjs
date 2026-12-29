'use strict';
const {chromium}=require('playwright'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'js/views/notifications-view.js'),'utf8');
const start=source.indexOf('function _scoreboardHtml(n)'), end=source.indexOf('function _renderNotifCard(n)',start);
assert.ok(start>=0 && end>start);
const safe=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const translationContext = { window: { _translations: {} } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/i18n-pt.js'), 'utf8'), translationContext);
const translations = translationContext.window._translations.pt;
const label = translations['notif.scoreboard'];
assert.equal(label, 'Placar');
const payload = {
  p1: 'Renata Esberard / Adriana Xu',
  p2: 'Mariana Ciocci / Arnaldo Menezes',
  sets: [{p1:6,p2:5}, {p1:4,p2:6}, {p1:8,p2:10,superTiebreak:true}],
  winner: 'p1'
};
const render = vm.runInNewContext(source.slice(start, end) + '\n_scoreboardHtml', {
  window: { _safeHtml:safe, ScoreplaceNotificationScore:require('../js/domain/notification-score.js') },
  _notifWinnerSide: b => b.winner === 'p1' ? 1 : 2,
  _t: key => translations[key]
});
const markup = render({ scoreboard:payload });
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [320,390,768,1440]){
   const page=await browser.newPage({viewport:{width,height:700}});
   await page.setContent('<!doctype html><html lang="pt-BR"><body><main style="max-width:700px;margin:auto">'+markup+'</main></body></html>');
   await page.addStyleTag({path:path.join(root,'css/components.css')});
   // O navegador carrega o artefato clássico exatamente como no index.html.
   await page.addScriptTag({path:path.join(root,'js/domain/notification-score.js')});
   const browserMarkup = await page.evaluate(({payload,label}) => {
    const safe = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
    const winner = b => b.winner === 'p1' ? 1 : 2;
    return window.ScoreplaceNotificationScore.renderScoreboard(payload,safe,winner,label);
   }, {payload,label});
   assert.equal(browserMarkup,markup);

   const result=await page.evaluate(()=>{
    const box=document.querySelector('.sp-notif-score');
    const names=[...box.querySelectorAll('.sp-notif-player')];
    const scores=[...box.querySelectorAll('.sp-notif-set')];
    const tieBreakCells = box.querySelectorAll('.sp-notif-set[aria-label="STB: 10"]');
    const tieBreak = tieBreakCells[0];
    const tieBreakTextRange = document.createRange();
    if (tieBreak) tieBreakTextRange.selectNodeContents(tieBreak);
    return {names:names.length,overflow:box.scrollWidth>box.clientWidth+1,
     tieBreakCount:tieBreakCells.length,
     tieBreakText:tieBreak?.textContent.trim(),
     tieBreakTextLines:tieBreakTextRange.getClientRects().length,
     tieBreakFits:!!tieBreak && tieBreak.getBoundingClientRect().right <= box.getBoundingClientRect().right + 1,
     scoreSize:parseFloat(getComputedStyle(scores[0]).fontSize),
     nameSize:parseFloat(getComputedStyle(names[0]).fontSize)};
   });
   assert.equal(result.names,4); assert.equal(result.overflow,false);
   assert.ok(result.scoreSize>result.nameSize);
   assert.equal(result.tieBreakCount,1);
   assert.equal(result.tieBreakText,'10');
   assert.equal(result.tieBreakTextLines,1,'STB de dois dígitos quebrou linha em '+width+' px');
   assert.ok(result.tieBreakFits,'STB de dois dígitos ultrapassou o placar em '+width+' px');
   await page.close();
  }
  console.log('Placar visual: quatro larguras, nomes, hierarquia e STB 10 OK');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
