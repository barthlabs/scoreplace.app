'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
const dashboard = read('js/views/dashboard.js');
const entry = dashboard.slice(dashboard.indexOf('<section class="sp-dashboard-entry'), dashboard.indexOf('</section>`;') + '</section>'.length);
assert.ok(entry.includes('href="#meus-torneios"'));
assert.ok(entry.includes('btn-create-tournament-in-box'));
assert.ok(entry.includes('window._openCasualMatch'));
assert.ok(entry.includes('href="#presence"'));
assert.ok(!entry.includes('hero-box'));
assert.equal((entry.match(/class="sp-dashboard-section(?: |")/g) || []).length, 3);
assert.equal((entry.match(/sp-dashboard-section-actions/g) || []).length, 3);
assert.equal((entry.match(/<h3 /g) || []).length, 3);
assert.ok(entry.indexOf('dash-casual-title') < entry.indexOf('dash-tournaments-title'));
assert.ok(entry.indexOf('dash-tournaments-title') < entry.indexOf('dash-presence-title'));
assert.match(entry, /sp-dashboard-section-header[\s\S]*btn-create-tournament-in-box[\s\S]*<\/header>/);
assert.ok(!entry.includes('btn-scan-qr'));
assert.ok(!entry.includes('btn-support-pix'));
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
console.log('✓ Entrada simplificada, presença e ações do perfil');

const vm = require('vm');
const begin = dashboard.indexOf('window._dashboardParticipatedTournamentsHtml = function');
const end = dashboard.indexOf('\n};', begin) + 3;
const context = { window: { AppStore: { getMyParticipations: () => [
  {id:'old', name:'Antigo', startDate:'2024-01-01'},
  {id:'new', name:'<Novo>', startDate:'2025-01-01'},
  {id:'new', name:'Duplicado', startDate:'2025-01-01'}
] } } };
vm.runInNewContext(dashboard.slice(begin, end), context);
const preview = context.window._dashboardParticipatedTournamentsHtml();
assert.ok(preview.indexOf('&lt;Novo&gt;') < preview.indexOf('Antigo'));
assert.ok(preview.includes('#tournaments/new') && !preview.includes('Duplicado'));
