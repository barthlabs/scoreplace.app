'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const { renderScoreboard } = require('../js/domain/notification-score.js');

const css = ['paleta', 'style', 'components'].map(name =>
  fs.readFileSync(require.resolve('../css/' + name + '.css'), 'utf8')).join('\n');
const safe = value => String(value).replace(/[&<"]/g, character => ({ '&':'&amp;', '<':'&lt;', '"':'&quot;' })[character]);
const teams = {
  p1: 'Maria Júlia Albuquerque Guimarães / Ana Cecília Belmonte da Silveira',
  p2: 'Guilherme Augusto Toledo Sampaio / João Henrique dos Reis Fernandes',
};
const tiebreak = { p1:10, p2:8, superTiebreak:true };
const threeSets = [{p1:6,p2:2}, {p1:4,p2:6}, tiebreak];

function board(names, sets, label) {
  const score = renderScoreboard({ ...names, sets }, safe, () => 1, label);
  return '<article class="card sp-notification-card"><span aria-hidden="true">🏅</span>' +
    '<div class="sp-notification-content sp-notification-has-score"><div class="sp-notification-text">' + score +
    '</div></div></article>';
}

function rgb(value) {
  const channels = value.match(/[\d.]+/g).slice(0,3).map(Number);
  return value.startsWith('color(srgb ') ? channels.map(channel => channel * 255) : channels;
}

function luminance(color) {
  return rgb(color).map(channel => channel / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
}

async function measure(page) {
  return page.locator('.sp-notif-score').evaluateAll(boards => boards.map(board => {
    const box = board.getBoundingClientRect();
    const names = [...board.querySelectorAll('.sp-notif-player')];
    const digits = [...board.querySelectorAll('.sp-notif-set')];
    const offScreen = element => {
      const rect = element.getBoundingClientRect();
      return rect.left < box.left - 1 || rect.right > box.right + 1;
    };
    const splitWords = names.reduce((sum, name) => {
      return sum + [...name.firstChild.textContent.matchAll(/\S+/g)].filter(word => {
        const range = document.createRange();
        range.setStart(name.firstChild, word.index);
        range.setEnd(name.firstChild, word.index + word[0].length);
        return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size > 1;
      }).length;
    }, 0);
    return {
      stacked: getComputedStyle(board.querySelector('tbody tr')).display === 'grid',
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
      horizontalScroll: board.scrollWidth > board.clientWidth + 1,
      namesOutside: names.some(offScreen),
      splitWords,
      clippedDigits: digits.some(cell => cell.scrollWidth > cell.clientWidth + 1),
      names: names.length,
      background: getComputedStyle(board).backgroundColor,
      ink: [...names, ...digits, ...board.querySelectorAll('thead th')].map(el => getComputedStyle(el).color),
      fontSizes: [digits[0], names[0]].map(el => parseFloat(getComputedStyle(el).fontSize)),
    };
  }));
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of ['dark', 'light']) {
      const page = await browser.newPage({viewport:{width:320,height:850}});
      const label = theme === 'dark' ? 'Placar' : 'Scoreboard';
      try {
        await page.route('**/*', route => route.abort());
        await page.setContent('<!doctype html><html data-theme="' + theme + '"><meta charset="utf-8"><style>' + css +
          '</style><body><main style="max-width:700px;margin:auto;padding-inline:1rem">' +
          board(teams, [tiebreak], label) + board(teams, threeSets, label) +
          board(teams, [tiebreak, tiebreak, tiebreak, tiebreak, {label:'Set decisivo adicional'}], label) +
          board({ ...teams, p1: 'SobrenomeIninterruptoMuitoCompridoParaOPlacarDeNotificação / Bia' },
            [...threeSets.slice(0,2), { ...tiebreak, label:'Super desempate com rótulo muito longo' }], label) +
          board(teams, threeSets) + '</main></body></html>');
        for (const width of [320,390,480,560,640,1440]) for (const scale of [1.3,1.95]) {
          await page.setViewportSize({width,height:850});
          await page.evaluate(value => document.documentElement.style.setProperty('--ui-scale', value), scale);
          const rows = await measure(page);
          assert.equal(rows.length,5);
          const [one, three, five, long, defaultTable] = rows;
          const point = `${theme} ${width}px escala ${scale}`;
          assert.ok(rows.every(row => row.names === 4 && row.documentOverflow <= 1), point);
          assert.equal(defaultTable.stacked,false,point);
          assert.ok(rows.slice(0,4).every(row => !row.clippedDigits && !row.namesOutside), point);
          assert.ok([one,three,long].every(row => !row.horizontalScroll), point);
          assert.ok([one,three,five].every(row => row.splitWords === 0), point);
          if (width <= 390 && scale === 1.95) assert.ok(three.stacked && five.stacked,point);
          if (width === 1440 || (width >= 390 && scale === 1.3)) assert.equal(three.stacked,false,point);
          for (const row of [one,three,five,long]) {
            assert.ok(row.fontSizes[0] > row.fontSizes[1],point);
            const bg = luminance(row.background);
            for (const color of row.ink.map(luminance)) {
              assert.ok((Math.max(bg,color) + .05) / (Math.min(bg,color) + .05) >= 4.5,point);
            }
          }
          if ((width === 320 && scale === 1.95) || (width === 1440 && scale === 1.3)) {
            const region = page.getByRole('region', {name:label});
            const tree = await region.ariaSnapshot();
            assert.match(tree,/table:/);
            assert.match(tree,/rowheader .*vencedor/);
            assert.match(tree,/columnheader "Equipe"/);
            assert.match(tree,/columnheader "Set decisivo adicional"/);
            assert.match(tree,/cell "STB: 10"/);
            assert.match(tree,/cell "Set decisivo adicional: –"/);
            if (width === 320) {
              assert.equal(five.horizontalScroll,true,point);
              await region.focus();
              assert.ok(await region.evaluate(el => el.matches(':focus')));
              await page.keyboard.press('ArrowRight');
              await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
              await region.evaluate(el => { el.scrollLeft = 0; });
            }
          }
        }
      } finally {
        await page.close();
      }
    }
    console.log('✓ Placar de Notificações: reflow, rolagem por teclado, contraste e papéis acessíveis em 24 combinações.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
