'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// Expõe o estado privado apenas no contexto isolado do teste.
const source = fs.readFileSync('js/views/venues.js', 'utf8').replace(
  '  window.renderVenues = function(container, deepLinkPlaceId) {',
  '  window.__testVenue = { state: state, render: renderResults };\n  window.renderVenues = function(container, deepLinkPlaceId) {'
);
let focused = false;
const summary = { focus() { focused = true; } };
const box = { innerHTML: '', querySelector: () => summary };
const document = {
  activeElement: null, getElementById: id => id === 'venues-results' ? box : null,
  querySelectorAll: () => [], querySelector: () => null
};
const window = { _venueLogoSrc: () => '', _safeHtml: s => String(s), _spCor: s => s, AppStore: {} };
vm.runInNewContext(source, { window, document, localStorage: { getItem: () => null }, console, setTimeout, clearTimeout });
const { state, render } = window.__testVenue;
state.location = 'São Paulo'; state.center = null;
state.results = []; state.googleResults = [{ name: 'Clube Google' }];
render();
assert.match(box.innerHTML, /id="venues-google-disclosure" class="sp-disclosure"[^>]* open/);
state.results = [{ _id: 'r', name: 'Clube cadastrado' }];
render();
assert.doesNotMatch(box.innerHTML, /id="venues-google-disclosure" class="sp-disclosure"[^>]* open/);
window._venuesChooseGoogleDisclosure({ open: false });
document.activeElement = { matches: () => true };
render();
assert.match(box.innerHTML, /id="venues-google-disclosure" class="sp-disclosure"[^>]* open/);
assert.equal(focused, true);
state.location = 'Rio de Janeiro'; document.activeElement = null;
render();
assert.doesNotMatch(box.innerHTML, /id="venues-google-disclosure" class="sp-disclosure"[^>]* open/);
state.googleResults = []; state.googleLoading = true;
render();
assert.match(box.innerHTML, /Buscando sugestões/);
assert.doesNotMatch(box.innerHTML, /id="venues-google-disclosure"/);
console.log('✓ sugestões de locais: padrão, contexto, foco e carregamento');
