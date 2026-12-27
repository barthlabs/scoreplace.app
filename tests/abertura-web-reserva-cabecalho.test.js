'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');

const origin = 'https://scoreplace.test';
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const layoutCss = fs.readFileSync(path.join(root, 'css/layout.css'), 'utf8');
const fallbackRule = layoutCss.match(/\.main-content\s*\{\s*padding-top:\s*(\d+)px;\s*\}/);
assert.ok(fallbackRule, 'a altura inicial precisa corresponder à reserva de layout');
const fallbackPx = Number(fallbackRule[1]);

const store = fs.readFileSync(path.join(root, 'js/store.js'), 'utf8');
const start = store.indexOf('window._reflowChrome = function');
const end = store.indexOf('\nwindow.', start);
assert.ok(start >= 0 && end > start, 'define a rotina de posicionamento no store');
const reflowChrome = store.slice(start, end);

async function readLayout(page) {
  return page.evaluate(() => {
    const header = document.querySelector('.topbar');
    const content = document.querySelector('.main-content');
    const view = document.getElementById('view-container');
    return {
      native: document.documentElement.classList.contains('sp-native'),
      browserMode: matchMedia('(display-mode: browser)').matches,
      headerHeight: Math.ceil(header.getBoundingClientRect().height),
      paddingTop: parseFloat(getComputedStyle(content).paddingTop),
      viewTop: view.getBoundingClientRect().top,
      bootRan: typeof window._reflowChrome === 'function'
    };
  });
}

async function verify(browser, width, native = false) {
  const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
  try {
    if (native) {
      await page.addInitScript(() => { window.Capacitor = { getPlatform: () => 'ios' }; });
    }
    await page.route('**/*', route => {
      const address = new URL(route.request().url());
      if (address.origin !== origin) return route.abort();
      if (address.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (/^\/css\/[\w-]+\.css$/.test(address.pathname)) {
        return route.fulfill({
          contentType: 'text/css',
          body: fs.readFileSync(path.join(root, address.pathname.slice(1)), 'utf8')
        });
      }
      return route.abort();
    });
    await page.goto(origin);
    const before = await readLayout(page);
    assert.equal(before.native, native);
    assert.equal(before.browserMode, true);
    assert.equal(before.bootRan, false);

    if (native || width > 767) {
      assert.equal(before.paddingTop, 0, 'a reserva móvel é exclusiva da web estreita');
      return;
    }

    assert.equal(before.paddingTop, fallbackPx, 'deve reservar o piso antes do boot');
    assert.equal(before.viewTop, before.paddingTop);

    if (width === 390) {
      const gate = await page.evaluate(() => {
        const media = Array.from(document.querySelectorAll('style'), el => Array.from(el.sheet?.cssRules || []))
          .flat().find(rule => rule.conditionText?.includes('(display-mode: browser)') &&
            Array.from(rule.cssRules || []).some(child => child.selectorText?.includes('.main-content')));
        if (!media) throw new Error('regra de reserva da web móvel ausente');
        const active = matchMedia(media.conditionText).matches;
        // Troca a condição da regra para isolar o efeito da mídia no navegador.
        media.media.mediaText = media.conditionText.replace('(display-mode: browser)', '(display-mode: standalone)');
        const installedExcluded = !matchMedia(media.conditionText).matches;
        const inactivePadding = getComputedStyle(document.querySelector('.main-content')).paddingTop;
        media.media.mediaText = media.conditionText.replace('(display-mode: standalone)', '(display-mode: browser)');
        return { active, installedExcluded, inactivePadding };
      });
      assert.deepEqual(gate, { active: true, installedExcluded: true, inactivePadding: '0px' });
    }
    const expectedAfterBoot = before.headerHeight + 16;
    await page.addScriptTag({ content: reflowChrome });
    await page.evaluate(() => window._reflowChrome());
    const after = await readLayout(page);
    assert.equal(after.paddingTop, expectedAfterBoot, 'preserva a medida dinâmica do cabeçalho');
    const remainingShift = after.viewTop - before.viewTop;
    assert.ok(remainingShift >= 0 && remainingShift <= 10, width + 'px: ajuste residual ' + remainingShift);
    if (width <= 390) assert.equal(remainingShift, 0);
    console.log(width + 'px: reserva ' + before.paddingTop + 'px, ajuste ' + remainingShift + 'px');
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 280, 320, 430, 767, 768, 1440]) await verify(browser, width);
    await verify(browser, 390, true);
    console.log('✓ abertura web: reserva inicial em cinco larguras, isolamento e precedência dinâmica');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
