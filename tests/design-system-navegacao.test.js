'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, webkit } = require('playwright');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/components.css'), 'utf8');
const responsiveCss = fs.readFileSync(require.resolve('../css/responsive.css'), 'utf8');
const dashboard = fs.readFileSync(require.resolve('../js/views/dashboard.js'), 'utf8');
assert.ok(dashboard.includes("!venuePhotoBg && !_isMoveerFinalsCard ? ' sp-ds-tournament-zone' : ''"),
  'A identidade MOVEER e as capas personalizadas preservam sua superfície');
const responsive = fs.readFileSync(require.resolve('../css/responsive.css'), 'utf8');
const router = fs.readFileSync(require.resolve('../js/router.js'), 'utf8');
const nav = html.match(/<nav id="sp-design-nav"[\s\S]*?<\/nav>/)[0];
const syncEnd = router.indexOf('function initRouter(');
assert.ok(syncEnd > 0);
const sync = router.slice(0, syncEnd);
const main = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
const indicatorStart = main.indexOf('// === Offline/Online indicator ===');
const indicatorEnd = main.indexOf('// === Liga auto-draw poller ===', indicatorStart);
assert.ok(indicatorStart >= 0 && indicatorEnd > indicatorStart);
const connectivityIndicator = main.slice(indicatorStart, indicatorEnd);
const store = fs.readFileSync(require.resolve('../js/store.js'), 'utf8');
const reflowStart = store.indexOf('window._reflowChrome = function');
const reflowChrome = store.slice(reflowStart, store.indexOf('\nwindow.', reflowStart));
const baseCss = fs.readFileSync(require.resolve('../css/style.css'), 'utf8');
const layoutCss = fs.readFileSync(require.resolve('../css/layout.css'), 'utf8');
const palette = fs.readFileSync(require.resolve('../css/paleta.css'), 'utf8');
const logo = fs.readFileSync(require.resolve('../icons/logo-podium.svg'), 'utf8');
const podiumColors = [...logo.matchAll(/<rect x="(\d+)"[^>]* fill="(#[\da-f]{6})"/gi)]
  .sort((a, b) => Number(a[1]) - Number(b[1])).map(rect => rect[2].toLowerCase());
assert.equal(podiumColors.length, 3);

function luminance(rgb) {
  const [r,g,b] = rgb.map(value => value / 255).map(value => value <= 0.04045
    ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
function contrast(a,b) {
  const values = [luminance(a),luminance(b)].sort((x,y) => y-x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

async function checkPodium(page) {
  const { renderHome } = require('./helpers-dashboard-home-render');
  const winner = 'Alexandre Ribeiro de Albuquerque e Silva';
  const match = { players: [{ name:winner, team:1, uid:'test' },{ name:'Bia', team:2 }], winnerTeam:1, scoreSummary:'101 × 99' };
  await page.setContent('<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
    baseCss + css + palette + '</style><main id="view-container">' + renderHome('Ana', match) + '</main></html>');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  const home = page.getByRole('region', { name:'Início', exact:true });
  assert.equal(await home.locator('.sp-home-greeting').count(), 0);
  assert.equal(await home.locator(':scope > :first-child').getAttribute('class'), 'sp-home-sections');
  const sections = page.locator('.sp-home-section');
  assert.equal(await sections.nth(0).getByRole('button').getAttribute('aria-describedby'),'home-casual-result home-casual-date');
  assert.equal(await page.locator('#home-casual-result').textContent(), winner + ' venceu! 101 × 99');
  const matchDate = sections.nth(0).locator('time#home-casual-date');
  assert.equal(await matchDate.getAttribute('datetime'), '2026-12-20');
  assert.equal(await matchDate.textContent(), '20/12/2026');
  assert.ok(await matchDate.isVisible());
  const fontSizes = await sections.nth(0).evaluate(el => {
    const size = selector => parseFloat(getComputedStyle(el.querySelector(selector)).fontSize);
    return { meta:size('.sp-home-casual-meta'), name:size('.sp-home-player'), points:size('.sp-home-points') };
  });
  assert.ok(fontSizes.meta < fontSizes.name && fontSizes.meta < fontSizes.points);

  assert.equal(await sections.nth(0).locator('.sp-home-winner [aria-hidden="true"]').count(), 0);
  const score = page.locator('.sp-home-score');
  const rows = score.locator('tr');
  assert.equal(await score.locator('.sp-home-winner .sp-home-points').evaluate(el => getComputedStyle(el).fontWeight), '900');
  assert.equal(await score.locator('.sp-home-loser .sp-home-points').evaluate(el => getComputedStyle(el).fontWeight), '650');
  assert.equal(await rows.count(),2);
  assert.equal(await rows.nth(0).locator('td').textContent(),'101');
  assert.equal(await rows.nth(1).locator('td').textContent(),'99');
  assert.equal(await rows.nth(0).evaluate(el => getComputedStyle(el).color),'rgb(74, 222, 128)');
  assert.equal(await rows.nth(1).evaluate(el => getComputedStyle(el).color),'rgb(248, 113, 113)');
  const scoreContrast = await score.evaluate(el => {
    const rgb = value => value.match(/\d+/g).slice(0,3).map(Number);
    return {background:rgb(getComputedStyle(el).backgroundColor),
      text:[...el.querySelectorAll('th,td')].map(cell => rgb(getComputedStyle(cell).color))};
  });
  assert.ok(scoreContrast.text.every(color => contrast(color,scoreContrast.background)>=4.5));
  assert.ok((await rows.nth(0).boundingBox()).y < (await rows.nth(1).boundingBox()).y);
  assert.equal(await sections.nth(1).getByRole('link').getAttribute('href'), '#meus-torneios');
  assert.equal(await sections.nth(2).getByRole('link').getAttribute('href'), '#presence');
  const shortcuts = page.locator('.sp-home-shortcuts button, .sp-home-shortcuts a');
  assert.equal(await shortcuts.count(), 4);
  for (const button of await shortcuts.all()) {
    const { foreground, background, opaque } = await button.evaluate(el => {
      const rgb = value => value.match(/\d+/g).slice(0,3).map(Number);
      const css = getComputedStyle(el);
      return { foreground:rgb(css.color), background:rgb(css.backgroundColor), opaque:css.backgroundColor.startsWith('rgb(') };
    });
    assert.ok(opaque && contrast(foreground, background) >= 4.5);
  }
  const bySection = [podiumColors[0], podiumColors[1], podiumColors[2]];
  let worst = Infinity;
  for (let i = 0; i < bySection.length; i++) {
    const section = sections.nth(i);
    await page.keyboard.press('Tab');
    assert.ok(await section.locator('.sp-home-card-action').evaluate(el => el.matches(':focus-visible')));
    const measure = () => section.evaluate(el => {
      const paint = getComputedStyle(el);
      const parse = color => {
        const numbers = color.match(/[\d.]+/g).slice(0,3).map(Number);
        return color.startsWith('color(srgb ') ? numbers.map(value => value * 255) : numbers;
      };
      const ends = paint.backgroundImage.match(/(?:rgba?|color)\([^)]+\)/g).map(parse);
      const middle = ends[0].map((value,index) => (value + ends[1][index]) / 2);
      const palette = paint.backgroundColor.match(/\d+/g).slice(0,3).map(Number);
      return {
        metal: '#' + palette.map(value => value.toString(16).padStart(2,'0')).join(''),
        background: [...ends,middle],
        ink: [...el.querySelectorAll('h3, strong, p, svg, time')]
          .map(node => parse(getComputedStyle(node).color)),
        border: parse(paint.borderTopColor), focus: parse(paint.outlineColor), filter: paint.filter,
        clipped: el.scrollWidth > el.clientWidth + 1
      };
    });
    const normal = await measure();
    assert.ok(await section.evaluate(el => getComputedStyle(el).boxShadow.includes('inset')));
    await section.hover();
    const hover = await measure();
    await page.mouse.down();
    const active = await measure();
    await page.mouse.up();
    for (const { metal, background, ink, border, focus, filter, clipped } of [normal,hover,active]) {
      assert.equal(metal, bySection[i]);
      assert.equal(filter, 'none');
      assert.equal(clipped, false);
      const ratios = background.flatMap(end => ink.map(color => contrast(end,color)));
      worst = Math.min(worst, ...ratios);
      assert.ok(ratios.every(ratio => ratio >= 4.5));
      assert.ok(background.every(end => contrast(end,border) >= 3 || contrast(end,focus) >= 3));
      assert.ok(contrast(border,focus) >= 3);
    }
  }
  for (const action of await shortcuts.all()) {
    await page.keyboard.press('Tab');
    assert.ok(await action.evaluate(el => el.matches(':focus-visible')));
  }
  await page.evaluate(() => { document.body.style.fontSize = '1.5rem'; });
  assert.ok(await sections.evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1)));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('main').evaluate((el, markup) => { el.innerHTML = markup; },
    renderHome('Ana',{ ...match, scoreSummary:'6-4 3-6 7⁽⁷⁾-6⁽³⁾ 4-6 10-7' }));
  assert.equal(await page.locator('.sp-home-score tr').first().locator('td').count(), 5);
  assert.ok(await page.locator('.sp-home-score th').first().evaluate(el => el.getBoundingClientRect().width >= 25));
  assert.ok(await sections.first().evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.locator('main').evaluate((el, markup) => { el.innerHTML = markup; },
    renderHome('Ana', { ...match, winnerTeam:0 }));
  assert.equal(await score.locator('.sp-home-winner, .sp-home-loser').count(), 0);
  assert.deepEqual(await score.locator('.sp-home-points').evaluateAll(cells =>
    cells.map(cell => getComputedStyle(cell).fontWeight)), ['800', '800']);

  for (const casualMatch of [{ ...match, scoreSummary:'W.O.' },
    { ...match, players: [{ name:'Bia', team:2, uid:'test' }] }, undefined]) {
    await page.locator('main').evaluate((el, markup) => { el.innerHTML = markup; }, renderHome('Ana', casualMatch));
    assert.equal(await page.locator('#home-casual-result, .sp-home-winner').count(), 0);
  }
  console.log(`✓ pódio azul a ${page.viewportSize().width}px: seções ${worst.toFixed(2)}:1, placar ${Math.min(...scoreContrast.text.map(color=>contrast(color,scoreContrast.background))).toFixed(2)}:1, verde/vermelho das chaves`);
}

async function checkNavCenter(page, inset, visibleStart) {
  const geometry = await page.locator('#sp-design-nav').evaluate((bar, {inset, visibleStart}) => {
    document.body.style.setProperty('--ds-nav-safe-bottom', inset + 'px');
    const rect = bar.getBoundingClientRect();
    return {
      height:rect.height,
      items:[...bar.querySelectorAll('.sp-ds-nav-item')].map(link => {
        const target = link.getBoundingClientRect();
        const icon = link.querySelector('svg:not([hidden]), [data-ds-profile-avatar]:not([hidden])').getBoundingClientRect();
        const label = link.querySelector(':scope > span:not([aria-hidden])').getBoundingClientRect();
        return {
          height:target.height,
          gestureSpace:rect.bottom - target.bottom,
          centerError:(icon.top + label.bottom - rect.top - visibleStart - rect.bottom) / 2
        };
      })
    };
  }, {inset, visibleStart});
  assert.equal(geometry.height, 44 + inset);
  for (const item of geometry.items) {
    assert.ok(item.height >= 44);
    assert.equal(item.gestureSpace, inset / 2);
    assert.ok(Math.abs(item.centerError) <= 1, JSON.stringify(item));
  }
  return page.locator('#sp-design-nav').evaluate(bar => {
    const badge = bar.querySelector('.sp-ds-notif-badge');
    badge.hidden = false;
    return badge.getBoundingClientRect().top - badge.parentElement.querySelector('svg').getBoundingClientRect().top;
  });
}

async function checkCompactLandscape(browser) {
  const { renderHome } = require('./helpers-dashboard-home-render');
  const players = [
    { name:'Alexandre Ribeiro de Albuquerque', team:1, uid:'test' },
    { name:'Bia Marques de Castro', team:1 },
    { name:'Cristina Teixeira da Fonseca', team:2 },
    { name:'Daniela Queiroz de Almeida', team:2 }
  ];
  const home = renderHome('Alexandre', { players, winnerTeam:1, scoreSummary:'6 × 4' }, 'pt',
    [{ id:'cup', name:'Ranking Social de Beach Tennis', status:'active', venue:'Clube de Beach Tennis' }]);
  const topbar = html.match(/<header class="topbar"[\s\S]*?<\/header>/)[0];
  for (const [width, height] of [[568, 320], [639, 375], [640, 375], [667, 375], [852, 320], [852, 393], [932, 430]]) {
    const page = await browser.newPage({viewport:{width,height}});
    try {
      await page.setContent('<!doctype html><html class="sp-ios-pwa"><style>' +
        baseCss + palette + layoutCss + css + responsive + '</style>' +
        '<body class="sp-ds-navigation" style="--ds-nav-safe-bottom:20px">' +
        '<main class="main-content">' + topbar + '<div class="view-container" id="view-container">' +
        home + '</div></main>' + nav.replace(/\shidden\b/, '') + '</body></html>');
      await page.addScriptTag({content:reflowChrome});
      await page.evaluate(() => window._reflowChrome());
      assert.equal(await checkNavCenter(page, 0, 6), await checkNavCenter(page, 20, 6));
      const bounds = await page.evaluate(() => {
        const header = document.querySelector('.topbar').getBoundingClientRect();
        const logo = document.querySelector('.sp-header-symbol').getBoundingClientRect();
        const nav = document.getElementById('sp-design-nav');
        const rect = nav.getBoundingClientRect();
        return {
          background: getComputedStyle(nav).backgroundImage,
          height: rect.height,
          top: rect.top,
          headerHeight: header.height,
          logoLeft: logo.left,
          logoClearance: header.bottom - logo.bottom,
          firstCardLeft: document.querySelector('.sp-home-casual').getBoundingClientRect().left,
          cards: [...document.querySelectorAll('.sp-home-section')].map(card => card.getBoundingClientRect().bottom),
          columns: getComputedStyle(document.querySelector('.sp-home-sections')).gridTemplateColumns.split(' ').length,
          firstCardAction: (() => {
            const card = document.querySelector('.sp-home-casual').getBoundingClientRect();
            return document.elementFromPoint(card.left + card.width / 2, card.bottom - 6)
              ?.closest('.sp-home-card-action')?.textContent;
          })(),
          targets: [...nav.querySelectorAll('a')].map(item => item.getBoundingClientRect().height)
        };
      });
      assert.match(bounds.background, /transparent 6px|rgba\(0, 0, 0, 0\) 6px/);
      assert.equal(bounds.height, 64);
      assert.ok(bounds.targets.every(height => height >= 44));
      assert.equal(bounds.firstCardAction, 'Partida casual', JSON.stringify({width,height,...bounds}));
      assert.ok(Math.abs(bounds.logoLeft - bounds.firstCardLeft) <= 1,
        'logo e cartão alinhados em ' + width + '×' + height + ': ' + JSON.stringify(bounds));
      assert.ok(bounds.logoClearance >= 5, 'logo tem folga inferior');
      if (height >= 360) assert.ok(bounds.headerHeight >= 45);
      assert.equal(bounds.cards.length, 3);
      assert.equal(bounds.columns, width >= 640 ? 3 : 2);
      const firstRow = bounds.cards.slice(0,bounds.columns);
      assert.ok(firstRow.every(bottom => Math.abs(bottom - firstRow[0]) < 1));
      assert.ok(firstRow.every(bottom => bottom < bounds.top),
        'a primeira fileira fica inteira acima da barra em ' + width + '×' + height + ': ' + JSON.stringify(bounds));
    } finally {
      await page.close();
    }
  }
}

async function checkProfileBadgeAndPortrait(browser) {
  const page = await browser.newPage({viewport:{width:390,height:800}});
  try {
    await page.setContent('<style>' + baseCss + layoutCss + css + responsive + '</style>' +
      '<body style="--ds-nav-safe-bottom:34px">' + nav + '</body>');
    await page.addScriptTag({content:sync});
    const profile = page.getByRole('link', {name:'Perfil', exact:true});
    const badge = page.locator('[data-ds-profile-avatar]');
    await page.evaluate(() => {
      window.AppStore = {currentUser:{uid:'a',displayName:'Érica'}};
      window._syncDesignNavigation();
    });
    assert.equal(await badge.textContent(), 'É');
    assert.equal(await badge.locator('img').count(), 0);
    const geometry = await profile.evaluate(link => {
      const bar = link.closest('nav');
      return {
        bottom:bar.getBoundingClientRect().bottom,
        height:bar.getBoundingClientRect().height,
        background:getComputedStyle(bar).backgroundImage,
        target:link.getBoundingClientRect().height,
        gestureSpace:innerHeight - link.getBoundingClientRect().bottom,
        padding:getComputedStyle(link).paddingTop
      };
    });
    assert.equal(geometry.bottom,800);
    assert.equal(geometry.height,78);
    assert.match(geometry.background,/transparent 10px|rgba\(0, 0, 0, 0\) 10px/);
    assert.equal(geometry.target,44);
    assert.equal(geometry.gestureSpace,17);
    assert.equal(geometry.padding,'10px');
    assert.equal(await checkNavCenter(page, 0, 10), await checkNavCenter(page, 34, 10));

    await page.evaluate(() => {
      window.AppStore.currentUser.photoURL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      window._syncDesignNavigation();
    });
    const photo = badge.locator('img');
    await photo.waitFor({state:'visible'});
    assert.equal(await photo.getAttribute('alt'),'');
    await page.evaluate(() => {
      const oldPhoto = document.querySelector('[data-ds-profile-avatar] img');
      window.AppStore.currentUser = {uid:'b',displayName:'Bia',photoURL:oldPhoto.src};
      window._syncDesignNavigation();
      if (oldPhoto.isConnected) throw new Error('foto antiga permanece conectada');
      oldPhoto.dispatchEvent(new Event('error'));
    });
    await photo.waitFor({state:'visible'});
    assert.equal(await badge.textContent(),'B');
    await photo.dispatchEvent('error');
    assert.equal(await photo.isVisible(),false);
    await page.evaluate(() => {
      window.AppStore.currentUser = {uid:'c',displayName:'Clara',photoURL:'javascript:0'};
      window._syncDesignNavigation();
    });
    assert.equal(await badge.textContent(),'C');
    assert.equal(await photo.count(),0);
    await page.evaluate(() => { window.AppStore.currentUser = null; window._syncDesignNavigation(); });
    assert.equal(await page.locator('#sp-design-nav').isVisible(),false);
    assert.equal(await photo.count(),0);
    assert.equal(await badge.textContent(),'?');
    console.log('✓ retrato com margem de gestos e avatar do perfil isolado por conta');
  } finally {
    await page.close();
  }
}

async function checkHomeAfterRotation(browser) {
  const page = await browser.newPage({viewport:{width:852,height:393}, hasTouch:true});
  const { renderHome } = require('./helpers-dashboard-home-render');
  const home = renderHome('Ana', {
    players:['Rodrigo Barth','Ciça Mange','Kelly Barth','Marilia Melhem'].map((name,i) =>
      ({name,uid:i === 0 ? 'test' : 'partner-' + i,team:i < 2 ? 1 : 2})),
    scoreSummary:'3 × 6', winnerTeam:2, sport:'Beach Tennis', finishedAt:'2026-08-27T23:08:00Z'
  }, 'pt', [{id:'cup',name:'Super 8',status:'active'}]);
  const example = { id:'cup', name:'Super 8', status:'active', startDate:'2026-12-23',
    matches:[{scoreP1:0,scoreP2:0}] };
  assert.match(renderHome('Ana',null,'pt',[example]), /aguardando início/);
  assert.match(renderHome('Ana',null,'pt',[{...example,startDate:''}]), /sem data definida/);
  assert.match(renderHome('Ana',null,'pt',[{...example,matches:[{scoreP1:6,scoreP2:3}]}]), /em andamento/);
  const topbar = html.match(/<header class="topbar"[\s\S]*?<\/header>/)[0];
  const shellCss = [...html.matchAll(/rel="stylesheet" href="(css\/[^"?]+)\?v=/g)]
    .map(match => fs.readFileSync(require.resolve('../' + match[1]), 'utf8')).join('\n');
  const critical = [...html.matchAll(/<style>[\s\S]*?<\/style>/g)]
    .map(match => match[0]).find(style => style.includes('--sp-u: 1rem'));
  assert.ok(critical);
  try {
    await page.setContent('<!doctype html><html class="sp-ios-pwa" style="--ui-scale:1.3"><head>' +
      '<meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
      shellCss + 'html{scroll-behavior:smooth;}</style>' + critical + '</head>' +
      '<body class="sp-ds-navigation" style="--ds-nav-safe-bottom:20px">' +
      '<main class="main-content">' + topbar + '<div class="view-container" id="view-container">' + home +
      '<div style="height:110vh"></div></div></main>' + nav.replace(/\shidden\b/,'') + '</body></html>');
    await page.locator('[data-home-presence]').evaluate(el => {
      el.innerHTML = '<div class="sp-home-venue-row"><div><strong>Clube Paineiras do Morumby</strong>' +
        '<p>Local preferido · Presença indisponível</p></div><span class="sp-home-venue-logo"></span></div>';
    });
    await page.addScriptTag({content:reflowChrome});
    await page.evaluate(() => window._reflowChrome());
    await page.addScriptTag({content:sync});

    const setScroll = () => page.locator('#view-container').evaluate(view =>
      view.scrollTo({top:84,behavior:'instant'}));
    const waitForCards = async () => {
      await page.waitForFunction(() => document.getElementById('view-container').scrollTop === 0);
      const cardsClear = await page.evaluate(() => {
        const header = document.querySelector('.topbar').getBoundingClientRect();
        const nav = document.getElementById('sp-design-nav').getBoundingClientRect();
        const view = document.getElementById('view-container').getBoundingClientRect();
        const portrait = matchMedia('(orientation: portrait)').matches;
        const cards = [...document.querySelectorAll('.sp-home-section')].map(card => card.getBoundingClientRect());
        const score = document.querySelector('.sp-home-score').getBoundingClientRect();
        const details = document.querySelector('[data-home-casual]').getBoundingClientRect();
        const shortcuts = [...document.querySelectorAll('.sp-home-shortcuts > *')];
        return view.top >= header.bottom && view.bottom <= nav.top + 1 &&
          cards.slice(0,portrait ? 2 : 3).every(card => card.top >= view.top &&
            card.bottom <= nav.top && Math.abs(card.height - cards[0].height) < 1) &&
          score.bottom <= details.bottom && details.bottom < cards[0].bottom &&
          shortcuts.length === 4 && shortcuts.every(action => {
            const bounds = action.getBoundingClientRect();
            return bounds.top >= cards[0].bottom && bounds.bottom <= nav.top && bounds.height >= 44;
          });
      });
      assert.ok(cardsClear,'Partida Casual e Torneios aparecem por inteiro abaixo do cabeçalho');
    };
    await waitForCards();

    for (const [width,height] of [[393,799],[852,393],[393,799],[852,393]]) {
      await setScroll();
      assert.equal(await page.locator('#view-container').evaluate(view => view.scrollTop),84);
      await page.setViewportSize({width,height});
      await page.locator('body').evaluate((body,inset) => body.style.setProperty('--ds-nav-safe-bottom', inset + 'px'), width < height ? 34 : 20);
      await waitForCards();
    }

    for (const type of ['pageshow', 'visibilitychange']) {
      await setScroll();
      await page.evaluate(type => {
        const target = type === 'pageshow' ? window : document;
        target.dispatchEvent(new Event(type));
      }, type);
      await waitForCards();
    }

    await page.locator('#view-container > div:last-child').evaluate(el => el.remove());
    await page.setViewportSize({width:639,height:320});
    const shortcutsAtEnd = await page.locator('#view-container').evaluate(view => {
      view.scrollTo({top:view.scrollHeight,behavior:'instant'});
      const navTop = document.getElementById('sp-design-nav').getBoundingClientRect().top;
      const last = view.querySelector('.sp-home-shortcuts > :last-child').getBoundingClientRect();
      return view.scrollTop > 0 && last.bottom <= navTop && last.top >= view.getBoundingClientRect().top;
    });
    assert.ok(shortcutsAtEnd,'na paisagem mais baixa os atalhos são alcançáveis acima do menu');
    await page.evaluate(() => {
      location.hash = 'meus-torneios';
      const filler = document.createElement('div');
      filler.style.height = '150vh';
      document.getElementById('view-container').append(filler);
      document.querySelector('.sp-home-hero').remove();
      window._reflowChrome();
      window.scrollTo({top:84,behavior:'instant'});
    });
    assert.equal(await page.evaluate(() => scrollY),84);
    await page.setViewportSize({width:390,height:800});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => scrollY),84);
    assert.equal(await page.locator('.topbar').evaluate(header => getComputedStyle(header).position),'fixed');
    console.log('✓ Início abre inteiro e retorna ao topo após rotação e retomada, sem deslocar Meus Torneios');
  } finally {
    await page.close();
  }
}

(async () => {
  const webkitOnly = process.env.SP_NAV_WEBKIT === '1';
  const engine = webkitOnly ? webkit : chromium;
  const browser = await engine.launch({headless:true});
  try {
    await checkCompactLandscape(browser);
    await checkProfileBadgeAndPortrait(browser);
    await checkHomeAfterRotation(browser);
    if (webkitOnly) return;
    for (const [width, height] of [[320, 800], [390, 800], [430, 932], [768, 800], [932, 430], [1280, 800], [1440, 800]]) {
      const page = await browser.newPage({viewport:{width,height}});
      await page.setContent('<header class="topbar"><button class="hamburger-btn">Menu</button><a id="header-notif-bell">Avisos</a><nav class="topbar-menu">Menu</nav></header><button class="back-hdr-ham">Menu interno</button><main id="view-container"><div class="sp-dashboard-entry"><button data-ds-action="blue"><span class="sp-ds-action-icon"></span><span>Partida</span></button></div><div class="sp-ds-tournament-zone">Torneio</div><div class="sp-moveer-finals-card">MOVEER</div></main>' + nav);
      await page.addStyleTag({content:css});
      await page.addStyleTag({content:responsive});
      await page.evaluate(() => { window.AppStore = {currentUser:null}; });
      await page.addScriptTag({content:sync});
      assert.equal(await page.locator('#sp-design-nav').isVisible(), false);
      await page.evaluate(() => { window.AppStore.currentUser = {uid:'test'}; window._syncDesignNavigation(); });
      assert.equal(await page.locator('#sp-design-nav').isVisible(), true);
      assert.equal(await page.locator('.topbar-menu').isVisible(), false);
      assert.equal(await page.locator('.topbar .hamburger-btn').isVisible(), false);
      assert.equal(await page.locator('#header-notif-bell').isVisible(), false);
      assert.equal(await page.locator('.back-hdr-ham').isVisible(), false);
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '#dashboard');
      await page.evaluate(() => { location.hash = 'meus-torneios'; window._syncDesignNavigation(); });
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '#dashboard');
      await page.evaluate(() => { location.hash = 'explore'; window._syncDesignNavigation(); });
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '#explore');
      await page.getByRole('link', {name:'Ajuda', exact:true}).click();
      await page.evaluate(() => window._syncDesignNavigation());
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '#help');
      const footer = await page.evaluate(() => {
        const view = document.getElementById('view-container');
        const nav = document.getElementById('sp-design-nav');
        const action = document.createElement('button');
        action.textContent = 'Última ação da tela';
        const content = document.createElement('div');
        content.style.marginTop = '100vh';
        content.append(action);
        view.append(content);
        window.scrollTo(0, document.documentElement.scrollHeight);
        const footerBounds = nav.getBoundingClientRect();
        const measurements = {
          bottom: footerBounds.bottom,
          viewport: innerHeight,
          clearance: footerBounds.top - action.getBoundingClientRect().bottom,
          height: footerBounds.height
        };
        content.remove();
        window.scrollTo(0, 0);
        return measurements;
      });
      assert.equal(footer.bottom, footer.viewport);
      assert.ok(footer.clearance >= 0, 'a última ação da Ajuda precisa ficar acima do menu');
      assert.equal(footer.height, 44);
      const navFit = await page.locator('.sp-ds-nav-item').evaluateAll(items => items.map(item => ({
        width:item.clientWidth, height:item.clientHeight,
        labelWidth:item.querySelector('span:not([aria-hidden])').getBoundingClientRect().width
      })));
      assert.deepEqual(await page.locator('.sp-ds-nav-item').evaluateAll(items => items.map(item => item.hash)),
        ['#dashboard', '#explore', '#notifications', '#help', '#profile']);
      assert.equal(navFit.length, 5);
      assert.ok(navFit.every(item => item.width >= 44 && item.height >= 44 && item.labelWidth <= item.width));

      if (width === 430 || width === 932) {
        await page.evaluate(() => {
          const overlay = document.createElement('div');
          overlay.id = 'casual-match-overlay';
          overlay.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;justify-content:flex-end;';
          overlay.append(document.getElementById('sp-design-nav'));
          document.body.append(overlay);
        });
        await checkNavCenter(page, width === 430 ? 34 : 20, width === 430 ? 10 : 6);
        await checkNavCenter(page, 0, width === 430 ? 10 : 6);
        const casualNav = await page.locator('#sp-design-nav').boundingBox();
        assert.equal(casualNav.height, 44);
        assert.equal(casualNav.y + casualNav.height, height);
        await page.evaluate(() => {
          const overlay = document.getElementById('casual-match-overlay');
          document.body.append(document.getElementById('sp-design-nav'));
          overlay.remove();
        });
      }

      if (width === 390) await page.clock.install();
      await page.addScriptTag({content:connectivityIndicator});
      await page.evaluate(() => window._setServerFreshness('unavailable'));
      const banner = page.locator('#offline-banner');
      await banner.waitFor({state:'visible'});
      const overlap = await banner.evaluate(el =>
        el.getBoundingClientRect().bottom - document.getElementById('sp-design-nav').getBoundingClientRect().top);
      assert.ok(overlap <= 1, `aviso cobre o menu em ${width}px: ${overlap}px`);
      await page.getByRole('link',{name:'Perfil',exact:true}).click();
      await page.evaluate(() => window._syncDesignNavigation());
      assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'),'#profile');

      if (width === 390) {
        const persistentStates = [];
        for (const elapsed of [2900,3100]) {
          await page.evaluate(() => window.dispatchEvent(new Event('online')));
          await page.clock.runFor(elapsed);
          await page.evaluate(() => window.dispatchEvent(new Event('offline')));
          await page.clock.runFor(3400 - elapsed);
          persistentStates.push(await banner.evaluate(el => ({
            text:el.textContent, display:el.style.display, opacity:el.style.opacity
          })));
        }
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await page.clock.runFor(3100);
        assert.equal(await banner.evaluate(el => el.style.opacity),'0');
        await page.clock.runFor(300);
        assert.equal(await banner.evaluate(el => el.style.display),'none');
        assert.deepEqual(persistentStates,[
          {text:'Sem conexão — modo offline',display:'block',opacity:'1'},
          {text:'Sem conexão — modo offline',display:'block',opacity:'1'}
        ]);
        await page.evaluate(() => window._setServerFreshness('unavailable'));
      }


      assert.equal(await page.locator('[data-ds-action]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(231, 241, 244)');
      assert.equal(await page.locator('.sp-ds-tournament-zone').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(240, 248, 250)');
      const notifications = fs.readFileSync(require.resolve('../js/views/notifications-view.js'), 'utf8');
      const badgeStart = notifications.indexOf('window._updateNotificationBadge = function');
      const badgeEnd = notifications.indexOf('\n};', badgeStart) + 3;
      await page.addScriptTag({content:notifications.slice(badgeStart, badgeEnd)});
      await page.evaluate(async () => {
        window.AppStore.currentUser = {uid:'test'};
        window.FirestoreDB = {getUnreadNotificationCount: async () => 12};
        window._updateNotificationBadge();
      });
      await page.locator('[data-notification-badge]').waitFor({state:'visible'});
      assert.equal(await page.locator('[data-notification-badge]').textContent(), '9+');
      assert.equal(await page.locator('[data-notification-badge]').evaluate(el => getComputedStyle(el).width), '9px');
      assert.equal(await page.locator('[data-notification-badge]').evaluate(el => el.closest('a').getAttribute('href')), '#notifications');
      await page.evaluate(() => {
        window.FirestoreDB.getUnreadNotificationCount = async () => 0;
        window._updateNotificationBadge();
      });
      await page.locator('[data-notification-badge]').waitFor({state:'hidden'});
      await page.evaluate(() => { window.AppStore.currentUser = null; window._syncDesignNavigation(); });
      assert.equal(await page.locator('#sp-design-nav').isVisible(), false);
      assert.equal(await banner.evaluate(el => getComputedStyle(el).bottom),'0px');
      assert.equal(await banner.isVisible(),true);
      const entryHtml = require('./helpers-dashboard-home-render').renderHome('Ana');
      await page.setContent('<div class="view-container">' + entryHtml + '</div>');
      await page.addStyleTag({content:css});
      await page.addStyleTag({content:responsiveCss});
      const entryPadding = await page.locator('.sp-home-hero').evaluate(el => ({
        hero: getComputedStyle(el).paddingTop,
        container: getComputedStyle(el.parentElement).paddingTop,
      }));
      assert.deepEqual(entryPadding, { hero:'4px', container:'0px' });
      assert.equal(await page.locator('.sp-home-hero').count(), 1);
      const sections = page.locator('.sp-home-section');
      assert.equal(await sections.count(), 3);
      const boxes = await sections.evaluateAll(els => els.map(el => {
        const r = el.getBoundingClientRect();
        return {x:r.x, y:r.y, width:r.width, height:r.height};
      }));
      assert.ok(boxes.every(b => b.width > 70 && b.height >= 60), 'seções legíveis');
      assert.ok(boxes[0].x < boxes[1].x && boxes[0].y === boxes[1].y, 'duas colunas');
      if (width >= 560 && height <= 500 && width > height) {
        assert.ok(boxes[2].x > boxes[1].x && boxes[2].y === boxes[0].y, 'presença ao lado dos demais cartões em paisagem');
        assert.ok(boxes.every(b => b.y + b.height <= height - footer.height), 'os três cartões cabem acima do menu');
      } else {
        assert.ok(boxes[2].y > boxes[0].y && boxes[2].width > boxes[0].width, 'presença em largura total');
      }
      assert.equal(await page.locator('.sp-home-hero .hamburger-btn, .sp-home-hero #header-notif-bell').count(), 0);
      const invite = page.getByRole('link', {name:'Convidar', exact:true});
      assert.equal(await invite.getAttribute('href'), '#invite');
      const contact = page.getByRole('button', {name:'Fale com o desenvolvedor', exact:true});
      const qr = page.getByRole('button', {name:'Ler QR Code', exact:true});
      const support = page.getByRole('link', {name:'Apoie', exact:true});
      const actions = [contact, support, invite, qr];
      const boxesByAction = await Promise.all(actions.map(action => action.boundingBox()));
      const presenceBox = await sections.nth(2).boundingBox();
      const qrBox = boxesByAction[3];
      assert.ok(Math.abs(qrBox.x + qrBox.width - presenceBox.x - presenceBox.width) <= 1);
      assert.ok(boxesByAction.every(box => box.y >= presenceBox.y + presenceBox.height &&
        box.x >= 0 && box.width >= 44 && box.height >= 44 && box.x + box.width <= width));
      for (let i = 1; i < boxesByAction.length; i++) {
        const previous = boxesByAction[i - 1];
        const current = boxesByAction[i];
        assert.ok(previous.x + previous.width <= current.x && previous.y === current.y);
      }
      for (const action of actions) {
        assert.ok(await action.locator(':scope > span').isVisible());
        assert.ok(await action.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      }
      await page.evaluate(() => {
        window.shortcutCalls = [];
        window._openDevWhatsApp = () => window.shortcutCalls.push('contact');
        window._openScanQR = () => window.shortcutCalls.push('qr');
      });
      await contact.focus();
      await page.keyboard.press('Enter');
      for (const action of [support, invite, qr]) {
        await page.keyboard.press('Tab');
        assert.ok(await action.evaluate(el => el === document.activeElement));
      }
      await page.keyboard.press('Space');
      assert.deepEqual(await page.evaluate(() => window.shortcutCalls), ['contact', 'qr']);
      assert.equal(await page.getByRole('link', {name:'Apoie', exact:true}).getAttribute('href'), '#support');

      const casualAction = page.getByRole('button',{name:'Partida casual',exact:true});
      const tournamentAction = page.getByRole('link',{name:'Torneios',exact:true});
      const presenceAction = page.getByRole('link',{name:'Presença',exact:true});
      await page.evaluate(() => {
        window.cardActions=[];
        window._openCasualMatch=()=>window.cardActions.push('casual');
        window._marcarFamiliaridade=value=>window.cardActions.push(value);
      });
      const corners = await sections.evaluateAll(cards=>cards.map(card=>{
        const rect=card.getBoundingClientRect();
        const x=rect.right-16, y=rect.bottom-16;
        return {x,y,hit:document.elementFromPoint(x,y)===card.querySelector('.sp-home-card-action')};
      }));
      assert.ok(corners.every(corner=>corner.hit));
      await page.mouse.click(corners[0].x,corners[0].y);
      await casualAction.press('Enter');
      await casualAction.press('Space');
      await page.mouse.click(corners[1].x,corners[1].y);
      assert.equal(await tournamentAction.getAttribute('href'),'#meus-torneios');
      assert.equal(await page.evaluate(()=>location.hash),'#meus-torneios');
      await presenceAction.press('Enter');
      assert.equal(await page.evaluate(()=>location.hash),'#presence');
      assert.deepEqual(await page.evaluate(()=>window.cardActions),['casual','casual','casual','presenca']);
      await page.close();
    }
    const narrowPage = await browser.newPage({viewport:{width:280,height:800}});
    await narrowPage.setContent(require('./helpers-dashboard-home-render').renderHome('Ana'));
    await narrowPage.addStyleTag({content:css});
    await narrowPage.addStyleTag({content:responsiveCss});
    const narrowActions = narrowPage.locator('.sp-home-shortcuts .sp-ds-text-action');
    const narrowBoxes = await Promise.all((await narrowActions.all()).map(action => action.boundingBox()));
    assert.equal(narrowBoxes.length, 4);
    assert.equal(narrowBoxes[0].y, narrowBoxes[1].y);
    assert.equal(narrowBoxes[2].y, narrowBoxes[3].y);
    assert.ok(narrowBoxes[2].y >= narrowBoxes[0].y + narrowBoxes[0].height);
    const narrowPresence = await narrowPage.locator('.sp-home-wide').boundingBox();
    assert.ok(Math.abs(narrowBoxes[3].x + narrowBoxes[3].width - narrowPresence.x - narrowPresence.width) <= 1);
    await narrowPage.locator('.sp-home-wide .sp-home-card-action').focus();
    for (const action of await narrowActions.all()) {
      await narrowPage.keyboard.press('Tab');
      assert.ok(await action.evaluate(el => el === document.activeElement));
    }
    await narrowPage.close();

    for (const width of [320,390,430,768,1440]) {
      const page = await browser.newPage({viewport:{width,height:780}});
      await checkPodium(page);
      await page.emulateMedia({forcedColors:'active'});
      const firstSection = page.locator('.sp-home-section').first();
      await firstSection.getByRole('button').focus();
      assert.equal(await firstSection.evaluate(el => getComputedStyle(el).outlineStyle),'solid');
      await page.close();
    }
    const fees = await browser.newPage();
    await fees.addScriptTag({path:require.resolve('../js/views/tournament-billing.js')});
    await fees.evaluate(async () => {
      window._callCF = async () => ({data:{financeAdmin:true, legacy:true}});
      window._openTournamentFeePixQueue = () => { window.pixQueueOpened = true; };
      await window._openTournamentFeeModal('fixture');
    });
    const pix = fees.getByRole('button', {name:'Conferir Pix de torneios', exact:true});
    await pix.click();
    assert.equal(await fees.evaluate(() => window.pixQueueOpened), true);
    await fees.evaluate(async () => {
      window._callCF = async () => ({data:{financeAdmin:false, legacy:true}});
      await window._openTournamentFeeModal('fixture');
    });
    assert.equal(await pix.count(), 0);
    assert.match(fs.readFileSync(require.resolve('../js/views/tournaments.js'), 'utf8'),
      /t\.billingContract && !t\.isSandbox[^\n]*window\._openTournamentFeeModal/);
    await fees.close();
    console.log('✓ design system: navegação, sessão e superfícies em desktop e mobile');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
