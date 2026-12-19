'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('js/views/bracket-ui.js', 'utf8');
const start = source.indexOf('function _refreshResolvedTieOperations(tId) {');
const end = source.indexOf('function _rerenderBracket(tId, anchorMatchId) {', start);
assert(start > 0 && end > start);
const renderBody = source.slice(end, source.indexOf('window._rerenderBracket =', end));
assert(renderBody.indexOf('renderBracket(container, tId, !!inlineContainer)') >= 0 &&
  renderBody.indexOf('_refreshResolvedTieOperations(tId)') >
  renderBody.indexOf('renderBracket(container, tId, !!inlineContainer)'),
  'o render após confirmar também sincroniza Placares pendentes');

const decision = { status:'complete', reason:'referee-in-person-choice', selectedKey:'name:ronaldo' };
const tournament = { id:'torneio', currentPhaseIndex:0,
  phaseTieDecisions:{ '0':{ grupo3:decision } } };
const cards = [{
  getAttribute:name => name === 'data-operations-open-tie' ? 'grupo3' : null,
  closest:() => ({ getAttribute:() => 'torneio' })
}];
let refreshed = 0;
const app = {
  _findTournamentById:() => tournament,
  _bracketOperationsRefresh:received => {
    assert.equal(received, tournament);
    refreshed++;
  }
};
const document = { querySelectorAll:() => cards };
const refresh = new Function('window', 'document', source.slice(start, end) +
  '\nreturn _refreshResolvedTieOperations;')(app, document);

refresh('torneio');
assert.equal(refreshed, 1, 'o sorteio confirmado retira o card no mesmo render');
decision.status = 'pending';
decision.reason = 'awaiting-referee-draw';
refresh('torneio');
assert.equal(refreshed, 1, 'outro sorteio realmente pendente permanece');
decision.status = 'complete';
cards[0].closest = () => ({ getAttribute:() => 'outro-torneio' });
refresh('torneio');
assert.equal(refreshed, 1, 'a faixa de outro torneio não é alterada');
console.log('✓ sorteio confirmado sincroniza Placares pendentes sem navegação');
