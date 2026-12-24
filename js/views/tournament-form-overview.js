(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoreplaceFormOverview = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const mounted = new WeakMap();
  function refresh(form) { mounted.get(form)?.refresh(); }
  function capture(form) { mounted.get(form)?.capture(); }
  function report(form, message) { mounted.get(form)?.report(message); }
  function mount(form, app) {
    if (!form || form.querySelector('[data-form-overview]')) return null;
    const doc = form.ownerDocument;
    const field = id => form.querySelector('#' + id);
    const value = id => (field(id)?.value || '').trim();
    const visibility = { public: 'Público', invite: 'Por convite', members: 'Membros', organizers: 'Organização' };
    const items = [
      ['Identidade', 'tourn-name', () => [value('tourn-name') || 'Nome pendente', value('select-sport')].filter(Boolean).join(' · ')],
      ['Visibilidade', 'tournament-visibility-mode', () => visibility[value('tourn-visibility')] || 'Revisar acesso'],
      ['Inscrições', 'registration-settings', () => {
        const source = value('tourn-registration-source');
        if (source === 'external') return 'Externas';
        if (!source) return 'Revisar origem';
        if (value('tourn-registration-price-mode') === 'category') return 'Scoreplace · valores por categoria';
        const price = value('tourn-registration-price');
        return 'Scoreplace · ' + (price || 'valor não informado');
      }],
      ['Categorias', 'tournament-optional-categories', () => {
        const list = field('category-preview-list');
        return list?.textContent.trim() || 'Categorias opcionais';
      }],
      ['Formato e pontuação', 'fase1-box', () => {
        const cfg = typeof app._f2GetConfig === 'function' && app._f2GetConfig();
        return cfg && app.FORMAT2?.summary ? app.FORMAT2.summary(cfg) : 'Configuração da fase';
      }],
      ['Datas e local', 'phase-dates-box', () => [value('tourn-start-date'), value('tourn-end-date'), value('tourn-venue')].filter(Boolean).join(' · ') || 'Datas e local pendentes'],
      ['Personalização e TV', 'tv-personalization', () => 'Marca e apresentação']
    ];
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
    const rows = items.map(([label, target, read]) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'sp-form-overview-item';
      const title = doc.createElement('strong');
      title.textContent = label;
      const summary = doc.createElement('span');
      const state = doc.createElement('small');
      state.hidden = true;
      button.append(title, summary, state);
      button.addEventListener('click', () => {
        const el = field(target);
        if (!el) return;
        for (let p = el; p && p !== form; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
        if (target === 'fase1-box' && el.dataset.collapsed === '1') app._toggleFase1Collapse?.();
        const focus = el.matches('input,button,select,textarea,summary') ? el :
          el.querySelector('summary, input:not([type=hidden]), button, select, textarea');
        if (focus) focus.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'start' });
      });
      grid.append(button);
      return { summary, state, read, target, button, baseline: null };
    });
    const refresh = () => {
      for (const row of rows) {
        row.button.hidden = !field(row.target);
        let label;
        try { label = row.read(); } catch { label = 'Revisar configuração'; }
        if (row.summary.textContent !== label) row.summary.textContent = label;
        row.state.hidden = row.baseline === null || row.baseline === label;
        row.state.textContent = row.state.hidden ? '' : 'Resumo alterado';
      }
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
    mounted.set(form, { refresh, capture, report });
    refresh();
    return { refresh };
  }
  return { mount, refresh, capture, report };
});
