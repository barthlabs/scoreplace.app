'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {chromium} = require('playwright');

const view = {window: {}};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/views/landing.js'), 'utf8'), view);
const container = {};
view.window.renderLanding(container);
const markup = container.innerHTML;
const snapshot = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const thumbnails = input => input.match(/<img src="https:\/\/img\.youtube\.com\/vi\/[^"]+\/maxresdefault\.jpg"[^>]*>/g);
assert.equal(thumbnails(markup).length, 6);
assert.deepEqual(thumbnails(snapshot), thumbnails(markup), 'o snapshot mantém o mesmo fallback da view');

const section = markup.match(/<section class="landing-tutorials"[\s\S]+?<\/section>/)[0];
const css = markup.match(/<style>[\s\S]+?<\/style>/)[0];
const fixture = css + section.replaceAll('loading="lazy"', 'loading="eager"');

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
    await page.setContent(fixture, {waitUntil: 'load', timeout: 10000});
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
      await page.locator('.landing-vid-card').first().click();
      assert.equal(await page.locator('.landing-vid-wrap iframe').count(), 1);
      assert.match(await page.locator('.landing-vid-wrap iframe').getAttribute('src'), /^https:\/\/www\.youtube\.com\/embed\//);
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
    console.log('✓ Tutoriais da landing: imagens, fallback único, falha dupla, clique e snapshot.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
