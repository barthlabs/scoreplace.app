'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { chromium } = require('@playwright/test');
const phaseOrder = require('../js/domain/phase-call-order');

const source = fs.readFileSync('js/views/bracket.js', 'utf8');
const start = source.indexOf('function _bracketMonarchDisplayGroupTitle(');
const end = source.indexOf('window._hsKey = function', start);
assert(start > 0 && end > start);
assert(source.includes('window._safeHtml(_bracketMonarchDisplayGroupTitle(_monarchCategories[gi], window._bracketMonarchGroupLabel(t, sg)))'),
  'o cabeçalho real dos quartetos usa categoria e grupo');
const context = vm.createContext({window:{
  _grpRotuloCurto: label => label,
  ScoreplacePhaseCallOrder:phaseOrder
}});
vm.runInContext(source.slice(start, end), context);
const groupTitle = context._bracketMonarchDisplayGroupTitle;
assert.equal(groupTitle('Fem B+/A-', 'Grupo 1'), 'Fem B+/A- · Grupo 1');
assert.equal(groupTitle('Masc D+/C-', 'Grupo 1'), 'Masc D+/C- · Grupo 1');
assert.equal(groupTitle('Fem B+/A-', 'Fem B+/A- · Grupo 1'), 'Fem B+/A- · Grupo 1',
  'prefixo antigo da categoria é normalizado sem perder o nome oficial');
assert.equal(groupTitle('Fem B+/A-', 'R1 Grupo A'), 'Fem B+/A- · R1 Grupo A',
  'nome oficial da rodada permanece inteiro');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.SCOREPLACE_TEST_CHROME || undefined});
  try {
    const page = await browser.newPage();
    await page.route('http://sp.test/**', route => route.fulfill({contentType:'text/html',body:
      '<main id="view-container"><div id="fbwrap-chaves"><input id="bracket-search"></div><section id="tourn-grid-container"></section><section id="inline-bracket-container"></section></main>'}));
    await page.goto('http://sp.test/ficha');
    for (const path of ['js/domain/next-match.js','js/domain/court-occupancy.js','js/domain/match-timing.js','js/domain/phase-call-order.js','js/views/bracket-model.js','js/views/bracket.js'])
      await page.addScriptTag({path});
    const result = await page.evaluate(() => {
      const t = {id:'fixture-monarch-order',creatorUid:'org',courtNames:['Quadra 1'],matches:[
        {id:'f1',category:'Fem B+/A-',p1:'Duda',p2:'Zilda',_gameNum:1,scheduledAt:'2026-12-19T12:00:00Z'},
        {id:'m1',category:'Masc D+/C-',p1:'João',p2:'Danilo',_gameNum:13,scheduledAt:'2026-12-19T12:00:00Z'},
        {id:'f2',category:'Fem B+/A-',p1:'Carol',p2:'Rebeca',_gameNum:2,scheduledAt:'2026-12-20T12:00:00Z'}
      ]};
      window._currentBracketTournament=t;
      window._findTournamentById=()=>t;
      window.AppStore={currentUser:{uid:'org'}};
      window._souOrganizador=()=>true;
      window._isUserAuthority=()=>true;
      window._isUserOrgOrCoHost=()=>true;
      window._isConcentratedTournament=()=>true;
      window._safeHtml=String;
      window._buildProgressInner=()=>'';
      window._bracketEnsureCourtReleaseListener=window._bracketEnsureCourtCapability=()=>{};
      window.renderMatchCard=m=>'<article class="sp-match-card"><div class="sp-mc-head">JOGO '+m._gameNum+'</div><div>'+m.p1+'</div><div>'+m.p2+'</div></article>';
      const root=document.querySelector('#inline-bracket-container');
      const fixtureHtml='<div class="bracket-scroll-container">'+t.matches.map(m=>
        '<section data-group-box="1" data-monarch-group="1"><h3>'+m.category+' · Grupo 1</h3><article class="sp-match-card" data-bracket-tab-category="'+m.category+'" data-bracket-tab-gender="'+(m.category.startsWith('Fem')?'fem':'masc')+'" data-bracket-tab-round="1" data-match-num="'+m._gameNum+'" data-bracket-scheduled-at="'+Date.parse(m.scheduledAt)+'" data-bracket-court="Quadra 1">'+m.p1+'</article></section>').join('')+'</div>';
      function openWithSavedCategory(category, nonConcentrated) {
        window._isConcentratedTournament=()=>!nonConcentrated;
        root.innerHTML=fixtureHtml;
        if (nonConcentrated) root.firstElementChild.prepend(root.firstElementChild.children[1]);
        window._bracketTabState={};
        sessionStorage.setItem('scoreplace_bracket_tab_state_'+t.id,JSON.stringify({gender:'2026-12-19',category}));
        window._bracketCategoryTabsMount();
        return {category:window._bracketTabState[t.id].category,
          firstVisible:[...document.querySelectorAll('[data-group-box] .sp-match-card')].find(card=>!card.hidden)?.textContent};
      }
      const initial=openWithSavedCategory('Masc D+/C-');
      const restoredGeneral=openWithSavedCategory('__general');
      const restoredUpcoming=openWithSavedCategory('__upcoming');
      const ordinaryMonarch=openWithSavedCategory('Masc D+/C-',true);
      window._bracketSelectCategoryTab(t.id,'2026-12-19','Masc D+/C-');
      window._bracketCategoryTabsMount();
      const retained=window._bracketTabState[t.id];
      return {initial,restoredGeneral,restoredUpcoming,ordinaryMonarch,retained};
    });
    assert.equal(result.initial.category,'Fem B+/A-','nova sessão começa pela primeira categoria programada');
    assert.equal(result.initial.firstVisible,'Duda','o primeiro grupo visível contém o jogo 1');
    for (const restored of [result.restoredGeneral,result.restoredUpcoming]) {
      assert.equal(restored.category,'Fem B+/A-','visão persistida não substitui a primeira categoria programada');
      assert.equal(restored.firstVisible,'Duda','visão persistida abre o primeiro jogo');
    }
    assert.equal(result.ordinaryMonarch.category,'Fem B+/A-',
      'classificatória comum abre pela primeira categoria agendada, mesmo se o masculino vier primeiro no DOM');
    assert.equal(result.ordinaryMonarch.firstVisible,'Duda');
    assert.equal(result.retained.category,'Masc D+/C-','escolha manual permanece na sessão');
    console.log('✓ categoria explícita no grupo e primeira categoria programada ao abrir');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
