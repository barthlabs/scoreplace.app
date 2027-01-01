(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoreplaceFormOverview = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const mounted = new WeakMap();
  function refresh(form) { mounted.get(form)?.refresh(); }
  function capture(form) { mounted.get(form)?.capture(); }
  function report(form, message) { mounted.get(form)?.report(message); }
  function reveal(form, target) { mounted.get(form)?.reveal(target); }
  async function runSaveSteps(steps) {
    const receipt = steps.map(step => ({ key: step.key, status: 'pending' }));
    for (let i = 0; i < steps.length; i++) {
      try {
        const result = await steps[i].run();
        receipt[i].status = result === false ? 'unchanged' : 'applied';
      } catch (cause) {
        receipt[i].status = 'failed';
        const code = String(cause?.code || '').split('/').pop();
        if (['permission-denied', 'failed-precondition', 'unavailable', 'invalid-argument'].includes(code))
          receipt[i].reason = code;
        const error = new Error('Save command failed');
        error.cause = cause;
        error.receipt = receipt;
        throw error;
      }
    }
    return receipt;
  }
  function receiptText(receipt, translate) {
    if (!Array.isArray(receipt) || typeof translate !== 'function') return '';
    return receipt.map(row => translate('create.receipt.' + row.key) + ' · ' +
      translate('create.receipt.' + row.status) +
      (row.reason ? ' · ' + translate('create.receipt.reason.' + row.reason) : '')).join('\n');
  }
  function mount(form, app) {
    if (!form || form.querySelector('[data-form-overview]')) return null;
    const doc = form.ownerDocument;
    const field = id => form.querySelector('#' + id);
    const value = id => (field(id)?.value || '').trim();
    const dateLabel = (dateId, timeId) => {
      const date = value(dateId);
      if (!date) return '';
      const [year, month, day] = date.split('-');
      return [day + '/' + month + '/' + year, value(timeId)].filter(Boolean).join(' às ');
    };
    const visibility = { public: 'Geral', invite: 'Não listado (link)', members: 'Inscritos', organizers: 'Organização e árbitros' };
    const items = [
      ['Identificação', 'tourn-name', () => [value('tourn-name') || 'Nome pendente', value('select-sport'), value('tourn-venue') || 'Local pendente'].filter(Boolean).join(' · ')],
      ['Visibilidade', 'tournament-visibility-mode', () => visibility[value('tourn-visibility')] || 'Revisar acesso'],
      ['Inscrições', 'registration-settings', () => {
        const rigor = ({ casual:'Casual', moderado:'Moderado', oficial:'Oficial' })[value('tourn-rigor')] || 'Casual';
        const source = value('tourn-registration-source');
        const price = value('tourn-registration-price');
        const amount = price && Number(price.replace(/\./g, '').replace(',', '.'));
        const categoryPrices = [...(field('registration-prices')?.querySelectorAll('[data-registration-category]') || [])]
          .map(input => input.dataset.registrationCategory + ' R$ ' + (input.value || '0,00'));
        const pricing = value('tourn-registration-price-mode') === 'category'
          ? ['Valores por categoria', ...categoryPrices].join(' · ') : amount === 0 ? 'Gratuita' : price ? 'R$ ' + price : 'Valor não informado';
        const payment = [field('tourn-pay-organizer-pix')?.checked && 'Pix',
          field('tourn-pay-organizer-link')?.checked && 'Link de pagamento',
          field('registration-simulation-pass-service')?.checked && 'Taxa de serviço repassada'].filter(Boolean);
        const restrictions = [['gender','Gênero'], ['category','Categoria'], ['age','Idade'], ['history','Histórico']]
          .filter(([key]) => rigor === 'Oficial' && field('rigor-req-' + key)?.checked).map(([,label]) => label);
        const opens = dateLabel('tourn-reg-open-date', 'tourn-reg-open-time');
        const closes = dateLabel('tourn-reg-date', 'tourn-reg-time');
        const waiting = field('waitlist-enabled')?.checked && ('Lista de espera' + (value('waitlist-capacity') ? ' (' + value('waitlist-capacity') + ')' : ''));
        return [rigor, ...restrictions, source === 'external' ? 'Externas' : source ? 'Scoreplace' : 'Revisar origem',
          ...(source === 'scoreplace' ? [pricing, ...payment] : []), opens && 'Abrem em ' + opens,
          closes && 'Encerram em ' + closes, waiting].filter(Boolean).join(' · ');
      }],
      ['Participação', 'cap-max-container', () => {
        const capacity = value('tourn-max-participants');
        const categories = field('category-preview-list')?.textContent.trim();
        const form = value('select-inscricao');
        const mode = form === 'teams' ? 'Inscrição em equipes' : form === 'individual' ? 'Inscrição individual' : '';
        return [capacity ? capacity + ' vagas' : 'Vagas sem limite', mode, categories].filter(Boolean).join(' · ');
      }],
      ['Formato e fases', 'fase1-box', () => {
        const cfg = typeof app._f2GetConfig === 'function' && app._f2GetConfig();
        if (cfg?.eliminatoria?.openReiRainha && cfg.classifAtiva === false) {
          const opening = cfg.eliminatoria;
          const sizes = new Set((opening.formationCategoryRules || []).map(rule =>
            rule.groupFormation?.mode === 'size' ? rule.groupFormation.value : null));
          const cuts = new Set((opening.formationQualificationCategoryRules || []).map(rule => rule.perGroup));
          const size = sizes.size === 0 ? 4 : sizes.size === 1 ? [...sizes][0] : null;
          const cut = cuts.size === 0 ? opening.reiRainhaCut || 2 : cuts.size === 1 ? [...cuts][0] : null;
          if (size && cut) return 'Rei/Rainha · grupos de ' + size + ' · avançam ' + cut + ' · duplas fixas';
        }
        return cfg && app.FORMAT2?.summary ? app.FORMAT2.summary(cfg) : 'Configuração da fase';
      }],
      ['Agenda e quadras', 'phase-dates-box', () => {
        const start = dateLabel('tourn-start-date', 'tourn-start-time');
        const end = dateLabel('tourn-end-date', 'tourn-end-time');
        const dates = [start && 'Início ' + start, end && 'Término ' + end].filter(Boolean).join(' · ') || 'Sem data definida';
        const courts = value('tourn-court-count');
        const courtNames = value('tourn-court-names');
        const mode = app._estimatedGameHoursState?.mode || app._editingTournament?.scheduleWindow?.mode;
        const scheduleLabel = mode === 'organizer' ? 'Organizador agenda' : mode === 'participants' ? 'Participantes combinam' : '';
        return [scheduleLabel, dates, courts && courts + (courts === '1' ? ' quadra' : ' quadras'), courtNames].filter(Boolean).join(' · ');
      }],
      ['Pontuação', 'gsm-section', () => {
        const sets = value('gsm-setsToWin');
        const games = value('gsm-gamesPerSet');
        const tiebreak = value('gsm-tiebreakEnabled') === 'true' && value('gsm-tiebreakPoints');
        return [sets && (sets === '1' ? '1 set para vencer' : sets + ' sets para vencer'),
          games && games + ' games por set', tiebreak && 'Tie-break de ' + tiebreak + ' pontos']
          .filter(Boolean).join(' · ') || 'Regras da modalidade';
      }],
      ['Personalização e TV', 'tv-personalization', () => {
        const id = value('edit-tournament-id');
        const saved = (app.AppStore?.tournaments || []).find(t => String(t.id) === id);
        const branding = id && typeof app._readTournamentBrandingPatch === 'function' && Object.keys(app._readTournamentBrandingPatch(id)).length;
        const tv = typeof app._tvEditorHasChanges === 'function' && app._tvEditorHasChanges();
        return [branding ? 'Marca alterada' : saved && (saved.logoUrl || saved.logoData) ? 'Marca configurada' : 'Marca padrão',
          tv ? 'TV alterada' : 'Apresentação da TV'].join(' · ');
      }]
    ];
    const formatProtection = () => {
      const protection = app._f2GetStructureProtection?.(value('edit-tournament-id'));
      if (!protection?.protected) return '';
      if (protection.futureEliminationEditable)
        return 'Formato protegido. A eliminatória futura ainda pode ser ajustada.';
      if (protection.bothPhasesProtected)
        return 'Formato protegido. As duas fases já foram geradas.';
      return 'Formato protegido. A fase já foi gerada.';
    };
    const panel = doc.createElement('section');
    panel.className = 'sp-form-overview';
    panel.dataset.formOverview = '';
    panel.setAttribute('aria-label', 'Visão geral do torneio');
    const heading = doc.createElement('h2');
    heading.textContent = 'Visão geral';
    panel.append(heading);
    const note = doc.createElement('p');
    note.textContent = 'Valores atuais da ficha. Alterações são aplicadas ao salvar.';
    panel.append(note);
    const receipt = doc.createElement('p');
    receipt.className = 'sp-form-overview-receipt';
    receipt.setAttribute('role', 'status');
    receipt.hidden = true;
    panel.append(receipt);
    const grid = doc.createElement('div');
    grid.className = 'sp-form-overview-grid';
    panel.append(grid);
    let selected = null;
    let all = false;
    const actions = doc.createElement('div');
    actions.className = 'sp-form-overview-actions';
    const back = doc.createElement('button');
    back.type = 'button';
    back.textContent = 'Voltar à visão geral';
    actions.append(back);
    panel.append(actions);
    const topicContent = doc.createElement('div');
    topicContent.className = 'sp-form-topic-content';
    panel.append(topicContent);
    const originalPositions = new Map();
    const inlineTopics = {
      'tournament-visibility-mode': ['tournament-visibility-mode'],
      'registration-settings': ['registration-settings', 'reg-open-date-container', 'reg-date-container', 'waitlist-config-section'],
      'cap-max-container': ['cap-max-container', 'tournament-optional-categories']
    };
    // Sections can be moved by the format editor. Resolve ownership by stable IDs.
    const sections = {
      'tourn-name': ['tourn-name', 'select-sport', 'sport-buttons', 'tourn-venue', 'venue-photo-box', 'tourn-test-mode-row', 'tourn-preserve-draw-row'],
      'cap-max-container': ['cap-max-container', 'game-type-buttons', 'inscricao-section', 'tournament-optional-categories', 'category-capacity-section'],
      'registration-settings': ['registration-settings', 'reg-open-date-container', 'reg-date-container', 'waitlist-config-section'],
      'fase1-box': ['fase1-box', 'phases-section', 'suico-draw-schedule-fields', 'pairing-wo-box'],
      'gsm-section': ['gsm-section', 'adv-scoring-section', 'tiebreaker-section'],
      'phase-dates-box': ['estimated-games-mode-section', 'phase-dates-box', 'f2-recurring-rounds',
        'estimated-games-window-section', 'phase-call-order-editor', 'round-bounds-toggle-row', 'round-bounds-box',
        'tourn-court-count', 'tourn-court-names', 'setup-scope-wrap', 'time-estimates-container']
    };
    const rootsFor = key => (sections[key] || [key]).map(field).filter(Boolean).map(el =>
      el.matches('input,select,textarea') && el.parentElement.matches('label,.form-group') ? el.parentElement : el);
    const hidden = new Set();
    const showTopicContent = () => {
      const nodes = (inlineTopics[selected] || []).flatMap(id => rootsFor(id));
      for (const [el, marker] of originalPositions) {
        if (nodes.includes(el)) continue;
        if (marker.parentNode) marker.replaceWith(el);
        originalPositions.delete(el);
      }
      for (const el of nodes) {
        if (originalPositions.has(el)) continue;
        const marker = doc.createComment('');
        el.before(marker);
        originalPositions.set(el, marker);
        if (el.tagName === 'DETAILS') el.open = true;
        topicContent.appendChild(el);
      }
      topicContent.hidden = nodes.length === 0;
    };
    const applyView = () => {
      for (const el of hidden) el.removeAttribute('data-sp-overview-hidden');
      hidden.clear();
      showTopicContent();
      if (!all) {
        const roots = [panel, ...(selected ? rootsFor(selected) : [])].filter(Boolean);
        const visit = el => {
          if (roots.includes(el)) return;
          if (roots.some(root => el.contains(root))) {
            for (const child of el.children) visit(child);
          } else {
            el.setAttribute('data-sp-overview-hidden', '');
            hidden.add(el);
          }
        };
        for (const child of form.children) visit(child);
        if (selected === 'gsm-section') {
          const resultEntry = field('result-entry-section');
          if (resultEntry) {
            resultEntry.setAttribute('data-sp-overview-hidden', '');
            hidden.add(resultEntry);
          }
        }
      }
      grid.hidden = !!selected || all;
      const item = items.find(item => item[1] === selected);
      heading.textContent = all ? 'Configuração do torneio' : item?.[0] || 'Visão geral';
      const guidance = selected === 'fase1-box' ? formatProtection() : '';
      note.textContent = all ? '' : selected ? (guidance || item?.[2]() || '') :
        'Valores atuais da ficha. Alterações são aplicadas ao salvar.';
      note.hidden = !note.textContent || selected === 'tournament-visibility-mode';
      back.hidden = (!selected && !all) || !!doc.querySelector('#create-tournament-header-host [data-back-nav]');
    };
    const goBack = () => {
      if (!all && !selected) return false;
      all = false;
      selected = null;
      applyView();
      panel.scrollIntoView({ block: 'start' });
      heading.focus({ preventScroll: true });
      return true;
    };
    back.addEventListener('click', goBack);
    heading.tabIndex = -1;
    const revealSection = target => {
      const el = field(target);
      if (!el) return;
      const item = items.find(item => item[1] === target) ||
        items.find(item => rootsFor(item[1]).some(root => root === el || root.contains(el)));
      if (!item) { all = true; selected = null; applyView(); }
      else { selected = item[1]; all = false; applyView(); }
      for (let p = el; p && p !== form; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
      const phase = field('fase1-box');
      if (phase?.contains(el) && phase.dataset.collapsed === '1') app._toggleFase1Collapse?.();
    };
    const rows = items.map(([label, target, read]) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'sp-form-overview-item';
      const title = doc.createElement('strong');
      title.textContent = label;
      const summary = doc.createElement('span');
      const state = doc.createElement('small');
      state.hidden = true;
      const guidance = target === 'fase1-box' ? doc.createElement('small') : null;
      button.append(title, summary);
      if (guidance) button.append(guidance);
      button.append(state);
      button.addEventListener('click', () => {
        const el = field(target);
        if (!el) return;
        revealSection(target);
        const focus = el.matches('input,button,select,textarea,summary') ? el :
          [...el.querySelectorAll('summary, input:not([type=hidden]), button, select, textarea')]
            .find(control => !control.disabled && control.getClientRects().length);
        if (focus) focus.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'start' });
      });
      grid.append(button);
      return { summary, state, guidance, read, target, button, baseline: null };
    });
    const refresh = () => {
      for (const row of rows) {
        row.button.hidden = !field(row.target);
        let label;
        try { label = row.read(); } catch { label = 'Revisar configuração'; }
        if (row.summary.textContent !== label) row.summary.textContent = label;
        row.state.hidden = row.baseline === null || row.baseline === label;
        row.state.textContent = row.state.hidden ? '' : 'Ao abrir · ' + row.baseline;
        if (row.guidance) {
          const protection = formatProtection();
          row.guidance.hidden = !protection;
          row.guidance.textContent = protection;
        }
      }
      applyView();
    };
    const capture = () => {
      refresh();
      for (const row of rows) row.baseline = row.summary.textContent;
      refresh();
    };
    const report = message => {
      receipt.textContent = message || '';
      receipt.hidden = !message;
    };
    form.prepend(panel);
    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      app.requestAnimationFrame(() => { queued = false; refresh(); });
    };
    for (const event of ['input', 'change', 'click', 'focusin']) form.addEventListener(event, schedule);
    form.addEventListener('invalid', event => {
      if (event.target.closest('[data-sp-overview-hidden]')) {
        if (event.target.id) revealSection(event.target.id);
        else { all = true; selected = null; applyView(); }
      }
    }, true);
    mounted.set(form, { refresh, capture, report, reveal:revealSection, back:goBack });
    refresh();
    return { refresh };
  }
  function back(form) { return mounted.get(form)?.back() || false; }
  return { mount, refresh, capture, report, reveal, back, runSaveSteps, receiptText };
});
