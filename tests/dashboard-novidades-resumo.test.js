'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('js/views/dashboard.js', 'utf8');
const start = src.indexOf('function _novCard(it)');
const end = src.indexOf('\n      const expiresAt', start);
assert.ok(start >= 0 && end > start);
let opts, phaseTournament;
const context = {
  _spCard: () => '',
  _elabFaseLabel: () => 'Grupo A',
  _dashboardResultPhase: (t) => { phaseTournament = t; return 'Classificatória'; },
  window: {
    _matchCardResultTimestamp: m => m.resultAt || null,
    renderMatchCard: (m, a, b, n, c, d, options) => { opts = options; return '<article></article>'; }
  }
};
const card = vm.runInNewContext('(' + src.slice(start, end).trim() + ')', context);
const tournament = { id:'T' };
function check(m, pendente, final) {
  card({ m, pendente, tId:'T', tRef:tournament, at:123, phase:'Classificatória', roundLabel:'Rodada 1', groupLabel:'Grupo 2' });
  assert.equal(opts.resultSummary, final);
  assert.equal(opts.tournamentNews.at, 123);
  assert.equal(opts.tournamentNews.phase, 'Classificatória');
  assert.equal(opts.tournamentNews.round, 'Rodada 1');
  assert.equal(opts.tournamentNews.group, 'Grupo 2');
  if (final) assert.equal(phaseTournament, tournament);
}
check({ winner:'A', resultAt:123 }, false, true);
check({ winner:'A' }, false, true);
check({ wo:true, resultAt:123 }, false, true);
check({ scoreP1:3 }, false, false);
check({ pendingResult:{} }, true, false);
console.log('✓ novidades distinguem resultados, W.O., parciais e pendentes');
