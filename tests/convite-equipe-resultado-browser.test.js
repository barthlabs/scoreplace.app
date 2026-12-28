'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<main id="fixture"></main>' }));
    await page.goto('http://fixture.invalid/#role-invite/convite');
    await page.addScriptTag({ path: path.resolve(__dirname, '../js/views/tournament-role-invite.js') });
    await page.evaluate(() => {
      window.AppStore = { currentUser: null };
      window.pendingResponses = [];
      window._callCF = (name) => new Promise((resolve, reject) => {
        window.pendingResponses.push({ name, resolve, reject });
      });
      window.showInvite = (hasToken) => window.renderTeamEmailInvitePage(document.querySelector('#fixture'),
        'convite', hasToken ? 'a'.repeat(64) : undefined);
    });
    const login = page.getByRole('button', { name: 'Entrar ou criar conta' });
    const status = page.locator('[data-role-status]');
    const target = page.getByRole('link', { name: 'Abrir torneio' });
    const calls = () => page.evaluate(() => window.pendingResponses.map(call => call.name));

    await page.evaluate(() => window.showInvite(true));
    await login.waitFor();
    assert.deepEqual(await calls(), []);
    await page.evaluate(() => {
      window.AppStore.currentUser = { uid: 'convidado' };
      window.showInvite(true);
      window.showInvite(true);
    });
    assert.deepEqual(await calls(), ['claimTeamInvite']);

    await page.evaluate(() => window.pendingResponses[0].reject(new Error('Confirme seu contato.')));
    await status.filter({ hasText: 'Confirme seu contato.' }).waitFor();
    await page.evaluate(() => window.showInvite(true));
    assert.deepEqual(await calls(), ['claimTeamInvite', 'claimTeamInvite']);
    await page.evaluate(() => window.pendingResponses[1].resolve({ data: { ok: true, tournamentId: 'torneio' } }));
    await target.waitFor();
    assert.equal(await status.innerText(), 'Acesso ativado.');
    assert.equal(await target.getAttribute('href'), '#tournaments/torneio');
    assert.equal(new URL(page.url()).hash, '#role-invite/convite');

    await page.evaluate(() => {
      window.showInvite(false);
      window.showInvite(true);
    });
    assert.equal(await status.innerText(), 'Acesso ativado.');
    assert.equal(await target.count(), 1);
    assert.deepEqual(await calls(), ['claimTeamInvite', 'claimTeamInvite']);

    await page.evaluate(() => {
      window.AppStore.currentUser = { uid: 'outra-conta' };
      window.showInvite(false);
    });
    assert.equal(await status.innerText(), 'Reabra o link recebido por e-mail.');
    assert.equal(await target.count(), 0);
    assert.deepEqual(await calls(), ['claimTeamInvite', 'claimTeamInvite']);

    await page.evaluate(() => {
      window.showInvite(true);
      window.AppStore.currentUser = { uid: 'terceira-conta' };
      window.showInvite(false);
      window.pendingResponses[2].resolve({ data: { ok: true, tournamentId: 'torneio' } });
    });
    assert.equal(await status.innerText(), 'Reabra o link recebido por e-mail.');
    assert.equal(await target.count(), 0);
    assert.deepEqual(await calls(), ['claimTeamInvite', 'claimTeamInvite', 'claimTeamInvite']);
    console.log('✓ convite de equipe: resposta única durante render, nova tentativa, destino preservado e sessão isolada');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
