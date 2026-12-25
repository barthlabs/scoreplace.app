'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('js/views/dashboard.js', 'utf8');
const start = src.indexOf('function _novCard(it, cabecalhoInline)');
const end = src.indexOf('\n      // ⚠️ v1.8.67: A MESMA GRADE', start);
assert.ok(start >= 0 && end > start);
let opts, phaseTournament;
const context = {
  _agoLabel: () => 'há 1 dia', _spCard: () => '', _sf: String,
  _elabFaseLabel: () => 'Grupo A',
  _dashboardResultPhase: (t) => { phaseTournament = t; return 'Classificatória'; },
  window: {
    _matchCardResultTimestamp: m => m.resultAt || null,
    renderMatchCard: (m, a, b, n, c, d, options) => { opts = options; return '<article></article>'; }
  }
};
const card = vm.runInNewContext('(' + src.slice(start, end).trim() + ')', context);
const tournament = { id:'T' };
function check(m, pendente, final, relative) {
  const html = card({ m, pendente, tId:'T', tRef:tournament, at:1 }, '');
  assert.equal(opts.resultSummary, final);
  assert.equal(html.includes('há 1 dia'), relative);
  if (final) assert.equal(phaseTournament, tournament);
}
check({ winner:'A', resultAt:123 }, false, true, false);
check({ winner:'A' }, false, true, true);
check({ wo:true, resultAt:123 }, false, true, false);
check({ scoreP1:3 }, false, false, true);
check({ pendingResult:{} }, true, false, true);
console.log('✓ novidades distinguem resultados, W.O., parciais e pendentes');
