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
const finished = {...torneio(), status:'finished'};
const beforeSumula = W._downloadTournamentSumula;
W._downloadTournamentSumula = () => {};
const finishedTools = render(finished,org);
W._downloadTournamentSumula = beforeSumula;
const primaryReport = finishedTools.indexOf('data-final-report-tool');
const additionalTools = finishedTools.indexOf('data-organizer-more');
assert.ok(primaryReport >= 0 && additionalTools > primaryReport);
assert.equal((finishedTools.match(/data-final-report-tool/g) || []).length,1);
assert.match(finishedTools.slice(additionalTools),/_downloadTournamentSumula/);
for (const markup of [
  html,
  render(finished,{uid:'visitor',email:'v@example.test'}),
  render({...finished,isSandbox:true},org),
  render({...finished,testModeEnabled:true},org)
]) assert.doesNotMatch(markup,/data-final-report-tool/);
const played = torneio({id:'concentrado'});
played.status = 'active';
played.scheduleWindow = {interleavedPlan:{schema:1,blocks:[]}};
played.phases[0].kind = 'classification';
played.phases[1].kind = 'elimination';
played.rounds = [];
played.matches = [
  {id:'class',phaseIndex:0,p1:'G0A',p2:'G0B',winner:'G0A'},
  {id:'final',phaseIndex:1,p1:'G0C',p2:'G0D',winner:'G0C'}
];
assert.equal(W._tournamentResultsComplete(played),true);
const playedHtml = render(played,org);
assert.doesNotMatch(playedHtml,/_navigateToCreateTournament|_advanceMultiPhase|_openParticipantTools|data-final-report-tool/);
assert.match(playedHtml,/window\.finishTournament\(/,'organizador pode encerrar o evento ativo com todos os jogos disputados');
assert.doesNotMatch(render(played,{uid:'visitor',email:'v@example.test'}),/window\.finishTournament\(/);
assert.doesNotMatch(render({...played,_finished:true},org),/window\.finishTournament\(/);
const closedPlayedHtml = render({...played,status:'finished'},org);
assert.doesNotMatch(closedPlayedHtml,/window\.finishTournament\(/);
assert.match(closedPlayedHtml,/data-final-report-tool/);
const pending = {...played,matches:[played.matches[0],{...played.matches[1],winner:null}]};
assert.equal(W._tournamentResultsComplete(pending),false);
assert.doesNotMatch(render(pending,org),/window\.finishTournament\(/);
assert.match(render({...pending,currentPhaseIndex:1},org),/window\.finishTournament\(/,
  'encerramento segue disponível na chave híbrida quando a eliminatória é a fase atual');

const official = {...played,scheduleWindow:{interleavedPlan:{schema:2,blocks:[]}},
  phaseBracketPlanVersion:1,phaseBracketPlanV1:{phaseIndex:1}};
assert.equal(W._tournamentResultsComplete(official),false);
assert.equal(W._tournamentGamesPlan(official).complete,true);
const officialHtml = render(official,org);
assert.match(officialHtml,/window\.finishTournament\(/);
assert.doesNotMatch(officialHtml,/_navigateToCreateTournament|_advanceMultiPhase|_openParticipantTools|data-final-report-tool/);
for (const active of [
  {...official,matches:pending.matches},
  {...official,phaseBracketPlanV1:null},
  {...official,phaseBracketPlanV1:{phaseIndex:0}},
]) {
  const activeHtml = render(active,org);
  assert.match(activeHtml,/_navigateToCreateTournament/);
  assert.doesNotMatch(activeHtml,/window\.finishTournament\(/);
}
assert.doesNotMatch(render({...official,status:'finished'},org),/window\.finishTournament\(/);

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
      await page.setContent('<style>'+css+'</style>'+playedHtml);
      await page.evaluate(() => {
        window.finishClicks = [];
        window.finishTournament = id => window.finishClicks.push(id);
      });
      const finish = page.locator('button[onclick*="window.finishTournament("]');
      await finish.click();
      assert.deepEqual(await page.evaluate(() => window.finishClicks),[played.id]);
      assert.equal(await page.locator('[data-final-report-tool]').count(),0);
      await page.setContent('<style>'+css+'</style>'+finishedTools);
      const report = page.locator('[data-final-report-tool]');
      assert.equal(await report.count(),1);
      assert.equal(await report.isVisible(),true,'visível sem abrir Mais ferramentas');
      assert.equal(await details.locator('[data-final-report-tool]').count(),0);
      await details.locator('summary').click();
      assert.equal(await details.locator('button[onclick*="_downloadTournamentSumula"]').isVisible(),true);

      const errors = [];
      page.on('pageerror',error=>errors.push(error.message));
      await report.click();
      await page.evaluate(() => {
        window.reportClicks = [];
        window._openFinalTournamentReport = id => window.reportClicks.push(id);
      });
      await report.click();
      assert.deepEqual(await page.evaluate(() => window.reportClicks),[finished.id]);
      assert.deepEqual(errors,[]);
      await page.setContent(html);
      assert.equal(await report.count(),0,'torneio ativo');
      console.log('✓ navegador: Relatório final direto, Súmulas acessível e clique protegido');

    } finally { await browser.close(); }
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
