'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const createSource = fs.readFileSync(require.resolve('../js/views/create-tournament.js'), 'utf8');
const enrollmentSource = fs.readFileSync(require.resolve('../js/views/tournaments-enrollment.js'), 'utf8');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const rigorMarkup = createSource.match(/<fieldset id="rigor-section"[\s\S]*?<\/fieldset>/)[0];
    const rigorControls = createSource.slice(createSource.indexOf('  window._RIGOR_LEVELS ='),
      createSource.indexOf('  // ── Draw Mode Selection'));
    const rigorReader = enrollmentSource.match(/function _enrollmentRigor\(t\) \{[\s\S]*?^\}/m)[0];
    const hydrate = createSource.split('\n').find(line => line.includes('_setRigorFromValue(window._enrollmentRigor'));
    const collect = createSource.slice(createSource.indexOf("        if (!document.getElementById('rigor-section')"),
      createSource.indexOf('        tourData.ageCategories = catData.ageCategories'));
    page.setDefaultTimeout(5000);
    await page.setContent(`<form id="form-create-tournament">
      <input id="tourn-name" value="Copa">
      <select id="select-sport"><option>Beach Tennis</option></select>
      <input id="tourn-visibility" type="hidden" value="public"><div id="tournament-visibility-mode"><button>Visibilidade</button></div>
      <details id="registration-settings"><summary>Inscrições</summary>
      ${rigorMarkup}<input id="tourn-registration-source" value="scoreplace"><input id="tourn-registration-price-mode" value="single">
      <input id="tourn-registration-price" value="100"></details>
      <div id="cap-max-container"><input id="tourn-max-participants" value="8"></div>
      <details id="tournament-optional-categories"><summary>Categorias</summary></details>
      <div id="fase1-box"><button>Fase</button></div>
      <div id="phase-dates-box"><input id="tourn-start-date" type="date" value="2026-12-23">
      <input id="tourn-start-time" type="time" value="17:00">
      <input id="tourn-end-date" type="date"><input id="tourn-end-time" type="time">
      <button type="button" onclick="_clearTournamentDate('start')">Limpar data de início</button></div>
      <input id="tourn-court-count" value="2"><input id="tourn-court-names" value="Central, Coberta">
      <div id="extra-example" hidden><select aria-label="Ajuste extra"><option>Ativo</option></select></div>
      <details id="tv-personalization"><summary>TV</summary></details></form>`);
    await page.addStyleTag({ path: path.resolve(__dirname, '../css/components.css') });
    await page.addScriptTag({ path: path.resolve(__dirname, '../js/views/tournament-form-overview.js') });
    const clearDate = createSource.slice(createSource.indexOf('window._clearTournamentDate ='), createSource.indexOf('function _estimatedGameDays'));
    await page.addScriptTag({content:clearDate});
    await page.addScriptTag({content:rigorReader + '\n' + rigorControls +
      'window.hydrateRigor = function(t) {' + hydrate + '};' +
      'window.collectRigor = function() { var tourData = {};' + collect + ';return tourData; };'});
    await page.evaluate(() => {
      const form = document.querySelector('form');
      ScoreplaceFormOverview.mount(form, window);
      ScoreplaceFormOverview.mount(form, window);
    });
    // A edição e a montagem de FORMAT2 atribuem valores sem eventos de input.
    await page.evaluate(() => {
      document.getElementById('tourn-name').value = 'Torneio salvo';
      document.getElementById('tourn-visibility').value = 'organizers';
      document.getElementById('tourn-registration-source').value = 'external';
      document.getElementById('tourn-venue')?.remove();
      window._f2GetConfig = () => ({ classifAtiva:true });
      window.FORMAT2 = { summary: () => 'Classificatória ativa' };
      ScoreplaceFormOverview.capture(document.querySelector('form'));
    });
    await page.getByRole('button', { name: /Visibilidade.*Organização/ }).waitFor();
    await page.getByRole('button', { name: /Identificação.*Torneio salvo/ }).waitFor();
    await page.getByRole('button', { name: /Inscrições.*Externas/ }).waitFor();
    await page.getByRole('button', { name: /Formato e fases.*Classificatória ativa/ }).waitFor();
    assert.equal(await page.locator('[data-form-overview]').count(), 1);
    assert.equal(await page.locator('#registration-settings').isVisible(), false);
    assert.equal(await page.locator('#tourn-name').isVisible(), false);
    await page.getByRole('button', {name:/^Inscrições.*Casual/}).click();
    const slider = page.getByRole('slider', {name:'Rigor da inscrição'});
    assert.equal(await slider.evaluate(el => el === document.activeElement), true);
    await slider.press('ArrowRight');
    assert.equal(await slider.getAttribute('aria-valuetext'), 'Moderado');
    await slider.press('End');
    assert.equal(await slider.getAttribute('aria-valuetext'), 'Oficial');
    await page.locator('label:has(#rigor-req-history)').click();
    await page.getByRole('button', {name:'Voltar à visão geral'}).click();
    await page.getByRole('button', {name:/^Inscrições.*Oficial/}).click();
    assert.equal(await page.locator('#rigor-req-history').isChecked(), true);
    assert.deepEqual(await page.evaluate(() => window.collectRigor()), {
      rigor:'oficial', rigorRequire:{gender:false,category:false,age:false,history:true}
    });
    await page.evaluate(() => window.hydrateRigor({rigor:'casual',enrollmentRigor:'moderate'}));
    assert.equal(await slider.isDisabled(), true);
    assert.equal(await slider.getAttribute('aria-valuetext'), 'Moderado');
    assert.deepEqual(await page.evaluate(() => window.collectRigor()), {});
    await page.getByRole('button', {name:'Voltar à visão geral'}).click();
    await page.getByRole('button', {name:/^Inscrições.*Moderado/}).waitFor();
    await page.getByRole('button', { name: /Identificação/ }).click();
    assert.equal(await page.locator('#tourn-name').evaluate(el => el === document.activeElement), true);
    await page.locator('#tourn-name').fill('Copa de verão');
    await page.getByRole('button', { name: 'Voltar à visão geral' }).click();
    await page.getByRole('button', { name: /Identificação.*Copa de verão/ }).waitFor();
    await page.getByRole('button', { name: /Identificação.*Ao abrir/ }).waitFor();
    await page.evaluate(() => ScoreplaceFormOverview.report(document.querySelector('form'), 'TV pendente'));
    await page.getByRole('status').getByText('TV pendente').waitFor();
    await page.getByRole('button', { name: /Inscrições/ }).click();
    assert.equal(await page.locator('#registration-settings').evaluate(el => el.open), true);
    assert.equal(await page.locator('#registration-settings').isVisible(), true);
    await page.locator('#tourn-registration-source').fill('external');
    await page.getByRole('button', { name: 'Voltar à visão geral' }).click();
    await page.getByRole('button', { name: /Inscrições.*Externas/ }).waitFor();
    assert.equal(await page.locator('#registration-settings').isVisible(), false);
    assert.equal(await page.getByRole('button', { name: 'Outras configurações' }).count(), 0);
    await page.getByRole('button', { name:/Agenda e quadras.*23\/12\/2026 às 17:00.*2 quadras.*Central/ }).click();
    await page.getByRole('button', { name:'Limpar data de início' }).click();
    assert.equal(await page.locator('#tourn-start-date').inputValue(), '');
    assert.equal(await page.locator('#tourn-start-time').inputValue(), '');
    assert.equal(await page.evaluate(() => ScoreplaceFormOverview.back(document.querySelector('form'))), true);
    await page.getByRole('button', { name:/Agenda e quadras.*Sem data definida.*2 quadras/ }).waitFor();
    assert.equal(await page.evaluate(() => ScoreplaceFormOverview.back(document.querySelector('form'))), false);
    await page.evaluate(() => {
      document.getElementById('extra-example').hidden = false;
      ScoreplaceFormOverview.refresh(document.querySelector('form'));
    });
    assert.equal(await page.getByRole('button', { name: 'Outras configurações' }).count(), 0);
    await page.evaluate(() => ScoreplaceFormOverview.reveal(document.querySelector('form'), 'extra-example'));
    assert.equal(await page.locator('#registration-settings').isVisible(), true);
    assert.equal(await page.locator('#tourn-registration-source').inputValue(), 'external');
    await page.getByRole('button', { name: 'Voltar à visão geral' }).click();
    await page.evaluate(() => ScoreplaceFormOverview.reveal(document.querySelector('form'), 'registration-settings'));
    assert.equal(await page.locator('#registration-settings').isVisible(), true, 'erro revela a seção');
    assert.equal(await page.locator('#registration-settings').evaluate(el => el.open), true);
    assert.equal(await page.locator('[data-form-overview]').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    console.log('PASS visão geral da ficha: foco, resumo, expansão e largura móvel');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
