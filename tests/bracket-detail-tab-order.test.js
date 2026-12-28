'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.SCOREPLACE_TEST_CHROME || undefined });
  try {
    const page = await browser.newPage({ viewport:{ width:965, height:800 } });
    const shell = `<!doctype html><style>
      :root{--topbar-h:0px;--backheader-h:44px;--bg-card:#18283d}body{margin:0}header.sticky-back-header{position:sticky;top:0;height:44px;background:#111;z-index:101}
      #fbwrap-chaves{position:sticky;top:43px;padding:6px;background:#161616;display:flex;gap:6px;box-sizing:border-box}#fbwrap-chaves input{height:44px;box-sizing:border-box}
      #tourn-grid-container{height:150px}#inline-bracket-container{min-height:1800px}.bracket-scroll-container{overflow-x:auto}
      .fixture-round{width:1700px;height:700px}
    </style><main id="view-container"><header class="sticky-back-header">Voltar</header>
    <div id="fbwrap-chaves"><button>No ar</button><button>A–Z</button><span style="display:inline-flex;position:relative;min-width:0;flex:1"><input id="bracket-search" value="Raquel" style="width:100%;min-width:0"><button id="bracket-search-clear" style="position:absolute;right:0;top:0;height:44px">X</button></span></div>
    <section id="tourn-grid-container">Torneio</section><section id="inline-bracket-container"></section></main>`;
    await page.route('http://sp.test/**', r => r.fulfill({contentType:'text/html',body:shell}));
    await page.goto('http://sp.test/ficha');
    await page.addStyleTag({ path:'css/bracket.css' });
    for (const path of ['js/domain/next-match.js','js/domain/court-occupancy.js','js/domain/match-timing.js','js/views/bracket-model.js','js/views/bracket.js'])
      await page.addScriptTag({ path });
    await page.evaluate(() => {
      const names = ['Fem Ouro','Fem Prata'];
      const t = { id:'fixture-detail',creatorUid:'org',courtNames:['Quadra 1','Quadra 2'],_nJogos:2,
        matches:names.map((category,i)=>({id:'m'+i,category,p1:'Time A'+i,p2:'Time B'+i,
          court:'Quadra '+(i+1),_gameNum:i===0 ? 13 : 1,scheduledAt:'2026-11-14T16:00:00Z'})) };
      window._currentBracketTournament = t;
      window._findTournamentById = () => t;
      window.AppStore = {currentUser:{uid:'org'}};
      window._souOrganizador = window._isUserAuthority = () => window.AppStore.currentUser.uid === 'org';
      window._isUserOrgOrCoHost = window._isUserAuthority;
      window._isConcentratedTournament = () => true;
      window._safeHtml = String;
      window._buildProgressInner = () => 'Progresso';
      window._bracketEnsureCourtReleaseListener = window._bracketEnsureCourtCapability = () => {};
      window.renderMatchCard = m => '<article class="sp-match-card"><div class="sp-mc-head">Jogo</div>'+
        '<div>'+m.p1+'</div><div>'+m.p2+'</div><div class="sp-match-operational"><label class="sp-match-court"><select><option>Quadra 1</option></select></label><button class="sp-match-confirm">OK</button></div></article>';
      const scope = document.getElementById('inline-bracket-container');
      window.__paint = () => {
        window._limparCamadasTransitóriasDaChave(scope);
        scope.innerHTML = '<div class="bracket-scroll-container"><div class="fixture-round">' + t.matches.map((m,i) =>
          '<div><article class="sp-match-card" id="card-'+m.id+'" data-bracket-tab-category="'+m.category+
          '" data-bracket-tab-gender="'+(m.category.startsWith('Fem')?'fem':m.category.startsWith('Masc')?'masc':'linhas')+'" data-bracket-tab-round="1" data-match-num="'+m._gameNum+'" data-bracket-scheduled-at="'+
          Date.parse(m.scheduledAt)+'" data-bracket-court="'+m.court+'">'+m.p1+'</article></div>').join('')+'</div></div>';
        window._bracketCategoryTabsMount();
      };
      window.__input = document.querySelector('#bracket-search');
      window.__input.focus();
      sessionStorage.setItem('scoreplace_bracket_tab_state_fixture-detail',
        JSON.stringify({gender:'fem',category:'__all_categories'}));
      window.__paint();
    });
    const categoryTabs = page.locator('[data-bracket-subtab]');
    const labels = () => categoryTabs.evaluateAll(nodes => nodes.map(node => node.dataset.bracketSubtab)
      .filter(label => /^(Fem |__all_categories)/.test(label)));
    assert.deepEqual(await labels(), ['Fem Prata','Fem Ouro'], 'Geral global não duplica a agenda; número 1 antes de 13');
    assert.equal(await page.evaluate(() => window._bracketTabState?.['fixture-detail']?.category), '__general',
      'estado salvo da antiga Geral global migra para a agenda operacional');
    await page.evaluate(() => {
      window._currentBracketTournament.matches[0].scheduledAt = '2026-11-14T14:00:00Z';
      window.__paint();
    });
    assert.deepEqual(await labels(), ['Fem Ouro','Fem Prata'], 'a categoria que passa a abrir a programação sobe');
    async function order(expectedOperations, expectedSearch='Raquel') {
      const result = await page.evaluate((expected) => {
        const detail = document.querySelector('#view-container');
        const nav = detail.querySelector('[data-bracket-tabs-root]');
        const selectors=['.sticky-back-header','#fbwrap-chaves','#tourn-grid-container','[data-bracket-operations-progress]',
          '[data-bracket-operations-strip]','[data-bracket-tabs-root]','[data-bracket-general-view]','#inline-bracket-container'];
        const nodes = selectors.map(s=>Array.from(detail.querySelectorAll(s)));
        const indices = nodes.filter(a=>a.length).map(([n])=>Array.from(detail.children).indexOf(n));
        return { ordered:indices.every((v,i)=>v>=0 && (!i || v>indices[i-1])), counts:nodes.map(a=>a.length),
          canonical:document.querySelector('#bracket-search')===window.__input && window.__input.value===expected,
          slotsHidden:[...nav.querySelectorAll('[data-bracket-search-slot]')].every(s=>s.hidden && !s.children.length) };
      }, expectedSearch);
      assert(result.ordered && result.canonical && result.slotsHidden, JSON.stringify(result));
      assert.deepEqual(result.counts,[1,1,1,+expectedOperations,+expectedOperations,1,1,1]);
    }
    await order(true);
    const operationCategories = () => page.locator('[data-bracket-operations-strip] .sp-operations-replica')
      .evaluateAll(nodes => nodes.filter(node => !node.hidden)
        .map(node => node.getAttribute('data-bracket-tab-category')).filter(Boolean));
    const allOperationCategories = await operationCategories();
    assert(allOperationCategories.includes('Fem Ouro') && allOperationCategories.includes('Fem Prata'),
      'a fila inicial reúne as duas categorias');
    for (const category of ['Fem Ouro', 'Fem Prata']) {
      await page.locator('[data-bracket-subtab="' + category + '"]').click();
      assert.deepEqual(await operationCategories(), allOperationCategories,
        'aba ' + category + ' não filtra a linha de controle');
    }
    await page.locator('[data-bracket-subtab="__general"]').click();
    await page.locator('#bracket-search').focus();
    assert(await page.locator('#bracket-search').evaluate(el=>el===document.activeElement));
    await page.evaluate(() => {
      const original = window._confirmMatchCourtCall;
      window.__courtClicks = 0;
      window._confirmMatchCourtCall = () => { window.__courtClicks++; window._confirmMatchCourtCall = original; };
    });
    const firstOperation = page.locator('.sp-operations-next .sp-match-operational').first();
    await firstOperation.locator('select').focus();
    await firstOperation.locator('button.sp-match-confirm').scrollIntoViewIfNeeded();
    const confirmBounds = await firstOperation.locator('button.sp-match-confirm').boundingBox();
    await page.mouse.move(confirmBounds.x + confirmBounds.width / 2, confirmBounds.y + confirmBounds.height / 2);
    await page.mouse.down();
    await page.evaluate(() => new Promise(resolve => setTimeout(() => {
      window._bracketOperationsRefresh(window._currentBracketTournament);
      resolve();
    }, 20)));
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.__courtClicks), 1, 'refresh entre pressionar e soltar preserva o primeiro clique em OK');
    await page.evaluate(() => { window.scrollTo(0,0); window.__input.focus({preventScroll:true}); });
    const geometry = () => page.evaluate(() => {
      const bar=document.querySelector('#fbwrap-chaves'), nav=document.querySelector('[data-bracket-tabs-root]');
      const r=nav.getBoundingClientRect(), b=bar.getBoundingClientRect();
      return {top:r.top,bottom:b.bottom,clickable:bar.contains(document.elementFromPoint(b.left+20,b.top+10)),
        opaque:getComputedStyle(nav).backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          nav.contains(document.elementFromPoint(r.left+20,r.bottom-1))};
    });
    let box=await geometry();
    assert(box.top>box.bottom+150 && box.clickable,JSON.stringify(box));
    await page.evaluate(()=>window.scrollTo(0,900));
    await page.waitForFunction(()=>Math.abs(document.querySelector('[data-bracket-tabs-root]').getBoundingClientRect().top -
      document.querySelector('#fbwrap-chaves').getBoundingClientRect().bottom)<2);
    for (const [width,zoom,theme] of [[320,1,'dark'],[965,1.25,'light'],[1440,1,'dark']]) {
      await page.setViewportSize({width,height:800});
      await page.evaluate(([z,color]) => {
        document.documentElement.dataset.theme=color;
        document.body.style.zoom=z;
        document.querySelector('#fbwrap-chaves').style.paddingBottom=(z===1?9:32)+'px';
        const rail=document.querySelector('#inline-bracket-container .bracket-scroll-container');
        rail.scrollLeft=150;
        window.scrollTo(0,1900);
      },[zoom,theme]);
      await page.waitForFunction(()=>Math.abs(document.querySelector('[data-bracket-tabs-root]').getBoundingClientRect().top -
        document.querySelector('#fbwrap-chaves').getBoundingClientRect().bottom)<2);
      box=await geometry();
      assert(box.clickable && box.opaque,JSON.stringify(box));
    }
    await page.evaluate(async () => {
      const nav=document.querySelector('[data-bracket-tabs-root]');
      nav.querySelector('[data-bracket-subtab="Fem Ouro"]').click();
      nav.querySelector('[data-bracket-subtab="__general"]').click();
      let settle;
      window._confirmMatchCourtCall=()=>new Promise(r=>{settle=r;});
      nav._bracketOperationsStrip.querySelector('.sp-match-confirm').click();
      if (!settle) throw Error('chamada simulada não iniciou');
      window.__input.focus({preventScroll:true});
      for(let i=0;i<10;i++) window.__paint();
      settle();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    });
    await order(true, '');
    assert(await page.locator('#bracket-search').evaluate(el=>el===document.activeElement));
    await page.evaluate(()=>{
      window._bracketFocusOperationsStrip('fixture-detail','instant');
    });
    const stripGap=await page.evaluate(()=>document.querySelector('[data-bracket-operations-strip]').getBoundingClientRect().top-
      document.querySelector('#fbwrap-chaves').getBoundingClientRect().bottom);
    assert(Math.abs(stripGap-12)<2,String(stripGap));
    await page.evaluate(()=>{
      window.AppStore.currentUser.uid='viewer';
      window._bracketOperationsRefresh(window._currentBracketTournament);
    });
    await order(false, '');
    const barBounds = await page.evaluate(() => {
      const view=document.querySelector('#view-container').getBoundingClientRect();
      const bar=document.querySelector('#fbwrap-chaves').getBoundingClientRect();
      const input=document.querySelector('#bracket-search').getBoundingClientRect();
      const clear=document.querySelector('#bracket-search-clear').getBoundingClientRect();
      return {right:view.right,bar:bar.right,input:input.right,clear:clear.right};
    });
    assert(barBounds.bar <= barBounds.right+2 && barBounds.input <= barBounds.right+2 &&
      barBounds.clear <= barBounds.right+2, JSON.stringify(barBounds));
    await page.evaluate(() => {
      const t=window._currentBracketTournament;
      const categories=['Fem C','Fem B','Masc C','Masc PROFESSORES','Fem A','Masc B','Masc A'];
      t.matches=categories.map((category,i)=>({id:'category-'+i,category,p1:'Atleta '+i,p2:'Atleta B',
        court:'Quadra 1',_gameNum:i+1,scheduledAt:'2026-11-14T16:00:00Z'}));
      window.__paint();
    });
    const allCategories = await page.locator('[data-bracket-subtab]').evaluateAll(nodes => nodes
      .filter(node => !['__general','__upcoming'].includes(node.dataset.bracketSubtab))
      .sort((a,b) => Number(getComputedStyle(a).order)-Number(getComputedStyle(b).order))
      .map(node => node.textContent.trim()));
    assert.deepEqual(allCategories,['A','B','C','Professores']);
    await page.locator('[data-bracket-primary-tab="masc"]').click();
    await page.locator('[data-bracket-compact-code="B"]').click();
    assert.equal(await page.locator('[data-bracket-primary-tab="masc"]').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('[data-bracket-compact-code="B"]').getAttribute('aria-selected'),'true');
    assert.equal(await page.evaluate(()=>window._bracketTabState['fixture-detail'].category),'Masc B');
    const visibleCategories=await page.locator('[data-bracket-subtab]').evaluateAll(nodes => nodes
      .filter(node => getComputedStyle(node).display!=='none').length);
    assert.equal(visibleCategories,6,'seis botões compartilhados permanecem clicáveis após trocar gênero');
    await page.locator('[data-bracket-subtab="__general"]').click();
    assert.equal(await page.locator('[data-bracket-primary-tab="masc"]').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('[data-bracket-primary-tab="fem"]').getAttribute('aria-selected'),'false');
    await page.evaluate(()=>window._bracketSelectCategoryTab('fixture-detail','masc','__all_categories'));
    assert.equal(await page.locator('[data-bracket-subtab="__general"]').getAttribute('aria-selected'),'true');
    assert.deepEqual(await page.evaluate(()=>window._bracketTabState['fixture-detail']),{gender:'masc',category:'__general',round:''});
    await page.evaluate(()=>window._bracketSelectCategoryTab('fixture-detail','masc','__upcoming'));
    assert.deepEqual(await page.evaluate(()=>window._bracketTabState['fixture-detail']),{gender:'masc',category:'__upcoming',round:''});
    assert.deepEqual(await page.evaluate(()=>[...new Set(document.querySelector('[data-bracket-tabs-root]')._bracketGeneralEntries
      .map(entry=>entry.card.getAttribute('data-bracket-tab-gender')))]),['masc']);
    await page.locator('[data-bracket-primary-tab="fem"]').click();
    assert.deepEqual(await page.evaluate(()=>window._bracketTabState['fixture-detail']),{gender:'fem',category:'__upcoming',round:''});
    assert.deepEqual(await page.evaluate(()=>[...new Set(document.querySelector('[data-bracket-tabs-root]')._bracketGeneralEntries
      .map(entry=>entry.card.getAttribute('data-bracket-tab-gender')))]),['fem']);
    assert.equal(await page.locator('[data-bracket-compact-code="Professores"]').isVisible(),true);
    assert.equal(await page.locator('[data-bracket-compact-code="Professores"]').isEnabled(),false);
    await page.locator('[data-bracket-compact-code="C"]').click();
    assert.deepEqual(await page.evaluate(()=>window._bracketTabState['fixture-detail']),{gender:'fem',category:'Fem C',round:''});
    await page.evaluate(() => {
      const strip=document.createElement('div');
      strip.className='sp-operations-next';
      strip.innerHTML='<div class="sp-operations-replica" data-presence-incomplete="1"><div class="sp-match-card">Texto direto <button id="stripe-action">Ação</button></div></div>';
      document.body.appendChild(strip);
      strip.scrollIntoView();
    });
    const stripePaint=await page.evaluate(() => {
      const card=document.querySelector('.sp-operations-next .sp-match-card');
      const button=document.querySelector('#stripe-action');
      const rect=button.getBoundingClientRect();
      return {cardBackground:getComputedStyle(card).backgroundImage,
        stripe:getComputedStyle(card,'::after').backgroundImage,
        stripeInset:getComputedStyle(card,'::after').inset,
        mask:getComputedStyle(card,'::after').maskImage,
        hit:document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)===button};
    });
    assert.equal(stripePaint.cardBackground,'none','conteúdo do jogo tem fundo sólido');
    assert(stripePaint.stripe.includes('repeating-linear-gradient') && stripePaint.stripeInset==='0px' &&
      stripePaint.mask==='none' && stripePaint.hit,JSON.stringify(stripePaint));
    // As abas principais não compactas também são cliques manuais.
    await page.evaluate(() => {
      const t=window._currentBracketTournament;
      t.matches=[
        {id:'gender-fem',category:'Fem Ouro',p1:'Time F',p2:'Time F2',court:'Quadra 1',_gameNum:1,scheduledAt:'2026-11-14T16:00:00Z'},
        {id:'gender-masc',category:'Masc Elite',p1:'Time M',p2:'Time M2',court:'Quadra 2',_gameNum:2,scheduledAt:'2026-11-14T16:00:00Z'}
      ];
      window.__paint();
      window._filterBarState={chaves:{search:'Time'}};
      window.__input.value='Time';
      document.querySelector('#bracket-search-clear').style.display='';
    });
    const genderTab=page.locator('[data-bracket-primary-tab="masc"]');
    assert.equal(await genderTab.count(),1,'fixture gera aba principal não compacta de gênero');
    assert(!String(await genderTab.getAttribute('onclick')).includes('_bracketCompactSelectGender'));
    await genderTab.click();
    assert.deepEqual(await page.evaluate(() => ({
      input:window.__input.value,state:window._filterBarState.chaves.search,
      clear:document.querySelector('#bracket-search-clear').style.display,
      selected:document.querySelector('[data-bracket-primary-tab="masc"]').getAttribute('aria-selected'),
      visible:document.getElementById('card-gender-masc').getClientRects().length>0
    })),{input:'',state:'',clear:'none',selected:'true',visible:true},
    'clique na aba principal de gênero limpa a busca e revela seus jogos');

    await page.evaluate(() => {
      const t=window._currentBracketTournament;
      t.matches=[
        {id:'day-one',category:'Fem Ouro',p1:'Dia um',p2:'Outro',court:'Quadra 1',_gameNum:1,scheduledAt:'2026-11-14T16:00:00Z'},
        {id:'day-two',category:'Masc Elite',p1:'Dia dois',p2:'Outro',court:'Quadra 2',_gameNum:2,scheduledAt:'2026-11-15T16:00:00Z'}
      ];
      window.__paint();
      window._filterBarState={chaves:{search:'Dia'}};
      window.__input.value='Dia';
      document.querySelector('#bracket-search-clear').style.display='';
    });
    const dayTab=page.locator('[data-bracket-primary-tab="2026-11-15"]');
    assert.equal(await dayTab.count(),1,'fixture gera abas principais por dia');
    assert.equal(await page.locator('[data-bracket-date-tabs="1"] [data-bracket-subtab="__general"]').count(),2,
      'cada dia abre sua agenda geral');
    assert.equal(await page.locator('[data-bracket-date-tabs="1"] [data-bracket-subtab="__all_categories"]').count(),0,
      'grade por dias não cria uma segunda aba Geral que mistura datas');
    assert.equal(await page.locator('[data-bracket-date-tabs="1"] [data-bracket-subtab="__general"]:visible').count(),1,
      'só a Geral do dia selecionado fica visível');
    await dayTab.click();
    assert.deepEqual(await page.evaluate(() => ({
      input:window.__input.value,state:window._filterBarState.chaves.search,
      clear:document.querySelector('#bracket-search-clear').style.display,
      selected:document.querySelector('[data-bracket-primary-tab="2026-11-15"]').getAttribute('aria-selected'),
      visible:document.getElementById('card-day-two').getClientRects().length>0
    })),{input:'',state:'',clear:'none',selected:'true',visible:true},
    'clique no dia limpa a busca e mostra o jogo da agenda geral');
    await page.evaluate(() => window._bracketSelectCategoryTab('fixture-detail','2026-11-15','__all_categories'));
    assert.deepEqual(await page.evaluate(() => window._bracketTabState['fixture-detail']),
      {gender:'2026-11-15',category:'__general',round:''},
      'seleção direta legada vira Geral do dia solicitado antes de gravar o estado');
    assert.deepEqual(await page.evaluate(() => {
      const text=document.querySelector('[data-bracket-general-view]').textContent;
      return [text.includes('Dia um'),text.includes('Dia dois')];
    }),[false,true],'Geral do segundo dia não mostra o jogo do primeiro');
    await page.evaluate(() => window._bracketSelectCategoryTab('fixture-detail','__all__','__all_categories'));
    assert.deepEqual(await page.evaluate(() => window._bracketTabState['fixture-detail']),
      {gender:'2026-11-14',category:'__general',round:''},
      'seleção global sem dia abre somente o primeiro dia agendado');
    assert.deepEqual(await page.evaluate(() => {
      const text=document.querySelector('[data-bracket-general-view]').textContent;
      return [text.includes('Dia um'),text.includes('Dia dois')];
    }),[true,false],'Geral do primeiro dia não mostra o jogo do segundo');
    await page.evaluate(() => {
      sessionStorage.setItem('scoreplace_bracket_tab_state_fixture-detail',
        JSON.stringify({gender:'__all__',category:'__general'}));
      delete window._bracketTabState['fixture-detail'];
      window.__paint();
    });
    assert.deepEqual(await page.evaluate(() => window._bracketTabState['fixture-detail']),
      {gender:'2026-11-14',category:'__general',round:''},
      'estado salvo sem dia é recuperado para a Geral do primeiro dia');
    await page.evaluate(() => {
      document.querySelectorAll('[data-bracket-subtab="__general"]').forEach(button => button.remove());
      window._bracketSelectCategoryTab('fixture-detail','2026-11-15','__all_categories');
    });
    assert.deepEqual(await page.evaluate(() => window._bracketTabState['fixture-detail']),
      {gender:'2026-11-15',category:'Masc Elite',round:''},
      'sem agenda, a guarda defensiva escolhe uma categoria do dia solicitado');
    assert.equal(await page.locator('#card-day-one').isVisible(),false,
      'a guarda defensiva não revela o jogo de outra data');
    await page.setViewportSize({ width:320, height:203 });
    const shortPositions = await page.evaluate(() => ['#fbwrap-chaves','[data-bracket-tabs-root]']
      .map(selector => {
        const style = getComputedStyle(document.querySelector(selector));
        return [style.position, style.top];
      }));
    assert.deepEqual(shortPositions, [['relative','0px'],['relative','0px']],
      'barra e abas deixam espaço de rolagem numa janela estreita e muito baixa');
    const narrow = await browser.newPage({ viewport:{ width:320, height:800 } });
    await narrow.setContent('<!doctype html><style>body{margin:0}</style><main id="fixture-filter"></main>');
    for (const path of ['css/style.css', 'css/components.css', 'css/bracket.css']) {
      await narrow.addStyleTag({ path });
    }
    const store = readFileSync('js/store.js', 'utf8');
    const start = store.indexOf('window._filterBarState = window._filterBarState || {};');
    const render = store.indexOf('window._inscritosFilterBar = function', start);
    const end = store.indexOf('\n};', render);
    assert(start >= 0 && render > start && end > render, 'renderizador canônico do filtro');
    await narrow.addScriptTag({content:store.slice(start, end + 4)});
    for (const isOrganizer of [true, false]) {
      await narrow.evaluate((organizer) => {
        window._spCor = (color) => color;
        window._bracketBarTournament = {id:'fixture-filter'};
        window._souOrganizador = () => organizer;
        document.querySelector('#fixture-filter').innerHTML = window._inscritosFilterBar({
          stateKey:'chaves', sticky:true, fullBleed:true, tournamentId:'fixture-filter',
          instanceId:'fixture', searchId:'bracket-search', sortId:'bracket-sort',
          genderId:'bracket-gender', skillId:'bracket-skill'
        });
      }, isOrganizer);
      const filter = narrow.locator('#fbwrap-chaves');
      const search = filter.locator('#bracket-search');
      const firstAction = filter.locator('div > button').first();
      assert.equal(await filter.locator('[data-tv-live-button]').count(), Number(isOrganizer));
      const layout = await filter.evaluate((bar) => {
        const input = bar.querySelector('#bracket-search');
        const bounds = input.getBoundingClientRect();
        const right = bar.getBoundingClientRect().right;
        const actions = [...bar.querySelectorAll('div > button')].map(b => b.getBoundingClientRect());
        return { viewport:innerWidth, documentWidth:document.documentElement.scrollWidth,
          fieldRight:bounds.right, right, fieldTop:bounds.top,
          actionBottom:Math.max(...actions.map(b => b.bottom)) };
      });
      assert(layout.documentWidth <= layout.viewport && layout.fieldRight <= layout.right,
        'o filtro completo e a busca cabem a 320 px: ' + JSON.stringify(layout));
      assert(layout.fieldTop >= layout.actionBottom, 'a busca começa abaixo dos filtros');
      await firstAction.focus();
      let reachedSearch = false;
      for (let index = 0; index < 8; index++) {
        await narrow.keyboard.press('Tab');
        reachedSearch = await search.evaluate((input) => document.activeElement === input);
        if (reachedSearch) break;
      }
      assert(reachedSearch, 'Tab percorre pílulas até a busca');
      await search.fill('Ana');
      await filter.getByRole('button', {name:'Limpar busca',exact:true}).click();
      assert.equal(await search.inputValue(), '');
      assert(await search.evaluate((input) => document.activeElement === input), 'limpar devolve o foco à busca');
    }
    console.log('✓ toolbar, operação e abas em ordem; clique limpa a busca, sticky e foco seguem corretos');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
