'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('@playwright/test');

const source = path.join(__dirname,'../js/domain/tournament-contingency-db.js');
const origin = 'https://contingency.test/';

async function prepare(page) {
  await page.goto(origin);
  await page.addScriptTag({ path:source });
  await page.evaluate(() => {
    window.owner = 'org';
    window.db = createTournamentContingencyDB(indexedDB, () => window.owner);
    window.fixture = { preparedState:{name:'Torneio de teste'}, pending:[], cursorAcknowledged:0 };
    window.outcome = async promise => promise.then(value => value, error => typeof error.code === 'string' ? error.code : error.name);
  });
}

async function test(browserType) {
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext();
    await context.route(origin + '**', route => route.fulfill({
      status:200, contentType:'text/html', body:'<!doctype html><title>Modo Quadra</title>'
    }));
    const first = await context.newPage(), second = await context.newPage();
    await prepare(first);
    await prepare(second);
    const created = await first.evaluate(() => db.update('org', 't1', null, () => fixture));
    assert.equal(created.revision,1);
    const sameRevision = page => page.evaluate(() => outcome(db.update('org','t1',1, current => ({
      ...current, pending:[{ seq:1, points:6 }]
    }))));
    const race = await Promise.all([sameRevision(first), sameRevision(second)]);
    assert.equal(race.filter(value => value === 'stale-write').length,1);
    const winner = race.find(value => value !== 'stale-write');
    assert.equal(winner.revision,2);
    assert.equal(await second.evaluate(() => db.deleteClean('org','t1',2)),false);

    await first.close();
    const reopened = await context.newPage();
    await prepare(reopened);
    assert.deepEqual(await reopened.evaluate(() => db.get('org','t1')),winner);

    assert.equal(await reopened.evaluate(async () => {
      await db.update('org','session',null,() => ({ ...fixture, activeSession:{id:'already-armed'} }));
      return db.deleteClean('org','session',1);
    }),false);
    assert.equal(await reopened.evaluate(() => outcome(db.update('org','t1',2,async () => fixture))),
      'invalid-update');
    assert.equal(await reopened.evaluate(() => outcome(db.update('org','t1',2,() => {
      throw new DOMException('Simulação de cota', 'QuotaExceededError');
    }))), 'QuotaExceededError');
    assert.deepEqual(await reopened.evaluate(() => db.get('org','t1')),winner);

    assert.equal(await reopened.evaluate(() => outcome(db.update('org','t1',2,() => {
      db.invalidate();
      return fixture;
    }))), 'session-changed');
    assert.deepEqual(await reopened.evaluate(() => db.get('org','t1')),winner);

    assert.equal(await reopened.evaluate(async () => {
      let reads = 0;
      const changing = createTournamentContingencyDB(indexedDB, () => (++reads < 4 ? 'org' : 'another'));
      try { return await outcome(changing.get('org','t1')); }
      finally { changing.invalidate(); }
    }), 'session-changed', 'recusa a entrega a outra conta, inclusive depois de ler o registro');

    assert.equal(await reopened.evaluate(async () => {
      await db.update('org','clean',null,() => fixture);
      let reads = 0;
      const changing = createTournamentContingencyDB(indexedDB, () => (++reads < 3 ? 'org' : 'another'));
      try { return await outcome(changing.deleteClean('org','clean',1)); }
      finally { changing.invalidate(); }
    }), 'session-changed');
    assert.equal((await reopened.evaluate(() => db.get('org','clean'))).revision,1);
    assert.equal(await reopened.evaluate(() => db.deleteClean('org','clean',1)),true);
    assert.equal(await reopened.evaluate(() => db.get('org','clean')), null);
    assert.equal(await reopened.evaluate(() => {
      window.owner = 'another';
      return outcome(db.get('org','t1'));
    }), 'session-changed');
    console.log('✓ ' + browserType.name() + ': pacote, fila, CAS, restauração e isolamento de UID');
  } finally {
    await browser.close();
  }
}

(async () => {
  await test(chromium);
  await test(webkit);
})().catch(error => { console.error(error); process.exitCode = 1; });
