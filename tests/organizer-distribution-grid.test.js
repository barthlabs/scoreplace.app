'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const at = time => '2026-12-19T' + time + ':00-03:00';
function game(number, time, overrides = {}) {
  return {
    id: 'm' + number, category:'Feminino', groupNumber:1, scheduledGameNumber:number,
    scheduledAt:time ? at(time) : '', scheduledCourt:'Quadra 4',
    startedAt:time ? at(time) : '', ...overrides
  };
}
const matches = [game(3, '09:00'), game(1, '09:35'), game(2, '10:00')];
const fixture = {
  id:'grid', gameDuration:25, callTime:5, warmupTime:5,
  courtNames:['Quadra 4','Quadra 5','Quadra 6'],
  matches:[...matches, game(4, '10:25', {groupNumber:2, startedAt:''})]
};

(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({timezoneId:'America/Sao_Paulo'});
    await page.addScriptTag({path:require.resolve('../js/domain/effective-schedule-slot.js')});
    await page.addScriptTag({path:require.resolve('../js/views/organizer-distribution.js')});
    const render = async tournament => {
      await page.evaluate(t => {
        window._findTournamentById = () => t;
        window._souOrganizador = () => true;
        window._openOrganizerDistribution(t.id);
      }, tournament);
      return page.locator('.phase-grid-tile').evaluateAll(tiles => tiles.map(tile => ({
        label:tile.getAttribute('aria-label'), top:parseFloat(tile.style.top),
        height:parseFloat(tile.style.height), locked:tile.getAttribute('aria-disabled') === 'true',
        draggable:tile.draggable, court:tile.parentElement.dataset.court
      })));
    };
    const [main, next] = await render(fixture);
    assert.match(main.label, /Grupo 1/);
    assert.equal(main.court, 'Quadra 4');
    assert.equal(main.top, 0);
    assert.equal(main.height, 85 * 2 - 3);
    assert.equal(main.locked, true);
    assert.equal(main.draggable, false);
    assert.equal(next.top, 85 * 2);
    assert.ok(await page.locator('.phase-grid-body').evaluate(el => el.clientHeight >= 120 * 2));
    const called = matches.map(match => ({...match, startedAt:'', courtCalledAt:match.scheduledAt}));
    assert.equal((await render({...fixture, matches:called}))[0].height, main.height);
    for (const historical of [
      [matches[0]],
      [game(1, '09:00'), game(2, '09:36')],
      [game(1, '09:00'), game(2, '12:00')],
      [game(1, '09:00'), game(2, '', {startedAt:at('09:35')})],
      [matches[0], {...matches[1], scheduledCourt:'Quadra 5'}],
      [{...matches[0], startedAt:''}, matches[1]]
    ]) {
      const [tile] = await render({...fixture, matches:historical});
      assert.equal(tile.height, 35 * 2 - 3);
    }
    const movedTiles = await render({...fixture, organizerDistributionOverride:{blocks:[{
      key:JSON.stringify([0,'groups','Feminino',1]), court:'Quadra 5'
    }]}});
    const moved = movedTiles.find(tile => tile.label.includes('Grupo 1'));
    assert.equal(moved.height, 35 * 2 - 3);
    assert.equal(moved.court, 'Quadra 5');
    console.log('✓ Grade histórica: 09:00 até 10:25, vizinho às 10:25 e jogos travados');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode=1;});
