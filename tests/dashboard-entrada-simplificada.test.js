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
assert.equal((entry.match(/<svg /g) || []).length, 3);
assert.ok(entry.includes('sp-home-wide') && entry.indexOf('home-casual-title') < entry.indexOf('home-tournaments-title') && entry.indexOf('home-tournaments-title') < entry.indexOf('home-presence-title'));
assert.ok(entry.includes('sp-home-score') && entry.includes('data-home-presence'));
assert.ok(!entry.includes('sp-home-actions') && entry.includes('href="#presence"'));
assert.ok(!entry.includes('<button') && !entry.includes('sp-home-actions'));
assert.ok(entry.includes('sp-home-winner') && entry.includes('sp-home-loser') && entry.includes('home-casual-result'));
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
for (const action of ['data-profile-qr', 'data-profile-dev', 'href="#support"']) assert.ok(profile.includes(action));
const hub = dashboard.slice(dashboard.indexOf('    ${typeof window._renderBackHeader'), dashboard.indexOf('<!-- ⛔ 2.1.13'));
assert.ok(hub.includes("_renderBackHeader({ href: '#dashboard' })"));
assert.ok(hub.includes('Criar novo torneio</button>') && hub.includes("openModal('modal-quick-create')"));
console.log('✓ Entrada simplificada, presença e ações do perfil');

// Exercita o carregamento real da presença sem depender de rede ou relógio real.
const presenceStart = dashboard.indexOf('var _spHomePresenceEntries');
const presenceEnd = dashboard.indexOf('window._spHomeJoin', presenceStart);
async function checkHomePresence() {
  for (const mode of ['failure', 'timeout', 'success', 'detached', 'ready']) {
    const target = {isConnected:true, textContent:'', innerHTML:''};
    const root = {querySelector:() => target};
    const user = {uid:'u'};
    let timeout;
    const win = {location:{hash:'#dashboard'}, AppStore:{currentUser:user},
      _safeHtml:String, addEventListener() {}, PresenceDB:{db:{}, loadMyActive:() => {
        if (mode === 'failure') return Promise.reject(new Error('offline'));
        if (mode === 'timeout' || mode === 'detached') return new Promise(() => {});
        const now = Date.now();
        return Promise.resolve([{uid:'u',placeId:'p',venueName:'Quadra',type:'checkin',startsAt:now-1000,endsAt:now+10000}]);
      }}};
    const run = new Function('window','_t','setTimeout','clearTimeout',
      dashboard.slice(presenceStart,presenceEnd) + '; return _spHomeLoadPresence;');
    const load = run(win, k => k, fn => { timeout = fn; return 1; }, () => {});
    if (mode === 'ready') delete win.PresenceDB.db;
    load(root,user);
    if (mode === 'ready') { win.PresenceDB.db = {}; timeout(); }
    await new Promise(resolve => setImmediate(resolve));
    if (mode === 'detached') target.isConnected = false;
    if (mode === 'timeout' || mode === 'detached') timeout();
    await new Promise(resolve => setImmediate(resolve));
    if (mode === 'failure' || mode === 'timeout') assert.equal(target.textContent,'home2027.unavailable');
    if (mode === 'success' || mode === 'ready') assert.match(target.innerHTML,/Quadra/);
    if (mode === 'detached') assert.equal(target.textContent,'home2027.loading');
  }
}
checkHomePresence().catch(err => { console.error(err); process.exit(1); });
for (const section of dashboard.matchAll(/<a class="sp-home-section[\s\S]*?<\/a>/g)) {
  assert.equal((section[0].match(/<a\s/g) || []).length, 1, 'seção sem links aninhados');
}
