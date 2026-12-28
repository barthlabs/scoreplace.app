'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
    await page.setContent('<html lang="pt-BR"><body></body></html>');
    for (const file of ['../css/paleta.css','../css/style.css','../css/components.css','../css/phase-grid-editor.css']) {
      await page.addStyleTag({content:fs.readFileSync(require.resolve(file), 'utf8')});
    }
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
    const short = game(13, '10:25', {phaseIndex:1, groupNumber:null, category:'Feminino'});
    for (const width of [393,1280]) {
      await page.setViewportSize({width,height:852});
      await render({...fixture,courtNames:['Quadra 4','Quadra 5','Quadra 6','Quadra 7'],matches:[...matches,short]});
      const tile = page.locator('.phase-grid-tile').filter({hasText:'JOGO 13'});
      const time = tile.getByText(/^10:25(?: · Quadra 4)?$/);
      const bounds = await time.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const card = el.closest('.phase-grid-tile').getBoundingClientRect();
        return {bottom:rect.bottom-card.bottom,right:rect.right-card.right};
      });
      assert.ok(bounds.bottom <= 0 && bounds.right <= 0,
        'horário do bloco curto precisa caber a ' + width + ' px: ' + JSON.stringify(bounds));
      assert.match(await tile.getAttribute('aria-label'), /10:25.*Quadra 4/);
      assert.equal(await tile.getAttribute('aria-disabled'), 'true');
      assert.equal(await tile.locator('time').getAttribute('datetime'),'2026-12-19T13:25:00.000Z');
      assert.equal(await page.locator('.phase-grid-head').getByText('Quadra 4',{exact:true}).isVisible(),true);
    }
    assert.deepEqual(await render({...fixture,matches:[game(14,'')]}),[]);
    console.log('✓ Grade histórica: 09:00 até 10:25, vizinho às 10:25 e jogos travados');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode=1;});
