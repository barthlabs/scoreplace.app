'use strict';
const assert = require('node:assert/strict');
const { window: W } = require('./render-harness');
const m = { id:'M1', p1:'Ana / Bia', p2:'Clara / Duda', officialGameNumber:12,
  winner:'Ana / Bia', scoreP1:6, scoreP2:3, resultAt:Date.UTC(2026,11,20,19,5) };
const t = { id:'T1', name:'Teste', sport:'Beach Tennis', participants:[], matches:[m] };
W.AppStore.tournaments = [t];
W._currentBracketTournament = t;
W._currentBracketTournamentId = t.id;
const card = W.renderMatchCard(m, false, t.id, 12, false, null, {
  readOnly:true, dashConsensus:true, dashboardPresentation:true, resultSummary:true, resultPhase:'Eliminatória'
});
assert.match(card, /Jogo 12/i);
assert.match(card, /sp-result-phase[^>]*>Eliminatória/);
assert.match(card, /sp-result-date[^>]*>Jogado em/);
assert.ok(card.indexOf('sp-result-date') > card.indexOf('sp-mc-team-row'));
assert.equal((card.match(/Jogado em/g) || []).length, 1);
const normal = W.renderMatchCard(m, false, t.id, 12, false, null, { readOnly:true, dashboardPresentation:true });
assert.doesNotMatch(normal, /sp-result-date|sp-result-phase/);
console.log('✓ cabeçalho e rodapé de Últimos resultados preservam os outros cards');
