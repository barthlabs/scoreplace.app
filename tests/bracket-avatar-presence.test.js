'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const source = fs.readFileSync('js/views/bracket.js', 'utf8');
assert.match(source, /function _teamAvatarHtml\([^\n]*dashboardPresentation/);
assert.match(source, /!dashboardPresentation && _presenceIdentityResolved && \(showIndividualCheckIn \|\| _isPresent\)/,
  'dashboard não renderiza ponto de presença; contexto operacional mantém o indicador');
assert.match(source, /!dashboardPresentation && canCheckIn && t && t\.id && _presenceIdentityResolved/,
  'dashboard não renderiza botão de ação de presença');
assert.match(source, /_presencaImporta, _dashboardPresentation, _tournamentNews\)/,
  'renderMatchCard propaga o contexto da dashboard aos avatares dos dois lados');
const start = source.indexOf('if (!window._bracketPresenceClickInstalled');
const end = source.indexOf('/* ── LINHA DE TEMPO DO JOGO', start);
assert(start > 0 && end > start);

const renderWindow = require('./render-harness').sandbox.window;
const renderTournament = { id:'dashboard-presence-context', format:'Liga', scoring:{type:'simple'},
  courtCount:1, courtNames:['Quadra 4'], checkedIn:{}, matches:[] };
renderWindow.AppStore = { currentUser:{uid:'organizer'}, tournaments:[renderTournament] };
renderWindow._findTournamentById = () => renderTournament;
renderWindow._souOrganizador = () => true;
const disputed = { id:'dashboard-dispute', p1:'Ana', p2:'Bia', court:'Quadra 4',
  pendingResult:{disputed:true,proposedByName:'Ana',proposedAt:Date.now(),scoreP1:2,scoreP2:6} };
const called = { id:'dashboard-called', p1:'Ana', p2:'Bia', court:'Quadra 4',
  courtCalledAt:new Date().toISOString() };
const dashboardDispute = renderWindow.renderMatchCard(disputed, false, renderTournament.id, 1,
  false, null, {dashboardPresentation:true});
const operationalDispute = renderWindow.renderMatchCard(disputed, false, renderTournament.id, 1);
const dashboardCalled = renderWindow.renderMatchCard(called, false, renderTournament.id, 2,
  false, null, {dashboardPresentation:true});
const operationalCalled = renderWindow.renderMatchCard(called, false, renderTournament.id, 2);
assert.match(dashboardDispute, /border:1px solid var\(--border-color\)/);
assert.doesNotMatch(dashboardDispute, /rgba\(239,68,68,0\.55\)|data-bracket-presence-action/);
assert.match(operationalDispute, /rgba\(239,68,68,0\.55\)/,
  'o estado de disputa continua colorido na tela operacional');
assert.match(dashboardCalled, /border:1px solid var\(--border-color\)/);
assert.doesNotMatch(dashboardCalled, /3px solid #22c55e|data-bracket-presence-action/);
assert.match(operationalCalled, /3px solid #22c55e/,
  'o estado de chamada continua colorido na tela operacional');

renderWindow._isConcentratedTournament = () => true;
renderWindow._isUserAuthority = () => true;
const upcoming = { id:'dashboard-upcoming', p1:'Ana', p2:'Bia', court:'Quadra 4' };
const dashboardUpcoming = renderWindow.renderMatchCard(upcoming, false, renderTournament.id, 3,
  false, null, {dashboardPresentation:true});
assert.doesNotMatch(dashboardUpcoming, /select[^>]*data-match-id|sp-match-confirm|sp-match-operational/,
  'dashboard não expõe controles operacionais de quadra');
renderWindow._isConcentratedTournament = () => false;

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 700 } });
      await page.setContent('<div class="sp-mc-side"><span class="team">TIME</span><button type="button" data-bracket-presence-action data-presence-tid="T" data-presence-uid="u2" data-presence-name="Pessoa" aria-label="Marcar presença de Pessoa"><img class="sp-av" alt="Pessoa"></button><span class="name">Pessoa</span></div>');
      await page.addStyleTag({ path: 'css/bracket.css' });
      await page.addScriptTag({ content: source.slice(start, end) });
      const result = await page.evaluate(async () => {
        const t = { id: 'T', checkedIn: {} };
        window.AppStore = { currentUser: { uid: 'ref' } };
        window._findTournamentById = () => t;
        window._isUserAuthority = (_t, u) => u.uid === 'ref';
        window._idMapHas = (_t, map, who) => !!map[who.uid || who];
        window._applyCheckInToggle = async (tid, name, uid) => { window.calls = (window.calls || 0) + 1; t.checkedIn[uid] = true; return true; };
        window._bracketOperationsRefresh = () => {};
        document.querySelector('button').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        const button = document.querySelector('button');
        const dot = document.querySelector('[data-bracket-presence-dot]');
        return { calls: window.calls, label: button.getAttribute('aria-label'), dot: dot && dot.title,
          between: dot && dot.nextElementSibling === button,
          width: document.querySelector('.sp-mc-side').getBoundingClientRect().width };
      });
      assert.equal(result.calls, 1);
      assert.equal(result.label, 'Remover presença de Pessoa');
      assert.equal(result.dot, 'Presente');
      assert(result.between && result.width <= width);
      await page.close();
    }
    console.log('✓ foto marca presença após recibo, com indicador entre time e foto em 320/375px');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
