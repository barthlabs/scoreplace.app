// scoreplace.app — CAMADA 2 (DOM real): o "🎾 Formato da Partida" é DE CADA FASE
//
// 🔴 O relato do dono (21/ago/2026): "na edicao e criacao de torneio o formato da partida
// esta unificado para todo o torneio". Os testes de fonte estavam TODOS verdes — o formato
// por fase existia no motor, nos handlers e no HTML. O que quebrava era a POSIÇÃO do nó na
// tela: #gsm-section tinha DUAS pontas mexendo nele (format2-ui punha dentro da fase;
// _f2MountInEditForm puxava pra fora e, com o mount já existente, saía sem recolocar).
// Como renderCreateTournamentPage monta no render E de novo no setTimeout, a 2ª chamada
// era a que valia → o bloco terminava solto acima das fases.
//
// Este spec mede o DOM depois do MESMO caminho da tela. Read-only: abre o form e não salva.
const { test, expect } = require('@playwright/test');

async function abrirFormDeTorneio(page) {
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    try { window.setupCreateTournament && window.setupCreateTournament(); } catch (e) {}
    // MESMA função que a rota #novo-torneio chama (monta o format2 duas vezes: render + setTimeout)
    window.renderCreateTournamentPage(document.getElementById('view-container'));
  });
  await page.waitForTimeout(1500);
  await expect(page.locator('#f2-config-mount')).toHaveCount(1);
}

test.describe('Formato da partida por FASE (create/edit)', () => {
  test('um dia usa o início da fase e decisões condicionais seguem a ordem', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await page.getByRole('button', {name:/^Formato e fases/}).click();
    const missingDates = await page.evaluate(() => {
      window._setEstimatedScheduleMode('organizer');
      return window._readEstimatedGameHours();
    });
    expect(missingDates.error).toContain('datas de início e fim');
    const state = await page.evaluate(() => {
      document.getElementById('tourn-start-date').value = '2026-11-21';
      document.getElementById('tourn-start-time').value = '08:00';
      document.getElementById('tourn-end-date').value = '2026-11-21';
      document.getElementById('tourn-end-time').value = '19:00';
      for (const id of ['tourn-start-time', 'tourn-end-time']) {
        document.getElementById(id).dispatchEvent(new Event('change', { bubbles: true }));
      }
      window._renderEstimatedGameHours(true);
      window._setEstimatedScheduleMode('organizer');
      const hours = window._readEstimatedGameHours();
      window._f2TeamForm('super_eight');
      return {
        hours, dayInputs: document.querySelectorAll('.estimated-games-day').length,
        modeBeforeDates: !!(document.getElementById('estimated-games-mode-section').compareDocumentPosition(document.getElementById('phase-dates-box')) & Node.DOCUMENT_POSITION_FOLLOWING),
        elimination: window._f2GetConfig().eliminatoria.ativa,
        rounds: window._f2GetConfig().rodadas.n,
      };
    });
    expect(state.hours.mode).toBe('organizer');
    expect(state.hours.days[0]).toMatchObject({ day:'2026-11-21', startTime:'08:00' });
    expect(state.dayInputs).toBe(1);
    expect(state.modeBeforeDates).toBe(true);
    expect(state.elimination).toBe(false);
    expect(state.rounds).toBe(7);
    await expect(page.locator('#f2-config-mount')).toContainText('Todas as rodadas de uma vez');
    await expect(page.locator('#f2-config-mount')).toContainText('Não repetir parceiro');
    await expect(page.locator('#estimated-games-mode-organizer')).toHaveClass(/is-active/);
    await expect(page.locator('#estimated-games-mode-participants')).not.toHaveClass(/is-active/);
    await page.locator('#estimated-games-mode-participants').click();
    await expect(page.locator('#estimated-games-mode-participants')).toHaveClass(/is-active/);
    await expect(page.locator('#estimated-games-mode-organizer')).not.toHaveClass(/is-active/);
    await expect(page.locator('#f2-config-mount')).not.toContainText('Pontos de quem folga');
    await page.evaluate(() => window.ScoreplaceFormOverview.back(document.getElementById('form-create-tournament')));
    await page.getByRole('button', {name:/^Inscrições/}).click();
    await page.locator('#waitlist-config-section > label').click();
    await expect(page.locator('#waitlist-config-fields')).toBeVisible();
    await expect(page.locator('#waitlist-capacity')).toHaveValue('4');
  });
  test('pontuação principal e desempate ficam juntos na classificatória', async ({ page }) => {
    await abrirFormDeTorneio(page);
    const slot = page.locator('#f2-classif-extra');
    await expect(slot.locator('#adv-scoring-section')).toHaveCount(1);
    await expect(slot.locator('#tiebreaker-section')).toHaveCount(1);
    const order = await page.evaluate(() => {
      const adv = document.getElementById('adv-scoring-section');
      const ranking = document.getElementById('ranking-primary-choice');
      const tie = document.getElementById('tie-resolution-section');
      const elim = [...document.querySelectorAll('#f2-config-mount *')]
        .find(el => el.textContent?.trim() === '3. 🏆 Fase Eliminatória');
      return !!(adv && ranking && tie && elim &&
        (adv.compareDocumentPosition(ranking) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (ranking.compareDocumentPosition(tie) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (tie.compareDocumentPosition(elim) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    expect(order).toBe(true);
    await page.getByRole('button', {name:/^Pontuação/}).click();
    await page.locator('#tiebreaker-list li[data-tb="pontos_avancados"]').getByRole('button', {name:/Mover para pontuação/}).click();
    await expect(page.locator('#ranking-scoring-list [data-tb="pontos_avancados"]')).toHaveCount(1);
    await expect(page.locator('#adv-scoring-enabled')).toBeChecked();
    await page.evaluate(() => window._f2TeamForm('super_eight'));
    await expect(slot.locator('#tiebreaker-section')).toHaveCount(1);
    await expect(page.locator('#ranking-scoring-list [data-tb="pontos_avancados"]')).toHaveCount(1);
    await expect(page.locator('#f2-config-mount')).not.toContainText('Pontos de quem folga');
    expect(await page.evaluate(() => window._f2GetConfig().eliminatoria.ativa)).toBe(false);
  });

  test('ranking semanal é configurado em Formato e fases e aparece na Agenda', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await page.getByRole('button', {name:/^Formato e fases/}).click();
    await page.getByRole('button', {name:'Organizador agenda', exact:true}).click();
    await page.getByRole('button', {name:'Sorteio manual', exact:true}).click();
    await expect(page.locator('#f2-sched-n')).toBeEnabled();
    await page.locator('#tourn-start-date').fill('2027-01-03');
    await page.locator('#tourn-start-time').fill('08:00');
    await page.locator('#tourn-end-date').fill('2027-01-10');
    await page.locator('#tourn-end-time').fill('21:00');
    await page.locator('#f2-sched-n').fill('3');
    await page.locator('#f2-sched-n').dispatchEvent('change');
    await expect(page.getByRole('button', {name:'Organizador agenda', exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button', {name:'Participantes combinam', exact:true}).click();
    await expect(page.locator('#round-bounds-box')).toBeVisible();
    const stops = page.locator('#round-bounds-mount [data-rb-stop]');
    await expect(stops).toHaveCount(2);
    await stops.first().scrollIntoViewIfNeeded();
    const stop = await stops.first().boundingBox();
    await page.mouse.move(stop.x + stop.width / 2, stop.y + stop.height / 2);
    await page.mouse.down();
    await page.mouse.move(stop.x + stop.width / 2 + 24, stop.y + stop.height / 2, {steps:4});
    await page.mouse.up();
    expect(JSON.parse(await page.locator('#round-bounds').inputValue())).toHaveLength(2);
    await page.getByRole('button', {name:'Sorteio automático', exact:true}).click();
    await expect(page.locator('#f2-sched-n')).toBeEnabled();
    await expect(page.getByRole('button', {name:'Configurar sorteio recorrente'})).toHaveCount(0);
    const contrast = await page.locator('#f2-phase-classification-title').evaluate(el => {
      const tone = color => color.match(/\d+(?:\.\d+)?/g).slice(0,3)
        .map(Number).map(channel => channel / 255).map(channel =>
          channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
      const light = color => tone(color).reduce((sum, channel, i) => sum + channel * [.2126,.7152,.0722][i], 0);
      const style = getComputedStyle(el);
      const [lo, hi] = [light(style.color), light(style.backgroundColor)].sort((a,b) => a-b);
      return (hi + .05) / (lo + .05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    const inputDate = page.locator('#f2-sched-date');
    await inputDate.fill('2027-01-03');
    await inputDate.dispatchEvent('change');
    await page.locator('#f2-sched-time').fill('20:00');
    await page.getByRole('button', {name:'Toda semana'}).click();
    await expect(page.locator('#f2-sched-note')).toHaveText(/Todo domingo às 20:00/);
    const independent = await page.evaluate(() => {
      const start = document.getElementById('tourn-start-date');
      const end = document.getElementById('tourn-end-date');
      end.value = '2027-12-31';
      window._f2Rn(8);
      window._f2SchedDate('2027-01-10');
      window._f2SchedTime('21:00');
      window._f2SchedInterval(14);
      start.value = '2027-01-04';
      window._f2RecalcRoundsFromWindow();
      const current = window._f2GetConfig();
      const phase = window.FORMAT2.compileToPhases(current,{sport:'Beach Tennis'}).phases[0];
      window._f2Rn(80);
      const tooMany = window._f2RecurringWindowError();
      const kept = window._f2GetConfig().rodadas.n;
      end.value = '2027-01-05';
      const invalid = window._f2RecurringWindowError();
      start.value = '2027-01-03';
      window._f2SchedDate('2027-01-03');
      window._f2SchedTime('20:00');
      window._f2SchedInterval(7);
      return {phase:{n:phase.rounds, time:phase.drawFirstTime, gap:phase.drawIntervalDays},tooMany,kept,invalid};
    });
    expect(independent.phase).toEqual({n:8,time:'21:00',gap:14});
    expect(independent.tooMany).toMatch(/80 rodadas.*até 26 sorteios/);
    expect(independent.kept).toBe(80);
    expect(independent.invalid).toContain('Informe o início e o fim da fase');
    const result = await page.evaluate(() => {
      const endDate = document.getElementById('tourn-end-date');
      const endTime = document.getElementById('tourn-end-time');
      endDate.value = '2027-01-10';
      const boundaryRounds = ['19:59', '20:00', '20:01'].map(time => {
        endTime.value = time;
        window._f2UseSeasonEnd();
        return window._f2GetConfig().rodadas.n;
      });
      endDate.value = '2027-12-31';
      endTime.value = '';
      window._f2UseSeasonEnd();
      const cfg = window._f2GetConfig();
      const phase = window.FORMAT2.compileToPhases(cfg,{sport:'Beach Tennis'}).phases[0];
      window.ScoreplaceFormOverview.back(document.getElementById('form-create-tournament'));
      return { interval:phase.drawIntervalDays, rounds:phase.rounds, time:phase.drawFirstTime, manual:phase.drawManual, boundaryRounds };
    });
    expect(result).toEqual({ interval:7, rounds:52, time:'20:00', manual:false, boundaryRounds:[1, 1, 2] });
    await page.getByRole('button', {name:/^Agenda e quadras/}).click();
    await expect(page.locator('#f2-recurring-rounds')).toBeVisible();
    await expect(page.locator('#f2-sched-note')).toHaveText(/Todo domingo às 20:00/);
    const participants = page.getByRole('button', {name:'Participantes combinam', exact:true});
    const organizer = page.getByRole('button', {name:'Organizador agenda', exact:true});
    await expect(participants).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#estimated-games-participants-help')).toContainText('O organizador define o prazo');
    await expect(page.locator('#round-bounds-toggle-row')).toBeVisible();
    await organizer.click();
    await expect(organizer).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#estimated-games-organizer-help')).toContainText('o dia, a hora e a quadra');
    await expect(page.locator('#round-bounds-toggle-row')).toBeHidden();
    await participants.click();
    expect(await page.evaluate(() => window._readEstimatedGameHours().mode)).toBe('participants');
    await expect(page.locator('#f2-sched-note')).toHaveText(/Todo domingo às 20:00/);
  });

  test('prazo digitado e número de rodadas redistribuem o período sem mudar o sorteio', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await page.getByRole('button', {name:/^Agenda e quadras/}).click();
    await page.getByRole('button', {name:'Participantes combinam', exact:true}).click();
    await page.locator('#tourn-start-date').fill('2027-01-03');
    await page.locator('#tourn-start-time').fill('20:00');
    await page.locator('#tourn-end-date').fill('2027-01-23');
    await page.locator('#tourn-end-time').fill('20:00');
    await page.getByRole('button', {name:'Sorteio automático', exact:true}).click();
    await page.locator('#f2-sched-date').fill('2027-01-03');
    await page.locator('#f2-sched-time').fill('20:00');
    await page.getByRole('button', {name:'Toda semana'}).click();

    const days = page.getByLabel('Dias para jogar cada rodada');
    const rounds = page.locator('#f2-sched-n');
    const setDays = async value => {
      await days.fill(value);
      await days.press('Tab');
    };
    await setDays('8');
    await expect(rounds).toHaveValue('3');
    await expect(page.locator('#round-play-days-note')).toContainText('última rodada tem 4 dias');
    const cuts = await page.evaluate(() => window._rbDoFormulario());
    expect(cuts).toEqual(['2027-01-11T20:00','2027-01-19T20:00']);
    expect(await page.evaluate(cuts => {
      const phase = window.FORMAT2.compileToPhases(window._f2GetConfig(), {sport:'Beach Tennis'}).phases[0];
      const tournament = { format:'Liga', roundBoundsEditorEnabled:true, roundBounds:cuts, phases:[
        { ...phase, startDate:'2027-01-03', startTime:'20:00', endDate:'2027-01-23', endTime:'20:00', roundBounds:cuts }
      ] };
      return {
        error:window._f2RecurringWindowError(),
        draw:phase.drawIntervalDays,
        deadline:window._matchCardRoundDeadlineMs(tournament,{phaseIndex:0,round:2})
      };
    }, cuts)).toEqual({error:'',draw:7,deadline:Date.parse('2027-01-19T20:00-03:00')});

    await rounds.fill('2');
    await rounds.press('Tab');
    await expect(days).toHaveValue('10');
    expect(await page.evaluate(() => window._rbDoFormulario())).toEqual([]);
    await setDays('7,5');
    await expect(rounds).toHaveValue('3');
    expect(await page.evaluate(() => window._rbDoFormulario())).toEqual(['2027-01-11T08:00','2027-01-18T20:00']);
    await setDays('20');
    await expect(rounds).toHaveValue('1');
    await expect(page.locator('#round-bounds-box')).toBeHidden();
    await setDays('0');
    await expect(rounds).toHaveValue('1');
    await expect(days).toHaveValue('20');
    await expect(page.locator('#f2-sched-iv')).toHaveValue('7');
    await setDays('2,8571');
    await expect(rounds).toHaveValue('7');
    await setDays('30');
    await expect(rounds).toHaveValue('7');
    await expect(page.locator('#round-play-days-note')).toContainText('excede o período');
    await setDays('9,99999');
    await expect(rounds).toHaveValue('2');
    expect(await page.evaluate(() => window._rbDoFormulario())).toEqual(['2027-01-13T20:00']);
    await setDays('8');
    expect(await page.evaluate(() => {
      window._f2SchedDate('2027-01-11');
      window._f2SchedInterval(1);
      return window._f2RecurringWindowError();
    })).toContain('O sorteio da rodada 1');
    const saved = await page.evaluate(async () => {
      window._f2SchedDate('2027-01-03');
      window._f2SchedInterval(7);
      window._drawBalanceConfirmed = true;
      window._drawBalanceChoice = false;
      document.getElementById('tourn-name').value = 'Prazo de rodada sintético';
      let captured;
      window._canCreateTournament = () => true;
      window.AppStore.addTournament = async payload => {
        captured = JSON.parse(JSON.stringify(payload));
        throw new Error('Fim da simulação, sem gravação');
      };
      await window._saveTournamentClickHandler();
      return captured && { top:captured.roundBounds, phase:captured.phases[0].roundBounds,
        rounds:captured.phases[0].rounds, interval:captured.phases[0].drawIntervalDays };
    });
    expect(saved).toEqual({top:cuts, phase:cuts, rounds:3, interval:7});
  });

  test('Propor datas respeita a hora limite da própria partida', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await page.clock.install({time:new Date('2027-01-04T10:00:00-03:00')});
    const setup = await page.evaluate(() => {
      const cut = '2027-01-12T20:00';
      const matches = [1, 2].map(round => ({
        id:'match-rr-r' + round + '-synthetic', phaseIndex:0, round, p1:'Ana', p2:'Bia',
        team1Uids:['player-1'], team2Uids:['player-2']
      }));
      const tournament = {
        id:'synthetic-deadlines', format:'Liga', status:'active', roundBoundsEditorEnabled:true,
        roundBounds:[cut], scheduleWindow:{mode:'participants'}, matches,
        phases:[{kind:'classification', rounds:2, startDate:'2027-01-03', startTime:'20:00',
          endDate:'2027-01-21', endTime:'20:00', roundBounds:[cut]}]
      };
      window.AppStore.currentUser = {uid:'player-1', displayName:'Ana'};
      window._findTournamentById = () => tournament;
      window._souOrganizador = () => false;
      window._nextOwedDrawMs = () => Date.parse('2027-01-10T20:00:00-03:00');
      window._collectAllMatches = () => matches;
      window._slotUids = (match, side) => side === 'p1' ? match.team1Uids : match.team2Uids;
      window.scheduleWrites = [];
      window.FirestoreDB._callFn = async (name, payload) => { window.scheduleWrites.push({name,payload}); return {}; };
      window._softRefreshView = () => {};
      window._opVoterName = () => 'Jogador';
      window.notice = '';
      window.showNotification = title => { window.notice = title; };
      window.fixtureSchedule = {tournament, matches};
      window._schOpenMatch(tournament.id, matches[0].id);
      const legacy = {...tournament, roundBoundsEditorEnabled:false, roundBounds:[],
        phases:[{...tournament.phases[0],roundBounds:[]}]};
      return { legacy:window._schWindow(legacy,matches[0]).endMs,
        first:window._schWindow(tournament,matches[0]).endMs,
        second:window._schWindow(tournament,matches[1]).endMs };
    });
    expect(setup).toEqual({ legacy:Date.parse('2027-01-10T20:00:00-03:00'),
      first:Date.parse('2027-01-12T20:00:00-03:00'),second:Date.parse('2027-01-21T20:00:00-03:00') });
    await expect(page.locator('#sch-date')).toHaveAttribute('max','2027-01-12');
    await page.locator('#sch-date').fill('2027-01-12');
    await page.locator('#sch-date-time').fill('20:01');
    await page.getByRole('button',{name:/propor data e hora/}).click();
    expect(await page.evaluate(() => [window.notice,window.scheduleWrites.length])).toEqual(['Fora do prazo',0]);
    await page.locator('#sch-date-time').fill('20:00');
    await page.getByRole('button',{name:/propor data e hora/}).click();
    expect(await page.evaluate(() => window.fixtureSchedule.matches[0].schedule.options[0]))
      .toMatchObject({dateISO:'2027-01-12',time:'20:00'});

    await page.clock.setSystemTime(new Date('2027-01-11T10:00:00-03:00'));
    const weekly = await page.evaluate(() => {
      const {tournament,matches} = window.fixtureSchedule;
      const match = matches[0];
      window._schOpenMatch(tournament.id, match.id);
      document.querySelector('#sch-weekdays [data-wd="2"]').setAttribute('data-on','1');
      document.getElementById('sch-weekly-time').value = '20:01';
      window._schProposeWeekly(tournament.id, match.id);
      const lengthAfterInvalid = match.schedule.options.length;
      document.getElementById('sch-weekly-time').value = '20:00';
      window._schProposeWeekly(tournament.id, match.id);
      return {lengthAfterInvalid, option:match.schedule.options[1]};
    });
    expect(weekly).toMatchObject({lengthAfterInvalid:1,option:{kind:'weekly',weekdays:[2],time:'20:00'}});

    const edit = await page.evaluate(() => {
      const {tournament,matches} = window.fixtureSchedule;
      const match = matches[0];
      const option = match.schedule.options[0];
      window._schEditOption(tournament.id, match.id, option.id);
      document.getElementById('sch-edit-time').value = '20:01';
      window._schSaveEdit(tournament.id, match.id, option.id);
      const rejected = option.time === '20:00';
      document.getElementById('sch-edit-time').value = '19:59';
      window._schSaveEdit(tournament.id, match.id, option.id);
      return {rejected, time:option.time};
    });
    expect(edit).toEqual({rejected:true,time:'19:59'});

    await page.clock.setSystemTime(new Date('2027-01-12T20:01:00-03:00'));
    const expired = await page.evaluate(() => {
      const {tournament,matches} = window.fixtureSchedule;
      const match = matches[0];
      window._schOpenMatch(tournament.id, match.id);
      const option = match.schedule.options[0];
      match.schedule.votes['player-2'] = {[option.id]:1};
      const before = window.scheduleWrites.length;
      window._schVote(tournament.id,match.id,option.id,1);
      return { settled:!!match.scheduledAt, writes:window.scheduleWrites.length - before };
    });
    expect(expired).toEqual({settled:false,writes:0});
    await expect(page.locator('#sch-overlay')).toContainText('Prazo encerrado');
    await expect(page.locator('#sch-date')).toHaveCount(0);
  });

  test('pontuação principal única troca de lugar e preserva torneios e templates legados', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await page.getByRole('button', {name:/^Pontuação/}).click();
    const prior = { rankingPrimary:'criteria', tiebreakers:['saldo_games','vitorias','saldo_pontos'],
      tiebreakersExcluded:[], fmt2:{rankingScoringCount:2, tieResolution:'draw_order'} };
    const payload = await page.evaluate(previous => {
      window._hydrateRankingCriteria(previous);
      return [previous, undefined].map(origin => {
        const cfg = {...window._f2GetConfig(), tieResolution:'referee_draw'};
        return { data:window._readRankingCriteria(cfg, origin), count:cfg.rankingScoringCount };
      });
    }, prior);
    for (const result of payload) {
      expect(result.count).toBe(2);
      expect(result.data.tiebreakers).toEqual(prior.tiebreakers);
    }
    const primary = page.locator('#ranking-scoring-list li');
    const ties = page.locator('#tiebreaker-list li');
    await expect(primary).toHaveCount(1);
    await expect(ties.first()).toHaveAttribute('data-tb','vitorias');
    await ties.first().getByRole('button', {name:/Mover para pontuação/}).click();
    await expect(primary).toHaveAttribute('data-tb','vitorias');
    await expect(ties.first()).toHaveAttribute('data-tb','saldo_games');
    await ties.last().getByRole('button', {name:/Subir/}).click();
    await expect(ties.first()).toHaveAttribute('data-tb','saldo_pontos');
    const changed = await page.evaluate(previous => {
      const cfg = window._f2GetConfig();
      return { order:window._readRankingCriteria(cfg,previous).tiebreakers, count:cfg.rankingScoringCount };
    },prior);
    expect(changed).toEqual({order:['vitorias','saldo_pontos','saldo_games'],count:1});
    await page.getByRole('radio', {name:'Sorteio na presença dos jogadores'}).check();
    await expect(page.locator('input[name="ranking-final-tie"]:checked')).toHaveCount(1);
    await expect(page.locator('input[name="ranking-final-tie"]:checked')).toHaveValue('referee_draw');
  });

  test('a ficha distribui controles ativos por assunto e mantém os quatro botões de visibilidade', async ({ page }) => {
    await abrirFormDeTorneio(page);
    await expect(page.getByRole('button', {name:'Outras configurações'})).toHaveCount(0);
    await page.getByRole('button', {name:/^Visibilidade/}).click();
    await expect(page.locator('[data-form-overview] #tournament-visibility-mode button')).toHaveCount(4);
    await page.evaluate(() => window.ScoreplaceFormOverview.back(document.getElementById('form-create-tournament')));
    await page.getByRole('button', {name:/^Inscrições/}).click();
    await expect(page.locator('[data-form-overview] .registration-settings-content > :first-child')).toHaveAttribute('id','rigor-section');
    await page.evaluate(() => window.ScoreplaceFormOverview.back(document.getElementById('form-create-tournament')));
    await page.getByRole('button', {name:/^Participação/}).click();
    await expect(page.locator('[data-form-overview] #skill-cat-buttons')).toBeVisible();
    await expect(page.locator('[data-form-overview] #btn-cat-fem')).toBeVisible();
    await expect(page.locator('[data-form-overview] #btn-add-custom-cat')).toBeVisible();
    const audit = await page.evaluate(() => {
      const form = document.getElementById('form-create-tournament');
      const overview = window.ScoreplaceFormOverview;
      overview.back(form);
      const details = [...form.querySelectorAll('details')];
      details.forEach(el => { el.open = true; });
      const fields = [...form.querySelectorAll('input:not([type=hidden]), select, textarea, summary')];
      const visible = el => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const markers = [...form.querySelectorAll('[data-sp-overview-hidden]')];
      markers.forEach(el => el.removeAttribute('data-sp-overview-hidden'));
      const expected = fields.filter(el => visible(el) && !el.matches('#registration-settings > summary'));
      markers.forEach(el => el.setAttribute('data-sp-overview-hidden',''));
      const buttons = [...form.querySelectorAll('.sp-form-overview-item')].filter(visible);
      const visited = new Set();
      buttons.forEach(button => {
        button.click();
        details.forEach(el => { el.open = true; });
        fields.filter(visible).forEach(field => visited.add(field));
        overview.back(form);
      });
      return {
        topics: buttons.map(button => button.querySelector('strong').textContent),
        missing: expected.filter(field => !visited.has(field)).map(field => field.id || field.getAttribute('aria-label') || field.textContent.trim()),
      };
    });
    expect(audit.topics).toEqual(['Identificação','Visibilidade','Inscrições','Participação','Formato e fases','Agenda e quadras','Pontuação','Personalização e TV']);
    expect(audit.missing).toEqual([]);
  });

  test('o bloco do form vive DENTRO da fase inicial, não solto no torneio', async ({ page }) => {
    await abrirFormDeTorneio(page);
    // O slot #f2-classif-extra é o pedaço do box da Fase Classificatória que recebe as
    // seções do form (formato, datas, inscrições). Estar aqui = "é o formato DESTA fase".
    await expect(page.locator('#f2-classif-extra #gsm-section')).toHaveCount(1);
    const soltoNoForm = await page.evaluate(() => {
      const g = document.getElementById('gsm-section');
      return !!(g && g.parentElement && g.parentElement.id === 'form-create-tournament');
    });
    expect(soltoNoForm).toBe(false);
    await expect(page.locator('#f2-phase-dates-slot > #phase-dates-box')).toHaveCount(1);
    await expect(page.locator('#f2-hours-mode-slot > #estimated-games-mode-section')).toHaveCount(1);
    await expect(page.locator('#f2-hours-slot > #estimated-games-window-section')).toHaveCount(1);
    const order = await page.evaluate(() => {
      const ids = ['phase-dates-box', 'estimated-games-window-section'];
      const dates = document.getElementById(ids[0]);
      const hours = document.getElementById(ids[1]);
      const manual = Array.from(document.querySelectorAll('#f2-config-mount label'))
        .find(el => el.textContent.includes('Sortear manualmente'));
      const mode = document.getElementById('estimated-games-mode-section');
      return !!(mode && dates && manual && hours &&
        (mode.compareDocumentPosition(dates) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (dates.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (manual.compareDocumentPosition(hours) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    expect(order).toBe(true);
  });

  test('a fase eliminatória tem o SEU próprio bloco de formato — sem toggle', async ({ page }) => {
    await abrirFormDeTorneio(page);
    const mount = page.locator('#f2-config-mount');
    // v1.9.116: a grade é SEMPRE visível (espelho do bloco do form), sem porta de entrada.
    await expect(mount).not.toContainText('Formato próprio nesta fase');
    await expect(mount).toContainText('Formato da Partida');
    // Escolher "Melhor de 3" grava em cfg.eliminatoria.scoring — que vira phases[elim].scoring
    // e é o que _effectiveScoring lê na hora do jogo.
    const sc = await page.evaluate(() => {
      window._f2ElimScoringPreset('best3');
      return window._f2GetConfig().eliminatoria.scoring;
    });
    expect(sc).toBeTruthy();
    expect(sc.type).toBe('sets');       // sem `type` o motor IGNORA a fase, em silêncio
    expect(sc.setsToWin).toBe(2);

    // E voltar pro formato da fase inicial (1 set, default) volta a HERDAR: null, não cópia.
    const herda = await page.evaluate(() => {
      window._f2ElimScoringPreset('set1');
      return window._f2GetConfig().eliminatoria.scoring;
    });
    expect(herda).toBeNull();
  });
});
