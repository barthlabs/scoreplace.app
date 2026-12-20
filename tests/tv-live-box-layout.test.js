const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('@playwright/test');
const tvSource=fs.readFileSync(path.join(__dirname,'../js/views/tv-live.js'),'utf8');
const fitStart=tvSource.indexOf('  function fitStandingNames(doc) {');
const fitEnd=tvSource.indexOf('  window._tvFitStandingNames = fitStandingNames;',fitStart);
assert(fitStart>=0&&fitEnd>fitStart);
const compactFitStart=tvSource.indexOf('  function fitCompactRankings(doc) {');
const compactFitEnd=tvSource.indexOf('  window._tvFitCompactRankings = fitCompactRankings;',compactFitStart);
assert(compactFitStart>=0&&compactFitEnd>compactFitStart);
const compactFitSource=tvSource.slice(fitStart,fitEnd)+tvSource.slice(compactFitStart,compactFitEnd)+
  'window._tvFitStandingNames=fitStandingNames;window._tvFitCompactRankings=fitCompactRankings;';
const courtFitStart=tvSource.indexOf('  function fitSingleCourtNames(doc) {');
const courtFitEnd=tvSource.indexOf('  window._tvFitSingleCourtNames = fitSingleCourtNames;',courtFitStart);
assert(courtFitStart>=0&&courtFitEnd>courtFitStart);
const courtFitSource=tvSource.slice(courtFitStart,courtFitEnd)+'window._tvFitSingleCourtNames=fitSingleCourtNames;';

(async () => {
  const capture = path.join(os.tmpdir(), `scoreplace-tv-${process.pid}.html`);
  const fast8Capture=path.join(os.tmpdir(),`scoreplace-tv-fast8-${process.pid}.html`);
  const customCapture = path.join(os.tmpdir(), `scoreplace-tv-custom-${process.pid}.html`);
  const camisCapture = path.join(os.tmpdir(), `scoreplace-tv-camis-${process.pid}.html`);
  const super8Idle=path.join(os.tmpdir(),`scoreplace-tv-super8-idle-${process.pid}.html`);
  const super8Single=path.join(os.tmpdir(),`scoreplace-tv-super8-single-${process.pid}.html`);
  const super8Advanced=path.join(os.tmpdir(),`scoreplace-tv-super8-advanced-${process.pid}.html`);
  const super8Capture = path.join(os.tmpdir(), `scoreplace-tv-super8-${process.pid}.html`);
  const moveerCapture = path.join(os.tmpdir(), `scoreplace-tv-moveer-${process.pid}.html`);
  const moveerOverflowCapture = path.join(os.tmpdir(), `scoreplace-tv-moveer-overflow-${process.pid}.html`);
  const quartetCapture = path.join(os.tmpdir(), `scoreplace-tv-quartet-${process.pid}.html`);
  const quartetLiveCapture = path.join(os.tmpdir(), `scoreplace-tv-quartet-live-${process.pid}.html`);
  const seriesCapture = path.join(os.tmpdir(), `scoreplace-tv-series-${process.pid}.html`);
  const quartetVariants = [1,3,4,8,13,15,16,17].map(count=>({count,path:path.join(os.tmpdir(),`scoreplace-tv-quartet-${count}-${process.pid}.html`)}));
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'tv-live-snapshot.test.js')], {
      env: { ...process.env, SP_TV_CAPTURE: capture, SP_TV_CAPTURE_FAST8:fast8Capture, SP_TV_CAPTURE_CUSTOM: customCapture,
        SP_TV_CAPTURE_CAMIS: camisCapture, SP_TV_CAPTURE_SUPER8: super8Capture, SP_TV_CAPTURE_SUPER8_IDLE:super8Idle, SP_TV_CAPTURE_SUPER8_SINGLE:super8Single, SP_TV_CAPTURE_SUPER8_ADVANCED:super8Advanced,
        SP_TV_CAPTURE_MOVEER:moveerCapture, SP_TV_CAPTURE_MOVEER_OVERFLOW:moveerOverflowCapture,
        SP_TV_CAPTURE_QUARTET:quartetCapture, SP_TV_CAPTURE_QUARTET_LIVE:quartetLiveCapture,
        SP_TV_CAPTURE_SERIES:seriesCapture,
        ...Object.fromEntries(quartetVariants.map(variant=>[`SP_TV_CAPTURE_QUARTET_${variant.count}`,variant.path])) }, stdio: 'pipe'
    });
    const html = fs.readFileSync(capture, 'utf8').replace(/<script src="[^"]*match-timing[^>]*><\/script>/, '');
    const browser = await chromium.launch();
    try {
      async function assertGameClocksFit(page, selector, variant) {
        const clocks = await page.evaluate(selector => [...document.querySelectorAll(selector)].map(node => {
          node.className = 'tv-phase-game';
          node.textContent = '00:17:19';
          const box = node.getBoundingClientRect();
          const parent = node.parentElement.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(node);
          const digits = range.getBoundingClientRect();
          return { label:getComputedStyle(node, '::before').content,
            color:getComputedStyle(node).color,
            full:digits.left >= box.left - 1 && digits.right <= box.right + 1 &&
              digits.right <= parent.right + 1 && node.scrollWidth <= node.clientWidth + 1,
            rightAligned:Math.abs(digits.right - parent.right) <= 2 };
        }), selector);
        assert(clocks.length > 0, `${variant}: há cronômetro de quadra`);
        assert(clocks.every(clock => clock.label === '"Jogo"' && clock.color === 'rgb(74, 222, 128)' &&
          clock.full && clock.rightAligned),
          `${variant}: Jogo e todos os segundos cabem no cartão: ${JSON.stringify(clocks)}`);
      }
      for (const [variant, file, selector] of [
        ['quadra comum', capture, '.tv-court-footer strong[data-tv-court-clock]'],
        ['Fast 8', fast8Capture, '.tv-fast8-game-card footer strong[data-tv-court-clock]'],
        ['Super 8', super8Capture, '.tv-super8-lane-header strong[data-tv-court-clock]']
      ]) {
        const page = await browser.newPage({ viewport:{ width:1024, height:768 } });
        await page.setContent(fs.readFileSync(file, 'utf8').replace(/<script src="[^"]*match-timing[^>]*><\/script>/, ''),
          { waitUntil:'domcontentloaded' });
        await assertGameClocksFit(page, selector, variant + ' em 1024px');
        await page.close();
      }
      async function assertEmptyCourtHeader(page, variant) {
        const geometry = await page.evaluate(() => {
          const active=document.querySelector('.tv-court-active .tv-court-top h2');
          const empty=document.querySelector('.tv-court.empty');
          const header=empty?.querySelector('.tv-court-top');
          const title=header?.querySelector('h2');
          if(!active || !empty || !header || !title) return null;
          const a=active.getBoundingClientRect(),ac=active.closest('.tv-court').getBoundingClientRect(),b=title.getBoundingClientRect();
          const h=header.getBoundingClientRect(),c=empty.getBoundingClientRect();
          const style=getComputedStyle(empty);
          return {active:{top:a.top-ac.top,left:a.left-ac.left,font:parseFloat(getComputedStyle(active).fontSize)},
            empty:{top:b.top-c.top,left:b.left-c.left,width:b.width,font:parseFloat(getComputedStyle(title).fontSize)},
            header:{left:h.left,right:h.right,width:h.width},card:{left:c.left,right:c.right},
            padding:{left:parseFloat(style.paddingLeft),right:parseFloat(style.paddingRight)},
            text:empty.textContent.trim()};
        });
        assert(geometry,`${variant}: quadra chamada e livre têm cabeçalho medível`);
        assert(Math.abs(geometry.empty.top-geometry.active.top)<=2 &&
          Math.abs(geometry.empty.left-geometry.active.left)<=2 &&
          Math.abs(geometry.empty.font-geometry.active.font)<.1,
        `${variant}: título da quadra livre mantém posição e fonte do chamado: ${JSON.stringify(geometry)}`);
        assert(Math.abs(geometry.header.left-(geometry.card.left+geometry.padding.left))<=2 &&
          Math.abs(geometry.header.right-(geometry.card.right-geometry.padding.right))<=2,
        `${variant}: cabeçalho vazio ocupa a largura útil do cartão: ${JSON.stringify(geometry)}`);
        assert.match(geometry.text,/^Quadra \d+$/);
        if(variant==='quarteto') assert(Math.abs(geometry.empty.width-geometry.header.width)<=2,
          `quarteto: título vazio ocupa o cabeçalho: ${JSON.stringify(geometry)}`);
      }
      for (const viewport of [{ width: 2048, height: 1152 }, { width: 1440, height: 900 }]) {
        const page = await browser.newPage({ viewport });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        // A fixture inclui QR externo fictício; "load" espera a rede sem acrescentar
        // evidência à geometria que este teste mede.
        await page.setContent(html, { waitUntil: 'domcontentloaded' });
        await assertGameClocksFit(page, '.tv-court-footer strong[data-tv-court-clock]', 'quadra comum');
        await assertEmptyCourtHeader(page,'padrão');
        await page.evaluate(() => {
          document.querySelectorAll('.tv-team-tag,.tv-result-team').forEach(el => { el.textContent = 'BLACKOUT'; });
          document.querySelectorAll('.tv-upcoming .tv-result-players span').forEach(el => {
            el.textContent = 'Alessandra Feltrini Massa';
          });
          window.__tvFitLabels();
        });
        assert.deepEqual(errors, [], 'script da janela NO AR não falha no navegador');
        const measurement = await page.evaluate(() => {
          const inside = (el, parent) => {
            const a = el.getBoundingClientRect(), b = parent.getBoundingClientRect();
            return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.left >= b.left - 1 && a.right <= b.right + 1;
          };
          return {
            labels: [...document.querySelectorAll('.tv-side .tv-team-tag,.tv-result-side .tv-result-team')]
              .filter(el => !inside(el, el.closest('.tv-side,.tv-result-side')) || el.scrollHeight > el.clientHeight + 1)
              .map(el => ({ text:el.textContent, kind:el.className, height:el.clientHeight, scroll:el.scrollHeight,
                parent:el.closest('.tv-side,.tv-result-side').clientHeight })),
            scores: [...document.querySelectorAll('.tv-side .tv-score')]
              .every(el => inside(el, el.closest('.tv-side'))),
            players: [...document.querySelectorAll('.tv-upcoming .tv-result-players')]
              .every(el => inside(el, el.closest('.tv-result-side'))),
            nextBorder:getComputedStyle(document.querySelector('.tv-upcoming-first')).borderTopColor,
            nextWidth:getComputedStyle(document.querySelector('.tv-upcoming-first')).borderTopWidth,
            upcomingFont: parseFloat(getComputedStyle(document.querySelector('.tv-upcoming .tv-result-players span')).fontSize)
          };
        });
        assert.equal(measurement.labels.length, 0, `etiquetas dos times ficam nos boxes em ${viewport.width}px: ${JSON.stringify(measurement.labels)}`);
        assert(measurement.scores, `placares ficam nos boxes em ${viewport.width}px`);
        assert(measurement.players, `atletas do próximo jogo ficam nos boxes em ${viewport.width}px`);
        assert.equal(measurement.nextBorder,'rgb(251, 191, 36)');assert.equal(measurement.nextWidth,'2px');
        assert(measurement.upcomingFont >= 10, 'nomes do próximo jogo seguem legíveis');
        if (viewport.width === 2048) {
          const pinned = await page.evaluate(() => {
            const root = document.getElementById('tv-root');
            const list = root.querySelector('.tv-results-list');
            const first = list.querySelector('.tv-result');
            for (let i = 0; i < 12; i++) {
              const copy = first.cloneNode(true);
              copy.classList.remove('tv-result-latest', 'tv-result-pinned');
              copy.removeAttribute('data-result-id');
              list.appendChild(copy);
            }
            first.setAttribute('data-result-id', 'fresh-visual-test');
            first.setAttribute('data-result-at', String(Date.now()));
            window.dispatchEvent(new Event('resize'));
            window.__tvReplaceMarkup(root.innerHTML);
            const active = root.querySelector('.tv-results-list');
            active.scrollTop = 150;
            const card = active.querySelector('.tv-result-latest');
            return { pinned:card.classList.contains('tv-result-pinned'),
              border:getComputedStyle(card).borderTopColor,
              position:getComputedStyle(card).position,
              top:card.getBoundingClientRect().top,
              listTop:active.getBoundingClientRect().top };
          });
          assert(pinned.pinned && pinned.position === 'sticky', 'último placar fica fixo durante a rolagem');
          assert.equal(pinned.border, 'rgb(251, 191, 36)', 'borda dourada usa a cor esperada');
          assert(Math.abs(pinned.top - pinned.listTop) < 2, 'card fixo permanece no topo da seção');
        }
        await page.close();
      }
      const customPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await customPage.setContent(fs.readFileSync(customCapture, 'utf8').replace(/<script src="[^"]*match-timing[^>]*><\/script>/, ''),
        { waitUntil: 'domcontentloaded' });
      const customBounds = await customPage.evaluate(() => ({
        board: document.querySelector('.tv-custom-board').getBoundingClientRect().toJSON(),
        courts: document.querySelector('.tv-custom-courts').getBoundingClientRect().toJSON()
      }));
      assert.equal(customBounds.board.height, 900, 'layout personalizado ocupa toda a altura');
      assert(customBounds.courts.height > 500, 'quadras personalizadas têm área visível');
      const fill = await customPage.evaluate(() => {
        const box = document.querySelector('.tv-custom-courts > .tv-courts');
        const cards = [...box.querySelectorAll('.tv-court')];
        const b = box.getBoundingClientRect(), last = cards[cards.length - 1].getBoundingClientRect();
        return { count:cards.length, gap:b.bottom - last.bottom,
          rowHeight:last.height, font:parseFloat(getComputedStyle(cards[0].querySelector('h2')).fontSize) };
      });
      assert.equal(fill.count, 6);
      assert(fill.gap < 15, 'última fileira alcança a borda inferior do box salvo');
      assert(fill.font >= 14, 'título da quadra permanece legível');
      await customPage.close();
      const moveerPage=await browser.newPage({viewport:{width:1920,height:1080}});
      const moveerHtml=fs.readFileSync(moveerCapture,'utf8').replaceAll('/assets/moveer-2026/tv/',
        'file://'+path.join(__dirname,'../assets/moveer-2026/tv/')+'/');
      await moveerPage.setContent(moveerHtml,{waitUntil:'domcontentloaded'});
      const idleBrand=await moveerPage.evaluate(()=>{
        const card=document.querySelector('.tv-moveer-idle-court');
        const heading=card?.querySelector('.tv-court-top');
        const brand=card?.querySelector('.tv-moveer-brand');
        if(!card||!heading||!brand)return null;
        const c=card.getBoundingClientRect(),h=heading.getBoundingClientRect(),b=brand.getBoundingClientRect();
        return {centerDelta:Math.abs((b.left+b.right-c.left-c.right)/2),belowHeading:b.top>=h.bottom,inside:b.bottom<=c.bottom+1};
      });
      assert(idleBrand&&idleBrand.centerDelta<=2&&idleBrand.belowHeading&&idleBrand.inside,
        'marca da quadra livre Moveer fica centralizada abaixo do título: '+JSON.stringify(idleBrand));
      const moveerBoxes=await moveerPage.evaluate(()=>{
        const box=name=>document.querySelector('.tv-custom-'+name).getBoundingClientRect();
        const courts=box('courts'),rankings=box('rankings'),results=box('results'),upcoming=box('upcoming'),qr=box('qr');
        const sponsor=document.querySelector('.tv-moveer-standing-brand').getBoundingClientRect();
        const pinned=document.querySelector('.tv-upcoming-pinned');
        const list=document.querySelector('.tv-upcoming-list');
        const first=pinned && pinned.querySelector('.tv-upcoming-first');
        const active=document.querySelector('.tv-moveer-active-court');
        const heading=active && active.querySelector('.tv-moveer-court-heading');
        const gameBox=active && active.querySelector('.tv-moveer-game-box');
        const rankingPanel=document.querySelector('.tv-custom-rankings .tv-rankings').getBoundingClientRect();
        const rankingTitle=document.querySelector('.tv-custom-rankings .tv-rankings>h2').getBoundingClientRect();
        const rankingGrid=document.querySelector('.tv-moveer-standings-grid').getBoundingClientRect();
        const qrImage=document.querySelector('.tv-custom-qr .tv-qr-code').getBoundingClientRect();
        const qrBrand=document.querySelector('.tv-custom-qr .tv-qr-brand').getBoundingClientRect();
        const eventMark=document.querySelector('.tv-moveer-event-mark');
        return {courtsRight:courts.right,rankingsLeft:rankings.left,rankingsRight:rankings.right,
          resultsLeft:results.left,resultsBottom:results.bottom,upcomingTop:upcoming.top,
          upcomingRight:upcoming.right,upcomingWidth:upcoming.width,qrLeft:qr.left,qrRight:qr.right,
          qrImageRight:qrImage.right,qrBrandRight:qrBrand.right,qrImageWidth:qrImage.width,
          eventMarkSize:eventMark && getComputedStyle(eventMark).backgroundSize,sponsorRight:sponsor.right,
          pinnedTop:pinned && pinned.getBoundingClientRect().top,
          pinnedBottom:pinned && pinned.getBoundingClientRect().bottom,
          listTop:list && list.getBoundingClientRect().top,
          firstNumber:first && first.textContent.match(/JOGO\s+\d+/)?.[0],
          firstBorder:first && getComputedStyle(first).borderTopColor,
          activeHeadingBottom:heading && heading.getBoundingClientRect().bottom,
          activeGameTop:gameBox && gameBox.getBoundingClientRect().top,
          activeGameBottom:gameBox && gameBox.getBoundingClientRect().bottom,
          activeCardBottom:active && active.getBoundingClientRect().bottom,
          activeOuterBorder:active && getComputedStyle(active).borderTopWidth,
          activeInnerBorder:gameBox && getComputedStyle(gameBox).borderTopWidth,
          activeInnerBorderColor:gameBox && getComputedStyle(gameBox).borderTopColor,
          gameMeta:gameBox && gameBox.querySelector('.tv-moveer-game-meta').textContent,
          rankingTopGap:rankingTitle.top-rankingPanel.top,
          rankingBottomGap:rankingPanel.bottom-rankingGrid.bottom,
          rankingTitleFont:parseFloat(getComputedStyle(document.querySelector('.tv-custom-rankings .tv-rankings>h2')).fontSize),
          resultsTitleFont:parseFloat(getComputedStyle(document.querySelector('.tv-custom-results h2')).fontSize),
          courtCount:document.querySelectorAll('.tv-moveer-courts>.tv-court').length,
          standingCount:document.querySelectorAll('.tv-custom-rankings .tv-fast8-standing').length,
          idleLogoCount:document.querySelectorAll('.tv-moveer-idle-court .tv-moveer-brand').length,
          headerLogoCount:document.querySelectorAll('.tv-custom-header .tv-moveer-event-logo').length};
      });
      const leftGap=moveerBoxes.rankingsLeft-moveerBoxes.courtsRight;
      const rightGap=moveerBoxes.resultsLeft-moveerBoxes.rankingsRight;
      const qrGap=moveerBoxes.qrLeft-moveerBoxes.upcomingRight;
      assert(Math.abs(leftGap-1920*.004)<1 && Math.abs(leftGap-rightGap)<1 && Math.abs(rightGap-qrGap)<1,
        'quadras, classificação, coluna direita e QR têm folgas iguais '+JSON.stringify({leftGap,rightGap,qrGap}));
      assert(moveerBoxes.resultsBottom<moveerBoxes.upcomingTop &&
        qrGap>6,'resultados ficam acima de próximos jogos e QR tem vão próprio');
      assert(moveerBoxes.upcomingWidth>400 && moveerBoxes.qrImageWidth>150 &&
        Math.abs(moveerBoxes.qrImageRight-moveerBoxes.qrRight)<10 &&
        Math.abs(moveerBoxes.qrBrandRight-moveerBoxes.qrRight)<10,
        'próximos jogos ganha largura e QR com convite fica alinhado à direita');
      assert.equal(moveerBoxes.eventMarkSize,'contain','logo oficial aparece inteiro na classificação');
      assert(moveerBoxes.courtCount===6 && moveerBoxes.standingCount===5 && moveerBoxes.idleLogoCount===1,
        'seis quadras, cinco grupos e logo na quadra livre');
      assert.equal(moveerBoxes.headerLogoCount,0,'marca do evento não é espremida no cabeçalho');
      assert(moveerBoxes.activeHeadingBottom<=moveerBoxes.activeGameTop &&
        moveerBoxes.activeCardBottom-moveerBoxes.activeGameBottom<12 &&
        /JOGO\s+\d+.*Grupo\s+\d+.*Fem C/.test(moveerBoxes.gameMeta),
        'quadra e fase ficam fora do box; jogo, grupo e categoria ocupam o topo interno');
      assert.equal(moveerBoxes.activeOuterBorder,'0px','rótulos da quadra ficam fora da moldura');
      assert.equal(moveerBoxes.activeInnerBorder,'2px','moldura dourada envolve somente o jogo');
      assert.equal(moveerBoxes.activeInnerBorderColor,'rgb(251, 191, 36)');
      assert(Math.abs(moveerBoxes.rankingTopGap-moveerBoxes.rankingBottomGap)<16,
        'classificação ocupa a altura com margens superior e inferior equivalentes');
      assert(moveerBoxes.rankingTitleFont<=moveerBoxes.resultsTitleFont+1,
        'título da classificação acompanha o tamanho dos demais títulos da TV: '+JSON.stringify({ ranking:moveerBoxes.rankingTitleFont,results:moveerBoxes.resultsTitleFont }));
      assert(moveerBoxes.sponsorRight<=moveerBoxes.rankingsRight+1,
        'patrocinador cabe na sexta célula da classificação');
      assert(moveerBoxes.firstNumber==='JOGO 42' && moveerBoxes.firstBorder==='rgb(251, 191, 36)' &&
        moveerBoxes.pinnedTop>=moveerBoxes.upcomingTop && moveerBoxes.pinnedBottom<=moveerBoxes.listTop+1,
        'jogo imediato fica fixo no topo de Próximos jogos com borda dourada');
      const pinnedAfterScroll=await moveerPage.evaluate(()=>{
        const pinned=document.querySelector('.tv-upcoming-pinned'),list=document.querySelector('.tv-upcoming-list');
        list.scrollTop=list.scrollHeight;
        return pinned.getBoundingClientRect().top;
      });
      assert.equal(pinnedAfterScroll,moveerBoxes.pinnedTop,'rolagem dos demais jogos não desloca o primeiro');
      await moveerPage.close();
      const moveerOverflowPage=await browser.newPage({viewport:{width:1920,height:1080}});
      await moveerOverflowPage.setContent(fs.readFileSync(moveerOverflowCapture,'utf8'),{waitUntil:'domcontentloaded'});
      const moveerOverflow=await moveerOverflowPage.evaluate(()=>{
        const panel=document.querySelector('.tv-custom-rankings .tv-rankings');
        const cards=[...panel.querySelector('.tv-moveer-standings-grid:not([data-tv-loop-repeat])').querySelectorAll('.tv-fast8-standing')];
        const before=cards.at(-1).getBoundingClientRect().bottom;
        panel.scrollTop=panel.scrollHeight;
        return {count:cards.length,scrollable:panel.scrollHeight>panel.clientHeight+2,
          before,lastBottom:cards.at(-1).getBoundingClientRect().bottom,panelBottom:panel.getBoundingClientRect().bottom};
      });
      assert.equal(moveerOverflow.count,6,'Mover mantém os seis grupos protegidos no DOM');
      assert(moveerOverflow.scrollable && moveerOverflow.before>moveerOverflow.panelBottom,
        'grupo excedente ativa rolagem em vez de desaparecer sob o corte');
      assert(moveerOverflow.lastBottom<=moveerOverflow.panelBottom+2,
        'o último grupo do Mover fica legível ao rolar a classificação');
      const moveerSticky=await moveerOverflowPage.evaluate(()=>{
        const panel=document.querySelector('.tv-custom-rankings .tv-rankings');
        const title=panel.querySelector(':scope > h2');
        const start=title.getBoundingClientRect().top;
        panel.scrollTop=panel.scrollHeight/2;
        return {start,end:title.getBoundingClientRect().top,
          clones:panel.querySelectorAll(':scope > h2[data-tv-loop-repeat]').length,
          grid:panel.querySelector('.tv-moveer-standings-grid:not([data-tv-loop-repeat])').getBoundingClientRect().top};
      });
      assert(Math.abs(moveerSticky.end-moveerSticky.start)<2,'título da classificação Mover permanece fixo');
      assert.equal(moveerSticky.clones,0,'título não entra no ciclo de grupos do Mover');
      await moveerOverflowPage.close();
      const seriesPage=await browser.newPage({viewport:{width:1920,height:1080}});
      await seriesPage.setContent(fs.readFileSync(seriesCapture,'utf8'),{waitUntil:'domcontentloaded'});
      const seriesGeometry=await seriesPage.evaluate(()=>{
        const game=document.querySelector('.tv-quartet-variant .tv-court-active');
        const label=game.querySelector('.tv-court-top h2');
        const names=[...game.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-players > span')];
        const scores=[...game.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-score')];
        const inside=el=>{const a=el.getBoundingClientRect(),b=game.getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1};
        return {numberFont:parseFloat(getComputedStyle(label).fontSize),nameFont:parseFloat(getComputedStyle(names[0]).fontSize),
          names:names.length,allInside:[...names,...scores].every(inside),
          gameCount:game.textContent.match(/JOGO \d+/g)?.length||0,
          stackedSeries:game.querySelectorAll('.tv-series-game').length};
      });
      assert(seriesGeometry.nameFont>=seriesGeometry.numberFont*.7,
        `nomes da quadra permanecem legíveis: ${JSON.stringify(seriesGeometry)}`);
      assert.equal(seriesGeometry.names,4,'os quatro atletas do jogo ativo aparecem na quadra');
      assert.equal(seriesGeometry.gameCount,1,'a quadra mostra somente um jogo por vez');
      assert.equal(seriesGeometry.stackedSeries,0,'o quarteto não empilha a série na TV');
      assert(seriesGeometry.allInside,'nomes e placares cabem no box da quadra');
      await seriesPage.setViewportSize({width:1024,height:768});
      const compactCourt=await seriesPage.evaluate(()=>{
        const card=document.querySelector('.tv-quartet-variant .tv-court-active');
        const bounds=card.getBoundingClientRect();
        const names=[...card.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-players > span')];
        return {font:parseFloat(getComputedStyle(names[0]).fontSize),count:names.length,
          inside:names.every(name=>{const box=name.getBoundingClientRect();return box.top>=bounds.top-1&&box.bottom<=bounds.bottom+1&&box.left>=bounds.left-1&&box.right<=bounds.right+1;})};
      });
      assert(compactCourt.count===4&&compactCourt.inside&&compactCourt.font>=14,
        'quatro nomes cabem em 1024×768: '+JSON.stringify(compactCourt));
      await seriesPage.close();
      const quartetPage=await browser.newPage({viewport:{width:1920,height:1080}});
      const quartetRenderStarted=performance.now();
      await quartetPage.setContent(fs.readFileSync(quartetCapture,'utf8'),{waitUntil:'domcontentloaded'});
      await quartetPage.addScriptTag({content:compactFitSource});
      await quartetPage.evaluate(()=>window._tvFitCompactRankings());
      assert.equal(await quartetPage.evaluate(() => [...document.querySelectorAll('style')].some(style =>
        style.textContent.includes('.tv-quartet-variant .tv-custom-board-event .tv-qr-event .tv-qr-tournament-logo-event-image{height:auto;max-height:100%;aspect-ratio:1;object-fit:cover;border-radius:50%;clip-path:circle(50% at 50% 50%)}'))),true,
      'o CSS gerado recorta o logo do torneio em círculo acima do QR na variante de quartetos');
      const quartetRenderMs=performance.now()-quartetRenderStarted;
      const quartetGeometry=await quartetPage.evaluate(()=>{
        const cards=[...document.querySelectorAll('.tv-quartet-variant .tv-fast8-standing')];
        const first=cards[0],table=first.querySelector('table'),row=first.querySelector('tbody tr');
        const movement=row.querySelector('td:nth-child(3)');
        movement.innerHTML='<span class="tv-standing-movement tv-standing-up">▲2</span>';
        const arrows=[...document.querySelectorAll('.tv-quartet-variant .tv-fast8-standing th:nth-child(3)')];
        const gapToWins=(cell,selector)=>{
          const content=cell.querySelector(selector),wins=cell.nextElementSibling;
          const range=document.createRange();range.selectNodeContents(wins);
          return range.getBoundingClientRect().left-content.getBoundingClientRect().right;
        };
        const header=document.querySelector('.tv-quartet-preset .tv-custom-header').getBoundingClientRect();
        const title=document.querySelector('.tv-quartet-preset .tv-header h1').getBoundingClientRect();
        const clock=document.querySelector('.tv-quartet-preset .tv-header time').getBoundingClientRect();
        return {count:cards.length,categories:document.querySelectorAll('.tv-standing-category-title').length,
          headerLeft:header.left,headerRight:header.right,titleLeft:title.left,clockRight:clock.right,
          cardHeight:first.getBoundingClientRect().height,
          tableHeight:table.getBoundingClientRect().height,rowHeight:row.getBoundingClientRect().height,
          overflow:cards.filter(card=>card.scrollHeight>card.clientHeight+2).length,
          arrowOverlap:arrows.filter(cell=>cell.querySelector('.tv-standing-arrows').getBoundingClientRect().right>
            cell.getBoundingClientRect().right+1).length,
          headerArrowWinGap:gapToWins(arrows[0],'.tv-standing-arrows'),
          rowArrowWinGap:gapToWins(movement,'.tv-standing-movement'),
          tied:getComputedStyle(first.querySelector('.tv-fast8-tied')).color,
          nameWrap:[...document.querySelectorAll('.tv-quartet-variant .tv-standing-name')]
            .filter(name=>name.getClientRects().length>1).length};
      });
      const logoAlignment=await quartetPage.evaluate(()=>{
        const top=selector=>document.querySelector(selector)?.getBoundingClientRect().top;
        return {logo:top('.tv-qr-tournament-logo-event'),upcoming:top('.tv-custom-upcoming .tv-upcoming'),
          qr:top('.tv-custom-qr')};
      });
      assert(Math.abs(logoAlignment.logo-logoAlignment.upcoming)<=2,
        'logo alinha ao topo dos próximos jogos: '+JSON.stringify(logoAlignment));
      assert.equal(quartetGeometry.count,13,'todas as classificações do mesmo dia permanecem no painel central');
      assert.equal(quartetGeometry.categories,6,'cada categoria tem um único título de bloco');
      assert.equal(quartetGeometry.overflow,0,'nenhuma classificação excede seu card');
      assert.equal(quartetGeometry.arrowOverlap,0,'setas cabem na coluna de variação');
      assert(quartetGeometry.headerArrowWinGap>=3 && quartetGeometry.rowArrowWinGap>=3,
        'setas do cabeçalho e atleta ficam separadas das vitórias: '+JSON.stringify(quartetGeometry));
      assert(quartetGeometry.tableHeight<quartetGeometry.cardHeight*.85 && quartetGeometry.rowHeight<28,
        'a tabela não estica quatro atletas pela altura toda do card');
      assert.equal(quartetGeometry.tied,'rgb(251, 191, 36)','todos empatados, inclusive no grupo inicial 0–0, ficam amarelos');
      assert.equal(quartetGeometry.nameWrap,0,'nomes ficam em uma linha');
      const quartetSticky=await quartetPage.evaluate(()=>{
        window.dispatchEvent(new Event('resize'));
        const panel=document.querySelector('.tv-quartet-variant .tv-custom-rankings>.tv-rankings');
        const scroller=panel.querySelector(':scope > .tv-rankings-scroll');
        const title=panel.querySelector(':scope > h2');
        const start=title.getBoundingClientRect().top;
        scroller.scrollTop=scroller.scrollHeight/2;
        return {start,end:title.getBoundingClientRect().top,
          clonedTitles:scroller.querySelectorAll(':scope > h2[data-tv-loop-repeat]').length,
          scrolling:scroller.scrollTop>0,
          panelStatic:panel.scrollTop===0 && !panel.hasAttribute('data-tv-autoscroll') && !scroller.hasAttribute('data-tv-autoscroll')};
      });
      assert(!quartetSticky.scrolling && Math.abs(quartetSticky.end-quartetSticky.start)<2,
        'título da classificação fica fixo e os 13 grupos não rolam');
      assert(quartetSticky.panelStatic,'o compacto não recebe rolagem automática');
      assert.equal(quartetSticky.clonedTitles,0,'o título não é duplicado no ciclo');
      const zeroCycle=await quartetPage.evaluate(()=>{
        const panel=document.createElement('div');
        panel.setAttribute('data-tv-autoscroll','synthetic-cycle');
        panel.style.cssText='position:absolute;top:-1000px;width:20px;height:3px;display:flex;overflow:auto';
        const item=document.createElement('span');item.style.cssText='display:block;flex:none;width:10px;height:10px';
        panel.appendChild(item);document.body.appendChild(panel);
        const overflowing=panel.scrollHeight>panel.clientHeight+2;
        window.dispatchEvent(new Event('resize'));
        const clones=panel.querySelectorAll(':scope > [data-tv-loop-repeat]').length;
        panel.remove();
        return {overflowing,clones};
      });
      assert(zeroCycle.overflowing,'fixture de ciclo curto entra no ramo de overflow');
      assert.equal(zeroCycle.clones,0,'ciclo curto limpa as cópias criadas nesta tentativa');
      assert(quartetGeometry.titleLeft<=quartetGeometry.headerLeft+2 &&
        quartetGeometry.clockRight>=1918 && quartetGeometry.headerRight>=1918,
        'título e relógio ocupam as bordas esquerda e direita do cabeçalho');
      assert(Number.isFinite(quartetRenderMs),'tempo de montagem dos 13 grupos medido');
      process.stdout.write(`TV: 13 grupos montados em ${Math.round(quartetRenderMs)} ms\n`);
      if(process.env.SP_TV_QUARTET_SCREENSHOT) await quartetPage.screenshot({path:process.env.SP_TV_QUARTET_SCREENSHOT});
      const livePage=await browser.newPage({viewport:{width:1512,height:982}});
      await livePage.setContent(fs.readFileSync(quartetLiveCapture,'utf8'),{waitUntil:'domcontentloaded'});
      await livePage.addScriptTag({content:courtFitSource});
      for (const viewport of [{width:1512,height:982},{width:1920,height:1080}]) {
        await livePage.setViewportSize(viewport);
        await assertEmptyCourtHeader(livePage,'quarteto');
        const courtNames=await livePage.evaluate(()=>{
          const card=document.querySelector('.tv-quartet-variant .tv-court-active');
          if(!card) return null;
          const examples=['CAROL VARALLI','MARCO STRICAGNOLO','ARNALDO MENEZES','DADA CAVALCANTE'];
          card.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-player-text').forEach((el,index)=>{el.textContent=examples[index%examples.length];});
          window._tvFitSingleCourtNames(document);
          const h2=card.querySelector('.tv-court-top h2').getBoundingClientRect();
          const phase=card.querySelector('.tv-court-phase').getBoundingClientRect();
          const texts=[...card.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-player-text')].map(el=>{
            const style=getComputedStyle(el),rect=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
            const base=el.parentElement.style.fontSize;
            el.parentElement.style.fontSize='';
            const standard=parseFloat(getComputedStyle(el.parentElement).fontSize);
            el.parentElement.style.fontSize=base;
            return {lines:el.scrollHeight/parseFloat(style.lineHeight),width:el.scrollWidth-el.clientWidth,
              inside:rect.left>=parent.left-1&&rect.right<=parent.right+1,font:parseFloat(style.fontSize),
              height:el.scrollHeight,standard,oneLineHeight:Math.ceil(standard*1.1),
              lineHeight:parseFloat(style.lineHeight),clamped:el.classList.contains('tv-player-text-clamped')};
          });
          const boxes=[...card.querySelectorAll('.tv-series-focus-panel:not([hidden]) .tv-players')].map(box=>({
            used:[...box.querySelectorAll(':scope > span')].reduce((sum,row)=>sum+row.scrollHeight,0),
            available:box.clientHeight
          }));
          return {alignment:Math.abs(h2.left-phase.left),texts,boxes};
        });
        assert(courtNames&&courtNames.texts.length,'card ativo de quarteto tem nomes medíveis');
        assert(courtNames.alignment<=2,'fase alinha com número da quadra: '+JSON.stringify(courtNames));
        assert(courtNames.texts.every(item=>item.lines<=2.1&&item.width<=2&&item.inside),
          'nomes longos cabem em até duas linhas sem corte: '+JSON.stringify(courtNames));
        assert(courtNames.texts.every(item=>!item.clamped && item.height<=2.1*item.lineHeight+2 &&
          Math.abs(item.lineHeight-item.font*1.2)<=1),
          'nomes quebrados têm altura compacta e mesma entrelinha medida/renderizada: '+JSON.stringify(courtNames));
        assert(courtNames.texts.some(item=>item.lines>1.3),
          'fixture exercita ao menos um nome realmente quebrado: '+JSON.stringify(courtNames));
        assert(courtNames.boxes.every(box=>box.used<=box.available+2),
          'duas atletas cabem na altura da caixa: '+JSON.stringify(courtNames));
      }
      await livePage.setViewportSize({width:1512,height:982});
      const liveLogoAlignment=await livePage.evaluate(()=>{
        const top=selector=>document.querySelector(selector)?.getBoundingClientRect().top;
        return {logo:top('.tv-qr-tournament-logo-event'),upcoming:top('.tv-custom-upcoming .tv-upcoming')};
      });
      assert(Math.abs(liveLogoAlignment.logo-liveLogoAlignment.upcoming)<=2,
        'em 1512×982 o logo acompanha o topo dos próximos jogos: '+JSON.stringify(liveLogoAlignment));
      const liveCycle=await livePage.evaluate(()=>{
        window.dispatchEvent(new Event('resize'));
        const panel=document.querySelector('.tv-quartet-variant .tv-rankings');
        const scroller=panel.querySelector(':scope > .tv-rankings-scroll');
        const title=panel.querySelector(':scope > h2');
        const top=title.getBoundingClientRect().top;
        const positions=[];
        for(const fraction of [0,.5,.99]){
          scroller.scrollTop=(scroller.scrollHeight-scroller.clientHeight)*fraction;
          const titleRect=title.getBoundingClientRect(),scrollRect=scroller.getBoundingClientRect();
          positions.push({titleTop:titleRect.top,scrollTop:scroller.scrollTop,
            below:titleRect.bottom<=scrollRect.top+1,
            covered:document.elementFromPoint(titleRect.right-2,titleRect.top+2)===title});
        }
        return {top,positions,repeat:scroller.querySelectorAll(':scope > [data-tv-loop-repeat]').length,
          clonedTitle:scroller.querySelectorAll('h2[data-tv-loop-repeat]').length,
          scrollable:scroller.scrollHeight>scroller.clientHeight+2};
      });
      assert(liveCycle.repeat===0 && liveCycle.clonedTitle===0 && liveCycle.positions.every(item=>item.scrollTop===0),
        'treze grupos não iniciam ciclo nem clonam a grade');
      assert(liveCycle.positions.every(item=>Math.abs(item.titleTop-liveCycle.top)<1&&item.below&&item.covered),
        'título permanece contido acima da área rolável durante todo o ciclo: '+JSON.stringify(liveCycle));
      const refreshed=await livePage.evaluate(()=>{
        const root=document.getElementById('tv-root');
        window.__tvReplaceMarkup(root.innerHTML);
        const panel=document.querySelector('.tv-quartet-variant .tv-rankings');
        const scroller=panel.querySelector(':scope > .tv-rankings-scroll');
        const title=panel.querySelector(':scope > h2');
        return {titleTop:title.getBoundingClientRect().top,panelTop:panel.getBoundingClientRect().top,
          repeat:scroller.querySelectorAll(':scope > [data-tv-loop-repeat]').length,
          clonedTitle:scroller.querySelectorAll('h2').length};
      });
      assert(refreshed.titleTop>=refreshed.panelTop && refreshed.repeat===0 && refreshed.clonedTitle===0,
        'atualização do conteúdo mantém o título fora do ciclo: '+JSON.stringify(refreshed));
      const logoNodes=await livePage.evaluate(()=>{
        const root=document.getElementById('tv-root');
        const markup='<div class="tv-qr"><img class="tv-qr-tournament-logo-event-image" src="event.svg" alt=""><img class="tv-qr-tournament-logo" src="plain.svg" alt="Logo"></div>'+
          '<header class="tv-header"><img src="header.svg" alt=""></header><img class="tv-placed-logo" src="placed.svg" alt="Logo">';
        root.innerHTML=markup;
        const selectors=['.tv-qr img.tv-qr-tournament-logo-event-image','.tv-qr img.tv-qr-tournament-logo','.tv-header > img','img.tv-placed-logo'];
        const before=selectors.map(selector=>root.querySelector(selector));
        window.__tvReplaceMarkup(markup);
        const same=selectors.map((selector,index)=>root.querySelector(selector)===before[index]);
        window.__tvReplaceMarkup(markup.replace('src="event.svg"','src="event-new.svg"'));
        return {same,changed:root.querySelector(selectors[0])!==before[0],src:root.querySelector(selectors[0]).getAttribute('src')};
      });
      assert(logoNodes.same.every(Boolean)&&logoNodes.changed&&logoNodes.src==='event-new.svg',
        'imagens iguais conservam o nó carregado; src novo substitui: '+JSON.stringify(logoNodes));
      await livePage.close();
      const savedLayoutPage=await browser.newPage({viewport:{width:1920,height:1080}});
      await savedLayoutPage.setContent(fs.readFileSync(quartetCapture,'utf8').replace(' tv-quartet-preset',''),
        {waitUntil:'domcontentloaded'});
      const savedHeader=await savedLayoutPage.evaluate(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        return {headerLeft:rect('.tv-custom-header').left,headerRight:rect('.tv-custom-header').right,
          titleLeft:rect('.tv-header h1').left,clockRight:rect('.tv-header time').right};
      });
      assert(savedHeader.titleLeft<=savedHeader.headerLeft+2&&savedHeader.clockRight>=1918,
        'layout de quarteto salvo mantém título e relógio nas bordas: '+JSON.stringify(savedHeader));
      await savedLayoutPage.close();
      for (const variant of quartetVariants) {
        if(variant.count===16) await quartetPage.setViewportSize({width:1512,height:826});
        await quartetPage.setContent(fs.readFileSync(variant.path,'utf8'),{waitUntil:'domcontentloaded'});
        await quartetPage.addScriptTag({content:compactFitSource});
        if(variant.count===16) await quartetPage.evaluate(()=>{
          const root=document.getElementById('tv-root');
          const names=root.querySelectorAll('.tv-standing-name');
          if(names.length<43) throw new Error('fixture de 16 grupos incompleto');
          [0,18,42].forEach(index=>{names[index].textContent='M'.repeat(14);});
        });
        await quartetPage.evaluate(()=>window._tvFitCompactRankings());
        const sizes=await quartetPage.evaluate(()=>{
          const cards=[...document.querySelectorAll('.tv-quartet-variant .tv-fast8-standing')];
          const scroller=document.querySelector('.tv-quartet-variant .tv-rankings-scroll');
          const before=scroller.scrollTop;
          scroller.scrollTop=scroller.scrollHeight;
          const lastVisible=cards.at(-1).getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom+2;
          const compact=document.querySelector('.tv-rankings.tv-quartet-compact');
          const widths=[...document.querySelectorAll('.tv-fast8-standing table')].map(table=>{
            const name=table.querySelector('td:nth-child(2)'),arrows=table.querySelector('th:nth-child(3)');
            return {name:+getComputedStyle(name).width.replace('px',''),arrows:+getComputedStyle(arrows).width.replace('px','')};
          });
          const nameOverflow=[...document.querySelectorAll('.tv-standing-name')].filter(name=>
            name.getBoundingClientRect().right>name.parentElement.getBoundingClientRect().right+1).length;
          const grid=scroller.querySelector('.tv-moveer-standings-grid');
          const scale=Number((grid.style.transform.match(/scale\(([^)]+)\)/)||[])[1]||1);
          return {count:cards.length,scale,overflow:cards.filter(card=>card.scrollHeight>card.clientHeight+2).length,
            categories:document.querySelectorAll('.tv-standing-category').length,
            scrollable:scroller.scrollHeight>scroller.clientHeight+2,scrolled:scroller.scrollTop>before,lastVisible,
            repeats:scroller.querySelectorAll('[data-tv-loop-repeat]').length,compact:!!compact,nameOverflow,widths};
        });
        assert.equal(sizes.count,variant.count,`${variant.count} grupos protegidos ficam na tela`);
        if(variant.count===1) assert(sizes.scale<=1.35+0.001,'um grupo respeita teto de ampliação');
        assert.equal(sizes.overflow,0,`${variant.count} grupos não cortam as tabelas`);
        assert(sizes.categories>0,'grupos continuam dentro de blocos de categoria');
        if(variant.count<=16) assert(sizes.compact && !sizes.scrolled && sizes.lastVisible && sizes.repeats===0,
          `${variant.count} grupos permanecem visíveis sem rolagem: ${JSON.stringify(sizes)}`);
        if(variant.count===17) assert(!sizes.compact && sizes.scrollable && sizes.scrolled && sizes.lastVisible,
          'mais de 16 grupos continuam roláveis');
        if(variant.count===13) assert(sizes.compact && !sizes.scrolled && sizes.lastVisible && sizes.repeats===0,
          'treze grupos em categorias desiguais permanecem visíveis sem rolagem');
        if(variant.count===16) assert.equal(sizes.categories,4,'dezesseis grupos ocupam quatro blocos de categoria');
        if(variant.count===16) {
          assert(sizes.compact && sizes.nameOverflow===0,'modo compacto preserva nomes longos: '+JSON.stringify(sizes));
          assert(sizes.widths.length===16&&sizes.widths.every(col=>col.name>125&&col.arrows>12),
            'nomes e setas mantêm largura mensurável: '+JSON.stringify(sizes.widths));
          assert(!sizes.scrolled && sizes.repeats===0 && sizes.lastVisible,'16 grupos cabem sem rolagem ou duplicação em 1512×826');
          await quartetPage.setViewportSize({width:1024,height:768});
          const small=await quartetPage.evaluate(()=>{
            window._tvFitCompactRankings();
            const scroller=document.querySelector('.tv-quartet-variant .tv-rankings-scroll');
            const grid=scroller.querySelector('.tv-moveer-standings-grid');
            const last=[...scroller.querySelectorAll('.tv-fast8-standing')].at(-1);
            const names=[...scroller.querySelectorAll('.tv-standing-name')];
            return {lastVisible:last.getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom+2,
              gridFits:grid.getBoundingClientRect().right<=scroller.getBoundingClientRect().right+2,
              repeats:scroller.querySelectorAll('[data-tv-loop-repeat]').length,scrollTop:scroller.scrollTop,
              minFont:Math.min(...names.map(name=>parseFloat(getComputedStyle(name).fontSize)))};
          });
          assert(small.lastVisible && small.gridFits && small.repeats===0 && small.scrollTop===0,
            '16 grupos cabem sem rolagem em 1024×768: '+JSON.stringify(small));
          process.stdout.write(`TV: menor fonte em 1024×768: ${small.minFont}px\n`);
          await quartetPage.setViewportSize({width:1512,height:893});
          const medium=await quartetPage.evaluate(()=>{
            window._tvFitCompactRankings();
            const scroller=document.querySelector('.tv-quartet-variant .tv-rankings-scroll');
            const last=[...scroller.querySelectorAll('.tv-fast8-standing')].at(-1);
            return {lastVisible:last.getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom+2,
              repeats:scroller.querySelectorAll('[data-tv-loop-repeat]').length,scrollTop:scroller.scrollTop};
          });
          assert(medium.lastVisible && medium.repeats===0 && medium.scrollTop===0,'16 grupos cabem sem rolagem em 1512×893');
          await quartetPage.setViewportSize({width:1920,height:1080});
          const large=await quartetPage.evaluate(()=>{
            window._tvFitCompactRankings();
            const scroller=document.querySelector('.tv-quartet-variant .tv-rankings-scroll');
            const grid=scroller.querySelector('.tv-moveer-standings-grid');
            const last=[...scroller.querySelectorAll('.tv-fast8-standing')].at(-1);
            return {lastVisible:last.getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom+2,
              gap:scroller.getBoundingClientRect().bottom-last.getBoundingClientRect().bottom,
              visualHeight:grid.offsetHeight*Number((grid.style.transform.match(/scale\(([^)]+)\)/)||[])[1]||1),
              height:scroller.clientHeight,
              repeats:scroller.querySelectorAll('[data-tv-loop-repeat]').length,scrollTop:scroller.scrollTop};
          });
          assert(large.lastVisible && large.repeats===0 && large.scrollTop===0,'16 grupos cabem sem rolagem ou duplicação em 1920×1080');
          assert(large.gap<35 && large.visualHeight<=large.height+1,
            '16 grupos ocupam a altura disponível sem vazamento em 1920×1080: '+JSON.stringify(large));
        }
      }
      await quartetPage.close();
      const camisPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      const camisLogo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><ellipse cx="200" cy="200" rx="127" ry="196" fill="white"/></svg>');
      await camisPage.setContent(fs.readFileSync(camisCapture, 'utf8').replace(/<script src="[^"]*match-timing[^>]*><\/script>/, '')
        .replace('src="logo.png"', 'src="' + camisLogo + '"'),
        { waitUntil: 'domcontentloaded' });
      const camisBounds = await camisPage.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const board = rect('.tv-custom-board-event'), header = rect('.tv-custom-header');
        const courts = rect('.tv-custom-courts'), results = rect('.tv-custom-results');
        const upcoming = rect('.tv-custom-upcoming'), qrBox = rect('.tv-custom-qr');
        const logo = rect('.tv-qr-tournament-logo-event'), logoImage = rect('.tv-qr-tournament-logo-event-image');
        const qr = rect('.tv-qr-event .tv-qr-code');
        const brand = rect('.tv-qr-event .tv-qr-brand');
        return { boardRight:board.right, boardBottom:board.bottom, headerRight:header.right,
          resultsRight:results.right, courtsBottom:courts.bottom, upcomingBottom:upcoming.bottom,
          qrBottom:qrBox.bottom, brandBottom:brand.bottom, qrWidth:qr.width,
          logoWidth:logo.width,
          logoImageLeft:logoImage.left, logoImageRight:logoImage.right,
          logoLeft:logo.left, logoRight:logo.right,
          logoImageTop:logoImage.top, logoImageBottom:logoImage.bottom, logoTop:logo.top, logoBottom:logo.bottom,
          brandWidth:brand.width, upcomingWidth:upcoming.width,
          logoCenter:(logo.left+logo.right)/2,
          qrCenter:(qr.left+qr.right)/2, brandCenter:(brand.left+brand.right)/2,
          qrBoxCenter:(qrBox.left+qrBox.right)/2 };
      });
      assert(Math.abs(camisBounds.headerRight - camisBounds.boardRight) < 2,
        'cabeçalho CAMIS chega à borda direita');
      assert(Math.abs(camisBounds.resultsRight - camisBounds.boardRight) < 2,
        'resultados CAMIS chegam à borda direita');
      assert(Math.abs(camisBounds.courtsBottom - camisBounds.boardBottom) < 2 &&
        Math.abs(camisBounds.upcomingBottom - camisBounds.boardBottom) < 2,
      'quadras e próximos jogos CAMIS chegam à borda inferior');
      assert(Math.abs(camisBounds.qrBottom - camisBounds.boardBottom) < 2 &&
        Math.abs(camisBounds.brandBottom - camisBounds.upcomingBottom) < 2,
      'chamada Scoreplace alinha com a base de próximos jogos');
      assert(['logoCenter','qrCenter','brandCenter'].every(key =>
        Math.abs(camisBounds[key] - camisBounds.qrBoxCenter) < 2),
      `logo, QR e chamada ficam centralizados na coluna: ${JSON.stringify(camisBounds)}`);
      assert(camisBounds.qrWidth > 150 && camisBounds.logoWidth > 180 &&
        camisBounds.brandWidth > 150 && camisBounds.upcomingWidth < 430 &&
        camisBounds.logoImageLeft >= camisBounds.logoLeft - 1 &&
        camisBounds.logoImageRight <= camisBounds.logoRight + 1 &&
        camisBounds.logoImageTop >= camisBounds.logoTop - 1 &&
        camisBounds.logoImageBottom <= camisBounds.logoBottom + 1,
      'a imagem inteira do logo cabe na coluna sem corte: ' + JSON.stringify(camisBounds));
      await camisPage.close();
      for(const viewport of [{width:1920,height:1080},{width:3840,height:2160}]) {
        const page=await browser.newPage({viewport});
        const errors=[];page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/js/domain/match-timing.js*',route=>route.fulfill({path:path.join(__dirname,'../js/domain/match-timing.js'),contentType:'application/javascript'}));
        await page.route('https://qr.example/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'}));
        await page.setContent(fs.readFileSync(super8Capture,'utf8'),{waitUntil:'domcontentloaded'});
        await assertGameClocksFit(page, '.tv-super8-lane-header strong[data-tv-court-clock]', 'Super 8');
        const payload=html=>html.match(/<div id="tv-root">([\s\S]*?)<div id="tv-sponsor"/)[1].replace(/<\/div>$/,'');
        const full=payload(fs.readFileSync(super8Capture,'utf8')),single=payload(fs.readFileSync(super8Single,'utf8')),
          idle=payload(fs.readFileSync(super8Idle,'utf8')),advanced=payload(fs.readFileSync(super8Advanced,'utf8'));
        await page.evaluate(()=>{
          const css=document.querySelector('[data-tv-super8-layout]').textContent;
          document.head.querySelectorAll('style').forEach(n=>n.textContent=n.textContent.replace(css,''));
          const old=document.createElement('style');old.textContent='.tv-super8-games.tv-series-games{overflow-y:auto}';document.head.appendChild(old);
          document.querySelectorAll('.tv-super8-lane-header strong').forEach(n=>n.textContent='Tempo de jogo 00:00:30');
          document.querySelectorAll('.tv-super8-standing .tv-standing-name').forEach(n=>n.textContent='Atleta Sobrenome Composto');
          if (window.__tvFitLabels) window.__tvFitLabels();
        });
        const geometry=await page.evaluate(()=>{
          const rect=n=>n.getBoundingClientRect().toJSON();
          return {groups:[...document.querySelectorAll('.tv-super8-group')].map(rect),sponsorAreas:[...document.querySelectorAll('.tv-super8-group')].map(n=>({play:rect(n.querySelector('.tv-super8-play')),table:rect(n.querySelector('.tv-super8-standing')),areas:[...n.querySelectorAll('[data-tv-court]')].map(rect)})),anchors:document.querySelectorAll('[data-tv-court]').length,
            clocks:document.querySelectorAll('.tv-super8-lane-header strong').length,innerClocks:document.querySelectorAll('.tv-super8-games [data-tv-start]').length,
            cards:[...document.querySelectorAll('.tv-super8-games')].map(n=>n.querySelectorAll('.tv-series-game').length),
            rows:[...document.querySelectorAll('.tv-super8-standing tbody')].map(n=>n.children.length),
            tables:[...document.querySelectorAll('.tv-super8-standing')].map(n=>({box:rect(n),table:rect(n.querySelector('table')),play:rect(n.previousElementSibling),foot:rect(n.querySelector('p'))})),
            results:rect(document.querySelector('.tv-custom-results')),upcoming:rect(document.querySelector('.tv-custom-upcoming')),
            headings:[...document.querySelectorAll('.tv-super8-lane-header')].map(n=>({title:rect(n.querySelector('h3')),time:rect(n.querySelector('strong')),head:rect(n)})),
            loops:document.querySelectorAll('[data-tv-autoscroll^="super8:"],[data-tv-loop-repeat]').length,
            scrolls:[...document.querySelectorAll('.tv-super8-games')].map(n=>({height:n.clientHeight,scroll:n.scrollHeight,top:n.scrollTop}))};
        });
        assert.equal(geometry.groups.length,3);assert.equal(geometry.anchors,6);assert.equal(geometry.clocks,6);assert.equal(geometry.innerClocks,0);
        assert(geometry.sponsorAreas.every(g=>g.areas.length===2&&g.areas.every(a=>a.left>=g.play.left-1&&a.right<=g.play.right+1&&a.right<g.table.left&&Math.abs(a.width-g.play.width/2)<1)),'court sponsor areas cover their games and never the standings');
        assert.deepEqual(geometry.cards,[4,4,4]);assert.deepEqual(geometry.rows,[8,8,8]);assert.equal(geometry.loops,0);
        assert(geometry.tables.every(t=>t.table.right<=t.box.right+1&&t.foot.bottom<=t.box.bottom+1&&t.play.right<t.box.left),'eight rows and footer fit beside their own group games');
        assert(geometry.scrolls.every(n=>n.scroll<=n.height+1&&n.top===0),'two slots fit without a scroll');
        assert(geometry.groups.every(g=>g.right<=geometry.results.left+2));assert(geometry.results.bottom<=geometry.upcoming.top+2);
        assert(geometry.headings.every(h=>h.title.right<=h.time.left+1&&Math.abs(h.time.right-h.head.right)<1),'header clocks remain right aligned');
        const ordinal=await page.evaluate(()=>{
          const b=document.querySelector('.tv-series-game>b'),n=b.querySelector('small'),r=document.createRange();r.selectNodeContents(n);
          const a=b.getBoundingClientRect(),t=r.getBoundingClientRect();return {large:parseFloat(getComputedStyle(n).fontSize)>parseFloat(getComputedStyle(b).fontSize),center:Math.abs((a.left+a.right-t.left-t.right)/2)};
        });assert(ordinal.large&&ordinal.center<1);
        for(const theme of ['dark','light']) {
          const border=await page.evaluate(theme=>{document.documentElement.setAttribute('data-theme',theme);const n=document.querySelector('.tv-super8-round-called'),s=getComputedStyle(n);return {width:s.borderTopWidth,color:s.borderTopColor,outline:getComputedStyle(n.firstElementChild).outlineStyle};},theme);
          assert.equal(border.width,'2px');assert.equal(border.color,theme==='dark'?'rgb(74, 222, 128)':'rgb(34, 197, 94)');assert.equal(border.outline,'none');
        }
        const mirror=await page.evaluate(()=>{
          const n=document.querySelector('.tv-series-right'),score=n.querySelector('strong').getBoundingClientRect(),name=n.querySelector('.tv-series-player-name').getBoundingClientRect(),photo=n.querySelector('.tv-player-photo').getBoundingClientRect();
          return {ordered:score.right<=name.left+1&&name.right<=photo.left+1,gold:getComputedStyle(document.querySelector('.tv-series-latest-update')).borderTopColor};
        });assert(mirror.ordered);assert.equal(mirror.gold,'rgb(251, 191, 36)');
        const top=await page.locator('.tv-super8-round-called').first().evaluate(n=>n.getBoundingClientRect().top);
        await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForTimeout(220);
        assert.equal(await page.locator('.tv-super8-round-called').first().evaluate(n=>n.getBoundingClientRect().top),top,'current games and native border never jump or auto-scroll');
        assert.equal(await page.locator('.tv-super8-active-frame').count(),0);
        await page.evaluate(html=>window.__tvReplaceMarkup(html),single);
        assert.equal(await page.locator('.tv-super8-free-label').count(),5);assert.equal(await page.locator('.tv-super8-lane-header strong').count(),1);
        assert.equal(await page.locator('.tv-super8-round-called').count(),0);assert.equal(await page.locator('.tv-series-active').count(),1);
        await page.evaluate(html=>window.__tvReplaceMarkup(html),full);
        assert.equal(await page.locator('.tv-super8-round-called').count(),3,'late second call pairs current games on the same row');
        await page.evaluate(html=>window.__tvReplaceMarkup(html),advanced);
        assert.deepEqual(await page.locator('.tv-series-active>b small').allTextContents(),Array(6).fill('(3/7)'));
        assert.deepEqual(await page.locator('.tv-super8-next .tv-series-game>b small').allTextContents(),Array(6).fill('(4/7)'));
        await page.evaluate(html=>window.__tvReplaceMarkup(html),idle);
        assert.equal(await page.locator('.tv-super8-free-label').count(),6);assert.equal(await page.locator('.tv-series-active').count(),0);
        assert.equal(await page.locator('.tv-super8-standing tbody tr').count(),24);
        await page.evaluate(html=>window.__tvReplaceMarkup(html),full);
        await page.evaluate(()=>window.dispatchEvent(new Event('resize')));
        assert.equal(await page.locator('[data-tv-autoscroll^="super8:"],[data-tv-loop-repeat]').count(),0);
        assert.deepEqual(errors,[]);
        if(process.env.SP_TV_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SP_TV_SCREENSHOT_DIR,`super8-${viewport.width}.png`)});
        await page.close();
      }
      for(const viewport of [{width:1920,height:1080},{width:3840,height:2160}]) {
        const page=await browser.newPage({viewport});
        await page.setContent(fs.readFileSync(fast8Capture,'utf8'),{waitUntil:'domcontentloaded'});
        await assertGameClocksFit(page, '.tv-fast8-game-card footer strong[data-tv-court-clock]', 'Fast 8');
        const standingNames=await page.evaluate(()=>{
          const standing=document.querySelector('.tv-fast8-standing');
          const names=standing.querySelectorAll('.tv-standing-name');
          const base=parseFloat(getComputedStyle(names[0]).fontSize);
          names[0].textContent='Maria Angélica Cristina Pereira de Albuquerque';
          names[1].textContent='Ana Carolina Beatriz Montenegro da Silva';
          window.__tvFitLabels();
          return {base,rows:[...names].slice(0,2).map(name=>{
            const cell=name.parentElement,range=document.createRange();range.selectNodeContents(name);
            const text=range.getBoundingClientRect(),box=cell.getBoundingClientRect();
            return {font:parseFloat(getComputedStyle(name).fontSize),fits:text.right<=box.right+1&&text.left>=box.left-1,
              height:name.getBoundingClientRect().height,cellHeight:box.height,lines:range.getClientRects().length,
              visible:text.bottom<=box.bottom+1};
          }),footerInside:standing.querySelector(':scope > small').getBoundingClientRect().bottom<=standing.getBoundingClientRect().bottom+1};
        });
        assert(standingNames.rows.every(row=>row.font>=standingNames.base*.75&&row.fits&&row.visible&&row.lines<=2&&row.height<=row.cellHeight+1)&&standingNames.footerInside,
          'nomes longos da classificação continuam legíveis em até duas linhas e a faixa de avanço permanece no box: '+JSON.stringify({viewport,standingNames}));
        const geometry=await page.evaluate(()=>Array.from(document.querySelectorAll('.tv-fast8-court'),court=>{
          const card=court.querySelector('.tv-fast8-game-card'),header=court.querySelector('header'),teams=card.querySelectorAll('.tv-series-side'),vs=card.querySelector('.tv-fast8-versus'),footer=card.querySelector('footer');
          const r=n=>n.getBoundingClientRect();
          return {outside:r(header).bottom<=r(card).top+1,stacked:teams.length===2&&r(teams[0]).bottom<=r(vs).top+1&&r(vs).bottom<=r(teams[1]).top+1,
            footer:!!footer&&!!footer.querySelector('[data-tv-start]')&&r(footer).bottom<=r(card).bottom,
            noOk:!card.textContent.includes('✓ OK'),noNext:!card.querySelector('.tv-fast8-next'),
            fits:card.scrollHeight<=card.clientHeight+1,border:getComputedStyle(court).borderTopWidth,
            ordinal:/JOGO .*\(\d+\/\d+\)/.test(card.querySelector('.tv-fast8-number').textContent)};
        }));
        assert.equal(geometry.length,6);assert(geometry.every(g=>g.outside&&g.stacked&&g.footer&&g.noOk&&g.noNext&&g.fits&&g.ordinal&&g.border==='0px'),JSON.stringify({viewport,geometry}));
        assert.equal(await page.locator('.tv-fast8-standing tbody tr').count(),48);
        const headingsFit=await page.evaluate(()=>Array.from(document.querySelectorAll('.tv-fast8-standing th'),cell=>{
          const box=cell.getBoundingClientRect();
          return Array.from(cell.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()).every(n=>{
            const range=document.createRange();range.selectNodeContents(n);
            return Array.from(range.getClientRects()).every(r=>r.left>=box.left-1&&r.right<=box.right+1);
          });
        }).every(Boolean));
        assert(headingsFit,'cabeçalhos de saldo e percentual não se sobrepõem em '+viewport.width);

        if(process.env.SP_TV_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SP_TV_SCREENSHOT_DIR,`fast8-${viewport.width}.png`)});
        await page.close();
      }
    } finally { await browser.close(); }
    console.log('✓ TV: etiquetas, placares e próximo jogo contidos nos boxes');
  } finally { try { fs.unlinkSync(fast8Capture); } catch (_) {} try { fs.unlinkSync(capture); } catch (_) {} try { fs.unlinkSync(customCapture); } catch (_) {} try { fs.unlinkSync(camisCapture); } catch (_) {} try { fs.unlinkSync(super8Capture); } catch (_) {} try { fs.unlinkSync(super8Single); } catch (_) {} try { fs.unlinkSync(super8Idle); } catch (_) {} try { fs.unlinkSync(super8Advanced); } catch (_) {} try { fs.unlinkSync(moveerCapture); } catch (_) {} try { fs.unlinkSync(moveerOverflowCapture); } catch (_) {} try { fs.unlinkSync(quartetLiveCapture); } catch (_) {} try { fs.unlinkSync(seriesCapture); } catch (_) {} quartetVariants.forEach(variant=>{try { fs.unlinkSync(variant.path); } catch (_) {}}); }
})().catch(error => { console.error(error); process.exitCode = 1; });
