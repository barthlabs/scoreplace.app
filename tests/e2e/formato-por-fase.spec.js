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
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', {name:'Configurar sorteio recorrente'}).click();
    await expect(page.getByRole('button', {name:'Organizador agenda', exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button', {name:'Participantes combinam', exact:true}).click();
    const inputDate = page.locator('#f2-sched-date');
    await inputDate.fill('2027-01-03');
    await inputDate.dispatchEvent('change');
    await page.locator('#f2-sched-time').fill('20:00');
    await page.getByRole('button', {name:'Toda semana'}).click();
    await expect(page.locator('#f2-sched-note')).toHaveText(/Todo domingo às 20:00/);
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
