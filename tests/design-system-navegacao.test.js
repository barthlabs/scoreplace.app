'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/components.css'), 'utf8');
const dashboard = fs.readFileSync(require.resolve('../js/views/dashboard.js'), 'utf8');
assert.ok(dashboard.includes("!venuePhotoBg && !_isMoveerFinalsCard ? ' sp-ds-tournament-zone' : ''"),
  'A identidade MOVEER e as capas personalizadas preservam sua superfície');
const responsive = fs.readFileSync(require.resolve('../css/responsive.css'), 'utf8');
const router = fs.readFileSync(require.resolve('../js/router.js'), 'utf8');
const nav = html.match(/<nav id="sp-design-nav"[\s\S]*?<\/nav>/)[0];
const sync = router.slice(0, router.indexOf('function initRouter()'));
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({viewport:{width,height:800}});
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
      const entrySource = dashboard.slice(dashboard.indexOf('container.innerHTML = \x60') + 'container.innerHTML = '.length, dashboard.indexOf('\x60;', dashboard.indexOf('container.innerHTML = \x60')) + 1);
      const entryHtml = new Function('window', 'return ' + entrySource + ';')({AppStore:{currentUser:{displayName:'Ana'}}});
      await page.setContent(entryHtml);
      await page.addStyleTag({content:css});
      const sections = page.locator('.sp-dashboard-section');
      assert.equal(await sections.count(), 3);
      assert.equal(await page.locator('.sp-dashboard-section button, .sp-dashboard-section a').count(), 4);
      assert.equal(await sections.first().getAttribute('role'), null);
      const boxes = await sections.evaluateAll(els => els.map(el => {
        const r = el.getBoundingClientRect();
        return {x:r.x, y:r.y, width:r.width, height:r.height};
      }));
      assert.ok(boxes.every(b => b.width > 150 && b.height > 80), 'seções têm área para conteúdo ' + JSON.stringify(boxes));
      assert.ok(boxes[1].x > boxes[0].x && boxes[1].y === boxes[0].y, 'partida casual à esquerda e torneios à direita');
      assert.ok(boxes[2].y > boxes[0].y, 'presença abaixo');
      await page.close();
    }
    console.log('✓ design system: navegação, sessão e superfícies em desktop e mobile');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
