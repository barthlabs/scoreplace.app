'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.setContent(`<form id="form-create-tournament">
      <input id="tourn-name" value="Copa">
      <select id="select-sport"><option>Beach Tennis</option></select>
      <input id="tourn-visibility" value="public"><div id="tournament-visibility-mode"><button>Visibilidade</button></div>
      <details id="registration-settings"><summary>Inscrições</summary>
      <input id="tourn-registration-source" value="scoreplace"><input id="tourn-registration-price-mode" value="single">
      <input id="tourn-registration-price" value="100"></details>
      <details id="tournament-optional-categories"><summary>Categorias</summary></details>
      <div id="fase1-box"><button>Fase</button></div>
      <div id="phase-dates-box"><input id="tourn-start-date" value="2026-12-24"></div>
      <details id="tv-personalization"><summary>TV</summary></details></form>`);
    await page.addStyleTag({ path: path.resolve(__dirname, '../css/components.css') });
    await page.addScriptTag({ path: path.resolve(__dirname, '../js/views/tournament-form-overview.js') });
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
    await page.getByRole('button', { name: 'Outras configurações' }).click();
    assert.equal(await page.locator('#registration-settings').isVisible(), true);
    assert.equal(await page.locator('#tourn-registration-source').inputValue(), 'external');
    await page.getByRole('button', { name: 'Voltar à versão simplificada' }).click();
    await page.evaluate(() => ScoreplaceFormOverview.reveal(document.querySelector('form'), 'registration-settings'));
    assert.equal(await page.locator('#registration-settings').isVisible(), true, 'erro revela a seção');
    assert.equal(await page.locator('#registration-settings').evaluate(el => el.open), true);
    assert.equal(await page.locator('[data-form-overview]').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    console.log('PASS visão geral da ficha: foco, resumo, expansão e largura móvel');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
