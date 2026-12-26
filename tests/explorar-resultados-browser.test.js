'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const origin = 'https://explorar.teste';
const html = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><body><main id="view-container"></main></body></html>';

function layoutHtml(theme) {
  const index = read('index.html');
  const sheets = [...index.matchAll(/<link rel="stylesheet" href="(css\/[^"?]+)[^"]*">/g)];
  const styles = sheets.map(match => read(match[1])).join('\n');
  const start = index.indexOf('<div id="app" class="app-container"');
  const end = index.indexOf('<!-- prerender:start -->', start);
  assert.ok(start > 0 && end > start);
  return '<!doctype html><html lang="pt-BR" data-theme="' + theme + '"><meta charset="utf-8"><style>' + styles +
    '</style><body>' + index.slice(start, end) + '</div></main></div></body></html>';
}

async function openExplore(browser, deferDirectory, { width = 390, theme = null } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
  const body = theme ? layoutHtml(theme) : html;
  await page.route('**/*', route => {
    if (route.request().url() === origin + '/') return route.fulfill({ contentType: 'text/html', body });
    return route.abort();
  });
  await page.goto(origin + '/#explore');
  for (const file of ['js/i18n.js', 'js/i18n-pt.js', 'js/store.js', 'js/views/explore.js']) {
    await page.addScriptTag({ content: read(file) });
  }
  await page.evaluate(defer => {
    const community = [
      { uid: 'z', displayName: 'Zilda Albuquerque', city: 'Porto Claro', gender: 'fem', skillBySport: { BeachTennis: 'POWER' } },
      { uid: 'a', displayName: 'André Costa', city: 'Porto Claro', gender: 'masc', skillBySport: { BeachTennis: 'LIGHT' } },
      { uid: 'l', displayName: 'Luna Albuquerque', city: 'Porto Claro', acceptFriendRequests: false },
    ];
    window.AppStore.currentUser = { uid: 'eu', friends: ['amigo'], friendRequestsReceived: ['convite'] };
    window.pendingDirectory = [];
    window.FirestoreDB = {
      carregarPerfilPublico: async uid => uid === 'amigo'
        ? { uid, displayName: 'João Prado', city: 'Praia Clara' }
        : { uid, displayName: 'Bia Convite', city: 'Praia Clara' },
      listLegacyFriendships: async () => [],
      listInvitableUsers: () => defer
        ? new Promise(resolve => window.pendingDirectory.push(resolve))
        : Promise.resolve(community.map(user => ({ ...user }))),
    };
    window.renderExplore(document.querySelector('#view-container'));
  }, deferDirectory);
  await page.locator('#explore-friends [data-person-card]').waitFor();
  return page;
}

async function layoutCases(browser) {
  for (const theme of ['dark', 'light']) for (const width of [320, 390, 1440]) {
    const page = await openExplore(browser, false, { width, theme });
    try {
      await page.locator('.sp-explore-content').evaluate(container => {
        container.style.minHeight = '1750px';
        window._fitInscritosBarToViewport();
        window._reflowChrome();
      });
      const measure = () => page.evaluate(() => {
        const bar = document.getElementById('fbwrap-explorePeople');
        const header = document.querySelector('.sp-explore-back-header');
        const action = bar.querySelector('button');
        const rect = bar.getBoundingClientRect();
        const target = action.getBoundingClientRect();
        return {
          left: rect.left, right: rect.right, gap: rect.top - header.getBoundingClientRect().bottom,
          sticky: getComputedStyle(bar).position,
          hit: action.contains(document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2)),
        };
      });
      const states = [await measure()];
      const menuHeight = await page.evaluate(() => {
        const menu = document.getElementById('hamburger-dropdown');
        menu.style.minHeight = '64px';
        menu.classList.add('open');
        window._reflowChrome();
        return menu.getBoundingClientRect().height;
      });
      assert.ok(width <= 390 ? menuHeight >= 64 : menuHeight === 0);
      states.push(await measure());
      await page.evaluate(() => {
        document.getElementById('hamburger-dropdown').classList.remove('open');
        window.scrollTo(0, 400);
        for (let i = 0; i < 4; i++) window._reflowChrome();
      });
      assert.ok(await page.evaluate(() => scrollY) > 0);
      states.push(await measure());
      for (const state of states) {
        assert.ok(Math.abs(state.left) <= 1 && Math.abs(state.right - width) <= 1);
        assert.ok(Math.abs(state.gap) <= 2, JSON.stringify({ theme, width, ...state }));
        assert.equal(state.sticky, 'sticky');
        assert.equal(state.hit, true);
      }
    } finally {
      await page.close();
    }
  }
}

async function searchCases(browser) {
  const page = await openExplore(browser, false);
  try {
    const search = page.locator('#explore-search-input');
    const matches = page.locator('#explore-results [data-person-card]:visible');
    const names = () => matches.evaluateAll(cards => cards.map(card => card.getAttribute('data-pname')));
    for (const [query, name] of [['Albuquerque', 'zilda albuquerque'], ['Zilda Albuquerque', 'zilda albuquerque'], ['Andre Costa', 'andré costa']]) {
      await search.fill(query);
      await matches.filter({ hasText: name.split(' ')[1] }).first().waitFor({ timeout: 5000 });
      assert.deepEqual(await names(), [name]);
    }

    await search.fill('Porto Claro');
    await matches.nth(1).waitFor({ timeout: 5000 });
    assert.deepEqual(await names(), ['andré costa', 'zilda albuquerque']);
    const alpha = page.locator('#fbwrap-explorePeople button[onclick*="_fbSortPill"][onclick*="name"]');
    await alpha.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await names(), ['zilda albuquerque', 'andré costa']);

    await page.evaluate(() => window._fbAction('explorePeople', 'gender', 'Fem'));
    assert.deepEqual(await names(), ['zilda albuquerque']);
    await page.evaluate(() => window._fbAction('explorePeople', 'skill', 'LIGHT'));
    assert.deepEqual(await names(), []);
    await page.evaluate(() => {
      window._fbAction('explorePeople', 'gender', 'all');
      window._fbAction('explorePeople', 'skill', 'all');
    });
    await search.fill('Joao Prado');
    await page.locator('#explore-friends [data-person-card]:visible').waitFor({ timeout: 5000 });
    await search.fill('Praia Clara');
    await page.locator('#explore-friends [data-person-card]:visible').waitFor({ timeout: 5000 });
    const invitation = page.locator('#explore-pending [data-person-card]');
    assert.equal(await invitation.isVisible(), false);
    await search.fill('Bia Convite');
    await invitation.waitFor({ timeout: 5000 });
  } finally {
    await page.close();
  }
}

async function lateResponses(browser) {
  const page = await openExplore(browser, true);
  try {
    const search = page.locator('#explore-search-input');
    const results = page.locator('#explore-results');
    await search.fill('Albuquerque');
    await page.waitForFunction(() => window.pendingDirectory.length === 1);
    await search.fill('Costa');
    await page.waitForFunction(() => window.pendingDirectory.length === 2);
    await search.fill('Albuquerque');
    await page.waitForFunction(() => window.pendingDirectory.length === 3);
    await page.evaluate(() => {
      window.pendingDirectory[2]([{ uid: 'nova', displayName: 'Zilda Albuquerque' }]);
      window.pendingDirectory[0]([{ uid: 'antiga', displayName: 'Antiga Albuquerque' }]);
      window.pendingDirectory[1]([{ uid: 'outra', displayName: 'André Costa' }]);
    });
    await results.locator('[data-pname="zilda albuquerque"]:visible').waitFor({ timeout: 5000 });
    assert.deepEqual(await results.locator('[data-person-card]').evaluateAll(cards => cards.map(card => card.getAttribute('data-pname'))), ['zilda albuquerque']);
    await search.fill('');
    await results.waitFor({ state: 'hidden', timeout: 5000 });
    assert.equal(await results.locator('[data-person-card]').count(), 0);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await searchCases(browser);
    await lateResponses(browser);
    await layoutCases(browser);
    console.log('✓ Explorar: nome, cidade, ordenação, filtros, respostas atrasadas e barra junto ao topo e às bordas nos dois temas.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
