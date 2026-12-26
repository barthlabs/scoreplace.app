'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
process.chdir(path.resolve(__dirname, '..'));
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SP_CHROMIUM_EXECUTABLE || undefined });
  try {
    const css = ['css/style.css', 'css/components.css'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
    const view = fs.readFileSync('js/views/venues.js', 'utf8').replace(
      '  window.renderVenues = function(container, deepLinkPlaceId) {',
      '  window.__testVenue = { state: state, render: renderResults };\n  window.renderVenues = function(container, deepLinkPlaceId) {'
    );
    for (const theme of ['dark', 'light']) for (const width of [320, 390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      try {
        await page.setContent('<html data-theme="' + theme + '"><style>' + css + '</style><body style="background:var(--bg-dark);color:var(--text-bright)"><div id="venues-results"></div></body></html>');
        await page.evaluate(() => { window.AppStore = {}; window._venueLogoSrc = () => ''; });
        await page.addScriptTag({ content: view });
        await page.evaluate(() => {
          const v = window.__testVenue;
          v.state.results = [{ _id: 'a', name: 'Clube' }];
          v.state.googleResults = [{ name: 'Outro clube' }];
          v.render();
        });
        const summary = page.locator('#venues-google-disclosure > summary');
        const contrast = await summary.evaluate(el => {
          const lum = color => {
            const values = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => {
              v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
            });
            return .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
          };
          const a = lum(getComputedStyle(el).color), b = lum(getComputedStyle(document.body).backgroundColor);
          return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        });
        assert(contrast >= 4.5, 'Contraste insuficiente: ' + contrast);
        await summary.focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('#venues-google-disclosure').evaluate(d => d.open), true);
        await page.evaluate(() => window.__testVenue.render());
        assert.equal(await summary.evaluate(s => s === document.activeElement), true);
        await page.keyboard.press('Space');
        assert.equal(await page.locator('#venues-google-disclosure').evaluate(d => d.open), false);
        const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
        assert(scroll <= width, JSON.stringify({ theme, width, scroll }));
        console.log(JSON.stringify({ theme, width, scroll, contrast }));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
