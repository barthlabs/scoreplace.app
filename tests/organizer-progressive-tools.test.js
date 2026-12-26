'use strict';
const assert = require('node:assert/strict');
const H = require('./render-harness');
const W = H.sandbox;
function jogo(id, a, b, c, d, gA, gB) {
  return { id: id, isMonarch: true, p1: a + ' / ' + b, p2: c + ' / ' + d,
    team1: [a, b], team1Uids: ['u-' + a, 'u-' + b], team2: [c, d], team2Uids: ['u-' + c, 'u-' + d],
    scoreP1: gA, scoreP2: gB, winner: gA > gB ? (a + ' / ' + b) : (c + ' / ' + d),
    sets: [{ gamesP1: gA, gamesP2: gB }], resultAt: 1000 };
}
function grupo(gi) {
  const P = ['A', 'B', 'C', 'D'].map((x) => 'G' + gi + x);
  const L = gi % 3;
  return { name: 'R1 Grupo ' + gi, players: P.slice(), playersUids: P.map((n) => 'u-' + n), matches: [
    jogo('m' + gi + '-1', P[0], P[1], P[2], P[3], 6, L),
    jogo('m' + gi + '-2', P[0], P[2], P[1], P[3], 6, L + 1),
    jogo('m' + gi + '-3', P[0], P[3], P[1], P[2], 6, L + 2)] };
}
function torneio(o) {
  o = o || {};
  const gs = [grupo(0), grupo(1), grupo(2), grupo(3)];
  const ms = []; gs.forEach((g) => g.matches.forEach((m) => ms.push(m)));
  const parts = []; gs.forEach((g) => g.players.forEach((n) => parts.push({ uid: 'u-' + n, name: n, displayName: n, ligaActive: true })));
  // ⚠️ `concluida:false` tira os vencedores: a fase deixa de estar completa e o organizador
  // NÃO pode avançar. É o controle negativo — sem ele o teste não distingue "some quando
  // deve" de "some sempre".
  if (o.concluida === false) gs.forEach((g) => g.matches.forEach((m) => { delete m.winner; delete m.resultAt; }));
  return {
    id: o.id || 'ui1', name: 'Confra equivalente', sport: 'Beach Tennis', status: 'in_progress',
    format: 'Liga', ligaRoundFormat: 'rei_rainha', drawMode: 'rei_rainha',
    drawManual: o.drawManual === true,
    drawFirstDate: (o.drawFirstDate === undefined ? '2026-08-02' : o.drawFirstDate),
    organizerEmail: 'org@x.com', creatorUid: 'uOrg', adminUids: ['uOrg'],
    currentPhaseIndex: 0, teamSize: 2, participants: parts, matches: [],
    phases: [
      { name: 'Rei/Rainha', formatCode: 'liga', format: 'Liga', reiRainha: true, drawMode: 'rei_rainha', rounds: 1 },
      { name: 'Ouro/Prata', formatCode: 'elim_simples', fixedPairs: true, pairingStrategy: 'top',
        source: { type: 'previous_phase', scope: 'per_group', mapping: [
          { dest: 'upper', rankFrom: 1, rankTo: 999, label: 'Ouro' },
          { dest: 'lower', rankFrom: 1, rankTo: 999, label: 'Prata' }] } }
    ],
    rounds: [{ round: 1, format: 'liga', status: (o.concluida === false ? 'active' : 'complete'), matches: ms, monarchGroups: gs }]
  };
}

const org = {uid:'uOrg', email:'org@x.com', displayName:'Org'};
function render(t, user, previous) {
  const cont = {innerHTML:'',style:{},dataset:{},appendChild(){},
    querySelector(sel){return sel === 'details[data-organizer-more]' ? previous : null;},
    querySelectorAll(){return [];},addEventListener(){},
    classList:{add(){},remove(){},contains(){return false;}}};
  W.AppStore.tournaments=[t]; W.AppStore.currentUser=user;
  W.AppStore.isCreator=x=>user && user.uid==='uOrg' && String(x.id)===String(t.id);
  W.renderTournaments(cont,t.id);
  return cont.innerHTML;
}
function previous(id) {return {open:true,getAttribute(k){return k==='data-tournament-id'?id:null;}};}
const t=torneio();
const html=render(t,org);
const start=html.indexOf('<details class="sp-disclosure" data-organizer-more');
assert.ok(start>0,'organizador recebe expansão');
const end=html.indexOf('</details>',start);
assert.ok(end>start);
const more=html.slice(start,end), primary=html.slice(html.lastIndexOf('class="org-tools-label"',start),start);
assert.ok(!/^<details[^>]*\bopen\b/.test(more),'fechado inicialmente');
assert.match(primary,/_navigateToCreateTournament/);
assert.match(primary,/_scrollToBracketSection/);
assert.match(more,/_saveAsTemplate/);
assert.match(more,/deleteTournamentFunction/);
assert.doesNotMatch(primary,/_saveAsTemplate|deleteTournamentFunction/);
assert.match(primary,/_advanceMultiPhase/);
assert.match(more,/#comunicados/);
assert.doesNotMatch(more,/_advanceMultiPhase|_navigateToCreateTournament/);
assert.match(render(t,org,previous(t.id)),/<details class="sp-disclosure" data-organizer-more[^>]* open>/);
assert.doesNotMatch(render(t,org,previous('outro')),/<details class="sp-disclosure" data-organizer-more[^>]* open>/);
assert.doesNotMatch(render(t,{uid:'visitor',email:'v@example.test'}),/data-organizer-more/);
const originalAutoClosed=W._isAutoClosed;
W._isAutoClosed=()=>true;
const abandoned=render(t,org);
W._isAutoClosed=originalAutoClosed;
assert.match(abandoned,/_reopenAbandonedTournament/);
assert.doesNotMatch(abandoned,/data-organizer-more/);
assert.doesNotMatch(abandoned,/_navigateToCreateTournament/);
console.log('✓ organizador: ferramentas progressivas, papéis e restauração por torneio');
if (process.env.SP_ORGANIZER_BROWSER === '1') {
  (async () => {
    const { chromium } = require('playwright');
    const fs = require('node:fs');
    const browser = await chromium.launch({headless:true});
    try {
      const page = await browser.newPage({viewport:{width:390,height:800}});
      const css = ['css/style.css','css/components.css'].map(p=>fs.readFileSync(p,'utf8')).join('\n');
      await page.setContent('<style>'+css+'</style>'+html);
      const details=page.locator('details[data-organizer-more]');
      assert.equal(await details.count(),1);
      assert.equal(await details.evaluate(e=>e.open),false);
      assert.equal(await details.locator('button:visible').count(),0);
      await details.locator('summary').click();
      assert.equal(await details.evaluate(e=>e.open),true);
      assert.ok(await details.locator('button:visible').count()>0);
      assert.equal(await details.locator('button[onclick*="_advanceMultiPhase"]').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      console.log('✓ navegador: expansão do organizador acessível em largura estreita');
      const finished = {...torneio(), status:'finished'};
      const beforeSumula = W._downloadTournamentSumula;
      W._downloadTournamentSumula = () => {};
      const fixtures = [
        {tournament:finished, allowed:true, markup:render(finished, org)},
        {tournament:finished, allowed:false, markup:render(finished, {uid:'visitor',email:'v@example.test'})},
        {tournament:t, allowed:true, markup:html},
        {tournament:{...finished, isSandbox:true}, allowed:true, markup:render({...finished, isSandbox:true}, org)},
        {tournament:{...finished, testModeEnabled:true}, allowed:true, markup:render({...finished, testModeEnabled:true}, org)}
      ];
      W._downloadTournamentSumula = undefined;
      fixtures.push({tournament:finished, allowed:true, markup:render(finished, org)});
      W._downloadTournamentSumula = beforeSumula;
      const source = fs.readFileSync('js/views/bracket.js','utf8');
      const begin = source.indexOf('// Extensão browser-only das ferramentas do organizador.');
      const end = source.indexOf('// Fim da extensão browser-only das ferramentas do organizador.', begin);
      assert(begin >= 0 && end > begin, 'delimitadores da extensão real');
      const extension = source.slice(begin,end);
      await page.setContent('<main id="view-container"></main>');
      await page.evaluate(fixtures => {
        window.fixtures = fixtures;
        window.AppStore = {};
        window._souOrganizador = () => window.fixture.allowed;
        window._t = key => key === 'report.final' ? 'Relatório final' : key;
        window._openFinalTournamentReport = id => { window.clickedReportId = id; };
        window.renderTournaments = (container,id) => {
          container.innerHTML = window.fixture.markup;
          return id;
        };
        window.originalTournamentRender = window.renderTournaments;
        window.applyFixture = index => {
          window.fixture = window.fixtures[index];
          window.AppStore.tournaments = [window.fixture.tournament];
          const id = window.fixture.tournament.id;
          return window.renderTournaments(document.getElementById('view-container'), id);
        };
        window.applyFixture(0);
      }, fixtures);
      await page.addScriptTag({content:extension});
      await page.addScriptTag({content:extension});
      const report = page.locator('[data-final-report-tool]');
      await report.waitFor({state:'attached'});
      assert.equal(await report.count(),1,'montagem inicial e idempotência');
      assert.ok(await page.evaluate(() => window.renderTournaments === window.originalTournamentRender),
        'preserva a função original de render');
      assert.equal(await page.locator('button[onclick*="_downloadTournamentSumula"] + [data-final-report-tool]').count(),1);
      await page.locator('details[data-organizer-more] summary').click();
      await report.click();
      assert.equal(await page.evaluate(() => window.clickedReportId),finished.id);
      assert.equal(await page.evaluate(() => window.applyFixture(0)),finished.id,'preserva o retorno do render');
      await report.waitFor({state:'attached'});
      assert.equal(await report.count(),1,'repaint preserva um botão');
      for (let i=1;i<5;i++) {
        await page.evaluate(index => window.applyFixture(index),i);
        assert.equal(await report.count(),0);
      }
      await page.evaluate(() => window.applyFixture(5));
      await report.waitFor({state:'attached'});
      assert.equal(await report.count(),1,'fallback sem Súmulas');
      assert.equal(await page.locator('details[data-organizer-more] summary + div > [data-final-report-tool]:first-child').count(),1);
      await page.evaluate(() => {
        document.getElementById('view-container').innerHTML = '<h1>Início</h1>';
      });
      assert.equal(await report.count(),0,'sair da ficha remove o botão');
      await page.evaluate(() => window.applyFixture(0));
      await report.waitFor({state:'attached'});
      assert.equal(await report.count(),1,'voltar à ficha monta um botão');
      await page.evaluate(() => {
        const oldView = document.getElementById('view-container');
        const newView = document.createElement('main');
        newView.id = oldView.id;
        oldView.replaceWith(newView);
        location.hash = '#tournaments/fixture';
        window.applyFixture(0);
      });
      await report.waitFor({state:'attached'});
      assert.equal(await report.count(),1,'trocar o host na navegação reanexa o observador');
      console.log('✓ navegador: relatório ao lado de Súmulas, clique, repaint, permissões, fallback e navegação');

    } finally { await browser.close(); }
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
