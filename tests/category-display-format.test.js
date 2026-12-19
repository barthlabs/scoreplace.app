'use strict';
const assert = require('node:assert/strict');
const window = require('./render-harness').window;
window.ScoreplacePhaseCallOrder = require('../js/domain/phase-call-order.js');

assert.equal(window._displayCategoryName('Fem C- D+'), 'Fem D+/C-');
assert.equal(window._displayCategoryName('Masc C- D+'), 'Masc D+/C-');
assert.equal(window._displayCategoryName('Fem B+ A'), 'Fem B+/A');
assert.equal(window._displayCategoryName('Fem D-'), 'Fem D-');
assert.equal(window._displayCategoryName('Misto Aleat. C+'), 'Misto C+');
console.log('✓ rótulos de categoria na ficha: gênero, faixa inferior/superior e categoria única');
