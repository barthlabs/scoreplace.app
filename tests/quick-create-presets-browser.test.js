'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] || path.resolve(__dirname, '..');
const { chromium, webkit } = require(path.join(root, 'node_modules/playwright'));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const store = read('js/store.js');
const main = read('js/main.js');
const backHeader = store.slice(store.indexOf('window._spMarcarVolta ='), store.indexOf('// Zera TODA barra de busca'));
const quickCreate = main.slice(main.indexOf('window._openQuickCreate ='), main.indexOf('// Inicializa estrutura base da UI'));

(async () => {
  const browser = await (process.env.SP_BROWSER === 'webkit' ? webkit : chromium).launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await page.route('https://quick-create.test/', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html class="sp-native sp-ios"><meta name="viewport" content="width=device-width,initial-scale=1"><body><header class="topbar">ScorePlace.app</header><main class="main-content"><div id="view-container"></div></main></body></html>'
    }));
    page.setDefaultTimeout(8000);
    await page.goto('https://quick-create.test/');
    await page.evaluate(() => { window._translations = {}; });
    for (const sheet of ['style', 'layout', 'components', 'responsive']) {
      await page.addStyleTag({ content: read('css/' + sheet + '.css') });
    }
    await page.addScriptTag({ content: read('js/i18n-pt.js') });
    await page.addScriptTag({ content: read('js/i18n-en.js') });
    const missingKeys = await page.evaluate(() => {
      const pt = Object.keys(window._translations.pt).filter(key => key.startsWith('quickCreate.'));
      return pt.filter(key => !window._translations.en[key]);
    });
    assert.deepEqual(missingKeys, []);
    await page.addScriptTag({ content: backHeader + quickCreate });
    await page.evaluate(() => {
      window._t = (key) => window._translations.pt[key] || key;
      window._safeHtml = (value) => value;
      window.AppStore = { currentUser: { uid: 'fixture-a' } };
      window.SPORT_LIST = ['Beach Tennis', 'Padel'];
      const templates = Array.from({ length: 18 }, (_, n) => ({
        _id: 'template-' + n,
        name: 'Modelo ' + n,
        maxParticipants: n + 8
      }));
      templates.splice(2, 0, { name: 'Modelo legado', createdAt: '2026-01-02T12:00:00.000Z' });
      window.templates = templates;
      window._getTemplates = () => templates;
      window._prefillFromTemplate = (template) => { window.appliedTemplate = template._id; };
      window._builtinTournamentPreset = (preset) => {
        window.appliedPreset = preset;
        return null;
      };
      window._navigateToCreateTournament = () => { window.formOpened = true; };
      window._garanteModal = () => {
        if (document.getElementById('form-create-tournament')) return;
        document.body.insertAdjacentHTML('beforeend', '<form id="form-create-tournament"><input id="tourn-venue"><select id="select-sport"><option>Beach Tennis</option><option>Padel</option></select></form>');
      };
      window._reflowChrome = () => {
        const brand = document.querySelector('.topbar');
        const header = document.querySelector('#view-container .sticky-back-header');
        const height = Math.ceil(brand.getBoundingClientRect().height);
        document.querySelector('.main-content').style.paddingTop = height + 'px';
        if (header) {
          header.style.top = height + 'px';
          header.nextElementSibling.style.marginTop = header.getBoundingClientRect().height + 'px';
        }
      };
      const container = document.getElementById('view-container');
      function render() {
        if (location.hash === '#escolher-preset') {
          window.renderQuickCreatePage(container);
        } else {
          container.innerHTML = window._renderBackHeader({
            rightHtml: '<button id="open-fixture">Abrir</button>'
          }) + '<div></div>';
          document.getElementById('open-fixture').onclick = () => window._openQuickCreate();
          window._reflowChrome();
        }
      }
      window.addEventListener('hashchange', render);
      document.addEventListener('click', (event) => {
        const control = event.target.closest('[data-back-nav]');
        if (control) location.hash = control.dataset.backHref;
      });
      location.hash = '#meus-torneios';
    });
    await page.locator('#open-fixture').click();
    const modal = page.locator('#view-container');
    await modal.getByText('Criar novo torneio', { exact: true }).waitFor();
    await modal.waitFor();
    assert.equal(await page.getByRole('button', { name: 'Voltar' }).count(), 1);
    const headerGeometry = () => page.evaluate(() => {
      const hit = (node) => {
        const r = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      };
      const brand = document.querySelector('.topbar');
      const header = document.querySelector('#view-container .sticky-back-header');
      return { brand: hit(brand), header: hit(header),
        gap: header.getBoundingClientRect().top - brand.getBoundingClientRect().bottom };
    });
    for (const scroll of [0, 450]) {
      await page.evaluate((offset) => window.scrollTo(0, offset), scroll);
      const box = await headerGeometry();
      assert.ok(box.brand && box.header && box.gap >= 0 && box.gap <= 2, JSON.stringify(box));
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    const initial = modal.locator('#qc-preset-buttons');
    const custom = initial.getByRole('button', { name: 'Personalizado', exact: true });
    assert.equal((await initial.locator(':scope > :last-child').innerText()).trim(), 'Personalizado');
    await initial.getByRole('button', { name: 'Ocultar Super 8', exact: true }).click();
    assert.equal(await initial.getByRole('button', { name: 'Ocultar Super 8', exact: true }).count(), 0);
    const reveal = modal.getByText('Presets ocultos', { exact: false });
    await reveal.click();
    await modal.getByRole('button', { name: 'Mostrar Super 8', exact: true }).click();
    assert.equal(await initial.getByRole('button', { name: 'Ocultar Super 8', exact: true }).count(), 1);
    await initial.getByRole('button', { name: 'Ocultar Modelo 0', exact: true }).click();
    await initial.getByRole('button', { name: 'Ocultar Modelo legado', exact: true }).click();
    await modal.getByRole('button', { name: 'Voltar' }).click();
    await page.locator('#open-fixture').waitFor();
    await page.locator('#open-fixture').click();
    assert.equal(await initial.getByRole('button', { name: 'Ocultar Modelo 0', exact: true }).count(), 0);
    assert.equal(await initial.getByRole('button', { name: 'Ocultar Modelo legado', exact: true }).count(), 0);
    await page.evaluate(() => { window.templates.reverse(); });
    await initial.getByRole('button', { name: 'Modelo 1 9 participantes', exact: true }).click();
    assert.equal(await page.evaluate(() => window.appliedTemplate), 'template-1');
    await page.evaluate(() => {
      AppStore.currentUser = { uid: 'fixture-b' };
      window.renderQuickCreatePage(document.getElementById('view-container'));
    });
    assert.equal(await initial.getByRole('button', { name: 'Ocultar Modelo 0', exact: true }).count(), 1);
    await modal.getByText('Modalidade', { exact: true }).click();
    await modal.getByRole('combobox').selectOption('Padel');
    await custom.click();
    assert.deepEqual(await page.evaluate(() => ({
      opened: !!window.formOpened, preset: window.appliedPreset || null, sport: document.querySelector('#select-sport').value
    })), { opened: true, preset: null, sport: 'Padel' });

    await page.evaluate(() => { location.hash = '#venues/fixture'; });
    await page.locator('#open-fixture').waitFor();
    await page.evaluate(() => {
      sessionStorage.setItem('_venuePrefill', JSON.stringify({ venueName:'Local de exemplo', placeId:'fixture' }));
      window._openQuickCreate();
    });
    await modal.getByText('Criar novo torneio', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Voltar' }).click();
    await page.waitForURL('**/#venues/fixture');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('_venuePrefill')), null);
    await page.locator('#open-fixture').click();
    await custom.click();
    assert.equal(await page.locator('#tourn-venue').inputValue(), '');
    await page.evaluate(() => {
      window._spMarcarVolta({ para:'#tournaments/abc', aplicaEm:'#escolher-preset', exact:true });
      location.hash = '#tournaments/abcdef';
    });
    assert.equal(await page.evaluate(() => window._spLerVolta()), null);
    console.log('✓ Cabeçalho, presets ocultos por conta, restauração e criação personalizada');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
