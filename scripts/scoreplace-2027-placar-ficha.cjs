'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const root = path.resolve(__dirname, '..');
function luminance(rgb) {
  const values = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => {
    v /= 255;
    return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4);
  });
  return .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of ['dark', 'light']) for (const width of [320, 390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent('<!doctype html><html data-theme="' + theme + '"><body><main id="fixture"></main></body></html>');
      for (const file of ['css/style.css', 'css/components.css'])
        await page.addStyleTag({ path: path.join(root, file) });
      for (const file of ['js/domain/notification-score.js', 'js/views/tournaments-sharing.js'])
        await page.addScriptTag({ path: path.join(root, file) });
      await page.evaluate(() => {
        window._spCor = value => value;
        document.querySelector('#fixture').innerHTML = window._buildFaseBMatchCardHtml({
          p1: 'Nome de jogador muito comprido / Segunda pessoa com nome comprido',
          p2: 'Outra pessoa / Quarta pessoa', winner: 'Outra pessoa',
          sets: [{ gamesP1: 0, gamesP2: 6 }, { gamesP1: 8, gamesP2: 10, superTiebreak: true }]
        }, 'fixture');
      });
      const state = await page.evaluate(() => {
        const board = document.querySelector('.sp-notif-score');
        const name = board.querySelector('.sp-notif-team');
        const number = board.querySelector('.sp-notif-set');
        return { width: document.documentElement.scrollWidth, viewport: innerWidth,
          lines: name.querySelectorAll('.sp-notif-player').length,
          background: getComputedStyle(board).backgroundColor,
          color: getComputedStyle(name).color, scoreColor: getComputedStyle(number).color,
          scoreSize: parseFloat(getComputedStyle(number).fontSize),
          nameSize: parseFloat(getComputedStyle(name).fontSize) };
      });
      assert(state.width <= state.viewport);
      assert.equal(state.lines, 2);
      assert(state.scoreSize > state.nameSize);
      const bg = luminance(state.background);
      for (const color of [state.color, state.scoreColor]) {
        const fg = luminance(color);
        assert((Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05) >= 4.5, JSON.stringify(state));
      }
      await page.close();
    }
    console.log('Placar da ficha: 6 cenários, contraste e largura verificados');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
