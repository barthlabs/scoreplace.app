'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, webkit } = require('playwright');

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
  const engine = process.env.SP_ORGANIZER_GRID_BROWSER === 'webkit' ? webkit : chromium;
  const browser = await engine.launch({headless:true});
  try {
    const page = await browser.newPage({timezoneId:'America/Sao_Paulo'});
    await page.setContent('<html lang="pt-BR"><body></body></html>');
    for (const file of ['../css/paleta.css','../css/style.css','../css/components.css','../css/phase-grid-editor.css']) {
      await page.addStyleTag({content:fs.readFileSync(require.resolve(file), 'utf8')});
    }
    await page.addScriptTag({path:require.resolve('../js/domain/phase-grid-plan.js')});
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
      const bounds = await tile.evaluate(card => {
        const inside = card.getBoundingClientRect();
        return [...card.querySelectorAll('time,strong,small')].map(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const rect = range.getBoundingClientRect();
          return {text:el.textContent,bottom:rect.bottom-inside.bottom,right:rect.right-inside.right,
            clipped:rect.bottom-el.getBoundingClientRect().bottom>1};
        });
      });
      assert.ok(bounds.every(rect => rect.bottom <= 0 && rect.right <= 0 && !rect.clipped),
        'horário, categoria e contagem precisam caber a ' + width + ' px: ' + JSON.stringify(bounds));
      assert.equal(await time.textContent(),'10:25');
      assert.equal(await tile.locator('small').first().textContent(),'1 jogo realizado');
      assert.equal(await page.locator('.phase-grid-tile').filter({hasText:'Grupo 1'}).locator('small').first().textContent(),
        '3 jogos realizados');
      assert.match(await tile.getAttribute('aria-label'), /10:25.*Quadra 4/);
      assert.equal(await tile.getAttribute('aria-disabled'), 'true');
      assert.equal(await tile.locator('time').getAttribute('datetime'),'2026-12-19T13:25:00.000Z');
      assert.equal(await page.locator('.phase-grid-head').getByText('Quadra 4',{exact:true}).isVisible(),true);
    }
    await render({...fixture,matches:[game(14,'09:00'),game(15,'09:35',{startedAt:''})]});
    const partial = page.locator('.phase-grid-tile');
    assert.equal(await partial.locator('small').first().textContent(),'1 de 2 jogos por jogar');
    assert.equal(await partial.getAttribute('aria-label'),
      'Feminino · Grupo 1, 1 de 2 jogos por jogar, 09:35, quadra Quadra 4');
    assert.equal(await partial.getAttribute('draggable'),'true');
    assert.deepEqual(await render({...fixture,matches:[game(14,'')]}),[]);
    await render({...fixture, status:'active'});
    assert.equal(await page.locator('[data-save]').count(),1);
    const nextDay = game(16, '10:25', {
      groupNumber:2, scheduledAt:'2026-12-20T10:25:00-03:00', startedAt:''
    });
    for (const status of [{status:'finished'}, {_finished:true}]) {
      await render({...fixture, ...status, matches:[...matches,nextDay], organizerDistributionOverride:{
        blocks:[{key:JSON.stringify([0,'groups','Feminino',2]), court:'Quadra 5'}]
      }});
      assert.equal(await page.locator('[data-save], [data-restore]').count(),0,
        'a grade encerrada tem apenas ações de consulta');
      await page.getByRole('button',{name:'20/12/2026'}).click();
      const historic = page.locator('.phase-grid-tile');
      assert.equal(await historic.count(),1);
      assert.match(await historic.getAttribute('aria-label'), /10:25.*Quadra 5/);
      assert.equal(await historic.getAttribute('draggable'),null);
      assert.equal(await historic.getAttribute('onkeydown'),null);
      assert.equal(await page.locator('#sp-organizer-distribution [ondrop]').count(),0);
      assert.equal(await page.evaluate(()=>typeof window._organizerDistributionKey),'undefined');
    }
    console.log('✓ Grade histórica: 09:00 até 10:25, vizinho às 10:25 e jogos travados');

    const day = '2026-12-19';
    const block = (startTime, overrides = {}) => ({
      day, startTime, kind:'groups', category:'Feminino', courts:[1], groupNumber:1, games:1, round:1, ...overrides
    });
    const preview = {
      id:'grid-preview', courtCount:2, courtNames:['Quadra 4'], gameDuration:20,
      organizerDistributionOverride:{blocks:[{key:JSON.stringify([0,'groups','Feminino',1]), court:'Outra quadra', startAt:at('05:00')}]},
      scheduleWindow:{interleavedPlan:{schema:2, day, courts:2, blocks:[
        block('09:00'), block('09:20', {round:2}),
        block('09:00', {category:'Masculino', courts:[2], games:2}),
        block('09:40', {kind:'elimination', phaseIndex:1}),
        block('23:50', {round:3}),
        block('09:20', {day:'2026-12-20', category:'Masculino'}),
        block('09:00', {day:'2026-02-31'}),
        block('25:00')
      ]}}
    };
    for (const width of [390,1280]) {
      await page.setViewportSize({width,height:852});
      const slots = await render(preview);
      assert.equal(slots.length,5);
      assert.equal(await page.getByText('Algumas reservas não puderam ser exibidas.', {exact:false}).count(),1);
      const laneOne = slots.filter(tile => tile.court === 'Quadra 4');
      const laneTwo = slots.filter(tile => tile.court === 'Quadra 2');
      assert.deepEqual(laneOne.map(tile => [tile.top,tile.height]),[[0,37],[40,37],[80,37],[1780,17]]);
      assert.deepEqual(laneTwo.map(tile => [tile.top,tile.height]),[[0,77]]);
      assert.match(laneOne[0].label,/Feminino.*Rodada 1.*09:00–09:20/);
      assert.match(laneOne[1].label,/Rodada 2.*09:20–09:40/);
      assert.match(laneOne[2].label,/Final.*09:40–10:00/);
      assert.match(laneTwo[0].label,/Masculino.*09:00–09:40/);
      const first = page.getByRole('group',{name:/Rodada 1.*Quadra 4/});
      assert.equal(await first.evaluate(el=>el.getBoundingClientRect().height),37);
      assert.equal(await first.getAttribute('tabindex'),null);
      assert.equal(await first.getAttribute('draggable'),null);
      assert.equal(await page.locator('[data-save], [data-restore]').count(),0);
      const last = page.getByRole('group',{name:/23:50–24:00/});
      const lastNumber = await last.locator('.phase-grid-game-number').textContent();
      const beforeMidnight = await last.evaluate(el=>parseFloat(el.style.height));
      await page.getByRole('button',{name:'20/12/2026'}).click();
      const continuation = page.getByRole('group',{name:/Continuação.*00:00–00:10/});
      assert.equal(await continuation.locator('.phase-grid-game-number').textContent(),lastNumber);
      const afterMidnight = await continuation.evaluate(el=>parseFloat(el.style.height));
      assert.equal((beforeMidnight+3+afterMidnight+3)/2,20);
    }

    const legacy = {
      ...preview,callTime:5,warmupTime:5,
      scheduleWindow:{interleavedPlan:{schema:1,day,courts:2,eliminationMinutes:30,blocks:[
        {kind:'groups',category:'Feminino',day,startTime:'09:00',courts:[1,2,3],groupStart:1},
        {kind:'elimination',category:'Feminino',day,startTime:'10:10',courts:[1]}
      ]}}
    };
    const legacyTiles = await render(legacy);
    assert.equal(legacyTiles.length,3);
    assert.deepEqual(legacyTiles.map(tile=>[tile.court,tile.top,tile.height]),
      [['Quadra 4',0,137],['Quadra 4',140,57],['Quadra 2',0,137]]);
    const legacyWithoutEliminationDuration = {...legacy.scheduleWindow.interleavedPlan,eliminationMinutes:undefined};
    assert.equal((await render({...legacy,scheduleWindow:{interleavedPlan:legacyWithoutEliminationDuration}})).length,2);
    assert.equal(await page.getByText('Algumas reservas não puderam ser exibidas.', {exact:false}).count(),1);
    for (const plan of [
      {schema:2,day,blocks:[block('09:00',{courts:[3]})]},
      {schema:99,day,blocks:[block('09:00')]}
    ]) {
      assert.deepEqual(await render({...preview,scheduleWindow:{interleavedPlan:plan}}),[]);
      assert.equal(await page.getByText('Nenhuma reserva da programação pôde ser exibida.').count(),1);
    }
    console.log('✓ Prévia oficial: faixas proporcionais, quadras, rodadas, eliminatórias, continuação e dois esquemas');

  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode=1;});
