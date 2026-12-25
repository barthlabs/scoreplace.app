'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
const dashboard = read('js/views/dashboard.js');
const entry = dashboard.slice(dashboard.indexOf('<section class="hero-box sp-home-hero'), dashboard.indexOf('</section>`;') + '</section>'.length);
assert.ok(entry.includes('href="#meus-torneios"'));
assert.ok(entry.includes('window._openCasualMatch'));
assert.ok(entry.includes('href="#presence"'));
assert.equal((entry.match(/class="sp-home-action /g) || []).length, 3);
assert.equal((entry.match(/<svg /g) || []).length, 3);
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
