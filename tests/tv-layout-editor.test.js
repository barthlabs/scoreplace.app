'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const origin='https://tv.example.test';
    await page.context().route(origin+'/**',route=>route.request().url().includes('/tv-live.html')
      ? route.fulfill({path:'tv-live.html',contentType:'text/html'})
      : route.request().resourceType()==='script'
        ? route.fulfill({path:'js/domain/match-timing.js',contentType:'application/javascript'})
        : route.fulfill({body:'<!doctype html><title>Editor TV</title>',contentType:'text/html'}));
    await page.goto(origin);
    const cdp=await page.context().newCDPSession(page);
    const {targetInfo}=await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.setPermission',{permission:{name:'window-management'},origin,
      browserContextId:targetInfo.browserContextId,setting:'granted'});
    await cdp.send('Browser.setPermission',{permission:{name:'fullscreen',allowWithoutGesture:true},origin,
      browserContextId:targetInfo.browserContextId,setting:'granted'});
    await page.context().addInitScript(() => {
      if (location.pathname === '/tv-live.html') {
        Object.defineProperty(window,'innerWidth',{configurable:true,get:()=>screen.width});
        Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>screen.height});
      }
    });
    await page.setContent('<div id="form"><details id="tv-personalization"><summary>Personalização</summary><div id="tv-layout-editor"></div></details><div id="visibility">Visibilidade</div><div id="fase1-box">Formato</div></div>');
    const source = file => path.join(__dirname, '../js/', file);
    await page.addScriptTag({ path: source('domain/match-day.js') });
    await page.addScriptTag({ path: source('domain/match-timing.js') });
    await page.addScriptTag({ path: source('domain/team-competition.js') });
    await page.addScriptTag({ path: source('domain/tv-result-visibility.js') });
    await page.addScriptTag({ path: source('tv-layout-core.js') });
    await page.addScriptTag({ path: source('tv-content-density-core.js') });
    await page.evaluate(() => {
      window._collectAllMatches = t => t.matches;
      window._assignGlobalGameNumbers = t => t.matches.forEach(m => { m._gameNum = 49; });
      window.ScoreplaceNextMatch = { knownSide: () => true, firstAvailable: () => null, firstPresentAvailable: () => null };
      window._dashboardNextMatchCompare = () => 0;
      window._qrCodeUrl = () => 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
      window._tourLogoSrc = t => t.logoUrl || '';
      window._editingTournament = {
        id: 'tour_1790628592058_c342a1e8f5068424887f1702a1633a44',
        name: 'TORNEIO REAL DA PRÉVIA',
        tvLayout: window.ScoreplaceTvLayout.defaults(),
        logoUrl: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http://www.w3.org/2000/svg%22%20width%3D%22400%22%20height%3D%22400%22/%3E',
        _nJogos: 1,
        courtNames: Array.from({ length:8 }, (_, i) => 'Quadra ' + (i + 1)),
        combinedCategories: ['Fem Diamante', 'Fem Ouro', 'Fem Prata'],
        matches: [{
          id: 'jogo-1', court: 'Quadra 4', category: 'Fem Light',
          requiredDay: window.ScoreplaceMatchDay.localDay(Date.now(), 'America/Sao_Paulo'),
          scheduledAt: '2026-10-25T12:00:00Z', resultAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
          p1: 'Ana / Bia', p2: 'Clara / Dora', scoreP1: 6, scoreP2: 3, winner: 'p1'
        }]
      };
      window.FirestoreDB = {
        watchTvContentDensity: (id, onValue) => { queueMicrotask(() => onValue(null)); return () => {}; },
        saveTvContentDensity: async (id, density) => { window.__savedDensity = {id,density}; }
      };
    });
    await page.addScriptTag({ path: source('views/tv-live.js') });
    assert.equal(await page.evaluate(() => typeof window._tvLivePreviewDocument), 'function');
    await page.addScriptTag({ path: source('views/tv-layout-editor.js') });
    await page.waitForSelector('[data-tv-frame]', { state: 'attached' });
    await page.waitForFunction(() => {
      const frame = document.querySelector('[data-tv-frame]');
      return frame && frame.contentDocument && frame.contentDocument.querySelector('.tv-custom-board');
    });
    assert.equal(await page.evaluate(() => document.getElementById('fase1-box').previousElementSibling.id), 'tv-personalization');
    assert.equal(await page.evaluate(() => document.getElementById('tv-personalization').open), false);
    await page.evaluate(() => { document.getElementById('tv-personalization').open = true; });
    assert.equal(await page.locator('[data-tv-value]').count(), 0);
    assert.equal(await page.locator('[data-tv-visible]').count(), 0);
    const preview = await page.evaluate(() => document.querySelector('[data-tv-frame]').contentDocument.body.textContent);
    assert.match(preview, /TORNEIO REAL DA PRÉVIA/);
    assert.match(preview, /Ana/);
    assert.match(preview, /6/);
    assert.equal(await page.evaluate(() => {
      const t = structuredClone(window._editingTournament);
      const normal = window._tvLiveBuildSnapshot(t, Date.now(), {contentDensity:window.ScoreplaceTvContentDensity.defaults()});
      const implicit = window._tvLiveBuildSnapshot(t, Date.now());
      return window._tvLiveBodyHtml(normal) === window._tvLiveBodyHtml(implicit);
    }), true, 'densidade padrão preserva o HTML da TV');
    await page.locator('[data-tv-density="rankings"]').selectOption('large');
    await page.waitForFunction(() => document.querySelector('[data-tv-frame]')?.contentDocument?.querySelector('.tv-density-rankings-large'));
    await page.locator('[data-tv-save-density]').click();
    assert.equal(await page.evaluate(() => window.__savedDensity.density.rankings), 'large');
    assert(await page.locator('[data-tv-add-bracket-button]').count() >= 3,
      'cada categoria tem um botão visível para colocar sua chave');
    const courtGeometry = () => page.evaluate(() => {
      const box = document.querySelector('[data-tv-box="courts"]');
      return { left: box.style.left, top: box.style.top, width: box.style.width, height: box.style.height };
    });
    const courtGeometryBefore = await courtGeometry();
    const canvasBounds = await page.locator('[data-tv-canvas]').boundingBox();
    const upcomingBounds = await page.locator('[data-tv-box="upcoming"]').boundingBox();
    const dragStart = { x:upcomingBounds.x + upcomingBounds.width / 2, y:upcomingBounds.y + 12 };
    await page.mouse.move(dragStart.x, dragStart.y);
    await page.mouse.down();
    await page.mouse.move(dragStart.x + canvasBounds.width * .49, dragStart.y - canvasBounds.height * .73, { steps: 4 });
    assert.equal(await page.locator('[data-tv-guide-y]').evaluate(el => el.style.display), 'block',
      'guia horizontal aparece ao alinhar próximos jogos com uma linha das quadras');
    await page.mouse.up();
    assert.equal(await page.locator('[data-tv-guide-y]').evaluate(el => el.style.display), 'none',
      'guia desaparece ao soltar o box');
    await page.evaluate(() => {
      const layout = window.ScoreplaceTvLayout.defaults();
      layout.sections.rankings.visible = false;
      layout.sections.results.visible = false;
      Object.assign(layout.sections.upcoming, { x:50, y:10, w:50, h:72 });
      window._tvEditorSetLayout(layout, 'user');
    });
    const aligned = await page.locator('[data-tv-box="upcoming"]').boundingBox();
    await page.mouse.move(aligned.x + 30, aligned.y + 20);
    await page.mouse.down();
    await page.mouse.move(aligned.x + 31, aligned.y + 21);
    const guides = await page.evaluate(() => ['x','x-end','y','y-end'].map(axis => {
      const guide = document.querySelector('[data-tv-guide-' + axis + ']');
      return { visible:guide.style.display, position:axis[0] === 'x' ? guide.style.left : guide.style.top };
    }));
    assert.deepEqual(guides, [
      { visible:'block', position:'50%' },
      { visible:'block', position:'calc(100% - 2px)' },
      { visible:'block', position:'10%' },
      { visible:'block', position:'82%' }
    ], 'guias mostram ao mesmo tempo as bordas esquerda, direita, superior e inferior encaixadas');
    assert(await page.locator('[data-tv-guide-intermediate]').count() >= 4,
      'as divisões intermediárias das quadras também aparecem durante o alinhamento');
    await page.mouse.up();
    assert.equal(await page.locator('[data-tv-guide-x-end]').evaluate(el => el.style.display), 'none');
    assert.equal(await page.locator('[data-tv-guide-y-end]').evaluate(el => el.style.display), 'none');
    assert.equal(await page.locator('[data-tv-guide-intermediate]').count(), 0,
      'as guias intermediárias desaparecem ao soltar o box');
    await page.evaluate(() => window._tvEditorSetLayout(window.ScoreplaceTvLayout.defaults(), 'user'));
    await page.locator('[data-tv-add-bracket-button="Fem Diamante"]').click();
    assert.equal(await page.locator('[data-tv-box="bracket-0"]').count(), 1,
      'botão direto coloca a chave da categoria sem alterar os boxes existentes');
    assert.deepEqual(await courtGeometry(), courtGeometryBefore,
      'colocar chave preserva posição e tamanho das quadras');
    assert.equal(await page.evaluate(() => Object.hasOwn(window._editingTournament.matches[0], '_gameNum')), false,
      'montar a prévia não deixa _gameNum no objeto salvo pelo formulário');
    assert.equal(await page.locator('[data-tv-remove="qr"]').count(), 0, 'QR não oferece exclusão');
    assert.equal(await page.locator('[data-tv-restore="qr"]').count(), 0);
    assert.equal(await page.locator('[data-tv-box="qr"]').count(), 1);
    await page.evaluate(() => {
      const layout = window.ScoreplaceTvLayout.defaults();
      layout.sections.qr.y = 50;
      window._tvEditorSetLayout(layout, 'user');
    });
    await page.locator('[data-tv-qr-bottom]').click();
    assert.equal(await page.evaluate(() => {
      const qr = window._tvEditorReadLayout().sections.qr;
      return qr.y + qr.h;
    }), 100, 'Alinhar QR embaixo encosta a caixa na borda inferior');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const brand = doc.querySelector('.tv-custom-qr .tv-qr-brand').getBoundingClientRect();
      const board = doc.querySelector('.tv-custom-board').getBoundingClientRect();
      const gap = board.bottom - brand.bottom;
      return gap >= 4 && gap <= 15;
    }), 'a marca Abra no Scoreplace tem uma pequena folga inferior sem sair da caixa');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const mark = doc.querySelector('.tv-custom-qr .tv-scoreplace-mark');
      const qr = doc.querySelector('.tv-custom-qr .tv-qr').getBoundingClientRect();
      if (!mark) return false;
      const box = mark.getBoundingClientRect();
      return box.width >= 26 && box.height >= 19 && box.top >= qr.top && box.bottom <= qr.bottom;
    }), 'logo do Scoreplace aparece dentro da caixa do QR personalizado');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const slot = doc.querySelector('.tv-custom-qr').getBoundingClientRect();
      const logo = doc.querySelector('.tv-custom-qr .tv-qr-tournament-logo');
      const code = doc.querySelector('.tv-custom-qr .tv-qr-code').getBoundingClientRect();
      if (!logo) return false;
      const image = logo.getBoundingClientRect();
      return image.top >= slot.top && image.bottom <= code.top &&
        Math.abs((image.left + image.right - slot.left - slot.right) / 2) <= 2 &&
        Math.abs((image.top + image.bottom - slot.top - code.top) / 2) <= 2 &&
        image.width >= slot.width - 1 && image.height >= code.top - slot.top - 5 &&
        doc.defaultView.getComputedStyle(logo).objectFit === 'contain' &&
        doc.defaultView.getComputedStyle(logo).borderRadius === '0px';
    }), 'logo do torneio fica inteiro e centralizado na área acima do QR');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const code = doc.querySelector('.tv-custom-qr .tv-qr-code').getBoundingClientRect();
      const brand = doc.querySelector('.tv-custom-qr .tv-qr-brand').getBoundingClientRect();
      const board = doc.querySelector('.tv-custom-board').getBoundingClientRect();
      return Math.abs(code.left - brand.left) <= 1 && Math.abs(code.right - brand.right) <= 1 &&
        board.right - code.right >= 12;
    }), 'tarja branca coincide com o QR e ambos deixam folga para a borda da TV');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const mark = doc.querySelector('.tv-custom-qr .tv-scoreplace-mark');
      const rect = mark.getBoundingClientRect(), radius = parseFloat(doc.defaultView.getComputedStyle(mark).borderTopLeftRadius);
      return Math.abs(rect.width - rect.height) <= 1 && radius >= 5;
    }), 'marca do Scoreplace tem fundo quadrado e cantos arredondados');
    assert.deepEqual(await page.evaluate(() => {
      const frame = document.querySelector('[data-tv-frame]');
      const doc = frame.contentDocument, win = frame.contentWindow;
      return [win.getComputedStyle(doc.querySelector('.tv-qr-brand')).color,
        win.getComputedStyle(doc.querySelector('.tv-qr-brand')).backgroundColor,
        win.getComputedStyle(doc.querySelector('.tv-scoreplace-mark')).backgroundColor,
        win.getComputedStyle(doc.querySelector('.tv-qr-code')).backgroundColor];
    }), ['rgb(17, 17, 17)', 'rgb(255, 255, 255)', 'rgb(17, 24, 39)', 'rgb(255, 255, 255)'],
    'legenda preta sobre branco e logo original sobre fundo escuro');
    await page.evaluate(() => {
      window.__savedTvPatch = null;
      window.__tvSaveCalls = 0;
      window.AppStore = { addTournament: async patch => {
        window.__tvSaveCalls++;
        if ('scheduleWindow' in patch || 'courtCount' in patch) throw new Error('A grade foi alterada');
        window.__savedTvPatch = patch;
      } };
    });
    await page.locator('[data-tv-background-mode]').selectOption('custom');
    await page.locator('[data-tv-background]').fill('#112233');
    assert.equal(await page.evaluate(() => window._tvEditorHasChanges()), true);
    await page.locator('[data-tv-save-live]').click();
    assert.deepEqual(await page.evaluate(() => Object.keys(window.__savedTvPatch).sort()), ['id','tvLayout','tvScreens']);
    assert.equal(await page.evaluate(() => 'tvActiveScreen' in window.__savedTvPatch), false,
      'salvar uma tela não muda a escolha automática por fase de torneios antigos');
    assert.equal(await page.evaluate(() => window._tvEditorHasChanges()), false, 'salvar a tela limpa as mudanças pendentes');
    await page.locator('[data-tv-save-live]').click();
    assert.equal(await page.evaluate(() => window.__tvSaveCalls), 1,
      'salvar novamente sem mudanças não envia um layout vazio ao servidor');
    const seriesPositions = await page.evaluate(async () => {
      const game = (number, scoreA, scoreB) => ({
        number, a:'Laura / Flávia Fabbrocini Sanches', b:'Fernanda / Bianca', scoreA, scoreB,
        status:'done', winnerSide:1
      });
      const snapshot = {
        tvLayout:window._tvEditorReadLayout(), theme:{ background:'#000000', primary:'#000000', secondary:'#ffffff', title:'#fff' },
        name:'CAMIS', courts:Array.from({ length:8 }, (_, i) => ({ name:'Quadra ' + (i+1), number:i*3+1,
          category:'Fem Diamante', phase:'Classificatória', series:[game(i*3+1,'6','3'),game(i*3+2,'2','4'),game(i*3+3,'1','0')], timerStart:0 })),
        nextGame:null, rankings:[], results:[], resultDay:'', qrImage:'', scoreplaceLogo:''
      };
      const frame = document.querySelector('[data-tv-frame]');
      frame.srcdoc = window._tvLivePreviewDocument(snapshot);
      await new Promise(resolve => frame.addEventListener('load', resolve, { once:true }));
      const rows = [...frame.contentDocument.querySelectorAll('.tv-series-game')];
      const shortName = rows[0].querySelector('.tv-series-left .tv-series-players span:first-child');
      const longName = rows[0].querySelector('.tv-series-left .tv-series-players span:last-child');
      const sample = selector => {
        const el = frame.contentDocument.querySelector(selector);
        const canvas = frame.contentDocument.createElement('canvas'); canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = frame.contentWindow.getComputedStyle(el).backgroundColor;
        ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const colors = ['.tv-header','.tv-court','.tv-series-game'].map(sample);
      const top = frame.contentDocument.querySelector('.tv-court-top');
      const topPositions = ['h2','.tv-court-phase','span'].map(selector => top.querySelector(selector).getBoundingClientRect().left);
      const repeatedNameSizes = [...frame.contentDocument.querySelectorAll('.tv-series-players span')]
        .filter(el => el.getAttribute('data-full-name') === 'Flávia Fabbrocini Sanches')
        .map(el => parseFloat(frame.contentWindow.getComputedStyle(el).fontSize));
      return { topPositions, phase:top.querySelector('.tv-court-phase').textContent, repeatedNameSizes, rows:rows.map(row => {
        const box = selector => row.querySelector(selector).getBoundingClientRect();
        return { leftNames:box('.tv-series-left .tv-series-players').left,
          leftScore:box('.tv-series-left strong').left,
          middle:box('.tv-series-versus').left,
          rightScore:box('.tv-series-right strong').left,
          rightNames:box('.tv-series-right .tv-series-players').left };
      }), colors, shortFont:parseFloat(frame.contentWindow.getComputedStyle(shortName).fontSize),
        longFont:parseFloat(frame.contentWindow.getComputedStyle(longName).fontSize),
        longLines:longName.scrollHeight / parseFloat(frame.contentWindow.getComputedStyle(longName).lineHeight), abbreviatedName:longName.textContent, fullTitle:longName.title };
    });
    assert.equal(seriesPositions.rows.length, 24, 'oito quadras mantêm seus três jogos');
    assert.equal(seriesPositions.phase, 'Classificatória');
    assert(seriesPositions.topPositions[0] < seriesPositions.topPositions[1] &&
      seriesPositions.topPositions[1] < seriesPositions.topPositions[2],
      'fase fica centralizada entre quadra e categoria');
    seriesPositions.rows.forEach((position, index) => {
      assert.ok(position.leftNames < position.leftScore && position.leftScore < position.middle &&
        position.middle < position.rightScore && position.rightScore < position.rightNames,
      `jogo ${index + 1}: nomes nas bordas e placares junto ao centro`);
    });
    assert(seriesPositions.abbreviatedName.endsWith('Sanches'), 'nome longo conserva o sobrenome');
    assert.equal(seriesPositions.fullTitle, 'Flávia Fabbrocini Sanches');
    assert.equal(new Set(seriesPositions.repeatedNameSizes).size, 1,
      'o mesmo nome conserva exatamente o mesmo tamanho em todas as quadras e partidas');
    const prataNameFit = await page.evaluate(() => {
      const frame = document.querySelector('[data-tv-frame]');
      const doc = frame.contentDocument;
      const names = [...doc.querySelector('.tv-series-game .tv-series-left .tv-series-players').children];
      ['Adriana Ferreira Leite', 'Katia de Carvalho Figueiredo'].forEach((name, i) => {
        names[i].removeAttribute('data-full-name');
        names[i].innerHTML = '<img class="tv-player-photo" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E" alt=""><b class="tv-series-player-name">' + name + '</b>';
      });
      window._tvFitSeriesNames(doc);
      return names.map(el => ({ full:el.title, shown:el.textContent, font:parseFloat(frame.contentWindow.getComputedStyle(el).fontSize),
        fits:el.scrollHeight <= el.clientHeight + 1 }));
    });
    assert(prataNameFit.every(name => name.shown), 'nomes da Prata seguem visíveis no editor');
    assert.equal(prataNameFit[0].full, 'Adriana Ferreira Leite');
    assert.equal(prataNameFit[1].full, 'Katia de Carvalho Figueiredo');

    seriesPositions.colors.forEach(color => assert(Math.max(...color) - Math.min(...color) <= 1,
      'cabeçalho, quadra e linha usam tons neutros da capa preta e branca'));
    await page.locator('[data-tv-finals-preset]').click();
    assert.equal(await page.locator('[data-tv-box="standing1"]').count(), 1, 'modelo inclui a classificação da linha disponível');
    assert.equal(await page.locator('[data-tv-box="qr"]').count(), 1, 'modelo da final conserva o QR');
    await page.locator('[data-tv-default]').click();
    await page.locator('[data-tv-card="score"]').uncheck();
    await page.locator('[data-tv-background-mode]').selectOption('custom');
    await page.locator('[data-tv-background]').fill('#112233');
    const before = await page.evaluate(() => window._tvEditorReadLayout().sections.upcoming.x);
    await page.locator('[data-tv-box="upcoming"]').scrollIntoViewIfNeeded();
    const box = await page.locator('[data-tv-box="upcoming"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 5);
    await page.mouse.up();
    let layout = await page.evaluate(() => window._tvEditorReadLayout());
    assert.ok(layout.sections.upcoming.x > before, 'arrastar altera a posição');
    assert.equal(layout.background, '#112233');
    assert.equal(layout.card.score, false);
    const innerX = await page.evaluate(() => document.querySelector('[data-tv-frame]').contentDocument.querySelector('.tv-custom-upcoming').style.left);
    assert.equal(innerX, layout.sections.upcoming.x + '%', 'a seção real acompanha o arraste');
    const handle = await page.locator('[data-tv-box="courts"] [data-tv-resize="e"]').boundingBox();
    const widthBefore = layout.sections.courts.w;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 35, handle.y + handle.height / 2);
    await page.mouse.up();
    layout = await page.evaluate(() => window._tvEditorReadLayout());
    assert.ok(layout.sections.courts.w > widthBefore, 'redimensionar altera a largura');
    const innerWidth = await page.evaluate(() => document.querySelector('[data-tv-frame]').contentDocument.querySelector('.tv-custom-courts').style.width);
    assert.equal(innerWidth, layout.sections.courts.w + '%', 'os dados reais refluem com o novo tamanho');
    const north = await page.locator('[data-tv-box="courts"] [data-tv-resize="n"]').boundingBox();
    const heightBefore = layout.sections.courts.h, bottomBefore = layout.sections.courts.y + heightBefore;
    await page.mouse.move(north.x + north.width / 2, north.y + north.height / 2);
    await page.mouse.down();
    await page.mouse.move(north.x + north.width / 2, north.y + north.height / 2 + 25);
    await page.mouse.up();
    layout = await page.evaluate(() => window._tvEditorReadLayout());
    assert.ok(layout.sections.courts.h < heightBefore && Math.abs(layout.sections.courts.y + layout.sections.courts.h - bottomBefore) < .2,
      'borda superior muda só a altura e ancora a borda inferior');
    assert.equal(await page.locator('[data-tv-box="courts"] [data-tv-resize]').count(), 8);
    await page.locator('[data-tv-default]').click();
    assert.equal(await page.evaluate(() => window._tvEditorReadLayout().sections.qr.visible), true);
    await page.locator('[data-tv-save-live]').click();
    await page.locator('[data-tv-add-screen]').click();
    assert.equal(await page.locator('[data-tv-screen-list] option').count(), 2);
    await page.locator('[data-tv-background-mode]').selectOption('custom');
    await page.locator('[data-tv-background]').fill('#223344');
    let savedScreens = await page.evaluate(() => window._tvEditorReadScreens());
    assert.deepEqual(savedScreens.map(screen => screen.phaseIndex), [0, 1]);
    assert.equal(savedScreens[1].layout.background, '#223344');
    assert.notEqual(savedScreens[0].layout.background, '#223344', 'a segunda tela tem edição independente');
    await page.locator('[data-tv-screen-list]').selectOption('0');
    assert.equal(await page.locator('[data-tv-background]').inputValue(), savedScreens[0].layout.background);
    assert.match(await page.locator('[data-tv-screen-list] option').first().textContent(), /principal.*padrão/);
    assert.equal(await page.locator('[data-tv-phase]').isDisabled(), true,
      'a tela principal não pode ser reatribuída a outra fase');
    await page.locator('[data-tv-screen-list]').selectOption('1');
    await page.locator('[data-tv-phase]').selectOption('2');
    savedScreens = await page.evaluate(() => window._tvEditorReadScreens());
    assert.deepEqual(savedScreens.map(screen => screen.phaseIndex), [0, 2], 'a tela pode ser vinculada a outra fase');
    await page.locator('[data-tv-save-live]').click();
    assert.equal(await page.evaluate(() => 'tvLayout' in window.__savedTvPatch), false,
      'salvar outra tela preserva o layout principal no servidor');
    assert.equal(await page.evaluate(() => 'tvActiveScreen' in window.__savedTvPatch), false,
      'salvar outra tela em torneio antigo não fixa a TV na principal sem escolha explícita');
    await page.evaluate(() => {
      const saved = window._tvEditorReadScreens();
      window._tvEditorSetLayout(saved[0].layout);
      window._tvEditorSetScreens(saved);
    });
    assert.equal(await page.locator('[data-tv-screen-list] option').count(), 2, 'as telas gravadas voltam ao editor');
    await page.locator('[data-tv-screen-list]').selectOption('2');
    assert.equal(await page.locator('[data-tv-background]').inputValue(), '#223344');
    assert.equal(await page.locator('[data-tv-screen-list]').inputValue(), '2');
    await page.locator('[data-tv-show-screen]').click();
    assert.equal(await page.evaluate(() => window.__savedTvPatch.tvActiveScreen), 1,
      'organizador pode colocar a segunda tela no ar durante o torneio');
    assert.deepEqual(await page.evaluate(() => Object.keys(window.__savedTvPatch).sort()), ['id', 'tvActiveScreen'],
      'trocar a tela no ar preserva as geometrias gravadas');
    assert.equal(await page.evaluate((saved) => window._tvLiveBuildSnapshot({ ...window._editingTournament,
      tvScreens:saved, tvActiveScreen:1 }).tvLayout.background, savedScreens), '#223344');
    await page.locator('[data-tv-delete-screen]').click();
    assert.equal(await page.locator('[data-tv-screen-list] option').count(), 1);
    assert.equal(await page.evaluate(() => window._tvEditorHasChanges()), true);
    await page.locator('[data-tv-save-live]').click();
    assert.equal(await page.evaluate(() => window.__savedTvPatch.tvActiveScreen), 0,
      'ao excluir a tela ativa, volta para a principal');
    await page.evaluate(() => {
      document.getElementById('form').innerHTML = '<details id="tv-personalization"><summary>Personalização</summary><div id="tv-layout-editor"></div></details><div id="fase1-box">Formato</div>';
      const next = window.ScoreplaceTvLayout.defaults();
      next.background = '#445566';
      window._tvEditorSetLayout(next, 'user');
    });
    await page.waitForSelector('[data-tv-background][value="#445566"]', { state: 'attached' });
    assert.equal(await page.evaluate(() => window._tvEditorReadLayout().background), '#445566');
    await page.evaluate(() => {
      window._editingTournament.logoUrl = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>';
      window._editingTournament.logoShape = 'circle';
      window._editingTournament.logoRadius = 50;
      window._tourLogoSrc = t => t.logoUrl || t.logoData || '';
      window.AppStore.addTournament = async patch => { Object.assign(window._editingTournament, patch); };
      document.getElementById('tv-personalization').open = true;
    });
    await page.locator('[data-tv-add-logo]').click();
    await page.locator('[data-tv-logo-position="x"]').fill('2');
    await page.locator('[data-tv-logo-position="y"]').fill('78');
    assert.deepEqual(await page.evaluate(() => {
      const logo = window._tvEditorReadLayout().sections.logo;
      return [logo.x, logo.y];
    }), [2, 78], 'logo pode ser colocado no outro lado da tela, inclusive sobre a área de outros boxes');
    await page.locator('[data-tv-save-live]').click();
    const placedLogo = await page.evaluate(() => {
      const snapshot = window._tvLiveBuildSnapshot(window._editingTournament, Date.now());
      return { visible:snapshot.tvLayout.sections.logo.visible,
        markup:window._tvLivePreviewDocument(snapshot) };
    });
    assert.equal(placedLogo.visible, true, 'a posição do logo é gravada na tela No ar');
    assert.equal(await page.evaluate(() => window._editingTournament.tvLayout.sections.logo.x), 2);
    assert.match(placedLogo.markup, /tv-placed-logo/, 'a TV monta o logo gravado na sua caixa');
    const logoCircleComputed = await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const logo = doc.querySelector('.tv-placed-logo');
      return logo ? { clip:doc.defaultView.getComputedStyle(logo).clipPath,
        radius:doc.defaultView.getComputedStyle(logo).borderRadius,
        frame:doc.querySelector('.tv-theme')?.className } : null;
    });
    assert.ok(logoCircleComputed && logoCircleComputed.frame.includes('tv-logo-circle') &&
      logoCircleComputed.radius === '50%' && logoCircleComputed.clip.startsWith('circle('),
      'logo circular da TV é recortado em círculo na caixa personalizada');
    await page.evaluate(() => {
      // O teste seguinte verifica o cabeçalho da TV sem controle sobreposto.
      window._editingTournament.tvScreens = null;
      window._editingTournament.tvLayout.sections.logo.visible = false;
      window._currentBracketTournament = window._editingTournament;
      window._findTournamentById = () => window._editingTournament;
      window.showToast = message => { window.__tvLastToast = message; };
      const button = document.createElement('button');
      button.id = 'open-tv-test'; button.textContent = 'Abrir TV';
      button.onclick = () => window._tvLiveToggle();
      document.body.appendChild(button);
    });
    const livePopupPromise = page.waitForEvent('popup',{timeout:5000});
    await page.locator('#open-tv-test').click();
    const popup = await livePopupPromise;
    await popup.getByRole('button',{name:/Tela principal/}).waitFor();
    await popup.getByRole('button',{name:/Tela principal/}).click();
    try { await popup.locator('#tv-root').waitFor(); }
    catch (error) { throw new Error('TV não iniciou: '+await page.evaluate(() => window.__tvLastToast),{cause:error}); }
    assert.equal(await page.evaluate(() => document.fullscreenElement), null,
      'a transmissão não coloca a janela de controle em tela cheia');
    assert.equal(await page.evaluate(() => window._tvLiveWindow === null), false,
      'o controle mantém referência à janela No ar independente');
    await popup.evaluate(() => {
      document.head.querySelector('style').textContent = '.tv-series-player-name{font-size:99px}';
      window.__tvStyleVersion = 'old-version';
    });
    await page.evaluate(() => window._tvLiveRefresh());
    await popup.waitForFunction(() => document.head.querySelector('style').textContent.includes('.tv-series-players{justify-content:center'));
    assert.equal(await popup.evaluate(() => window.__tvStyleVersion),
      await page.evaluate(() => String(window.SCOREPLACE_VERSION || '')),
      'janela No Ar aberta recebe o CSS novo sem precisar ser fechada');
    await popup.waitForFunction(() => {
      const titleElement = document.querySelector('.tv-header h1');
      const clockElement = document.querySelector('#tv-now');
      if (!titleElement || !clockElement) return false;
      return titleElement.getBoundingClientRect().right <= clockElement.getBoundingClientRect().left;
    });
    const headerPositions = await popup.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      return { title:bounds('.tv-header h1'), clock:bounds('#tv-now') };
    });
    assert.ok(headerPositions.title.right <= headerPositions.clock.left,
      'nome e relógio do cabeçalho não se sobrepõem na janela da TV');
    assert.equal(await popup.locator('#tv-exit-action').count(), 0, 'a apresentação não mostra Sair da TV');
    const closeFirstPopup = popup.waitForEvent('close');
    await page.evaluate(() => window._tvLiveToggle());
    await closeFirstPopup;
    // Seleção e redetecção no popup são testadas em tv-live-monitor-picker.test.js.
    await page.evaluate(() => {
      const actualMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(display-mode: standalone)'
        ? { matches:true, media:query, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} }
        : actualMatchMedia(query);
    });
    const standalonePopupPromise = page.waitForEvent('popup',{timeout:5000});
    await page.locator('#open-tv-test').click();
    const standalonePopup = await standalonePopupPromise;
    await standalonePopup.getByRole('button',{name:/Tela principal/}).waitFor();
    await standalonePopup.getByRole('button',{name:/Tela principal/}).click();
    await standalonePopup.waitForSelector('#tv-root');
    assert.equal(await page.locator('iframe[title^="TV · "]').count(), 0,
      'mesmo no modo instalado a TV fica em outra janela, sem substituir o controle');
    assert.equal(await standalonePopup.locator('#tv-exit-action').count(), 0,
      'a apresentação não mostra botão Sair da TV');
    const closeStandalonePopup = standalonePopup.waitForEvent('close');
    await page.evaluate(() => window._tvLiveToggle());
    await closeStandalonePopup;
    assert.equal(await page.evaluate(() => document.fullscreenElement), null,
      'desligar NO AR fecha apenas a janela da TV');
    await page.evaluate(() => {
      window._editingTournament.id = 'tour_1793804848447_94bfe2282535789667cb35f1080024ee';
      window._editingTournament.name = 'Camis Day';
      window._editingTournament.phases = [
        { kind:'classification', classification:{ pairing:{ strategy:'monarch_groups' } } },
        { kind:'elimination', fixedPairs:true, source:{ type:'previous_phase', scope:'per_group', qualifyTopN:2 } }
      ];
      const layout = window.ScoreplaceTvLayout.defaults();
      Object.assign(layout.sections.courts, { x:0, y:9.7, w:67, h:90.3 });
      layout.sections.rankings.visible = false;
      Object.assign(layout.sections.results, { x:67, y:9.7, w:33, h:44.6, visible:true });
      Object.assign(layout.sections.upcoming, { x:67, y:55.4, w:25.2, h:44.6, visible:true });
      Object.assign(layout.sections.qr, { x:92.2, y:67, w:7.8, h:33, visible:true });
      window._tvEditorSetLayout(layout, 'user');
    });
    await page.waitForFunction(() => {
      const doc = document.querySelector('[data-tv-frame]')?.contentDocument;
      return doc && doc.querySelector('.tv-custom-qr .tv-qr-tournament-logo-event');
    });
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const board = doc.querySelector('.tv-custom-board').getBoundingClientRect();
      const slot = doc.querySelector('.tv-custom-qr').getBoundingClientRect();
      const logo = doc.querySelector('.tv-custom-qr .tv-qr-tournament-logo-event').getBoundingClientRect();
      const code = doc.querySelector('.tv-custom-qr .tv-qr-code').getBoundingClientRect();
      const title = doc.querySelector('.tv-custom-header h1').getBoundingClientRect();
      const header = doc.querySelector('.tv-custom-header').getBoundingClientRect();
      return slot.top < board.top + board.height * .57 &&
        logo.width >= code.width && logo.left >= board.left && logo.right <= board.right &&
        logo.top >= slot.top && logo.bottom <= code.top &&
        !doc.querySelector('.tv-custom-header img') && title.left - header.left < 30;
    }), 'logo CAMIS usa o vão livre, cresce sem corte e sai do cabeçalho');
    assert.ok(await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const box = s => doc.querySelector(s).getBoundingClientRect();
      const resultOffset = box('.tv-custom-results h2').top - box('.tv-custom-results').top;
      const upcomingOffset = box('.tv-custom-upcoming h2').top - box('.tv-custom-upcoming').top;
      return Math.abs(resultOffset - upcomingOffset) <= 2 &&
        box('.tv-custom-results .tv-results').left - box('.tv-custom-courts .tv-courts').right >= 5 &&
        box('.tv-custom-upcoming .tv-upcoming').left - box('.tv-custom-courts .tv-courts').right >= 5;
    }), 'títulos laterais alinhados e separados das quadras');
    const qrAlignment = await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const box = s => doc.querySelector(s).getBoundingClientRect();
      const slot = box('.tv-custom-qr');
      const logo = box('.tv-qr-tournament-logo-event');
      const code = box('.tv-custom-qr .tv-qr-code');
      const brand = box('.tv-custom-qr .tv-qr-brand');
      const center = r => (r.left + r.right) / 2;
      const board = box('.tv-custom-board');
      const brandElement = doc.querySelector('.tv-custom-qr .tv-qr-brand');
      return { slotX:slot.left - board.left, expectedX:board.width * .894,
        centers:[center(logo),center(code),center(brand)], widths:[logo.width,code.width,brand.width],
        gaps:[code.top-logo.bottom,slot.bottom-brand.bottom],
        rightMargin:doc.documentElement.clientWidth-brand.right, boardWidth:board.width,
        contentFits:brandElement.scrollWidth <= brandElement.clientWidth + 1,
        allInside:[logo,code,brand].every(r => r.left >= board.left && r.right <= board.right && r.top >= board.top && r.bottom <= board.bottom) };
    });
    assert.ok(Math.abs(qrAlignment.slotX - qrAlignment.expectedX) < 2 &&
      Math.abs(qrAlignment.centers[0] - qrAlignment.centers[1]) < 2 &&
      Math.abs(qrAlignment.centers[1] - qrAlignment.centers[2]) < 2 &&
      qrAlignment.widths[0] > qrAlignment.widths[1] + 8 &&
      Math.abs(qrAlignment.widths[1] - qrAlignment.widths[2]) < 2 &&
      Math.abs(qrAlignment.gaps[0] - qrAlignment.gaps[1]) < 20 &&
      qrAlignment.rightMargin >= 8 && qrAlignment.rightMargin < 25 &&
      qrAlignment.contentFits && qrAlignment.allInside,
    'QR e legenda centralizados no eixo do logo e usando toda a borda direita da TV: ' + JSON.stringify(qrAlignment));
    const frameFit = await page.evaluate(() => {
      const doc = document.querySelector('[data-tv-frame]').contentDocument;
      const rect = selector => doc.querySelector(selector).getBoundingClientRect();
      const board = rect('.tv-custom-board');
      const courts = rect('.tv-custom-courts');
      const clock = rect('.tv-custom-header time');
      return { leftGap:courts.left-board.left, clockRight:clock.right-board.right };
    });
    assert.ok(frameFit.leftGap <= 1 && frameFit.clockRight < 0,
      'grade começa na borda esquerda e o relógio cabe à direita: ' + JSON.stringify(frameFit));
    await page.evaluate(() => {
      window.AppStore = { currentUser:{uid:'editor-teste'} };
      window.FirestoreDB = { getTvTemplates:async()=>[] };
      window._tvEditorSetLayout(null);
    });
    await page.locator('[data-tv-template-list] option[value="builtin-super8"]').waitFor({state:'attached'});
    await page.locator('[data-tv-template-list]').selectOption('builtin-super8');
    await page.locator('[data-tv-load-template]').click();
    assert.equal(await page.evaluate(() => window._tvEditorReadLayout().sections.courts.w),67,
      'modelo Super 8 conserva a área de quadras e o encerramento automático');
    await page.locator('[data-tv-template-list]').selectOption('builtin-rei-rainha');
    await page.locator('[data-tv-load-template]').click();
    assert.equal(await page.evaluate(() => window._tvEditorReadLayout().sections.rankings.w),34.2);
    assert.equal(await page.locator('[data-rotation-placement]').inputValue(),'screen');
    await page.locator('[data-tv-template-list]').selectOption('builtin-camis');
    await page.locator('[data-tv-load-template]').click();
    assert.deepEqual(await page.evaluate(() => {
      const layout=window._tvEditorReadLayout();
      return [layout.sections.courts.w,layout.sections.rankings.visible,layout.sections.qr.x];
    }),[67,false,92.2]);
    await page.locator('[data-tv-template-list]').selectOption('builtin-neon');
    await page.locator('[data-tv-load-template]').click();
    assert.equal(await page.evaluate(() => window._tvEditorReadLayout().sections.rankings.visible),true);
    await page.evaluate(() => window._tvEditorSetLayout(null));
    await page.evaluate(() => {
      window._editingTournament.id = 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
      window._tvEditorSetRotation(null,window._editingTournament.id);
      window.AppStore.addTournament = async patch => { window.artPatch = patch; Object.assign(window._editingTournament,patch); };
    });
    assert.equal(await page.locator('[data-moveer-sponsor-speed]').inputValue(),'30');
    await page.locator('[data-moveer-sponsor-speed]').evaluate(input => {
      input.value='12'; input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    assert.equal(await page.locator('[data-moveer-sponsor-speed-output]').textContent(),'12 s');
    assert.equal(await page.evaluate(() => window._tvEditorHasChanges()),true);
    await page.locator('[data-tv-save-live]').click();
    await page.waitForFunction(() => window.artPatch?.tvRotation?.mainDurationSeconds===12);
    await page.evaluate(() => window._tvEditorSetRotation(window.artPatch.tvRotation,window._editingTournament.id));
    assert.equal(await page.locator('[data-moveer-sponsor-speed]').inputValue(),'12',
      'ritmo escolhido persiste ao reabrir a personalização');
    await page.evaluate(() => {
      window._editingTournament.id = 'tour_1790628592058_c342a1e8f5068424887f1702a1633a44';
      window._tvEditorSetRotation(null);
      window.artPatch = null;
      window.artUploads = 0;
      window._subirImagemTorneio = async (id,type,data) => {
        if (type !== 'tvArt' || !data.startsWith('data:image/png;base64,')) throw Error('Upload inválido');
        return 'https://storage.googleapis.com/scoreplace-app.firebasestorage.app/tournamentTvArt/' + id + '/' + (++window.artUploads) + '.png';
      };
      window.AppStore.addTournament = async patch => { window.artPatch = patch; Object.assign(window._editingTournament,patch); };
    });
    await page.locator('[data-rotation-enabled]').check();
    await page.locator('[data-rotation-action="add"]').click();
    await page.locator('[data-rotation-action="add"]').click();
    await page.locator('[data-rotation-name]').first().fill('Arena');
    await page.locator('[data-rotation-seconds="0"]').fill('8');
    await page.locator('[data-rotation-mode]').selectOption('interleaved');
    await page.locator('[data-rotation-files]').first().setInputFiles(['a','b'].map(name => ({
      name:name+'.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgo=','base64') })));
    assert.equal(await page.locator('[data-tv-rotation] img').count(),2);
    await page.locator('[data-rotation-placement]').selectOption('court');
    assert.match(await page.locator('[data-rotation-court-preview]').textContent(),/Quadra/);
    assert.ok(await page.locator('[data-rotation-court-preview] img').count() >= 2);
    assert.equal(await page.getByText('Duração de cada imagem',{ exact:false }).count() >= 2,true);
    await page.locator('[data-rotation-action="down"]').first().click();
    await page.locator('[data-rotation-action="remove"]').first().click();
    await page.locator('[data-tv-save-live]').click();
    await page.waitForFunction(()=>window.artPatch && window.artPatch.tvRotation);
    const stored = await page.evaluate(()=>window.artPatch.tvRotation);
    assert.deepEqual([stored.mode,stored.slides[0].name,stored.slides[0].durationSeconds,stored.slides[0].assets.length],
      ['interleaved','Arena',8,2]);
    assert.equal(stored.placement,'court');
    assert.ok(stored.slides[0].assets.every(url=>url.startsWith('https://')));
    await page.locator('[data-rotation-placement]').selectOption('group');
    assert.equal(await page.locator('[data-rotation-target]').first().inputValue(),'standing');
    await page.locator('[data-rotation-target]').first().selectOption('idleCourt');
    await page.locator('[data-tv-save-live]').click();
    await page.waitForFunction(()=>window.artPatch?.tvRotation?.placement==='group');
    assert.equal(await page.evaluate(()=>window.artPatch.tvRotation.slides[0].target),'idleCourt');
    await page.evaluate(()=>window._tvEditorSetRotation(window.artPatch.tvRotation,window._editingTournament.id));
    assert.equal(await page.locator('[data-rotation-name]').first().inputValue(),'Arena');
    assert.equal(await page.locator('[data-rotation-placement]').inputValue(),'group');
    assert.equal(await page.locator('[data-rotation-target]').first().inputValue(),'idleCourt');
    await page.locator('[data-rotation-placement]').selectOption('screen');
    assert.equal(await page.locator('[data-rotation-court-preview]').count(),0);
    assert.equal(await page.locator('[data-tv-rotation] img').count(),2);
    await page.locator('[data-rotation-asset="1"]').click();
    await page.locator('[data-rotation-enabled]').uncheck();
    await page.locator('[data-tv-save-live]').click();
    await page.waitForFunction(()=>window.artPatch.tvRotation.enabled===false);
    assert.equal((await page.evaluate(()=>window.artPatch.tvRotation)).slides[0].assets.length,1);
    assert.equal(await page.evaluate(()=>window.artUploads),2);
    assert.equal(await page.evaluate(()=>window.artPatch.tvRotation.placement),'screen','a transição intencional é explícita no pedido');
    await page.locator('[data-rotation-placement]').selectOption('court');
    const refusal = await page.evaluate(async()=>{
      window.AppStore.addTournament = async()=>{throw new Error('Servidor incompatível');};
      try { await window._tvEditorSaveChanges(); } catch(e) {return {message:e.message,changed:window._tvEditorHasChanges()};}
    });
    assert.deepEqual(refusal,{message:'Servidor incompatível',changed:true});
    await page.evaluate(()=>{
      window._editingTournament.tvRotation={...window.artPatch.tvRotation,placement:'court'};
      const core=window.ScoreplaceTvLayout, valid=core.normalizeRotation;
      core.normalizeRotation=()=>{throw new Error('Versão desconhecida');};
      try {window._tvEditorSetRotation(window._editingTournament.tvRotation,window._editingTournament.id);}
      finally {core.normalizeRotation=valid;}
      window.artPatch=null;
      window.AppStore.addTournament=async patch=>{window.artPatch=patch; Object.assign(window._editingTournament,patch);};
    });
    assert.equal(await page.locator('[data-tv-rotation]').evaluate(panel=>panel.disabled),true);
    await page.locator('[data-tv-background-mode]').selectOption('custom');
    await page.locator('[data-tv-background]').fill('#13376a');
    await page.locator('[data-tv-save-live]').click();
    await page.waitForFunction(()=>!!window.artPatch);
    assert.equal(await page.evaluate(()=>Object.hasOwn(window.artPatch,'tvRotation')),false);
    assert.equal(await page.evaluate(()=>window._editingTournament.tvRotation.placement),'court');
    assert.equal(await page.locator('[data-tv-result-policy] summary').textContent(), 'Últimos resultados: todos');
    await page.locator('[data-tv-result-policy] summary').click();
    const firstResult = page.locator('[data-tv-result-phase="0"][data-tv-result-category="Fem Diamante"]');
    await firstResult.uncheck();
    assert.deepEqual(await page.evaluate(() => window._tvEditorReadResultVisibility().hidden),
      [{phaseIndex:0,category:'Fem Diamante'}]);
    assert.equal(await page.locator('[data-tv-result-policy] summary').textContent(), 'Últimos resultados: 1 seleção(ões) oculta(s)');
    await page.evaluate(() => {
      window._tvEditorSetResultVisibility(undefined, window._editingTournament);
      window.AppStore.addTournament = async patch => { window.resultPatch=patch; Object.assign(window._editingTournament,patch); };
    });
    assert.equal(await page.evaluate(() => window._tvEditorReadResultVisibility()), undefined,
      'torneio antigo sem escolha conserva a ausência ao abrir');
    await page.locator('[data-tv-result-reset]').click();
    await page.evaluate(() => window._tvEditorSaveChanges());
    assert.deepEqual(await page.evaluate(() => window.resultPatch.tvResultVisibility), {version:1,hidden:[]},
      'uma escolha explícita salva a política mesmo no torneio antigo');
    await page.evaluate(() => window._tvEditorSetResultVisibility(window.resultPatch.tvResultVisibility, window._editingTournament));
    assert.deepEqual(await page.evaluate(() => window._tvEditorReadResultVisibility()), {version:1,hidden:[]},
      'reabertura mantém a escolha');
    await page.locator('[data-tv-result-phase="0"][data-tv-result-category="Fem Diamante"]').uncheck();
    await page.evaluate(() => {
      window.AppStore.addTournament = patch => new Promise(resolve => {
        window.finishTvSave = () => { Object.assign(window._editingTournament,patch); resolve(); };
      });
      window.pendingTvSave = window._tvEditorSaveChanges();
    });
    await page.locator('[data-tv-result-phase="0"][data-tv-result-category="Fem Ouro"]').uncheck();
    await page.evaluate(async () => { window.finishTvSave(); await window.pendingTvSave; });
    assert.equal(await page.evaluate(() => window._tvEditorHasChanges()), true,
      'mudança feita durante o salvamento continua pendente');
    const legacyTemplate = await page.evaluate(() => {
      const historical={id:'tour_1795032904592_b767e74d477070775d1086045c6bfe12',
        tvLayout:window.ScoreplaceTvLayout.groupVariantPreset()};
      window._tvEditorSetResultVisibility(undefined,historical);
      return {explicit:window._tvEditorReadResultVisibility(),
        effective:window._tvEditorReadEffectiveResultVisibility()};
    });
    assert.equal(legacyTemplate.explicit,undefined,'abrir um documento histórico não materializa a escolha');
    assert.equal(legacyTemplate.effective.hidden.length,4,'modelo da ficha copia a apresentação histórica resolvida');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      'a seleção de resultados cabe na largura de 390 px');
    const quartetPage=await browser.newPage({viewport:{width:1400,height:900}});
    await quartetPage.setContent('<div id="form"><details id="tv-personalization"><summary>Personalização</summary><div id="tv-layout-editor"></div></details><div id="fase1-box"></div></div>');
    await quartetPage.addScriptTag({path:source('domain/tv-result-visibility.js')});
    await quartetPage.addScriptTag({path:source('domain/group-alternation.js')});
    await quartetPage.addScriptTag({path:source('tv-layout-core.js')});
    await quartetPage.evaluate(() => { window._editingTournament={id:'outro-torneio',name:'Quartetos',
      fmt2:{parceria:'fixa'},courtCount:6,combinedCategories:['Fem B'],
      phases:[{kind:'classification',classification:{structure:'groups',partnerRotation:'groups',
        rotationCategoryRules:[{category:'Fem B',groupFormation:{mode:'size',value:4}}]}},
        {kind:'elimination',source:{type:'previous_phase',scope:'per_group'}}]};
      window._tvLiveBuildSnapshot=() => ({tvLayout:window.ScoreplaceTvLayout.groupVariantPreset()});
    });
    await quartetPage.addScriptTag({path:source('views/tv-layout-editor.js')});
    await quartetPage.waitForSelector('[data-tv-box="rankings"]',{state:'attached'});
    assert.equal(await quartetPage.evaluate(() => document.querySelector('[data-tv-box="rankings"]').style.width),'34.2%',
      'editor sem layout salvo abre na mesma variante central da TV');
    assert.deepEqual(await quartetPage.evaluate(() => ({layout:window._tvEditorReadLayout(),screens:window._tvEditorReadScreens(),changed:window._tvEditorHasChanges()})),
      {layout:null,screens:null,changed:false},'abrir a prévia automática não grava um layout no torneio');
    await quartetPage.evaluate(() => { document.getElementById('tv-personalization').open=true; });
    await quartetPage.locator('[data-tv-template-list]').selectOption('builtin-rei-rainha');
    await quartetPage.locator('[data-tv-load-template]').click();
    assert.equal(await quartetPage.evaluate(() => window._tvEditorHasChanges()),true,
      'escolher explicitamente o mesmo modelo automático ainda é uma escolha persistível');
    await quartetPage.evaluate(() => { window.AppStore={addTournament:async patch=>{window.__quartetPatch=patch;}}; });
    await quartetPage.evaluate(() => window._tvEditorSaveChanges());
    assert.equal(await quartetPage.evaluate(() => !!window.__quartetPatch.tvLayout && !!window.__quartetPatch.tvScreens),true);
    assert.deepEqual(await quartetPage.evaluate(() => window._tvEditorReadEffectiveResultVisibility()),{version:1,hidden:[]},
      'sem escolha editorial, resultados do quarteto permanecem visíveis');
    await quartetPage.evaluate(() => { delete window._tvLiveBuildSnapshot; window._tvEditorSetLayout(null,'load'); });
    assert.equal(await quartetPage.locator('[data-tv-save-template]').isDisabled(),true,
      'sem o construtor da TV, o fallback local não pode virar modelo salvo');
    assert.equal(await quartetPage.evaluate(() => window._tvEditorHasChanges()),false);
    await quartetPage.close();
    console.log('✓ editor TV: dados reais, layout, upload múltiplo, prévia, ordem e configuração persistida');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
