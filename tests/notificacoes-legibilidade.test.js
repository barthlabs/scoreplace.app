'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
const view = read('js/views/notifications-view.js');
const css = read('css/components.css');
const tokens = JSON.parse(read('design/scoreplace-tokens.json'));
function colorValue(rule, property) {
  const declaration = rule.split(';').map(s=>s.trim()).find(s=>s.startsWith(property+':'));
  assert.ok(declaration, property);
  const value=declaration.slice(property.length+1).trim();
  const token = value.match(/^var\((--ds-[\w-]+)\)$/);
  return token ? tokens[token[1]] : value;
}
function hex6(value) {
  const h = value.replace(/^#/, '');
  return h.length === 3 ? h.split('').map(c=>c+c).join('') : h;
}
assert.ok(view.includes('sp-notification-content') && view.includes('sp-notification-actions'));
assert.ok(view.includes('btn btn-sm sp-notification-action'));
assert.ok(!view.includes('<button class="btn btn-sm" style='), 'ações usam o componente legível');
for (const kind of ['success','danger','whatsapp','attention']) {
  assert.ok(view.includes('sp-notification-action--' + kind));
  const rule = css.match(new RegExp('\\.btn\\.sp-notification-action--' + kind + '\\s*\\{([^}]+)\\}'))[1];
  const bg = hex6(colorValue(rule, 'background'));
  const fg = hex6(kind === 'attention' ? tokens['--ds-action-attention-text'] : tokens['--ds-notification-action-text']);
  const a = luminance(bg), b = luminance(fg);
  assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5, kind);
}
assert.match(css, /\.sp-notification-content\s*\{[^}]*flex-wrap:wrap/);
const rule = css.match(/\.btn\.sp-notification-action\s*\{([^}]+)\}/)[1];
assert.equal(hex6(colorValue(rule, 'color')), 'ffffff');
const baseBg = hex6(colorValue(rule, 'background'));
function luminance(hex) {
  const c = hex.match(/../g).map(x => parseInt(x,16)/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return .2126*c[0]+.7152*c[1]+.0722*c[2];
}
assert.ok(1.05/(luminance(baseBg)+.05) >= 4.5);
assert.match(css, /\.sticky-back-header\s*\{\s*padding-top:4px;\s*padding-bottom:4px;/);
console.log('✓ Notificações compactas, contraste e cabeçalho de retorno');

assert.ok(css.includes('.btn.sp-notification-action:not([class*="sp-notification-action--"]):hover'));
assert.match(css, /\.btn\.sp-notification-action--attention:hover\s*\{ background:var\(--ds-action-attention-hover\); color:var\(--ds-action-attention-text\);/);
assert.ok((luminance(hex6(tokens['--ds-action-attention-hover']))+.05)/(luminance(hex6(tokens['--ds-action-attention-text']))+.05) >= 4.5);

assert.ok(view.includes("(_waIsMatch ? ' sp-notification-action--whatsapp' : '')"));
assert.ok(!view.includes('var _waBg'));

assert.ok(!view.includes('sp-notification-action--action'));

const score = read('src/domain/notification-score.ts');
assert.ok(score.includes('sp-notif-score') && score.includes('sp-notif-set-win'));
assert.ok(view.includes('var lines = String(message).split'));
for (const key of ['--ds-score-win','--ds-score-loss','--ds-score-text','--ds-score-label']) {
  const a=luminance(hex6(tokens[key])), b=luminance(hex6(tokens['--ds-score-surface']));
  assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5, key);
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
