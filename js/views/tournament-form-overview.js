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
    const visibility = { public: 'Público', invite: 'Por convite', members: 'Membros', organizers: 'Organização' };
    const items = [
      ['Identificação', 'tourn-name', () => [value('tourn-name') || 'Nome pendente', value('select-sport'), value('tourn-venue') || 'Local pendente'].filter(Boolean).join(' · ')],
      ['Visibilidade', 'tournament-visibility-mode', () => visibility[value('tourn-visibility')] || 'Revisar acesso'],
      ['Inscrições', 'registration-settings', () => {
        const source = value('tourn-registration-source');
        if (source === 'external') return 'Externas';
        if (!source) return 'Revisar origem';
        if (value('tourn-registration-price-mode') === 'category') return 'Scoreplace · valores por categoria';
        const price = value('tourn-registration-price');
        return 'Scoreplace · ' + (price || 'valor não informado');
      }],
      ['Rigor da inscrição', 'rigor-section', () =>
        ({ casual:'Casual', moderado:'Moderado', oficial:'Oficial' })[value('tourn-rigor')] || 'Casual'],
      ['Participação', 'cap-max-container', () => {
        const capacity = value('tourn-max-participants');
        const categories = field('category-preview-list')?.textContent.trim();
        return [capacity ? capacity + ' vagas' : 'Vagas sem limite', categories].filter(Boolean).join(' · ');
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
      ['Pontuação', 'gsm-section', () => {
        const sets = value('tourn-gsm-sets');
        return sets ? sets + ' sets' : 'Regras da modalidade';
      }],
      ['Agenda e quadras', 'phase-dates-box', () => [value('tourn-start-date'), value('tourn-end-date')].filter(Boolean).join(' · ') || 'Datas pendentes'],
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
    const showAll = doc.createElement('button');
    showAll.type = 'button';
    showAll.textContent = 'Outras configurações';
    actions.append(back, showAll);
    panel.append(actions);
    // Sections can be moved by the format editor. Resolve ownership by stable IDs.
    const sections = {
      'tourn-name': ['tourn-name', 'select-sport', 'sport-buttons', 'venue-photo-box'],
      'cap-max-container': ['cap-max-container', 'game-type-buttons', 'enroll-model-section', 'tournament-optional-categories', 'category-capacity-section'],
      'registration-settings': ['registration-settings', 'waitlist-config-section'],
      'fase1-box': ['fase1-box', 'phases-section'],
      'gsm-section': ['gsm-section', 'adv-scoring-section', 'tiebreaker-section'],
      'phase-dates-box': ['phase-dates-box', 'tourn-court-count', 'tourn-court-names']
    };
    const rootsFor = key => (sections[key] || [key]).map(field).filter(Boolean).map(el =>
      el.matches('input,select,textarea') && el.parentElement.matches('label,.form-group') ? el.parentElement : el);
    const hidden = new Set();
    const applyView = () => {
      for (const el of hidden) el.removeAttribute('data-sp-overview-hidden');
      hidden.clear();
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
      }
      grid.hidden = !!selected;
      heading.textContent = selected ? (items.find(item => item[1] === selected)?.[0] || 'Configuração') : 'Visão geral';
      const guidance = selected === 'fase1-box' ? formatProtection() : '';
      note.textContent = guidance || (selected ? 'Edite este assunto. As alterações permanecem na ficha.' :
        'Valores atuais da ficha. Alterações são aplicadas ao salvar.');
      back.hidden = !selected && !all;
      showAll.setAttribute('aria-pressed', String(all));
      showAll.textContent = all ? 'Voltar à versão simplificada' : 'Outras configurações';
    };
    back.addEventListener('click', () => {
      selected = null; all = false; applyView(); panel.scrollIntoView({ block: 'start' });
      heading.focus({ preventScroll: true });
    });
    showAll.addEventListener('click', () => {
      all = !all; selected = null; applyView();
      if (!all) panel.scrollIntoView({ block: 'start' });
    });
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
          el.querySelector('summary, input:not([type=hidden]), button, select, textarea');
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
      if (event.target.closest('[data-sp-overview-hidden]')) { all = true; selected = null; applyView(); }
    }, true);
    mounted.set(form, { refresh, capture, report, reveal:revealSection });
    refresh();
    return { refresh };
  }
  return { mount, refresh, capture, report, reveal, runSaveSteps, receiptText };
});
