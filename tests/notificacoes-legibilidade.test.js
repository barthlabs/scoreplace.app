'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
const view = read('js/views/notifications-view.js');
const css = read('css/components.css');
assert.ok(view.includes('sp-notification-content') && view.includes('sp-notification-actions'));
assert.ok(view.includes('btn btn-sm sp-notification-action'));
assert.ok(!view.includes('<button class="btn btn-sm" style='), 'ações usam o componente legível');
for (const kind of ['success','danger','whatsapp','attention']) {
  assert.ok(view.includes('sp-notification-action--' + kind));
  const rule = css.match(new RegExp('\\.btn\\.sp-notification-action--' + kind + '\\s*\\{([^}]+)\\}'))[1];
  const bg = rule.match(/background:#([0-9a-f]{6})/)[1];
  const fg = kind === 'attention' ? '312000' : 'ffffff';
  const a = luminance(bg), b = luminance(fg);
  assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5, kind);
}
assert.match(css, /\.sp-notification-content\s*\{[^}]*flex-wrap:wrap/);
const rule = css.match(/\.btn\.sp-notification-action\s*\{([^}]+)\}/)[1];
assert.match(rule, /color:#fff/);
const baseBg = rule.match(/background:#([0-9a-f]{6})/)[1];
function luminance(hex) {
  const c = hex.match(/../g).map(x => parseInt(x,16)/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return .2126*c[0]+.7152*c[1]+.0722*c[2];
}
assert.ok(1.05/(luminance(baseBg)+.05) >= 4.5);
assert.match(css, /\.sticky-back-header\s*\{\s*padding-top:4px;\s*padding-bottom:4px;/);
console.log('✓ Notificações compactas, contraste e cabeçalho de retorno');

assert.ok(css.includes('.btn.sp-notification-action:not([class*="sp-notification-action--"]):hover'));
assert.match(css, /\.btn\.sp-notification-action--attention:hover\s*\{ background:#eab308; color:#312000;/);
assert.ok((luminance('eab308')+.05)/(luminance('312000')+.05) >= 4.5);

assert.ok(view.includes("(_waIsMatch ? ' sp-notification-action--whatsapp' : '')"));
assert.ok(!view.includes('var _waBg'));

assert.ok(!view.includes('sp-notification-action--action'));

assert.ok(view.includes('sp-notif-score') && view.includes('sp-notif-set-win'));
assert.ok(view.includes('var lines = String(message).split'));
for (const color of ['86efac','fda4af','ffffff']) {
  assert.ok((luminance(color)+.05)/(luminance('123b58')+.05) >= 4.5, color);
}

const vm = require('vm');
const model = read('js/views/bracket-model.js');
const start = model.indexOf('  window._matchWinnerSide = function');
const fullCanonical = model.slice(start, model.indexOf('\n  };', start) + 5);
const helper = view.slice(view.indexOf('    function _notifWinnerSide'), view.indexOf('    function _scoreboardHtml'));
const ctx = {window:{}};
vm.runInNewContext(fullCanonical + '\n' + helper, ctx);
assert.equal(ctx._notifWinnerSide({p1:'A',p2:'B',winner:'p1',sets:[{p1:6,p2:2}]}), 1);
assert.equal(ctx._notifWinnerSide({p1:'A',p2:'B',winner:'Nome antigo',sets:[{p1:2,p2:6}]}), 2);
