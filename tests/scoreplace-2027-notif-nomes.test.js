'use strict';
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../js/views/notifications-view.js'),'utf8');
const start=source.indexOf('function _scoreboardHtml(n)');
const end=source.indexOf('function _renderNotifCard(n)',start);
assert.ok(start>=0 && end>start);
const safe=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const renderer=require('../js/domain/notification-score.js');
const render=vm.runInNewContext(source.slice(start,end)+'\n_scoreboardHtml', {
  window:{_safeHtml:safe,ScoreplaceNotificationScore:renderer}, _notifWinnerSide:()=>1, _t:()=> 'Placar',
});
const html=render({scoreboard:{p1:'Ana Silva / Bia <Costa>',p2:'João / Maria',sets:[{p1:6,p2:3}],winner:'p1'}});
assert.match(html,/<span class="sp-notif-player">Ana Silva<\/span><span class="sp-notif-player">Bia &lt;Costa><\/span>/);
assert.equal((html.match(/class="sp-notif-player"/g)||[]).length,4);
assert.match(html,/sp-notif-set-win/);
assert.match(render({scoreboard:{p1:'Nome extremamente comprido para teste',p2:'Bia',sets:[{p1:6,p2:1}]}}),/sp-notif-team-very-long/);
assert.equal(render({scoreboard:{sets:[]}}),'');
const shared=renderer.renderScoreboard({p1:'Ana / Bia',p2:'João / Maria',sets:[{p1:6,p2:3}]},safe,()=>null);
assert.doesNotMatch(shared,/data-notif-score-reflow|role=|tabindex=/);
const expanded=render({scoreboard:{p1:'Ana',p2:'João',sets:[{p1:10,p2:8,superTiebreak:true},{label:'Rótulo "especial"'}, {}, {}, {}]}});
assert.match(expanded,/data-notif-score-reflow="wide"[^>]*tabindex="0" aria-label="Placar"/);
assert.match(expanded,/aria-label="STB: 10">10/);
assert.match(expanded,/aria-label="Rótulo &quot;especial&quot;: –">–/);
console.log('Nomes e placares de notificações 2027: OK');

// O renderer precisa estar disponível também quando o shell é aberto offline.
const sw = fs.readFileSync(require.resolve('../sw.js'), 'utf8');
assert.ok(sw.includes("'/js/domain/notification-score.js'"), 'renderer no precache');
