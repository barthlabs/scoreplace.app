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
    await page.addScriptTag({ content: read('js/views/super-eight-core.js') });
    await page.addScriptTag({ content: read('js/views/format2.js') });
    await page.addScriptTag({ content: backHeader + quickCreate });
    await page.evaluate(() => {
      window._t = (key) => window._translations.pt[key] || key;
      window._safeHtml = (value) => value;
      window.AppStore = { currentUser: { uid: 'fixture-a' } };
      window.SPORT_LIST = ['Beach Tennis', 'Padel'];
      const templates = [
        { _id: 'camis', name: 'Camis', sport: 'Beach Tennis', maxParticipants: 144 },
        { _id: 'neon', name: 'Neon', sport: 'Padel', maxParticipants: 128 }
      ];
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
        if (['#escolher-preset', '#templates-torneio'].includes(location.hash)) {
          window.renderQuickCreatePage(container, location.hash === '#templates-torneio');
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
      const brand = document.querySelector('.topbar');
      const header = document.querySelector('.sticky-back-header');
      return header.getBoundingClientRect().top - brand.getBoundingClientRect().bottom;
    });
    assert.ok(Math.abs(await headerGeometry()) <= 1);
    assert.equal(await modal.getByText('Camis', { exact: true }).count(), 0);
    assert.equal(await modal.locator('#qc-preset-buttons button').last().innerText(), 'Personalizado');
    await modal.getByRole('button', { name: 'Ajustar Eliminatória 32' }).click();
    await modal.locator('#qc-groupSize').fill('8');
    await modal.locator('#qc-cut').fill('4');
    assert.match(await modal.locator('#qc-preview').innerText(), /Grupos de 8.*Avançam 4.*8 duplas/);
    await modal.locator('#qc-cut').fill('3');
    assert.equal(await modal.getByRole('button', { name: 'Salvar preset' }).isEnabled(), false);
    await modal.locator('#qc-cut').fill('4');
    await modal.getByRole('checkbox', { name: 'Mostrar como preset' }).uncheck();
    await modal.getByRole('button', { name: 'Salvar preset' }).click();
    assert.equal(await modal.locator('#qc-preset-buttons').getByText('Eliminatória 32', { exact: true }).count(), 0);
    await modal.getByText('Presets ocultos', { exact: true }).click();
    await modal.getByRole('button', { name: 'Ajustar Eliminatória 32' }).click();
    await modal.getByRole('checkbox', { name: 'Mostrar como preset' }).check();
    await modal.getByRole('button', { name: 'Salvar preset' }).click();
    await modal.getByRole('link', { name: 'Templates' }).click();
    await modal.locator('#qc-template-area').getByText('Camis', { exact: true }).waitFor();
    assert.equal(await modal.getByText('Neon', { exact: true }).count(), 0);
    await modal.getByLabel('Modalidade').selectOption('Padel');
    await modal.locator('#qc-template-area').getByText('Neon', { exact: true }).waitFor();
    assert.equal(await modal.getByText('Camis', { exact: true }).count(), 0);
    await modal.getByRole('button', { name: 'Usar', exact: true }).click();
    assert.equal(await page.evaluate(() => window.appliedTemplate), 'neon');
    await modal.getByRole('button', { name: 'Voltar', exact: true }).click();
    await modal.getByText('Criar novo torneio', { exact: true }).waitFor();
    assert.equal(await modal.getByLabel('Modalidade').inputValue(), 'Padel');
    await modal.getByRole('button', { name: 'Voltar', exact: true }).click();
    await page.locator('#open-fixture').waitFor();
    console.log('quick-create-presets-browser: ok');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
