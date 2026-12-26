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
assert.ok(!entry.includes('hamburger') && !entry.includes('notif-bell'));
// Texto das superfícies azuis precisa manter contraste nos dois temas.
const css = read('css/components.css');
const luminance = hex => {
  const rgb = hex.match(/\w\w/g).map(v => parseInt(v, 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
};
const token = name => css.match(new RegExp('--home-' + name + ':(#[0-9a-f]{6})', 'i'))[1].slice(1);
for (const background of ['blue-start', 'blue-end']) {
  const a = luminance(token('ink')), b = luminance(token(background));
  assert.ok((Math.max(a,b) + .05) / (Math.min(a,b) + .05) >= 4.5, 'contraste do texto');
}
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
