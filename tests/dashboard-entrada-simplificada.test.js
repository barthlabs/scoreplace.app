'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
const dashboard = read('js/views/dashboard.js');
const entry = dashboard.slice(dashboard.indexOf('<section class="hero-box sp-home-hero'), dashboard.indexOf('</section><!-- sp-home-end -->`;') + '</section>'.length);
assert.ok(entry.includes('href="#meus-torneios"'));
assert.ok(entry.includes('window._openCasualMatch'));
assert.ok(entry.includes('href="#presence"'));
assert.equal((entry.match(/class="sp-home-section(?: |")/g) || []).length, 3);
const cards = entry.slice(entry.indexOf('<div class="sp-home-sections">'), entry.indexOf('<div class="sp-home-shortcuts">'));
assert.equal((cards.match(/<svg /g) || []).length, 3);
const shortcuts = entry.slice(entry.indexOf('<div class="sp-home-shortcuts">'));
assert.deepEqual([...shortcuts.matchAll(/class="sp-ds-text-action (sp-home-[a-z]+)"/g)].map(match => match[1]),
  ['sp-home-contact', 'sp-home-support', 'sp-home-invite', 'sp-home-qr']);
assert.ok(entry.indexOf('home-presence-title') < entry.indexOf('<div class="sp-home-shortcuts">'));
assert.ok(entry.includes('sp-home-wide') && entry.indexOf('home-casual-title') < entry.indexOf('home-tournaments-title') && entry.indexOf('home-tournaments-title') < entry.indexOf('home-presence-title'));
assert.ok(entry.includes('data-home-casual') && entry.includes('data-home-presence'));
assert.ok(!entry.includes('sp-home-actions') && entry.includes('href="#presence"'));
assert.equal((cards.match(/<button type="button" class="sp-home-card-action"/g) || []).length, 1);
assert.ok(!entry.includes('sp-home-actions') && !cards.includes('onkeydown'));
assert.ok(dashboard.includes('home-casual-result'));
assert.match(read('js/i18n-pt.js'), /"home2027.subtitle": "Jogue em outro nível"/);
const explore = read('js/views/explore.js');
assert.ok(explore.includes("stateKey: 'explorePeople', fullBleed: true") && explore.includes('sticky: true'));
assert.ok(!explore.includes('_btnExplorar +') && explore.includes("resultsDiv.style.display = ''"));
const notification = read('js/views/notifications-view.js');
assert.ok(notification.includes('sp-notification-context'));
const menuStart = notification.indexOf('<details class="sp-notification-menu">');
assert.ok(menuStart >= 0);
const menuEnd = notification.indexOf('</details>', menuStart);
assert.ok(menuEnd > menuStart);
const menu = notification.slice(menuStart, menuEnd);
assert.ok(menu.includes("_t('notif.actions')") && menu.includes('_btnEditar') && menu.includes('_btnConfirmar'));
assert.ok(!entry.includes('hamburger') && !entry.includes('notif-bell'));
const freshStart = dashboard.indexOf('} else if (_isFreshUser) {');
const freshEnd = dashboard.indexOf('} else {', freshStart);
const fresh = dashboard.slice(freshStart, freshEnd);
assert.ok(!fresh.includes('<button') && !fresh.includes('#place') && !fresh.includes('#explore'), 'estado vazio não duplica ações');
const presence = read('js/views/presence.js');
assert.ok(presence.includes('href="#todas-pessoas"'));
assert.ok(presence.includes('href="#invite"'));
for (const dest of ['todas-pessoas', 'invite']) {
  const link = presence.match(new RegExp('<a[^>]*href="#' + dest + '"[^>]*>'));
  assert.ok(link && link[0].includes('_spMarcarVolta') && link[0].includes('#presence') && link[0].includes('aplicaEm:this.hash'));
}
const profile = read('js/views/auth.js');
assert.match(profile, /sp-profile-name-actions[\s\S]*?logoutButton.addEventListener[\s\S]*?handleLogout\(\)/);
assert.doesNotMatch(profile, /data-profile-qr|data-profile-dev|_renderTournamentFinanceAdminEntry/);
assert.match(entry, /href="#support">[\s\S]*?common\.support/);
assert.match(entry, /href="#invite">[\s\S]*?btn\.invite/);
const hub = dashboard.slice(dashboard.indexOf('const createTournamentButton'), dashboard.indexOf('<!-- ⛔ 2.1.13'));
assert.match(hub, /_renderBackHeader\(\{\s*href: '#dashboard',[\s\S]*?rightHtml: createTournamentButton/);
assert.ok(hub.includes("${tournamentBackHeader ? '' : createTournamentButton}"), 'criação só reaparece no conteúdo se faltar a barra');
assert.ok(hub.includes('Criar novo torneio</button>') && hub.includes("openModal('modal-quick-create')"));
console.log('✓ Entrada simplificada, presença e ações do perfil');

const { renderHome } = require('./helpers-dashboard-home-render');
const localTournament = {id:'t', name:'Copa', venue:'Clube Azul', venuePlaceId:'custom:clube-azul'};
const withVenueLogo = renderHome('Ana', undefined, 'pt', [localTournament]);
assert.match(withVenueLogo, /Clube Azul<\/p><span class="sp-home-venue-logo" data-vlogo-pid="custom:clube-azul"/);
for (const tour of [
  {...localTournament, venuePlaceId:'pref_fake'},
  {...localTournament, venuePlaceId:''},
  {...localTournament, venue:''}
]) {
  assert.doesNotMatch(renderHome('Ana', undefined, 'pt', [tour]), /data-vlogo-pid/);
}

const CasualStatsCore = require('../js/casual-stats-core');
const match = {winnerTeam:2, players:[{name:'Bia',team:2},{name:'Ana',team:1,uid:'test'},{name:'Rafa',team:2}]};
function scoreRows(summary) {
  const html = renderHome('Ana', {...match, scoreSummary:summary});
  const rows = [...html.matchAll(/<tr class="([^"]*)">([\s\S]*?)<\/tr>/g)];
  return rows.map(row => ({style:row[1], html:row[2], points:[...row[2].matchAll(/<td class="sp-home-points">([^<]+)<\/td>/g)].map(score=>score[1])}));
}
for (const split of ['-', '–', '×', 'x', 'X', 'a']) {
  assert.deepEqual(scoreRows('0 ' + split + ' 6').map(row=>row.points),[['0'],['6']]);
}
const multiSet = scoreRows('6-3 3-6 7⁽¹⁰⁾-6⁽⁸⁾');
assert.deepEqual(multiSet.map(row=>row.points),[['6','3','7⁽¹⁰⁾'],['3','6','6⁽⁸⁾']]);
assert.deepEqual(multiSet.map(row=>row.style),['sp-home-loser','sp-home-winner']);
assert.match(multiSet[0].html,/scope="row".*Ana/);
assert.match(multiSet[1].html,/<span class="sp-home-player">Bia<\/span><span class="sp-home-player">Rafa/);
for (const summary of ['6-', '6-4 W.O.', '6-4 6-3 6-4 6-4 6-4 6-4', '6-4 ajuste 6-4']) {
  const html = renderHome('Ana', {...match, scoreSummary:summary});
  assert.doesNotMatch(html,/class="sp-home-score"|sp-home-winner|sp-home-loser/);
  assert.ok(html.includes('<p class="sp-home-score-fallback">' + summary + '</p>'));
  assert.equal(html.slice(html.indexOf('<section class="sp-home-section sp-home-casual"'), html.indexOf('<section class="sp-home-section sp-home-tournaments"')).replace(/<time\b[^>]*>[^<]*<\/time>/g, '').split(summary).length - 1,1);
}
const unknownSide = renderHome('Ana',{...match, players:[{name:'Bia',team:2,uid:'test'}],scoreSummary:'6-4'});
assert.match(unknownSide,/class="sp-home-score-fallback">6-4/);
assert.doesNotMatch(unknownSide,/sp-home-winner|sp-home-loser/);
const ambiguous = [
  { ...match, players:undefined, scoreSummary:'1-6', finishedAt:'2026-12-25' },
  { ...match, players:[{name:'Outra pessoa',uid:'outro',team:1}], scoreSummary:'2-6', finishedAt:'2026-12-24' },
  { ...match, players:[{name:'Ana',uid:'test',team:1},{name:'Ana',uid:'test',team:1}], scoreSummary:'3-6', finishedAt:'2026-12-23' },
];
const validHomonyms = { ...match, players:[{name:'Ana',uid:'test',team:1},{name:'Ana',uid:'outra',team:2}],
  scoreSummary:'6-5', finishedAt:'2026-12-22' };
assert.match(renderHome('Ana', [...ambiguous, validHomonyms]), /home-casual-date" datetime="2026-12-22"/);
assert.doesNotMatch(renderHome('Ana', ambiguous), /home-casual-date|sp-home-score/);

const tied = renderHome('Ana',{...match, winnerTeam:0, scoreSummary:'6-6'});
assert.match(tied,/class="sp-home-score"/);
assert.doesNotMatch(tied,/sp-home-winner|sp-home-loser/);

const previousTimezone = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
try {
  const start = '2026-12-26T00:15:00.000Z';
  const end = '2026-12-26T02:30:00.000Z';
  function matchTime(record, lang) {
    const html = renderHome('Ana', {...match, scoreSummary:'6-4', sport:'Beach Tennis', ...record}, lang);
    return html.match(/<time[^>]+datetime="([^"]+)">([^<]+)<\/time>/)?.slice(1);
  }
  assert.deepEqual(matchTime({startedAt:start, finishedAt:end}), [start, '25/12/2026 às 21:15']);
  assert.deepEqual(matchTime({startedAt:start, finishedAt:end}, 'en'), [start, '12/25/2026 at 09:15 PM']);
  assert.deepEqual(matchTime({startedAt:null, finishedAt:end}), [end, 'Encerrada em 25/12/2026 às 23:30']);
  assert.deepEqual(matchTime({startedAt:'2026-12-25T21:15:00', finishedAt:end}), [end, 'Encerrada em 25/12/2026 às 23:30']);
  assert.deepEqual(matchTime({startedAt:'2026-12-27T08:00:00Z', finishedAt:end}), [end, 'Encerrada em 25/12/2026 às 23:30']);
  assert.deepEqual(matchTime({finishedAt:Date.parse(end)}), [end, 'Encerrada em 25/12/2026 às 23:30']);
  assert.deepEqual(matchTime({finishedAt:'2026-12-26'}), ['2026-12-26', '26/12/2026']);
  assert.equal(matchTime({finishedAt:'2026-02-30', createdAt:end}), undefined);
  const latest = renderHome('Ana', [
    {...match, scoreSummary:'1-6', finishedAt:'data inválida'},
    {...match, scoreSummary:'3-6', finishedAt:'2026-12-24'},
    {...match, scoreSummary:'6-4', startedAt:start, finishedAt:end},
  ]);
  assert.match(latest, /home-casual-date" datetime="2026-12-26T00:15:00.000Z"/);
  assert.match(latest, /aria-describedby="home-casual-result home-casual-date"/);
} finally {
  if (previousTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = previousTimezone;
}

// Exercita o carregamento real da presença sem depender de rede ou relógio real.
const casualStart = dashboard.indexOf('function _spHomeRecordedDate');
const casualEnd = dashboard.indexOf('function _spHomeRender(',casualStart);
async function checkCasualRefresh() {
  const base = {matchType:'casual',matchId:'casual-1',finishedAt:'2026-12-20T10:20:00Z',
    playerUids:['u'],scoreSummary:'6-3',winnerTeam:1,players:[{team:1,uid:'u'},{team:2,uid:'opponent'}]};
  const mocks = new Function('window','_t','localStorage',dashboard.slice(casualStart,casualEnd) +
    '\nreturn {_spHomeAttachCasual,_spHomeChooseCasual};');
  for (const mode of ['remote','local-newer','empty','failure','permission-denied','navigated','account-changed','element-replaced']) {
    let resolve, reject, calls=0, nameReads=[];
    const pending = new Promise((ok,fail) => { resolve=ok; reject=fail; });
    const attributes = new Map();
    const detail = {isConnected:true,innerHTML:'initial',closest:() => ({querySelector:() => ({
      setAttribute:(key,value)=>attributes.set(key,value), removeAttribute:key=>attributes.delete(key)
    })})};
    const users = {u:'Ana',opponent:'Bia'};
    const window = {CasualStatsCore,AppStore:{currentUser:{uid:'u'}},location:{hash:'#dashboard'},_safeHtml:String,
      FirestoreDB:{db:{},loadUserMatchHistory:(uid,opts)=>{
        assert.equal(uid,'u');
        assert.deepEqual(opts,{matchType:'casual',skipProfilePreload:true});
        calls++;return pending;
      }},
      _nameForUid:uid=>users[uid] || '',
      _preloadUserProfiles:async uids=>nameReads.push(uids)
    };
    const local = mode==='local-newer' ? [{...base,finishedAt:'2026-12-20T14:00:00+02:00',
      scoreSummary:'6-4'}] : [];
    const { _spHomeAttachCasual, _spHomeChooseCasual } = mocks(window,(k,v)=>k + (v?.winner || ''),
      {getItem:()=>JSON.stringify(local)});
    const root={querySelector:()=>detail};
    _spHomeAttachCasual(root,'u');
    _spHomeAttachCasual(root,'u');
    await new Promise(setImmediate);
    assert.equal(calls,1);
    if(mode==='navigated') window.location.hash='#profile';
    if(mode==='account-changed') window.AppStore.currentUser.uid='u2';
    if(mode==='element-replaced') detail.isConnected=false;
    if(mode==='failure') reject(new Error('offline'));
    else resolve(mode==='permission-denied' ? null : mode==='empty' ? [] :
      [
        {...base,matchId:'not-mine',playerUids:['other'],finishedAt:'2026-12-20T12:05:00Z'},
        {...base,players:[{team:1,uid:'u'},{team:2,uid:'u'}],finishedAt:'2026-12-20T12:10:00Z',scoreSummary:'2-6'},
        {...base,players:undefined,finishedAt:'2026-12-20T12:30:00Z',scoreSummary:'0-6'},
        base
      ]);
    await new Promise(setImmediate);
    if (['navigated','account-changed','element-replaced'].includes(mode)) assert.equal(detail.innerHTML,'initial');
    else if (['failure','permission-denied'].includes(mode)) assert.match(detail.innerHTML,/home2027.casualUnavailable/);
    else if (mode==='empty') assert.match(detail.innerHTML,/home2027.noMatch/);
    else {
      assert.match(detail.innerHTML,/Ana/);
      assert.match(detail.innerHTML,/Bia/);
      assert.equal(attributes.get('aria-describedby'),'home-casual-result home-casual-date');
      assert.match(detail.innerHTML,mode==='local-newer'?/>4<\//:/>3<\//);
      assert.deepEqual(nameReads,[['u','opponent']]);
    }
    const withName={...base,players:[{team:2,uid:'opponent',name:'Bia'}]};
    const remoteElsewhere={...base,matchId:'different'};
    assert.equal(_spHomeChooseCasual(withName,remoteElsewhere).players[1].name,undefined);
    assert.equal(_spHomeChooseCasual(withName,base).players[1].name,'Bia');
  }
}
const fullPreloadStart = dashboard.indexOf('  var _dashNamesReady =');
const fullPreloadEnd = dashboard.indexOf('  if (typeof _preloadPlayerPhotos',fullPreloadStart);
async function checkNamePriority() {
  const calls = [];
  let resolveVisible, attached=true;
  const script = dashboard.slice(fullPreloadStart,fullPreloadEnd) + '\nreturn _dashOtherProfiles;';
  const run = new Function('window','_dashHydrateNames','_dashNamesCurrent','_dashProfileUids','_dashOtherProfiles',script);
  const result = run({_preloadUserProfiles:uids=>calls.push(uids)},()=>{
    calls.push('visible');
    return new Promise(resolve=>{resolveVisible=resolve;});
  },()=>attached,()=>['all']);
  assert.deepEqual(calls,['visible']);
  attached=false;
  resolveVisible();
  await result;
  assert.deepEqual(calls,['visible']);
}
Promise.all([checkCasualRefresh(),checkNamePriority()]).then(()=>{
  console.log('✓ Dashboard: histórico remoto e local, isolamento de sessão e prioridade dos nomes');
}).catch(error=>{console.error(error);process.exitCode=1;});

const presenceStart = dashboard.indexOf('var _spHomePresenceEntries');
const presenceEnd = dashboard.indexOf('window._spHomeJoin', presenceStart);
const storeSource = read('js/store.js');
const escapeStart = storeSource.indexOf('window._safeHtml = function(str)');
const escapeEnd = storeSource.indexOf('\n};', escapeStart) + 3;
assert.ok(escapeStart >= 0 && escapeEnd > escapeStart);
const safeHtml = new Function('window', storeSource.slice(escapeStart, escapeEnd) + '\nreturn window._safeHtml;')({});
assert.equal(safeHtml(`"&<>'`), '&quot;&amp;&lt;&gt;&#039;');

async function checkHomePresence() {
  for (const mode of ['failure', 'timeout', 'success', 'detached', 'ready', 'empty', 'late', 'switched-user', 'no-favorite', 'muted']) {
    const target = {isConnected:true, textContent:'', innerHTML:''};
    const root = {querySelector:() => target};
    const user = {uid:'u', preferredLocations: mode === 'no-favorite' ? [null, { name: '  ' }] :
      [null, {name:50}, {name:'  ', label:'Clube <Azul> — Rua X', placeId:'local-"preferido'}, {name:'Outro Clube'}]};
    const active = () => [{uid:'u',placeId:'p',venueName:'Quadra',type:'checkin',startsAt:Date.now()-1000,endsAt:Date.now()+10000}];
    if (mode === 'muted') user.presenceMuteUntil = Date.now() + 60000;
    let timeout, finish, reads=0;
    const win = {location:{hash:'#dashboard'}, AppStore:{currentUser:user},
      _cleanVenueName: value => value.split(' — ')[0].trim(),
      _safeHtml: safeHtml,
      addEventListener() {}, PresenceDB:{db:{}, loadMyActive:() => {
        reads++;
        if (mode === 'failure') return Promise.reject(new Error('offline'));
        if (['timeout','detached','late','switched-user'].includes(mode)) return new Promise(resolve => {finish=resolve;});
        return Promise.resolve(['empty','no-favorite'].includes(mode) ? [] : active());
      }}};
    const run = new Function('window','_t','setTimeout','clearTimeout',
      dashboard.slice(presenceStart,presenceEnd) + '; return _spHomeLoadPresence;');
    const load = run(win, k => k, fn => { timeout = fn; return 1; }, () => {});
    if (mode === 'ready') delete win.PresenceDB.db;
    load(root,user);
    if (mode !== 'no-favorite') {
      assert.match(target.innerHTML,/Clube &lt;Azul&gt;.*home2027.preferredVenue/);
      assert.match(target.innerHTML,/data-vlogo-pid="local-&quot;preferido"/);
      assert.doesNotMatch(target.innerHTML,/Outro Clube|Rua X|<Azul>/);
    }
    if (mode === 'ready') { win.PresenceDB.db = {}; timeout(); }
    await new Promise(resolve => setImmediate(resolve));
    if (mode === 'detached') target.isConnected = false;
    if (mode === 'late') { win.location.hash = '#explore'; finish(active()); }
    if (mode === 'switched-user') {
      win.AppStore.currentUser = {uid:'outra-conta', preferredLocations:[{name:'Outro perfil'}]};
      finish(active());
    }
    if (mode === 'timeout' || mode === 'detached') timeout();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads,mode === 'muted' ? 0 : 1);
    if (mode === 'failure' || mode === 'timeout') assert.match(target.innerHTML,/preferredVenue.*unavailable/);
    if (mode === 'success' || mode === 'ready') {
      assert.match(target.innerHTML,/Quadra/);
      assert.doesNotMatch(target.innerHTML,/preferredVenue/);
    }
    if (['empty','late','detached','switched-user'].includes(mode)) {
      assert.match(target.innerHTML,/preferredVenue/);
      assert.doesNotMatch(target.innerHTML,/Quadra|noPresence|unavailable|Outro perfil/);
    }
    if (mode === 'muted') assert.match(target.innerHTML,/preferredVenue.*muted/);
    if (mode === 'no-favorite') assert.equal(target.textContent,'home2027.noPresence');
  }
}
async function checkProfileAfterPresence() {
  for (const mode of ['empty', 'active', 'navigated']) {
    const target = {isConnected:true, textContent:'', innerHTML:''};
    const root = {querySelector:() => target};
    const profile = {uid:'u', preferredLocations:[]};
    let listener, reads=0;
    const doc = {addEventListener(name, fn) {
      assert.equal(name,'scoreplace:profile-loaded');
      listener=fn;
    },querySelector() {return target;}};
    const win = {location:{hash:'#dashboard'}, AppStore:{currentUser:profile},
      _safeHtml:String, addEventListener(){}, PresenceDB:{db:{}, loadMyActive() {
        reads++;
        return Promise.resolve(mode === 'active' ? [{uid:'u',placeId:'p',venueName:'Quadra ativa',
          type:'checkin',startsAt:Date.now()-1000,endsAt:Date.now()+10000}] : []);
      }}};
    const load = new Function('window','document','_t','setTimeout','clearTimeout',
      dashboard.slice(presenceStart,presenceEnd) + '; return _spHomeLoadPresence;')(
        win,doc,k=>k,()=>1,()=>{});
    load(root,profile);
    await new Promise(resolve=>setImmediate(resolve));
    assert.doesNotMatch(target.innerHTML,/Local salvo|preferredVenue/);
    win.AppStore.currentUser = {...profile,preferredLocations:[{name:'Local salvo'}]};
    listener({detail:{uid:'outro'}});
    listener({detail:{uid:'u',error:true}});
    assert.doesNotMatch(target.innerHTML,/Local salvo/);
    if (mode === 'navigated') win.location.hash = '#explore';
    listener({detail:{uid:'u'}});
    assert.equal(reads,1);
    if (mode === 'empty') assert.match(target.innerHTML,/Local salvo.*preferredVenue/);
    if (mode === 'active') {
      assert.match(target.innerHTML,/Quadra ativa/);
      assert.match(target.innerHTML,/data-vlogo-pid="p"/);
      assert.doesNotMatch(target.innerHTML,/Local salvo/);
    }
    if (mode === 'navigated') assert.doesNotMatch(target.innerHTML,/Local salvo/);
  }
}
checkHomePresence().then(checkProfileAfterPresence).catch(err => { console.error(err); process.exit(1); });
for (const section of dashboard.matchAll(/<a class="sp-home-section[\s\S]*?<\/a>/g)) {
  assert.equal((section[0].match(/<a\s/g) || []).length, 1, 'seção sem links aninhados');
}

assert.match(renderHome("Ana", undefined, "en"), /aria-label="Contact the developer"/);
