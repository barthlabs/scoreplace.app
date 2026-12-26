'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {chromium} = require('playwright');

const landingSource = fs.readFileSync(require.resolve('../js/views/landing.js'), 'utf8');
const i18nSource = fs.readFileSync(require.resolve('../js/i18n.js'), 'utf8');
const snapshot = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const components = fs.readFileSync(require.resolve('../css/components.css'), 'utf8');
const tokens = components.match(/\/\* SCOREPLACE TOKENS BEGIN \*\/[\s\S]+?\/\* SCOREPLACE TOKENS END \*\//)[0];

function render(lang) {
  const view = {window: {_lang: lang, _initialLang: lang}, localStorage: {getItem: () => null}};
  view.window._safeHtml = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#039;');
  vm.runInNewContext(i18nSource, view);
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/i18n-' + lang + '.js'), 'utf8'), view);
  vm.runInNewContext(landingSource, view);
  const container = {};
  view.window.renderLanding(container);
  return container.innerHTML;
}

const markup = render('pt');
const thumbnails = input => input.match(/<img src="https:\/\/img\.youtube\.com\/vi\/[^"]+\/maxresdefault\.jpg"[^>]*>/g);
const buttons = input => input.match(/<button type="button" class="landing-vid-btn"[^>]*>/g);
assert.equal(thumbnails(markup).length, 6);
assert.deepEqual(thumbnails(snapshot), thumbnails(markup), 'o snapshot mantém o mesmo fallback da view');
assert.equal(buttons(markup).length, 6);
assert.deepEqual(buttons(snapshot), buttons(markup), 'o snapshot mantém os botões acessíveis da view');

const section = input => input.match(/<section class="landing-tutorials"[\s\S]+?<\/section>/)[0];
const css = markup.match(/<style>[\s\S]+?<\/style>/)[0];
const fixture = input => '<style>' + tokens + '</style>' + css + '<button id="before">Antes</button>' +
  section(input).replaceAll('loading="lazy"', 'loading="eager"') + '<button id="after">Depois</button>';

async function verifyKeyboard(page) {
  const controls = page.locator('.landing-vid-btn');
  const cards = page.locator('.landing-vid-card');
  await page.locator('#before').focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    assert.ok(await controls.nth(i).evaluate(el => el.matches(':focus-visible')));
    assert.match(await controls.nth(i).getAttribute('aria-label'), new RegExp('^Reproduzir tutorial ' + (i+1) + ' de 6$'));
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    const ring = await controls.last().evaluate(el => {
      const style = getComputedStyle(el);
      return {outline:style.outlineColor, width:style.outlineWidth, inner:style.boxShadow};
    });
    assert.deepEqual(ring, {outline:'rgb(243, 251, 253)', width:'2px', inner:'rgb(7, 59, 91) 0px 0px 0px 5px inset'});
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'after');

  for (const [index, key] of [[0, 'Enter'], [1, 'Space'], [2, null]]) {
    const button = cards.nth(index).locator('button');
    if (key) { await button.focus(); await page.keyboard.press(key); }
    else await button.click();
    const frame = cards.nth(index).locator('iframe');
    assert.equal(await button.count(), 0);
    assert.equal(await frame.count(), 1);
    assert.match(await frame.getAttribute('src'), /^https:\/\/www\.youtube\.com\/embed\//);
    assert.equal(await frame.getAttribute('title'), 'Reproduzir tutorial ' + (index+1) + ' de 6');
    assert.ok(await frame.evaluate(el => el.ownerDocument.activeElement === el));
  }
}

async function verify(browser, scenario) {
  const page = await browser.newPage({viewport: {width: 390, height: 850}});
  try {
    const requests = new Map();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://img.youtube.com') return route.abort();
      requests.set(url.pathname, (requests.get(url.pathname) || 0) + 1);
      const primary = url.pathname.endsWith('/maxresdefault.jpg');
      const success = scenario === 'primary' || (scenario === 'fallback' && !primary);
      return success ? route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
      }) : route.abort();
    });
    if (scenario === 'prerender') await page.evaluate(() => { window._prerendering = true; });
    await page.setContent(fixture(scenario === 'double-failure' ? snapshot : markup), {waitUntil: 'load', timeout: 10000});
    const images = page.locator('.landing-vid-wrap img');
    assert.equal(await images.count(), 6);
    const state = await images.evaluateAll(all => all.map(image => ({
      hidden: image.hidden,
      loaded: image.naturalWidth > 0,
      fallback: image.dataset.thumbnailFallback === '1',
      src: image.getAttribute('src'),
    })));
    const usesFallback = scenario === 'fallback' || scenario === 'double-failure';
    assert.equal(requests.size, usesFallback ? 12 : 6);
    assert.ok([...requests.values()].every(count => count === 1), 'uma tentativa por URL');
    for (const image of state) {
      assert.equal(image.hidden, scenario === 'double-failure');
      assert.equal(image.loaded, scenario !== 'double-failure' && scenario !== 'prerender');
      assert.equal(image.fallback, usesFallback);
      assert.ok(image.src.endsWith(usesFallback ? '/hqdefault.jpg' : '/maxresdefault.jpg'));
    }
    if (scenario === 'double-failure') {
      assert.equal(await page.locator('.landing-vid-wrap img:visible').count(), 0);
      await verifyKeyboard(page);
      assert.ok([...requests.values()].every(count => count === 1));
    }
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const scenario of ['primary', 'fallback', 'double-failure', 'prerender']) await verify(browser, scenario);
    const en = await browser.newPage();
    try {
      await en.route('**/*', route => route.abort());
      await en.setContent(fixture(render('en')));
      const button = en.getByRole('button', {name:'Play tutorial 6 of 6'});
      assert.equal(await button.getAttribute('lang'), 'en');
    } finally { await en.close(); }
    console.log('✓ Tutoriais: fallback único, snapshot, Tab, foco, Enter, Espaço, clique e nome PT/EN.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
