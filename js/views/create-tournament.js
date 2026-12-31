/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };

// Datas dos inputs são horários civis locais (`YYYY-MM-DD` / `HH:mm`), não UTC.
// Sem horário final explícito, a data final vale pelo dia civil inteiro para validar.
// O save mantém a regra existente: modo organizador persiste 23:59 marcado como estimado.
window._isTournamentDateRangeValid = function (startDate, startTime, endDate, endTime) {
  if (!startDate || !endDate) return true;
  if (!endTime) return endDate >= startDate;
  var inicio = startDate + 'T' + (startTime || '00:00');
  var fim = endDate + 'T' + endTime;
  return fim > inicio;
};

window._readTournamentDateColors = function () {
  var defaults = window.ScorePlaceDateCard && window.ScorePlaceDateCard.DEFAULTS || {
    background: '#216b96', text: '#ffffff', day: '#ffffff', month: '#ffc400', time: '#e5f4fc'
  }, result = {};
  Object.keys(defaults).forEach(function (key) {
    var input = document.getElementById('tourn-date-color-' + key);
    result[key] = input && /^#[0-9a-f]{6}$/i.test(input.value) ? input.value : defaults[key];
  });
  var typographyDefaults = window.ScorePlaceDateCard && window.ScorePlaceDateCard.TYPOGRAPHY_DEFAULTS ||
    { daySize:100, dayWeight:800, monthSize:100, monthWeight:800, timeSize:100, timeWeight:700 };
  var typography = {};
  Object.keys(typographyDefaults).forEach(function (key) {
    var input = document.getElementById('tourn-date-typo-' + key);
    typography[key] = input ? Number(input.value) : typographyDefaults[key];
  });
  result.typography = window.ScorePlaceDateCard && window.ScorePlaceDateCard.validTypography(typography)
    ? typography : Object.assign({}, typographyDefaults);
  return result;
};
window._refreshTournamentDateColorPreview = function () {
  var target = document.getElementById('tourn-date-color-preview');
  if (target && window.ScorePlaceDateCard) target.innerHTML = window.ScorePlaceDateCard.render('2026-11-29T08:00', '2026-11-29T16:00', window._readTournamentDateColors());
  ['daySize','dayWeight','monthSize','monthWeight','timeSize','timeWeight'].forEach(function (key) {
    var input = document.getElementById('tourn-date-typo-' + key);
    var output = document.getElementById('tourn-date-typo-' + key + '-value');
    if (input && output) output.textContent = input.value + (key.endsWith('Size') ? '%' : '');
  });
};
window._setTournamentDateColors = function (value) {
  if (!window.ScorePlaceDateCard) return;
  var colors = window.ScorePlaceDateCard.colors(value);
  Object.keys(window.ScorePlaceDateCard.DEFAULTS).forEach(function (key) {
    var input = document.getElementById('tourn-date-color-' + key);
    if (input) input.value = colors[key];
  });
  var typography = colors.typography || window.ScorePlaceDateCard.TYPOGRAPHY_DEFAULTS;
  Object.keys(typography).forEach(function (key) {
    var input = document.getElementById('tourn-date-typo-' + key);
    if (input) input.value = typography[key];
  });
  window._refreshTournamentDateColorPreview();
};
window._resetTournamentDateColors = function () { window._setTournamentDateColors(null); };


// ── Controle canônico: inscrições durante a fase ────────────────────────────
// Uma única estrutura visual para criação/edição, fase eliminatória e atalho da
// chave. `on` sempre significa o rótulo da DIREITA; por isso desligado deixa
// Fechadas/Suplentes à esquerda e ligado ativa Abertas/Novos Confrontos à direita.
window._lateEnrollmentModeSwitchHtml = function (opts) {
  opts = opts || {};
  var esc = window._safeHtml || function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var on = !!opts.on;
  var left = String(opts.left || '');
  var right = String(opts.right || '');
  var id = String(opts.id || '');
  var inputId = String(opts.inputId || (id ? id + '-input' : ''));
  var mode = String(opts.mode || 'late-mode');
  var ariaPrefix = String(opts.ariaPrefix || 'Opção');
  var change = String(opts.onchange || '');
  var desc = opts.desc == null ? '' : String(opts.desc);
  var descId = opts.descId ? ' id="' + esc(opts.descId) + '"' : '';
  return '<div' + (id ? ' id="' + esc(id) + '"' : '') + ' class="sp-late-mode-row" data-late-mode="' + esc(mode) + '" data-late-active="' + (on ? 'right' : 'left') + '" data-late-aria-prefix="' + esc(ariaPrefix) + '"'
    + ' style="--late-left:' + esc(opts.leftColor || '#f87171') + ';--late-right:' + esc(opts.rightColor || '#4ade80') + ';--toggle-off-bg:' + esc(opts.leftToggleBg || 'rgba(248,113,113,0.28)') + ';--toggle-off-border:' + esc(opts.leftColor || '#f87171') + ';--toggle-on-bg:' + esc(opts.rightColor || '#4ade80') + ';--toggle-on-border:' + esc(opts.rightColor || '#4ade80') + ';--toggle-on-glow:' + esc(opts.rightGlow || 'rgba(74,222,128,0.36)') + ';">'
    + '<span class="sp-late-mode-label sp-late-mode-left">' + esc(left) + '</span>'
    + '<label class="toggle-switch sp-late-mode-switch">'
    + '<input type="checkbox"' + (inputId ? ' id="' + esc(inputId) + '"' : '') + (on ? ' checked' : '') + ' aria-label="' + esc(ariaPrefix + ': ' + (on ? right : left)) + '"' + (change ? ' onchange="' + esc(change) + '"' : '') + '><span class="toggle-slider"></span></label>'
    + '<span class="sp-late-mode-label sp-late-mode-right">' + esc(right) + '</span>'
    + (desc ? '<div class="sp-late-mode-desc"' + descId + '>' + desc + '</div>' : '')
    + '</div>';
};
window._setLateEnrollmentModeVisual = function (row, on) {
  if (!row) return;
  row.setAttribute('data-late-active', on ? 'right' : 'left');
  var input = row.querySelector('input[type="checkbox"]');
  if (input) {
    input.checked = !!on;
    var left = (row.querySelector('.sp-late-mode-left') || {}).textContent || '';
    var right = (row.querySelector('.sp-late-mode-right') || {}).textContent || '';
    var prefix = row.getAttribute('data-late-aria-prefix') || 'Opção';
    input.setAttribute('aria-label', prefix + ': ' + (on ? right : left));
  }
};
// ── Game Set Match Scoring Defaults by Sport ──
// DERIVADO da FONTE ÚNICA window.SPORT_RULES (js/views/sport-rules.js, carregado antes deste).
// Regra de uma modalidade mudou/estava errada? Mude LÁ, num lugar só — propaga pra cá (torneio)
// e pro _casualDefaults (casual). Dependência fixa (sem fallback): se não carregou, estoura.
window._sportScoringDefaults = window._sportScoringDefaultsMap();

// v1.4.12: o toggle "Deixar inscritos ficarem de fora" existe em DOIS lugares — o bloco novo
// do configurador (format2-ui, dentro de "Agendamento dos sorteios") e o #liga-fields legado.
// Nunca podem ter o MESMO id (getElementById devolveria um deles ao acaso). Fonte única de
// lookup: o do configurador vence; o legado é fallback.
window._allowSelfDeactEl = function () {
  return document.getElementById('liga-allow-self-deactivation') ||
         document.getElementById('liga-allow-self-deactivation-legacy');
};


// Helper: o torneio já foi sorteado? (usado por checks de compat, ex.: monarch legado).
window._tournamentHasDraw = function(t) {
  if (!t) return false;
  return Number(t && t._nJogos || 0) > 0 ||
         Number(t && t._nPartes && t._nPartes.matches || 0) > 0 ||
         (Array.isArray(t.matches) && t.matches.length > 0) ||
         (Array.isArray(t.rounds) && t.rounds.length > 0) ||
         (Array.isArray(t.groups) && t.groups.length > 0) ||
         (Array.isArray(t.rodadas) && t.rodadas.length > 0);
};

// A mesma janela diária que o planejamento do sorteio lê e confirma. Não há uma
// segunda regra de horários no editor; sem alteração, o campo nem entra no patch.
function _ensureEstimatedBaselines(state) {
  if (state.globalStartBaseline === undefined) state.globalStartBaseline=(document.getElementById('tourn-start-time') || {}).value || '';
  if (state.globalEndBaseline === undefined) state.globalEndBaseline=(document.getElementById('tourn-end-time') || {}).value || '23:59';
}
window._confirmTournamentWindowChange = function (kind) {
  var state=window._estimatedGameHoursState;
  if (!state || state.locked) return;
  _ensureEstimatedBaselines(state);
  var start=(document.getElementById('tourn-start-time') || {}).value || '';
  var end=(document.getElementById('tourn-end-time') || {}).value || '';
  var oldStart=state.globalStartBaseline || '',oldEnd=state.globalEndBaseline || '';
  if (kind==='startTime' && start && oldStart && start!==oldStart) {
    _estimatedGameDays().forEach(function(day){
      var saved=(state.saved?.days || []).find(function(row){return row.day===day;}) || {};
      var current=state.valuesByDay[day] || {};
      if ((current.startTime || saved.startTime || oldStart)===oldStart)
        state.valuesByDay[day]=Object.assign({},current,{startTime:start});
    });
    (state.saved?.categoryWindows || []).forEach(function(row){
      var key=row.category+'\u0000'+row.day;
      if (!Object.prototype.hasOwnProperty.call(state.categoryByKey,key)) state.categoryByKey[key]=Object.assign({},row);
    });
    Object.keys(state.categoryByKey).forEach(function(key){
      var row=state.categoryByKey[key];if(row && row.startTime===oldStart) row.startTime=start;
    });
  }
  if (kind==='endTime' && end && oldEnd && end!==oldEnd) {
    _estimatedGameDays().forEach(function(day){
      var saved=(state.saved?.days || []).find(function(row){return row.day===day;}) || {};
      var current=state.valuesByDay[day] || {};
      if ((current.endTime || saved.endTime || oldEnd)===oldEnd)
        state.valuesByDay[day]=Object.assign({},current,{endTime:end});
    });
    (state.saved?.categoryWindows || []).forEach(function(row){
      var key=row.category+'\u0000'+row.day;
      if (!Object.prototype.hasOwnProperty.call(state.categoryByKey,key)) state.categoryByKey[key]=Object.assign({},row);
    });
    Object.keys(state.categoryByKey).forEach(function(key){
      var row=state.categoryByKey[key];if(row && row.endTime===oldEnd) row.endTime=end;
    });
  }
  if (start) state.globalStartBaseline=start;
  if (end) state.globalEndBaseline=end;
  state.touched=true;
  window._f2RecalcRoundsFromWindow?.();
  window._renderEstimatedGameHours(true);
  window._phaseGridRefreshDraft?.(true);
};
window._applySuggestedEnd=function(button){
  var day=document.getElementById('tourn-end-date'),time=document.getElementById('tourn-end-time');
  if(!day || !time || !/^\d{4}-\d{2}-\d{2}$/.test(button.dataset.endDate || '') || !/^\d{2}:\d{2}$/.test(button.dataset.endTime || ''))return;
  day.value=button.dataset.endDate;time.value=button.dataset.endTime;
  window._confirmTournamentWindowChange('endTime');window._recalcDuration?.();
};
window._addSuggestedDay=function(){
  var day=document.getElementById('tourn-end-date');if(!day || !/^\d{4}-\d{2}-\d{2}$/.test(day.value))return;
  var date=new Date(day.value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+1);
  day.value=date.toISOString().slice(0,10);
  window._confirmTournamentWindowChange('endDate');window._recalcDuration?.();
};
window._clearTournamentDate = function (kind) {
  var date = document.getElementById('tourn-' + kind + '-date');
  var time = document.getElementById('tourn-' + kind + '-time');
  if (!date || date.required || date.disabled || (!date.value && !time?.value)) return;
  const form = date.form;
  const before = window._tournamentEditorSnapshot?.();
  const previous = form?._dateClearEdit;
  const name = document.getElementById('tourn-name')?.value;
  const onlyDates = before != null && form && name === form._backName &&
    (before === form._backBaseline || before === previous?.snapshot);
  date.value = '';
  if (time) time.value = '';
  date.dispatchEvent(new Event('input', { bubbles:true }));
  date.dispatchEvent(new Event('change', { bubbles:true }));
  if (form) {
    form._dateClearEdit = onlyDates ? {
      snapshot: window._tournamentEditorSnapshot(),
      fields: [...new Set([...(before === previous?.snapshot ? previous.fields : []), kind])]
    } : null;
  }
};
function _estimatedGameDays(determinedOnly) {
  var start = (document.getElementById('tourn-start-date') || {}).value || '';
  var end = (document.getElementById('tourn-end-date') || {}).value || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return [];
  var span = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(start + 'T12:00:00Z')) / 86400000) + 1;
  // Dias escolhidos prevalecem em qualquer duração. O intervalo da fase não
  // implica que haverá jogos em todas as datas entre a abertura e o prazo.
  var state = window._estimatedGameHoursState || {};
  var chosen = state.selectedDays || (state.saved && Array.isArray(state.saved.days)
    ? state.saved.days.map(function (item) { return item.day; }) : []);
  var valid = Array.from(new Set(chosen.filter(function (day) {
    return /^\d{4}-\d{2}-\d{2}$/.test(day || '') && day >= start && day <= end;
  }))).sort();
  if (valid.length) return valid;
  // Em uma temporada longa, o início é uma sugestão para o editor, não um dia de jogo já definido.
  if (span > 8) return determinedOnly ? [] : [start];
  var days = [], cursor = start;
  while (cursor <= end) {
    days.push(cursor);
    var next = new Date(cursor + 'T12:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    cursor = next.toISOString().slice(0, 10);
  }
  return days;
}

window._addEstimatedGameDay = function () {
  var input = document.getElementById('estimated-games-add-day');
  var state = window._estimatedGameHoursState;
  if (!input || !state || state.locked) return;
  var start = (document.getElementById('tourn-start-date') || {}).value || '';
  var end = (document.getElementById('tourn-end-date') || {}).value || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.value) || input.value < start || input.value > end) return;
  state.selectedDays = Array.from(new Set(_estimatedGameDays().concat(input.value))).sort();
  state.touched = true;
  window._renderEstimatedGameHours();
};
window._removeEstimatedGameDay = function (day) {
  var state = window._estimatedGameHoursState;
  if (!state || state.locked || _estimatedGameDays().length <= 1) return;
  state.selectedDays = _estimatedGameDays().filter(function (value) { return value !== day; });
  state.touched = true;
  window._renderEstimatedGameHours();
};

window._setEstimatedScheduleMode = function (mode) {
  var state = window._estimatedGameHoursState;
  if (!state || state.locked || (mode !== 'organizer' && mode !== 'participants')) return;
  if (mode === 'participants' && state.saved && state.saved.interleavedPlan) return;
  state.chosenMode = mode;
  if (state.mode === mode) return;
  state.mode = mode;
  state.touched = true;
  window._renderEstimatedGameHours();
};

window._categoryAgendaAutoOnEdit = function (schedule, locked) {
  return locked ? schedule?.autoCourtPriority===true : !schedule || schedule.mode!=='participants';
};

window._renderEstimatedGameHours = function (datesChanged) {
  var mount = document.getElementById('estimated-games-window-days');
  if (!mount) return;
  var state = window._estimatedGameHoursState || (window._estimatedGameHoursState = { saved:null, valuesByDay:{}, categoryByKey:{}, touched:false, locked:false, isNew:true });
  _ensureEstimatedBaselines(state);
  if (datesChanged && !state.locked) state.touched = true;
  var days = _estimatedGameDays();
  var savedDays = state.saved && Array.isArray(state.saved.days) ? state.saved.days : [];
  state.mode = state.chosenMode || state.saved?.mode ||
    (savedDays.length || (!state.locked && _estimatedGameDays(true).length) ? 'organizer' : 'participants');
  var modeToggle = document.getElementById('estimated-games-mode-toggle');
  if (modeToggle) {
    modeToggle.checked = state.mode === 'organizer';
    modeToggle.disabled = !!(state.locked || state.saved && state.saved.interleavedPlan);
  }
  var modeParticipants = document.getElementById('estimated-games-mode-participants');
  var modeOrganizer = document.getElementById('estimated-games-mode-organizer');
  [modeParticipants, modeOrganizer].forEach(function (option) {
    if (!option) return;
    var active = option === (state.mode === 'organizer' ? modeOrganizer : modeParticipants);
    option.classList.toggle('is-active', active);
    option.setAttribute('aria-pressed', active ? 'true' : 'false');
    option.disabled = !!(state.locked || state.saved && state.saved.interleavedPlan);
  });
  var startDate = (document.getElementById('tourn-start-date') || {}).value || '';
  var endDate = (document.getElementById('tourn-end-date') || {}).value || '';
  var multipleDays = days.length>1 || endDate>startDate;
  var gameHoursSection = document.getElementById('estimated-games-window-section');
  if (gameHoursSection) gameHoursSection.style.display = state.mode === 'organizer' && days.length ? '' : 'none';
  if (state.mode === 'participants') {
    state.categoryByKey = {};
    state.courtsByKey = {};
    state.openingsByCategory = {};
    state.distributionByCategory = {};
    state.timingGroups = [];
    state.timingOrders = [];
    mount.innerHTML = '';
    if (typeof window._renderPhaseCallOrder === 'function') window._renderPhaseCallOrder();
    if (typeof window._rbFormRefresh === 'function') window._rbFormRefresh();
    return;
  }
  if (!days.length) {
    mount.innerHTML = '';
    if (typeof window._renderPhaseCallOrder === 'function') window._renderPhaseCallOrder();
    if (typeof window._rbFormRefresh === 'function') window._rbFormRefresh();
    return;
  }
  var saved = (state.saved && Array.isArray(state.saved.days)) ? state.saved.days : [];
  var defaultStart = state.globalStartBaseline || '';
  var defaultEnd = state.globalEndBaseline || '';
  mount.innerHTML = (multipleDays && !state.locked ? '<div class="estimated-games-add" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
    + '<label>Dia com jogos <input id="estimated-games-add-day" type="date" class="form-control" min="' + startDate + '" max="' + endDate + '"></label>'
    + '<button type="button" class="btn btn-secondary" onclick="window._addEstimatedGameDay()">Adicionar dia</button></div>' : '') + days.map(function (day) {
    var existing = state.valuesByDay[day] || saved.find(function (item) { return item && item.day === day; }) || {};
    var start = /^\d{2}:\d{2}$/.test(existing.startTime || '') ? existing.startTime : defaultStart;
    var end = /^\d{2}:\d{2}$/.test(existing.endTime || '') ? existing.endTime : defaultEnd;
    var label = new Date(day + 'T12:00:00').toLocaleDateString('pt-BR', { weekday:'short', day:'2-digit', month:'2-digit' });
    return '<div class="estimated-games-day" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))">'
      + '<strong style="min-width:110px">' + label + '</strong>'
      + '<label>Das <input type="time" class="form-control" style="width:110px;display:inline-block" value="' + start + '" data-day="' + day + '" data-kind="startTime" onchange="window._setEstimatedGameHour(this)"' + (state.locked ? ' disabled' : '') + '></label>'
      + '<label>às <input type="time" class="form-control" style="width:110px;display:inline-block" value="' + end + '" data-day="' + day + '" data-kind="endTime" onchange="window._setEstimatedGameHour(this)"' + (state.locked ? ' disabled' : '') + '></label>'
      + (multipleDays && !state.locked && days.length > 1 ? '<button type="button" class="btn btn-secondary" onclick="window._removeEstimatedGameDay(\'' + day + '\')">Retirar dia</button>' : '')
      + '</div>';
  }).join('');
  var categories=(typeof window._getCreateFormCategoryData==='function' && window._getCreateFormCategoryData().combinedCategories) || [];
  var escSchedule=function(value){return String(value).replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];});};
  var scheduleText=function(key,fallback){var name='scheduleOrder.'+key,value=window._t?.(name);return value && value!==name ? value : fallback;};
  var courtCount=Number((document.getElementById('tourn-court-count') || {}).value || 0);
  var courtText=function(key,fallback){var name='scheduleCourts.'+key,value=window._t?.(name);return value && value!==name ? value : fallback;};
  var automaticCourts=typeof window._categoryGridAutomaticCourts==='function' ? window._categoryGridAutomaticCourts(state) :
    (Object.prototype.hasOwnProperty.call(state,'autoCourtPriority') ? state.autoCourtPriority===true : state.saved?.autoCourtPriority===true || !!state.isNew && !state.saved);
  if (categories.length && typeof window._categoryAllocationGridHtml === 'function') {
    mount.insertAdjacentHTML('beforeend', window._categoryAllocationGridHtml({categories:categories,days:days,courtCount:courtCount,state:state}));
  }
  var openingText=function(key,fallback){var name='scheduleOpening.'+key,value=window._t?.(name);return value && value!==name ? value : fallback;};
  if(!automaticCourts && categories.length && courtCount>0 && courtCount<=128) mount.insertAdjacentHTML('beforeend',
    '<section class="estimated-games-openings" aria-label="'+openingText('title','Reservas de abertura')+'">'
    +'<h4>'+openingText('title','Reservas de abertura')+'</h4><p>'+openingText('hint','Escolha as quadras e o horário das primeiras reservas. Nenhum jogo da categoria começa antes dessa abertura.')+'</p>'
    +categories.map(function(category){
      var encoded=encodeURIComponent(category),own=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
        state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
      return '<div class="estimated-games-opening" data-category="'+encoded+'"><label><input type="checkbox" data-field="enabled" onchange="window._setCategoryOpening(this)"'
        +(own?' checked':'')+(state.locked?' disabled':'')+'> '+escSchedule(category)+'</label>'
        +(own?'<label>'+openingText('day','Dia')+' <select class="form-control" data-field="day" onchange="window._setCategoryOpening(this)"'+(state.locked?' disabled':'')+'>'
          +days.map(function(day){return '<option value="'+day+'"'+(own.day===day?' selected':'')+'>'+day+'</option>';}).join('')+'</select></label>'
          +'<label>'+openingText('time','Início')+' <input type="time" class="form-control" data-field="startTime" value="'+escSchedule(own.startTime)+'" onchange="window._setCategoryOpening(this)"'+(state.locked?' disabled':'')+'></label>'
          +'<details><summary>'+openingText('courts','Quadras da abertura')+'</summary>'
          +Array.from({length:courtCount},function(_,index){var court=index+1;return '<label><input type="checkbox" data-field="court" data-court="'+court+'" onchange="window._setCategoryOpening(this)"'
            +((own.courts || []).includes(court)?' checked':'')+(state.locked?' disabled':'')+'> '+courtText('court','Quadra')+' '+court+'</label>';}).join('')+'</details>':'')+'</div>';
    }).join('')+'</section>');
  if (!state.timingGroups) state.timingGroups=(state.saved?.categoryTimingGroups || []).map(function(group){
    return {day:group.day,align:group.align,categories:group.categories.slice()};
  });
  if(!automaticCourts && categories.length>1) mount.insertAdjacentHTML('beforeend','<section class="estimated-games-timing" aria-label="Alinhamento entre categorias">'
    +'<h4>Início e término juntos</h4><p>Escolha categorias do mesmo dia. A proposta só será válida se os primeiros jogos começarem ou os últimos terminarem no mesmo minuto.</p>'
    +state.timingGroups.map(function(group,index){return '<div class="estimated-games-timing-group" data-index="'+index+'">'
      +'<label>Dia <select class="form-control" data-field="day" onchange="window._setCategoryTimingGroup(this)"'+(state.locked?' disabled':'')+'>'
      +days.map(function(day){return '<option value="'+day+'"'+(group.day===day?' selected':'')+'>'+day+'</option>';}).join('')+'</select></label>'
      +'<label>Relação <select class="form-control" data-field="align" onchange="window._setCategoryTimingGroup(this)"'+(state.locked?' disabled':'')+'>'
      +[['start','Começar juntas'],['end','Terminar juntas'],['both','Começar e terminar juntas']].map(function(option){
        return '<option value="'+option[0]+'"'+(group.align===option[0]?' selected':'')+'>'+option[1]+'</option>';
      }).join('')+'</select></label>'
      +categories.map(function(category){return '<label><input type="checkbox" data-field="category" value="'+encodeURIComponent(category)+'"'
        +(group.categories.includes(category)?' checked':'')+' onchange="window._setCategoryTimingGroup(this)"'+(state.locked?' disabled':'')+'> '+escSchedule(category)+'</label>';}).join('')
      +(state.locked?'':'<button type="button" class="btn btn-secondary" onclick="window._removeCategoryTimingGroup('+index+')">Retirar relação</button>')
      +'</div>';}).join('')
    +(state.locked?'':'<button type="button" class="btn btn-secondary" onclick="window._addCategoryTimingGroup()">Alinhar categorias</button>')
    +'</section>');
  if (!state.timingOrders) state.timingOrders=(state.saved?.categoryTimingOrders || []).map(function(row){
    return {day:row.day,before:row.before,after:row.after,boundary:row.boundary};
  });
  if(!automaticCourts && categories.length>1) mount.insertAdjacentHTML('beforeend','<section class="estimated-games-order" aria-label="'+scheduleText('title','Ordem entre categorias')+'">'
    +'<h4>'+scheduleText('title','Ordem entre categorias')+'</h4><p>'+scheduleText('hint','Defina qual categoria começa ou termina antes de outra no mesmo dia.')+'</p>'
    +state.timingOrders.map(function(row,index){return '<div class="estimated-games-order-row" data-index="'+index+'">'
      +'<label>'+scheduleText('day','Dia')+' <select class="form-control" data-field="day" onchange="window._setCategoryTimingOrder(this)"'+(state.locked?' disabled':'')+'>'
      +days.map(function(day){return '<option value="'+day+'"'+(row.day===day?' selected':'')+'>'+day+'</option>';}).join('')+'</select></label>'
      +[['before',scheduleText('before','Antes')],['after',scheduleText('after','Depois')]].map(function(entry){return '<label>'+entry[1]+' <select class="form-control" data-field="'+entry[0]+'" onchange="window._setCategoryTimingOrder(this)"'+(state.locked?' disabled':'')+'>'
        +categories.map(function(category){return '<option value="'+encodeURIComponent(category)+'"'+(row[entry[0]]===category?' selected':'')+'>'+escSchedule(category)+'</option>';}).join('')+'</select></label>';}).join('')
      +'<label>'+scheduleText('boundary','Comparar')+' <select class="form-control" data-field="boundary" onchange="window._setCategoryTimingOrder(this)"'+(state.locked?' disabled':'')+'>'
      +[['start',scheduleText('start','Primeiro jogo')],['end',scheduleText('end','Último término')],['after_end','Começar após o término']].map(function(entry){return '<option value="'+entry[0]+'"'+(row.boundary===entry[0]?' selected':'')+'>'+entry[1]+'</option>';}).join('')+'</select></label>'
      +(state.locked?'':'<button type="button" class="btn btn-secondary" onclick="window._removeCategoryTimingOrder('+index+')">'+scheduleText('remove','Retirar ordem')+'</button>')
      +'</div>';}).join('')
    +(state.locked?'':'<button type="button" class="btn btn-secondary" onclick="window._addCategoryTimingOrder()">'+scheduleText('add','Definir ordem')+'</button>')
    +'</section>');
  if (state.locked) mount.insertAdjacentHTML('beforeend', '<div style="color:var(--text-muted);font-size:.75rem;margin-top:8px">Agenda já sorteada: estes horários são exibidos sem alterar os jogos publicados.</div>');
  if (typeof window._renderPhaseCallOrder === 'function') window._renderPhaseCallOrder();
  if (typeof window._rbFormRefresh === 'function') window._rbFormRefresh();
};

window._setCategoryGameWindow = function (input) {
  var state = window._estimatedGameHoursState;
  if (!state || state.locked) return;
  var cat = decodeURIComponent(input.dataset.category || ''), day = input.dataset.day || '', key = cat + '\u0000' + day;
  if (!cat || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  if (input.type === 'checkbox') {
    var global = state.valuesByDay[day] || (state.saved && (state.saved.days || []).find(function (item) { return item.day === day; })) || {};
    state.categoryByKey[key] = input.checked ? { category:cat, day:day, startTime:global.startTime || state.globalStartBaseline, endTime:global.endTime || state.globalEndBaseline } : null;
    state.touched = true;
    window._renderEstimatedGameHours();
    if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
    return;
  }
  var current = state.categoryByKey[key] || (state.saved && (state.saved.categoryWindows || []).find(function (item) { return item.category === cat && item.day === day; }));
  if (!current || input.dataset.kind !== 'startTime') return;
  state.categoryByKey[key] = Object.assign({}, current, { [input.dataset.kind]:input.value });
  state.touched = true;
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};

window._setCategoryDistribution = function(input) {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked || !['compact','spread'].includes(input.value)) return;
  var cat=decodeURIComponent(input.dataset.category || '');
  if(!cat) return;
  state.distributionByCategory=state.distributionByCategory || {};
  state.distributionByCategory[cat]=input.value;
  state.touched=true;
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._setCategoryCourts = function(input) {
  var state=window._estimatedGameHoursState,group=input.closest('.estimated-games-category-courts');
  if(!state || state.locked || !group) return;
  var category=decodeURIComponent(group.dataset.category || ''),day=group.dataset.day || '';
  var selected=Array.from(group.querySelectorAll('input[data-court]:checked'),function(row){return Number(row.dataset.court);});
  if(!selected.length){input.checked=true;return;}
  var total=group.querySelectorAll('input[data-court]').length,key=category+'\u0000'+day;
  state.courtsByKey=state.courtsByKey || {};
  state.courtsByKey[key]=selected.length===total ? null : selected;
  if(state.autoCourtsByKey) delete state.autoCourtsByKey[key];
  state.touched=true;
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._setCategoryOpening = function(input) {
  var state=window._estimatedGameHoursState,group=input.closest('.estimated-games-opening');
  if(!state || state.locked || !group) return;
  var category=decodeURIComponent(group.dataset.category || ''),field=input.dataset.field;
  if(!category) return;
  state.openingsByCategory=state.openingsByCategory || {};
  if(field==='enabled') {
    var days=_estimatedGameDays(),day=days[0],dayRow=(state.saved?.days || []).find(function(row){return row.day===day;});
    state.openingsByCategory[category]=input.checked ? {category:category,day:day,
      startTime:state.valuesByDay?.[day]?.startTime || dayRow?.startTime || state.globalStartBaseline,courts:[1]} : null;
    state.touched=true;window._renderEstimatedGameHours();
  } else {
    var row=state.openingsByCategory[category] || (state.saved?.categoryOpenings || []).find(function(item){return item.category===category;});
    if(!row) return;
    row=Object.assign({},row,{courts:Array.isArray(row.courts)?row.courts.slice():[]});
    if(field==='day') row.day=input.value;
    else if(field==='startTime') row.startTime=input.value;
    else if(field==='court') {
      var selected=Array.from(group.querySelectorAll('input[data-field=court]:checked'),function(check){return Number(check.dataset.court);});
      if(!selected.length || selected.length>8){input.checked=!input.checked;return;}
      row.courts=selected;
    } else return;
    state.openingsByCategory[category]=row;state.touched=true;
  }
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._addCategoryTimingGroup = function () {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked) return;
  var days=_estimatedGameDays(),categories=(window._getCreateFormCategoryData?.().combinedCategories || []).slice().sort();
  if(!days.length || categories.length<2 || (state.timingGroups || []).length>=16) return;
  (state.timingGroups || (state.timingGroups=[])).push({day:days[0],align:'start',categories:categories.slice(0,2)});
  state.touched=true;window._renderEstimatedGameHours();
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._removeCategoryTimingGroup = function (index) {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked || !state.timingGroups?.[index]) return;
  state.timingGroups.splice(index,1);state.touched=true;window._renderEstimatedGameHours();
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._setCategoryTimingGroup = function (input) {
  var state=window._estimatedGameHoursState,index=Number(input.closest('[data-index]')?.dataset.index),field=input.dataset.field;
  if(!state || state.locked || !Number.isSafeInteger(index) || !state.timingGroups?.[index]) return;
  var group=state.timingGroups[index];
  if(field==='day') group.day=input.value;
  else if(field==='align') group.align=input.value;
  else if(field==='category') {
    var category=decodeURIComponent(input.value);
    group.categories=input.checked ? Array.from(new Set(group.categories.concat(category))).sort() :
      group.categories.filter(value=>value!==category);
  } else return;
  state.touched=true;
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._addCategoryTimingOrder = function () {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked) return;
  var days=_estimatedGameDays(),categories=(window._getCreateFormCategoryData?.().combinedCategories || []).slice().sort();
  if(!days.length || categories.length<2 || (state.timingOrders || []).length>=32) return;
  (state.timingOrders || (state.timingOrders=[])).push({day:days[0],before:categories[0],after:categories[1],boundary:'start'});
  state.touched=true;window._renderEstimatedGameHours();
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._removeCategoryTimingOrder = function (index) {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked || !state.timingOrders?.[index]) return;
  state.timingOrders.splice(index,1);state.touched=true;window._renderEstimatedGameHours();
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};
window._setCategoryTimingOrder = function (input) {
  var state=window._estimatedGameHoursState,index=Number(input.closest('[data-index]')?.dataset.index),field=input.dataset.field;
  if(!state || state.locked || !Number.isSafeInteger(index) || !state.timingOrders?.[index] ||
    !['day','before','after','boundary'].includes(field)) return;
  state.timingOrders[index][field]=field==='before' || field==='after' ? decodeURIComponent(input.value) : input.value;
  state.touched=true;
  if(window._phaseGridRefreshDraft) window._phaseGridRefreshDraft(true);
};

window._setEstimatedGameHour = function (input) {
  var state = window._estimatedGameHoursState;
  if (!state || state.locked) return;
  var day = input.dataset.day, kind = input.dataset.kind;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (kind !== 'startTime' && kind !== 'endTime')) return;
  var prior = state.valuesByDay[day] || (state.saved?.days || []).find(function(row){return row.day===day;}) || {};
  var oldStart = prior.startTime || state.globalStartBaseline;
  var oldEnd = prior.endTime || state.globalEndBaseline;
  var values = state.valuesByDay[day] || (state.valuesByDay[day] = {});
  values[kind] = input.value;
  Object.keys(state.categoryByKey || {}).forEach(function(key){
    var windowRow=state.categoryByKey[key];
    if (!windowRow || windowRow.day!==day) return;
    if (kind==='startTime' && windowRow.startTime===oldStart) windowRow.startTime=input.value;
    if (kind==='endTime' && windowRow.endTime===oldEnd) windowRow.endTime=input.value;
  });
  (state.saved?.categoryWindows || []).forEach(function(row){
    var key=row.category+'\u0000'+day;
    if (row.day!==day || Object.prototype.hasOwnProperty.call(state.categoryByKey,key)) return;
    state.categoryByKey[key]=Object.assign({},row);
    if (kind==='startTime' && row.startTime===oldStart) state.categoryByKey[key].startTime=input.value;
    if (kind==='endTime' && row.endTime===oldEnd) state.categoryByKey[key].endTime=input.value;
  });
  state.touched = true;
  window._categoryGridRefresh?.();
};

window._readEstimatedGameHours = function () {
  var state = window._estimatedGameHoursState;
  if (!state || state.locked) return null;
  _ensureEstimatedBaselines(state);
  if (state.mode === 'participants') {
    // Um documento legado sem modo poderia ainda gerar horários por inferência
    // da duração. Gravar a escolha exibida mesmo sem tocar no toggle.
    return state.isNew || state.touched || !state.saved || !state.saved.mode
      ? { version:1, mode:'participants', days:[], categoryWindows:[], categoryDistribution:[], categoryCourtLimits:[], categoryTimingGroups:[], categoryTimingOrders:[], categoryCourts:[], categoryOpenings:[], autoCourtPriority:false, categoryPriority:[], categoryAllocation:[] } : null;
  }
  var automatic=Object.prototype.hasOwnProperty.call(state,'autoCourtPriority') ? state.autoCourtPriority===true :
    state.saved?.autoCourtPriority===true || !!state.isNew && !state.saved;
  var currentCats = (typeof window._getCreateFormCategoryData === 'function' && window._getCreateFormCategoryData().combinedCategories) || [];
  var oldWindows = state.saved && Array.isArray(state.saved.categoryWindows) ? state.saved.categoryWindows : [];
  if (oldWindows.some(function (item) { return item && currentCats.indexOf(item.category) < 0; })) state.touched = true;
  var oldDistribution = state.saved && Array.isArray(state.saved.categoryDistribution) ? state.saved.categoryDistribution : [];
  if (oldDistribution.some(function (item) { return item && currentCats.indexOf(item.category) < 0; })) state.touched = true;
  var oldTimingGroups = state.saved && Array.isArray(state.saved.categoryTimingGroups) ? state.saved.categoryTimingGroups : [];
  if (oldTimingGroups.some(function(group){return group.categories?.some(function(category){return !currentCats.includes(category);});}))
    state.touched = true;
  var oldTimingOrders = state.saved && Array.isArray(state.saved.categoryTimingOrders) ? state.saved.categoryTimingOrders : [];
  if (oldTimingOrders.some(function(row){return !currentCats.includes(row.before) || !currentCats.includes(row.after);}))
    state.touched = true;
  var oldCourts=state.saved && Array.isArray(state.saved.categoryCourts) ? state.saved.categoryCourts : [];
  if(oldCourts.some(function(row){return !currentCats.includes(row.category);})) state.touched=true;
  var oldOpenings=state.saved && Array.isArray(state.saved.categoryOpenings) ? state.saved.categoryOpenings : [];
  if(oldOpenings.some(function(row){return !currentCats.includes(row.category);})) state.touched=true;
  if (!state.touched && (state.saved?.mode || state.saved?.days?.length)) return null;
  var days = _estimatedGameDays();
  if (!days.length) return { error:'Informe as datas de início e fim da fase antes de definir os jogos.' };
  var saved = (state.saved && Array.isArray(state.saved.days)) ? state.saved.days : [];
  var defaultStart = state.globalStartBaseline || '';
  var defaultEnd = state.globalEndBaseline || '';
  var result = days.map(function (day) {
    var original = saved.find(function (item) { return item && item.day === day; }) || {};
    var values = state.valuesByDay[day] || {};
    return Object.assign({}, original, { day:day,
      startTime:values.startTime !== undefined ? values.startTime : (original.startTime || defaultStart),
      endTime:values.endTime !== undefined ? values.endTime : (original.endTime || defaultEnd) });
  });
  if (result.some(function (item) { return !/^\d{2}:\d{2}$/.test(item.startTime) || !/^\d{2}:\d{2}$/.test(item.endTime) || item.endTime <= item.startTime; })) {
    return { error:'Em cada dia, o horário final deve ser posterior ao inicial.' };
  }
  var cats = (typeof window._getCreateFormCategoryData === 'function' && window._getCreateFormCategoryData().combinedCategories) || [];
  var savedCats = state.saved && Array.isArray(state.saved.categoryWindows) ? state.saved.categoryWindows : [];
  var categoryWindows = [];
  cats.forEach(function (cat) { days.forEach(function (day) {
    var key = cat + '\u0000' + day;
    var current = Object.prototype.hasOwnProperty.call(state.categoryByKey || {}, key)
      ? state.categoryByKey[key] : savedCats.find(function (item) { return item && item.category === cat && item.day === day; });
    if (current) categoryWindows.push({ category:cat, day:day, startTime:current.startTime, endTime:current.endTime });
  }); });
  var categoryPriority=days.map(function(day){
    var placed=categoryWindows.filter(function(row){return row.day===day;});
    var stored=state.categoryPriorityByDay?.[day] || (state.saved?.categoryPriority || []).find(function(row){return row.day===day;})?.categories;
    var order=Array.isArray(stored) ? stored.filter(function(category){return placed.some(function(row){return row.category===category;});}) : [];
    placed.slice().sort(function(a,b){return cats.indexOf(a.category)-cats.indexOf(b.category);})
      .forEach(function(row){if(!order.includes(row.category))order.push(row.category);});
    return {day:day,categories:order};
  });
  var categoryAllocation=[];
  if (categoryWindows.some(function (item) {
    var global = result.find(function (day) { return day.day === item.day; });
    return !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.startTime || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.endTime || '') ||
      item.startTime >= item.endTime || !global || item.startTime < global.startTime || item.endTime > global.endTime;
  })) return { error:'Cada faixa de categoria deve caber dentro do horário geral do respectivo dia.' };
  var categoryDistribution=cats.flatMap(function(cat){
    var mode=Object.prototype.hasOwnProperty.call(state.distributionByCategory || {},cat)
      ? state.distributionByCategory[cat] : oldDistribution.find(function(row){return row.category===cat;})?.mode;
    if(automatic && !mode){
      var own=categoryWindows.find(function(row){return row.category===cat;});
      mode=(state.saved?.categoryAllocation || []).find(function(row){return row.day===own?.day;})?.mode || 'compact';
    }
    return mode ? [{category:cat,mode:mode}] : [];
  });
  var courtCount=Number((document.getElementById('tourn-court-count') || {}).value || 0);
  var categoryCourtLimits=automatic ? cats.flatMap(function(category){
    var value=state.courtLimitsByCategory?.[category] ??
      (state.saved?.categoryCourtLimits || []).find(function(row){return row.category===category;})?.maxCourts;
    return value===undefined ? [] : [{category:category,maxCourts:Number(value)}];
  }) : [];
  if(categoryCourtLimits.some(function(row){return !Number.isSafeInteger(row.maxCourts) || row.maxCourts<1 || row.maxCourts>courtCount || !Number.isSafeInteger(courtCount) || courtCount<1 || courtCount>128;}))
    return {error:'Revise o limite de quadras das categorias.'};
  var categoryCourts=cats.flatMap(function(cat){return days.flatMap(function(day){
    var key=cat+'\u0000'+day,selected=Object.prototype.hasOwnProperty.call(state.courtsByKey || {},key) ?
      state.courtsByKey[key] : oldCourts.find(function(row){return row.category===cat && row.day===day;})?.courts;
    return selected && selected.length ? [{category:cat,day:day,courts:selected.slice().sort(function(a,b){return a-b;})}] : [];
  });});
  if(!automatic && (oldCourts.some(function(row){return !days.includes(row.day) || !cats.includes(row.category);}) ||
      categoryCourts.some(function(row){return row.courts.length>=courtCount || row.courts.some(function(court){return court<1 || court>courtCount;});}))
    )
    return {error:'Revise as quadras permitidas para cada categoria e dia.'};
  var categoryOpenings=cats.flatMap(function(category){
    var row=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
      state.openingsByCategory[category] : oldOpenings.find(function(item){return item.category===category;});
    return row ? [{category:category,day:row.day,startTime:row.startTime,courts:(Array.isArray(row.courts)?row.courts:[]).slice().sort(function(a,b){return a-b;})}] : [];
  });
  if(!automatic && (oldOpenings.some(function(row){return !cats.includes(row.category);}) || categoryOpenings.length>64 ||
      categoryOpenings.some(function(row){return !days.includes(row.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime) ||
        !row.courts.length || row.courts.length>8 || row.courts.some(function(court){return court<1 || court>courtCount;} );})))
    return {error:'Revise as reservas de abertura das categorias.'};
  var categoryTimingGroups=(state.timingGroups || state.saved?.categoryTimingGroups || []).map(function(group){
    return {day:group.day,align:group.align,categories:group.categories.slice().sort()};
  });
  if(!automatic && categoryTimingGroups.some(function(group){return !days.includes(group.day) || group.categories.length<2 ||
    group.categories.some(function(category){return !cats.includes(category);});}))
    return {error:'Revise o dia e as categorias das relações de início e término.'};
  var categoryTimingOrders=(state.timingOrders || oldTimingOrders).map(function(row){
    return {day:row.day,before:row.before,after:row.after,boundary:row.boundary};
  });
  if(!automatic && categoryTimingOrders.some(function(row){return !days.includes(row.day) || !cats.includes(row.before) ||
    !cats.includes(row.after) || row.before===row.after || !['start','end','after_end'].includes(row.boundary);})) {
    var name='scheduleOrder.invalid',message=window._t?.(name);
    return {error:message && message!==name ? message : 'Revise o dia e as categorias das relações de ordem.'};
  }
  return { version:1, mode:'organizer', days:result, categoryWindows:categoryWindows,
    autoCourtPriority:automatic,categoryPriority:automatic?categoryPriority:[],categoryCourtLimits:categoryCourtLimits,categoryAllocation:categoryAllocation,
    categoryDistribution:categoryDistribution,categoryTimingGroups:automatic?[]:categoryTimingGroups,
    categoryTimingOrders:automatic?[]:categoryTimingOrders,categoryCourts:automatic?[]:categoryCourts,
    categoryOpenings:automatic?[]:categoryOpenings };
};

// Rascunho: captura os controles como estão, inclusive uma agenda ainda incompleta.
// A validação de janelas e quadras continua pertencendo ao pré-sorteio.
window._captureEstimatedGameHoursDraft = function () {
  var state=window._estimatedGameHoursState;
  if(!state || state.locked) return null;
  var draft=JSON.parse(JSON.stringify(state.saved || {}));
  draft.version=1;draft.mode=state.mode || draft.mode || 'participants';
  if(draft.mode!=='organizer') return Object.assign(draft,{days:[],categoryWindows:[],categoryDistribution:[],categoryCourtLimits:[],categoryTimingGroups:[],categoryTimingOrders:[],categoryCourts:[],categoryOpenings:[],autoCourtPriority:false,categoryPriority:[],categoryAllocation:[]});
  var days=typeof window._estimatedGameDays==='function' ? window._estimatedGameDays() : [];
  if(!days.length) days=(draft.days || []).map(function(row){return row.day;});
  draft.days=days.map(function(day){
    var old=(draft.days || []).find(function(row){return row.day===day;}) || {};
    var current=state.valuesByDay?.[day] || {};
    return Object.assign({},old,{day:day,startTime:current.startTime ?? old.startTime ?? state.globalStartBaseline ?? '',
      endTime:current.endTime ?? old.endTime ?? state.globalEndBaseline ?? ''});
  });
  var windows=new Map((draft.categoryWindows || []).map(function(row){return [row.category+'\u0000'+row.day,row];}));
  Object.keys(state.categoryByKey || {}).forEach(function(key){
    var row=state.categoryByKey[key];if(row)windows.set(key,row);else windows.delete(key);
  });
  draft.categoryWindows=Array.from(windows.values()).map(function(row){return {category:row.category,day:row.day,
    startTime:row.startTime || '',endTime:row.endTime || ''};});
  draft.autoCourtPriority=Object.prototype.hasOwnProperty.call(state,'autoCourtPriority') ? state.autoCourtPriority===true :
    draft.autoCourtPriority===true || !!state.isNew && !state.saved;
  if(draft.autoCourtPriority){
    draft.categoryCourtLimits=(window._getCreateFormCategoryData?.().combinedCategories || []).flatMap(function(category){
      var value=state.courtLimitsByCategory?.[category] ??
        (draft.categoryCourtLimits || []).find(function(row){return row.category===category;})?.maxCourts;
      return value===undefined ? [] : [{category:category,maxCourts:Number(value)}];
    });
    draft.categoryPriority=days.map(function(day){
      var rows=draft.categoryWindows.filter(function(row){return row.day===day;});
      var stored=state.categoryPriorityByDay?.[day] || (draft.categoryPriority || []).find(function(row){return row.day===day;})?.categories || [];
      var order=stored.filter(function(category){return rows.some(function(row){return row.category===category;});});
      var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
      rows.slice().sort(function(a,b){return categories.indexOf(a.category)-categories.indexOf(b.category);}).forEach(function(row){if(!order.includes(row.category))order.push(row.category);});
      return {day:day,categories:order};
    });
    draft.categoryDistribution=(window._getCreateFormCategoryData?.().combinedCategories || []).map(function(category){
      var own=draft.categoryWindows.find(function(row){return row.category===category;});
      var mode=state.distributionByCategory?.[category] || (draft.categoryDistribution || []).find(function(row){return row.category===category;})?.mode ||
        (draft.categoryAllocation || []).find(function(row){return row.day===own?.day;})?.mode || 'compact';
      return {category:category,mode:mode};
    });
    draft.categoryAllocation=[];
    draft.categoryCourts=[];draft.categoryOpenings=[];
    draft.categoryTimingGroups=[];draft.categoryTimingOrders=[];delete draft.interleavedPlan;
    return draft;
  }
  draft.categoryPriority=[];draft.categoryCourtLimits=[];draft.categoryAllocation=[];
  var courts=new Map((draft.categoryCourts || []).map(function(row){return [row.category+'\u0000'+row.day,row];}));
  Object.keys(state.courtsByKey || {}).forEach(function(key){
    var value=state.courtsByKey[key];
    if(Array.isArray(value) && value.length){var parts=key.split('\u0000');courts.set(key,{category:parts[0],day:parts[1],courts:value.slice()});}
    else courts.delete(key);
  });
  draft.categoryCourts=Array.from(courts.values());
  var distribution=new Map((draft.categoryDistribution || []).map(function(row){return [row.category,row];}));
  Object.keys(state.distributionByCategory || {}).forEach(function(category){
    var mode=state.distributionByCategory[category];if(mode)distribution.set(category,{category:category,mode:mode});else distribution.delete(category);
  });
  draft.categoryDistribution=Array.from(distribution.values());
  draft.categoryTimingGroups=state.timingGroups || draft.categoryTimingGroups || [];
  draft.categoryTimingOrders=state.timingOrders || draft.categoryTimingOrders || [];
  return draft;
};

window._renderPhaseCallOrder = function () {
  if (typeof window._renderPhaseGridEditor === 'function') window._renderPhaseGridEditor();
};
window._readPhaseCallOrder = function () { return null; };

// Resolve a instância ativa; cópias ocultas não participam da leitura da ficha.
window._createTournamentEditorRoot = function (source) {
  var node = source && (source.currentTarget || source.target || source);
  var panel = node && typeof node.closest === 'function' && node.closest('.modal');
  if (panel && panel.querySelector('#form-create-tournament')) return panel;
  if (typeof document.querySelector === 'function') {
    var route = document.querySelector('#view-container #form-create-tournament');
    if (route) return route.closest('.modal') || route;
    var modal = document.querySelector('#modal-create-tournament.active #form-create-tournament') ||
      document.querySelector('#modal-create-tournament #form-create-tournament');
    if (modal) return modal.closest('.modal') || modal;
  }
  return document;
};
window._createTournamentEditorField = function (root, id) {
  return root && root !== document && typeof root.querySelector === 'function'
    ? root.querySelector('#' + id) : document.getElementById(id);
};

function setupCreateTournamentModal() {
  // A rota move o painel para fora do wrapper modal. Isso não cria outro editor.
  var existingForm = document.getElementById('form-create-tournament');
  if (existingForm && existingForm.dataset?.editorReady === 'true') return;
  window._categoryCapacityLoadGuard = null;
  window._estimatedGameHoursState = null;
  window._phaseCallOrderState = null;
  // Abriu o formulário: esquece a escalação do torneio anterior. Sem isto, abrir "criar" logo
  // depois de editar um torneio só de mulheres esconderia a proporção num torneio sem ninguém.
  window._ctRatioGeneros = null;
  // ═══ RENDER CANÔNICA DE CONFIG DE FASE (v2.6.61) — definida ANTES do template ═══
  // v4.4.x (Camada 2): SÓ existe a Fase 1 (idx 0). O ramo idx>=1 (construtor de fases 2+ /
  // _extraPhases) foi REMOVIDO. Gravam no hidden da Fase 1 (save/load do topo intocados).
  // — Bloco 1: W.O. (ausência) —
  window._phaseWoVal = function(idx) {
    var h = document.getElementById('wo-scope'); return (h && h.value) || 'individual';
  };
  window._setPhaseWo = function(idx, val) {
    var h = document.getElementById('wo-scope'); if (h) h.value = val; var box = document.getElementById('phase-wo-buttons-0'); if (box) box.outerHTML = window._woButtonsHtml(0);
  };
  // v2.6.71: W.O. volta a ser UM toggle único (igual à Fase 1 original): ligado = só o
  // ausente sai (Individual); desligado = time inteiro sai. Render canônica p/ todas as fases.
  window._woButtonsHtml = function(idx) {
    var T = window._t || function(k){ return k; };
    var indiv = window._phaseWoVal(idx) !== 'time';
    var icon = indiv ? '👤' : '👥';
    var title = indiv ? 'Individual' : (T('create.woTeam') || 'Time Inteiro');
    var desc = indiv ? T('create.woIndividualOnDesc') : T('create.woIndividualOffDesc');
    return '<div id="phase-wo-buttons-' + idx + '">'
      + '<div class="toggle-row" style="padding:8px 12px;border-radius:10px;border:1px solid rgba(239,68,68,0.25);background:rgba(239,68,68,0.08);">'
      + '<div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">' + icon + '</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.88rem;">' + title + '</span><div class="toggle-desc" style="font-size:0.72rem;margin-top:2px;">' + desc + '</div></div></div>'
      + '<label class="toggle-switch" style="--toggle-on-bg:#f87171;--toggle-on-glow:rgba(248,113,113,0.3);--toggle-on-border:#f87171;"><input type="checkbox"' + (indiv ? ' checked' : '') + ' onchange="window._setPhaseWo(' + idx + ', this.checked ? \'individual\' : \'time\')"><span class="toggle-slider"></span></label>'
      + '</div></div>';
  };
  // — Bloco 2: Lançamento de Resultados (multi-seleção: organizador/jogadores/árbitro) —
  window._phaseReVal = function(idx) {
    var h = document.getElementById('select-result-entry');
    var raw = (h && h.value) || 'organizer';
    var arr; try { arr = JSON.parse(raw); } catch (e) { arr = raw; }
    if (!Array.isArray(arr)) arr = [arr];
    return arr.length ? arr : ['organizer'];
  };
  window._togglePhaseResultEntry = function(idx, role) {
    var arr = window._phaseReVal(idx);
    var p = arr.indexOf(role);
    if (p !== -1) arr.splice(p, 1); else arr.push(role);
    if (!arr.length) arr = ['organizer']; // nunca tudo-off
    var h = document.getElementById('select-result-entry');
    if (h) h.value = arr.length === 1 ? arr[0] : JSON.stringify(arr);
    var box = document.getElementById('phase-re-buttons-0');
    if (box) box.outerHTML = window._resultEntryButtonsHtml(0);
  };
  window._resultEntryButtonsHtml = function(idx) {
    var T = window._t || function(k){ return k; };
    var val = window._phaseReVal(idx);
    function rowt(role, icon, labelKey, descKey) {
      var on = val.indexOf(role) !== -1;
      return '<div class="toggle-row" style="padding:8px 12px;border-radius:10px;border:1px solid ' + (on ? 'rgba(34,197,94,.65)' : 'var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))') + ';background:' + (on ? 'rgba(34,197,94,.13)' : 'var(--sp-g-255-255-255-003,rgba(255,255,255,0.03))') + ';">'
        + '<div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">' + icon + '</span><div><span style="font-weight:600;color:' + (on ? '#4ade80' : 'var(--text-muted)') + ';font-size:0.88rem;">' + T(labelKey) + '</span><div class="toggle-desc" style="font-size:0.72rem;margin-top:2px;">' + T(descKey) + '</div></div></div>'
        + '<label class="toggle-switch" style="--toggle-on-bg:#22c55e;--toggle-on-glow:rgba(34,197,94,0.3);--toggle-on-border:#22c55e;"><input type="checkbox"' + (on ? ' checked' : '') + ' onchange="window._togglePhaseResultEntry(' + idx + ',\'' + role + '\')"><span class="toggle-slider"></span></label>'
        + '</div>';
    }
    var h = '<div id="phase-re-buttons-' + idx + '" style="display:flex;flex-direction:column;gap:8px;">';
    h += rowt('organizer', '📋', 'create.resultOrg', 'create.resultOrgDesc');
    h += rowt('players', '🏓', 'create.resultPlayersLabel', 'create.resultPlayersDesc');
    h += rowt('referee', '🧑‍⚖️', 'create.resultRefereeLabel', 'create.resultRefereeDesc');
    h += '</div>';
    return h;
  };
  // — Bloco 2b: Classificação (Personalizada × Em blocos) — grava no hidden #elim-ranking-type
  //   da Fase 1 (save `elimRankingType` intacto). Só existe a Fase 1 (idx 0).
  window._phaseRankingVal = function(idx) {
    var h = document.getElementById('elim-ranking-type'); return (h && h.value === 'blocks') ? 'blocks' : 'individual';
  };
  window._setPhaseRankingType = function(idx, val) {
    val = (val === 'blocks') ? 'blocks' : 'individual';
    var h = document.getElementById('elim-ranking-type'); if (h) h.value = val;
    var box = document.getElementById('phase-classif-0'); if (box) box.outerHTML = window._classifModeHtml(0);
  };
  window._classifModeHtml = function(idx) {
    var T = window._t || function(k){ return k; };
    var val = window._phaseRankingVal(idx);
    function btn(v, label) {
      var act = (val === v);
      return '<button type="button" onclick="window._setPhaseRankingType(' + idx + ',\'' + v + '\')" style="flex:1;padding:10px 14px;border-radius:10px;font-size:0.82rem;cursor:pointer;transition:all 0.15s;' + (act ? 'border:2px solid #f87171;background:rgba(248,113,113,0.12);color:var(--sp-c-fca5a5,#fca5a5);font-weight:600;' : 'border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));color:var(--text-main);font-weight:500;') + 'text-align:center;">' + label + '</button>';
    }
    return '<div id="phase-classif-' + idx + '">'
      + (idx === 0 ? '<input type="hidden" id="elim-third-place" value="true"><input type="hidden" id="elim-ranking-type" value="' + val + '">' : '')
      + '<div style="display:flex;gap:8px;">' + btn('individual', T('create.rankingPersonalized')) + btn('blocks', T('create.rankingBlocks')) + '</div>'
      + '<small class="text-muted" style="display:block;margin-top:6px;">' + T('create.rankingTypeHint') + '</small>'
      + '</div>';
  };
  // — Bloco 3: Pontuação Avançada (GSM) da Fase 1. idx 0 = IDs sem sufixo (save/load/motor
  //   intactos). Construtor de fases 2+ removido (Camada 2) — só existe a Fase 1. —
  // Fonte ÚNICA dos valores/estados SUGERIDOS da Pontuação Avançada. O render (`row`) e o
  // reset (`_resetAdvScoring`) leem daqui — sem drift. `_applyLive` é o default do toggle
  // "Aplicar pontos de placar ao vivo".
  var _ADV_SCORING_DEFAULTS = {
    participation:  { value: 150,  enabled: true },
    match_won:      { value: 150,  enabled: true },
    game_won:       { value: 50,   enabled: true },
    game_lost:      { value: -20,  enabled: true },
    tiebreak_point: { value: 2,    enabled: true },
    wo_penalty:     { value: -100, enabled: true },
    killing_point:  { value: 10,   enabled: false },
    point_scored:   { value: 1,    enabled: false },
    _applyLive: true
  };
  window._ADV_SCORING_DEFAULTS = _ADV_SCORING_DEFAULTS;
  window._advScoringHtml = function(idx, initialDisplay, advData) {
    var T = window._t || function(k){ return k; };
    var s = idx === 0 ? '' : ('-' + idx);
    var disp = initialDisplay || 'none';
    var cats = (advData && advData.categories) || null;
    var enabledOn = !!(advData && advData.enabled);
    var applyLiveOn = !advData || advData.applyLiveScoring !== false;
    function row(key, label, desc, val, checked) {
      // Default canônico do mapa (fonte única); o arg literal só serve de fallback.
      var _d = _ADV_SCORING_DEFAULTS[key];
      if (_d) { val = _d.value; checked = _d.enabled; }
      if (cats && cats[key]) { checked = !!cats[key].enabled; val = (cats[key].value != null ? cats[key].value : val); }
      return '<div class="adv-row" data-adv-key="' + key + '" style="display:flex; align-items:center; gap:10px; padding:8px 10px; background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:8px;">'
        + '<label class="toggle-switch toggle-sm" style="flex-shrink:0;"><input type="checkbox" class="adv-enabled"' + (checked ? ' checked' : '') + '><span class="toggle-slider"></span></label>'
        + '<div style="flex:1; min-width:0;"><div style="font-size:0.82rem; font-weight:600;">' + T(label) + '</div><div style="font-size:0.68rem; color:var(--text-muted);">' + T(desc) + '</div></div>'
        + '<input type="number" class="adv-value form-control" value="' + val + '" style="width:70px; flex-shrink:0; text-align:center; padding:4px 6px; font-size:0.85rem;">'
        + '</div>';
    }
    var h = '<div id="adv-scoring-section' + s + '" style="display:' + disp + '; background: rgba(251,191,36,0.06); border: 1px solid rgba(251,191,36,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">';
    h += '<div class="toggle-row" style="padding:0; margin-bottom:10px;">';
    h += '<div class="toggle-row-label"><span style="font-size:0.85rem;font-weight:700;color:var(--sp-c-fbbf24,#fbbf24);">💯 ' + T('create.advScoringTitle') + '</span><div style="font-size:0.72rem;color:var(--text-muted);margin-top:2px;">' + T('create.advScoringDesc') + '</div></div>';
    h += '<label class="toggle-switch toggle-sm"><input type="checkbox" id="adv-scoring-enabled' + s + '"' + (enabledOn ? ' checked' : '') + ' onchange="window._onAdvScoringToggle(' + idx + ')"><span class="toggle-slider"></span></label>';
    h += '</div>';
    h += '<div id="adv-scoring-body' + s + '" style="display:' + (enabledOn ? 'block' : 'none') + '; margin-top:12px;">';
    h += '<div style="display:flex; justify-content:flex-end; margin-bottom:8px;"><button type="button" onclick="window._resetAdvScoring(' + idx + ')" style="padding:5px 12px; border-radius:8px; border:1px solid rgba(251,191,36,0.35); background:rgba(251,191,36,0.1); color:var(--sp-c-fbbf24,#fbbf24); font-size:0.74rem; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:5px;">↺ ' + T('create.advResetBtn') + '</button></div>';
    h += '<p style="font-size:0.7rem; color:var(--sp-c-10b981,#10b981); font-weight:600; text-transform:uppercase; letter-spacing:1px; margin:0 0 8px;">' + T('create.advScoringGroupA') + '</p>';
    h += '<div style="display:flex; flex-direction:column; gap:6px; margin-bottom:14px;">';
    h += row('participation', 'create.advParticipation', 'create.advParticipationDesc', '150', true);
    h += row('match_won', 'create.advMatchWon', 'create.advMatchWonDesc', '150', true);
    h += row('game_won', 'create.advGameWon', 'create.advGameWonDesc', '50', true);
    h += row('game_lost', 'create.advGameLost', 'create.advGameLostDesc', '-20', true);
    h += row('tiebreak_point', 'create.advTiebreakPoint', 'create.advTiebreakPointDesc', '2', true);
    h += row('wo_penalty', 'create.advWoPenalty', 'create.advWoPenaltyDesc', '-100', true);
    h += '</div>';
    h += '<p style="font-size:0.7rem; color:var(--sp-c-f87171,#f87171); font-weight:600; text-transform:uppercase; letter-spacing:1px; margin:0 0 8px;">' + T('create.advScoringGroupB') + '</p>';
    h += '<div style="font-size:0.7rem; color:var(--text-muted); margin-bottom:8px; padding:6px 10px; background:rgba(248,113,113,0.06); border-radius:6px; border-left:2px solid #f87171;">ⓘ ' + T('create.advScoringGroupBWarn') + '</div>';
    h += '<div style="display:flex; align-items:center; gap:10px; padding:9px 11px; background:rgba(248,113,113,0.08); border:1px solid rgba(248,113,113,0.25); border-radius:8px; margin-bottom:8px;">';
    h += '<label class="toggle-switch toggle-sm" style="flex-shrink:0;"><input type="checkbox" id="adv-apply-live' + s + '"' + (applyLiveOn ? ' checked' : '') + ' onchange="window._onAdvApplyLiveToggle(' + idx + ')"><span class="toggle-slider"></span></label>';
    h += '<div style="flex:1; min-width:0;"><div style="font-size:0.82rem; font-weight:700; color:var(--sp-c-f87171,#f87171);">' + T('create.advApplyLive') + '</div><div style="font-size:0.68rem; color:var(--text-muted);">' + T('create.advApplyLiveDesc') + '</div></div>';
    h += '</div>';
    h += '<div style="display:flex; flex-direction:column; gap:6px;">';
    h += row('killing_point', 'create.advKillingPoint', 'create.advKillingPointDesc', '10', false);
    h += row('point_scored', 'create.advPointScored', 'create.advPointScoredDesc', '1', false);
    h += '</div>';
    h += '<div style="font-size:0.7rem; color:var(--text-muted); margin-top:10px; font-style:italic;">' + T('create.advScoringFloorNote') + '</div>';
    h += '</div></div>';
    return h;
  };
  // Lê a Pontuação Avançada de uma fase a partir do DOM (idx 0 = Fase 1; idx>=1 = extra).
  window._readAdvScoring = function(idx) {
    var s = idx === 0 ? '' : ('-' + idx);
    var enEl = document.getElementById('adv-scoring-enabled' + s);
    if (!enEl) return null;
    var catsObj = {};
    Array.prototype.forEach.call(document.querySelectorAll('#adv-scoring-body' + s + ' .adv-row'), function(row){
      var key = row.dataset.advKey; if (!key) return;
      var en = row.querySelector('.adv-enabled'); var val = row.querySelector('.adv-value');
      catsObj[key] = { enabled: !!(en && en.checked), value: val ? (parseInt(val.value, 10) || 0) : 0 };
    });
    var apply = document.getElementById('adv-apply-live' + s);
    return { enabled: !!enEl.checked, categories: catsObj, applyLiveScoring: apply ? !!apply.checked : true };
  };
  // Restaura os VALORES/estados sugeridos da Pontuação Avançada (sem mexer no toggle mestre
  // "Sistema de Pontos Avançado" — isso é a escolha de usar ou não o sistema).
  window._resetAdvScoring = function(idx) {
    var T = window._t || function(k){ return k; };
    var s = idx === 0 ? '' : ('-' + idx);
    var body = document.getElementById('adv-scoring-body' + s);
    if (!body) return;
    Array.prototype.forEach.call(body.querySelectorAll('.adv-row'), function(rw){
      var key = rw.dataset.advKey; var d = _ADV_SCORING_DEFAULTS[key]; if (!d) return;
      var en = rw.querySelector('.adv-enabled'); var val = rw.querySelector('.adv-value');
      if (en) en.checked = !!d.enabled;
      if (val) val.value = d.value;
    });
    var apply = document.getElementById('adv-apply-live' + s);
    if (apply) apply.checked = _ADV_SCORING_DEFAULTS._applyLive !== false;
    if (window.showNotification) window.showNotification('💯 ' + T('create.advResetBtn'), T('create.advResetToast'), 'success');
  };
  if (!document.getElementById('modal-create-tournament')) {
    const modalHtml = `
      <div class="modal-overlay" id="modal-create-tournament">
        <div class="modal" style="max-width: 800px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 16px; max-height: 90%; overflow-y: auto; overflow-x: hidden;">
          <!-- Back header placeholder — populated by _renderBackHeader + action buttons in setupCreateTournamentModal -->
          <div id="create-tournament-header-host"></div>
          <h2 id="create-modal-title" style="display:none;">${_t('create.modalTitle')}</h2>
          <div class="modal-body" style="padding: 1.5rem; color: var(--text-main); overflow-x: hidden; max-width: 100%; box-sizing: border-box;">
            <form id="form-create-tournament" onsubmit="event.preventDefault();" style="max-width: 100%; overflow-x: hidden;">
              <input type="hidden" id="edit-tournament-id">

              <!-- Nome e Modalidade -->
              <div class="mb-3" style="display:flex;flex-direction:column;gap:12px;min-width:0;">
                <div class="form-group full-width">
                  <label class="form-label">${_t('create.nameLabel')}</label>
                  <input type="text" class="form-control" id="tourn-name" placeholder="Ex: Copa de Inverno 2026" required oninput="window._refreshCoverPreview()">
                </div>
                <div id="tournament-template-shortcuts" aria-label="Modelos de torneio salvos" style="display:none;gap:8px;flex-wrap:wrap;align-items:center;"></div>
                <label id="tourn-test-mode-row" class="form-group full-width" style="display:none;align-items:center;gap:10px;cursor:pointer;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.15);">
                  <span class="toggle-switch" style="--toggle-on-bg:#16a34a;--toggle-on-glow:rgba(34,197,94,.35);--toggle-on-border:#4ade80;">
                    <input type="checkbox" role="switch" id="tourn-test-mode" aria-label="Ativar modo de teste" onchange="window._syncTournamentTestMode(true)">
                    <span class="toggle-slider"></span>
                  </span>
                  <span id="tourn-test-mode-state">Teste desativado · produção</span>
                </label>
                <label id="tourn-preserve-draw-row" class="form-group full-width" style="display:none;align-items:center;gap:10px;cursor:pointer;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.15);">
                  <span class="toggle-switch" style="--toggle-on-bg:#16a34a;--toggle-on-glow:rgba(34,197,94,.35);--toggle-on-border:#4ade80;">
                    <input type="checkbox" role="switch" id="tourn-preserve-draw" aria-label="Preservar sorteio ao resetar teste" onchange="window._syncTournamentTestMode()">
                    <span class="toggle-slider"></span>
                  </span>
                  <span id="tourn-preserve-draw-state">Preservar sorteio</span>
                </label>
                <div class="form-group full-width">
                  <label class="form-label">${_t('create.sportLabel')}</label>
                  <!-- Hidden select for backward compatibility -->
                  <!-- ⛔ 2.0.96 · O EMOJI É ROTULO, NUNCA VALOR. Estas opcoes nao tinham atributo value,
     entao o valor ERA o texto — com o emoji — e era isso que ia pro banco. MEDIDO na base
     real: "Beach Tennis" (27) e "(emoji) Beach Tennis" (7) convivendo como se fossem
     modalidades DIFERENTES, o que quebra todo filtro por modalidade. Ordem do dono:
     _"por isso que nao deixo as pessoas escreverem livremente as modalidades. usam botoes
     que devem padronizar isso sempre"_ — o botao padronizava a string ERRADA.
     O valor canonico e o de window.SPORT_LIST (js/views/sport-rules.js).
     ⛔ SEM CRASE NESTE COMENTARIO: ele vive dentro de template literal; crase aqui
     derruba a tela inteira (ja aconteceu — feedback_crase_em_template_literal). -->
                  <select class="form-control" id="select-sport" onchange="window._onSportChange()" style="display:none;">
                    <option value="Beach Tennis">🎾 Beach Tennis</option>
                    <option value="Pickleball">🥒 Pickleball</option>
                    <option value="Tênis">🎾 Tênis</option>
                    <option value="Tênis de Mesa">🏓 Tênis de Mesa</option>
                    <option value="Padel">🏸 Padel</option>
                    <option value="Vôlei de Praia">🏐 Vôlei de Praia</option>
                    <option value="Futevôlei">⚽ Futevôlei</option>
                  </select>
                  <div id="sport-buttons" style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="sport-btn sport-btn-active" data-sport="Beach Tennis" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid #fbbf24;background:rgba(251,191,36,0.15);color:var(--sp-c-fbbf24,#fbbf24);font-weight:600;">${(window._sportIcon && window._sportIcon('Beach Tennis')) || '🎾'} Beach Tennis</button>
                    <button type="button" class="sport-btn" data-sport="Pickleball" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Pickleball')) || '🥒'} Pickleball</button>
                    <button type="button" class="sport-btn" data-sport="Tênis" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Tênis')) || '🎾'} Tênis</button>
                    <button type="button" class="sport-btn" data-sport="Tênis de Mesa" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Tênis de Mesa')) || '🏓'} Tênis de Mesa</button>
                    <button type="button" class="sport-btn" data-sport="Padel" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Padel')) || '🏸'} Padel</button>
                    <button type="button" class="sport-btn" data-sport="Vôlei de Praia" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Vôlei de Praia')) || '🏐'} Vôlei de Praia</button>
                    <button type="button" class="sport-btn" data-sport="Futevôlei" onclick="window._selectSport(this)" style="padding:6px 12px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;">${(window._sportIcon && window._sportIcon('Futevôlei')) || '⚽'} Futevôlei</button>
                  </div>
                </div>
              </div>

              <details id="tv-personalization" class="sp-disclosure" style="margin:0 0 1rem;border:1px solid #818cf8;border-radius:12px;padding:0.75rem;background:rgba(99,102,241,.07);">
                <summary style="cursor:pointer;color:var(--text-main);font-weight:800;font-size:1rem;">🎨 Personalização</summary>
              <!-- Logo do Torneio -->
              <div id="logo-section" style="background: rgba(99,102,241,0.06); border: 1px solid rgba(99,102,241,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-a5b4fc,#a5b4fc); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.logoSection')}</p>
                <div style="display:flex;flex-direction:column;align-items:center;gap:10px;">
                  <div id="logo-preview" style="width:min(200px,100%); height:200px; max-width:100%; border-radius:16px; border:2px dashed rgba(99,102,241,0.3); display:flex; align-items:center; justify-content:center; overflow:hidden; background:var(--sp-g-0-0-0-02,rgba(0,0,0,0.2));">
                    <span style="font-size: 0.7rem; color: var(--text-muted); text-align: center; padding: 4px;">${_t('create.noLogo')}</span>
                  </div>
                  <div style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;max-width:100%;">
                    <button type="button" onclick="window._generateTournamentLogo()" style="padding:7px 10px;border-radius:10px;border:1px solid rgba(99,102,241,0.3);background:rgba(99,102,241,0.15);color:var(--sp-c-a5b4fc,#a5b4fc);font-size:0.8rem;font-weight:600;cursor:pointer;white-space:nowrap;">
                      🎨 ${_t('create.genLogo')}
                    </button>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" onclick="window._generateTournamentLogo()" title="Regerar logo" style="padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(99,102,241,0.2); background: rgba(99,102,241,0.08); color: var(--sp-c-a5b4fc,#a5b4fc); font-size: 0.8rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(99,102,241,0.18)'" onmouseout="this.style.background='rgba(99,102,241,0.08)'">
                        🔄
                      </button>
                      <button type="button" id="btn-logo-lock" onclick="window._toggleLogoLock()" title="Travar logo (não regera ao salvar)" style="padding: 8px 10px; border-radius: 10px; border: 1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1)); background: var(--sp-g-255-255-255-005,rgba(255,255,255,0.05)); color: var(--text-muted); font-size: 0.8rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">
                        🔓
                      </button>
                      <button type="button" onclick="window._downloadTournamentLogo()" title="Baixar logo" style="padding: 8px 10px; border-radius: 10px; border: 1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1)); background: var(--sp-g-255-255-255-005,rgba(255,255,255,0.05)); color: var(--text-muted); font-size: 0.8rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">
                        ⬇️
                      </button>
                      <button type="button" onclick="document.getElementById('logo-file-input').click()" title="Upload de arquivo" style="padding: 8px 10px; border-radius: 10px; border: 1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1)); background: var(--sp-g-255-255-255-005,rgba(255,255,255,0.05)); color: var(--text-muted); font-size: 0.8rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">
                        📁
                      </button>
                      <button type="button" onclick="window._clearTournamentLogo(true)" title="Remover logo" style="padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(239,68,68,0.2); background: rgba(239,68,68,0.08); color: var(--sp-c-f87171,#f87171); font-size: 0.8rem; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(239,68,68,0.15)'" onmouseout="this.style.background='rgba(239,68,68,0.08)'">
                        ✕
                      </button>
                    </div>
                    <input type="hidden" id="tourn-logo-locked" value="">
                    <input type="file" id="logo-file-input" accept="image/*" style="display:none;" onchange="window._handleLogoUpload(event)">
                    <input type="hidden" id="tourn-logo-data" value="">
                  </div>
                </div>
                <!-- Forma do logo: 1 slider contínuo. Direita = quadrado;
                     arrastando pra esquerda arredonda as arestas até virar um
                     círculo perfeito no extremo esquerdo. -->
                <div id="logo-shape-row" style="margin-top:14px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.7rem; color:var(--text-muted); margin-bottom:5px;">
                    <span>⚫ Círculo</span>
                    <span style="font-weight:600;">Forma do logo</span>
                    <span>Quadrado ⬛</span>
                  </div>
                  <input type="range" id="logo-forma-range" min="0" max="50" value="36" oninput="window._setLogoForma(this.value)" style="width:100%; accent-color:#6366f1;">
                  <input type="hidden" id="tourn-logo-shape" value="square">
                  <input type="hidden" id="tourn-logo-radius" value="14">
                  <input type="hidden" id="tourn-logo-aspect" value="1">
                </div>
              </div>

              <!-- Fundo do torneio: foto OU cor/gradiente, nunca uma foto do local. -->
              <div id="cover-section" style="background: rgba(99,102,241,0.06); border: 1px solid rgba(99,102,241,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.35rem; font-size: 0.8rem; color: var(--sp-c-a5b4fc,#a5b4fc); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">🎨 Fundo do torneio</p>
                <p style="margin: 0 0 0.7rem; font-size: 0.72rem; color: var(--text-muted); line-height: 1.35;">Escolha uma foto ou uma cor. Sem foto, o torneio usa uma cor sólida neutra; o gradiente é opcional e tem duas cores e direção livre.</p>
                <input type="hidden" id="tourn-cover-mode" value="color">
                <div role="group" aria-label="Tipo de fundo" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:0.8rem;">
                  <button type="button" id="cover-mode-color" onclick="window._chooseCoverMode('color')" style="padding:8px 14px;border-radius:10px;border:1px solid #818cf8;background:#3730a3;color:#fff;font-size:0.8rem;font-weight:700;cursor:pointer;">🎨 Cor</button>
                  <button type="button" id="cover-mode-photo" onclick="window._chooseCoverMode('photo')" style="padding:8px 14px;border-radius:10px;border:1px solid rgba(99,102,241,0.35);background:rgba(99,102,241,0.1);color:var(--sp-c-e2e8f0,#e2e8f0);font-size:0.8rem;font-weight:700;cursor:pointer;">🖼️ Foto</button>
                </div>
                <label style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 0.8rem;color:var(--text-main);font-size:0.8rem;font-weight:700;">Cor do título do torneio
                  <input type="color" id="tourn-title-color" value="#ffffff" aria-label="Cor do título do torneio" oninput="window._syncTitleColorFromPicker()" style="width:40px;height:36px;padding:2px;border:1px solid var(--text-muted);border-radius:7px;background:var(--bg-card);cursor:pointer;">
                </label>
                <div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin:0 0 0.8rem;padding:0.75rem;border:1px solid var(--border-color);border-radius:10px;">
                  <div style="display:grid;justify-items:center;gap:5px;"><strong style="font-size:.76rem;">Roda de cor do título</strong><button type="button" id="title-hue-wheel" aria-label="Escolher a cor do título na roda: clique ou arraste" onpointerdown="window._pickTitleHue(event)" style="width:116px;height:116px;border-radius:50%;border:3px solid var(--text-bright);background:conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);box-shadow:inset 0 0 0 23px var(--bg-card);cursor:crosshair;position:relative;touch-action:none;user-select:none;"><span id="title-hue-wheel-marker" aria-hidden="true" style="position:absolute;left:calc(50% - 6px);top:calc(50% - 6px);width:12px;height:12px;border:2px solid white;border-radius:50%;box-shadow:0 0 0 1px #111;"></span></button></div>
                  <div style="display:grid;gap:9px;flex:1 1 140px;max-width:260px;">
                    <label style="font-size:.74rem;color:var(--text-main);">Saturação <input type="range" id="tourn-title-saturation" min="0" max="100" value="0" oninput="window._syncTitleColorFromHsl()" style="width:100%;accent-color:#818cf8;"></label>
                    <label style="font-size:.74rem;color:var(--text-main);">Luminosidade <input type="range" id="tourn-title-lightness" min="0" max="100" value="100" oninput="window._syncTitleColorFromHsl()" style="width:100%;accent-color:#818cf8;"></label>
                    <input type="hidden" id="tourn-title-hue" value="0">
                  </div>
                </div>
                <div id="cover-color-controls" style="margin:0 0 0.8rem;padding:0.85rem;border-radius:12px;background:rgba(15,23,42,0.55);border:1px solid rgba(129,140,248,0.22);">
                  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:0.8rem;">
                    <button type="button" id="cover-color-target-1" onclick="window._selectCoverColorTarget(1)" style="display:flex;align-items:center;gap:7px;padding:7px 10px;border-radius:9px;border:2px solid #818cf8;background:rgba(99,102,241,.18);color:var(--text-main);font-weight:800;cursor:pointer;">Cor 1 <input aria-label="Cor 1" type="color" id="tourn-cover-color" value="#1f2937" oninput="window._syncCoverColorFromPicker()" style="width:30px;height:28px;padding:0;border:0;background:none;cursor:pointer;"></button>
                    <button type="button" id="cover-color-target-2" onclick="window._selectCoverColorTarget(2)" style="display:flex;align-items:center;gap:7px;padding:7px 10px;border-radius:9px;border:1px solid #475569;background:rgba(255,255,255,.04);color:var(--text-main);font-weight:800;cursor:pointer;">Cor 2 <input aria-label="Cor 2" type="color" id="tourn-cover-gradient-color" value="#0f172a" oninput="window._syncCoverColorFromPicker(2)" style="width:30px;height:28px;padding:0;border:0;background:none;cursor:pointer;"></button>
                    <label style="display:flex;align-items:center;gap:7px;min-height:34px;font-size:0.78rem;font-weight:800;color:var(--text-main);cursor:pointer;"><input type="checkbox" id="tourn-cover-gradient-enabled" onchange="window._refreshCoverPreview()"> Usar gradiente</label>
                  </div>
                  <div style="display:grid;grid-template-columns:minmax(172px,1fr) minmax(172px,1fr);gap:18px;align-items:start;max-width:520px;">
                    <div style="display:grid;justify-items:center;gap:7px;"><strong style="font-size:.76rem;">Roda de cores</strong><button type="button" id="cover-hue-wheel" aria-label="Escolher matiz na roda de cores: clique ou arraste" onpointerdown="window._pickCoverHue(event)" style="width:142px;height:142px;border-radius:50%;border:3px solid #e2e8f0;background:conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00);box-shadow:inset 0 0 0 28px rgba(15,23,42,.96),0 3px 14px rgba(0,0,0,.3);cursor:crosshair;position:relative;touch-action:none;user-select:none;"><span id="cover-hue-wheel-marker" aria-hidden="true" style="position:absolute;left:calc(50% - 6px);top:2px;width:12px;height:12px;border:2px solid white;border-radius:50%;box-shadow:0 0 0 1px #111;"></span></button><span id="cover-hue-wheel-value" style="font-size:.75rem;color:var(--text-muted);">Matiz 215°</span></div>
                    <div style="display:grid;justify-items:center;gap:7px;"><strong style="font-size:.76rem;">Direção e mistura do gradiente</strong><button type="button" id="cover-angle-wheel" aria-label="Arraste ao redor para mudar o ângulo e para dentro ou fora para ajustar a proporção das cores" onpointerdown="window._pickCoverAngle(event)" style="width:142px;height:142px;border-radius:50%;border:3px solid #818cf8;box-shadow:0 3px 14px rgba(0,0,0,.3);cursor:crosshair;position:relative;touch-action:none;user-select:none;overflow:hidden;"><span id="cover-angle-wheel-axis" aria-hidden="true" style="position:absolute;left:calc(50% - 2px);bottom:50%;width:4px;height:36px;background:white;border-radius:4px;transform-origin:bottom center;box-shadow:0 0 0 1px #111;"></span><span id="cover-angle-wheel-marker" aria-hidden="true" style="position:absolute;width:14px;height:14px;background:white;border:2px solid #111;border-radius:50%;box-shadow:0 0 0 1px white;"></span><span style="position:absolute;left:calc(50% - 23px);top:calc(50% - 13px);width:46px;height:26px;display:grid;place-items:center;border-radius:12px;background:#172554;color:#fff;font-weight:900;font-size:.72rem;font-variant-numeric:tabular-nums;"><span id="tourn-cover-angle-value">135°</span></span></button><label style="font-size:.74rem;color:var(--text-muted);">Ângulo <input type="number" id="tourn-cover-gradient-angle-number" min="0" max="360" value="135" oninput="window._syncCoverAngle(this.value)" style="width:65px;padding:5px 7px;border-radius:7px;background:#0f172a;color:var(--text-bright);border:1px solid #475569;"></label><label style="font-size:.74rem;color:var(--text-muted);">Proporção <input type="range" id="tourn-cover-gradient-balance" min="10" max="90" value="50" oninput="window._syncCoverBalance(this.value)" style="width:110px;vertical-align:middle;accent-color:#818cf8;"> <span id="tourn-cover-balance-value">50% / 50%</span></label><label style="font-size:.74rem;color:var(--text-muted);">Largura da mistura <input type="range" id="tourn-cover-gradient-blend" min="0" max="100" value="30" data-explicit="1" oninput="window._syncCoverBlend(this.value)" style="width:110px;vertical-align:middle;accent-color:#818cf8;"> <span id="tourn-cover-blend-value">30%</span></label><input type="hidden" id="tourn-cover-gradient-angle" value="135"></div>
                  </div>
                  <div style="display:grid;grid-template-columns:repeat(2,minmax(130px,1fr));gap:8px;margin-top:.85rem;max-width:520px;">
                    <label style="font-size:.72rem;color:var(--text-muted);">Saturação <input type="range" id="tourn-cover-saturation" min="0" max="100" value="27" oninput="window._syncCoverColorFromHsl()" style="width:100%;accent-color:#818cf8;"></label>
                    <label style="font-size:.72rem;color:var(--text-muted);">Luminosidade <input type="range" id="tourn-cover-lightness" min="0" max="100" value="17" oninput="window._syncCoverColorFromHsl()" style="width:100%;accent-color:#818cf8;"></label>
                    <input type="hidden" id="tourn-cover-hue" value="215">
                  </div>
                </div>
                <div id="cover-photo-controls" style="display:none;">
                <div style="margin:0 0 0.75rem;padding:0.65rem 0.75rem;border-radius:8px;background:rgba(59,130,246,0.08);border:1px solid rgba(96,165,250,0.22);font-size:0.7rem;line-height:1.45;color:var(--text-muted);">
                  <strong>Arquivo:</strong> JPG, PNG ou WebP, até 12 MB.<br>
                  <strong>Melhor resultado:</strong> envie 2000 × 1000 px (proporção 2:1) ou maior; a capa final é otimizada para 1000 × 500 px.<br>
                  <strong>Importante:</strong> desktop/tablet mostram a área 2:1; no celular em pé aparece principalmente a faixa central 3:4. Deixe nomes e logos nessa faixa central.
                </div>
                </div>
                <div id="cover-preview" style="width: 100%; max-width: 300px; aspect-ratio: 2/1; border-radius: 12px; border: 2px dashed rgba(99,102,241,0.3); display: flex; align-items: center; justify-content: center; overflow: hidden; background: var(--sp-g-0-0-0-02,rgba(0,0,0,0.2)); background-size: cover; background-position: center; margin-bottom: 8px;">
                  <span id="cover-placeholder" style="display:none;">Prévia do fundo</span>
                  <strong id="cover-title-preview" style="font-size:1rem;color:#fff;text-shadow:0 1px 3px #000;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Título do torneio</strong>
                </div>
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                  <button type="button" id="btn-cover-choose" onclick="document.getElementById('cover-file-input').click()" style="display:none;padding: 8px 16px; border-radius: 10px; border: 1px solid rgba(99,102,241,0.3); background: rgba(99,102,241,0.15); color: var(--sp-c-a5b4fc,#a5b4fc); font-size: 0.8rem; font-weight: 600; cursor: pointer;">🖼️ Escolher foto</button>
                  <button type="button" id="btn-cover-clear" onclick="window._clearCoverPhoto()" title="Voltar para a cor de fundo" style="padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(239,68,68,0.2); background: rgba(239,68,68,0.08); color: var(--sp-c-f87171,#f87171); font-size: 0.8rem; cursor: pointer; display: none;">✕ Remover foto</button>
                </div>
                <input type="file" id="cover-file-input" accept="image/jpeg,image/png,image/webp" style="display:none;" onchange="window._handleCoverUpload(event)">
                <input type="hidden" id="tourn-cover-data" value="">
              </div>
              <details class="sp-date-color-editor" style="margin:0 0 1rem;padding:12px;border:1px solid rgba(96,165,250,.35);border-radius:12px;background:rgba(96,165,250,.07);">
                <summary style="font-weight:800;cursor:pointer;">🎨 ${_t('create.dateCardAppearance')}</summary>
                <p style="font-size:.78rem;color:var(--text-muted);margin:9px 0;">${_t('create.dateCardAppearanceHint')}</p>
                <div class="sp-date-color-inputs" style="display:flex;gap:10px;flex-wrap:wrap;">
                  ${[['background','Fundo','#216b96'],['text','Texto (a)','#ffffff'],['day','Dia','#ffffff'],['month','Mês','#ffc400'],['time','Horário','#e5f4fc']].map(function (entry) { return `<label style="display:flex;align-items:center;gap:6px;font-size:.78rem;font-weight:700;">${entry[1]} <input type="color" id="tourn-date-color-${entry[0]}" value="${entry[2]}" aria-label="Cor ${entry[1]} da data" oninput="window._refreshTournamentDateColorPreview()" style="width:34px;height:32px;padding:1px;border:1px solid var(--border-color);border-radius:6px;background:transparent;cursor:pointer;"></label>`; }).join('')}
                </div>
                <div class="sp-date-typography-inputs" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:12px;">
                  ${[['day','create.dateCardDay',100,800],['month','create.dateCardMonth',100,800],['time','create.dateCardTime',100,700]].map(function (entry) { return `<div style="border:1px solid var(--border-color);border-radius:9px;padding:8px;min-width:0;"><strong style="font-size:.78rem;color:var(--text-main);">${_t(entry[1])}</strong><label style="display:grid;gap:3px;font-size:.75rem;color:var(--text-main);margin-top:5px;">${_t('create.dateCardSize')} <output id="tourn-date-typo-${entry[0]}Size-value">100%</output><input type="range" id="tourn-date-typo-${entry[0]}Size" min="70" max="130" step="5" value="${entry[2]}" aria-label="${_t(entry[1])}: ${_t('create.dateCardSize')}" oninput="window._refreshTournamentDateColorPreview()" style="width:100%;accent-color:var(--primary-color);"></label><label style="display:grid;gap:3px;font-size:.75rem;color:var(--text-main);margin-top:5px;">${_t('create.dateCardWeight')} <output id="tourn-date-typo-${entry[0]}Weight-value">${entry[3]}</output><input type="range" id="tourn-date-typo-${entry[0]}Weight" min="300" max="800" step="100" value="${entry[3]}" aria-label="${_t(entry[1])}: ${_t('create.dateCardWeight')}" oninput="window._refreshTournamentDateColorPreview()" style="width:100%;accent-color:var(--primary-color);"></label></div>`; }).join('')}
                </div>
                <div id="tourn-date-color-preview" style="margin-top:10px;">${window.ScorePlaceDateCard ? window.ScorePlaceDateCard.render('2026-11-29T08:00', '2026-11-29T16:00') : ''}</div>
                <button type="button" onclick="window._resetTournamentDateColors()" style="margin-top:8px;background:none;border:0;color:var(--text-main);text-decoration:underline;cursor:pointer;">${_t('create.dateCardReset')}</button>
              </details>
              <div id="tv-layout-editor"></div>
              </details>

              <!-- Acesso: público, convidados por link, membros ou organização. -->
              <div class="form-group mb-2" style="background:rgba(96,165,250,0.06);border:1px solid rgba(96,165,250,0.18);border-radius:12px;padding:1rem;">
                <p style="margin:0 0 0.75rem;font-size:0.8rem;color:var(--sp-c-60a5fa,#60a5fa);font-weight:600;text-transform:uppercase;letter-spacing:1px;">🌐 ${_t('create.visibilitySection')}</p>
                <input type="hidden" id="tourn-public" value="true">
                <input type="hidden" id="tourn-visibility" value="public">
                <div id="tournament-visibility-mode" role="group" aria-label="${_t('create.visibilitySection')}" style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn" data-visibility="public" aria-pressed="true" onclick="window._setVisibility('public')">${_t('create.visibilityGeneral')}</button>
                  <button type="button" class="btn" data-visibility="invite" aria-pressed="false" onclick="window._setVisibility('invite')">${_t('create.visibilityInvite')}</button>
                  <button type="button" class="btn" data-visibility="members" aria-pressed="false" onclick="window._setVisibility('members')">${_t('create.visibilityMembers')}</button>
                  <button type="button" class="btn" data-visibility="organizers" aria-pressed="false" onclick="window._setVisibility('organizers')">${_t('create.visibilityOrganizers')}</button>
                </div>
                <p id="vis-desc" style="margin:8px 0 0;font-size:0.8rem;color:var(--text-muted);">${_t('create.publicDesc')}</p>
              </div>
              <details id="registration-settings" class="registration-settings form-group mb-2 sp-disclosure">
                <summary>📝 Inscrições</summary>
                <div class="registration-settings-content">
                <div role="group" aria-label="Origem das inscrições" style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn" data-registration-source="scoreplace" onclick="window._setRegistrationSource('scoreplace',true)">Pelo Scoreplace</button>
                  <button type="button" class="btn" data-registration-source="external" onclick="window._setRegistrationSource('external',true)">Externa</button>
                </div>
                <input type="hidden" id="tourn-registration-source" value="scoreplace">
                <p id="registration-source-desc" style="margin:8px 0;font-size:0.8rem;color:var(--text-muted);"></p>
                <div id="registration-pricing-controls">
                  <span class="registration-field-title">Valor definido pelo organizador</span>
                  <div class="registration-price-mode" role="group" aria-label="Forma de definir o valor">
                    <label><input type="radio" name="tourn-registration-price-choice" value="single" checked onchange="window._registrationSettingsTouched=true;document.getElementById('tourn-registration-price-mode').value='single';window._renderRegistrationPrices()"> Valor único</label>
                    <label><input type="radio" name="tourn-registration-price-choice" value="category" onchange="window._registrationSettingsTouched=true;document.getElementById('tourn-registration-price-mode').value='category';window._renderRegistrationPrices()"> Por categoria</label>
                  </div>
                  <input type="hidden" id="tourn-registration-price-mode" value="single">
                  <div id="registration-prices" oninput="window._registrationSettingsTouched=true"></div>
                  <div class="registration-payment-methods">
                    <span class="registration-field-title">Como o organizador recebe</span>
                    <label><input type="checkbox" id="tourn-pay-organizer-pix" onchange="window._registrationSettingsTouched=true;window._toggleRegistrationPaymentFields()"> Pix na chave do organizador</label>
                    <input type="text" id="tourn-organizer-pix-key" class="registration-payment-field" placeholder="Chave Pix do organizador" autocomplete="off" maxlength="77" oninput="window._registrationSettingsTouched=true" hidden>
                    <input type="text" id="tourn-organizer-pix-name" class="registration-payment-field" placeholder="Nome do titular da chave Pix" autocomplete="off" maxlength="25" oninput="window._registrationSettingsTouched=true" hidden>
                    <input type="text" id="tourn-organizer-pix-city" class="registration-payment-field" placeholder="Cidade do titular da chave Pix" autocomplete="off" maxlength="15" oninput="window._registrationSettingsTouched=true" hidden>
                    <label><input type="checkbox" id="tourn-pay-organizer-link" onchange="window._registrationSettingsTouched=true;window._toggleRegistrationPaymentFields()"> Link de pagamento do organizador</label>
                    <input type="url" id="tourn-organizer-payment-url" class="registration-payment-field" placeholder="https://..." autocomplete="off" maxlength="2048" oninput="window._registrationSettingsTouched=true" hidden>
                    <p>Estes meios enviam o pagamento diretamente ao organizador. A inscrição fica pendente até a organização conferir o comprovante e o recebimento.</p>
                  </div>
                  <section class="registration-fee-simulator" aria-label="Simulação de taxas das inscrições">
                    <h3>Simulação das inscrições</h3>
                    <p>Estime com o número de inscritos por valor. Esta simulação considera Pix direto na chave do organizador; não inclui taxas de links próprios. O repasse da taxa de serviço, quando salvo, é acrescentado à cobrança real.</p>
                    <div id="registration-simulation-counts"></div>
                    <label><input type="checkbox" id="registration-simulation-pass-financial" disabled> Repassar taxa financeira ao inscrito <small>(Pix direto: R$ 0,00)</small></label>
                    <label><input type="checkbox" id="registration-simulation-pass-service" onchange="window._registrationSettingsTouched=true"> Acrescentar a taxa de serviço Scoreplace ao valor pago pelo inscrito</label>
                    <button type="button" class="btn" onclick="window._simulateRegistrationFees()">Simular valores</button>
                    <div id="registration-simulation-result" role="status" aria-live="polite"></div>
                  </section>
                  <p style="font-size:0.78rem;color:var(--text-muted);">Inscrição gratuita por padrão, exceto se a taxa de serviço for acrescentada ao inscrito. Para abrir inscrições pagas, configure Pix ou link próprio e aceite as condições financeiras na ficha do torneio. A organização acerta a taxa do Scoreplace após fechar inscrições e antes do sorteio.</p>
                </div>
                <div class="registration-financial-terms-entry">
                  <p>A taxa do Scoreplace incide sobre as pessoas confirmadas também quando as inscrições vêm de fora. O valor, os prazos e o aceite são os do contrato deste torneio.</p>
                  <button type="button" class="btn" onclick="window._openTournamentFeeTermsFromEditor()">Ver condições e aceitar</button>
                </div>
                </div>
              </details>

              <!-- ═══════════ BOX FASE 1 ═══════════
                   Agrupa: Formato · Modo de Sorteio · campos condicionais ·
                   Formato das Partidas (GSM) · Categorias · Classificação.
                   A Fase 1 é o formato escolhido aqui; fases extras vêm em
                   "+ Adicionar fase" logo abaixo do box. -->
              <div id="fase1-box" style="border:1px solid rgba(129,140,248,0.35); border-radius:14px; padding:1rem; margin-bottom:1rem; background:rgba(99,102,241,0.05);">
                <div id="fase1-header-row" style="display:flex;align-items:center;gap:8px;margin-bottom:14px;">
                  <button type="button" id="fase1-collapse-btn" aria-expanded="true" aria-label="Recolher ou expandir a fase" onclick="window._toggleFase1Collapse()" title="Colapsar/expandir fase" style="flex-shrink:0;border:none;background:rgba(99,102,241,0.2);color:var(--sp-c-a5b4fc,#a5b4fc);width:24px;height:24px;border-radius:6px;cursor:pointer;font-size:0.85rem;font-weight:700;line-height:1;">▾</button>
                  <span style="flex-shrink:0;font-size:0.7rem;font-weight:800;color:var(--sp-c-a5b4fc,#a5b4fc);background:rgba(99,102,241,0.2);padding:4px 10px;border-radius:7px;letter-spacing:0.5px;">FASE 1</span>
                  <input type="text" id="phase1-name" placeholder="Nome da fase (opcional)" oninput="window._phase1Name=this.value" style="flex:1;min-width:0;padding:7px 11px;border-radius:9px;border:1px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--bg-darker,rgba(0,0,0,0.25));color:var(--text-main);font-size:0.85rem;box-sizing:border-box;">
                </div>

              <!-- (Estimativa de tempo da fase movida pra DEPOIS do Formato + Datas — v2.6.46) -->

              <!-- Formato -->
              <div class="form-group mb-3">
                <label class="form-label">${_t('tournament.format')}</label>
                <!-- Hidden select for backward compatibility -->
                <!-- PR 4 of the Liga-unification (v0.14.52): Suíço is no
                     longer offered as a standalone format. New tournaments
                     pick Liga + temporada=off for finite-round / dynamic
                     behavior. Suíço also remains as a resolution option in
                     the power-of-2 Nash panel (separate code path). -->
                <select class="form-control" id="select-formato" onchange="window._onFormatoChange()" style="display:none;">
                  <option value="elim_simples">Eliminatórias Simples</option>
                  <option value="elim_dupla">Dupla Eliminatória</option>
                  <option value="grupos_mata">Fase de Grupos + Eliminatórias</option>
                  <option value="liga">Liga</option>
                </select>
                <div id="formato-buttons" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
                  <button type="button" class="formato-btn" data-fmt="pontos" onclick="window._selectFormato(this)" style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px 10px;border-radius:12px;font-size:0.7rem;cursor:pointer;transition:all 0.2s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));color:var(--text-main);font-weight:700;text-align:center;line-height:1.1;">
                    <svg width="40" height="36" viewBox="0 0 40 36" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><rect x="2" y="2" width="36" height="32" rx="3" opacity=".3" fill="currentColor" stroke="none"/><rect x="2" y="2" width="36" height="32" rx="3" fill="none" opacity=".6"/><line x1="2" y1="10" x2="38" y2="10" opacity=".4"/><line x1="2" y1="18" x2="38" y2="18" opacity=".25"/><line x1="2" y1="26" x2="38" y2="26" opacity=".25"/><line x1="14" y1="2" x2="14" y2="34" opacity=".25"/><line x1="26" y1="2" x2="26" y2="34" opacity=".25"/><text x="5" y="8" font-size="5" font-weight="700" fill="currentColor" stroke="none" opacity=".5">#</text><text x="17" y="8" font-size="5" font-weight="700" fill="currentColor" stroke="none" opacity=".5">V</text><text x="29" y="8" font-size="5" font-weight="700" fill="currentColor" stroke="none" opacity=".5">P</text><circle cx="7" cy="15" r="1.5" fill="currentColor" stroke="none" opacity=".5"/><circle cx="7" cy="23" r="1.5" fill="currentColor" stroke="none" opacity=".35"/><circle cx="7" cy="31" r="1.5" fill="currentColor" stroke="none" opacity=".25"/></svg>
                    ${_t('format.league')}</button>
                  <button type="button" class="formato-btn" data-fmt="grupos" onclick="window._selectFormato(this)" style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px 10px;border-radius:12px;font-size:0.7rem;cursor:pointer;transition:all 0.2s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));color:var(--text-main);font-weight:700;text-align:center;line-height:1.1;">
                    <svg width="40" height="36" viewBox="0 0 40 36" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="1" y="2" width="15" height="14" rx="2" opacity=".45" fill="currentColor" stroke="none"/><rect x="1" y="2" width="15" height="14" rx="2" fill="none"/><line x1="4" y1="7" x2="13" y2="7" opacity=".5"/><line x1="4" y1="12" x2="13" y2="12" opacity=".5"/><rect x="1" y="20" width="15" height="14" rx="2" opacity=".45" fill="currentColor" stroke="none"/><rect x="1" y="20" width="15" height="14" rx="2" fill="none"/><line x1="4" y1="25" x2="13" y2="25" opacity=".5"/><line x1="4" y1="30" x2="13" y2="30" opacity=".5"/><line x1="20" y1="9" x2="20" y2="27"/><line x1="20" y1="9" x2="28" y2="9" opacity=".6"/><line x1="20" y1="27" x2="28" y2="27" opacity=".6"/><line x1="28" y1="9" x2="28" y2="27"/><line x1="28" y1="18" x2="36" y2="18"/><circle cx="38" cy="18" r="1.8" fill="currentColor" stroke="none" opacity=".6"/></svg>
                    ${_t('format.groupsShort')}</button>
                  <button type="button" class="formato-btn formato-btn-active" data-fmt="elim" onclick="window._selectFormato(this)" style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 6px 10px;border-radius:12px;font-size:0.7rem;cursor:pointer;transition:all 0.2s;border:2px solid #3b82f6;background:rgba(59,130,246,0.12);color:var(--sp-c-60a5fa,#60a5fa);font-weight:700;text-align:center;line-height:1.1;">
                    <svg width="40" height="36" viewBox="0 0 40 36" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="2" y1="4" x2="12" y2="4" opacity=".5"/><line x1="2" y1="14" x2="12" y2="14" opacity=".5"/><line x1="12" y1="4" x2="12" y2="14"/><line x1="12" y1="9" x2="22" y2="9"/><line x1="2" y1="22" x2="12" y2="22" opacity=".5"/><line x1="2" y1="32" x2="12" y2="32" opacity=".5"/><line x1="12" y1="22" x2="12" y2="32"/><line x1="12" y1="27" x2="22" y2="27"/><line x1="22" y1="9" x2="22" y2="27"/><line x1="22" y1="18" x2="32" y2="18"/><circle cx="36" cy="18" r="3" fill="currentColor" stroke="none" opacity=".6"/></svg>
                    ${_t('format.elimination')}</button>
                </div>
                <style>#formato-buttons{grid-template-columns:repeat(3,1fr)!important}@media(max-width:600px){#formato-buttons{grid-template-columns:repeat(3,1fr)!important}}#formato-buttons .formato-btn:hover{transform:translateY(-2px);box-shadow:0 4px 12px rgba(0,0,0,0.3)}</style>
                <!-- Dupla eliminatória: sub-toggle visível só quando Eliminatórias está ativo (v2.6.66) -->
                <div id="dupla-elim-row" style="display:flex;align-items:center;gap:10px;margin-top:8px;padding:8px 12px;border-radius:10px;border:1px solid rgba(59,130,246,0.25);background:rgba(59,130,246,0.06);">
                  <label class="toggle-switch" style="flex-shrink:0;">
                    <input type="checkbox" id="toggle-dupla-elim" aria-label="Dupla eliminatória" onchange="window._toggleDuplaElim(this.checked)">
                    <span class="toggle-slider"></span>
                  </label>
                  <div><span style="font-weight:600;font-size:0.85rem;color:var(--text-bright);">${_t('format.double')}</span><div style="font-size:0.72rem;color:var(--text-muted);margin-top:2px;">${_t('create.descElimDupla')}</div></div>
                </div>
                <small class="text-muted" style="display:block;margin-top:4px;" id="formato-desc">${_t('format.elimination')} — ${_t('create.descElimSimples')}</small>
              </div>

              <div id="estimated-games-mode-section" style="margin-bottom:12px;padding:12px;border:1px solid rgba(96,165,250,.3);border-radius:10px">
                <div style="font-weight:700;margin-bottom:8px">🕒 Quem define quando os jogos acontecem?</div>
                <div class="sp-binary-choice">
                  <button type="button" class="sp-binary-option" id="estimated-games-mode-participants" onclick="window._setEstimatedScheduleMode('participants')">Participantes combinam</button>
                  <label class="toggle-switch" for="estimated-games-mode-toggle"><input id="estimated-games-mode-toggle" type="checkbox" role="switch" aria-label="Participantes combinam entre si ou organizador determina quando cada jogo acontece" onchange="window._setEstimatedScheduleMode(this.checked ? 'organizer' : 'participants')"><span class="toggle-slider"></span></label>
                  <button type="button" class="sp-binary-option" id="estimated-games-mode-organizer" onclick="window._setEstimatedScheduleMode('organizer')">Organizador define</button>
                </div>
              </div>
              <!-- Datas da fase (logo abaixo da escolha de horários) -->
              <div id="phase-dates-box" style="background:rgba(99,102,241,0.04); border:1px solid rgba(129,140,248,0.18); border-radius:10px; padding:0.6rem 0.4rem; margin-bottom:1rem;">
                <div style="font-size:0.72rem; color:var(--sp-c-a5b4fc,#a5b4fc); font-weight:700; text-transform:uppercase; letter-spacing:0.8px; margin-bottom:0.5rem; padding-left:0.35rem;">📅 ${_t('create.phaseDatesTitle')}</div>
                <div class="dates-row" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:8px;align-items:stretch;">
                  <div id="reg-open-date-container" style="flex:1; min-width:0; display:flex; flex-direction:column; background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:10px; padding:8px 6px;">
                    <div style="font-size:0.7rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">ABERTURA DAS INSCRIÇÕES</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:auto;">
                      <input type="date" class="form-control" id="tourn-reg-open-date" aria-label="Data de abertura das inscrições" style="padding:5px 3px; font-size:0.68rem; flex:1 1 0; min-width:0; white-space:nowrap; box-sizing:border-box;" oninput="window._recalcDuration()">
                      <input type="time" class="form-control" id="tourn-reg-open-time" aria-label="Hora de abertura das inscrições" style="padding:5px 3px; font-size:0.74rem; width:58px; flex-shrink:0; box-sizing:border-box;" oninput="window._recalcDuration()">
                    </div>
                  </div>
                  <div id="reg-date-container" style="flex:1; min-width:0; display:flex; flex-direction:column; background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:10px; padding:8px 6px;">
                    <div style="font-size:0.7rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">${_t('create.phaseEnrollDeadline')}</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:auto;">
                      <input type="date" class="form-control" id="tourn-reg-date" aria-label="Data limite das inscrições da fase" style="padding:5px 3px; font-size:0.68rem; flex:1 1 0; min-width:0; white-space:nowrap; box-sizing:border-box;" oninput="window._recalcDuration()">
                      <input type="time" class="form-control" id="tourn-reg-time" aria-label="Hora limite das inscrições da fase" style="padding:5px 3px; font-size:0.74rem; width:58px; flex-shrink:0; box-sizing:border-box;" oninput="window._recalcDuration()">
                    </div>
                  </div>
                  <div style="flex:1; min-width:0; display:flex; flex-direction:column; background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:10px; padding:8px 6px;">
                    <div style="font-size:0.7rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">${_t('create.phaseStart')}</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:auto;">
                      <input type="date" class="form-control" id="tourn-start-date" aria-label="Data de início da fase" style="padding:5px 3px; font-size:0.68rem; flex:1 1 0; min-width:0; white-space:nowrap; box-sizing:border-box;" required oninput="window._recalcDuration(); window._checkWeather()" onchange="window._confirmTournamentWindowChange('startDate')">
                      <input type="time" class="form-control" id="tourn-start-time" aria-label="Hora de início da fase" style="padding:5px 3px; font-size:0.74rem; width:58px; flex-shrink:0; box-sizing:border-box;" oninput="window._recalcDuration(); window._checkWeather()" onchange="window._confirmTournamentWindowChange('startTime')">
                      <button type="button" class="cancel-x-btn" hidden id="tourn-start-clear" style="display:none;--cx-size:24px"
                        aria-label="Limpar data de início" title="Limpar data de início" onclick="window._clearTournamentDate('start')">✕</button>
                    </div>
                  </div>
                  <div style="flex:1; min-width:0; display:flex; flex-direction:column; background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:10px; padding:8px 6px;">
                    <div style="font-size:0.7rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">${_t('create.phaseEnd')}</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:auto;">
                      <input type="date" class="form-control" id="tourn-end-date" aria-label="Data de término da fase" style="padding:5px 3px; font-size:0.68rem; flex:1 1 0; min-width:0; white-space:nowrap; box-sizing:border-box;" required oninput="window._recalcDuration()" onchange="window._confirmTournamentWindowChange('endDate')">
                      <input type="time" class="form-control" id="tourn-end-time" aria-label="Hora de término da fase" style="padding:5px 3px; font-size:0.74rem; width:58px; flex-shrink:0; box-sizing:border-box;" oninput="window._recalcDuration()" onchange="window._confirmTournamentWindowChange('endTime')">
                      <button type="button" class="cancel-x-btn" hidden id="tourn-end-clear" style="display:none;--cx-size:24px"
                        aria-label="Limpar data de término" title="Limpar data de término" onclick="window._clearTournamentDate('end')">✕</button>
                    </div>
                  </div>
                </div>
                <div id="estimated-games-window-section" style="margin-top:12px;display:none">
                  <div id="estimated-games-window-days" style="margin-top:8px"></div>
                </div>
                <div id="phase-call-order-editor" style="margin-top:12px"></div>
                <!-- ⏱️ 2.1.98 — DIVISÃO DAS RODADAS (slider de stops).
                     Pedido do dono: "um slider com x stops. em cada stop a data dd/mm e entre
                     os stops y dias… o organizador pode esticar umas rodadas e reduzir outras
                     a vontade dentro do limite inicial/final" — e depois: "o padrão é o mesmo
                     número de dias entre as rodadas. daí o organizador pode fazer um ajuste
                     fino".
                     ⛔ Nasce ESCONDIDO e só aparece quando faz sentido: com início, fim e 2+
                     rodadas. Vazio = divisão igual, que é o padrão e continua sendo o que o
                     app faz sem ninguém tocar em nada. Ver js/views/round-bounds-core.js. -->
                <!-- [[regression_round_deadlines_are_opt_in]] A régua não cria rodadas: ela só
                     distribui PRAZOS entre rodadas já existentes. Em evento concentrado (como o
                     NEON), esses prazos intermediários não existem; por isso o organizador precisa
                     ligá-la conscientemente, em vez de receber uma divisão automática na tela. -->
                <div id="round-bounds-toggle-row" style="display:flex;align-items:center;gap:10px;margin-top:10px;">
                  <label class="toggle-switch" style="--toggle-on-bg:#60a5fa;--toggle-on-glow:rgba(96,165,250,0.3);--toggle-on-border:#60a5fa;flex-shrink:0;"><input type="checkbox" id="round-bounds-enabled" onchange="window._rbFormRefresh(true)"><span class="toggle-slider"></span></label>
                  <span style="font-size:0.82rem;color:var(--text-main);">Definir prazos por rodada</span>
                </div>
                <div id="round-bounds-box" style="display:none; margin-top:10px;">
                  <div style="font-size:0.7rem; font-weight:600; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin:0 0 4px 0.35rem;">⏱️ Divisão das rodadas <span style="text-transform:none; font-weight:500; opacity:0.8;">— arraste para esticar ou encurtar</span></div>
                  <input type="hidden" id="round-bounds" value="">
                  <div id="round-bounds-mount"></div>
                  <div style="text-align:right; margin-top:2px;">
                    <button type="button" id="round-bounds-reset" onclick="window._rbFormReset()" style="background:none;border:0;color:var(--text-muted);font-size:0.66rem;font-weight:700;cursor:pointer;text-decoration:underline;padding:2px 4px;">voltar ao padrão (dias iguais)</button>
                  </div>
                </div>
              </div>

              <!-- Inscrições durante a fase — logo abaixo do Agendamento de Sorteios (v2.6.51) -->
              <!-- v1.7.16: PROPORÇÃO DE GÊNERO da fase. Vive aqui no formulário e é
                   REALOCADA pra dentro da fase pelo format2-ui (_EXT_IDS → #f2-classif-extra),
                   igual às Datas da fase — foi o pedido do dono: "dentro da fase a que se
                   refere o sorteio". Só vale no sorteio EQUILIBRADO; no livre não há regra. -->
              <div id="gender-ratio-box">
                <input type="hidden" id="gender-ratio" value="">
                <input type="checkbox" id="gender-ratio-enabled" checked style="display:none;">
                <!-- ⭐ 2.1: a trava continua como campo OCULTO porque o save lê por id; quem
                     desenha o toggle é o controle único (gender-ratio-core), e ele espelha
                     aqui. Antes havia 4 pílulas e um toggle DESENHADOS AQUI, e outra cópia
                     na tela de sorteio — as duas podiam divergir, que é o que o dono viu. -->
                <input type="checkbox" id="gender-ratio-lock" checked style="display:none;">
                <div id="gender-ratio-mount"></div>
              </div>
              <div id="late-enroll-box" style="background: rgba(251,191,36,0.06); border: 1px solid rgba(251,191,36,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-fbbf24,#fbbf24); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">⏱️ ${_t('create.lateEnrollSection')}</p>
                <input type="hidden" id="late-enrollment" value="closed">
                <input type="hidden" id="new-matchups" value="false">
                <div class="sp-late-mode-stack" id="late-enrollment-buttons">
                  ${window._lateEnrollmentModeSwitchHtml({ id: 'late-mode-enrollment', inputId: 'late-toggle-closed', mode: 'enrollment', on: false, left: _t('create.lateEnrollClosed'), right: _t('create.lateEnrollOpen'), leftColor: '#f87171', rightColor: '#4ade80', leftToggleBg: 'rgba(248,113,113,0.28)', rightGlow: 'rgba(74,222,128,0.36)', ariaPrefix: 'Inscrições durante a fase', onchange: "window._syncLateEnrollment('open')", descId: 'late-closed-desc', desc: _t('create.lateEnrollClosedOnDesc') })}
                  <div id="late-matchups-choice">${window._lateEnrollmentModeSwitchHtml({ id: 'late-mode-matchups', inputId: 'late-toggle-expand', mode: 'matchups', on: false, left: _t('create.lateEnrollSuplentesOnly'), right: _t('create.lateEnrollExpand'), leftColor: '#fbbf24', rightColor: '#60a5fa', leftToggleBg: 'rgba(251,191,36,0.24)', rightGlow: 'rgba(96,165,250,0.36)', ariaPrefix: 'Entradas da lista de espera', onchange: "window._syncLateEnrollment('expand')", descId: 'late-expand-desc', desc: _t('create.lateEnrollExpandDisabledDesc') })}</div>
                </div>
              </div>

              <!-- Estimativa de tempo da fase (após Formato + Datas) -->
              <div id="time-estimates-container" style="background: rgba(245,158,11,0.06); border: 1px solid rgba(245,158,11,0.15); border-radius: 10px; padding: 0.6rem 0.75rem; margin-bottom: 1rem;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom: 0.5rem;">
                  <span style="font-size: 0.72rem; color: var(--sp-c-f59e0b,#f59e0b); font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px;">⏱ Estimativa de tempo da fase</span>
                  <span id="duration-estimate-inline" style="font-size: 0.8rem; font-weight: 700; color: var(--text-bright); white-space: nowrap;">—</span>
                </div>
                <div class="sp-phase-timing">
                  <div id="setup-scope-wrap" class="sp-phase-setup">
                  <label style="display:flex; flex-direction:column; gap:2px; margin:0; min-width:0;" title="${_t('create.callTimeDesc')}">
                    <span style="font-size:0.7rem; color:var(--text-muted); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${_t('create.callTimeLabel')}</span>
                    <div style="display:flex; align-items:center; gap:4px; background:var(--sp-g-0-0-0-02,rgba(0,0,0,0.2)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:6px; padding:2px 6px;">
                      <input type="number" id="tourn-call-time" min="0" max="60" value="5" oninput="window._recalcDuration()" style="flex:1; min-width:0; width:100%; background:transparent; border:none; color:var(--text-bright); font-size:0.9rem; font-weight:600; padding:4px 0; outline:none;">
                      <span style="font-size:0.7rem; color:var(--text-muted);">min</span>
                    </div>
                  </label>
                  <label style="display:flex; flex-direction:column; gap:2px; margin:0; min-width:0;" title="${_t('create.warmupDesc')}">
                    <span style="font-size:0.7rem; color:var(--text-muted); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${_t('create.warmupLabel')}</span>
                    <div style="display:flex; align-items:center; gap:4px; background:var(--sp-g-0-0-0-02,rgba(0,0,0,0.2)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:6px; padding:2px 6px;">
                      <input type="number" id="tourn-warmup-time" min="0" max="60" value="5" oninput="window._recalcDuration()" style="flex:1; min-width:0; width:100%; background:transparent; border:none; color:var(--text-bright); font-size:0.9rem; font-weight:600; padding:4px 0; outline:none;">
                      <span style="font-size:0.7rem; color:var(--text-muted);">min</span>
                    </div>
                  </label>
                  <label style="display:flex;align-items:center;gap:8px;font-size:.78rem;color:var(--text-muted);cursor:pointer;">
                    <span class="toggle-switch"><input type="checkbox" id="setup-first-round-only" checked onchange="window._recalcDuration()"><span class="toggle-slider"></span></span>
                    <span>Só na primeira rodada</span>
                  </label>
                  </div>
                  <label style="display:flex; flex-direction:column; gap:2px; margin:0; min-width:0;" title="${_t('create.gameDurDesc')}">
                    <span style="font-size:0.7rem; color:var(--text-muted); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${_t('create.gameDurLabel')}</span>
                    <div style="display:flex; align-items:center; gap:4px; background:var(--sp-g-0-0-0-02,rgba(0,0,0,0.2)); border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08)); border-radius:6px; padding:2px 6px;">
                      <input type="number" id="tourn-game-duration" min="5" max="300" value="25" oninput="window._recalcDuration()" style="flex:1; min-width:0; width:100%; background:transparent; border:none; color:var(--text-bright); font-size:0.9rem; font-weight:600; padding:4px 0; outline:none;">
                      <span style="font-size:0.7rem; color:var(--text-muted);">min</span>
                    </div>
                  </label>
                </div>
                <div id="phase-estimate-ladder" hidden></div>

                <!-- Extra diagnostics (shown only when relevant) -->
                <div id="duration-estimate-box" style="display:none; margin-top: 0.5rem;">
                  <div id="duration-estimate-text" style="display:none;">—</div>
                  <div id="duration-estimate-detail" style="display:none;"></div>
                  <div id="duration-warning" style="display:none; padding:6px 10px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.25); border-radius:6px; font-size:0.78rem; color:var(--sp-c-f87171,#f87171);">
                  </div>
                  <div id="capacity-warning" style="display:none; margin-top:6px; padding:6px 10px; border-radius:6px; font-size:0.78rem;">
                  </div>
                  <div id="suggestions-panel" style="display:none; margin-top:6px; flex-direction:column; gap:6px;">
                  </div>
                </div>
              </div>

              <!-- Modo de Sorteio -->
              <div class="form-group mb-3" id="draw-mode-container">
                <label class="form-label">${_t('create.drawMode')}</label>
                <input type="hidden" id="draw-mode" value="sorteio">
                <div id="draw-mode-buttons" style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="draw-mode-btn draw-mode-active" data-value="sorteio" onclick="window._selectDrawMode(this)" style="padding:7px 13px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid #34d399;background:rgba(16,185,129,0.15);color:var(--sp-c-34d399,#34d399);font-weight:600;">🎲 ${_t('create.drawModeSorteio')}</button>
                  <button type="button" class="draw-mode-btn" data-value="rei_rainha" id="btn-draw-mode-monarch" onclick="window._selectDrawMode(this)" style="padding:7px 13px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;">👑 ${_t('format.monarchShort')}</button>
                  <button type="button" class="draw-mode-btn" data-value="round_robin" id="btn-draw-mode-rr" onclick="window._selectDrawMode(this)" style="display:none;padding:7px 13px;border-radius:10px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;">🔄 Todos contra todos</button>
                </div>
                <small class="text-muted" style="display:block;margin-top:4px;" id="draw-mode-desc">${_t('create.drawModeSorteioDesc')}</small>
              </div>

              <!-- Rei/Rainha da Praia (logo abaixo do formato, visível só quando rei_rainha selecionado) -->
              <div id="rei-rainha-fields" style="display:none; background: rgba(251,191,36,0.08); border: 1px solid rgba(251,191,36,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-fbbf24,#fbbf24); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">👑 ${_t('format.monarch')}</p>
                <div style="font-size:0.78rem;color:var(--text-muted);">${_t('format.monarchDesc')}</div>
                <!-- v2.6.44: controles "Classificados por grupo" + "Formação dos grupos de 4"
                     e a linha de avanço REMOVIDOS daqui — são lógica de SUCESSÃO/transição
                     entre fases e serão redesenhados na configuração da transição. Inputs
                     ocultos mantidos só com defaults pra não quebrar save/estimativa/edição. -->
                <input type="hidden" id="monarch-groupsby" value="sorteio">
              </div>

              <!-- Campos específicos: Todos contra todos -->
              <div id="round-robin-fields" style="display:none; background: rgba(99,102,241,0.08); border: 1px solid rgba(99,102,241,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-818cf8,#818cf8); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">🔄 Todos contra todos</p>
                <div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:0.75rem;">A cada turno, todos os jogadores da categoria enfrentam todos os outros (grupos de 4). O sorteio de rodadas é pré-gerado automaticamente.</div>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                  <label class="form-label" style="margin:0;font-size:0.8rem;">Número de turnos:</label>
                  <input type="number" class="form-control" id="liga-turnos" min="1" max="20" value="1" style="width:70px;padding:6px 8px;font-size:0.9rem;text-align:center;">
                  <span style="font-size:0.75rem;color:var(--text-muted);">Ao fim de cada turno, todos terão se enfrentado.</span>
                </div>
              </div>

              <!-- Campos específicos: Fase de Grupos -->
              <div id="grupos-fields" style="display:none; background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-f59e0b,#f59e0b); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.gruposConfig')}</p>
                <!-- v3.0.x: divisão por SLIDER (nº de grupos × tamanho), sugerida a
                     partir do nº de inscritos. O nº de classificados foi pra transição
                     entre fases (respeitando potência de 2), não fica mais aqui.
                     grupos-count / grupos-classified ficam ocultos só pra compat de save. -->
                <input type="hidden" id="grupos-count" value="4">
                <input type="hidden" id="grupos-classified" value="2">
                <div id="grupos-suggestions" style="margin-top:4px;"></div>
                <div style="display:flex;align-items:center;gap:10px;margin-top:14px;">
                  <label class="toggle-switch" style="--toggle-on-bg:#f59e0b;--toggle-on-glow:rgba(245,158,11,0.3);--toggle-on-border:#f59e0b;flex-shrink:0;"><input type="checkbox" id="grupos-equal-only" onchange="window._renderGruposSuggestions && window._renderGruposSuggestions(); window._syncLateEnrollment && window._syncLateEnrollment()"><span class="toggle-slider"></span></label>
                  <span style="font-size:0.84rem;color:var(--text-main);">Apenas grupos de mesmo tamanho</span>
                </div>
                <small id="grupos-equal-helper" class="text-muted" style="display:none;margin-top:6px;"></small>
                <!-- v3.1.11: 🎯 Cabeças de chave — os jogadores marcados como VIP viram cabeças e
                     são espalhados 1 por grupo (não se cruzam cedo). Desligado = grupos por sorteio. -->
                <div style="display:flex;align-items:center;gap:10px;margin-top:14px;">
                  <label class="toggle-switch" style="--toggle-on-bg:#f59e0b;--toggle-on-glow:rgba(245,158,11,0.3);--toggle-on-border:#f59e0b;flex-shrink:0;"><input type="checkbox" id="grupos-seed-vip"><span class="toggle-slider"></span></label>
                  <span style="font-size:0.84rem;color:var(--text-main);">🎯 Cabeças de chave <span style="color:var(--text-muted);font-size:0.78rem;">(VIPs espalhados em grupos diferentes)</span></span>
                </div>
                <!-- v3.1.12: equilibrar grupos por categoria/nível — espalha cada categoria
                     entre os grupos (evita um grupo só de fortes). Toggle do organizador. -->
                <div style="display:flex;align-items:center;gap:10px;margin-top:10px;">
                  <label class="toggle-switch" style="--toggle-on-bg:#f59e0b;--toggle-on-glow:rgba(245,158,11,0.3);--toggle-on-border:#f59e0b;flex-shrink:0;"><input type="checkbox" id="grupos-seed-category"><span class="toggle-slider"></span></label>
                  <span style="font-size:0.84rem;color:var(--text-main);">⚖️ Equilibrar por categoria <span style="color:var(--text-muted);font-size:0.78rem;">(cada nível espalhado entre os grupos)</span></span>
                </div>
              </div>

              <!-- Campos específicos: Suíço -->
              <div id="suico-fields" style="display:none; background: rgba(99,102,241,0.08); border: 1px solid rgba(99,102,241,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-818cf8,#818cf8); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.suicoConfig')}</p>
                <div class="d-flex gap-2">
                  <div class="form-group full-width">
                    <label class="form-label">${_t('create.suicoRounds')}</label>
                    <input type="number" class="form-control" id="suico-rounds" min="2" max="20" value="5" placeholder="Ex: 5">
                    <small class="text-muted" style="display:block;margin-top:4px;">${_t('create.suicoRecommendation')}</small>
                  </div>
                </div>
              </div>

              <!-- Campos específicos: Liga (unificado com antigo Ranking) -->
              <div id="liga-fields" style="display:none; background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.2); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-34d399,#34d399); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.ligaConfig')}</p>
                <!-- v2.7.80: toggle "Ativado/Desativado dos inscritos" PROMOVIDO pro topo da
                     config da fase (antes ficava enterrado lá embaixo e o organizador não
                     achava). Controla o canon do "Ativado/Desativado" que aparece nos cards. -->
                <div class="toggle-row" style="margin-bottom:0.75rem;">
                  <div class="toggle-row-label"><div><span style="font-weight:bold; color:var(--text-color);">Deixar inscritos ficarem de fora (Ativado/Desativado)</span><div class="toggle-desc">Cada inscrito pode se marcar como <b>Desativado</b> pra ficar de fora de um sorteio. Desligue pra que ninguém fique de fora — todos sempre <b>Ativados</b> e o controle some dos cards.</div></div></div>
                  <label class="toggle-switch"><input type="checkbox" id="liga-allow-self-deactivation-legacy" checked><span class="toggle-slider"></span></label>
                </div>
                <!-- v2.6.56: "Temporada contínua" removida — início/fim da fase já definem a temporada
                     (t.temporada=true por padrão no save; sem elemento). -->
                <div class="form-group" style="margin-bottom:0.5rem;">
                  <div class="toggle-row">
                    <div class="toggle-row-label"><div><span style="font-weight:bold; color:var(--text-color);">${_t('create.ligaBalancedToggle')}</span><div class="toggle-desc">${_t('create.ligaBalancedDesc')}</div></div></div>
                    <label class="toggle-switch"><input type="checkbox" id="liga-balanced-toggle" checked onchange="window._onLigaBalancedToggle()"><span class="toggle-slider"></span></label>
                  </div>
                </div>
                <div id="liga-balanced-config" style="margin-bottom:0.75rem; padding: 8px 10px; background: rgba(16,185,129,0.06); border: 1px dashed rgba(16,185,129,0.25); border-radius: 8px;">
                  <div style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
                    <div class="form-group" style="margin:0; flex:0 0 auto;">
                      <label class="form-label" style="font-size:0.7rem;margin-bottom:2px;">${_t('create.ligaClusterSize')}</label>
                      <input type="number" class="form-control" id="liga-cluster-size" min="2" max="32" value="8" style="width:70px;padding:6px 8px;font-size:0.85rem;text-align:center;">
                    </div>
                    <div class="form-group" style="margin:0; flex:1; min-width:180px;">
                      <label class="form-label" style="font-size:0.7rem;margin-bottom:2px;">${_t('create.ligaBalanceBy')}</label>
                      <input type="hidden" id="liga-balance-by" value="individual">
                      <div id="liga-balance-buttons" style="display:flex;gap:6px;">
                        <button type="button" class="liga-balance-btn liga-balance-active" data-value="individual" onclick="window._selectLigaBalance(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid #34d399;background:rgba(16,185,129,0.15);color:var(--sp-c-34d399,#34d399);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">${_t('create.ligaBalanceIndividual')}</button>
                        <button type="button" class="liga-balance-btn" data-value="team" onclick="window._selectLigaBalance(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">${_t('create.ligaBalanceTeam')}</button>
                      </div>
                    </div>
                  </div>
                  <div style="font-size:0.7rem; color:var(--text-muted); margin-top:6px;">${_t('create.ligaClusterSizeHint')}</div>
                </div>
                <input type="hidden" id="liga-season-duration" value="indefinida">
                <div id="liga-custom-duration-container" style="display:none;"><input type="hidden" id="liga-custom-months" value="6"></div>
                <input type="hidden" id="liga-round-format" value="standard">
                <div class="form-group mb-3" id="liga-nps-container">
                  <label class="form-label" style="font-size:0.75rem;">${_t('create.ligaNewScore')}</label>
                  <input type="hidden" id="liga-new-player-score" value="zero">
                  <div id="liga-nps-buttons" style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="liga-nps-btn liga-nps-active" data-value="zero" onclick="window._selectLigaNps(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid #34d399;background:rgba(16,185,129,0.15);color:var(--sp-c-34d399,#34d399);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Zero</button>
                    <button type="button" class="liga-nps-btn" data-value="min" onclick="window._selectLigaNps(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Mínima</button>
                    <button type="button" class="liga-nps-btn" data-value="avg" onclick="window._selectLigaNps(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Média</button>
                    <button type="button" class="liga-nps-btn" data-value="organizer" onclick="window._selectLigaNps(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Org. decide</button>
                  </div>
                </div>
                <div class="form-group mb-3">
                  <label class="form-label" style="font-size:0.75rem;">${_t('create.ligaInactRule')}</label>
                  <input type="hidden" id="liga-inactivity" value="keep">
                  <div id="liga-inact-buttons" style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="liga-inact-btn liga-inact-active" data-value="keep" onclick="window._selectLigaInact(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid #34d399;background:rgba(16,185,129,0.15);color:var(--sp-c-34d399,#34d399);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Manter</button>
                    <button type="button" class="liga-inact-btn" data-value="decay" onclick="window._selectLigaInact(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Decaimento</button>
                    <button type="button" class="liga-inact-btn" data-value="remove" onclick="window._selectLigaInact(this)" style="flex:1;min-width:0;padding:7px 8px;border-radius:10px;font-size:0.72rem;cursor:pointer;transition:all 0.15s;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:600;text-align:center;white-space:normal;line-height:1.1;display:flex;align-items:center;justify-content:center;">Remover</button>
                  </div>
                </div>
                <div class="form-group" id="liga-inactivity-x-container" style="display:none;">
                  <label class="form-label">${_t('create.ligaInactRounds')}</label>
                  <input type="number" class="form-control" id="liga-inactivity-x" min="1" value="3">
                </div>
                <!-- v2.6.56: "Inscrições abertas durante toda a temporada" removida — redundante com
                     "Inscrições durante a fase" (Fechadas/Aberta). ligaOpenEnrollment é DERIVADO do
                     lateEnrollment no save. -->

                ${/* v2.6.29: toggle "Fase final (playoffs)" removido — a fase final agora
                      é uma fase do construtor de fases adicionada em sequência à Liga. */ ''}
                <!-- Agendamento de Sorteios movido pra logo abaixo das "Datas da fase" (v2.6.48) -->
              </div>
              <!-- ranking-fields removido em v0.2.6: unificado com liga-fields -->

              <!-- Game Set Match Config — Presets (Formato das Partidas) -->
              <div id="gsm-section" style="background: rgba(168,85,247,0.06); border: 1px solid rgba(168,85,247,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 10px 0; font-size: 0.8rem; color: var(--sp-c-c084fc,#c084fc); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">🎾 ${_t('create.matchFormat')}</p>
                <div id="gsm-presets" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-bottom:10px;"></div>
                <!-- ⭐ 2.1: o empate do set vive AQUI, na seção do formato, à parte dos botões —
                     e é por FASE (a eliminatória tem o seu, em âmbar). -->
                <div id="gsm-tieat-inline"></div>
                <!-- Advantage toggle (auto-hidden for beach tennis/padel) -->
                <div id="gsm-advantage-section" style="display:none;margin-top:10px;padding:10px 12px;background:rgba(168,85,247,0.04);border-radius:10px;border:1px solid rgba(168,85,247,0.1);">
                  <div class="toggle-row" style="padding:0;">
                    <div class="toggle-row-label"><span style="font-size:0.82rem;font-weight:600;">${_t('create.gsmAdvantageLabel')}</span><div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px;">${_t('create.gsmAdvantageDesc')}</div></div>
                    <label class="toggle-switch toggle-sm"><input type="checkbox" id="gsm-advantage-toggle" onchange="window._gsmAdvantageChanged()"><span class="toggle-slider"></span></label>
                  </div>
                </div>
                <!-- Summary -->
                <div id="gsm-summary" style="font-size:0.8rem;color:var(--text-muted);margin-top:10px;line-height:1.5;padding:8px 12px;background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03));border-radius:8px;display:none;"></div>
                <!-- Hidden fields to store config -->
                <input type="hidden" id="gsm-type" value="simple">
                <input type="hidden" id="gsm-setsToWin" value="1">
                <input type="hidden" id="gsm-gamesPerSet" value="6">
                <input type="hidden" id="gsm-tiebreakEnabled" value="true">
                <input type="hidden" id="gsm-tiebreakPoints" value="7">
                <input type="hidden" id="gsm-tiebreakMargin" value="2">
                <input type="hidden" id="gsm-twoPointAdvantage" value="true">
                <input type="hidden" id="gsm-setTwoPointAdvantage" value="true">
                <input type="hidden" id="gsm-tiebreakTwoPointAdvantage" value="true">
                <input type="hidden" id="gsm-tiebreakAt" value="g-1">
                <!-- Compatibilidade com os valores antigos; os controles atuais são tie-break ligado/desligado. -->
                <input type="hidden" id="gsm-tieRule" value="">
                <input type="hidden" id="gsm-superTiebreak" value="false">
                <input type="hidden" id="gsm-superTiebreakPoints" value="10">
                <input type="hidden" id="gsm-countingType" value="numeric">
                <input type="hidden" id="gsm-advantageRule" value="false">
                <input type="hidden" id="gsm-fixedSet" value="false">
                <input type="hidden" id="gsm-fixedSetGames" value="6">
                <input type="hidden" id="gsm-customRulesVersion" value="">
              </div>

              <!-- Categorias do Torneio (com o Rigor da inscrição no topo do box) -->
              <div style="background: rgba(168,85,247,0.06); border: 1px solid rgba(168,85,247,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <!-- Rigor da inscrição (v1.15.28) — no topo do box de Categorias.
                     Espectro Casual ↔ Oficial; travas duras entram gradualmente. -->
                <fieldset id="rigor-section" style="min-inline-size:0; padding:0 0 14px; margin:0 0 14px; border:0; border-bottom:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));">
                  <p style="margin: 0 0 0.6rem; font-size: 0.8rem; color: var(--sp-c-38bdf8,#38bdf8); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">🎚️ Rigor da inscrição</p>
                  <div style="display:flex; justify-content:space-between; font-size:0.66rem; color:var(--text-muted); font-weight:700; margin-bottom:2px;">
                    <span>Casual</span><span>Moderado</span><span>Oficial</span>
                  </div>
                  <input type="range" id="tourn-rigor-slider" aria-label="Rigor da inscrição" aria-valuetext="Casual" aria-describedby="tourn-rigor-desc" min="0" max="2" step="1" value="0" oninput="window._rigorLive(this.value)" style="width:100%; accent-color:#38bdf8;">
                  <input type="hidden" id="tourn-rigor" value="casual">
                  <div id="tourn-rigor-desc" style="font-size:0.74rem; color:var(--text-muted); margin-top:6px; line-height:1.45;">🎾 <b>Casual</b> — não verifica o histórico dos inscritos. Qualquer pessoa se inscreve; as categorias são só informativas.</div>
                  <!-- Informações exigidas (só quando o rigor não é Casual). Cada uma
                       vira requisito checado no "Inscrever-se". -->
                  <div id="rigor-require-block" style="display:none; margin-top:12px;">
                    <div style="font-size:0.72rem; color:var(--text-muted); font-weight:700; margin-bottom:6px;">Exigir dos inscritos:</div>
                    <div style="display:flex; flex-direction:column; gap:7px;">
                      <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:0.82rem;color:var(--text-main);cursor:pointer;"><span>⚧ Gênero</span><span class="toggle-switch" style="--toggle-on-bg:#38bdf8;--toggle-on-glow:rgba(56,189,248,0.3);--toggle-on-border:#38bdf8;"><input type="checkbox" id="rigor-req-gender"><span class="toggle-slider"></span></span></label>
                      <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:0.82rem;color:var(--text-main);cursor:pointer;"><span>🎯 Categoria (nível)</span><span class="toggle-switch" style="--toggle-on-bg:#38bdf8;--toggle-on-glow:rgba(56,189,248,0.3);--toggle-on-border:#38bdf8;"><input type="checkbox" id="rigor-req-category"><span class="toggle-slider"></span></span></label>
                      <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:0.82rem;color:var(--text-main);cursor:pointer;"><span>🎂 Idade</span><span class="toggle-switch" style="--toggle-on-bg:#38bdf8;--toggle-on-glow:rgba(56,189,248,0.3);--toggle-on-border:#38bdf8;"><input type="checkbox" id="rigor-req-age"><span class="toggle-slider"></span></span></label>
                      <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:0.82rem;color:var(--text-main);cursor:pointer;"><span>🎾 Histórico do LetzPlay no perfil</span><span class="toggle-switch" style="--toggle-on-bg:#38bdf8;--toggle-on-glow:rgba(56,189,248,0.3);--toggle-on-border:#38bdf8;"><input type="checkbox" id="rigor-req-history"><span class="toggle-slider"></span></span></label>
                    </div>

                  </div>
                  <p id="tourn-rigor-locked" class="text-muted" hidden>Este torneio usa o rigor definido na configuração das categorias.</p>
                </fieldset>
                <details id="tournament-optional-categories" class="sp-disclosure">
                <summary style="cursor:pointer;font-weight:600;color:var(--sp-c-a855f7,#a855f7);margin-bottom:0.75rem;">Categorias (opcional)</summary>
                <div style="margin-bottom:0.75rem;">
                  <label class="form-label" style="margin-bottom:6px;">${_t('create.genderCatLabel')}</label>
                  <div style="display:flex; gap:8px; flex-wrap:wrap;" id="gender-cat-buttons">
                    <button type="button" id="btn-cat-fem" onclick="window._toggleGenderCat('fem')" style="display:inline-flex;align-items:center;gap:5px;padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;"><span style="line-height:1;flex-shrink:0;">♀</span>${_t('create.catFem')}</button>
                    <button type="button" id="btn-cat-masc" onclick="window._toggleGenderCat('masc')" style="display:inline-flex;align-items:center;gap:5px;padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;"><span style="line-height:1;flex-shrink:0;">♂</span>${_t('create.catMasc')}</button>
                    <button type="button" id="btn-cat-misto-ale" onclick="window._toggleGenderCat('misto_aleatorio')" style="display:inline-flex;align-items:center;gap:5px;padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;"><span style="line-height:1;flex-shrink:0;">⚥</span>${_t('create.catMistoAle')}</button>
                    <button type="button" id="btn-cat-misto-obr" onclick="window._toggleGenderCat('misto_obrigatorio')" style="display:inline-flex;align-items:center;gap:5px;padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;"><span style="line-height:1;flex-shrink:0;">⚤</span>${_t('create.catMistoObr')}</button>
                  </div>
                  <input type="hidden" id="tourn-gender-categories" value="">
                  <small class="text-muted" style="display:block;margin-top:6px;">${_t('create.genderCatHint')}</small>
                </div>
                <div>
                  <label class="form-label" style="margin-bottom:6px;">${_t('create.skillCatLabel')}</label>
                  <!-- v1.2.2-beta: pills A, B, C, D, FUN. Indigo, multi-select. -->
                  <div style="display:flex; gap:8px; flex-wrap:wrap;" id="skill-cat-buttons">
                    <button type="button" data-skill="A" data-active="0" onclick="window._toggleSkillCat('A')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">A</button>
                    <button type="button" data-skill="B" data-active="0" onclick="window._toggleSkillCat('B')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">B</button>
                    <button type="button" data-skill="C" data-active="0" onclick="window._toggleSkillCat('C')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">C</button>
                    <button type="button" data-skill="D" data-active="0" onclick="window._toggleSkillCat('D')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">D</button>
                    <button type="button" data-skill="FUN" data-active="0" onclick="window._toggleSkillCat('FUN')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">FUN</button>
                  </div>
                  <input type="hidden" id="tourn-skill-categories" value="">
                  <small class="text-muted" style="display:block;margin-top:6px;">A é o nível mais alto (avançado), D o mais iniciante. FUN = categoria iniciante.</small>
                </div>

                <!-- v1.2.0-beta: Categorias por Idade -->
                <div style="margin-top:0.75rem;">
                  <label class="form-label" style="margin-bottom:6px;">Categorias por Idade</label>
                  <div style="display:flex; gap:8px; flex-wrap:wrap;" id="age-cat-buttons">
                    <button type="button" data-age="40+" onclick="window._toggleAgeCat('40+')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">40+</button>
                    <button type="button" data-age="50+" onclick="window._toggleAgeCat('50+')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">50+</button>
                    <button type="button" data-age="60+" onclick="window._toggleAgeCat('60+')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">60+</button>
                    <button type="button" data-age="70+" onclick="window._toggleAgeCat('70+')" style="padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18)); background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06)); color:var(--text-main); font-weight:500;">70+</button>
                  </div>
                  <input type="hidden" id="tourn-age-categories" value="">
                  <small class="text-muted" style="display:block;margin-top:6px;">Sub-bracket por faixa etária. Inscritos podem competir na categoria de habilidade, na de idade, ou em ambas. Sub-bracket também é separado por gênero.</small>
                </div>

                <!-- v2.1.80-beta: Categorias personalizadas (livres) — funcionam como a
                     habilidade: cruzam com gênero e viram sub-bracket. O inscrito escolhe
                     na inscrição; o organizador atribui/reatribui no gerenciador. -->
                <div style="margin-top:0.75rem;">
                  <label class="form-label" style="margin-bottom:6px;">Categorias personalizadas</label>
                  <div id="custom-cat-chips" style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;"></div>
                  <button type="button" id="btn-add-custom-cat" onclick="window._addCustomCat()" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.15s; white-space:nowrap; border:2px dashed rgba(20,184,166,0.5); background:rgba(20,184,166,0.08); color:var(--sp-c-5eead4,#5eead4); font-weight:600;"><span style="line-height:1;">＋</span> Adicionar categoria</button>
                  <input type="hidden" id="tourn-custom-categories" value="">
                  <small class="text-muted" style="display:block;margin-top:6px;">Categoria livre (ex.: Estreante, Profissional). Cruza com gênero como a habilidade e gera sub-bracket próprio. O inscrito escolhe na inscrição; você pode reatribuir no gerenciador de categorias.</small>
                </div>

                <div id="category-preview" style="display:none; margin-top:0.75rem; padding:8px 12px; background:rgba(168,85,247,0.08); border:1px solid rgba(168,85,247,0.2); border-radius:8px;">
                  <div style="font-size:0.7rem; color:var(--sp-c-a855f7,#a855f7); font-weight:600; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">${_t('create.catPreview')}</div>
                  <div id="category-preview-list" style="display:flex; flex-direction:column; gap:6px; font-size:0.8rem;"></div>
                </div>
                <input type="hidden" id="tourn-excluded-categories" value="">
                <!-- ⛔ LIMITE POR CATEGORIA É A FONTE DO TOTAL (29/set/2026).
                     Com categorias definidas, o organizador informa vagas por categoria;
                     maxParticipants é sempre a multiplicação mostrada abaixo. Não deixe
                     os dois inputs editáveis, pois 16 × 6 não pode salvar como 95. -->
                <div id="category-capacity-section" style="display:none; margin-top:0.9rem; padding:10px 12px; background:rgba(16,185,129,0.07); border:1px solid rgba(16,185,129,0.28); border-radius:9px;">
                  <div id="category-capacity-general">
                    <label class="form-label" for="tourn-max-per-category" style="margin-bottom:6px;">Máx. participantes por categoria</label>
                    <input type="number" class="form-control" id="tourn-max-per-category" min="1" inputmode="numeric" placeholder="Ex.: 16" oninput="window._syncCategoryCapacity({userChanged:true})" style="width:8ch;max-width:100%;box-sizing:content-box;">
                  </div>
                  <label style="display:flex;align-items:center;gap:9px;margin-top:10px;font-size:0.8rem;color:var(--text-main);cursor:pointer;">
                    <span class="toggle-switch toggle-sm"><input type="checkbox" id="tourn-custom-category-capacity" onchange="window._toggleCategoryCapacity(this.checked)"><span class="toggle-slider"></span></span>
                    Personalizar vagas por categoria
                  </label>
                  <input type="hidden" id="tourn-max-by-category" value="{}">
                  <div id="category-capacity-grid" style="display:none;grid-template-columns:repeat(auto-fill,minmax(150px,190px));gap:8px;margin-top:10px;"></div>
                  <div id="category-capacity-summary" style="margin-top:7px; font-size:0.78rem; color:var(--sp-c-6ee7b7,#6ee7b7); line-height:1.4;"></div>
                </div>
                <div id="category-cut-review-mount"></div>
                </details>
              </div>

              <!-- BOX CANÔNICO (v3.1.34): "Formação de duplas" + "W.O. (ausência)" num box
                   só. O label antes solto "Formação das duplas" virou o cabeçalho do box, que
                   agora cobre as 2 funções. W.O. usa a render CANÔNICA _woButtonsHtml(0) (a
                   mesma de TODAS as fases). #manual-pairing-container interno mantém o id pra
                   continuar escondendo/mostrando só a parte de duplas em Simples. -->
              <div class="mb-3" style="background: rgba(167,139,250,0.06); border: 1px solid rgba(167,139,250,0.22); border-radius: 12px; padding: 1rem;" id="pairing-wo-box">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-a78bfa,#a78bfa); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">🤝 Formação de duplas e ausências (W.O.)</p>
                <div id="manual-pairing-container">
                  <input type="hidden" id="manual-pairing" value="organizer_only">
                  <div class="toggle-row" style="padding:8px 12px;border-radius:10px;border:1px solid rgba(167,139,250,0.25);background:rgba(167,139,250,0.06);">
                    <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🤝</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.88rem;">Participantes podem formar suas duplas</span><div class="toggle-desc" style="font-size:0.72rem;margin-top:2px;">Ligado: cada um arrasta seu card sobre o de outro e a dupla fica pendente até o outro aceitar. Desligado: só o organizador monta as duplas. (Só vale em duplas.)</div></div></div>
                    <label class="toggle-switch" style="--toggle-on-bg:#a78bfa;--toggle-on-glow:rgba(167,139,250,0.3);--toggle-on-border:#a78bfa;"><input type="checkbox" id="manual-pairing-toggle" aria-label="Participantes formam duplas" onchange="window._syncManualPairing()"><span class="toggle-slider"></span></label>
                  </div>
                  <!-- v2.6.91: aviso quando formação manual liga Times mas Individual segue marcado (misto) -->
                  <div id="manual-pairing-notice" style="display:none;margin-top:8px;"></div>
                </div>
                <!-- W.O. é uma decisão pontual do organizador no card do jogo. A escolha
                     antiga individual/time foi removida do formulário: ambas as ações ficam
                     sempre disponíveis, com confirmação que explica o efeito. -->
                <div id="wo-scope-container" style="margin-top:0.9rem;padding-top:0.85rem;border-top:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));">
                  <input type="hidden" id="wo-scope" value="individual">
                  <div style="font-size:0.78rem;line-height:1.45;color:var(--text-muted);"><b style="color:var(--sp-c-fca5a5,#fca5a5);">⚠️ W.O.</b> No jogo, a organização escolhe entre W.O. individual (com suplente elegível) e desclassificação da dupla inteira (sem suplente).</div>
                </div>
              </div>

              <!-- (Inscrições durante a fase movida pra logo abaixo do Agendamento de Sorteios — v2.6.51) -->

              <!-- v2.6.63: Pontuação Avançada agora usa a render CANÔNICA (mesma da Fase 1 e fases extras). -->
              ${window._advScoringHtml(0)}

              <!-- ⛔ 2.1: a seção solta "🎾 Tie-break do set" SAIU DAQUI.
                   Ordem do dono (22/ago/2026): _"essa sessão tie break do set não tem mais
                   sentido. temos a sessão formato da partida que já define isso por fase. não
                   pode ter em 2 lugares na mesma fase."_
                   Ela era phase-agnostic: escrevia no gsm-tiebreakAt da fase INICIAL, então
                   numa fase 2 com formato próprio a tela mostrava um gatilho e o jogo usava
                   outro. Hoje quem decide "em que placar o set empata" e "o que acontece nesse
                   empate" é o bloco FORMATO DA PARTIDA, por fase — fonte única.
                   [[project_formato_da_partida_por_fase]] · [[feedback_unify_dual_entry_points]] -->

              <!-- Classificação (Personalizada × Em blocos) — logo após o Lançamento de
                   Resultados (v3.1.34). Render CANÔNICA _classifModeHtml(0), a MESMA das fases
                   extras. Visível só em Eliminatórias/Grupos (#elim-settings + visibilidade). -->
              <div id="elim-settings" style="display:none; background: rgba(239,68,68,0.06); border: 1px solid rgba(239,68,68,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-f87171,#f87171); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.classificationSection')}</p>
                ${window._classifModeHtml(0)}
              </div>

              <!-- ═══════════ FIM BOX FASE 1 ═══════════ -->
              </div>

              <!-- + Adicionar fase (fases 2+ — cada uma com as mesmas configs da Fase 1) -->
              <div class="form-group mb-3" id="phases-section">
                <div id="phases-list"></div>
                <button type="button" id="add-phase-btn" onclick="window._addPhase()" style="margin-top:4px;padding:10px 16px;border-radius:10px;font-size:0.84rem;cursor:pointer;border:2px dashed rgba(129,140,248,0.55);background:rgba(99,102,241,0.08);color:var(--sp-c-818cf8,#818cf8);font-weight:600;width:100%;transition:all 0.15s;">+ Adicionar fase</button>
                <small class="text-muted" style="display:block;margin-top:8px;">Adicione fases para criar etapas com formato e origem próprios (ex.: <em>Liga classificatória</em> → <em>Eliminatória Ouro/Prata</em>). Cada fase tem as mesmas configurações da Fase 1.</small>
              </div>

              <!-- Datas e Horários movidos pro box da Fase (sob o Formato, antes da Estimativa) — v2.6.46 -->


              <!-- Campos periocidade de sorteio: Suíço -->
              <div id="suico-draw-schedule-fields" style="display:none; background: rgba(99,102,241,0.05); border: 1px solid rgba(99,102,241,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.5rem; font-size: 0.8rem; color: var(--sp-c-818cf8,#818cf8); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.swissDrawSchedule')}</p>
                <div style="display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap;margin-bottom:0.5rem;">
                  <div class="form-group" style="margin:0;flex:0 0 auto;">
                    <label class="form-label" style="font-size:0.7rem;margin-bottom:2px;">${_t('create.dateLabel')}</label>
                    <input type="date" class="form-control" id="suico-first-draw-date" style="width:130px;padding:6px 8px;font-size:0.85rem;">
                  </div>
                  <div class="form-group" style="margin:0;flex:0 0 auto;">
                    <label class="form-label" style="font-size:0.7rem;margin-bottom:2px;">${_t('create.timeLabel')}</label>
                    <input type="time" class="form-control" id="suico-first-draw-time" value="19:00" style="width:100px;padding:6px 8px;font-size:0.85rem;">
                  </div>
                  <div class="form-group" style="margin:0;flex:0 0 auto;">
                    <label class="form-label" style="font-size:0.7rem;margin-bottom:2px;">${_t('create.repeatEvery')}</label>
                    <div style="display:flex;align-items:center;gap:4px;">
                      <input type="number" class="form-control" id="suico-draw-interval" min="1" max="90" value="7" style="width:55px;padding:6px 8px;font-size:0.85rem;text-align:center;">
                      <span style="font-size:0.8rem;color:var(--text-muted);white-space:nowrap;">${_t('create.daysUnit')}</span>
                    </div>
                  </div>
                </div>
                <div class="form-group" style="margin:0;">
                  <div class="toggle-row">
                    <div class="toggle-row-label"><div><span style="font-weight:bold; color:var(--text-color);">${_t('create.manualDraw')}</span><div class="toggle-desc">${_t('create.swissManualDrawDesc')}</div></div></div>
                    <label class="toggle-switch"><input type="checkbox" id="suico-manual-draw"><span class="toggle-slider"></span></label>
                  </div>
                </div>
                <!-- L6.R2.1 · AVISO DE FUSO INDETERMINADO. Persistente (não é toast): fica
                     enquanto o problema existir. Ele NÃO bloqueia nada — o sorteio manual
                     segue disponível — e NÃO promete agendamento enquanto o fuso for
                     desconhecido, que é justamente o que a tela não pode afirmar. -->
                <div id="aviso-fuso-indeterminado" style="display:none;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.45);border-radius:10px;padding:10px 12px;margin-top:10px;">
                  <div style="font-size:0.82rem;font-weight:700;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:4px;">⚠️ ${_t('create.tzUnknownTitle')}</div>
                  <div style="font-size:0.76rem;color:var(--text-muted);line-height:1.5;">${_t('create.tzUnknownBody')}</div>
                </div>
              </div>

              <!-- (Fases do torneio movido para logo após o box FASE 1) -->

              <!-- Local e Quadras -->
              <div id="venue-photo-box" style="background: rgba(16,185,129,0.06); border: 1px solid rgba(16,185,129,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <p style="margin: 0 0 0.75rem; font-size: 0.8rem; color: var(--sp-c-34d399,#34d399); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.venueSection')}</p>
                <div class="mb-2">
                  <div class="form-group" style="flex:1;">
                    <label class="form-label">${_t('create.venueLabel')}</label>
                    <div style="position:relative;display:flex;gap:6px;margin-bottom:8px;" id="venue-autocomplete-container">
                      <input type="text" class="form-control" id="tourn-venue" placeholder="${_t('create.venuePlaceholder')}"
                        style="flex:1;box-sizing:border-box;font-size:0.8rem;" autocomplete="off">
                      <button type="button" onclick="window._venueLocateMe()" class="btn btn-sm" style="background:var(--primary-color);color:#fff;border:none;white-space:nowrap;font-size:0.75rem;padding:6px 10px;" title="Usar minha localização">📍</button>
                      <div id="venue-suggestions" style="display:none; position:absolute; top:100%; left:0; right:0; z-index:9999; background:var(--bg-card);border:1px solid var(--border-color); border-radius:10px; margin-top:4px; max-height:220px; overflow-y:auto; box-shadow:0 8px 24px rgba(0,0,0,0.5);"></div>
                    </div>
                    ${typeof window._venuePrefChipsHtml === 'function' ? window._venuePrefChipsHtml() : ''}
                    <div id="venue-create-map" style="display:none;width:100%;height:180px;border-radius:10px;overflow:hidden;border:1px solid var(--border-color);margin-bottom:8px;background:#1a1a2e;"></div>
                    <div id="venue-osm-info" style="display:none; margin-top:5px; font-size:0.75rem; color:var(--text-muted); display:flex; align-items:center; gap:5px;"></div>
                    <!-- Acesso do local: dois estados sempre visíveis, como Privado/Público.
                         REGRESSÃO: não restaurar o antigo rótulo único à direita do switch;
                         “Acesso restrito” podia parecer apenas uma legenda e escondia que o
                         controle estava desligado. O checkbox continua significando o estado
                         da DIREITA: acesso aberto ao público. -->
                    <div style="margin-top:8px;">
                      ${window._lateEnrollmentModeSwitchHtml({ id: 'venue-access-mode', inputId: 'toggle-venue-public', mode: 'venue-access', on: true, left: _t('create.venueAccessRestricted'), right: _t('create.venueAccessOpen'), leftColor: '#f87171', rightColor: '#34d399', leftToggleBg: 'rgba(248,113,113,0.28)', rightGlow: 'rgba(52,211,153,0.36)', ariaPrefix: _t('create.venueAccessAria'), onchange: 'window._onVenueAccessToggle()', descId: 'venue-access-desc', desc: _t('create.openDesc') })}
                    </div>
                    <input type="hidden" id="tourn-venue-access" value="">
                    <input type="hidden" id="tourn-venue-lat" value="">
                    <input type="hidden" id="tourn-venue-lon" value="">
                    <input type="hidden" id="tourn-venue-address" value="">
                    <input type="hidden" id="tourn-venue-place-id" value="">
                    <!-- L6.R2.1: os campos ESTRUTURADOS do Places. A tela já extraía a
                         cidade pra montar o rótulo e a jogava fora; agora ela é persistida,
                         que é o que o resolvedor de fuso consegue ler. -->
                    <input type="hidden" id="tourn-venue-city" value="">
                    <input type="hidden" id="tourn-venue-state" value="">
                    <input type="hidden" id="tourn-venue-country" value="">
                    <input type="hidden" id="tourn-venue-photo-url" value="">
                  </div>
                </div>
                <div class="courts-row" style="display:flex; gap:10px; align-items:flex-start; margin-bottom:0.5rem;">
                  <div class="form-group courts-count-field" style="flex:0 0 110px;max-width:110px;">
                    <label class="form-label">${_t('create.courtsLabel')}</label>
                    <input type="number" class="form-control" id="tourn-court-count" aria-label="Número de quadras" min="1" max="50" value="1" style="width:100%;box-sizing:border-box;text-align:center;" oninput="window._onCourtCountChange()">
                  </div>
                  <div class="form-group" style="flex:1; min-width:0;">
                    <label class="form-label">${_t('create.courtNamesLabel')} <small style="opacity:0.6;">${_t('create.courtNamesSep')}</small></label>
                    <input type="text" class="form-control" id="tourn-court-names" placeholder="Ex: Quadra Central, Quadra 1, Quadra 2" style="width:100%;" oninput="window._onCourtNamesInput()">
                    <small class="text-muted" style="display:block;margin-top:4px;" id="court-names-hint">${_t('create.courtHint')}</small>
                  </div>
                </div>
              </div>

              <!-- Weather Forecast -->
              <div id="weather-forecast" style="display:none; margin-bottom:0.75rem; background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.2); border-radius:10px; padding:10px 14px;">
                <div style="font-size:0.7rem; font-weight:600; color:var(--sp-c-60a5fa,#60a5fa); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">${_t('create.weatherSection')}</div>
                <div id="weather-content"></div>
              </div>

              <!-- (Estimativa de tempo movida para o topo do box FASE 1) -->

              <!-- (Formato das Partidas / GSM movido para o box FASE 1) -->

              <!-- Sistema de Pontos Avançado (apenas Liga / Suíço) -->

              <!-- Inscrição e Limite -->
              <div class="d-flex gap-2 mb-3">
                <div class="form-group full-width" id="cap-max-container">
                  <label class="form-label">${_t('create.maxParticipants')}</label>
                  <input type="number" class="form-control" id="tourn-max-participants" min="2" placeholder="${_t('create.noLimit')}" oninput="window._updateAutoCloseVisibility(); window._recalcDuration()" onchange="if(window._f2Rn && document.getElementById('f2-sched-n')) window._f2Rn(document.getElementById('f2-sched-n').value)">
                </div>
                <div class="form-group full-width">
                  <label class="form-label">${_t('create.gameType')}</label>
                  <input type="hidden" id="tourn-team-size" value="2">
                  <input type="hidden" id="tourn-game-types" value="duplas">
                  <div id="game-type-buttons" style="display:flex;flex-direction:column;gap:8px;">
                    <div class="toggle-row" style="padding:8px 12px;border-radius:10px;border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03));">
                      <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🏸</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.88rem;">${_t('create.gameSimples')}</span><div class="toggle-desc" style="font-size:0.72rem;margin-top:2px;">${_t('create.simplesSideDesc')}</div></div></div>
                      <label class="toggle-switch" style="--toggle-on-bg:#3b82f6;--toggle-on-glow:rgba(59,130,246,0.3);--toggle-on-border:#3b82f6;"><input type="checkbox" id="game-toggle-simples" aria-label="Modo simples" onchange="window._syncGameTypeToggles()"><span class="toggle-slider"></span></label>
                    </div>
                    <div class="toggle-row" style="padding:8px 12px;border-radius:10px;border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03));">
                      <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🏖️</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.88rem;">${_t('create.gameDuplas')}</span><div class="toggle-desc" style="font-size:0.72rem;margin-top:2px;">${_t('create.duplasSideDesc')}</div></div></div>
                      <label class="toggle-switch" style="--toggle-on-bg:#3b82f6;--toggle-on-glow:rgba(59,130,246,0.3);--toggle-on-border:#3b82f6;"><input type="checkbox" id="game-toggle-duplas" aria-label="Modo duplas" checked onchange="window._syncGameTypeToggles()"><span class="toggle-slider"></span></label>
                    </div>
                  </div>
                  <small class="text-muted" style="display:block;margin-top:6px;" id="game-type-desc">${_t('create.gameTypeHint')}</small>
                </div>
              </div>

              <!-- Modelo de inscrição: corrida (cap) vs sorteio de vagas (draw).
                   v2.6.87: só aparece quando há Máx. Participantes (= nº de vagas).
                   Sem limite → não há corrida nem sorteio (visibilidade em _updateAutoCloseVisibility). -->
              <div class="form-group mb-3" id="enroll-model-section">
                <label class="form-label">Modelo de inscrição</label>
                <input type="hidden" id="enrollment-limit-mode" value="cap">
                <div id="enroll-limit-mode-buttons" style="display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid rgba(129,140,248,.3);border-radius:10px;">
                  <span id="elm-label-cap" style="font-weight:700;color:var(--sp-c-c7d2fe,#c7d2fe);">🏁 Limite com corrida</span>
                  <label class="toggle-switch"><input type="checkbox" id="elm-mode-toggle" aria-label="Limite com corrida ou vagas com sorteio" onchange="window._syncEnrollLimitMode()"><span class="toggle-slider"></span></label>
                  <span id="elm-label-draw" style="font-weight:700;color:var(--text-muted);">🎲 Vagas com sorteio</span>
                </div>
                <!-- Config do modo Vagas (oculto salvo no modo draw) -->
                <div id="draw-slots-container" style="display:none;margin-top:10px;padding:10px 12px;border-radius:10px;border:1px solid rgba(167,139,250,0.25);background:rgba(167,139,250,0.06);">
                  <label class="form-label" style="margin-bottom:4px;">Número de vagas</label>
                  <input type="number" class="form-control" id="tourn-target-slots" min="1" placeholder="Ex.: 24" oninput="window._recalcDuration()">
                  <small class="text-muted" style="display:block;margin-top:4px;" id="target-slots-hint">vagas = duplas/times</small>
                  <div style="margin-top:10px;">
                    <label class="form-label" style="margin-bottom:6px;">Chamada da lista de espera</label>
                    <input type="hidden" id="call-policy" value="present">
                    <div style="display:flex;flex-direction:column;gap:8px;" id="call-policy-buttons">
                      <div class="toggle-row" id="cp-row-present" style="padding:8px 12px;border-radius:10px;border:1px solid rgba(167,139,250,0.25);background:rgba(167,139,250,0.08);">
                        <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🏃</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.84rem;">Quem chegar primeiro</span><div class="toggle-desc" style="font-size:0.7rem;margin-top:2px;">O próximo da fila é quem fizer check-in primeiro (presença).</div></div></div>
                        <label class="toggle-switch" style="--toggle-on-bg:#a78bfa;--toggle-on-glow:rgba(167,139,250,0.3);--toggle-on-border:#a78bfa;"><input type="checkbox" id="cp-toggle-present" aria-label="Chamada por presença" checked onchange="window._syncCallPolicy('present')"><span class="toggle-slider"></span></label>
                      </div>
                      <div class="toggle-row" id="cp-row-locked" style="padding:8px 12px;border-radius:10px;border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));background:var(--sp-g-255-255-255-003,rgba(255,255,255,0.03));">
                        <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🔒</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.84rem;">Ordem do sorteio (travada)</span><div class="toggle-desc" style="font-size:0.7rem;margin-top:2px;">A fila segue a ordem sorteada; entra o próximo presente nela.</div></div></div>
                        <label class="toggle-switch" style="--toggle-on-bg:#a78bfa;--toggle-on-glow:rgba(167,139,250,0.3);--toggle-on-border:#a78bfa;"><input type="checkbox" id="cp-toggle-locked" aria-label="Ordem travada do sorteio" onchange="window._syncCallPolicy('locked')"><span class="toggle-slider"></span></label>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div id="waitlist-config-section" style="padding:12px;margin-bottom:14px;border:1px solid rgba(129,140,248,.3);border-radius:10px;">
                <label style="display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;font-weight:700;">Lista de espera
                  <span class="toggle-switch"><input type="checkbox" id="waitlist-enabled" onchange="window._syncWaitlistConfig()"><span class="toggle-slider"></span></span>
                </label>
                <div id="waitlist-config-fields" style="display:none;margin-top:10px;">
                  <label class="form-label" for="waitlist-capacity">Máximo de pessoas na lista de espera</label>
                  <input type="number" class="form-control" id="waitlist-capacity" min="1" max="999" value="4" style="width:100px;box-sizing:border-box;text-align:center;">
                  <small class="text-muted" style="display:block;margin-top:6px;">Quando as vagas terminarem, os próximos inscritos entram na lista pela ordem de inscrição. O primeiro da fila é chamado para uma vaga liberada.</small>
                </div>
              </div>

              <!-- (Categorias movido para o box FASE 1) -->

              <!-- v2.7.83: "Modo de Inscrição" REMOVIDO da UI — inscrição é sempre
                   INDIVIDUAL. O enrollmentMode é DERIVADO no save: 'misto' quando o
                   pareamento (Participantes podem formar duplas) está ligado, senão
                   'individual'. Os toggles Individual/Times ficam OCULTOS, só como
                   mecanismo da derivação (driven por _syncManualPairing). -->
              <div class="form-group mb-3" id="inscricao-section">
                <input type="hidden" id="select-inscricao" value="individual">
                <div id="enroll-mode-buttons" style="display:none;">
                  <div class="toggle-row" id="enroll-row-individual">
                    <label><input type="checkbox" id="enroll-toggle-individual" checked onchange="window._syncEnrollToggles()"></label>
                  </div>
                  <div class="toggle-row" id="enroll-row-team">
                    <label><input type="checkbox" id="enroll-toggle-team" onchange="window._syncEnrollToggles()"></label>
                  </div>
                </div>
                <small id="enroll-mode-desc" style="display:none;"></small>
                <!-- Times Sorteados Separados dos Montados (duas categorias) — só em Duplas
                     (visibilidade controlada por _syncGameTypeToggles). Ligar isto liga
                     automaticamente "Participantes podem formar duplas". -->
                <input type="hidden" id="mixed-pairing-separated" value="false">
                <div id="mixed-pairing-container" style="margin-top:8px;">
                  <label class="form-label">Categorias de duplas</label>
                  <div class="toggle-row" id="mixed-pairing-row" style="padding:8px 12px;border-radius:10px;border:1px solid rgba(167,139,250,0.25);background:rgba(167,139,250,0.06);">
                    <div class="toggle-row-label" style="gap:8px;"><span class="toggle-icon">🆚</span><div><span style="font-weight:600;color:var(--text-color);font-size:0.88rem;">Times Sorteados Separados dos Montados</span><div class="toggle-desc" id="mixed-pairing-desc" style="font-size:0.72rem;margin-top:2px;">Desligado: duplas montadas e sorteadas disputam juntas, numa categoria só.</div></div></div>
                    <label class="toggle-switch" style="--toggle-on-bg:#a78bfa;--toggle-on-glow:rgba(167,139,250,0.3);--toggle-on-border:#a78bfa;"><input type="checkbox" id="mixed-pairing-toggle" aria-label="Separar duplas montadas das sorteadas" onchange="window._syncMixedPairing()"><span class="toggle-slider"></span></label>
                  </div>
                </div>
              </div>

              <!-- (Formação das duplas movida pra dentro do box FASE 1 — v2.6.49) -->

              <!-- Auto-close por vagas: vale para qualquer formato com limite. O motor
                   transacional é o mesmo; restringir o controle à eliminatória fazia o
                   organizador concluir, erradamente, que grupos/ligas não podiam lotar. -->
              <div class="form-group mb-3" id="auto-close-container" style="display:none;">
                <div class="toggle-row">
                  <div class="toggle-row-label"><span class="toggle-icon">⚡</span><div><span style="font-weight:bold;color:var(--text-color);">${_t('create.autoCloseLabel')}</span><div class="toggle-desc">${_t('create.autoCloseDesc')}</div></div></div>
                  <label class="toggle-switch"><input type="checkbox" id="tourn-auto-close"><span class="toggle-slider"></span></label>
                </div>
              </div>


              <!-- (Inscrições durante a fase movida pra dentro do box FASE 1 — v2.6.49) -->


              <!-- (Classificação movido para o box FASE 1) -->

              <!-- Critério principal e desempates da fase classificatória -->
              <div id="tiebreaker-section" style="background: rgba(88,166,255,0.06); border: 1px solid rgba(88,166,255,0.15); border-radius: 12px; padding: 1rem; margin-bottom: 1rem;">
                <div id="ranking-primary-choice">
                <h3 style="margin:0 0 .65rem;color:var(--text-main);font-size:1rem;">${_t('create.rankingPrimaryLabel')}</h3>
                <input type="hidden" id="ranking-primary" value="games_diff">
                <div role="group" aria-label="${_t('create.rankingPrimaryLabel')}" id="ranking-primary-buttons" style="display:flex;flex-wrap:wrap;justify-content:flex-start;gap:7px;margin-bottom:.55rem;">
                  <button type="button" data-ranking-primary="games_diff" aria-pressed="true" onclick="window._setRankingPrimary('games_diff')" class="btn btn-secondary btn-sm">Saldo de games</button>
                  <button type="button" data-ranking-primary="wins" aria-pressed="false" onclick="window._setRankingPrimary('wins')" class="btn btn-secondary btn-sm">Vitórias</button>
                  <button type="button" data-ranking-primary="points" aria-pressed="false" onclick="window._setRankingPrimary('points', true)" class="btn btn-secondary btn-sm">Pontos avançados</button>
                </div>
                <small class="text-muted" id="ranking-primary-desc" style="display:block;margin-bottom:0.65rem;">${_t('create.rankingPrimaryDesc')}</small>
                <small id="ranking-started-warning" style="display:none;color:var(--sp-c-fbbf24,#fbbf24);margin-bottom:.65rem;">${_t('create.rankingPrimaryStartedWarning')}</small>
                </div>
                <div id="result-entry-section" style="padding:.8rem 0;border-top:1px solid rgba(88,166,255,.18);">
                  <p style="margin:0 0 .6rem;font-size:.8rem;color:var(--sp-c-60a5fa,#60a5fa);font-weight:600;text-transform:uppercase;letter-spacing:1px;">Quem lança os placares?</p>
                  ${window._resultEntryButtonsHtml(0)}
                  <input type="hidden" id="select-result-entry" value="organizer">
                </div>
                <div id="tie-resolution-section"></div>
                <div id="tiebreaker-criteria-section">
                <p style="margin: .85rem 0 0.5rem; font-size: 0.8rem; color: var(--sp-c-58a6ff,#58a6ff); font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">${_t('create.tiebreakerSection')}</p>
                <small class="text-muted" style="display:block;margin-bottom:0.5rem;">${_t('create.tiebreakerDesc')}</small>
                <div id="ranking-recommendations" role="status" style="margin:0 0 .75rem;padding:.7rem .8rem;border:1px solid rgba(52,211,153,.28);border-radius:10px;background:rgba(52,211,153,.06);font-size:.78rem;line-height:1.45;color:var(--text-main);">
                  <div style="font-weight:700;color:var(--sp-c-34d399,#34d399);margin-bottom:.2rem;">💡 Recomendação Scoreplace</div>
                  <div id="ranking-recommendations-copy">A recomendação será atualizada conforme o critério principal escolhido.</div>
                  <button id="ranking-recommendations-apply" type="button" class="btn btn-secondary btn-sm" onclick="window._applyRankingRecommendations()" style="display:none;margin-top:.55rem;">Aplicar sugestão</button>
                </div>
                <div style="display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-bottom:0.6rem;"><button type="button" class="btn btn-secondary btn-sm" onclick="window._tbExcludeAll()">${_t('create.tbExcludeAll')}</button><button type="button" onclick="window._resetTiebreakers()" style="padding:5px 12px;border-radius:8px;border:1px solid rgba(88,166,255,0.35);background:rgba(88,166,255,0.1);color:var(--sp-c-58a6ff,#58a6ff);font-size:0.74rem;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">↺ ${_t('create.tbResetBtn')}</button></div>
                <ul id="tiebreaker-list" style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px;">
                  <li draggable="true" data-tb="pontos_avancados" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:rgba(251,191,36,0.06);border:1px solid rgba(251,191,36,0.2);border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 💯 ${_t('create.tbAdvancedPoints')} <small style="color:var(--text-muted); font-size:0.65rem;">${_t('create.tbAdvancedPointsNote')} <span onclick="event.stopPropagation();event.preventDefault();window._showTiebreakInfo('pontos_avancados')" style="cursor:pointer;font-size:1.2em;opacity:1;padding:0 1px;" title="${_t('create.tbInfoBtn')}">ℹ️</span></small></span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="confronto_direto" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" title="${_t('create.tbHeadToHeadTip')}" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 🆚 ${_t('create.tbHeadToHead')}</span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="saldo_pontos" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" title="${_t('create.tbPointDiffTip')}" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> ⚖️ ${_t('create.tbPointDiff')}</span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="vitorias" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" title="${_t('create.tbWinsTip')}" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 🏆 ${_t('create.tbWins')}</span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="buchholz" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" title="${_t('create.tbBuchholzTip')}" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 💪 ${_t('create.tbBuchholz')} <small style="color:var(--text-muted); font-size:0.65rem;">(${_t('create.tbBuchholzAbbr')}) <span onclick="event.stopPropagation();event.preventDefault();window._showTiebreakInfo('buchholz')" style="cursor:pointer;font-size:1.2em;opacity:1;padding:0 1px;" title="${_t('create.tbInfoBtn')}">ℹ️</span></small></span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="sonneborn_berger" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" title="${_t('create.tbSonnebornTip')}" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> ⭐ ${_t('create.tbSonneborn')} <small style="color:var(--text-muted); font-size:0.65rem;">(${_t('create.tbSonnebornAbbr')}) <span onclick="event.stopPropagation();event.preventDefault();window._showTiebreakInfo('sonneborn_berger')" style="cursor:pointer;font-size:1.2em;opacity:1;padding:0 1px;" title="${_t('create.tbInfoBtn')}">ℹ️</span></small></span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="antiguidade" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 👴 ${_t('create.tbOldest')} <small style="color:var(--text-muted); font-size:0.65rem;">${_t('create.tbOldestNote')}</small></span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                  <li draggable="true" data-tb="sorteio" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 🎲 ${_t('create.tbRandom')}</span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move class="cancel-x-btn" onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="--cx-size:20px;margin-left:auto;" title="${_t('create.tbRemoveBtn')}">✕</button></span></li>
                </ul>
                <p style="margin: 1rem 0 0.4rem; font-size: 0.78rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">${_t('create.tbExcludedSection')}</p>
                <small class="text-muted" style="display:block;margin-bottom:0.5rem;">${_t('create.tbExcludedDesc')}</small>
                <ul id="tiebreaker-excluded-list" style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px;min-height:40px;border:1px dashed rgba(255,255,255,0.12);border-radius:8px;padding:6px;">
                  <li draggable="true" data-tb="juventude" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:0.4;">⠿</span><span style="display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;flex:1 1 auto;min-width:0;"> 👶 ${_t('create.tbYoungest')} <small style="color:var(--text-muted); font-size:0.65rem;">${_t('create.tbYoungestNote')}</small></span><span style="display:flex;align-items:center;flex:0 0 auto;margin-left:auto;"><button type="button" data-tb-move onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="margin-left:auto;background:none;border:none;cursor:pointer;color:var(--sp-c-34d399,#34d399);font-weight:700;font-size:0.95rem;padding:0 6px;line-height:1;" title="${_t('create.tbRestoreBtn')}">↩</button></span></li>
                  <li draggable="true" data-tb="saldo_games" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:.4;">⠿</span><span style="flex:1;">🎾 ${_t('create.tbGamesDiff')}</span><button type="button" data-tb-move onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="background:none;border:0;color:var(--sp-c-34d399,#34d399);cursor:pointer;" title="${_t('create.tbRestoreBtn')}">↩</button></li>
                  <li draggable="true" data-tb="games_vencidos" ontouchstart="window._onTiebreakerTouchStart(event)" ontouchmove="window._onTiebreakerTouchMove(event)" ontouchend="window._onTiebreakerTouchEnd(event)" style="background:var(--sp-g-255-255-255-005,rgba(255,255,255,0.05));border:1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1));border-radius:8px;padding:8px 12px;cursor:grab;display:flex;align-items:center;gap:6px;font-size:0.85rem;color:var(--text-bright);user-select:none;"><span style="opacity:.4;">⠿</span><span style="flex:1;">🎾 ${_t('create.tbGamesWon')}</span><button type="button" data-tb-move onclick="event.stopPropagation();event.preventDefault();window._tbMove(this)" style="background:none;border:0;color:var(--sp-c-34d399,#34d399);cursor:pointer;" title="${_t('create.tbRestoreBtn')}">↩</button></li>
                </ul>
                </div>
              </div>

            </form>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(createInteractiveElement(modalHtml));
    if (window.ScoreplaceFormOverview) {
      window.ScoreplaceFormOverview.mount(document.getElementById('form-create-tournament'), window);
    }

    // Inscrição é uma seção única: os controles continuam com os mesmos IDs e
    // handlers, mas agora acompanham a abertura do painel Inscrições.
    var registrationContent = document.querySelector('#registration-settings .registration-settings-content');
    if (registrationContent) {
      ['rigor-section', 'enroll-model-section', 'auto-close-container'].forEach(function (id) {
        var section = document.getElementById(id);
        if (section) registrationContent.appendChild(section);
      });
    }

    // Mantém as seções irmãs no template; o format2 desloca pontuação e desempate
    // para dentro da classificatória junto com os demais controles da fase.
    (function () {
      var tb = document.getElementById('tiebreaker-section');
      var f1 = document.getElementById('fase1-box');
      var ps = document.getElementById('phases-section');
      if (tb && f1 && ps && tb.parentNode) {
        tb.parentNode.insertBefore(f1, tb.nextSibling);
        f1.parentNode.insertBefore(ps, f1.nextSibling);
      }
    })();

    // Render the centralized back header with action buttons (Voltar + Carregar + Salvar Template + Descartar + Salvar)
    if (typeof window._renderCreateTournamentHeader === 'function') {
      window._renderCreateTournamentHeader();
    }

    // Add Google Places Autocomplete styling for dark theme
    if (!document.getElementById('google-places-style')) {
      const style = document.createElement('style');
      style.id = 'google-places-style';
      style.textContent = `
        .pac-container {
          background-color: var(--bg-card) !important;
          border: 1px solid var(--border-color) !important;
          border-radius: 10px !important;
          box-shadow: 0 8px 24px rgba(0,0,0,0.4) !important;
          color: var(--text-main) !important;
        }
        .pac-item {
          padding: 10px 14px !important;
          border-bottom: 1px solid rgba(255,255,255,0.05) !important;
          cursor: pointer !important;
          transition: background 0.1s !important;
        }
        .pac-item:hover {
          background-color: rgba(255,255,255,0.06) !important;
        }
        .pac-item-selected {
          background-color: rgba(99,102,241,0.2) !important;
        }
        .pac-item-query {
          font-size: 0.85rem !important;
          font-weight: 600 !important;
          color: var(--text-bright) !important;
        }
        .pac-matched {
          font-weight: 700 !important;
        }
      `;
      document.head.appendChild(style);
    }

    // Setup tiebreaker drag-and-drop
    window._setRankingPrimary = function(value, fromUser) {
      if (['points', 'wins', 'games_diff'].indexOf(value) < 0) return;
      if (value === 'points' && fromUser) {
        var advanced = document.getElementById('adv-scoring-enabled');
        if (advanced && !advanced.checked) { advanced.checked = true; window._onAdvScoringToggle(0); }
      }
      var input = document.getElementById('ranking-primary');
      if (input) input.value = value;
      document.querySelectorAll('#ranking-primary-buttons [data-ranking-primary]').forEach(function(button) {
        var active = button.dataset.rankingPrimary === value;
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        button.classList.toggle('ranking-primary-active', active);
      });
      if (typeof window._updateRankingPrimaryModeLabel === 'function') window._updateRankingPrimaryModeLabel();
    };
    window._updateRankingPrimaryModeLabel = function() {
      var advancedToggle = document.getElementById('adv-scoring-enabled');
      var enabled = !!(advancedToggle && advancedToggle.checked);
      var input = document.getElementById('ranking-primary');
      var value = input ? input.value : 'games_diff';
      var points = document.querySelector('#ranking-primary-buttons [data-ranking-primary="points"]');
      if (points) points.textContent = 'Pontos avançados';
      var desc = document.getElementById('ranking-primary-desc');
      var detailKey = value === 'games_diff' ? 'create.rankingPrimaryGamesDiffDesc'
        : value === 'wins' ? 'create.rankingPrimaryWinsDesc'
        : enabled ? 'create.rankingPrimaryAdvancedDesc' : 'create.rankingPrimaryPointsDesc';
      if (desc) desc.textContent = _t(detailKey);
      if (typeof window._updateRankingRecommendations === 'function') window._updateRankingRecommendations();
    };
    window._setRankingPrimary('games_diff');
    window._updateRankingPrimaryModeLabel();
    const tbList = document.getElementById('tiebreaker-list');
    const tbExcluded = document.getElementById('tiebreaker-excluded-list');
    if (tbList) {
      // v2.2.47: helpers compartilhados pros dois boxes (ativo + não considerados)
      var _tbAllLis = function() { return Array.prototype.slice.call(document.querySelectorAll('#tiebreaker-list li, #tiebreaker-excluded-list li')); };
      var _tbClearMarks = function() { _tbAllLis().forEach(function(li) { li.style.borderTop = ''; }); };

      // Atualiza o botão ✕/↩ conforme o box em que o critério está
      // v1.2.39: o estado ATIVO usa o ✕ CANÔNICO (.cancel-x-btn — círculo vermelho, anel
      // branco, X branco); o estado EXCLUÍDO é ↩ (reativar), que NÃO é cancelamento e por
      // isso não leva o cânone. Alterna a CLASSE, não só a cor. cssText escreve o estilo
      // COMPLETO em cada estado (cssText substitui tudo — nunca contar com o que havia).
      window._tbUpdateRowControls = function(li) {
        if (!li) return;
        var btn = li.querySelector('[data-tb-move]');
        if (!btn) return;
        var inExcluded = li.parentNode && li.parentNode.id === 'tiebreaker-excluded-list';
        if (inExcluded) {
          btn.classList.remove('cancel-x-btn');
          btn.textContent = '↩';
          btn.style.cssText = 'margin-left:auto;background:none;border:none;cursor:pointer;color:var(--sp-c-34d399,#34d399);font-weight:700;font-size:0.95rem;padding:0 6px;line-height:1;';
          btn.title = (window._t ? window._t('create.tbRestoreBtn') : 'Reativar critério');
        } else {
          btn.classList.add('cancel-x-btn');
          btn.textContent = '✕';
          btn.style.cssText = '--cx-size:20px;margin-left:auto;';
          btn.title = (window._t ? window._t('create.tbRemoveBtn') : 'Não considerar este critério');
        }
      };

      // Antiguidade x Juventude são MUTUAMENTE EXCLUSIVOS — manter no máximo um
      // no box ativo; o outro vai pros não considerados.
      window._tbNormalizeAge = function(preferKey) {
        var active = document.getElementById('tiebreaker-list');
        var excluded = document.getElementById('tiebreaker-excluded-list');
        if (!active || !excluded) return;
        ['antiguidade', 'juventude'].forEach(function(k) {
          if (k === preferKey) return;
          var li = active.querySelector('li[data-tb="' + k + '"]');
          if (li) { excluded.appendChild(li); window._tbUpdateRowControls(li); }
        });
      };

      // Clique no ✕ (ativo→excluído) ou ↩ (excluído→ativo)
      window._tbMove = function(btn) {
        var li = btn.closest('li'); if (!li) return;
        var active = document.getElementById('tiebreaker-list');
        var excluded = document.getElementById('tiebreaker-excluded-list');
        if (!active || !excluded) return;
        if(document.activeElement===btn) {
          var source=li.parentNode, neighbor=li.nextElementSibling || li.previousElementSibling;
          var next=neighbor && neighbor.querySelector('[data-tb-move]');
          if(!next){source.tabIndex=-1;next=source;}
          next.focus({preventScroll:true});
        }
        var inActive = li.parentNode === active;
        var key = li.dataset.tb;
        if (inActive) {
          excluded.appendChild(li);
        } else {
          active.appendChild(li);
          if (key === 'antiguidade' || key === 'juventude') window._tbNormalizeAge(key);
        }
        window._tbUpdateRowControls(li);
        if (typeof window._updateRankingRecommendations === 'function') window._updateRankingRecommendations();
      };

      // Sugere apenas redundâncias exatas com o critério principal. Critérios correlatos
      // (por exemplo, saldo de games e vitórias) continuam disponíveis para desempatar.
      var _rankingRedundancy = {
        games_diff: { key: 'saldo_games', label: 'Saldo de games' },
        wins: { key: 'vitorias', label: 'Vitórias' },
        points: { key: 'pontos_avancados', label: 'Pontos avançados (PA)' }
      };
      window._updateRankingRecommendations = function() {
        var primaryInput = document.getElementById('ranking-primary');
        var primary = primaryInput && primaryInput.value || 'games_diff';
        var copy = document.getElementById('ranking-recommendations-copy');
        var apply = document.getElementById('ranking-recommendations-apply');
        if (!copy || !apply || !primaryInput) return;
        var duplicate = _rankingRedundancy[primary];
        if (!duplicate) {
          copy.textContent = 'Não há redundância exata identificada nesta configuração. Os critérios são usados em sequência: cada um só desempata quem continuar empatado nos anteriores.';
          apply.style.display = 'none';
          return;
        }
        var activeList = document.getElementById('tiebreaker-list');
        var excludedList = document.getElementById('tiebreaker-excluded-list');
        var activeDuplicate = activeList && activeList.querySelector('li[data-tb="' + duplicate.key + '"]');
        var excludedDuplicate = excludedList && excludedList.querySelector('li[data-tb="' + duplicate.key + '"]');
        var primaryLabel = primary === 'games_diff' ? 'saldo de games' : primary === 'wins' ? 'vitórias' : 'pontos avançados';
        var formatNote = '';
        try {
          var cfg = typeof window._f2GetConfig === 'function' ? window._f2GetConfig() : null;
          if (cfg && cfg.classifAtiva === true && cfg.parceria === 'super_eight' && Number(cfg.rodadas && cfg.rodadas.n) === 7) {
            formatNote = ' No Super 8 com oito atletas, todos fazem sete partidas; aproveitamento é apenas vitórias divididas por sete e não acrescenta um desempate.';
          }
        } catch (e) {}
        if (activeDuplicate) {
          copy.textContent = 'Como ' + primaryLabel + ' já é o critério principal, “' + duplicate.label + '” repete a mesma medida e não desempata ninguém. Os demais critérios continuam na ordem escolhida.' + formatNote;
          apply.style.display = '';
        } else if (excludedDuplicate) {
          copy.textContent = '“' + duplicate.label + '” mede a mesma coisa que o critério principal (' + primaryLabel + ') e já está fora da ordem. Os demais critérios só atuam quando os anteriores mantêm o empate.' + formatNote;
          apply.style.display = 'none';
        } else {
          copy.textContent = 'O critério principal é ' + primaryLabel + '. Nesta lista não há uma cópia exata dele; os critérios escolhidos só são aplicados se os anteriores mantiverem o empate.' + formatNote;
          apply.style.display = 'none';
        }
      };
      window._applyRankingRecommendations = function() {
        var primaryInput = document.getElementById('ranking-primary');
        var duplicate = primaryInput && _rankingRedundancy[primaryInput.value];
        var activeList = document.getElementById('tiebreaker-list');
        var excludedList = document.getElementById('tiebreaker-excluded-list');
        var li = duplicate && activeList && activeList.querySelector('li[data-tb="' + duplicate.key + '"]');
        if (li && excludedList) {
          excludedList.appendChild(li);
          window._tbUpdateRowControls(li);
        }
        window._updateRankingRecommendations();
      };
      window._updateRankingRecommendations();

      window._tbExcludeAll = function() {
        var active = document.getElementById('tiebreaker-list');
        var excluded = document.getElementById('tiebreaker-excluded-list');
        if (!active || !excluded) return;
        var originalOrder = ['pontos_avancados', 'confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio', 'juventude', 'saldo_games', 'games_vencidos'];
        Array.from(active.querySelectorAll('li[data-tb]')).forEach(function(li) {
          excluded.appendChild(li);
          window._tbUpdateRowControls(li);
        });
        originalOrder.forEach(function(key) {
          var li = Array.from(excluded.querySelectorAll('li[data-tb]')).find(function(item) { return item.dataset.tb === key; });
          if (li) excluded.appendChild(li);
        });
      };

      // Arranjo SUGERIDO dos critérios (ordem ativa + excluídos). Fonte única do reset.
      // Bate com a ordem inicial dos <li> no HTML da seção de desempate.
      var _TB_DEFAULT_ACTIVE = ['pontos_avancados', 'confronto_direto', 'saldo_pontos', 'vitorias', 'buchholz', 'sonneborn_berger', 'antiguidade', 'sorteio'];
      var _TB_DEFAULT_EXCLUDED = ['juventude', 'saldo_games', 'games_vencidos'];
      // Restaura os critérios de desempate pra ordem + divisão (ativo/excluído) sugeridas.
      // Reusa os <li> existentes (appendChild move o nó; iterar na ordem default reordena).
      window._resetTiebreakers = function() {
        var T = window._t || function(k){ return k; };
        var active = document.getElementById('tiebreaker-list');
        var excluded = document.getElementById('tiebreaker-excluded-list');
        if (!active || !excluded) return;
        var _find = function(key) { return document.querySelector('#tiebreaker-list li[data-tb="' + key + '"], #tiebreaker-excluded-list li[data-tb="' + key + '"]'); };
        _TB_DEFAULT_ACTIVE.forEach(function(key) {
          var li = _find(key);
          if (li) { active.appendChild(li); if (window._tbUpdateRowControls) window._tbUpdateRowControls(li); }
        });
        _TB_DEFAULT_EXCLUDED.forEach(function(key) {
          var li = _find(key);
          if (li) { excluded.appendChild(li); if (window._tbUpdateRowControls) window._tbUpdateRowControls(li); }
        });
        if (window.showNotification) window.showNotification('🎯 ' + T('create.tbResetBtn'), T('create.tbResetToast'), 'success');
        if (typeof window._updateRankingRecommendations === 'function') window._updateRankingRecommendations();
      };

      let dragItem = null;
      var _attachTbDnd = function(listEl) {
        if (!listEl) return;
        listEl.addEventListener('dragstart', (e) => {
          dragItem = e.target.closest('li');
          if (dragItem) {
            dragItem.style.opacity = '0.4';
            e.dataTransfer.effectAllowed = 'move';
          }
        });
        listEl.addEventListener('dragend', (e) => {
          if (dragItem) dragItem.style.opacity = '1';
          dragItem = null;
          _tbClearMarks();
        });
        listEl.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const target = e.target.closest('li');
          _tbClearMarks();
          if (target && target !== dragItem) target.style.borderTop = '2px solid #58a6ff';
        });
        listEl.addEventListener('drop', (e) => {
          e.preventDefault();
          if (!dragItem) return;
          const target = e.target.closest('li');
          if (target && target !== dragItem) {
            target.parentNode.insertBefore(dragItem, target);
          } else if (!target) {
            listEl.appendChild(dragItem);
          }
          _tbClearMarks();
          window._tbUpdateRowControls(dragItem);
          var k = dragItem.dataset.tb;
          if ((k === 'antiguidade' || k === 'juventude') && dragItem.parentNode && dragItem.parentNode.id === 'tiebreaker-list') {
            window._tbNormalizeAge(k);
          }
        });
      };
      _attachTbDnd(tbList);
      _attachTbDnd(tbExcluded);

      // Touch drag-and-drop for tiebreaker criteria
      let _touchDragEl = null;
      let _touchDragClone = null;

      window._onTiebreakerTouchStart = function(e) {
        const item = e.target.closest('[draggable]');
        if (!item) return;
        _touchDragEl = item;
        _touchDragClone = item.cloneNode(true);
        _touchDragClone.style.position = 'fixed';
        _touchDragClone.style.opacity = '0.7';
        _touchDragClone.style.pointerEvents = 'none';
        _touchDragClone.style.zIndex = '9999';
        _touchDragClone.style.width = item.offsetWidth + 'px';
        document.body.appendChild(_touchDragClone);
        const touch = e.touches[0];
        _touchDragClone.style.left = touch.clientX + 'px';
        _touchDragClone.style.top = touch.clientY + 'px';
        item.style.opacity = '0.3';
      };

      window._onTiebreakerTouchMove = function(e) {
        if (!_touchDragEl) return;
        e.preventDefault();
        const touch = e.touches[0];
        if (_touchDragClone) {
          _touchDragClone.style.left = touch.clientX + 'px';
          _touchDragClone.style.top = (touch.clientY - 20) + 'px';
        }
        if (typeof window._dragAutoScrollOnTouchMove === 'function') window._dragAutoScrollOnTouchMove(e);
      };

      window._onTiebreakerTouchEnd = function(e) {
        if (!_touchDragEl) return;
        if (_touchDragClone) _touchDragClone.remove();
        _touchDragEl.style.opacity = '1';

        const touch = e.changedTouches[0];
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        const targetItem = target ? target.closest('[draggable]') : null;
        const targetList = target ? target.closest('#tiebreaker-list, #tiebreaker-excluded-list') : null;

        if (targetItem && targetItem !== _touchDragEl) {
          // insere relativo ao item alvo (mesmo que seja em outro box)
          const container = targetItem.parentNode;
          if (container === _touchDragEl.parentNode) {
            const items = Array.from(container.querySelectorAll('[draggable]'));
            const fromIdx = items.indexOf(_touchDragEl);
            const toIdx = items.indexOf(targetItem);
            if (fromIdx < toIdx) container.insertBefore(_touchDragEl, targetItem.nextSibling);
            else container.insertBefore(_touchDragEl, targetItem);
          } else {
            container.insertBefore(_touchDragEl, targetItem);
          }
        } else if (targetList && targetList !== _touchDragEl.parentNode) {
          // soltou num box vazio (ou área sem item) — move pro fim daquele box
          targetList.appendChild(_touchDragEl);
        }

        if (typeof window._tbUpdateRowControls === 'function') window._tbUpdateRowControls(_touchDragEl);
        var _tk = _touchDragEl.dataset.tb;
        if ((_tk === 'antiguidade' || _tk === 'juventude') && _touchDragEl.parentNode && _touchDragEl.parentNode.id === 'tiebreaker-list' && typeof window._tbNormalizeAge === 'function') {
          window._tbNormalizeAge(_tk);
        }

        _touchDragEl = null;
        _touchDragClone = null;
        if (typeof window._dragAutoScrollStop === 'function') window._dragAutoScrollStop();
      };
    }
  }

  // Tamanho de time por modalidade — DERIVADO da fonte única window.SPORT_RULES.
  const _sportTeamDefaults = window._sportTeamDefaultsMap();

  // ── Sport Button Selection ──
  window._selectSport = function(btn) {
    // Deselect all sport buttons
    var btns = document.querySelectorAll('#sport-buttons .sport-btn');
    btns.forEach(function(b) {
      b.classList.remove('sport-btn-active');
      b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))';
      b.style.background = 'rgba(255,255,255,0.06)';
      b.style.color = 'var(--text-main)';
    });
    // Select clicked
    btn.classList.add('sport-btn-active');
    btn.style.border = '2px solid #fbbf24';
    btn.style.background = 'rgba(251,191,36,0.15)';
    btn.style.color = '#fbbf24';
    // Sync hidden select
    var sel = document.getElementById('select-sport');
    if (sel) {
      var val = btn.getAttribute('data-sport');
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].text === val || sel.options[i].value === val) { sel.selectedIndex = i; break; }
      }
    }
    window._onSportChange();
  };

  // ── Game Type (Simples/Duplas) Toggle ──
  window._syncGameTypeToggles = function() {
    var tgS = document.getElementById('game-toggle-simples');
    var tgD = document.getElementById('game-toggle-duplas');
    if (!tgS || !tgD) return;
    var sOn = tgS.checked;
    var dOn = tgD.checked;
    // Prevent both off
    if (!sOn && !dOn) { tgD.checked = true; dOn = true; }

    var gameTypesField = document.getElementById('tourn-game-types');
    var teamSizeField = document.getElementById('tourn-team-size');

    if (sOn && dOn) {
      if (gameTypesField) gameTypesField.value = 'simples,duplas';
      if (teamSizeField) teamSizeField.value = '2';
    } else if (dOn) {
      if (gameTypesField) gameTypesField.value = 'duplas';
      if (teamSizeField) teamSizeField.value = '2';
    } else {
      if (gameTypesField) gameTypesField.value = 'simples';
      if (teamSizeField) teamSizeField.value = '1';
    }
    // v2.7.83: "Participantes podem formar duplas" + "Times Sorteados Separados" só
    // valem em DUPLAS (dOn). Em Simples puro, escondem e desligam (cascata: pareamento
    // off → separados off + modo individual).
    var _mpc = document.getElementById('manual-pairing-container');
    var _sepc = document.getElementById('mixed-pairing-container');
    if (_mpc) _mpc.style.display = dOn ? '' : 'none';
    if (_sepc) _sepc.style.display = dOn ? '' : 'none';
    if (!dOn) {
      var _mp = document.getElementById('manual-pairing-toggle');
      if (_mp && _mp.checked) { _mp.checked = false; if (typeof window._syncManualPairing === 'function') window._syncManualPairing(); }
    }

    // Update description
    var descEl = document.getElementById('game-type-desc');
    if (descEl) {
      if (sOn && dOn) descEl.textContent = _t('create.singlesDoubles');
      else if (sOn) descEl.textContent = _t('create.singlesOnly');
      else descEl.textContent = _t('create.doublesOnly');
    }

    if (typeof window._updateCategoryPreview === 'function') window._updateCategoryPreview();
  };
  // Legacy compat
  window._toggleGameType = function(type) {
    var tgS = document.getElementById('game-toggle-simples');
    var tgD = document.getElementById('game-toggle-duplas');
    if (!tgS || !tgD) return;
    if (type === 'simples') { tgS.checked = true; tgD.checked = false; }
    else if (type === 'duplas') { tgS.checked = false; tgD.checked = true; }
    else if (type === 'ambos') { tgS.checked = true; tgD.checked = true; }
    window._syncGameTypeToggles();
  };

  // ── Formato Button Selection ──
  var _formatoDescs = {
    'elim_simples': _t('create.descElimSimples'),
    'elim_dupla': _t('create.descElimDupla'),
    'grupos_mata': _t('create.descGrupos'),
    'liga': _t('create.descLiga')
  };
  var _drawModeDescs = {
    'sorteio': _t('create.drawModeSorteioDesc'),
    'rei_rainha': _t('create.drawModeMonarchDesc'),
    'round_robin': 'O sorteio é pré-gerado: ao fim de cada turno, todos os jogadores da categoria terão se enfrentado.'
  };
  var _enrollModeDescs = {
    'individual': _t('create.enrollModeIndividualDesc'),
    'time': _t('create.enrollModeTimeDesc'),
    'misto': _t('create.enrollModeMistoDesc')
  };
  // v2.6.66: o picker exibe 3 categorias (Pontos Corridos / Fase de Grupos /
  // Eliminatórias). A categoria é mapeada pro valor INTERNO de t.format (intocado):
  // pontos→'liga', grupos→'grupos_mata', elim→'elim_simples'|'elim_dupla' (toggle Dupla).
  window._selectFormato = function(btn) {
    var cat = btn.getAttribute('data-fmt');
    var btns = document.querySelectorAll('#formato-buttons .formato-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-fmt') === cat) {
        b.classList.add('formato-btn-active');
        b.style.border = '2px solid #3b82f6';
        b.style.background = 'rgba(59,130,246,0.12)';
        b.style.color = '#60a5fa';
        b.style.fontWeight = '700';
        b.style.boxShadow = '0 0 12px rgba(59,130,246,0.2)';
      } else {
        b.classList.remove('formato-btn-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))';
        b.style.background = 'rgba(255,255,255,0.05)';
        b.style.color = 'var(--text-main)';
        b.style.fontWeight = '700';
        b.style.boxShadow = 'none';
      }
    });
    var duplaEl = document.getElementById('toggle-dupla-elim');
    var value = (cat === 'pontos') ? 'liga'
              : (cat === 'grupos') ? 'grupos_mata'
              : (duplaEl && duplaEl.checked) ? 'elim_dupla' : 'elim_simples';
    // Sync hidden select (fonte única de verdade para todo o resto do form)
    var sel = document.getElementById('select-formato');
    if (sel) { sel.value = value; }
    // Update description
    var descEl = document.getElementById('formato-desc');
    if (descEl) descEl.textContent = _formatoDescs[value] || '';
    window._onFormatoChange();
  };

  // Toggle Dupla Eliminatória — alterna elim_simples ↔ elim_dupla mantendo
  // a categoria Eliminatórias ativa. Só age quando Eliminatórias está selecionado.
  window._toggleDuplaElim = function(checked) {
    var sel = document.getElementById('select-formato');
    if (!sel) return;
    var activeBtn = document.querySelector('#formato-buttons .formato-btn.formato-btn-active');
    if (activeBtn && activeBtn.getAttribute('data-fmt') !== 'elim') return;
    var value = checked ? 'elim_dupla' : 'elim_simples';
    sel.value = value;
    var descEl = document.getElementById('formato-desc');
    if (descEl) descEl.textContent = _formatoDescs[value] || '';
    window._onFormatoChange();
  };

  // ── Rigor da inscrição (Casual ↔ Oficial) — 3 stops ──
  window._RIGOR_LEVELS = ['casual', 'moderado', 'oficial'];
  window._RIGOR_DESCS = {
    casual: '🎾 <b>Casual</b> — não verifica o histórico dos inscritos. Qualquer pessoa se inscreve; as categorias são só informativas.',
    moderado: '🔎 <b>Moderado</b> — por enquanto, o app avisa se faltarem dados do perfil, e a inscrição pode seguir. As regras do modo intermediário ainda estão em definição.',
    oficial: '🏆 <b>Oficial</b> — escolha abaixo o que deve constar no perfil. A inscrição também respeita as categorias de gênero e idade do torneio.'
  };
  window._rigorLive = function(v) {
    var lvl = window._RIGOR_LEVELS[+v] || 'casual';
    var hid = document.getElementById('tourn-rigor'); if (hid) hid.value = lvl;
    var slider = document.getElementById('tourn-rigor-slider');
    if (slider) slider.setAttribute('aria-valuetext', lvl.charAt(0).toUpperCase() + lvl.slice(1));
    var d = document.getElementById('tourn-rigor-desc'); if (d) d.innerHTML = window._RIGOR_DESCS[lvl] || '';
    // toggles "Exigir dos inscritos" só valem fora do Casual
    var rb = document.getElementById('rigor-require-block'); if (rb) rb.style.display = (lvl === 'casual') ? 'none' : 'block';
  };
  window._setRigorFromValue = function(lvl, locked) {
    var idx = window._RIGOR_LEVELS.indexOf(lvl); if (idx < 0) idx = 0;
    var sl = document.getElementById('tourn-rigor-slider'); if (sl) sl.value = String(idx);
    var section = document.getElementById('rigor-section');
    if (section) section.disabled = !!locked;
    var note = document.getElementById('tourn-rigor-locked');
    if (note) note.hidden = !locked;
    window._rigorLive(idx);
  };

  // ── Draw Mode Selection (Sorteio / Rei/Rainha) ──
  window._selectDrawMode = function(btn) {
    var value = btn.getAttribute('data-value');
    var btns = document.querySelectorAll('#draw-mode-buttons .draw-mode-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-value') === value) {
        b.classList.add('draw-mode-active');
        b.style.border = '2px solid #34d399';
        b.style.background = 'rgba(16,185,129,0.15)';
        b.style.color = '#34d399';
        b.style.fontWeight = '600';
      } else {
        b.classList.remove('draw-mode-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))';
        b.style.background = 'rgba(255,255,255,0.06)';
        b.style.color = 'var(--text-main)';
        b.style.fontWeight = '600';
      }
    });
    var hidden = document.getElementById('draw-mode');
    if (hidden) hidden.value = value;
    var descEl = document.getElementById('draw-mode-desc');
    if (descEl) descEl.textContent = _drawModeDescs[value] || '';
    // Show/hide Rei/Rainha config and update dependent fields
    var rrFields = document.getElementById('rei-rainha-fields');
    var _fmtVal = document.getElementById('select-formato').value;
    if (rrFields) rrFields.style.display = (value === 'rei_rainha' && _fmtVal !== 'liga') ? 'block' : 'none';
    // Show/hide "Todos contra todos" config (Liga only)
    var rrConfig = document.getElementById('round-robin-fields');
    if (rrConfig) rrConfig.style.display = (value === 'round_robin') ? 'block' : 'none';
    // Re-trigger format change to sync Liga round format toggle etc.
    window._onFormatoChange();
  };

  // ── Formato (configurador único format2) ──
  // v4.4.x (Camada 2): o antigo construtor de fases 2+ (window._extraPhases) foi REMOVIDO.
  // O configurador único window.FORMAT2 (format2.js + format2-ui.js) é a fonte única de
  // t.phases; a config crua vive em t.fmt2. Só resta o nome custom da Fase 1 (espelho).
  window._phase1Name = window._phase1Name || '';
  // ⚰️ v4.4.x DELETADO: _phaseLateEnrollHtml + _setPhaseDraw (construtor de fases fase-2+).
  // ⚰️ v4.4.x DELETADO: _updatePhaseDrawExplain / _recalcPhaseRounds / _applyPhaseRounds /
  // _phaseDrawScheduleHtml (agendamento de sorteio por fase — construtor fase-2+ morto).
  // ─── Sistema de Pontuação (GSM) por fase — modelo OVERRIDE — v2.6.69 ───
  // ph.scoring null = herda o padrão do torneio; senão = override da fase.
  // (Personalizado fica no padrão do torneio — o modal global é hardwired à Fase 1.)
  window._currentSportName = function() {
    var sportEl = document.getElementById('select-sport');
    if (!sportEl || !sportEl.options[sportEl.selectedIndex]) return '';
    // FONTE ÚNICA (_sportBaseName, store.js) — era a 3ª cópia da mesma regex.
    var _txt = sportEl.options[sportEl.selectedIndex].text;
    return (typeof window._sportBaseName === 'function')
      ? window._sportBaseName(_txt)
      : _txt.replace(/^[^\wÀ-ɏ]+/u, '').trim();
  };
  // ⚰️ v4.4.x DELETADO: _phaseGsmSelectPreset / _phaseGsmAdvantage / _phaseGsmHtml (GSM por fase — construtor fase-2+ morto).
  // (removido v4.3.3: _phaseDests tinha rótulos "Ouro"/"Prata" hardcoded e zero callers —
  //  o nome de cada linha é 100% do organizador via mapping[i].label. Sem defaults de nome.)
  // ⚰️ v4.4.x DELETADO: _addPhase / _removePhase (construtor de empilhamento de fases fase-2+).
  // Stubs no-op: o botão #add-phase-btn é removido do DOM pelo _F2_REMOVE (format2); os stubs
  // só garantem que qualquer onclick residual não lance "is not a function".
  window._addPhase = function(){};
  window._removePhase = function(){};

  // v4.4.3: monta o CONFIGURADOR ÚNICO (format2) dentro do #fase1-box e ESCONDE os
  // controles de estrutura antigos (formato/modo/grupos/liga/elim/rei-rainha/etc.).
  // GSM, categorias, datas, W.O. e lançamento continuam do form. Idempotente: esconde
  // sempre; monta a config só 1× (não reinicia a cada _onFormatoChange).
  window._f2MountInEditForm = function () {
    var box = document.getElementById('fase1-box');
    if (!box || !window.FORMAT2 || typeof window._f2MountInForm !== 'function') return;
    // v4.4.18: ISOLAMENTO COMPLETO do construtor antigo (pedido do dono — "tira o fallback
    // de ação, senão não temos segurança de que o novo funciona"). Os controles de ESTRUTURA
    // que o format2 substitui inteiramente são REMOVIDOS do DOM (não só escondidos): assim não
    // há como o construtor antigo vazar nem dirigir o save. Se o format2 quebrar, some (óbvio)
    // em vez de silenciosamente cair no velho. Antes de remover, qualquer input/select COM id é
    // realocado escondido no #fase1-box (o save/_onFormatoChange acessam por id).
    var _F2_REMOVE = ['fase1-header-row', 'formato-buttons', 'formato-desc', 'dupla-elim-row',
      'elim-settings', 'grupos-fields', 'rei-rainha-fields', 'round-robin-fields',
      'phases-list', 'phases-section', 'draw-mode-buttons', 'draw-mode-desc'];
    _F2_REMOVE.forEach(function (id) {
      Array.prototype.forEach.call(document.querySelectorAll('#' + id), function (el) {
        if (el.querySelectorAll) Array.prototype.forEach.call(el.querySelectorAll('input[id],select[id],textarea[id]'), function (f) { f.style.display = 'none'; try { box.appendChild(f); } catch (e) {} });
        try { el.remove(); } catch (e) {}
      });
    });
    // Config específica de Liga/Suíço (season/inatividade/agendamento) que o format2 ainda não
    // cobre guarda inputs escondidos que _onFormatoChange toca → ESCONDE (não remove).
    ['suico-fields', 'liga-fields', 'suico-draw-schedule-fields', 'game-type-desc']
      .forEach(function (id) { Array.prototype.forEach.call(document.querySelectorAll('#' + id), function (el) { el.style.setProperty('display', 'none', 'important'); }); });
    // v4.4.9: os toggles de FORMAÇÃO DE DUPLAS ficam VISÍVEIS (o dono quer os detalhados):
    // "Times Sorteados Separados dos Montados" (#mixed-pairing-container) vai LOGO ABAIXO
    // de "Participantes podem formar suas duplas" (#manual-pairing-container). A visibilidade
    // por disputa (só duplas) é sincronizada pelo format2 (_syncTeamSize).
    var _mpc = document.getElementById('manual-pairing-container');
    var _mixc = document.getElementById('mixed-pairing-container');
    if (_mpc && _mixc && _mpc.parentElement) {
      try { _mpc.parentElement.insertBefore(_mixc, _mpc.nextSibling); } catch (e) {}
    }
    // Esconde os labels órfãos "Formato" e "Modo de Sorteio".
    var fb = document.getElementById('formato-buttons');
    if (fb) { var fg = fb.closest ? fb.closest('.form-group') : null; if (fg) { var l1 = fg.querySelector('label.form-label'); if (l1) l1.style.display = 'none'; } }
    var dmb = document.getElementById('draw-mode-buttons');
    if (dmb && dmb.parentElement) { var l2 = dmb.parentElement.querySelector('label.form-label'); if (l2) l2.style.display = 'none'; }
    // (cabeçalho "FASE 1" já escondido acima via #fase1-header-row — sincretismo, sem fases.)
    // v4.4.6: esconde o "Tipo de Jogo" (Simples/Duplas) antigo — o format2 "Disputa" já
    // faz isso, e só mostra o toggle onde o esporte permite singles (tênis/tênis de mesa).
    // O hidden #tourn-team-size fica no DOM (só oculto); o format2 sincroniza o value.
    var gtb = document.getElementById('game-type-buttons');
    if (gtb) { var gg = gtb.closest ? gtb.closest('.form-group') : null; (gg || gtb).style.display = 'none'; }
    var gtd = document.getElementById('game-type-desc'); if (gtd) gtd.style.display = 'none';
    // v4.4.53: "Modo de Sorteio" órfão — o wrapper #draw-mode-container só guarda o label
    // (os botões/desc já saíram no _F2_REMOVE); o format2 ("Formação das equipes") cobre isso.
    // Esconde a frase inteira.
    var _dmc = document.getElementById('draw-mode-container'); if (_dmc) _dmc.style.setProperty('display', 'none', 'important');
    // v4.4.53: "Categorias" sai de DENTRO do #fase1-box e vai pra ANTES dele — fica entre
    // "Máx. Participantes" (inscrição) e o Formato (fase classificatória). Idempotente: mover
    // nó já reposicionado é no-op. Save lê por id (posição no DOM não importa).
    //
    // ⚠️ v1.9.115: o "Formato da Partida" (#gsm-section) SAIU daqui. Desde a 1.9.111 ele não é
    // mais do torneio inteiro: é o formato da FASE INICIAL, e quem o posiciona é o format2-ui
    // (_EXT_IDS → slot #f2-classif-extra, dentro do box da fase). Havia DUAS pontas mexendo no
    // mesmo nó: esta linha o puxava pra FORA da fase e, quando o mount já existia, a função
    // retornava logo abaixo sem nunca recolocá-lo. Como o render chama _f2MountInEditForm() e
    // o setTimeout logo depois chama DE NOVO, o resultado na tela era sempre o da 2ª chamada —
    // o bloco solto acima das fases, com cara de "formato único do torneio inteiro".
    var _formParent = box.parentElement;
    if (_formParent) {
      // Primeiro, dimensão e infraestrutura do evento. Esses campos já existiam,
      // mas apareciam depois das regras da chave. Mover os próprios nós preserva
      // os valores digitados, listeners e IDs usados pelo save.
      var _capacity = document.getElementById('cap-max-container');
      var _capacityRow = _capacity && _capacity.parentElement;
      var _venue = document.getElementById('venue-photo-box');
      if (_capacityRow && _capacityRow.parentElement === _formParent) {
        try { _formParent.insertBefore(_capacityRow, box); } catch (e) {}
      }
      var _enrollmentModel = document.getElementById('enroll-model-section');
      var _waitlistConfig = document.getElementById('waitlist-config-section');
      if (_enrollmentModel && _enrollmentModel.parentElement) { try { _formParent.insertBefore(_enrollmentModel, box); } catch (e) {} }
      if (_waitlistConfig && _waitlistConfig.parentElement) { try { _formParent.insertBefore(_waitlistConfig, box); } catch (e) {} }
      if (_venue && _venue.parentElement === _formParent) {
        try { _formParent.insertBefore(_venue, box); } catch (e) {}
      }
      // Bloco de categorias (sem id próprio): sobe de #gender-cat-buttons até o filho DIRETO
      // de #fase1-box (posição inicial) OU de #formParent (já realocado numa render anterior) —
      // assim o achamos de novo mesmo depois de movido (senão a ordem invertia entre re-renders).
      var _catBlock = null, _gcb = document.getElementById('gender-cat-buttons');
      if (_gcb) {
        var _pp = _gcb;
        while (_pp && _pp.parentElement && _pp.parentElement.id !== 'fase1-box' && _pp.parentElement !== _formParent) _pp = _pp.parentElement;
        if (_pp && _pp.parentElement && (_pp.parentElement.id === 'fase1-box' || _pp.parentElement === _formParent)) _catBlock = _pp;
      }
      // Ordem final determinística: capacidade · local/quadras · categorias ·
      // decisões do torneio (com o formato da partida na fase inicial).
      if (_catBlock && _catBlock.parentElement) { try { _formParent.insertBefore(_catBlock, box); } catch (e) {} }
      // v1.15.28: o Rigor da inscrição vive DENTRO do box de Categorias (no topo),
      // então acompanha a realocação do bloco de categorias — sem mover separado.
    }
    // Injeta o mount e inicia a config (default do esporte ou t.fmt2 do torneio em edição).
    // v4.4.17: editId-aware — se já há mount PRA ESTE torneio, mantém (não apaga config
    // em andamento). Se o torneio mudou (ou saiu de edição pra criação), reconstrói.
    var editId = (document.getElementById('edit-tournament-id') || {}).value || '';
    var _existing = document.getElementById('f2-config-mount');
    if (_existing) {
      if (_existing.getAttribute('data-f2-editid') === editId) {
        // Mesmo contexto → mantém a config em andamento. Mas REAFIRMA a posição das seções do
        // form que vivem DENTRO das fases (#gsm-section, datas, inscrições, proporção): esta
        // função roda várias vezes por render e é o único caminho que passa por aqui sem
        // re-montar. Idempotente — recolocar nó já no slot é no-op.
        if (typeof window._f2PlaceExtSections === 'function') { try { window._f2PlaceExtSections(); } catch (e) {} }
        return;
      }
      // Capacidade, pontuação e agenda pertencem à ficha; sobrevivem à troca do configurador.
      if (typeof window._f2StashExtSections === 'function') window._f2StashExtSections();
      try { _existing.remove(); } catch (e) {}
    }
    var mount = document.createElement('div');
    mount.id = 'f2-config-mount';
    mount.setAttribute('data-f2-editid', editId);
    mount.style.cssText = 'margin:2px 0 10px;';
    try { box.insertBefore(mount, box.children[1] || null); } catch (e) { box.appendChild(mount); }
    var sport = (typeof window._currentSportName === 'function' && window._currentSportName()) || 'Beach Tennis';
    var initCfg = null, tourn = null;
    if (editId) {
      var editing = window._editingTournament;
      tourn = editing && String(editing.id) === String(editId) ? editing : null;
      if (tourn && tourn.fmt2) {
        initCfg = JSON.parse(JSON.stringify(tourn.fmt2));
        // Com a classificatória desligada, a decisão de times fica guardada no fmt2
        // para um religamento futuro; a leitura efetiva do torneio devolve times OFF.
        if (initCfg.classifAtiva !== false) {
          var markedTeamIntent = initCfg.teamCompetition && initCfg.teamCompetition.enabled === true &&
            initCfg.teamCompetition.rankingDecisionVersion === 1 ? initCfg.teamCompetition : null;
          var savedTeamCompetition = markedTeamIntent || (window.ScoreplaceTeamCompetition && window.ScoreplaceTeamCompetition.configurationForTournament
            ? window.ScoreplaceTeamCompetition.configurationForTournament(tourn)
            : (tourn.teamCompetition || (tourn.phases && tourn.phases[0] && tourn.phases[0].teamCompetition)));
          if (!savedTeamCompetition || savedTeamCompetition.enabled !== true) savedTeamCompetition = tourn.teamCompetition || (tourn.phases && tourn.phases[0] && tourn.phases[0].teamCompetition) || initCfg.teamCompetition;
          if (savedTeamCompetition && typeof savedTeamCompetition === 'object') {
            initCfg.teamCompetition = JSON.parse(JSON.stringify(savedTeamCompetition));
          }
        }
      }
    }
    // v4.4.x (Camada 2): torneio NOVO a partir de template — inicia da config do template.
    if (!initCfg && window._f2PendingTemplateCfg) { initCfg = window._f2PendingTemplateCfg; window._f2PendingTemplateCfg = null; }
    window._f2MountInForm(mount, sport, initCfg, tourn);
    window.ScoreplaceFormOverview?.refresh(document.getElementById('form-create-tournament'));
    if (window._tournamentEditorBaselineNeedsFormat) {
      window._captureTournamentEditorBaseline();
      window.ScoreplaceFormOverview?.capture(document.getElementById('form-create-tournament'));
      window._tournamentEditorBaselineNeedsFormat = false;
    }
    if (typeof window._updateRankingRecommendations === 'function') window._updateRankingRecommendations();
    // O format2 posiciona a pontuação avançada antes do critério principal na fase.
    try {
      var _advSec = document.getElementById('adv-scoring-section');
      if (_advSec) {
        var _f2adv = (typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null;
        var _hasClassif = !!(_f2adv && _f2adv.classifAtiva === true);
        _advSec.style.display = _hasClassif ? 'block' : 'none';
      }
    } catch (e) {}
  };
  // ⚰️ v4.4.x DELETADO: _setPhaseField (setter do construtor de fases fase-2+). Stub no-op —
  // seus únicos call sites viviam em _phaseCardHtml/_phaseFormatGridHtml/_phaseDrawModeHtml
  // (HTML nunca mais gerado, pois _renderPhases virou no-op). O stub evita qualquer erro
  // "is not a function" caso um onclick residual seja alcançado.
  window._setPhaseField = function(){};
  // Fase 1 é HTML estático: colapsa escondendo tudo no #fase1-box menos o cabeçalho.
  // Via CSS (atributo data-collapsed) pra NÃO mexer no display inline dos filhos —
  // várias seções (suico/grupos/liga-fields…) têm display:none próprio que precisa
  // ser preservado ao reexpandir. Setar style.display='' os revelaria por engano.
  window._toggleFase1Collapse = function() {
    var box = document.getElementById('fase1-box'); if (!box) return;
    if (!document.getElementById('sp-fase1-collapse-css')) {
      var st = document.createElement('style'); st.id = 'sp-fase1-collapse-css';
      st.textContent = '#fase1-box[data-collapsed="1"] > *:not(:first-child){display:none !important;}';
      document.head.appendChild(st);
    }
    var collapsed = box.getAttribute('data-collapsed') !== '1';
    box.setAttribute('data-collapsed', collapsed ? '1' : '0');
    var btn = document.getElementById('fase1-collapse-btn'); if (btn) { btn.textContent = collapsed ? '▸' : '▾'; btn.setAttribute('aria-expanded', String(!collapsed)); }
  };
  // ⚰️ v4.4.x DELETADO: _phaseCardHtml (montava o card de fase-2+) — construtor de
  // empilhamento de fases substituído pelo configurador único window.FORMAT2 no formulário.
  // _renderPhases vira no-op: os helpers idx=0 vivos (_setPhaseWo/_togglePhaseResultEntry/
  // _setPhaseRankingType) ainda o chamam nos ramos idx>=1 — o no-op os deixa inócuos.
  window._renderPhases = function(){};

  // ── Enrollment Mode Toggles (non-exclusive) ──
  window._syncEnrollToggles = function() {
    var indiv = document.getElementById('enroll-toggle-individual');
    var team = document.getElementById('enroll-toggle-team');
    if (!indiv || !team) return;
    var iOn = indiv.checked;
    var tOn = team.checked;
    // Prevent both off — re-enable the one just toggled off
    if (!iOn && !tOn) {
      // Figure out which was just unchecked and re-check it
      indiv.checked = true;
      iOn = true;
    }
    var value = 'individual';
    if (iOn && tOn) value = 'misto';
    else if (tOn) value = 'time';
    else value = 'individual';
    var sel = document.getElementById('select-inscricao');
    if (sel) sel.value = value;
    var descEl = document.getElementById('enroll-mode-desc');
    if (descEl) descEl.textContent = _enrollModeDescs[value] || '';
    // v2.7.83: a visibilidade do "Times Sorteados Separados" passou a ser controlada
    // pelo TIPO DE JOGO (só em Duplas), em _syncGameTypeToggles — não mais pelo modo
    // de inscrição (que saiu da UI). Aqui só sincroniza o aviso.
    if (typeof window._updateManualPairingNotice === 'function') window._updateManualPairingNotice();
  };

  // Quem forma as duplas: 'organizer_only' (default) | 'open' (participantes também).
  window._syncManualPairing = function() {
    var tgl = document.getElementById('manual-pairing-toggle');
    var hidden = document.getElementById('manual-pairing');
    var on = !!(tgl && tgl.checked);
    if (hidden) hidden.value = on ? 'open' : 'organizer_only';
    // v2.7.83: inscrição é sempre individual. Pareamento LIGADO = duplas MONTADAS
    // possíveis → enrollmentMode 'misto' (montadas + sorteadas). DESLIGADO = só
    // sorteadas → 'individual'. O toggle interno "Times Montados" (oculto) espelha o
    // pareamento e é quem deriva o select-inscricao via _syncEnrollToggles.
    // inscrição é SEMPRE individual (toggle interno sempre ligado); team = pareamento.
    // Assim o enrollmentMode derivado é 'misto' (pareamento on) ou 'individual' (off),
    // nunca 'time' — migra torneios legados de "só times" também.
    var indiv = document.getElementById('enroll-toggle-individual');
    var team = document.getElementById('enroll-toggle-team');
    var _chg = false;
    if (indiv && !indiv.checked) { indiv.checked = true; _chg = true; }
    if (team && team.checked !== on) { team.checked = on; _chg = true; }
    if (_chg && typeof window._syncEnrollToggles === 'function') window._syncEnrollToggles();
    // "Times Sorteados Separados" só faz sentido com pareamento ligado.
    if (!on) {
      var sep = document.getElementById('mixed-pairing-toggle');
      if (sep && sep.checked) { sep.checked = false; if (typeof window._syncMixedPairing === 'function') window._syncMixedPairing(); }
    }
    window._updateManualPairingNotice();
  };
  // v2.6.91: formação manual pressupõe Times Montados (ligado automaticamente), mas NÃO
  // exclui Individual — o organizador decide. Quando os dois ficam ligados (misto), avisa
  // que Individual também está marcado pra ele manter (misto) ou desmarcar (só duplas montadas).
  window._updateManualPairingNotice = function() {
    var box = document.getElementById('manual-pairing-notice'); if (!box) return;
    var mp = document.getElementById('manual-pairing-toggle');
    var indiv = document.getElementById('enroll-toggle-individual');
    var show = !!(mp && mp.checked && indiv && indiv.checked);
    if (!show) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = '';
    box.innerHTML = '<div style="padding:8px 10px;border-radius:9px;border:1px solid rgba(251,191,36,0.3);background:rgba(251,191,36,0.08);font-size:0.74rem;color:var(--sp-c-fbbf24,#fbbf24);line-height:1.4;">⚠️ <strong>Inscrição individual</strong> também está selecionada — junto com Times Montados, isso é <strong>misto</strong> (indivíduos se inscrevem sozinhos e podem se juntar formando duplas). Mantenha assim, ou desmarque <strong>Individual</strong> no Modo de Inscrição pra aceitar <strong>só duplas montadas</strong>.</div>';
  };

  // v2.2.46: separar duplas formadas x sorteadas em chaveamentos próprios.
  window._syncMixedPairing = function() {
    var tgl = document.getElementById('mixed-pairing-toggle');
    var hidden = document.getElementById('mixed-pairing-separated');
    var desc = document.getElementById('mixed-pairing-desc');
    if (!tgl) return;
    var on = tgl.checked;
    if (hidden) hidden.value = on ? 'true' : 'false';
    if (desc) desc.textContent = on
      ? 'Duas categorias: duplas MONTADAS só enfrentam montadas; SORTEADAS só enfrentam sorteadas (montada costuma jogar melhor).'
      : 'Desligado: duplas montadas e sorteadas disputam juntas, numa categoria só.';
    // v2.7.83: separar pressupõe que existam duplas montadas → liga o pareamento.
    if (on) {
      var mp = document.getElementById('manual-pairing-toggle');
      if (mp && !mp.checked) { mp.checked = true; if (typeof window._syncManualPairing === 'function') window._syncManualPairing(); }
    }
  };

  // v2.1.65: avisa que faltam montar os times e leva pra edição do Modo de
  // Inscrição com os boxes brilhando. Mostra inscritos / equipes / sem equipe.
  window._warnTeamsNotFormed = function(tId) {
    var t = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(tId); });
    var arr = t ? (Array.isArray(t.participants) ? t.participants : (t.participants ? Object.values(t.participants) : [])) : [];
    var equipes = 0, semEquipe = 0, pessoas = 0;
    arr.forEach(function(p) {
      var members = window._entryTeamMembers(p); // v3.0.x: time por ESTRUTURA (uid/slots), não por '/'
      if (members) { equipes++; pessoas += members.length; }
      else { semEquipe++; pessoas++; }
    });
    var _pill = function(label, n, color) {
      return '<div style="flex:1;min-width:86px;background:var(--sp-g-255-255-255-004,rgba(255,255,255,0.04));border:1px solid ' + window._spCor(color, 'borda') + '55;border-radius:10px;padding:8px 6px;text-align:center;">' +
        '<div style="font-size:1.35rem;font-weight:800;color:' + window._spCor(color, 'color') + ';line-height:1;">' + n + '</div>' +
        '<div style="font-size:0.64rem;color:var(--text-muted);margin-top:3px;text-transform:uppercase;letter-spacing:0.3px;">' + label + '</div>' +
      '</div>';
    };
    var msg =
      '<div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">' +
        _pill('Inscritos', pessoas, '#a5b4fc') +
        _pill('Equipes formadas', equipes, '#34d399') +
        _pill('Sem equipe', semEquipe, '#fbbf24') +
      '</div>' +
      '<div>As inscrições são <b>individuais</b>. As duplas/times são formados <b>arrastando o card de um jogador sobre o de outro</b> — isso pode ser feito por <b>você</b> ou pelos <b>próprios participantes</b>.</div>' +
      '<div style="margin-top:8px;">Se preferir, mude o <b>Modo de Inscrição</b> para <b>"Individual"</b> e o sorteio forma as duplas automaticamente.</div>';
    var _go = function() {
      if (typeof window.openEditModal === 'function') window.openEditModal(tId);
      setTimeout(function() { if (typeof window._glowEnrollModeBoxes === 'function') window._glowEnrollModeBoxes(); }, 700);
    };
    if (typeof showConfirmDialog === 'function') {
      showConfirmDialog('👥 Falta montar os times', msg, _go, null,
        { type: 'warning', confirmText: '✏️ Ajustar inscrição', cancelText: 'Fechar' });
    } else { _go(); }
  };
  // Brilho nos boxes do Modo de Inscrição + scroll até eles.
  window._glowEnrollModeBoxes = function() {
    var box = document.getElementById('enroll-mode-buttons');
    if (box && box.scrollIntoView) { try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }
    ['enroll-row-team', 'enroll-row-individual'].forEach(function(id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.remove('enroll-glow');
      void el.offsetWidth; // reinicia a animação
      el.classList.add('enroll-glow');
      setTimeout(function() { el.classList.remove('enroll-glow'); }, 6000);
    });
  };
  // Legacy compat: _selectEnrollMode still works for game-type sync
  window._selectEnrollMode = function(btn) {
    if (!btn) return;
    var value = btn.getAttribute ? btn.getAttribute('data-value') : btn;
    if (typeof value !== 'string') return;
    var indiv = document.getElementById('enroll-toggle-individual');
    var team = document.getElementById('enroll-toggle-team');
    if (!indiv || !team) return;
    if (value === 'individual') { indiv.checked = true; team.checked = false; }
    else if (value === 'time' || value === 'teams') { indiv.checked = false; team.checked = true; }
    else if (value === 'misto') { indiv.checked = true; team.checked = true; }
    window._syncEnrollToggles();
  };

  // ── Result Entry Toggles (non-exclusive, multiple can be active) ──
  window._syncResultEntryToggles = function() {
    var org = document.getElementById('re-toggle-organizer');
    var plr = document.getElementById('re-toggle-players');
    var ref = document.getElementById('re-toggle-referee');
    if (!org || !plr || !ref) return;

    // Prevent all-off: if none checked, re-check organizer
    if (!org.checked && !plr.checked && !ref.checked) {
      org.checked = true;
    }

    // Build array of active roles
    var active = [];
    if (org.checked) active.push('organizer');
    if (plr.checked) active.push('players');
    if (ref.checked) active.push('referee');

    // Save to hidden input (single value as string, multiple as JSON array)
    var hidden = document.getElementById('select-result-entry');
    if (hidden) hidden.value = active.length === 1 ? active[0] : JSON.stringify(active);

    // Build combined description
    var parts = [];
    if (org.checked) parts.push(_t('create.resultOrganizers'));
    if (plr.checked) parts.push(_t('create.resultPlayers'));
    if (ref.checked) parts.push(_t('create.resultReferee'));
    var descEl = document.getElementById('result-entry-desc');
    if (descEl) descEl.textContent = parts.length ? _t('create.resultWho', { list: parts.join(' + ') }) : '';
  };
  // ── W.O. Scope sync (single toggle) ──
  // ON  → 'individual' (only absent player eliminated; partner continues)
  // OFF → 'team'       (whole team eliminated on W.O.)
  // v0.17.77: label + ícone + aria-label dinâmicos. Antes só a description
  // (texto pequeno) mudava; o título "Individual" ficava hardcoded mesmo
  // quando o toggle estava OFF (semanticamente "Time"). Agora o label
  // alterna entre "Individual" 👤 e "Time Inteiro" 👥 conforme o estado.
  window._syncWoScope = function() {
    var indiv = document.getElementById('wo-toggle-individual');
    if (!indiv) return;
    var value = indiv.checked ? 'individual' : 'team';
    var hidden = document.getElementById('wo-scope');
    if (hidden) hidden.value = value;
    var row = document.querySelector('#wo-scope-buttons .toggle-row');
    if (row) {
      row.style.border = indiv.checked ? '1px solid rgba(239,68,68,0.25)' : '1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))';
      row.style.background = indiv.checked ? 'rgba(239,68,68,0.08)' : 'rgba(255,255,255,0.03)';
    }
    var desc = document.getElementById('wo-indiv-desc');
    if (desc) desc.textContent = _t(indiv.checked ? 'create.woIndividualOnDesc' : 'create.woIndividualOffDesc');
    var label = document.getElementById('wo-label');
    if (label) label.textContent = _t(indiv.checked ? 'create.enrollIndividual' : 'create.woTeam');
    var icon = document.getElementById('wo-icon');
    if (icon) icon.textContent = indiv.checked ? '👤' : '👥';
    // aria-label do input acompanha o estado pra screen readers
    indiv.setAttribute('aria-label', indiv.checked ? 'W.O. individual' : 'W.O. de time inteiro');
  };

  // ── Inscrições durante a fase ──
  // A inscrição (Fechadas/Abertas) e o destino da espera
  // (Suplentes/Novos Confrontos) são escolhas independentes QUANDO a porta está aberta.
  // [[regression_closed_phase_has_no_late_entry_choice]] Fechada significa que ninguém entra:
  // não faz sentido oferecer ao organizador a política de um ingresso tardio impossível.
  // `late-toggle-closed` conserva o id de compatibilidade, mas agora o seu
  // estado visual é natural: desligado = Fechadas, ligado = Abertas.
  window._syncLateEnrollment = function(source) {
    var open = document.getElementById('late-toggle-closed');
    var expand = document.getElementById('late-toggle-expand');
    if (!open || !expand) return;

    var isOpen = !!open.checked;
    var isClosed = !isOpen;
    var hasWaitlist = !!((document.getElementById('waitlist-enabled') || {}).checked);
    if (isClosed) expand.checked = false;
    else if (!hasWaitlist) expand.checked = true;
    var value = isClosed ? 'closed' : (expand.checked ? 'expand' : 'standby');
    var hidden = document.getElementById('late-enrollment');
    if (hidden) hidden.value = value;
    var nmHidden = document.getElementById('new-matchups');
    if (nmHidden) nmHidden.value = isOpen && expand.checked ? 'true' : 'false';

    window._setLateEnrollmentModeVisual(document.getElementById('late-mode-enrollment'), isOpen);
    window._setLateEnrollmentModeVisual(document.getElementById('late-mode-matchups'), !!expand.checked);
    var matchupChoice = document.getElementById('late-matchups-choice');
    if (matchupChoice) matchupChoice.style.display = isOpen && hasWaitlist ? '' : 'none';

    var closedDesc = document.getElementById('late-closed-desc');
    if (closedDesc) closedDesc.textContent = _t(isClosed ? 'create.lateEnrollClosedOnDesc' : 'create.lateEnrollClosedOffDesc');
    var expandDesc = document.getElementById('late-expand-desc');
    if (expandDesc) {
      var _isGrupos = ((document.getElementById('select-formato') || {}).value === 'grupos_mata');
      var _eqOnly = !!(document.getElementById('grupos-equal-only') || {}).checked;
      if (isClosed) {
        expandDesc.innerHTML = _t('create.lateEnrollExpandDisabledDesc');
      } else if (expand.checked) {
        if (_isGrupos) {
          var _txt = _t('create.lateEnrollExpandGruposOnDesc');
          if (_eqOnly) _txt += '<div style="margin-top:5px;color:var(--sp-c-f59e0b,#f59e0b);font-weight:600;">' + _t('create.lateEnrollGruposOverride') + '</div>';
          expandDesc.innerHTML = _txt;
        } else {
          expandDesc.innerHTML = _t('create.lateEnrollExpandOnDesc');
        }
      } else {
        expandDesc.innerHTML = _t(_isGrupos ? 'create.lateEnrollExpandGruposOffDesc' : 'create.lateEnrollExpandOffDesc');
      }
    }
    var regBox = document.getElementById('reg-date-container');
    if (regBox) regBox.style.display = isClosed ? 'flex' : 'none';
    var npsBox = document.getElementById('liga-nps-container');
    if (npsBox) npsBox.style.display = isClosed ? 'none' : '';
    if (typeof window._updateGruposEqualHelper === 'function') { try { window._updateGruposEqualHelper(); } catch (e) {} }
  };

  // Sorteio de Vagas: alterna entre o modelo "corrida" (cap, atual) e "vagas
  // com sorteio" (draw). No modo draw a inscrição fica aberta a janela inteira
  // e o organizador define um número de vagas; o sorteio roda no fechamento.
  window._syncEnrollLimitMode = function(source) {
    var toggle = document.getElementById('elm-mode-toggle');
    if (!toggle) return;
    if (source === 'cap' || source === 'draw') toggle.checked = source === 'draw';
    var mode = toggle.checked ? 'draw' : 'cap';
    var hidden = document.getElementById('enrollment-limit-mode');
    if (hidden) hidden.value = mode;
    var capLabel = document.getElementById('elm-label-cap');
    var drawLabel = document.getElementById('elm-label-draw');
    if (capLabel) capLabel.style.color = mode === 'cap' ? 'var(--sp-c-c7d2fe,#c7d2fe)' : 'var(--text-muted)';
    if (drawLabel) drawLabel.style.color = mode === 'draw' ? 'var(--sp-c-c7d2fe,#c7d2fe)' : 'var(--text-muted)';
    // Mostra/esconde o bloco de vagas e o limite por corrida
    var slotsBox = document.getElementById('draw-slots-container');
    if (slotsBox) slotsBox.style.display = (mode === 'draw') ? 'block' : 'none';
    var capBox = document.getElementById('cap-max-container');
    if (capBox) capBox.style.display = (mode === 'draw') ? 'none' : 'block';
    if (typeof window._syncWaitlistConfig === 'function') window._syncWaitlistConfig();
    // Auto-close (corrida) é incompatível com vagas-por-sorteio
    window._updateAutoCloseVisibility();
    // Atualiza a unidade da vaga conforme o modo de inscrição
    var hint = document.getElementById('target-slots-hint');
    if (hint) {
      var enr = (document.getElementById('select-inscricao') || {}).value || 'individual';
      hint.textContent = (enr === 'individual') ? 'vagas = pessoas' : 'vagas = duplas/times';
    }
    window._recalcDuration();
  };

  window._syncWaitlistConfig = function() {
    var toggle = document.getElementById('waitlist-enabled');
    var fields = document.getElementById('waitlist-config-fields');
    var section = document.getElementById('waitlist-config-section');
    var mode = (document.getElementById('enrollment-limit-mode') || {}).value || 'cap';
    if (section) section.style.display = mode === 'cap' ? '' : 'none';
    if (fields) fields.style.display = toggle && toggle.checked && mode === 'cap' ? '' : 'none';
    if (typeof window._syncLateEnrollment === 'function') window._syncLateEnrollment();
  };

  // Política de chamada da lista de espera (só no modo Vagas).
  window._syncCallPolicy = function(source) {
    var pres = document.getElementById('cp-toggle-present');
    var lock = document.getElementById('cp-toggle-locked');
    if (!pres || !lock) return;
    if (source === 'present' && pres.checked) lock.checked = false;
    else if (source === 'locked' && lock.checked) pres.checked = false;
    if (!pres.checked && !lock.checked) pres.checked = true;
    var mode = lock.checked ? 'locked' : 'present';
    var hidden = document.getElementById('call-policy');
    if (hidden) hidden.value = mode;
    var presRow = document.getElementById('cp-row-present');
    if (presRow) {
      presRow.style.border = pres.checked ? '1px solid rgba(167,139,250,0.25)' : '1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))';
      presRow.style.background = pres.checked ? 'rgba(167,139,250,0.08)' : 'rgba(255,255,255,0.03)';
    }
    var lockRow = document.getElementById('cp-row-locked');
    if (lockRow) {
      lockRow.style.border = lock.checked ? '1px solid rgba(167,139,250,0.25)' : '1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08))';
      lockRow.style.background = lock.checked ? 'rgba(167,139,250,0.08)' : 'rgba(255,255,255,0.03)';
    }
  };

  // Formação dos grupos Rei/Rainha: 'sorteio' (aleatório) | 'ranking' (classificação).
  window._selectMonarchGroupsBy = function(btn) {
    var value = btn.getAttribute('data-value');
    var btns = document.querySelectorAll('#monarch-groupsby-buttons .monarch-gb-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-value') === value) {
        b.classList.add('monarch-gb-active');
        b.style.border = '2px solid #fbbf24';
        b.style.background = 'rgba(251,191,36,0.15)';
        b.style.color = '#fbbf24';
        b.style.fontWeight = '600';
      } else {
        b.classList.remove('monarch-gb-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))';
        b.style.background = 'rgba(255,255,255,0.06)';
        b.style.color = 'var(--text-main)';
        b.style.fontWeight = '500';
      }
    });
    var hidden = document.getElementById('monarch-groupsby');
    if (hidden) hidden.value = value;
  };

  // ── Ranking Type Selection ── (v3.1.34: delega pro canônico _setPhaseRankingType(0,…),
  //   que sincroniza o hidden #elim-ranking-type e re-renderiza os botões da Fase 1.)
  window._selectRankingType = function(value) {
    if (typeof window._setPhaseRankingType === 'function') window._setPhaseRankingType(0, value);
  };

  // ── Logo Generator ──
  window._logoLocked = false;

  window._toggleLogoLock = function() {
    window._logoLocked = !window._logoLocked;
    var btn = document.getElementById('btn-logo-lock');
    var hiddenLock = document.getElementById('tourn-logo-locked');
    if (btn) {
      btn.textContent = window._logoLocked ? '🔒' : '🔓';
      btn.style.border = window._logoLocked ? '1px solid rgba(251,191,36,0.4)' : '1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1))';
      btn.style.background = window._logoLocked ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.05)';
      btn.style.color = window._logoLocked ? '#fbbf24' : 'var(--text-muted)';
    }
    if (hiddenLock) hiddenLock.value = window._logoLocked ? '1' : '';
  };

  window._downloadTournamentLogo = function() {
    var hidden = document.getElementById('tourn-logo-data');
    var dataUrl = hidden ? hidden.value : '';
    if (!dataUrl) {
      if (typeof showNotification !== 'undefined') showNotification(window._t('create.noLogo'), window._t('create.noLogoMsg'), 'warning');
      return;
    }
    var nameEl = document.getElementById('tourn-name');
    var fileName = (nameEl && nameEl.value.trim()) ? nameEl.value.trim().replace(/[^a-zA-Z0-9À-ÿ\s-]/g, '').replace(/\s+/g, '_') + '_logo' : 'torneio_logo';
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName + '.jpg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // v1.0.74-beta: Pollinations.ai como path principal, canvas como fallback.
  // User: 'criação desses logos está muito ruim. como podemos melhorar
  // usando desenhos com base nas palavras do nome do torneio'.
  // Estratégia: prompt enriquecido com keywords do nome + esporte → AI gera
  // desenho temático. Fallback pra canvas se API falhar (offline, rate limit).
  window._generateTournamentLogo = async function() {
    var nameEl = document.getElementById('tourn-name');
    var sportEl = document.getElementById('select-sport');
    var formatEl = document.getElementById('select-formato');
    var venueEl = document.getElementById('tourn-venue');
    var name = nameEl ? nameEl.value.trim() : '';
    if (!name) name = 'Torneio';
    var sport = sportEl ? sportEl.options[sportEl.selectedIndex].text : '';
    var formatValue = formatEl ? formatEl.value : 'elim_simples';
    var venue = venueEl ? venueEl.value.trim() : '';

    // ─── Try Pollinations.ai first ──────────────────────────────────────
    // v1.0.75-beta: prompt esporte-específico + estilo variado pra evitar
    // confusão (ex: AI desenhava raquete de tênis pra Beach Tennis).
    // Cada esporte tem descrição visual ICÔNICA e diferenciadora;
    // estilos rotam pra garantir variedade entre regenerações.
    var sportNameForAI = sport.replace(/^[^\wÀ-ɏ]+/u, '').trim();
    // Imagery específico por esporte — focado em equipamento + cenário
    var sportImagery = {
      'Beach Tennis':   'beach tennis paddle (solid wooden paddle with holes, NOT a tennis racket with strings), sand court, ocean, tropical beach setting',
      'Pickleball':     'pickleball paddle and yellow whiffle ball with holes, outdoor court',
      'Tênis':          'tennis racket with strings, fuzzy yellow tennis ball, hard court',
      'Tênis de Mesa':  'table tennis paddle (red rubber face), white celluloid ball, wooden table',
      'Padel':          'padel racket (perforated solid face), padel court with glass walls and metal mesh',
      'Vôlei de Praia': 'beach volleyball ball (white panels), sand court, volleyball net, sun',
      'Futevôlei':      'soccer ball on sand court, volleyball net, beach sunset, tropical'
    };
    var imagery = sportImagery[sportNameForAI] || ('sport theme ' + sportNameForAI.toLowerCase());
    // Estilos visuais — rotação aleatória pra variar entre regenerações
    var styleVariants = [
      'vintage emblem with ribbon banner, retro sports logo style, bold outline',
      'modern flat geometric badge, bold solid colors, clean shapes',
      'minimalist line art on circular crest, monoline style, simple shapes',
      'art deco shield design with gold accents, elegant geometry',
      'tropical sunset gradient circular emblem, vibrant colors',
      'hand-drawn style sports crest, organic lines, vibrant palette',
      'futuristic neon badge, glowing edges, dark background contrast'
    ];
    var style = styleVariants[Math.floor(Math.random() * styleVariants.length)];
    // Extract meaningful keywords from name (skip stopwords)
    var stopWords = ['de','da','do','dos','das','a','o','os','as','e','em','na','no','torneio','copa','campeonato','liga','open'];
    var keywordList = name.toLowerCase().split(/\s+/)
      .filter(function(w) { return w.length > 2 && stopWords.indexOf(w) === -1; })
      .slice(0, 3);
    var keywordsStr = keywordList.join(' ');
    var promptParts = [
      'sports tournament emblem',
      imagery,
      style,
      keywordsStr ? 'inspired by: ' + keywordsStr : '',
      'no text, no letters, no words, no typography, iconic visual only'
    ].filter(function(s) { return s; });
    var aiPrompt = promptParts.join(', ');
    var seed = Math.floor(Math.random() * 1000000);
    var pollinationsUrl = 'https://image.pollinations.ai/prompt/' +
      encodeURIComponent(aiPrompt) +
      '?width=400&height=400&seed=' + seed + '&nologo=true&model=flux';

    // Loading spinner no preview
    var previewEl = document.getElementById('logo-preview');
    if (previewEl) {
      previewEl.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;gap:8px;color:var(--sp-c-a5b4fc,#a5b4fc);font-size:0.7rem;font-weight:600;text-align:center;padding:8px;">' +
        '<div class="scoreplace-logo-spin" style="width:28px;height:28px;border:3px solid rgba(99,102,241,0.2);border-top-color:#6366f1;border-radius:50%;animation:scoreplace-spin 0.8s linear infinite;"></div>' +
        '<span>Gerando<br>logo IA…</span>' +
      '</div>';
      // Inject keyframes once
      if (!document.getElementById('scoreplace-logo-keyframes')) {
        var styleEl = document.createElement('style');
        styleEl.id = 'scoreplace-logo-keyframes';
        styleEl.textContent = '@keyframes scoreplace-spin { to { transform: rotate(360deg); } }';
        document.head.appendChild(styleEl);
      }
    }

    try {
      var response = await fetch(pollinationsUrl);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      var blob = await response.blob();
      // Re-encode pra JPEG 400x400 (limite Firestore + consistência)
      var objectUrl = URL.createObjectURL(blob);
      var aiDataUrl = await new Promise(function(resolve, reject) {
        var img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = function() {
          var c = document.createElement('canvas');
          c.width = 400; c.height = 400;
          var cctx = c.getContext('2d');
          cctx.drawImage(img, 0, 0, 400, 400);
          var url = c.toDataURL('image/jpeg', 0.85);
          URL.revokeObjectURL(objectUrl);
          resolve(url);
        };
        img.onerror = function() { URL.revokeObjectURL(objectUrl); reject(new Error('image load failed')); };
        img.src = objectUrl;
      });
      window._applyTournamentLogo(aiDataUrl);
      return; // sucesso — done
    } catch (aiErr) {
      window._warn('[logo] Pollinations.ai falhou, usando fallback canvas:', aiErr && aiErr.message);
      // segue pro fallback abaixo
    }

    // ─── FALLBACK: canvas-based logo (lógica original) ──────────────────

    // Get sport emoji
    var sportEmoji = '🏆';
    var emojiMap = {'🎾':'🎾','⚽':'⚽','🏐':'🏐','♟':'♟️','🃏':'🃏','🎮':'🎮','🏸':'🏸','🥒':'🥒','🏓':'🏓','🎴':'🎴'};
    Object.keys(emojiMap).forEach(function(k) { if (sport.includes(k)) sportEmoji = emojiMap[k]; });

    // Clean sport name (remove emoji prefix)
    var sportName = sport.replace(/^[^\w\u00C0-\u024F]+/u, '').trim();

    // Format label
    var formatMap = {
      liga: 'Pontos Corridos', suico: 'Suíço', elim_simples: 'Eliminatórias',
      elim_dupla: 'Dupla Elim.', grupos_mata: 'Fase de Grupos'
    };
    var formatLabel = formatMap[formatValue] || '';

    // Build initials (up to 3 chars from first letters of words)
    var words = name.split(/\s+/).filter(function(w) { return w.length > 0 && w[0] === w[0].toUpperCase(); });
    if (words.length === 0) words = name.split(/\s+/);
    var initials = words.slice(0, 3).map(function(w) { return w[0].toUpperCase(); }).join('');
    if (!initials) initials = name.substring(0, 2).toUpperCase();

    // Sport-themed color palettes (more variety)
    var sportPalettes = {
      'Beach Tennis':  [['#f59e0b', '#d97706'], ['#f97316', '#ea580c'], ['#eab308', '#ca8a04']],
      'Pickleball':    [['#15803d', '#86efac'], ['#166534', '#6ee7b7'], ['#047857', '#a7f3d0']],
      'Tênis':         [['#0369a1', '#38bdf8'], ['#0284c7', '#7dd3fc'], ['#1e40af', '#60a5fa']],
      'Tênis de Mesa': [['#b91c1c', '#ef4444'], ['#dc2626', '#f87171'], ['#991b1b', '#fca5a5']],
      'Padel':         [['#4338ca', '#6366f1'], ['#4f46e5', '#818cf8'], ['#3730a3', '#a5b4fc']],
      // Vôlei de Praia — areia/oceano (azul-esverdeado + amarelo-quente)
      'Vôlei de Praia':[['#0891b2', '#06b6d4'], ['#0e7490', '#22d3ee'], ['#f59e0b', '#fbbf24']],
      // Futevôlei — tons quentes de praia + verde (bola de futebol no espírito brasileiro)
      'Futevôlei':     [['#ea580c', '#fb923c'], ['#16a34a', '#4ade80'], ['#dc2626', '#f97316']],
    };
    var palettes = sportPalettes[sportName] || [
      ['#4338ca', '#6366f1'], ['#0f766e', '#14b8a6'], ['#b91c1c', '#ef4444'],
      ['#c2410c', '#f97316'], ['#15803d', '#22c55e'], ['#7c3aed', '#a78bfa'],
      ['#0369a1', '#38bdf8'], ['#be185d', '#ec4899'], ['#854d0e', '#eab308'],
      ['#1e40af', '#60a5fa']
    ];
    var pal = palettes[Math.floor(Math.random() * palettes.length)];

    // Create canvas
    var canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    var ctx = canvas.getContext('2d');

    // Background gradient (diagonal)
    var grad = ctx.createLinearGradient(0, 0, 400, 400);
    grad.addColorStop(0, pal[0]);
    grad.addColorStop(1, pal[1]);
    ctx.fillStyle = grad;
    // Rounded rect
    ctx.beginPath();
    ctx.moveTo(40, 0); ctx.lineTo(360, 0); ctx.quadraticCurveTo(400, 0, 400, 40);
    ctx.lineTo(400, 360); ctx.quadraticCurveTo(400, 400, 360, 400);
    ctx.lineTo(40, 400); ctx.quadraticCurveTo(0, 400, 0, 360);
    ctx.lineTo(0, 40); ctx.quadraticCurveTo(0, 0, 40, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle pattern (diagonal lines)
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 2;
    for (var i = -400; i < 800; i += 20) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 400, 400); ctx.stroke();
    }

    // Sport emoji (large, semi-transparent, top-right)
    ctx.font = '120px serif';
    ctx.globalAlpha = 0.12;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(sportEmoji, 310, 100);
    ctx.globalAlpha = 1;

    // Second sport emoji bottom-left (smaller, more subtle)
    ctx.font = '80px serif';
    ctx.globalAlpha = 0.06;
    ctx.fillText(sportEmoji, 80, 340);
    ctx.globalAlpha = 1;

    // Initials (large centered text)
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + (initials.length > 2 ? '110' : '130') + 'px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    ctx.fillText(initials, 200, 155);
    ctx.shadowColor = 'transparent';

    // Tournament name (below initials)
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    var nameFontSize = name.length > 25 ? 20 : name.length > 15 ? 24 : 28;
    ctx.font = '700 ' + nameFontSize + 'px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var maxWidth = 340;
    var words2 = name.split(' ');
    var lines = [];
    var line = '';
    words2.forEach(function(w) {
      var test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
      else { line = test; }
    });
    if (line) lines.push(line);
    var lineH = nameFontSize + 6;
    var nameBlockY = 265 - ((lines.length - 1) * lineH) / 2;
    lines.forEach(function(l, i) { ctx.fillText(l, 200, nameBlockY + i * lineH); });

    // Info line: sport + format (subtle pill below name)
    var infoText = sportName;
    if (formatLabel) infoText += ' • ' + formatLabel;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '500 16px -apple-system, BlinkMacSystemFont, sans-serif';
    var infoY = nameBlockY + lines.length * lineH + 10;
    ctx.fillText(infoText, 200, infoY);

    // Venue (if available, small at bottom)
    if (venue) {
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = '400 14px -apple-system, BlinkMacSystemFont, sans-serif';
      var venueDisplay = venue.length > 35 ? venue.substring(0, 33) + '…' : venue;
      ctx.fillText('📍 ' + venueDisplay, 200, infoY + 22);
    }

    // "scoreplace.app" watermark
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.font = '500 13px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('scoreplace.app', 200, 388);

    // Convert to data URL and apply (JPEG for smaller size in Firestore)
    var dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    window._applyTournamentLogo(dataUrl);
  };

  // ─── Fundo do torneio: foto OU cor/gradiente ───────────────────────────────
  // A cor é parte declarativa do torneio. Foto é uma alternativa opcional; trocar
  // para cor limpa a foto do payload para que o servidor não a preserve por engano.
  function _coverHexOk(v) { return /^#[0-9a-f]{6}$/i.test(String(v || '')); }
  function _coverHexToHsl(hex) {
    var n = parseInt(String(hex).slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), h = 0, s = 0, l = (max + min) / 2, d = max - min;
    if (d) { s = d / (1 - Math.abs(2 * l - 1)); if (max === r) h = 60 * (((g - b) / d) % 6); else if (max === g) h = 60 * ((b - r) / d + 2); else h = 60 * ((r - g) / d + 4); }
    if (h < 0) h += 360;
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  function _coverHslToHex(h, s, l) {
    h = ((Number(h) % 360) + 360) % 360; s = Math.max(0, Math.min(100, Number(s))) / 100; l = Math.max(0, Math.min(100, Number(l))) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return '#' + [r, g, b].map(function(v) { return Math.round((v + m) * 255).toString(16).padStart(2, '0'); }).join('');
  }
  var _coverColorTarget = 1;
  function _setCoverWheelMarker(id, angle) {
    var marker = document.getElementById(id); if (!marker) return;
    if (id === 'cover-angle-wheel-marker') {
      var balance = Math.max(10, Math.min(90, Number((document.getElementById('tourn-cover-gradient-balance') || {}).value) || 50));
      var radius = 15 + (balance - 10) * 48 / 80;
      marker.style.left = 'calc(50% + ' + (Math.sin(angle * Math.PI / 180) * radius - 7) + 'px)';
      marker.style.top = 'calc(50% - ' + (Math.cos(angle * Math.PI / 180) * radius + 7) + 'px)';
      var axis = document.getElementById('cover-angle-wheel-axis');
      if (axis) { axis.style.height = radius + 'px'; axis.style.transform = 'rotate(' + angle + 'deg)'; }
    } else marker.style.transform = 'rotate(' + angle + 'deg) translateY(-58px) rotate(' + (-angle) + 'deg)';
    if (id === 'cover-hue-wheel-marker') { marker.style.top = 'calc(50% - 6px)'; marker.style.left = 'calc(50% - 6px)'; }
  }
  function _coverPointAngle(event, el) {
    var r = el.getBoundingClientRect(), x = event.clientX - r.left - r.width / 2, y = event.clientY - r.top - r.height / 2;
    return (Math.round(Math.atan2(y, x) * 180 / Math.PI + 90) + 360) % 360;
  }
  function _titleWheelMarker(hue) {
    var marker = document.getElementById('title-hue-wheel-marker');
    if (marker) marker.style.transform = 'rotate(' + hue + 'deg) translateY(-45px) rotate(' + (-hue) + 'deg)';
  }
  window._syncTitleColorFromPicker = function() {
    var picker = document.getElementById('tourn-title-color');
    if (!picker || !_coverHexOk(picker.value)) return;
    var hsl = _coverHexToHsl(picker.value);
    [['tourn-title-hue', hsl.h], ['tourn-title-saturation', hsl.s], ['tourn-title-lightness', hsl.l]].forEach(function(pair) {
      var el = document.getElementById(pair[0]); if (el) el.value = pair[1];
    });
    _titleWheelMarker(hsl.h);
    window._refreshCoverPreview();
  };
  window._syncTitleColorFromHsl = function() {
    var h = document.getElementById('tourn-title-hue'), s = document.getElementById('tourn-title-saturation');
    var l = document.getElementById('tourn-title-lightness'), picker = document.getElementById('tourn-title-color');
    if (!h || !s || !l || !picker) return;
    picker.value = _coverHslToHex(h.value, s.value, l.value);
    _titleWheelMarker(Number(h.value));
    window._refreshCoverPreview();
  };
  window._pickTitleHue = function(event) {
    var wheel = document.getElementById('title-hue-wheel'); if (!wheel) return;
    _startCoverWheelDrag(event, wheel, function(ev, el) {
      var h = document.getElementById('tourn-title-hue'), s = document.getElementById('tourn-title-saturation');
      var l = document.getElementById('tourn-title-lightness');
      if (h) h.value = _coverPointAngle(ev, el);
      if (s && Number(s.value) < 5) s.value = 75;
      if (l && (Number(l.value) < 10 || Number(l.value) > 90)) l.value = 50;
      window._syncTitleColorFromHsl();
    });
  };
  // O gesto é único para mouse, caneta e toque. Pointer capture garante que o
  // ajuste continua mesmo se o ponteiro sai da roda; ao soltar, todos os listeners
  // temporários saem. Sem isso a roda só reagia ao primeiro clique.
  function _startCoverWheelDrag(event, wheel, update) {
    if (!event || !wheel || typeof update !== 'function') return;
    if (event.isPrimary === false) return;
    event.preventDefault();
    var pointerId = event.pointerId;
    var move = function(ev) {
      if (pointerId != null && ev.pointerId != null && ev.pointerId !== pointerId) return;
      ev.preventDefault();
      update(ev, wheel);
    };
    var stop = function(ev) {
      if (ev && pointerId != null && ev.pointerId != null && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', stop);
      document.removeEventListener('pointercancel', stop);
      try { wheel.releasePointerCapture(pointerId); } catch (e) {}
    };
    try { wheel.setPointerCapture(pointerId); } catch (e) {}
    update(event, wheel);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', stop);
    document.addEventListener('pointercancel', stop);
  }
  window._selectCoverColorTarget = function(target) {
    _coverColorTarget = target === 2 ? 2 : 1;
    [['cover-color-target-1', 1], ['cover-color-target-2', 2]].forEach(function(pair) {
      var el = document.getElementById(pair[0]); if (!el) return;
      var active = pair[1] === _coverColorTarget;
      el.style.border = active ? '2px solid #818cf8' : '1px solid #475569';
      el.style.background = active ? 'rgba(99,102,241,.18)' : 'rgba(255,255,255,.04)';
    });
    window._syncCoverColorFromPicker(_coverColorTarget);
  };
  window._pickCoverHue = function(event) {
    var wheel = document.getElementById('cover-hue-wheel'); if (!wheel) return;
    _startCoverWheelDrag(event, wheel, function(ev, el) {
      var hue = _coverPointAngle(ev, el), input = document.getElementById('tourn-cover-hue');
      if (input) input.value = hue;
      _setCoverWheelMarker('cover-hue-wheel-marker', hue);
      window._syncCoverColorFromHsl();
    });
  };
  window._pickCoverAngle = function(event) {
    var wheel = document.getElementById('cover-angle-wheel'); if (!wheel) return;
    _startCoverWheelDrag(event, wheel, function(ev, el) {
      window._syncCoverAngle(_coverPointAngle(ev, el));
      var rect = el.getBoundingClientRect(), dx = ev.clientX - rect.left - rect.width / 2, dy = ev.clientY - rect.top - rect.height / 2;
      window._syncCoverBalance(Math.round(10 + (Math.hypot(dx, dy) - 15) * 80 / 48));
    });
  };
  window._syncCoverBalance = function(value) {
    var n = Math.max(10, Math.min(90, Number(value) || 50));
    var input = document.getElementById('tourn-cover-gradient-balance'), label = document.getElementById('tourn-cover-balance-value');
    if (input) input.value = n;
    if (label) label.textContent = n + '% / ' + (100 - n) + '%';
    _setCoverWheelMarker('cover-angle-wheel-marker', Number((document.getElementById('tourn-cover-gradient-angle') || {}).value) || 0);
    window._refreshCoverPreview();
  };
  window._syncCoverBlend = function(value, explicit) {
    var n = Math.max(0, Math.min(100, Number(value) || 0));
    var input = document.getElementById('tourn-cover-gradient-blend');
    var label = document.getElementById('tourn-cover-blend-value');
    if (input) { input.value = n; input.dataset.explicit = explicit === false ? '0' : '1'; }
    if (label) label.textContent = n + '%';
    window._refreshCoverPreview();
  };
  window._coverBlendValue = function() {
    var input = document.getElementById('tourn-cover-gradient-blend');
    return input && input.dataset.explicit !== '0' ? Math.max(0, Math.min(100, Number(input.value) || 0)) : null;
  };
  window._syncCoverAngle = function(value) {
    var n = Math.max(0, Math.min(360, parseInt(value, 10) || 0));
    var range = document.getElementById('tourn-cover-gradient-angle'), number = document.getElementById('tourn-cover-gradient-angle-number'), label = document.getElementById('tourn-cover-angle-value');
    if (range) range.value = n; if (number) number.value = n; if (label) label.textContent = n + '°';
    _setCoverWheelMarker('cover-angle-wheel-marker', n);
    window._refreshCoverPreview();
  };
  window._syncCoverColorFromPicker = function(target) {
    if (target === 1 || target === 2) _coverColorTarget = target;
    var picker = document.getElementById(_coverColorTarget === 2 ? 'tourn-cover-gradient-color' : 'tourn-cover-color'); if (!picker || !_coverHexOk(picker.value)) return;
    var hsl = _coverHexToHsl(picker.value);
    [['tourn-cover-hue', hsl.h], ['tourn-cover-saturation', hsl.s], ['tourn-cover-lightness', hsl.l]].forEach(function(pair) { var el = document.getElementById(pair[0]); if (el) el.value = pair[1]; });
    _setCoverWheelMarker('cover-hue-wheel-marker', hsl.h);
    var hueLabel = document.getElementById('cover-hue-wheel-value'); if (hueLabel) hueLabel.textContent = 'Matiz ' + hsl.h + '° · Cor ' + _coverColorTarget;
    window._refreshCoverPreview();
  };
  window._syncCoverColorFromHsl = function() {
    var h = document.getElementById('tourn-cover-hue'), s = document.getElementById('tourn-cover-saturation'), l = document.getElementById('tourn-cover-lightness'), picker = document.getElementById(_coverColorTarget === 2 ? 'tourn-cover-gradient-color' : 'tourn-cover-color');
    if (!h || !s || !l || !picker) return;
    picker.value = _coverHslToHex(h.value, s.value, l.value);
    _setCoverWheelMarker('cover-hue-wheel-marker', h.value);
    var hueLabel = document.getElementById('cover-hue-wheel-value'); if (hueLabel) hueLabel.textContent = 'Matiz ' + h.value + '° · Cor ' + _coverColorTarget;
    window._refreshCoverPreview();
  };
  window._refreshCoverPreview = function() {
    var prev = document.getElementById('cover-preview'), mode = (document.getElementById('tourn-cover-mode') || {}).value || 'color';
    if (!prev) return;
    var c1 = (document.getElementById('tourn-cover-color') || {}).value || '#1f2937';
    var c2 = (document.getElementById('tourn-cover-gradient-color') || {}).value || '#0f172a';
    var grad = !!((document.getElementById('tourn-cover-gradient-enabled') || {}).checked);
    var angleValue = Number((document.getElementById('tourn-cover-gradient-angle') || {}).value);
    var angle = Math.max(0, Math.min(360, Number.isFinite(angleValue) ? angleValue : 135));
    var balance = Math.max(10, Math.min(90, Number((document.getElementById('tourn-cover-gradient-balance') || {}).value) || 50));
    if (!_coverHexOk(c1)) c1 = '#1f2937'; if (!_coverHexOk(c2)) c2 = '#0f172a';
    var photo = (document.getElementById('tourn-cover-data') || {}).value || '';
    var stops = window._tournamentGradientStops ? window._tournamentGradientStops(balance, window._coverBlendValue()) : [balance - 15, balance + 15];
    var gradient = 'linear-gradient(' + angle + 'deg, ' + c1 + ' 0%, ' + c1 + ' ' + stops[0] + '%, ' + c2 + ' ' + stops[1] + '%, ' + c2 + ' 100%)';
    prev.style.backgroundImage = (mode === 'photo' && photo) ? 'url(' + photo + ')' : (grad ? gradient : 'none');
    var wheel = document.getElementById('cover-angle-wheel');
    if (wheel) wheel.style.background = gradient;
    prev.style.backgroundColor = (mode === 'photo' && photo) ? '' : c1;
    prev.style.borderStyle = (mode === 'photo' && photo) ? 'solid' : 'dashed';
    var title = document.getElementById('cover-title-preview');
    var titleColor = (document.getElementById('tourn-title-color') || {}).value || '#ffffff';
    if (title) {
      title.style.color = _coverHexOk(titleColor) ? titleColor : '#ffffff';
      title.textContent = (document.getElementById('tourn-name') || {}).value || 'Título do torneio';
    }
  };
  window._setCoverMode = function(mode) {
    mode = mode === 'photo' ? 'photo' : 'color';
    var hidden = document.getElementById('tourn-cover-mode'); if (hidden) hidden.value = mode;
    if (mode === 'color') { var data = document.getElementById('tourn-cover-data'); if (data) data.value = ''; }
    var colorBox = document.getElementById('cover-color-controls'), photoBox = document.getElementById('cover-photo-controls'), choose = document.getElementById('btn-cover-choose'), clear = document.getElementById('btn-cover-clear');
    if (colorBox) colorBox.style.display = mode === 'color' ? '' : 'none';
    if (photoBox) photoBox.style.display = mode === 'photo' ? '' : 'none';
    if (choose) choose.style.display = mode === 'photo' ? '' : 'none';
    if (clear) clear.style.display = mode === 'photo' && ((document.getElementById('tourn-cover-data') || {}).value || '') ? '' : 'none';
    [['cover-mode-color', mode === 'color'], ['cover-mode-photo', mode === 'photo']].forEach(function(pair) { var el = document.getElementById(pair[0]); if (!el) return; el.style.background = pair[1] ? '#3730a3' : 'rgba(99,102,241,0.1)'; el.style.color = pair[1] ? '#fff' : 'var(--sp-c-e2e8f0,#e2e8f0)'; });
    window._refreshCoverPreview();
  };
  window._chooseCoverMode = function(mode) {
    window._coverModeChosenByUser = true;
    window._coverRemovalRequested = mode === 'color';
    window._setCoverMode(mode);
  };
  window._handleCoverUpload = function(event) {
    var file = event.target && event.target.files && event.target.files[0];
    if (!file) return;
    var tiposAceitos = ['image/jpeg', 'image/png', 'image/webp'];
    if (tiposAceitos.indexOf(file.type) === -1) {
      if (typeof showNotification === 'function') showNotification('Formato não aceito', 'Escolha uma imagem JPG, PNG ou WebP.', 'error');
      event.target.value = '';
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      if (typeof showNotification === 'function') showNotification('Arquivo muito grande', 'Escolha uma imagem de até 12MB.', 'error');
      event.target.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function(e) {
      if (typeof window._openImageCropEditor === 'function') {
        window._openImageCropEditor(e.target.result, { aspect: 2, cover: true, rotationControl: true, size: 1000, title: '🖼️ Enquadrar foto de fundo' }, function(croppedDataUrl) {
          window._applyCoverPhoto(croppedDataUrl);
        });
      } else {
        window._applyCoverPhoto(e.target.result);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = ''; // permite re-escolher o mesmo arquivo
  };
  window._applyCoverPhoto = function(dataUrl) {
    if (dataUrl) window._coverRemovalRequested = false;
    var hidden = document.getElementById('tourn-cover-data');
    if (hidden) hidden.value = dataUrl || '';
    var ph = document.getElementById('cover-placeholder');
    var clr = document.getElementById('btn-cover-clear');
    if (dataUrl) { var mode = document.getElementById('tourn-cover-mode'); if (mode) mode.value = 'photo'; }
    if (ph) ph.style.display = 'none';
    if (clr) clr.style.display = dataUrl ? '' : 'none';
    window._setCoverMode(dataUrl ? 'photo' : 'color');
  };
  window._clearCoverPhoto = function() { window._coverModeChosenByUser = true; window._coverRemovalRequested = true; window._applyCoverPhoto(''); };
  // A criação começa com a prévia neutra. A edição repõe seus valores depois; não
  // depender de CSS vazio evita a impressão de que a cor escolhida não foi aplicada.
  setTimeout(function() {
    var data = document.getElementById('tourn-cover-data');
    if ((!data || !data.value) && typeof window._setCoverMode === 'function') window._setCoverMode('color');
  }, 0);

  window._handleLogoUpload = function(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      if (typeof showNotification !== 'undefined') showNotification(window._t('create.fileTooLarge'), window._t('create.fileTooLargeMsg'), 'warning');
      return;
    }
    var reader = new FileReader();
    reader.onload = function(e) {
      // Abrir editor de crop/zoom/forma antes de aplicar. radiusControl=true
      // adiciona o slider de Forma (quadrado ↔ círculo) e retorna o radius.
      if (typeof window._openImageCropEditor === 'function') {
        var _curR = (function(){ var el = document.getElementById('tourn-logo-radius'); var s = document.getElementById('tourn-logo-shape'); if (s && s.value === 'circle') return 50; var r = el ? Number(el.value) : 14; return isNaN(r) ? 14 : r; })();
        window._openImageCropEditor(e.target.result,
          { size: 400, title: '🎨 Ajustar logo do torneio', radiusControl: true, aspectControl: true, initialRadius: _curR, aspect: window._currentLogoAspect() },
          function(croppedDataUrl, radiusPct, aspect) {
            if (radiusPct != null && typeof window._setLogoFormaFromRadius === 'function') {
              window._setLogoFormaFromRadius(radiusPct, radiusPct >= 50);
            }
            if (aspect != null && typeof window._setLogoAspect === 'function') window._setLogoAspect(aspect);
            window._applyTournamentLogo(croppedDataUrl);
          }
        );
      } else {
        // Fallback sem editor
        window._applyTournamentLogo(e.target.result);
      }
    };
    reader.readAsDataURL(file);
    // Reset input para permitir reselecionar o mesmo arquivo
    event.target.value = '';
  };

  // Calcula o border-radius atual a partir dos inputs ocultos de formato.
  window._currentLogoRadiusCss = function() {
    var shapeEl = document.getElementById('tourn-logo-shape');
    var radEl = document.getElementById('tourn-logo-radius');
    var shape = shapeEl ? shapeEl.value : 'square';
    if (shape === 'circle') return '50%';
    var r = radEl ? Number(radEl.value) : 14;
    if (isNaN(r)) r = 14;
    return Math.max(0, Math.min(50, r)) + '%';
  };

  // A proporção é independente da forma: 1:2 até 2:1, com 1:1 como legado.
  // Limitar aqui evita que template/documento antigo ou entrada manual quebre os cards.
  window._currentLogoAspect = function() {
    var el = document.getElementById('tourn-logo-aspect');
    var n = el ? Number(el.value) : 1;
    return isNaN(n) ? 1 : Math.max(0.5, Math.min(2, n));
  };
  window._setLogoAspect = function(aspect) {
    var n = Math.max(0.5, Math.min(2, Number(aspect) || 1));
    var el = document.getElementById('tourn-logo-aspect');
    if (el) el.value = n;
    var preview = document.getElementById('logo-preview');
    if (preview) {
      preview.style.width = (n >= 1 ? 200 : Math.round(200 * n)) + 'px';
      preview.style.height = (n >= 1 ? Math.round(200 / n) : 200) + 'px';
    }
  };

  window._applyTournamentLogo = function(dataUrl) {
    var preview = document.getElementById('logo-preview');
    var hidden = document.getElementById('tourn-logo-data');
    if (preview) {
      window._setLogoAspect(window._currentLogoAspect());
      preview.innerHTML = '<img src="' + dataUrl + '" style="width:100%;height:100%;object-fit:contain;border-radius:' + window._currentLogoRadiusCss() + ';">';
      // o container tracejado também acompanha o formato (círculo fica redondo)
      var shape = (document.getElementById('tourn-logo-shape') || {}).value;
      preview.style.borderRadius = shape === 'circle' ? '50%' : window._currentLogoRadiusCss();
    }
    if (hidden) hidden.value = dataUrl;
    if (typeof window._tvEditorRefreshPreview === 'function') window._tvEditorRefreshPreview();
  };

  // Atualiza só o border-radius do preview (sem re-injetar a imagem).
  window._updateLogoPreviewShape = function() {
    var preview = document.getElementById('logo-preview');
    if (!preview) return;
    var img = preview.querySelector('img');
    var shape = (document.getElementById('tourn-logo-shape') || {}).value;
    var css = window._currentLogoRadiusCss();
    if (img) img.style.borderRadius = css;
    preview.style.borderRadius = shape === 'circle' ? '50%' : css;
  };

  // Slider de Forma. value 0..50 (esquerda→direita). Direita (50) = quadrado
  // (radius 0); esquerda (0) = círculo (radius 50). radius = 50 - value.
  window._setLogoForma = function(v) {
    var radius = 50 - Math.max(0, Math.min(50, Number(v)));
    if (isNaN(radius)) radius = 14;
    var radEl = document.getElementById('tourn-logo-radius');
    var shapeEl = document.getElementById('tourn-logo-shape');
    if (radEl) radEl.value = radius;
    if (shapeEl) shapeEl.value = radius >= 50 ? 'circle' : 'square';
    window._updateLogoPreviewShape();
  };

  // Posiciona o slider de Forma a partir de um radius (0-50). circle => 0.
  window._setLogoFormaFromRadius = function(radius, isCircle) {
    var r = isCircle ? 50 : Math.max(0, Math.min(50, Number(radius)));
    if (isNaN(r)) r = 14;
    var shapeEl = document.getElementById('tourn-logo-shape');
    var radEl = document.getElementById('tourn-logo-radius');
    if (radEl) radEl.value = r;
    if (shapeEl) shapeEl.value = r >= 50 ? 'circle' : 'square';
    var slider = document.getElementById('logo-forma-range');
    if (slider) slider.value = 50 - r;
    window._updateLogoPreviewShape();
  };

  window._clearTournamentLogo = function(explicitRemoval) {
    if (explicitRemoval) window._logoRemovalRequested = true;
    var preview = document.getElementById('logo-preview');
    var hidden = document.getElementById('tourn-logo-data');
    if (preview) preview.innerHTML = '<span style="font-size:0.7rem;color:var(--text-muted);text-align:center;padding:4px;">' + _t('create.noLogo') + '</span>';
    if (hidden) hidden.value = '';
    if (typeof window._tvEditorRefreshPreview === 'function') window._tvEditorRefreshPreview();
    // Reset lock
    window._logoLocked = false;
    var btn = document.getElementById('btn-logo-lock');
    if (btn) { btn.textContent = '🔓'; btn.style.border = '1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1))'; btn.style.background = 'rgba(255,255,255,0.05)'; btn.style.color = 'var(--text-muted)'; }
    var hiddenLock = document.getElementById('tourn-logo-locked');
    if (hiddenLock) hiddenLock.value = '';
  };

  // ── Visibility toggle ──
  window._setVisibility = function(vis) {
    var hidden = document.getElementById('tourn-public');
    var scope = document.getElementById('tourn-visibility');
    var desc = document.getElementById('vis-desc');
    var testInput = document.getElementById('tourn-test-mode');
    var chosen = testInput && testInput.checked ? 'organizers' :
      (vis === 'organizers' ? 'organizers' : (vis === 'members' ? 'members' : (vis === 'invite' || vis === 'private' ? 'invite' : 'public')));
    if (hidden) hidden.value = chosen === 'public' ? 'true' : 'false';
    if (scope) scope.value = chosen;
    if (desc) desc.textContent = _t(chosen === 'invite' ? 'create.visibilityInviteDesc' : chosen === 'public' ? 'create.publicDesc' : chosen === 'members' ? 'create.visibilityMembersDesc' : 'create.visibilityOrganizersDesc');
    var row = document.getElementById('tournament-visibility-mode');
    if (row) row.querySelectorAll('[data-visibility]').forEach(function(btn) {
      var selected = btn.getAttribute('data-visibility') === chosen;
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  };

  window._setRegistrationSource = function(source, touched) {
    var chosen = source === 'external' ? 'external' : 'scoreplace';
    var hidden = document.getElementById('tourn-registration-source');
    if (hidden) hidden.value = chosen;
    if (touched) window._registrationSettingsTouched = true;
    var controls = document.getElementById('registration-pricing-controls');
    if (controls) controls.style.display = chosen === 'external' ? 'none' : '';
    var desc = document.getElementById('registration-source-desc');
    if (desc) desc.textContent = chosen === 'external'
      ? 'Inscritos vêm de fora. Ninguém pode se inscrever por conta própria no Scoreplace.'
      : 'Inscrições pelo app. Valor zero significa inscrição gratuita.';
    document.querySelectorAll('[data-registration-source]').forEach(function(btn) {
      var active = btn.getAttribute('data-registration-source') === chosen;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.style.border = active ? '2px solid #34d399' : '1px solid #54b6a7';
      btn.style.background = active ? '#145f53' : '#244b50';
      btn.style.color = '#fff';
    });
    if (chosen === 'scoreplace') window._renderRegistrationPrices();
  };

  window._openTournamentFeeTermsFromEditor = function() {
    var tournamentId = (document.getElementById('edit-tournament-id') || {}).value || '';
    if (!tournamentId) {
      if (window.showNotification) showNotification('Salve o torneio primeiro',
        'O contrato e os prazos financeiros ficam disponíveis após criar o torneio.', 'info');
      return;
    }
    if (window._registrationSettingsTouched === true) {
      if (window.showNotification) showNotification('Salve as alterações primeiro',
        'As condições devem refletir os valores e meios de pagamento já gravados.', 'info');
      return;
    }
    if (typeof window._openTournamentFeeModal !== 'function') {
      if (window.showNotification) showNotification('Atualize o aplicativo',
        'Não foi possível abrir as condições financeiras.', 'error');
      return;
    }
    window._openTournamentFeeModal(tournamentId);
  };

  window._toggleRegistrationPaymentFields = function() {
    var pix = document.getElementById('tourn-pay-organizer-pix');
    var link = document.getElementById('tourn-pay-organizer-link');
    var pixKey = document.getElementById('tourn-organizer-pix-key');
    var pixName = document.getElementById('tourn-organizer-pix-name');
    var pixCity = document.getElementById('tourn-organizer-pix-city');
    var paymentUrl = document.getElementById('tourn-organizer-payment-url');
    if (pixKey) pixKey.hidden = !(pix && pix.checked);
    if (pixName) pixName.hidden = !(pix && pix.checked);
    if (pixCity) pixCity.hidden = !(pix && pix.checked);
    if (paymentUrl) paymentUrl.hidden = !(link && link.checked);
  };

  window._renderRegistrationPrices = function(preset) {
    var root = document.getElementById('registration-prices');
    var modeEl = document.getElementById('tourn-registration-price-mode');
    if (!root || !modeEl) return;
    var isNewTournament = !document.getElementById('edit-tournament-id')?.value;
    var prior = {};
    root.querySelectorAll('[data-registration-category]').forEach(function(input) {
      prior[input.getAttribute('data-registration-category')] = input.value;
    });
    var priorSingle = root.querySelector('#tourn-registration-price');
    if (priorSingle) prior.__single = priorSingle.value;
    root.replaceChildren();
    var makeInput = function(labelText, value, category) {
      var label = document.createElement('label');
      label.className = 'registration-price-row';
      var name = document.createElement('span'); name.textContent = labelText;
      var input = document.createElement('input');
      input.type = 'text'; input.inputMode = 'decimal'; input.placeholder = '0,00';
      input.className = 'registration-price-input';
      input.value = value == null ? '0,00' : String(value);
      if (isNewTournament) input.defaultValue = '0,00';
      if (category == null) input.id = 'tourn-registration-price';
      else input.setAttribute('data-registration-category', category);
      label.append(name, input); root.appendChild(label);
    };
    if (modeEl.value !== 'category') {
      makeInput('R$ · inscrição', preset && preset.cents != null ? (preset.cents / 100).toFixed(2).replace('.', ',') : prior.__single, null);
      window._renderRegistrationSimulationCounts();
      return;
    }
    var cats = (window._getCreateFormCategoryData && window._getCreateFormCategoryData().combinedCategories) || [];
    if (!cats.length) { root.textContent = 'Defina as categorias antes dos valores.'; window._renderRegistrationSimulationCounts(); return; }
    cats.forEach(function(category) {
      var cents = preset && preset.centsByCategory && preset.centsByCategory[category];
      makeInput(category + ' · R$', cents != null ? (cents / 100).toFixed(2).replace('.', ',') : prior[category], category);
    });
    var refresh = document.createElement('button'); refresh.type = 'button'; refresh.className = 'btn';
    refresh.textContent = 'Atualizar categorias'; refresh.style.marginTop = '8px';
    refresh.onclick = function() { window._renderRegistrationPrices(); }; root.appendChild(refresh);
    window._renderRegistrationSimulationCounts();
  };

  window._registrationSimulationCounts = window._registrationSimulationCounts || {};
  window._renderRegistrationSimulationCounts = function() {
    var root = document.getElementById('registration-simulation-counts');
    var prices = document.getElementById('registration-prices');
    if (!root || !prices) return;
    root.replaceChildren();
    prices.querySelectorAll('.registration-price-input').forEach(function(price) {
      var category = price.getAttribute('data-registration-category') || '__single';
      var label = document.createElement('label');
      label.className = 'registration-simulation-count-row';
      var title = document.createElement('span');
      title.textContent = category === '__single' ? 'Número estimado de inscritos' : category + ' · inscritos';
      var input = document.createElement('input');
      input.type = 'number'; input.inputMode = 'numeric'; input.min = '0'; input.max = '100000'; input.step = '1';
      input.value = String(window._registrationSimulationCounts[category] || 0);
      input.setAttribute('data-simulation-category', category);
      input.addEventListener('input', function() { window._registrationSimulationCounts[category] = input.value; });
      label.append(title, input); root.appendChild(label);
    });
    var result = document.getElementById('registration-simulation-result');
    if (result) result.replaceChildren();
  };

  window._simulateRegistrationFees = async function() {
    var result = document.getElementById('registration-simulation-result');
    if (!result) return;
    result.textContent = 'Calculando';
    try {
      if (typeof window._callCF !== 'function') throw new Error('Atualize o aplicativo.');
      var rows = [];
      var parseCents = function(value) {
        var raw = String(value || '').trim().replace(',', '.');
        if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new Error('Informe o valor com até duas casas decimais.');
        var cents = Math.round(Number(raw) * 100);
        if (!Number.isSafeInteger(cents) || cents > 100000000) throw new Error('Valor da inscrição inválido.');
        return cents;
      };
      document.querySelectorAll('#registration-prices .registration-price-input').forEach(function(price) {
        var category = price.getAttribute('data-registration-category') || '__single';
        var count = document.querySelector('#registration-simulation-counts [data-simulation-category="' + CSS.escape(category) + '"]');
        if (!count || !/^\d+$/.test(count.value) || Number(count.value) > 100000) throw new Error('Informe a quantidade de inscritos.');
        rows.push({ label:category === '__single' ? 'Valor único' : category,
          registrationCents:parseCents(price.value), participantCount:Number(count.value) });
      });
      if (!rows.length) throw new Error('Defina ao menos um valor de inscrição.');
      var payload = { currency:'BRL', rows:rows, passFinancialFee:false,
        passServiceFee:document.getElementById('registration-simulation-pass-service').checked };
      var tournamentId = (document.getElementById('edit-tournament-id') || {}).value;
      if (tournamentId) payload.tournamentId = tournamentId;
      var response = await window._callCF('simulateTournamentRegistrationFees', payload, 'Entre na sua conta para simular a cobrança.');
      var data = response.data || {};
      var format = function(cents) { return new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' }).format(cents / 100); };
      var list = document.createElement('div'); list.className = 'registration-simulation-results';
      var line = function(label, value) { var item = document.createElement('p'); item.textContent = label + ': ' + value; list.appendChild(item); };
      line('Taxa Scoreplace por inscrito', format(data.serviceFeeCents));
      data.rows.forEach(function(row) {
        line(row.label + ' · ' + row.participantCount + ' inscrito(s)',
          format(row.totalCents) + ' cobrado por pessoa · ' + format(row.organizerCents) + ' líquido por pessoa');
      });
      line('Total cobrado dos inscritos', format(data.totals.chargedCents));
      line('Total de taxas Scoreplace', format(data.totals.serviceFeeCents));
      line('Total líquido estimado ao organizador', format(data.totals.organizerCents));
      var note = document.createElement('p');
      note.textContent = 'Estimativa, não cobrança. Pix direto: a taxa do Scoreplace é acertada após o fechamento das inscrições e antes do sorteio.';
      list.append(note); result.replaceChildren(list);
    } catch (error) { result.textContent = error.message || 'Não foi possível simular.'; }
  };

  window._readRegistrationSettings = function() {
    var source = (document.getElementById('tourn-registration-source') || {}).value;
    if (source === 'external') return { source:'external', pricing:null };
    var parseCents = function(value) {
      var raw = String(value == null ? '' : value).trim().replace(',', '.');
      if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new Error('Informe valores em reais com até duas casas decimais.');
      var cents = Math.round(Number(raw) * 100);
      if (!Number.isSafeInteger(cents) || cents > 100000000) throw new Error('Valor de inscrição inválido.');
      return cents;
    };
    var mode = (document.getElementById('tourn-registration-price-mode') || {}).value;
    var methods = {};
    var pixChecked = (document.getElementById('tourn-pay-organizer-pix') || {}).checked === true;
    var linkChecked = (document.getElementById('tourn-pay-organizer-link') || {}).checked === true;
    methods.organizerPixKey = pixChecked ? String((document.getElementById('tourn-organizer-pix-key') || {}).value || '').trim() : '';
    methods.organizerPixName = pixChecked ? String((document.getElementById('tourn-organizer-pix-name') || {}).value || '').trim() : '';
    methods.organizerPixCity = pixChecked ? String((document.getElementById('tourn-organizer-pix-city') || {}).value || '').trim() : '';
    methods.organizerPaymentUrl = linkChecked ? String((document.getElementById('tourn-organizer-payment-url') || {}).value || '').trim() : '';
    if (pixChecked && !methods.organizerPixKey) throw new Error('Informe a chave Pix do organizador.');
    if (pixChecked && (!methods.organizerPixName || !methods.organizerPixCity)) throw new Error('Informe nome e cidade do titular da chave Pix.');
    if (linkChecked) {
      var parsedPaymentUrl;
      try { parsedPaymentUrl = new URL(methods.organizerPaymentUrl); } catch (_) { throw new Error('Informe um link de pagamento HTTPS válido.'); }
      if (parsedPaymentUrl.protocol !== 'https:' || parsedPaymentUrl.username || parsedPaymentUrl.password) {
        throw new Error('Informe um link de pagamento HTTPS sem credenciais.');
      }
    }
    var withMethods = function(settings) {
      var original = window._registrationSettingsOriginal;
      if ((document.getElementById('registration-simulation-pass-service') || {}).checked === true) {
        settings.passServiceFeeToParticipant = true;
      }
      if (methods.organizerPixKey || methods.organizerPaymentUrl || original && original.paymentMethods) {
        settings.paymentMethods = methods;
      }
      return settings;
    };
    if (mode !== 'category') return withMethods({ source:'scoreplace', pricing:{ mode:'single', cents:parseCents((document.getElementById('tourn-registration-price') || {}).value) } });
    var cats = (window._getCreateFormCategoryData && window._getCreateFormCategoryData().combinedCategories) || [];
    if (!cats.length) throw new Error('Defina categorias antes de configurar valores por categoria.');
    var map = {};
    cats.forEach(function(category) {
      var input = Array.from(document.querySelectorAll('[data-registration-category]')).find(function(el) { return el.getAttribute('data-registration-category') === category; });
      if (!input) throw new Error('Atualize os valores para as categorias atuais.');
      map[category] = parseCents(input.value);
    });
    return withMethods({ source:'scoreplace', pricing:{ mode:'category', centsByCategory:map } });
  };

  window._onSportChange = function () {
    const sportSelect = document.getElementById('select-sport');
    if (!sportSelect) return;

    const sportName = sportSelect.options[sportSelect.selectedIndex] ? sportSelect.options[sportSelect.selectedIndex].text.replace(/^[^\w\u00C0-\u024F]+/u, '').trim() : '';
    const defaultSize = _sportTeamDefaults[sportName] || 2;

    // Set default team size for sport
    const teamSizeEl = document.getElementById('tourn-team-size');
    if (teamSizeEl) {
      teamSizeEl.value = defaultSize;
    }

    // Set default game type based on sport via toggles
    window._toggleGameType(defaultSize === 1 ? 'simples' : 'duplas');
  };

  window._onFormatoChange = function () {
    if (!document.getElementById('select-formato')) return; // form not in DOM (e.g. moved to #novo-torneio then navigated away)
    // v4.4.3: o CONFIGURADOR ÚNICO (format2) é montado dentro do #fase1-box e esconde os
    // controles de estrutura antigos. Deferido pra rodar DEPOIS deste _onFormatoChange
    // (que seta displays) — o mount re-esconde tudo. Idempotente (config monta 1×).
    setTimeout(function () { if (typeof window._f2MountInEditForm === 'function') { try { window._f2MountInEditForm(); } catch (e) { if (window._warn) window._warn('[f2 mount] ' + e); } } }, 0);
    var formatSelect = document.getElementById('select-formato');
    // Compatibilidade de leitura: documentos e automações antigas ainda podem
    // enviar `suico`, mas ele nunca pode reabrir um quarto caminho de escrita.
    // A configuração real é a classificatória do FORMAT2 (rodadas + clusters).
    if (formatSelect.value === 'suico') formatSelect.value = 'liga';
    const fmt = formatSelect.value;
    const isElim = fmt === 'elim_simples' || fmt === 'elim_dupla';
    const isLiga = fmt === 'liga';
    const isGrupos = fmt === 'grupos_mata';
    const drawMode = document.getElementById('draw-mode').value;
    const isMonarch = drawMode === 'rei_rainha';
    // v4.4.18: os controles de ESTRUTURA antigos são REMOVIDOS do DOM pelo format2
    // (não só escondidos) — então todo toggle de display aqui precisa ser null-safe.
    var _sd = function (id, v) { var e = document.getElementById(id); if (e) e.style.display = v; };

    // v2.6.66: sub-toggle "Dupla eliminatória" só aparece na categoria Eliminatórias.
    var _duplaRow = document.getElementById('dupla-elim-row');
    if (_duplaRow) _duplaRow.style.display = isElim ? 'flex' : 'none';

    _sd('liga-fields', isLiga ? 'block' : 'none');
    _sd('elim-settings', (isElim || isGrupos) ? 'block' : 'none');
    _sd('grupos-fields', isGrupos ? 'block' : 'none');
    if (isGrupos && typeof window._renderGruposSuggestions === 'function') { try { window._renderGruposSuggestions(); } catch (e) {} }
    // v3.0.x: o texto de "Novos Confrontos" muda conforme o formato (grupos tem
    // comportamento próprio) — re-sincroniza ao trocar o formato.
    if (typeof window._syncLateEnrollment === 'function') { try { window._syncLateEnrollment(); } catch (e) {} }
    // Rei/Rainha classified config: hide for Liga (pontos corridos, sem fase eliminatória)
    _sd('rei-rainha-fields', (isMonarch && !isLiga) ? 'block' : 'none');

    // Grupos + Elim. incompatível com Rei/Rainha: esconder botão e forçar Sorteio
    var monarchDrawBtn = document.getElementById('btn-draw-mode-monarch');
    if (monarchDrawBtn) {
      if (isGrupos) {
        monarchDrawBtn.style.display = 'none';
        // Auto-select Sorteio if Rei/Rainha was active
        if (drawMode === 'rei_rainha') {
          var sorteioBtn = document.querySelector('#draw-mode-buttons .draw-mode-btn[data-value="sorteio"]');
          if (sorteioBtn) window._selectDrawMode(sorteioBtn);
        }
      } else {
        monarchDrawBtn.style.display = '';
      }
    }

    // "Todos contra todos" only available for Liga
    var rrDrawBtn = document.getElementById('btn-draw-mode-rr');
    if (rrDrawBtn) {
      rrDrawBtn.style.display = isLiga ? '' : 'none';
      // If Liga de-selected while round_robin was active, revert to sorteio
      if (!isLiga && drawMode === 'round_robin') {
        var sorteioBtn2 = document.querySelector('#draw-mode-buttons .draw-mode-btn[data-value="sorteio"]');
        if (sorteioBtn2) window._selectDrawMode(sorteioBtn2);
      }
    }
    var rrCfg = document.getElementById('round-robin-fields');
    if (rrCfg) rrCfg.style.display = (isLiga && drawMode === 'round_robin') ? 'block' : 'none';

    // Liga/Rei-Rainha (Pontos Corridos) usam parceiros ROTATIVOS — inscrição
    // individual. Duplas MONTADAS são incompatíveis (3 duplas fixas se enfrentando
    // = Fase de Grupos, não Liga/Rei-Rainha). Esconder o toggle "participantes
    // formam duplas" e forçá-lo desligado enquanto o formato for Pontos Corridos.
    // O guard equivalente no sorteio (tournaments-draw.js) bloqueia o caso residual.
    var _mpCont = document.getElementById('manual-pairing-container');
    if (_mpCont) _mpCont.style.display = isLiga ? 'none' : '';
    if (isLiga) {
      var _mpTglOff = document.getElementById('manual-pairing-toggle');
      if (_mpTglOff && _mpTglOff.checked) {
        _mpTglOff.checked = false;
        if (typeof window._syncManualPairing === 'function') { try { window._syncManualPairing(); } catch (e) {} }
      }
    }

    // Sync Liga internal round format hidden field with global draw mode
    if (isLiga) {
      var ligaRfHidden = document.getElementById('liga-round-format');
      if (ligaRfHidden) ligaRfHidden.value = isMonarch ? 'rei_rainha' : 'standard';
    }

    // Suíço antigo é mapeado para Liga ao editar; não existe opção independente.
    // Assim, uma única condição controla os formatos de pontos corridos.
    var estimContainer = document.getElementById('time-estimates-container');
    if (estimContainer) estimContainer.style.display = '';

    // Sistema de Pontos Avançado: vale em QUALQUER classificatória com tabela de pontos.
    // v4.4.59 (pedido do dono): Liga (incluindo Suíço mapeado) OU classificatória do format2 (Fase de Grupos /
    // Pontos Corridos). Só some quando não há classificatória (eliminação direta).
    var _f2cAdv = (typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null;
    var advScoringStandings = isLiga || (_f2cAdv ? _f2cAdv.classifAtiva === true : false);
    var advSection = document.getElementById('adv-scoring-section');
    if (advSection) advSection.style.display = advScoringStandings ? 'block' : 'none';
    document.querySelectorAll('#tiebreaker-list li[data-tb="pontos_avancados"], #tiebreaker-excluded-list li[data-tb="pontos_avancados"]').forEach(function(tbAdv) {
      // ⛔ 'flex', NUNCA ''. `style.display = ''` REMOVE a propriedade do style inline — e o
      // `display:flex` desta linha mora justamente ali. Sem ele o <li> volta pra `list-item`
      // e os três blocos (alça · conteúdo · ✕) viram três LINHAS empilhadas: alça no topo,
      // ✕ lá embaixo, 118px de altura no lugar de 70 (medido). Foi o "Pontos Avançados usa
      // 4 linhas" que o dono viu — e só esta linha da lista sofria, porque é a única cuja
      // visibilidade é ligada/desligada. O defeito era antigo e ficou invisível enquanto os
      // filhos do <li> eram todos inline; virou visível quando eles viraram blocos flex.
      tbAdv.style.display = advScoringStandings ? 'flex' : 'none';
    });

    window._updateAutoCloseVisibility();
    window._updateRegDateVisibility();
    // v2.6.52: aplica a visibilidade de "Novos Confrontos" + prazo conforme Fechadas
    // (no init e em toda troca de formato, não só no clique do toggle).
    if (typeof window._syncLateEnrollment === 'function') window._syncLateEnrollment();
    window._onInscricaoChange();
    window._recalcDuration();
    if (typeof window._renderPhases === 'function') window._renderPhases();
  };

  // v2.6.63: idx-aware (idx 0 = Fase 1 sem sufixo; idx>=1 = fase extra com sufixo -N).
  window._onAdvScoringToggle = function (idx) {
    idx = idx || 0;
    var s = idx === 0 ? '' : ('-' + idx);
    var enEl = document.getElementById('adv-scoring-enabled' + s);
    var on = enEl ? enEl.checked : false;
    var body = document.getElementById('adv-scoring-body' + s);
    if (body) body.style.display = on ? 'block' : 'none';
    if (idx === 0 && !on && (document.getElementById('ranking-primary') || {}).value === 'points') {
      window._setRankingPrimary('games_diff');
    }
    if (typeof window._onAdvApplyLiveToggle === 'function') window._onAdvApplyLiveToggle(idx);
    if (idx === 0 && typeof window._updateRankingPrimaryModeLabel === 'function') window._updateRankingPrimaryModeLabel();
  };

  // v2.3.13: o toggle mestre "Aplicar pontos de placar ao vivo" controla os 2
  // toggles individuais do Grupo B (killing point, ponto marcado). Desligado,
  // desmarca e desabilita os dois (e o cálculo já os zera).
  window._onAdvApplyLiveToggle = function (idx) {
    idx = idx || 0;
    var s = idx === 0 ? '' : ('-' + idx);
    var master = document.getElementById('adv-apply-live' + s);
    var on = master ? master.checked : true;
    ['killing_point', 'point_scored'].forEach(function (key) {
      var row = document.querySelector('#adv-scoring-body' + s + ' .adv-row[data-adv-key="' + key + '"]');
      if (!row) return;
      var en = row.querySelector('.adv-enabled');
      var val = row.querySelector('.adv-value');
      if (en) { en.disabled = !on; if (!on) en.checked = false; }
      if (val) val.disabled = !on;
      row.style.opacity = on ? '1' : '0.45';
    });
  };

  // Liga: select exclusive NPS button
  window._selectLigaNps = function(btn) {
    var val = btn.getAttribute('data-value');
    document.getElementById('liga-new-player-score').value = val;
    var btns = document.querySelectorAll('#liga-nps-buttons .liga-nps-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-value') === val) {
        b.classList.add('liga-nps-active');
        b.style.border = '2px solid #34d399'; b.style.background = 'rgba(16,185,129,0.15)'; b.style.color = '#34d399';
      } else {
        b.classList.remove('liga-nps-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))'; b.style.background = 'rgba(255,255,255,0.06)'; b.style.color = 'var(--text-main)';
      }
    });
  };

  // Liga: select exclusive inactivity button
  window._selectLigaInact = function(btn) {
    var val = btn.getAttribute('data-value');
    document.getElementById('liga-inactivity').value = val;
    var btns = document.querySelectorAll('#liga-inact-buttons .liga-inact-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-value') === val) {
        b.classList.add('liga-inact-active');
        b.style.border = '2px solid #34d399'; b.style.background = 'rgba(16,185,129,0.15)'; b.style.color = '#34d399';
      } else {
        b.classList.remove('liga-inact-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))'; b.style.background = 'rgba(255,255,255,0.06)'; b.style.color = 'var(--text-main)';
      }
    });
    var xContainer = document.getElementById('liga-inactivity-x-container');
    if (xContainer) xContainer.style.display = val === 'remove' ? 'block' : 'none';
  };

  // Liga: balanced-draw toggle — shows/hides cluster config block
  window._onLigaBalancedToggle = function() {
    var chk = document.getElementById('liga-balanced-toggle');
    var cfg = document.getElementById('liga-balanced-config');
    if (chk && cfg) cfg.style.display = chk.checked ? 'block' : 'none';
  };

  // Liga: select balance-by (individual | team)
  window._selectLigaBalance = function(btn) {
    var val = btn.getAttribute('data-value');
    var hidden = document.getElementById('liga-balance-by');
    if (hidden) hidden.value = val;
    var btns = document.querySelectorAll('#liga-balance-buttons .liga-balance-btn');
    btns.forEach(function(b) {
      if (b.getAttribute('data-value') === val) {
        b.classList.add('liga-balance-active');
        b.style.border = '2px solid #34d399'; b.style.background = 'rgba(16,185,129,0.15)'; b.style.color = '#34d399';
      } else {
        b.classList.remove('liga-balance-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))'; b.style.background = 'rgba(255,255,255,0.06)'; b.style.color = 'var(--text-main)';
      }
    });
  };

  // ─── Category management ──────────────────────────────────────────────────
  window._toggleGenderCat = function(cat) {
    var hidden = document.getElementById('tourn-gender-categories');
    var current = hidden.value ? hidden.value.split(',').filter(Boolean) : [];
    var idx = current.indexOf(cat);
    if (idx !== -1) {
      current.splice(idx, 1);
    } else {
      // v1.2.2-beta: Misto Aleatório e Misto Obrigatório são auto-excludentes —
      // tournament só pode usar uma das estratégias de formação de times mistos.
      if (cat === 'misto_aleatorio') {
        var i = current.indexOf('misto_obrigatorio');
        if (i !== -1) current.splice(i, 1);
      } else if (cat === 'misto_obrigatorio') {
        var j = current.indexOf('misto_aleatorio');
        if (j !== -1) current.splice(j, 1);
      }
      current.push(cat);
    }
    hidden.value = current.join(',');
    window._applyGenderCatUI(current);
    window._updateCategoryPreview();
  };

  // v1.2.0-beta: pills de idade — mesmo padrão das pills de gênero.
  // User: 'precisamos da possibilidade da categoria por idade em paralelo
  // a categoria por habilidade. as categorias por idade geralmente são
  // 40+, 50+, 60+ e 70+.'
  window._toggleAgeCat = function(cat) {
    var hidden = document.getElementById('tourn-age-categories');
    var current = hidden.value ? hidden.value.split(',').filter(Boolean) : [];
    var idx = current.indexOf(cat);
    if (idx !== -1) {
      current.splice(idx, 1);
    } else {
      current.push(cat);
    }
    hidden.value = current.join(',');
    window._applyAgeCatUI(current);
    window._updateCategoryPreview();
  };

  window._applyAgeCatUI = function(values) {
    if (!values) {
      var h = document.getElementById('tourn-age-categories');
      values = h && h.value ? h.value.split(',').filter(Boolean) : [];
    }
    var onStyle = 'padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid #f59e0b;background:rgba(245,158,11,0.22);color:var(--sp-c-fbbf24,#fbbf24);font-weight:700;box-shadow:0 0 0 1px rgba(245,158,11,0.3);';
    var offStyle = 'padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;';
    var btns = document.querySelectorAll('#age-cat-buttons button[data-age]');
    btns.forEach(function(btn) {
      var age = btn.getAttribute('data-age');
      btn.setAttribute('style', values.indexOf(age) !== -1 ? onStyle : offStyle);
    });
  };

  // v1.2.2-beta: pills de habilidade A, B, C, D, FUN — único caminho de entrada
  // (sem campo de texto livre — beta phase, não há legacy data pra suportar).
  // FUN = categoria iniciante. Indigo pra distinguir do roxo (gênero) e âmbar (idade).
  var SKILL_PILLS = ['A', 'B', 'C', 'D', 'FUN'];

  window._toggleSkillCat = function(level) {
    var btn = document.querySelector('#skill-cat-buttons [data-skill="' + level + '"]');
    if (!btn) return;
    var isOn = btn.getAttribute('data-active') === '1';
    btn.setAttribute('data-active', isOn ? '0' : '1');
    window._applySkillCatUI();
    window._syncSkillCategories();
  };

  window._applySkillCatUI = function() {
    var onStyle = 'padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid #6366f1;background:rgba(99,102,241,0.22);color:var(--sp-c-a5b4fc,#a5b4fc);font-weight:700;box-shadow:0 0 0 1px rgba(99,102,241,0.3);';
    var offStyle = 'padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;';
    var btns = document.querySelectorAll('#skill-cat-buttons button[data-skill]');
    btns.forEach(function(btn) {
      btn.setAttribute('style', btn.getAttribute('data-active') === '1' ? onStyle : offStyle);
    });
  };

  // Recompute hidden field from pills (canonical order)
  window._syncSkillCategories = function() {
    var pills = [];
    SKILL_PILLS.forEach(function(p) {
      var btn = document.querySelector('#skill-cat-buttons [data-skill="' + p + '"]');
      if (btn && btn.getAttribute('data-active') === '1') pills.push(p);
    });
    var hidden = document.getElementById('tourn-skill-categories');
    if (hidden) hidden.value = pills.join(', ');
    window._updateCategoryPreview();
  };

  // LOAD path: array of pill values → populate UI
  window._loadSkillCategoriesFromArray = function(values) {
    if (!Array.isArray(values)) values = [];
    SKILL_PILLS.forEach(function(p) {
      var btn = document.querySelector('#skill-cat-buttons [data-skill="' + p + '"]');
      if (btn) btn.setAttribute('data-active', values.indexOf(p) !== -1 ? '1' : '0');
    });
    var hidden = document.getElementById('tourn-skill-categories');
    if (hidden) hidden.value = values.filter(function(v) { return SKILL_PILLS.indexOf(v) !== -1; }).join(', ');
    window._applySkillCatUI();
  };

  // ─── Categorias personalizadas (v2.1.80-beta) ───────────────────────────────
  // Valores livres digitados pelo organizador. Canônico vive no hidden
  // #tourn-custom-categories (CSV); os chips são renderizados a partir dele.
  // Cruzam com gênero IGUAL à habilidade (ver _getCreateFormCategoryData).
  window._getCustomCatList = function() {
    var h = document.getElementById('tourn-custom-categories');
    if (!h || !h.value) return [];
    return h.value.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
  };
  window._setCustomCatList = function(list) {
    var h = document.getElementById('tourn-custom-categories');
    if (h) h.value = (list || []).join(',');
    window._renderCustomCatChips();
    window._updateCategoryPreview();
  };
  window._addCustomCat = function() {
    if (typeof showInputDialog !== 'function') return;
    showInputDialog('Nova categoria personalizada', '', function(val) {
      if (!val) return;
      // vírgula é separador do CSV e "/" é separador de merge — troca por espaço.
      var label = String(val).replace(/[,\/]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!label) return;
      if (label.length > 24) label = label.slice(0, 24).trim();
      var cur = window._getCustomCatList();
      var exists = cur.some(function(c) { return c.toLowerCase() === label.toLowerCase(); });
      if (exists) { if (window.showNotification) showNotification('Categoria já existe', label, 'warning'); return; }
      cur.push(label);
      window._setCustomCatList(cur);
    });
  };
  window._removeCustomCat = function(label) {
    var cur = window._getCustomCatList().filter(function(c) { return c !== label; });
    window._setCustomCatList(cur);
  };
  window._renderCustomCatChips = function() {
    var wrap = document.getElementById('custom-cat-chips');
    if (!wrap) return;
    var list = window._getCustomCatList();
    if (list.length === 0) {
      wrap.innerHTML = '<span style="font-size:0.75rem;color:var(--text-muted);opacity:0.7;">Nenhuma categoria personalizada ainda.</span>';
      return;
    }
    var _esc = window._safeHtml || function(s) { return s; };
    wrap.innerHTML = list.map(function(label) {
      var escAttr = String(label).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return '<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;font-size:0.8rem;border:2px solid #14b8a6;background:rgba(20,184,166,0.18);color:var(--sp-c-5eead4,#5eead4);font-weight:700;">' +
        _esc(label) +
        '<button type="button" class="cancel-x-btn" title="Remover" onclick="window._removeCustomCat(\'' + escAttr + '\')" style="--cx-size:18px;">✕</button>' +
        '</span>';
    }).join('');
  };
  window._loadCustomCategoriesFromArray = function(values) {
    if (!Array.isArray(values)) values = [];
    var clean = values.map(function(s) { return String(s).trim(); }).filter(Boolean);
    var h = document.getElementById('tourn-custom-categories');
    if (h) h.value = clean.join(',');
    window._renderCustomCatChips();
  };

  window._applyGenderCatUI = function(values) {
    if (!values) {
      var h = document.getElementById('tourn-gender-categories');
      values = h && h.value ? h.value.split(',').filter(Boolean) : [];
    }
    var map = { fem: 'btn-cat-fem', masc: 'btn-cat-masc', misto_aleatorio: 'btn-cat-misto-ale', misto_obrigatorio: 'btn-cat-misto-obr' };
    var onStyle = 'display:inline-flex;align-items:center;gap:5px;padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid #a855f7;background:rgba(168,85,247,0.22);color:var(--sp-c-d8b4fe,#d8b4fe);font-weight:700;box-shadow:0 0 0 1px rgba(168,85,247,0.3);';
    var offStyle = 'display:inline-flex;align-items:center;gap:5px;padding:6px 14px;border-radius:8px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;white-space:nowrap;border:2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--sp-g-255-255-255-006,rgba(255,255,255,0.06));color:var(--text-main);font-weight:500;';
    Object.keys(map).forEach(function(k) {
      var btn = document.getElementById(map[k]);
      if (btn) btn.style.cssText = values.indexOf(k) !== -1 ? onStyle : offStyle;
    });
  };

  window._updateCategoryPreview = function(options) {
    var editorRoot = typeof window._createTournamentEditorRoot==='function' ? window._createTournamentEditorRoot() : document;
    var read = function(id) { return typeof window._createTournamentEditorField==='function' ? window._createTournamentEditorField(editorRoot,id) : document.getElementById(id); };
    options = options || {};
    if (typeof window._f2RefreshRotationCategories === 'function') window._f2RefreshRotationCategories();
    // ⭐ 2.1: a seção de proporção depende das categorias de gênero — ligar "Fem" faz o sorteio
    // rodar homogêneo e a seção sai de cena. Repintar aqui é o que casa as duas coisas, e é o
    // mesmo gancho que serve pra abertura do form e pra edição.
    if (typeof window._ctPaintRatio === 'function') { try { window._ctPaintRatio(); } catch (e) {} }
    // v2.1.80: chips de categorias personalizadas re-renderizam junto do preview
    // (cobre abertura do form, edição e mudança de game type — todos chamam aqui).
    if (typeof window._renderCustomCatChips === 'function') window._renderCustomCatChips();
    // Categorias dividem o campo em sub-chaves → atualiza a estimativa de tempo da fase.
    if (window._renderPhaseEstimate) { try { window._renderPhaseEstimate(); } catch (e) {} }
    var genderVals = ((read('tourn-gender-categories') || {}).value || '').split(',').filter(Boolean);
    var skillText = ((read('tourn-skill-categories') || {}).value || '').trim();
    var skillCats = skillText ? skillText.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
    // v2.1.80: categorias personalizadas — entram como "skill-like" (cruzam com gênero igual à habilidade).
    var customCats = ((read('tourn-custom-categories') || {}).value || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    var skillLike = skillCats.concat(customCats);

    // v1.2.0-beta: ler ageCategories
    var ageText = (read('tourn-age-categories') || {}).value || '';
    var ageCats = ageText ? ageText.split(',').filter(Boolean) : [];

    // Game type dimension
    var gameTypesVal = (read('tourn-game-types') || {}).value || '';
    var gameTypes = [];
    if (gameTypesVal === 'simples,duplas') { gameTypes = ['Simples', 'Duplas']; }
    else if (gameTypesVal === 'simples') { gameTypes = ['Simples']; }
    else if (gameTypesVal === 'duplas') { gameTypes = ['Duplas']; }

    var preview = read('category-preview');
    var list = read('category-preview-list');
    if (!preview || !list) return;

    var genderLabels = { fem: 'Fem', masc: 'Masc', misto_aleatorio: 'Misto Aleat.', misto_obrigatorio: 'Misto Obrig.' };
    var baseCats = [];

    if (genderVals.length > 0 && skillLike.length > 0) {
      genderVals.forEach(function(g) {
        skillLike.forEach(function(s) {
          baseCats.push((genderLabels[g] || g) + ' ' + s);
        });
      });
    } else if (genderVals.length > 0) {
      genderVals.forEach(function(g) { baseCats.push(genderLabels[g] || g); });
    } else if (skillLike.length > 0) {
      skillLike.forEach(function(s) { baseCats.push(s); });
    }

    // Cross with game types only if both types selected AND there are gender/skill categories
    var combined = [];
    if (gameTypes.length === 2 && baseCats.length > 0) {
      baseCats.forEach(function(c) {
        gameTypes.forEach(function(gt) { combined.push(c + ' ' + gt); });
      });
    } else {
      combined = baseCats;
    }

    // v1.2.0-beta: gerar pills de idade (cruzadas com gênero quando há gênero + cruzadas com gameType)
    // Idade roda em PARALELO com habilidade — não cruza skill × age. Mas cruza com gênero e gameType.
    var ageBaseCats = [];
    if (ageCats.length > 0) {
      if (genderVals.length > 0) {
        genderVals.forEach(function(g) {
          ageCats.forEach(function(a) {
            ageBaseCats.push((genderLabels[g] || g) + ' ' + a);
          });
        });
      } else {
        ageCats.forEach(function(a) { ageBaseCats.push(a); });
      }
    }
    var ageCombined = [];
    if (gameTypes.length === 2 && ageBaseCats.length > 0) {
      ageBaseCats.forEach(function(c) {
        gameTypes.forEach(function(gt) { ageCombined.push(c + ' ' + gt); });
      });
    } else {
      ageCombined = ageBaseCats;
    }

    var excludedInput = read('tourn-excluded-categories');
    var excluded = [];
    try { excluded = JSON.parse((excludedInput || {}).value || '[]') || []; } catch (e) {}
    var normalizeCategory = function(label) { return String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); };
    var excludedSet = new Set(excluded.map(normalizeCategory));
    combined = combined.filter(function(c) { return !excludedSet.has(normalizeCategory(c)); });
    ageCombined = ageCombined.filter(function(c) { return !excludedSet.has(normalizeCategory(c)); });

    if (combined.length === 0 && ageCombined.length === 0) {
      preview.style.display = 'none';
      if (!options.skipCapacitySync && typeof window._syncCategoryCapacity === 'function') window._syncCategoryCapacity();
      if (typeof window._renderEstimatedGameHours === 'function') window._renderEstimatedGameHours();
      return;
    }

    var _dnPreview = (typeof window._displayCategoryName === 'function') ? window._displayCategoryName : function(c) { return c; };

    // v1.2.3-beta: agrupar por gênero — uma linha por Fem/Masc/Misto, com skill+age
    // misturados na mesma linha. Misto Aleat./Obrig. colapsam para "Misto" via
    // _displayCategoryName. Ordem fixa: Fem → Masc → Misto → outros.
    var GENDER_PREFIX_ORDER = ['Fem', 'Masc', 'Misto', '_other'];
    var buckets = { Fem: { skill: [], age: [] }, Masc: { skill: [], age: [] }, Misto: { skill: [], age: [] }, _other: { skill: [], age: [] } };

    function getBucket(displayName) {
      // Match prefix exact word: "Fem", "Masc", "Misto" — must be followed by space or end of string
      for (var i = 0; i < 3; i++) {
        var p = GENDER_PREFIX_ORDER[i];
        if (displayName === p || displayName.indexOf(p + ' ') === 0) return p;
      }
      return '_other';
    }

    combined.forEach(function(c) {
      var dn = _dnPreview(c);
      buckets[getBucket(dn)].skill.push(dn);
    });
    ageCombined.forEach(function(c) {
      var dn = _dnPreview(c);
      buckets[getBucket(dn)].age.push(dn);
    });

    function dedup(arr) {
      var seen = {}; var out = [];
      arr.forEach(function(x) { if (!seen[x]) { seen[x] = 1; out.push(x); } });
      return out;
    }

    var rows = [];
    GENDER_PREFIX_ORDER.forEach(function(b) {
      var skill = dedup(buckets[b].skill);
      var age = dedup(buckets[b].age);
      if (skill.length === 0 && age.length === 0) return;
      var rowHtml = '<div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center;">';
      skill.forEach(function(c) {
        var cap = window._categoryPreviewCapacity ? window._categoryPreviewCapacity(c) : '';
        rowHtml += '<span style="display:inline-flex;gap:6px;align-items:center;padding:3px 10px;background:rgba(168,85,247,0.15);border:1px solid rgba(168,85,247,0.25);border-radius:6px;color:var(--sp-c-d8b4fe,#d8b4fe);font-weight:600;">' + c + (cap ? '<small style="opacity:.8;font-weight:500;white-space:nowrap;">' + cap + ' vagas</small>' : '') + '</span>';
      });
      age.forEach(function(c) {
        var cap = window._categoryPreviewCapacity ? window._categoryPreviewCapacity(c) : '';
        rowHtml += '<span style="display:inline-flex;gap:6px;align-items:center;padding:3px 10px;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.30);border-radius:6px;color:var(--sp-c-fbbf24,#fbbf24);font-weight:600;">' + c + (cap ? '<small style="opacity:.8;font-weight:500;white-space:nowrap;">' + cap + ' vagas</small>' : '') + '</span>';
      });
      rowHtml += '</div>';
      rows.push(rowHtml);
    });

    list.innerHTML = rows.join('');
    preview.style.display = '';
    if (!options.skipCapacitySync && typeof window._syncCategoryCapacity === 'function') window._syncCategoryCapacity();
    if (typeof window._renderEstimatedGameHours === 'function') window._renderEstimatedGameHours();
  };

  window._getCreateFormCategoryData = function(root) {
    var read = function(id) { return window._createTournamentEditorField(root, id); };
    var genderVals = (read('tourn-gender-categories').value || '').split(',').filter(Boolean);
    var skillText = (read('tourn-skill-categories').value || '').trim();
    var skillCats = skillText ? skillText.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
    // v2.1.80: categorias personalizadas — "skill-like" (cruzam com gênero igual à habilidade).
    var customCats = (read('tourn-custom-categories').value || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    var skillLike = skillCats.concat(customCats);
    var genderLabels = { fem: 'Fem', masc: 'Masc', misto_aleatorio: 'Misto Aleat.', misto_obrigatorio: 'Misto Obrig.' };

    // Game type dimension
    var gameTypesVal = (read('tourn-game-types') || {}).value || '';
    var gameTypes = [];
    if (gameTypesVal === 'simples,duplas') { gameTypes = ['Simples', 'Duplas']; }

    var baseCats = [];
    if (genderVals.length > 0 && skillLike.length > 0) {
      genderVals.forEach(function(g) {
        skillLike.forEach(function(s) { baseCats.push((genderLabels[g] || g) + ' ' + s); });
      });
    } else if (genderVals.length > 0) {
      genderVals.forEach(function(g) { baseCats.push(genderLabels[g] || g); });
    } else if (skillLike.length > 0) {
      baseCats = skillLike.slice();
    }

    // Cross with game types only if both types selected AND there are categories
    var combined = [];
    if (gameTypes.length === 2 && baseCats.length > 0) {
      baseCats.forEach(function(c) {
        gameTypes.forEach(function(gt) { combined.push(c + ' ' + gt); });
      });
    } else {
      combined = baseCats;
    }

    // v1.2.0-beta: ler ageCategories também
    var ageCats = (read('tourn-age-categories') || {}).value || '';
    ageCats = ageCats ? ageCats.split(',').filter(Boolean) : [];
    ageCats.forEach(function (age) {
      var ageBase = genderVals.length ? genderVals.map(function (g) { return (genderLabels[g] || g) + ' ' + age; }) : [age];
      ageBase.forEach(function (name) {
        if (gameTypes.length === 2) gameTypes.forEach(function (type) { combined.push(name + ' ' + type); });
        else combined.push(name);
      });
    });
    combined = combined.filter(function (name, index) { return combined.indexOf(name) === index; });
    var excludedInput = read('tourn-excluded-categories');
    var excluded = [];
    try { excluded = JSON.parse((excludedInput || {}).value || '[]') || []; } catch (e) {}
    var normalizeCategory = function(label) { return String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); };
    var excludedSet = new Set(excluded.map(normalizeCategory));
    var active = combined.filter(function(name) { return !excludedSet.has(normalizeCategory(name)); });
    return { genderCategories: genderVals, skillCategories: skillCats, ageCategories: ageCats, customCategories: customCats,
      allCombinedCategories: combined, combinedCategories: active, excludedCategories: excluded.filter(function(name) { return combined.some(function(c) { return normalizeCategory(c) === normalizeCategory(name); }); } ) };
  };

  window._syncCategoryCapacity = function(options) {
    var editorRoot = typeof window._createTournamentEditorRoot==='function' ? window._createTournamentEditorRoot() : document;
    var read = function(id) { return typeof window._createTournamentEditorField==='function' ? window._createTournamentEditorField(editorRoot,id) : document.getElementById(id); };
    options = options || {};
    if (typeof window._f2RestoreSliderCapacities==='function') window._f2RestoreSliderCapacities();
    var section = read('category-capacity-section');
    var perCategory = read('tourn-max-per-category');
    var custom = read('tourn-custom-category-capacity');
    var mapInput = read('tourn-max-by-category');
    var grid = read('category-capacity-grid');
    var total = read('tourn-max-participants');
    var legacyContainer = read('cap-max-container');
    var summary = read('category-capacity-summary');
    var generalControl = read('category-capacity-general');
    if (!section || !perCategory || !total || !custom || !mapInput || !grid) return;

    var catData = window._getCreateFormCategoryData ? window._getCreateFormCategoryData(editorRoot) : {};
    var categories = Array.isArray(catData.combinedCategories) ? catData.combinedCategories : [];
    var allCategories = Array.isArray(catData.allCombinedCategories) ? catData.allCombinedCategories : categories;
    var excludedSet = new Set((catData.excludedCategories || []).map(function(label) { return String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); }));
    var count = categories.length;
    var guard = window._categoryCapacityLoadGuard;
    var sameGuardCategories = guard && categories.length === guard.categories.length &&
      categories.every(function(category) { return guard.categories.indexOf(category) >= 0; });
    if (guard && (options.userChanged || !sameGuardCategories)) {
      window._categoryCapacityLoadGuard = null;
      guard = null;
    }
    section.style.display = allCategories.length > 0 ? '' : 'none';
    if (generalControl) generalControl.style.display = custom.checked ? 'none' : '';
    if (legacyContainer) legacyContainer.style.display = allCategories.length > 0 ? 'none' : '';
    total.readOnly = count > 0;

    // Torneios legados só têm o total. Na primeira edição, recuperamos o valor por
    // categoria quando a divisão é exata; nunca arredondamos e inventamos vagas.
    if (count > 0 && !custom.checked && options.deriveFromTotal && !parseInt(perCategory.value, 10)) {
      var savedTotal = parseInt(total.value, 10);
      if (savedTotal > 0 && savedTotal % count === 0) perCategory.value = String(savedTotal / count);
    }

    var per = Number(perCategory.value);
    var validGeneral = Number.isSafeInteger(per) && per > 0;
    var saved = {};
    try { saved = JSON.parse(mapInput.value || '{}') || {}; } catch (e) {}
    var effective = {};
    if (custom.checked) {
      categories.forEach(function(category) {
        var hasSaved = Object.prototype.hasOwnProperty.call(saved, category);
        var value = Number(saved[category]);
        effective[category] = hasSaved ? (Number.isSafeInteger(value) && value > 0 ? value : 0) : (validGeneral ? per : 0);
      });
    }
    mapInput.value = JSON.stringify(effective);
    grid.style.display = allCategories.length > 0 && custom.checked ? 'grid' : 'none';
    if (allCategories.length > 0) {
      var escape = function(s) { return String(s).replace(/[&<>"']/g, function(ch) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]; }); };
      grid.innerHTML = allCategories.map(function(category) {
        return '<label style="display:block;padding:8px;border:1px solid rgba(16,185,129,.28);border-radius:8px;font-size:.76rem;color:var(--text-main);">' + escape(category) +
          '<input type="number" min="0" inputmode="numeric" data-category="' + encodeURIComponent(category) + '" value="' + (excludedSet.has(String(category).trim().normalize('NFKC').toLocaleLowerCase('pt-BR')) ? '0' : (custom.checked ? effective[category] || '' : validGeneral ? per : '')) + '" oninput="window._setCategoryCapacityValue(this)" aria-label="Máximo de participantes em ' + escape(category) + '" style="display:block;width:5ch;max-width:100%;margin-top:5px;padding:7px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:var(--bg-darker,rgba(0,0,0,.25));color:var(--text-main);box-sizing:content-box;"></label>';
      }).join('');
    } else grid.innerHTML = '';
    if (guard && !custom.checked && validGeneral && guard.total > 0 && guard.total !== per * count) {
      total.value = String(guard.total);
      if (summary) summary.textContent = 'O total gravado (' + guard.total + ') difere de ' + count + ' × ' + per + '. Personalize as categorias ou altere o valor geral antes de salvar novas vagas.';
    } else if (count > 0 && (custom.checked || validGeneral)) {
      var calculated = custom.checked ? categories.reduce(function(sum, category) { return sum + (effective[category] || 0); }, 0) : per * count;
      if (calculated > 0) total.value = String(calculated);
      if (summary) summary.textContent = custom.checked
        ? categories.map(function(category) { return category + ': ' + effective[category]; }).join(' · ') + ' = ' + calculated + ' vagas no total.'
        : count + ' categoria' + (count === 1 ? '' : 's') + ' × ' + per + ' participante' + (per === 1 ? '' : 's') + ' = ' + calculated + ' vagas no total.';
    } else if (count > 0 && summary) {
      summary.textContent = 'Defina a capacidade por categoria para calcular o total de vagas.';
    } else if (allCategories.length > 0 && summary) {
      summary.textContent = 'Todas as categorias estão sem vagas. Reative ao menos uma para salvar.';
    }
    if (typeof window._updateAutoCloseVisibility === 'function') window._updateAutoCloseVisibility();
    if (typeof window._recalcDuration === 'function') window._recalcDuration();
    if (typeof window._updateCategoryPreview === 'function' && !options.skipPreviewUpdate) {
      window._updateCategoryPreview({ skipCapacitySync:true });
    }
  };

  window._toggleCategoryCapacity = function(enabled) {
    var input = document.getElementById('tourn-max-by-category');
    if (!enabled && input) input.value = '{}';
    window._syncCategoryCapacity({userChanged:true});
  };
  window._categoryPreviewCapacity = function(category) {
    var editorRoot = typeof window._createTournamentEditorRoot==='function' ? window._createTournamentEditorRoot() : document;
    var read = function(id) { return typeof window._createTournamentEditorField==='function' ? window._createTournamentEditorField(editorRoot,id) : document.getElementById(id); };
    var custom = read('tourn-custom-category-capacity');
    if (custom && custom.checked) {
      var map = {}; try { map = JSON.parse((read('tourn-max-by-category') || {}).value || '{}') || {}; } catch (e) {}
      if (Number(map[category]) > 0) return Number(map[category]);
      var data = (window._getCreateFormCategoryData && window._getCreateFormCategoryData(editorRoot)) || {};
      var display = (typeof window._displayCategoryName === 'function') ? window._displayCategoryName : function(name) { return name; };
      var matches = (data.combinedCategories || []).filter(function(name) { return display(name) === category && Number(map[name]) > 0; });
      var values = Array.from(new Set(matches.map(function(name) { return Number(map[name]); })));
      return values.length ? values.join('/') : '';
    }
    var general = Number((read('tourn-max-per-category') || {}).value);
    return Number.isSafeInteger(general) && general > 0 ? general : '';
  };
  window._setCategoryCapacityValue = function(input) {
    var editorRoot = typeof window._createTournamentEditorRoot==='function' ? window._createTournamentEditorRoot(input) : document;
    var read = function(id) { return typeof window._createTournamentEditorField==='function' ? window._createTournamentEditorField(editorRoot,id) : document.getElementById(id); };
    var hidden = read('tourn-max-by-category');
    if (!hidden || !input) return;
    var map = {};
    try { map = JSON.parse(hidden.value || '{}') || {}; } catch (e) {}
    var category = decodeURIComponent(input.getAttribute('data-category') || '');
    if (input.value === '') return;
    var value = Number(input.value);
    if (!Number.isSafeInteger(value) || value < 0) return;
    var custom = read('tourn-custom-category-capacity');
    if (custom && !custom.checked) {
      var general = Number((read('tourn-max-per-category') || {}).value);
      var seed = Number.isSafeInteger(general) && general > 0 ? general : 0;
      if (value === seed) return;
      var active = (window._getCreateFormCategoryData(editorRoot) || {}).combinedCategories || [];
      map = Object.fromEntries(active.map(function(name) { return [name,seed]; }));
      custom.checked = true;
      hidden.value = JSON.stringify(map);
      window._categoryCapacityLoadGuard = null;
    }
    var excludedInput = read('tourn-excluded-categories');
    var excluded = [];
    try { excluded = JSON.parse((excludedInput || {}).value || '[]') || []; } catch (e) {}
    var normalizeCategory = function(label) { return String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR'); };
    if (Number.isSafeInteger(value) && value === 0) {
      delete map[category];
      if (!excluded.some(function(name) { return normalizeCategory(name) === normalizeCategory(category); })) excluded.push(category);
    } else if (Number.isSafeInteger(value) && value > 0) {
      map[category] = value;
      excluded = excluded.filter(function(name) { return normalizeCategory(name) !== normalizeCategory(category); });
    } else return;
    hidden.value = JSON.stringify(map);
    if (excludedInput) excludedInput.value = JSON.stringify(excluded);
    // Não recriar o campo durante a digitação; o cursor permanece na mesma posição.
    var total = read('tourn-max-participants');
    var summary = read('category-capacity-summary');
    var categories = (window._getCreateFormCategoryData(editorRoot) || {}).combinedCategories || [];
    var calculated = categories.reduce(function(sum, name) { return sum + (Number(map[name]) || 0); }, 0);
    if (total) total.value = String(calculated);
    if (summary) summary.textContent = categories.map(function(name) { return name + ': ' + (map[name] || '—'); }).join(' · ') + ' = ' + calculated + ' vagas no total.';
    if (typeof window._updateCategoryPreview === 'function') window._updateCategoryPreview({skipCapacitySync:true});
    if (typeof window._recalcDuration === 'function') window._recalcDuration();
  };

  window._onInscricaoChange = function () {
    // Team size is always visible — enrollment mode does not affect it
  };

  window._updateRegDateVisibility = function () {
    const regBox = document.getElementById('reg-date-container');
    const openBox = document.getElementById('reg-open-date-container');
    if (!regBox && !openBox) return;
    // v2.6.52: o prazo de encerramento das inscrições é regido por "Inscrições durante
    // a fase": só aparece quando FECHADAS está ligado. Aberta = inscrição segue durante
    // a fase, sem data de corte (e o toggle "Novos Confrontos" aparece). Vale p/ todos
    // os formatos — antes era escondido só pra Liga com inscrições abertas.
    var lateVal = (document.getElementById('late-enrollment') || {}).value || 'closed';
    // 'flex' (não '') preserva o layout coluna do card — '' apagaria o display:flex inline.
    if (regBox) regBox.style.display = (lateVal === 'closed') ? 'flex' : 'none';
    if (openBox) openBox.style.display = (lateVal === 'closed') ? 'flex' : 'none';
  };

  window._onVenueAccessToggle = function () {
    var toggle = document.getElementById('toggle-venue-public');
    var hiddenEl = document.getElementById('tourn-venue-access');
    var desc = document.getElementById('venue-access-desc');
    var row = document.getElementById('venue-access-mode');
    if (!toggle || !hiddenEl) return;
    /* O valor persistido não muda: public/members. Só a apresentação foi unificada com
     * Privado/Público, e o helper mantém o rótulo ativo e o aria-label em sincronia. */
    window._setLateEnrollmentModeVisual(row, toggle.checked);
    if (toggle.checked) {
      hiddenEl.value = 'public';
      if (desc) desc.textContent = _t('create.openDesc');
    } else {
      hiddenEl.value = 'members';
      if (desc) desc.textContent = _t('create.restrictedDesc');
    }
  };

  window._applyVenueAccessUI = function (values) {
    var toggle = document.getElementById('toggle-venue-public');
    var desc = document.getElementById('venue-access-desc');
    var hiddenEl = document.getElementById('tourn-venue-access');
    var row = document.getElementById('venue-access-mode');
    if (!toggle) return;
    var isPublic = values.length === 0 || (values.length === 1 && values[0] === 'public');
    // Reidratação de Places/edição também passa pelo helper; sem isto o valor salvo e o
    // par Acesso restrito/Acesso aberto poderiam apontar para lados opostos. [[regression_venue_access_two_explicit_states]]
    window._setLateEnrollmentModeVisual(row, isPublic);
    if (hiddenEl) hiddenEl.value = isPublic ? 'public' : 'members';
    if (desc) desc.textContent = isPublic ? _t('create.openDesc') : _t('create.restrictedDesc');
  };

  // --- Google Places venue search (programmatic — no Google UI elements injected) ---
  let _placesLibLoaded = false;
  let _placesInitialized = false;
  let _venueSearchTimer = null;
  // v1.8.78: a chave do OpenWeather mora em js/views/weather.js — UMA cópia. Duas cópias
  // é como se erra rotação de chave: troca-se uma e a outra segue chamando com a antiga.

  window._initPlacesAutocomplete = function () {
    /* L6.R2.1: o aviso de fuso é avaliado assim que o formulário existe — criação E edição
     * passam por aqui. Sem isso ele só apareceria depois de o organizador mexer em algo, e
     * quem abre o formulário já configurado (edição/template) nunca o veria. */
    setTimeout(function () { try { if (typeof window._atualizarAvisoFuso === 'function') window._atualizarAvisoFuso(); } catch (_e) {} }, 0);
    if (_placesInitialized) return;

    var input = document.getElementById('tourn-venue');
    var suggestionsDiv = document.getElementById('venue-suggestions');
    if (!input || !suggestionsDiv) return;

    _placesInitialized = true;

    // Load the Google Places library in the background (non-blocking)
    if (typeof google !== 'undefined' && google.maps && google.maps.importLibrary) {
      google.maps.importLibrary('places').then(function () {
        _placesLibLoaded = true;
        // Google Places library loaded
      }).catch(function (err) {
        window._warn('Google Places library load failed:', err.message);
      });
    } else {
      // Retry loading after 2s if Google Maps base not ready yet
      _placesInitialized = false;
      setTimeout(window._initPlacesAutocomplete, 2000);
      return;
    }

    // --- Debounced search on input ---
    input._lastSelectedVenue = input.value || '';
    input.addEventListener('input', function () {
      clearTimeout(_venueSearchTimer);
      var query = input.value.trim();

      // If user changed the venue text, clear old venue data and photo
      if (query !== input._lastSelectedVenue) {
        var latEl = document.getElementById('tourn-venue-lat');
        var lonEl = document.getElementById('tourn-venue-lon');
        var addrEl = document.getElementById('tourn-venue-address');
        var placeIdEl = document.getElementById('tourn-venue-place-id');
        var photoUrlEl = document.getElementById('tourn-venue-photo-url');
        if (latEl) latEl.value = '';
        if (lonEl) lonEl.value = '';
        if (addrEl) addrEl.value = '';
        if (placeIdEl) placeIdEl.value = '';
        if (photoUrlEl) photoUrlEl.value = '';
        // L6.R2.1: o estruturado sai JUNTO — cidade de um local que não é mais o escolhido
        // é pior que cidade nenhuma (resolveria fuso pelo lugar errado).
        ['tourn-venue-city', 'tourn-venue-state', 'tourn-venue-country'].forEach(function (id) {
          var el = document.getElementById(id); if (el) el.value = '';
        });
        try { if (typeof window._atualizarAvisoFuso === 'function') window._atualizarAvisoFuso(); } catch (_e) {}
        window._applyVenuePhoto('');
        var mapEl = document.getElementById('venue-create-map');
        if (mapEl) mapEl.style.display = 'none';
        var infoEl = document.getElementById('venue-osm-info');
        if (infoEl) { infoEl.style.display = 'none'; infoEl.innerHTML = ''; }
      }

      if (query.length < 3) {
        suggestionsDiv.style.display = 'none';
        suggestionsDiv.innerHTML = '';
        return;
      }
      _venueSearchTimer = setTimeout(function () {
        window._searchVenue(query);
      }, 350);
    });

    // Close suggestions on blur (with delay for click to register)
    input.addEventListener('blur', function () {
      setTimeout(function () { suggestionsDiv.style.display = 'none'; }, 200);
    });

    // Reopen on focus if there's text
    input.addEventListener('focus', function () {
      if (input.value.trim().length >= 3 && suggestionsDiv.children.length > 0) {
        suggestionsDiv.style.display = 'block';
      }
    });
  };

  // --- Search venue using Google Places AutocompleteSuggestion (New API) ---
  window._searchVenue = async function (query) {
    var suggestionsDiv = document.getElementById('venue-suggestions');
    if (!suggestionsDiv) return;

    // Wait for library
    if (!_placesLibLoaded) {
      suggestionsDiv.innerHTML = '<div style="padding:10px 14px; color:var(--sp-c-94a3b8,#94a3b8); font-size:0.8rem;">' + _t('create.loadingPlaces') + '</div>';
      suggestionsDiv.style.display = 'block';
      return;
    }

    try {
      var request = {
        // v4.0.42: sem includedRegionCodes — busca de local não é restrita ao BR.
        input: query,
        includedPrimaryTypes: ['establishment', 'geocode'],
        language: 'pt-BR'
      };

      var result = await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
      var suggestions = result.suggestions || [];

      if (suggestions.length === 0) {
        suggestionsDiv.innerHTML = '<div style="padding:10px 14px; color:var(--sp-c-94a3b8,#94a3b8); font-size:0.8rem;">' + _t('create.noResults') + '</div>';
        suggestionsDiv.style.display = 'block';
        return;
      }

      suggestionsDiv.innerHTML = '';
      suggestions.forEach(function (suggestion) {
        if (!suggestion.placePrediction) return;
        var pred = suggestion.placePrediction;
        var mainText = pred.mainText ? pred.mainText.text : '';
        var secondaryText = pred.secondaryText ? pred.secondaryText.text : '';

        var item = document.createElement('div');
        item.style.cssText = 'padding:10px 14px; cursor:pointer; border-bottom:1px solid var(--sp-b-255-255-255-006,rgba(255,255,255,0.06)); transition:background 0.15s;';
        item.innerHTML = '<div style="color:var(--sp-c-e2e8f0,#e2e8f0); font-size:0.85rem; font-weight:500;">📍 ' +
          window._safeHtml(mainText) + '</div>' +
          (secondaryText ? '<div style="color:var(--sp-c-94a3b8,#94a3b8); font-size:0.75rem; margin-top:2px;">' + window._safeHtml(secondaryText) + '</div>' : '');

        item.addEventListener('mouseenter', function () { item.style.background = 'rgba(129,140,248,0.15)'; });
        item.addEventListener('mouseleave', function () { item.style.background = 'transparent'; });
        item.addEventListener('mousedown', function (e) {
          e.preventDefault(); // Prevent blur
          window._selectVenueSuggestion(pred);
        });

        suggestionsDiv.appendChild(item);
      });

      suggestionsDiv.style.display = 'block';
    } catch (err) {
      window._error('Venue search error:', err);
      suggestionsDiv.innerHTML = '<div style="padding:10px 14px; color:var(--sp-c-f87171,#f87171); font-size:0.8rem;">Erro na busca: ' + window._safeHtml(err.message || 'API indisponível') + '</div>';
      suggestionsDiv.style.display = 'block';
    }
  };

  // --- Select a venue suggestion and fetch place details ---
  window._selectVenueSuggestion = async function (prediction) {
    var suggestionsDiv = document.getElementById('venue-suggestions');
    if (suggestionsDiv) { suggestionsDiv.style.display = 'none'; suggestionsDiv.innerHTML = ''; }

    try {
      var place = prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'types', 'addressComponents', 'id', 'photos']
      });

      var input = document.getElementById('tourn-venue');
      var infoEl = document.getElementById('venue-osm-info');
      var latEl = document.getElementById('tourn-venue-lat');
      var lonEl = document.getElementById('tourn-venue-lon');

      /* L6.R2.1 · CIDADE/ESTADO/PAÍS ESTRUTURADOS — extraídos por `_venueGeo.doPlaces`, que
       * é a MESMA função que o teste exercita. Antes isto era um laço local que pegava só a
       * cidade e a usava apenas pra montar o rótulo `"Nome, Cidade"` — o dado estruturado
       * existia aqui e morria nesta função. */
      var _estrut = (window._venueGeo && typeof window._venueGeo.doPlaces === 'function')
        ? window._venueGeo.doPlaces(place.addressComponents)
        : { venueCity: null, venueState: null, venueCountry: null };
      var city = _estrut.venueCity || '';
      var _setLoc = function (id, v) { var el = document.getElementById(id); if (el) el.value = v || ''; };
      _setLoc('tourn-venue-city', _estrut.venueCity);
      _setLoc('tourn-venue-state', _estrut.venueState);
      _setLoc('tourn-venue-country', _estrut.venueCountry);

      var name = place.displayName || '';
      var displayName = name + (city ? ', ' + city : '');
      var fullAddress = place.formattedAddress || displayName;

      if (input) {
        input.value = displayName;
        // Update the tracked venue name so input listener doesn't clear it
        input._lastSelectedVenue = displayName;
      }
      if (latEl && place.location) latEl.value = place.location.lat();
      if (lonEl && place.location) lonEl.value = place.location.lng();
      var addrEl = document.getElementById('tourn-venue-address');
      if (addrEl) addrEl.value = fullAddress;
      var placeIdEl = document.getElementById('tourn-venue-place-id');
      if (placeIdEl) placeIdEl.value = place.id || '';

      var photoUrlEl = document.getElementById('tourn-venue-photo-url');
      // Foto de fundo é uma escolha explícita do torneio; selecionar um local
      // no Google não importa nem salva foto do Places.
      if (photoUrlEl) photoUrlEl.value = '';
      window._applyVenuePhoto('');
      // L6.R2.1: escolher o local pode ter RESOLVIDO o fuso — o aviso some na hora.
      try { if (typeof window._atualizarAvisoFuso === 'function') window._atualizarAvisoFuso(); } catch (_e) {}

      if (infoEl) {
        infoEl.style.display = 'flex';
        var encodedName = encodeURIComponent(name);
        var mapsUrl = place.id
          ? 'https://www.google.com/maps/search/?api=1&query=' + encodedName + '&query_place_id=' + place.id
          : 'https://www.google.com/maps/search/?api=1&query=' + place.location.lat() + ',' + place.location.lng();
        infoEl.innerHTML = '<span style="display:flex; flex-direction:column; gap:2px;">' +
          '<span style="font-weight:500; color:var(--sp-c-e2e8f0,#e2e8f0);">📍 ' + window._safeHtml(name) + '</span>' +
          '<span style="color:var(--sp-c-94a3b8,#94a3b8); font-size:0.7rem;">' + window._safeHtml(fullAddress) + '</span>' +
          '</span>' +
          ' &nbsp;<a href="' + mapsUrl + '" target="_blank" title="Ver no mapa" style="color:var(--sp-c-818cf8,#818cf8); text-decoration:none; font-size:1.1rem; line-height:1; flex-shrink:0;">🗺️</a>';
      }

      // Infer access from types
      var types = place.types || [];
      var suggested = [];
      if (types.includes('gym') || types.includes('stadium') || types.includes('sports_complex')) {
        suggested.push('members');
      } else {
        suggested.push('public');
      }
      var accessEl = document.getElementById('tourn-venue-access');
      if (accessEl) accessEl.value = suggested.join(',');
      window._applyVenueAccessUI(suggested);
      if (typeof showNotification === 'function') {
        var accessLabel = suggested.includes('members') ? _t('create.accessRestrictedShort') : _t('create.accessOpenShort');
        showNotification(window._t('create.venueFound'), window._t('create.venueFoundMsg', {access: accessLabel}), 'success');
      }

      window._checkWeather();

      // v2.1.44: se o local está cadastrado na plataforma, puxa nº de quadras e
      // acesso reais (sobrepõe o acesso inferido pelos tipos do Google acima).
      if (typeof window._pullRegisteredVenueData === 'function') window._pullRegisteredVenueData(place.id || '', name);

      // Show map with the selected venue
      window._initVenueCreateMap(place.location.lat(), place.location.lng(), name);
    } catch (err) {
      window._error('Place details fetch error:', err);
      if (typeof showNotification === 'function') {
        showNotification(window._t('auth.error'), window._t('create.venueDetailError', {msg: err.message || ''}), 'error');
      }
    }
  };

  // Auto-show map with user location when form opens (if no venue set)
  window._autoShowVenueMap = function() {
    var latEl = document.getElementById('tourn-venue-lat');
    var lonEl = document.getElementById('tourn-venue-lon');
    // If venue already has coordinates, show that map
    if (latEl && latEl.value && lonEl && lonEl.value) {
      window._initVenueCreateMap(parseFloat(latEl.value), parseFloat(lonEl.value), '');
      return;
    }
    // Otherwise try user geolocation silently
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function(pos) {
      var lat = pos.coords.latitude;
      var lng = pos.coords.longitude;
      window._initVenueCreateMap(lat, lng, '');
    }, function() {
      // Geolocation denied/failed — show default Brazil center
      window._initVenueCreateMap(-15.78, -47.93, '');
    }, { enableHighAccuracy: false, timeout: 5000 });
  };

  // ── Venue map in create/edit modal ──
  var _venueCreateMap = null;
  var _venueCreateMarker = null;

  window._initVenueCreateMap = async function(lat, lng, venueName) {
    var container = document.getElementById('venue-create-map');
    if (!container) return;
    if (isNaN(lat) || isNaN(lng)) { container.style.display = 'none'; return; }

    container.style.display = 'block';

    if (!window.google || !window.google.maps) {
      container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);font-size:0.75rem;">' + _t('create.mapUnavailable') + '</div>';
      return;
    }

    try {
      var { Map } = await google.maps.importLibrary('maps');
      var { AdvancedMarkerElement } = await google.maps.importLibrary('marker');

      _venueCreateMap = new Map(container, {
        center: { lat: lat, lng: lng },
        zoom: 15,
        mapId: 'scoreplace-venue-create-map',
        disableDefaultUI: true,
        zoomControl: true,
        gestureHandling: 'cooperative',
        clickableIcons: false,
        colorScheme: 'DARK'
      });

      var pin = document.createElement('div');
      pin.style.cssText = 'width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#10b981,#34d399);border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;font-size:14px;cursor:pointer;';
      pin.textContent = '📍';

      if (_venueCreateMarker) {
        try { _venueCreateMarker.map = null; } catch(e) {}
      }
      _venueCreateMarker = new AdvancedMarkerElement({
        map: _venueCreateMap,
        position: { lat: lat, lng: lng },
        content: pin,
        title: venueName || ''
      });
    } catch (e) {
      window._warn('[venue-create-map] init error:', e);
      container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);font-size:0.75rem;">' + _t('create.mapUnavailable') + '</div>';
    }
  };

  window._venueLocateMe = function() {
    if (!navigator.geolocation) {
      if (typeof showNotification === 'function') showNotification(window._t('auth.error'), window._t('create.geoUnavailable'), 'error');
      return;
    }
    if (typeof showNotification === 'function') showNotification(window._t('create.locating'), window._t('create.locatingMsg'), 'info');
    navigator.geolocation.getCurrentPosition(function(pos) {
      var lat = pos.coords.latitude;
      var lng = pos.coords.longitude;
      // Set lat/lon in hidden fields
      var latEl = document.getElementById('tourn-venue-lat');
      var lonEl = document.getElementById('tourn-venue-lon');
      if (latEl) latEl.value = lat;
      if (lonEl) lonEl.value = lng;
      // Reverse geocode to fill venue name
      if (window.google && window.google.maps) {
        var geocoder = new google.maps.Geocoder();
        geocoder.geocode({ location: { lat: lat, lng: lng } }, function(results, status) {
          if (status === 'OK' && results && results[0]) {
            var input = document.getElementById('tourn-venue');
            var addrEl = document.getElementById('tourn-venue-address');
            var label = results[0].formatted_address || '';
            if (input) { input.value = label; input._lastSelectedVenue = label; }
            if (addrEl) addrEl.value = label;
          }
          window._initVenueCreateMap(lat, lng, '');
        });
      } else {
        window._initVenueCreateMap(lat, lng, '');
      }
    }, function(err) {
      window._warn('Geolocation error:', err);
      if (typeof showNotification === 'function') showNotification(window._t('auth.error'), window._t('create.geoFailed'), 'error');
    }, { enableHighAccuracy: true, timeout: 10000 });
  };

  // Apply venue photo as background on the Local e Quadras box
  window._applyVenuePhoto = function (photoUrl) {
    // Find the "Local e Quadras" section box by ID
    var box = document.getElementById('venue-photo-box');
    if (!box) return;

    if (photoUrl) {
      box.style.backgroundImage = 'linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.7) 100%), url(' + photoUrl + ')';
      box.style.backgroundSize = 'cover';
      box.style.backgroundPosition = 'center';
      box.style.backgroundRepeat = 'no-repeat';
      box.style.borderColor = 'rgba(16,185,129,0.3)';
    } else {
      box.style.backgroundImage = '';
      box.style.backgroundSize = '';
      box.style.backgroundPosition = '';
      box.style.backgroundRepeat = '';
      box.style.borderColor = '';
    }
  };

  // --- Weather forecast ---
  let _checkWeatherTimer = null;

  window._checkWeather = function () {
    clearTimeout(_checkWeatherTimer);
    _checkWeatherTimer = setTimeout(() => {
      const lat = document.getElementById('tourn-venue-lat').value;
      const lon = document.getElementById('tourn-venue-lon').value;
      const startDate = document.getElementById('tourn-start-date').value;
      const startTime = document.getElementById('tourn-start-time').value;
      const eventStart = startDate + (startTime ? 'T' + startTime : '');
      const weatherDiv = document.getElementById('weather-forecast');
      const weatherContent = document.getElementById('weather-content');

      if (!lat || !lon || !startDate || !weatherDiv || !weatherContent) {
        if (weatherDiv) weatherDiv.style.display = 'none';
        return;
      }

      // v1.8.78: quem tem a chave é o módulo do tempo. Sem ele carregado, não há previsão.
      if (typeof window._weatherFetch !== 'function') {
        weatherDiv.style.display = 'none';
        return;
      }

      if (window._weatherEventBeyondHorizon && window._weatherEventBeyondHorizon(eventStart)) {
        weatherDiv.style.display = 'block';
        weatherContent.innerHTML = window._weatherEventHtml(window._weatherEventForecast(null, eventStart), 'sm', '');
        return;
      }

      // v1.8.78: a busca saiu daqui e virou `window._weatherFetch` (js/views/weather.js) —
      // UMA chave, UM caminho de rede e cache de 30 min compartilhado com o widget do
      // detalhe do torneio. Sem isso seriam duas requisições pro mesmo local, e o
      // formulário dispara a cada tecla do campo de data (é debounced, mas ainda assim).
      (window._weatherFetch ? window._weatherFetch(lat, lon) : Promise.resolve(null))
        .then(data => {
          const forecast = window._weatherEventForecast(data, eventStart);
          weatherDiv.style.display = 'block';
          weatherContent.innerHTML = window._weatherEventHtml(forecast, 'sm', '');
        })
        .catch(() => {
          weatherDiv.style.display = 'none';
        });
    }, 500);
  };

  // _onLigaInactivityChange kept as alias — now handled by _selectLigaInact onclick
  window._onLigaInactivityChange = function () {
    var val = document.getElementById('liga-inactivity').value;
    var xContainer = document.getElementById('liga-inactivity-x-container');
    if (xContainer) xContainer.style.display = val === 'remove' ? 'block' : 'none';
  };

  // Wire up liga event listeners
  setTimeout(() => {
    const openEnrollEl = document.getElementById('liga-open-enrollment');
    if (openEnrollEl) openEnrollEl.addEventListener('change', window._updateRegDateVisibility);
  }, 100);

  window._updateAutoCloseVisibility = function () {
    const fmt = document.getElementById('select-formato');
    const maxEl = document.getElementById('tourn-max-participants');
    // v2.6.87: "Modelo de inscrição" (corrida/sorteio) só faz sentido com Máx.
    // Participantes definido — sem limite não há vagas pra disputar nem sortear.
    var _enrollSec = document.getElementById('enroll-model-section');
    if (_enrollSec && maxEl) {
      var _maxV = parseInt(maxEl.value, 10);
      var _hasMax = !isNaN(_maxV) && _maxV >= 2;
      _enrollSec.style.display = _hasMax ? '' : 'none';
      // Máx. Participantes É o nº de vagas a sortear (modo draw) — mantém em sincronia.
      var _slots = document.getElementById('tourn-target-slots');
      if (_slots && _hasMax) _slots.value = _maxV;
    }
    const container = document.getElementById('auto-close-container');
    if (!fmt || !maxEl || !container) return;
    // Modo Vagas-por-sorteio é incompatível com encerrar-ao-lotar (não há corrida).
    var _elm = (document.getElementById('enrollment-limit-mode') || {}).value || 'cap';
    if (_elm === 'draw') { container.style.display = 'none'; return; }
    const maxVal = parseInt(maxEl.value);
    container.style.display = maxVal >= 2 ? 'block' : 'none';
  };

  // --- Court count change: auto-generate placeholder names ---
  window._onCourtCountChange = function () {
    const count = parseInt(document.getElementById('tourn-court-count').value) || 1;
    const namesEl = document.getElementById('tourn-court-names');
    if (!namesEl) return;
    const placeholder = [];
    for (let i = 1; i <= count; i++) placeholder.push('Quadra ' + i);
    namesEl.placeholder = placeholder.join(', ');
    window._recalcDuration();
  };

  // --- Court names input: sync count from named courts ---
  window._onCourtNamesInput = function () {
    const namesEl = document.getElementById('tourn-court-names');
    const countEl = document.getElementById('tourn-court-count');
    const hintEl = document.getElementById('court-names-hint');
    if (!namesEl || !countEl) return;
    const names = namesEl.value.split(',').map(s => s.trim()).filter(s => s.length > 0);
    if (names.length > 0) {
      countEl.value = names.length;
      if (hintEl) hintEl.textContent = names.length + ' quadra' + (names.length > 1 ? 's' : '') + ' definida' + (names.length > 1 ? 's' : '') + ': ' + names.join(', ');
    } else {
      if (hintEl) hintEl.textContent = _t('create.courtHint');
    }
    window._recalcDuration();
  };

  // --- Duration estimation calculator ---
  // ── Estimativa de tempo da FASE, pela capacidade efetivamente configurada ──
  // Considera formato, modo de sorteio, categorias e os tempos que o organizador
  // informa (chamada + aquecimento + duração). O formato da partida (GSM) entra via
  // a duração média.
  //
  // ⛔ REGRESSÃO (29/set/2026): não exibir uma escada fictícia de 16/32/64/128 quando
  // há uma capacidade máxima. O organizador já decidiu o cenário de operação; a tela
  // deve mostrar UMA única linha para ele: participantes, unidades competitivas,
  // confrontos e ocupação das quadras dessa capacidade — nunca cenários acima/abaixo.
  // v2.6.68: núcleo da estimativa extraído — parametrizado por formato/modo/monarch/
  // grupos/N, pra ser reusado pela Fase 1 E por cada fase extra (mesma lógica).
  // slot/courts/categorias (K) são do TORNEIO (compartilhados); o resto vem da fase.
  // Sets esperados da fase INICIAL enquanto o torneio está no formulário: o formato
  // mora nos campos ocultos do bloco #gsm-section (`_gsmReadHidden`), que é a mesma
  // fonte que o jogo vai ler depois. Régua de sets: `_setsEsperadosDe` (sport-rules).
  function _setsDaFaseInicial() {
    var sc = (typeof window._gsmReadHidden === 'function') ? window._gsmReadHidden() : null;
    return window._setsEsperadosDe(sc && sc.setsToWin) || 1;
  }

  window._buildPhaseEstimate = function (o) {
    o = o || {};
    var call = o.call || 0, warm = o.warm || 0, dur = o.dur || 0;
    var courts = Math.max(o.courts || 1, 1);
    // v2.0.74: `dur` é o tempo POR SET (rótulo do form: "Duração Média do Set").
    // A partida vale × sets esperados do formato desta fase; chamada e aquecimento
    // acontecem UMA vez por partida. Régua de sets: sport-rules.js.
    var sets = o.sets > 0 ? o.sets : 1;
    var gameMinutes = Math.round(dur * sets);
    var slot = call + warm + gameMinutes; // minutos por slot de partida
    var fmt = o.fmt || 'elim_simples';
    var drawMode = o.drawMode || 'sorteio';
    var K = Math.max(o.K || 1, 1);
    var N = o.N || 0;
    var isReal = !!o.isReal;
    var totalParticipants = Math.max(0, o.totalParticipants || 0);
    var capacityIsMax = !!o.capacityIsMax;
    var teamSchedule = o.teamSchedule || null;
    var superEight = o.superEight === true;
    var superEightRounds = Math.max(1, Math.min(7, Math.floor(Number(o.superEightRounds) || 7)));
    var superEightCourts = Math.min(courts, 2);
    var setupFirstRoundOnly = o.setupScope === 'first_round' || o.superEightSetupScope === 'first_round';
    // Classificados/grupo agora vêm da transição de fases (mapping.rankTo), não de
    // um campo dedicado. Para a estimativa usamos 2 (Rei+Vice), o caso típico.
    var monarchCls = 2;
    var gruposN = Math.max(o.gruposCount || 4, 1);

    // Jogos por RODADA de UMA sub-chave (categoria). Rodadas são sequenciais —
    // dentro de uma rodada os jogos correm em paralelo até a capacidade de quadras.
    function elimRounds(n) {
      var arr = [], cur = n;
      while (cur > 1) { arr.push(Math.floor(cur / 2)); cur = Math.ceil(cur / 2); }
      return arr; // ex.: 103 → [51,26,13,6,3,2,1] (soma = n-1)
    }
    function roundsArrayFor(n) {
      if (n < 2) return [];
      if (superEight) return Array(superEightRounds).fill(2);
      if (drawMode === 'rei_rainha') {
        // Rei/Rainha coroa um campeão: grupos de 4 (3 sub-rodadas, 1 jogo/grupo
        // cada) → classificados avançam → ELIMINATÓRIA até a final. Conta TUDO.
        var groups = Math.max(Math.ceil(n / 4), 1);
        var cls = monarchCls; // classificados por grupo
        return [groups, groups, groups].concat(elimRounds(groups * cls));
      }
      if (fmt === 'liga') return [Math.floor(n / 2)]; // UMA rodada de pontos corridos
      if (fmt === 'grupos_mata') {
        var g = gruposN;   // nº de grupos
        var gs = Math.ceil(n / g);                    // tamanho do grupo
        var rnds = Math.max(gs - 1, 1);               // rodadas round-robin no grupo
        var perRound = Math.max(Math.floor(gs / 2) * g, 1);
        var arr = []; for (var i = 0; i < rnds; i++) arr.push(perRound);
        return arr;                                   // fase de grupos completa
      }
      return elimRounds(n);                           // elim_simples
    }
    function perCat(n) { return Math.max(Math.round(n / K), 1); }
    // Tempo de um conjunto de rodadas: em cada rodada global há K×jogos (as K
    // categorias dividem o campo mas COMPARTILHAM as quadras) → teto por quadras.
    function roundsTime(arr) {
      var mins = 0;
      for (var r = 0; r < arr.length; r++) {
        var roundSlot = setupFirstRoundOnly && r > 0 ? gameMinutes : slot;
        mins += Math.ceil((arr[r] * K) / Math.max(courts, 1)) * roundSlot;
      }
      return mins;
    }
    function totalMatches(n) {
      if (n < 2) return 0;
      if (superEight) return superEightRounds * 2;
      var pc = perCat(n);
      // Dupla Eliminatória: ~2(n-1)+1 jogos (upper + lower + grande final).
      if (drawMode !== 'rei_rainha' && fmt === 'elim_dupla') return ((pc - 1) * 2 + 1) * K;
      var arr = roundsArrayFor(pc), sum = 0;
      for (var i = 0; i < arr.length; i++) sum += arr[i];
      return sum * K;
    }
    function timeFor(n) {
      if (slot <= 0) return -1;
      if (n < 2) return 0;
      var pc = perCat(n);
      // Dupla Elim.: lower bracket roda em paralelo ao upper → ~1.9× a simples.
      if (drawMode !== 'rei_rainha' && fmt === 'elim_dupla') return Math.round(1.9 * roundsTime(elimRounds(pc)));
      return roundsTime(roundsArrayFor(pc));
    }
    function fmtMin(m) {
      if (m < 0) return '—';
      var h = Math.floor(m / 60), mm = Math.round(m % 60);
      if (h > 0 && mm > 0) return h + 'h' + (mm < 10 ? '0' : '') + mm;
      if (h > 0) return h + 'h';
      return mm + 'min';
    }
    // A grade parcial por times não é todos-contra-todos. Esta conta replica a regra
    // do motor de fases: grupo par usa exatamente `jogosPorTime` rodadas; para grupo
    // ímpar, grau ímpar é impossível e o motor preserva o RR completo. Folga não entra
    // em nenhuma dessas contas. [[regression_phase_estimate_uses_actual_team_schedule]]
    function scheduledMatchesInGroup(size, gamesPerTeam) {
      size = Math.max(0, Math.floor(size || 0));
      if (size < 2) return 0;
      var games = Math.min(size - 1, Math.max(1, Math.floor(gamesPerTeam || 1)));
      if (size % 2 === 0) return (size * games) / 2;
      if (games % 2 === 1) return (size * (size - 1)) / 2;
      return Math.floor(size / 2) * (games + 1);
    }
    function scheduledTeamMatches(units, gamesOverride) {
      if (!teamSchedule || !teamSchedule.enabled || units < 2) return null;
      var groupSize = Math.min(units, Math.max(2, Math.floor(teamSchedule.teamsPerGroup || 2)));
      var games = Math.max(1, Math.floor(gamesOverride || teamSchedule.gamesPerPair || teamSchedule.gamesPerTeam || 1));
      var fullGroups = Math.floor(units / groupSize), remainder = units % groupSize, matches = 0;
      for (var g = 0; g < fullGroups; g++) matches += scheduledMatchesInGroup(groupSize, games);
      if (remainder) matches += scheduledMatchesInGroup(remainder, games);
      return matches * (teamSchedule.turns === 2 ? 2 : 1);
    }
    function scheduledTeamMatchesByCategory() {
      if (!teamSchedule || !teamSchedule.enabled) return null;
      var categories = Array.isArray(teamSchedule.categories) ? teamSchedule.categories.filter(Boolean) : [];
      var teamCount = Math.max(0, Math.floor(Number(teamSchedule.teamCount) || 0));
      if (!categories.length || teamCount < 2) return null;
      var pairsByCategory = teamSchedule.pairsPerTeamByCategory && typeof teamSchedule.pairsPerTeamByCategory === 'object'
        ? teamSchedule.pairsPerTeamByCategory : {};
      var gamesByCategory = teamSchedule.gamesPerPairByCategory && typeof teamSchedule.gamesPerPairByCategory === 'object'
        ? teamSchedule.gamesPerPairByCategory : {};
      var byCategory = {};
      categories.forEach(function (category) {
        var pairs = Math.max(1, Math.floor(Number(pairsByCategory[category]) || 1));
        var games = Math.max(1, Math.floor(Number(gamesByCategory[category]) || teamSchedule.gamesPerPair || teamSchedule.gamesPerTeam || 1));
        var formation=teamSchedule.groupFormationByCategory?.[category];
        byCategory[category] = formation ? teamCount*pairs*games/2 : scheduledTeamMatches(teamCount * pairs, games) || 0;
      });
      return byCategory;
    }

    var fmtLabel = ({ elim_simples: 'Eliminatória', elim_dupla: 'Dupla Elim.', grupos_mata: 'Fase de Grupos', liga: 'Pontos Corridos' })[fmt] || fmt;
    var headLabel = superEight ? '🎾 Super 8' : (drawMode === 'rei_rainha') ? '👑 Rei/Rainha (grupos de 4)' : fmtLabel;
    var catLabel = K > 1 ? (' · ' + K + ' categorias') : '';
    var h = '';
    var displayedCourts = superEight ? superEightCourts : courts;
    h += '<div style="font-size:0.68rem;color:var(--text-muted);margin-bottom:6px;">' + headLabel + catLabel + ' · ' + displayedCourts + (displayedCourts > 1 ? ' quadras' : ' quadra') + ' · ' + (superEight ? gameMinutes : slot) + 'min/jogo' + (setupFirstRoundOnly ? ' + chamada/aquecimento na 1ª rodada' : '') + '</div>';
    if (N < 2) {
      h += '<div style="font-size:0.72rem;color:var(--text-muted);">Defina a capacidade máxima para estimar participantes, confrontos e tempo de quadra.</div>';
      return h;
    }
    var categoryMatches = scheduledTeamMatchesByCategory();
    var matchesPerCategory = scheduledTeamMatches(perCat(N));
    var matches = superEight ? superEightRounds * 2 : categoryMatches
      ? Object.keys(categoryMatches).reduce(function (sum, category) { return sum + categoryMatches[category]; }, 0)
      : (matchesPerCategory === null ? totalMatches(N) : matchesPerCategory * K);
    var operationalMinutes = slot <= 0 ? -1 : superEight
      ? superEightRounds * Math.ceil(2 / superEightCourts) * gameMinutes + (setupFirstRoundOnly ? call + warm : superEightRounds * Math.ceil(2 / superEightCourts) * (call + warm))
      : (categoryMatches || matchesPerCategory !== null)
        ? Math.ceil(matches / courts) * slot
        : timeFor(N);
    var unitsLabel = o.unitLbl || 'inscritos';
    var peopleLabel = totalParticipants > 0 ? totalParticipants + ' participante' + (totalParticipants === 1 ? '' : 's') : '';
    var perCategory = categoryMatches
      ? (' · ' + Object.keys(categoryMatches).map(function (category) { return category + ': ' + categoryMatches[category] + ' jogos'; }).join(' · '))
      : (K > 1 ? (' · ' + perCat(N) + ' ' + unitsLabel + '/categoria' + (matchesPerCategory === null ? '' : ' · ' + matchesPerCategory + ' confrontos/categoria')) : '');
    var scheduleLabel = teamSchedule && teamSchedule.enabled ? ' · jogos por dupla definidos por categoria' : '';
    var capacityLabel = capacityIsMax ? 'Capacidade máxima' : (isReal ? 'Inscritos atuais' : 'Capacidade planejada');
    h += '<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;background:rgba(59,130,246,0.18);border:1px solid rgba(59,130,246,0.4);border-radius:8px;flex-wrap:wrap;">';
    h += '<span style="font-size:0.78rem;font-weight:700;color:#60a5fa;">' + capacityLabel + ': ' + (peopleLabel ? peopleLabel + ' · ' : '') + N + ' ' + unitsLabel + perCategory + scheduleLabel + '</span>';
    h += '<span style="font-size:0.74rem;color:var(--text-muted);">' + (superEight ? superEightRounds + ' rodadas · ' + matches + ' jogos' : matches + ' confrontos') + '</span>';
    h += '<span style="font-size:0.85rem;font-weight:700;color:var(--text-bright);margin-left:auto;">' + fmtMin(operationalMinutes) + '</span>';
    h += '</div>';
    if (slot <= 0) h += '<div style="font-size:0.64rem;color:var(--sp-c-f59e0b,#f59e0b);margin-top:6px;">Preencha chamada/aquecimento/duração para calcular o tempo de operação.</div>';
    else h += '<div style="font-size:0.64rem;color:var(--text-muted);margin-top:6px;opacity:0.8;">' + (superEight
      ? superEightRounds + ' rodadas; chamada e aquecimento ' + (setupFirstRoundOnly ? 'só na primeira rodada' : 'em cada jogo') + '. Duração estimada: ' + fmtMin(operationalMinutes) + '; 2 jogos por rodada em ' + superEightCourts + (superEightCourts > 1 ? ' quadras' : ' quadra') + '.'
      : matches + ' confrontos' + (setupFirstRoundOnly ? '; chamada e aquecimento só na primeira rodada' : ' × ' + slot + 'min') + '. Duração estimada: ' + fmtMin(operationalMinutes) + '; ' + courts + (courts > 1 ? ' quadras' : ' quadra') + '.') + '</div>';
    return h;
  };

  // Fase 1: colhe os inputs (torneio + Fase 1) e injeta no #phase-estimate-ladder.
  window._renderPhaseEstimate = function () {
    var editorRoot = typeof window._createTournamentEditorRoot === 'function' ? window._createTournamentEditorRoot() : document;
    var read = function(id) { return typeof window._createTournamentEditorField === 'function' ? window._createTournamentEditorField(editorRoot,id) : document.getElementById(id); };
    var ladder = read('phase-estimate-ladder');
    if (!ladder) return;
    var cutMount = read('category-cut-review-mount');
    if (cutMount) cutMount.replaceChildren();
    var gv = function (id) { var e = read(id); return e ? e.value : ''; };
    var iv = function (id, d) { var v = parseInt(gv(id), 10); return isNaN(v) ? d : v; };
    var K = 1;
    try {
      var catData = (window._getCreateFormCategoryData ? window._getCreateFormCategoryData(editorRoot) : {}) || {};
      if (catData.combinedCategories && catData.combinedCategories.length) K = catData.combinedCategories.length;
    } catch (e) { K = 1; }
    // A estimativa usa UNIDADE COMPETITIVA — em duplas, EQUIPES, nunca pessoas soltas.
    // Quando há capacidade máxima, ela prevalece até em edição: o objetivo deste box é
    // planejar o evento cheio, não substituir sua lotação por inscritos parciais.
    var teamSize = Math.max(iv('tourn-team-size', 1), 1);
    var N = 0, isReal = false, totalParticipants = 0;
    var editId = gv('edit-tournament-id');
    if (editId && window.AppStore && Array.isArray(window.AppStore.tournaments)) {
      var t = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(editId); });
      if (t && Array.isArray(t.participants) && t.participants.length > 0) {
        N = t.participants.length; totalParticipants = N; isReal = true;
        try {
          if (typeof window._diagnoseAll === 'function') {
            var _di = window._diagnoseAll(t);
            if (_di && _di.effectiveTeams > 0) N = _di.effectiveTeams;
            if (_di && _di.teamSize > teamSize) teamSize = _di.teamSize;
          }
        } catch (e) {}
      }
    }
    var configuredMax = iv('tourn-max-participants', 0);
    if (configuredMax > 0) {
      totalParticipants = configuredMax;
      N = teamSize >= 2 ? Math.floor(configuredMax / teamSize) : configuredMax;
      isReal = false;
    } else if (!isReal) {
      var elm = gv('enrollment-limit-mode') || 'cap';
      if (elm === 'draw') N = iv('tourn-target-slots', 0);
      if (!N) N = iv('tourn-max-participants', 0);
      totalParticipants = N;
      if (teamSize >= 2 && N > 0) N = Math.floor(N / teamSize); // planejado é em PESSOAS
    }
    var f2cfg = null;
    try { f2cfg = (typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null; } catch (e) {}
    var setupScopeWrap = document.getElementById('setup-scope-wrap');
    if (setupScopeWrap) setupScopeWrap.style.display = '';
    if(f2cfg && typeof window._f2ProjectCurrentPhases==='function' && window.ScoreplacePhaseGridPlan) {
      var capacities;
      var custom=read('tourn-custom-category-capacity');
      var names=catData?.combinedCategories?.length?catData.combinedCategories:[''];
      if(configuredMax>0) {
        var overrides={};
        try {overrides=custom?.checked?JSON.parse(gv('tourn-max-by-category') || '{}'):{};}catch(_){}
        capacities=Object.fromEntries(names.map(category=>[category,Object.hasOwn(overrides,category)?Number(overrides[category]):
          names.length===1?configuredMax:iv('tourn-max-per-category',0)]));
        // The visible capacity controls are authoritative during editing.
        editorRoot.querySelectorAll('#category-capacity-grid input[data-category], [data-slider-capacity] input[data-category]').forEach(function(input){
          if(custom?.checked) capacities[decodeURIComponent(input.dataset.category)]=Number(input.value);
        });
      }
      try {
        var projection=window._f2ProjectCurrentPhases(capacities);
        var groups=0,elimination=0;
        projection.jobs.forEach(function(job){if(projection.phases[job.phaseIndex].kind==='classification') groups+=job.games;else elimination+=job.games;});
        var labels=window._f2GroupFormatLabels?window._f2GroupFormatLabels():['Fase de grupos'];
        var box=document.createElement('div');
        var head=document.createElement('div');head.style.cssText='font-size:.8rem;margin-bottom:6px';
        head.textContent=labels.join(' · ')+' · '+projection.people+' participantes · '+iv('tourn-court-count',1)+' quadras';
        var summary=document.createElement('div');summary.style.cssText='font-size:.85rem;font-weight:700';
        summary.textContent=(projection.jobs.some(job=>job.optional)?'Até ':'')+(groups+elimination)+' jogos · '+groups+' na fase de grupos · '+elimination+' na eliminatória';
        box.append(head,summary);
        var model=window.ScoreplacePhaseGridPlan, estimateTournament=Object.assign({},projection.tournament,{phases:projection.phases});
        var work=projection.jobs.reduce((sum,job)=>sum+model.v2Duration(job,estimateTournament),0);
        var timeLabel='Tempo mínimo em quadra: '+window._gruposFmtMin(Math.ceil(work/estimateTournament.courtCount));
        var schedule=(typeof window._readEstimatedGameHours==='function'?window._readEstimatedGameHours():null) || window._estimatedGameHoursState?.saved;
        if(schedule?.mode==='organizer' && schedule.days?.length) {
          var activePlan=window._phaseCallOrderState?.plan || schedule.interleavedPlan;
          estimateTournament.scheduleWindow=Object.assign({},schedule,activePlan?{interleavedPlan:activePlan}:{});
          var arranged;
          if(activePlan?.schema===2) {
            try {model.assertPlan(estimateTournament,activePlan,schedule.days,window);arranged={tiles:model.expand(activePlan,estimateTournament)};}
            catch(error) {arranged=activePlan.schedulePolicyVersion!==1 ?
              {error:'A grade histórica precisa de revisão: '+error.message} :
              model.suggestProjected(estimateTournament,schedule.days,window,projection);}
          }else arranged=model.suggestProjected(estimateTournament,schedule.days,window,projection);
          if(arranged.error) timeLabel=arranged.error;
          else {
            var elapsed=schedule.days.reduce(function(sum,day){
              var tiles=arranged.tiles.filter(tile=>tile.day===day.day);
              return sum+(tiles.length?Math.max(...tiles.map(tile=>model.minutes(tile.startTime)+tile.duration))-
                Math.min(...tiles.map(tile=>model.minutes(tile.startTime))):0);
            },0);
            timeLabel='Duração estimada de operação: '+window._gruposFmtMin(elapsed);
          }
        }
        var duration=document.createElement('div');duration.style.fontSize='.8rem';duration.textContent=timeLabel;box.appendChild(duration);
        var cutReview=window._f2CategoryCutReview?.(estimateTournament,projection);
        if (cutReview && cutMount) cutMount.replaceChildren(cutReview);
        ladder.replaceChildren(box);
      }catch(error){ladder.textContent=error.message || 'Confira a configuração dos grupos e classificados.';}
      return;
    }
    var tc = f2cfg && f2cfg.teamCompetition;
    var effectiveTurnos = f2cfg && window.FORMAT2 && typeof window.FORMAT2.resolveTurnos === 'function'
      ? window.FORMAT2.resolveTurnos(f2cfg) : null;
    /* REGRESSÃO — Neon, 29/set/2026: `schedule.enabled` é detalhe de normalização
     * legado; a competição por times já habilitada COM a grade é a fonte de verdade.
     * Exigir os dois fazia a estimativa cair na eliminatória (7 jogos/categoria) e
     * ignorar 8 times × 4 jogos = 16 confrontos/categoria. A conta deve consumir os
     * mesmos três valores que o sorteio: times, grade e ida/volta.
     * [[regression_estimate_reads_team_schedule_without_redundant_enabled_flag]] */
    var teamSchedule = f2cfg && f2cfg.classifAtiva && tc && tc.enabled && tc.schedule ? {
      enabled: true,
      teamsPerGroup: tc.schedule.teamsPerGroup,
      groupFormationByCategory:tc.schedule.groupFormationByCategory,
      gamesPerPair: tc.schedule.gamesPerPair || tc.schedule.gamesPerTeam,
      gamesPerTeam: tc.schedule.gamesPerPair || tc.schedule.gamesPerTeam,
      pairsPerTeamByCategory: tc.schedule.pairsPerTeamByCategory || {},
      gamesPerPairByCategory: tc.schedule.gamesPerPairByCategory || {},
      categories: (window._getCreateFormCategoryData ? ((window._getCreateFormCategoryData(editorRoot) || {}).combinedCategories || []) : []),
      teamCount: tc.teamCount,
      turns: effectiveTurnos && effectiveTurnos.ligaTurnos === 2 ? 2 : 1,
      unitLabel: teamSize >= 2 ? 'dupla' : 'time'
    } : null;
    ladder.innerHTML = window._buildPhaseEstimate({
      call: iv('tourn-call-time', 0), warm: iv('tourn-warmup-time', 0), dur: iv('tourn-game-duration', 0),
      // sets esperados do formato da fase INICIAL (campos ocultos do form = a fonte
      // única que o jogo vai usar). Sem isso a escada trata melhor de 3 como 1 set.
      sets: _setsDaFaseInicial(),
      courts: iv('tourn-court-count', 1), fmt: gv('select-formato') || 'elim_simples', drawMode: gv('draw-mode') || 'sorteio',
      K: K, N: N, isReal: isReal, totalParticipants: totalParticipants,
      capacityIsMax: configuredMax > 0 && !isReal, teamSchedule: teamSchedule,
      // A unidade que entra em quadra continua sendo a dupla, mesmo quando ela
      // representa um time na classificação agregada. [[regression_estimate_names_playing_unit]]
      unitLbl: f2cfg && f2cfg.parceria === 'super_eight' ? 'jogadores' : (teamSize >= 2 ? 'duplas' : 'inscritos'),
      superEight: !!(f2cfg && f2cfg.parceria === 'super_eight'),
      superEightRounds: f2cfg && f2cfg.rodadas && f2cfg.rodadas.n,
      setupScope: (document.getElementById('setup-first-round-only') || {}).checked !== false ? 'first_round' : 'every_game',
      gruposCount: iv('grupos-count', 4)
    });
  };


  // v3.0.x: divisão da Fase de Grupos por SLIDER. Esquerda = mais grupos menores,
  // direita = menos grupos maiores. Sugerido a partir do nº de inscritos (real ao
  // editar, ou planejado: máx/vagas). Toggle "apenas grupos de mesmo tamanho" força
  // grupos iguais excluindo o resto (lista de espera). O nº de classificados NÃO fica
  // mais aqui — vai pra transição entre fases (respeitando potência de 2).
  window._gruposFmtMin = function (m) { var h = Math.floor(m / 60), mm = Math.round(m % 60); if (h > 0 && mm > 0) return h + 'h' + (mm < 10 ? '0' : '') + mm; if (h > 0) return h + 'h'; return mm + 'min'; };
  window._gruposEstLine = function (c) {
    var gi = function (id, d) { var e = document.getElementById(id); var v = e ? parseInt(e.value, 10) : NaN; return isNaN(v) ? d : v; };
    // v2.0.74: `tourn-game-duration` é o tempo POR SET — a partida multiplica pelos
    // sets do formato da fase (fonte única: sport-rules.js). Aqui é a fase INICIAL,
    // cujo formato mora nos campos ocultos do form (`_gsmReadHidden`).
    var _scIni = (typeof window._gsmReadHidden === 'function') ? window._gsmReadHidden() : null;
    var _setsIni = window._setsEsperadosDe(_scIni && _scIni.setsToWin) || 1;
    var slot = gi('tourn-call-time', 5) + gi('tourn-warmup-time', 5)
      + Math.round(gi('tourn-game-duration', 25) * _setsIni);
    var courts = Math.max(gi('tourn-court-count', 1), 1);
    var teamSize = gi('tourn-team-size', 1);
    var comb = function (n) { return n * (n - 1) / 2; }; // round-robin: jogos = C(n,2)
    var large = c.large || 0; // grupos com 1 a mais (maxS); resto tem minS
    var games = large > 0 ? (large * comb(c.maxS) + (c.g - large) * comb(c.minS)) : (c.g * comb(c.minS));
    var p = c.maxS, rounds = Math.max(p - 1, 1), perRound = Math.max(Math.floor(p / 2) * c.g, 1);
    var mins = rounds * Math.ceil(perRound / courts) * slot;
    var parts = ['<strong style="color:var(--text-main);">' + games + ' jogos</strong>', '~' + window._gruposFmtMin(mins)];
    // Rei/Rainha só faz sentido com inscrição individual (grupos de 4 que rodam
    // parceiros). Em duplas/equipes o sorteio já forma os pares — sem Rei/Rainha.
    if (teamSize < 2 && c.minS <= 4 && c.maxS >= 4) parts.push('👑 pode ser Rei/Rainha');
    if (c.excl > 0) parts.push('<span style="color:var(--sp-c-f59e0b,#f59e0b);">' + c.excl + ' suplente' + (c.excl > 1 ? 's' : '') + '</span>');
    return parts.join(' · ');
  };
  window._gruposComputeCands = function () {
    var gv = function (id) { var e = document.getElementById(id); return e ? e.value : ''; };
    var iv = function (id, d) { var v = parseInt(gv(id), 10); return isNaN(v) ? d : v; };
    var N = 0;
    var ed = gv('edit-tournament-id');
    if (ed && window.AppStore && Array.isArray(window.AppStore.tournaments)) {
      var t = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(ed); });
      if (t && Array.isArray(t.participants) && t.participants.length > 1) N = t.participants.length;
    }
    if (!N) { var elm = gv('enrollment-limit-mode') || 'cap'; if (elm === 'draw') N = iv('tourn-target-slots', 0); if (!N) N = iv('tourn-max-participants', 0); }
    var teamSize = iv('tourn-team-size', 1);
    var units = (teamSize >= 2) ? Math.floor(N / 2) : N; // duplas → nº de times
    var unitLbl = (teamSize >= 2) ? 'duplas' : 'jogadores';
    var equalOnly = !!(document.getElementById('grupos-equal-only') || {}).checked;
    var out = { units: units, unitLbl: unitLbl, equalOnly: equalOnly, cands: [] };
    if (!units || units < 4) return out;
    // g de muitos→poucos (esquerda→direita); tamanho-base 3 a 6 por grupo.
    for (var g = Math.floor(units / 3); g >= 2; g--) {
      var base = Math.floor(units / g), rem = units % g;
      if (base < 3 || base > 6) continue;
      if (equalOnly) out.cands.push({ g: g, minS: base, maxS: base, excl: rem, large: 0 });
      else out.cands.push({ g: g, minS: base, maxS: (rem > 0 ? base + 1 : base), excl: 0, large: rem });
    }
    return out;
  };
  // v3.0.x: texto sob o toggle "grupos de mesmo tamanho". Só aparece com o toggle
  // LIGADO; e quando "Novos Confrontos" (inscrição aberta + expand) também está
  // ligado, mostra o aviso de que esta opção PREVALECE sobre os grupos iguais.
  window._updateGruposEqualHelper = function () {
    var helper = document.getElementById('grupos-equal-helper'); if (!helper) return;
    var isGrupos = ((document.getElementById('select-formato') || {}).value === 'grupos_mata');
    var eqOnly = !!(document.getElementById('grupos-equal-only') || {}).checked;
    if (!isGrupos || !eqOnly) { helper.innerHTML = ''; helper.style.display = 'none'; return; }
    var lateVal = (document.getElementById('late-enrollment') || {}).value || 'closed';
    helper.style.display = 'block';
    if (lateVal === 'expand') {
      helper.innerHTML = '<span style="color:var(--sp-c-f59e0b,#f59e0b);font-weight:600;">' + _t('create.lateEnrollGruposOverride') + '</span>';
    } else {
      helper.innerHTML = 'Ninguém é desativado — todos entram no sorteio. Os que sobram pra igualar os grupos ficam como <strong>suplentes</strong> (lista de espera) e entram por substituição.';
    }
  };
  window._renderGruposSuggestions = function () {
    if (window._updateGruposEqualHelper) window._updateGruposEqualHelper();
    var box = document.getElementById('grupos-suggestions'); if (!box) return;
    var info = window._gruposComputeCands();
    window._gruposCands = info.cands;
    if (!info.units || info.units < 4) {
      box.innerHTML = '<div style="font-size:0.74rem;color:var(--text-muted);">Defina o <strong>Máx. Participantes</strong> (ou aguarde inscritos) pra dividir os grupos.</div>';
      return;
    }
    if (!info.cands.length) {
      box.innerHTML = '<div style="font-size:0.74rem;color:var(--text-muted);">' + info.units + ' ' + info.unitLbl + ' — sem divisão em grupos de 3 a 6. Ajuste o nº de inscritos.</div>';
      return;
    }
    var gc = document.getElementById('grupos-count');
    var curG = gc ? parseInt(gc.value, 10) : NaN;
    var exact = -1;
    info.cands.forEach(function (c, i) { if (c.g === curG) exact = i; });
    var idx = exact >= 0 ? exact : Math.floor(info.cands.length / 2);
    var c = info.cands[idx];
    if (gc) gc.value = c.g;
    var sizeLbl = (c.minS === c.maxS) ? String(c.minS) : (c.minS + '–' + c.maxS);
    var h = '';
    h += '<div style="font-size:0.7rem;color:var(--text-muted);margin-bottom:8px;">' + info.units + ' ' + info.unitLbl + ' — arraste pra dividir <span style="opacity:0.8;">(← mais grupos menores · menos grupos maiores →)</span>:</div>';
    h += '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">';
    h += '<div style="text-align:center;min-width:64px;"><div id="grupos-lbl-g" style="font-size:1.6rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);line-height:1;">' + c.g + '</div><div style="font-size:0.68rem;color:var(--text-muted);margin-top:2px;">grupos</div></div>';
    h += '<div style="text-align:center;min-width:64px;"><div id="grupos-lbl-p" style="font-size:1.6rem;font-weight:800;color:var(--sp-c-fbbf24,#fbbf24);line-height:1;">' + sizeLbl + '</div><div style="font-size:0.68rem;color:var(--text-muted);margin-top:2px;">por grupo</div></div>';
    h += '</div>';
    h += '<input type="range" id="grupos-slider" min="0" max="' + (info.cands.length - 1) + '" step="1" value="' + idx + '" oninput="window._onGruposSlider(this.value)" style="width:100%;accent-color:#f59e0b;margin:2px 0;">';
    h += '<div id="grupos-lbl-est" style="font-size:0.72rem;color:var(--text-muted);margin-top:4px;text-align:center;">' + window._gruposEstLine(c) + '</div>';
    box.innerHTML = h;
  };
  window._onGruposSlider = function (val) {
    var c = (window._gruposCands || [])[parseInt(val, 10)]; if (!c) return;
    var gc = document.getElementById('grupos-count'); if (gc) gc.value = c.g;
    var lg = document.getElementById('grupos-lbl-g'); if (lg) lg.textContent = c.g;
    var lp = document.getElementById('grupos-lbl-p'); if (lp) lp.textContent = (c.minS === c.maxS) ? String(c.minS) : (c.minS + '–' + c.maxS);
    var le = document.getElementById('grupos-lbl-est'); if (le) le.innerHTML = window._gruposEstLine(c);
    if (window._renderPhaseEstimate) { try { window._renderPhaseEstimate(); } catch (e) {} }
  };
  /* ── ⏱️ 2.1.98 — O SLIDER DA DIVISÃO DAS RODADAS ───────────────────────────────
   * A lógica toda mora em `js/views/round-bounds-core.js`; aqui só se liga o controle
   * aos campos que já existem no formulário. Regras que valem a pena estarem escritas:
   *   · PADRÃO É DIA IGUAL (ordem do dono). Enquanto o organizador não arrastar nada, o
   *     campo escondido fica VAZIO e o app usa a fatia igual de sempre — o slider não
   *     grava um arranjo "igual", porque isso congelaria a divisão e ela deixaria de
   *     acompanhar uma mudança de data depois.
   *   · Ele só aparece quando faz sentido: início, fim e 2+ rodadas.
   *   · Nº de rodadas: `#f2-sched-n` quando o formulário tem esse campo; senão, o que o
   *     torneio em edição realmente tem na fase atual (a chave já sorteada manda). */
  function _rbNumeroDeRodadas() {
    // Ao editar, o torneio e a fase selecionada são a fonte da verdade. O configurador
    // format2 pode manter o campo #f2-sched-n da PRÓXIMA fase aberto (por exemplo,
    // 6 rodadas eliminatórias enquanto a classificatória de 1 rodada está sendo
    // exibida); priorizá-lo fazia a régua desenhar seis partes na fase errada.
    try {
      var t = window._editingTournament || (window.AppStore && window.AppStore._editing) || null;
      if (t) {
        // Este bloco vive dentro da fase INICIAL; `currentPhaseIndex` é o estado
        // de execução do torneio e pode já apontar para a eliminatória. Nunca o use
        // para desenhar controles da classificatória.
        var fi = 0;
        if (typeof window._rodadasVisiveisDaFase === 'function') {
          var reais = window._rodadasVisiveisDaFase(t, fi);
          if (reais >= 1) return reais;
        }
        var f = (t.phases && t.phases[fi]) || {};
        var declaradas = parseInt(f.rounds, 10);
        if (declaradas >= 1) return declaradas;
      }
    } catch (e) {}
    // No torneio novo ainda não existe fase materializada: aí o configurador é a
    // intenção legítima e a única fonte disponível.
    var el = document.getElementById('f2-sched-n');
    var n = el ? parseInt(el.value, 10) : NaN;
    if (n >= 1) return n;
    return 1;
  }
  function _rbCampoMs(idData, idHora, horaPadrao) {
    var d = (document.getElementById(idData) || {}).value || '';
    if (!d) return NaN;
    var h = (document.getElementById(idHora) || {}).value || horaPadrao;
    return window._rbMs ? window._rbMs(d + 'T' + h) : NaN;
  }
  function _rbValorAtual() {
    var el = document.getElementById('round-bounds');
    if (!el || !el.value) return [];
    try { return (JSON.parse(el.value) || []).map(window._rbMs).filter(function (x) { return !isNaN(x); }); }
    catch (e) { return []; }
  }
  function _rbDoFormulario() {
    if (window._estimatedGameHoursState && window._estimatedGameHoursState.mode === 'organizer') return [];
    // Desligar a opção remove os prazos intermediários no próximo save. Não deixamos um
    // arrasto antigo continuar operando invisivelmente depois que o organizador a desativou.
    if (!((document.getElementById('round-bounds-enabled') || {}).checked)) return [];
    var el = document.getElementById('round-bounds');
    if (!el || !el.value) return [];
    try { var v = JSON.parse(el.value); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  window._rbDoFormulario = _rbDoFormulario;
  window._rbFormReset = function () {
    var el = document.getElementById('round-bounds');
    if (el) el.value = '';
    window._rbFormRefresh(true);
  };
  window._rbFormRefresh = function (forcarRepintura) {
    try {
      var organizerSchedules = !!(window._estimatedGameHoursState && window._estimatedGameHoursState.mode === 'organizer');
      var row = document.getElementById('round-bounds-toggle-row');
      if (row) row.style.display = organizerSchedules ? 'none' : 'flex';
      var box = document.getElementById('round-bounds-box');
      var mount = document.getElementById('round-bounds-mount');
      if (organizerSchedules) { if (box) box.style.display = 'none'; return; }
      if (!box || !mount || typeof window._rbMount !== 'function') return;
      var ini = _rbCampoMs('tourn-start-date', 'tourn-start-time', '19:00');
      var fim = _rbCampoMs('tourn-end-date', 'tourn-end-time', '23:59');
      var n = _rbNumeroDeRodadas();
      var enabled = !!((document.getElementById('round-bounds-enabled') || {}).checked);
      if (!enabled || isNaN(ini) || isNaN(fim) || fim <= ini || n < 2) { box.style.display = 'none'; return; }
      box.style.display = '';
      if (!mount._rbOn) {
        window._rbMount(mount, {
          startMs: function () { return _rbCampoMs('tourn-start-date', 'tourn-start-time', '19:00'); },
          endMs: function () { return _rbCampoMs('tourn-end-date', 'tourn-end-time', '23:59'); },
          rodadas: _rbNumeroDeRodadas,
          valor: _rbValorAtual,
          onChange: function (v) {
            var el = document.getElementById('round-bounds');
            if (el) el.value = JSON.stringify((v || []).map(window._rbIso));
          }
        });
      } else if (forcarRepintura !== false && mount._rbPinta) {
        mount._rbPinta();
      }
    } catch (e) {}
  };

  window._recalcDuration = function () {
    // A edição de tempo invalida apenas a prévia de horários da ficha aberta.
    // Outras chamadas desta função (inscrições, fases e hidratação) não apagam tiles.
    var _gridTimingIds=['tourn-start-date','tourn-start-time','tourn-end-date','tourn-end-time',
      'tourn-game-duration','tourn-call-time','tourn-warmup-time','setup-first-round-only','tourn-court-count'];
    var _gridTimingKey=(document.getElementById('edit-tournament-id') || {}).value || 'new';
    var _gridTimingSignature=JSON.stringify(_gridTimingIds.map(function(id){
      var el=document.getElementById(id);return el ? (el.type==='checkbox' ? !!el.checked : el.value) : null;
    }));
    var _priorGridTiming=window._categoryGridTimingSignature;
    if(_priorGridTiming && _priorGridTiming.key===_gridTimingKey && _priorGridTiming.value!==_gridTimingSignature)
      window._categoryGridInvalidateTiles?.();
    window._categoryGridTimingSignature={key:_gridTimingKey,value:_gridTimingSignature};
    window._phaseGridRefreshDraft?.();
    if (window._renderGruposSuggestions) { try { window._renderGruposSuggestions(); } catch (e) {} }
    if (window._renderPhaseEstimate) { try { window._renderPhaseEstimate(); } catch (e) {} }
    /* mudou data ou hora da fase → a régua muda de tamanho; o arranjo do organizador é
     * mantido e apenas RE-VALIDADO na leitura (se sair da janela, o core devolve null e
     * a divisão volta a ser igual, sem estado inválido no meio). */
    try { window._rbFormRefresh(); } catch (e) {}
    if(document.querySelector('#estimated-games-window-days .category-grid')){
      clearTimeout(window._categoryGridPreviewTimer);
      window._categoryGridPreviewTimer=setTimeout(function(){
        var currentId=(document.getElementById('edit-tournament-id') || {}).value || 'new';
        if(currentId===_gridTimingKey && document.querySelector('#estimated-games-window-days .category-grid'))
          window._renderEstimatedGameHours?.();
      },150);
    }
    // v2.6.37: a escada de estimativa (_renderPhaseEstimate) é a ÚNICA estimativa.
    // O box de diagnóstico legado (capacidade/sugestões/"max feasible") mostrava
    // números absurdos derivados da janela de datas — desativado de vez.
    var _legBox = document.getElementById('duration-estimate-box');
    if (_legBox) _legBox.style.display = 'none';
    var _legInline = document.getElementById('duration-estimate-inline');
    if (_legInline) _legInline.textContent = '';
    return;
    const box = document.getElementById('duration-estimate-box');
    if (!box) return;

    const callTime = parseInt(document.getElementById('tourn-call-time').value) || 0;
    const warmup = parseInt(document.getElementById('tourn-warmup-time').value) || 0;
    const gameDur = parseInt(document.getElementById('tourn-game-duration').value) || 0;
    const courts = parseInt(document.getElementById('tourn-court-count').value) || 1;
    // No modo Vagas-por-sorteio o número de participantes vem de targetSlots
    // (em unidade de entidade). Converte pra pessoas via teamSize p/ o cálculo.
    const _elmDur = (document.getElementById('enrollment-limit-mode') || {}).value || 'cap';
    let maxParts = parseInt(document.getElementById('tourn-max-participants').value) || 0;
    if (_elmDur === 'draw') {
      const _slots = parseInt((document.getElementById('tourn-target-slots') || {}).value) || 0;
      const _tsDur = parseInt((document.getElementById('tourn-team-size') || {}).value) || 1;
      maxParts = _slots * _tsDur;
    }
    const fmt = document.getElementById('select-formato').value;
    const startDateStr = document.getElementById('tourn-start-date').value || '';
    const startTimeStr = document.getElementById('tourn-start-time').value || '';
    const endDateStr = document.getElementById('tourn-end-date').value || '';
    const endTimeStr = document.getElementById('tourn-end-time').value || '';
    const startStr = startTimeStr ? startDateStr + 'T' + startTimeStr : startDateStr;
    const endStr = endTimeStr ? endDateStr + 'T' + endTimeStr : endDateStr;

    const slotTime = callTime + warmup + gameDur; // total minutes per match slot

    // Helper to mirror the main duration text into the compact header badge.
    const _setInlineBadge = (html) => {
      const inline = document.getElementById('duration-estimate-inline');
      if (inline) inline.innerHTML = html || '—';
    };

    if (slotTime <= 0) { box.style.display = 'none'; _setInlineBadge('—'); return; }

    const n = maxParts || 0;

    // Helper: calculate match count for a given format key + participant count
    const _calcMatchesFor = (fmtKey, pCount) => {
      if (pCount < 2) return 0;
      if (fmtKey === 'elim_simples') return pCount - 1;
      if (fmtKey === 'elim_dupla') return (pCount - 1) * 2 + 1;
      if (fmtKey === 'liga') return pCount * (pCount - 1) / 2;
      if (fmtKey === 'grupos_mata') {
        const groups = parseInt(document.getElementById('grupos-count').value) || 4;
        const classified = parseInt(document.getElementById('grupos-classified').value) || 2;
        const pg = Math.ceil(pCount / groups);
        const gm = groups * (pg * (pg - 1) / 2);
        const km = groups * classified > 0 ? groups * classified - 1 : 0;
        return gm + km;
      }
      return 0;
    };
    const _calcMatches = (pCount) => _calcMatchesFor(fmt, pCount);

    // Helper: for elimination, calc play-in matches needed to reach power of 2
    const _isPow2 = (v) => v > 0 && (v & (v - 1)) === 0;
    const _nextPow2 = (v) => { let p = 1; while (p < v) p *= 2; return p; };
    const _prevPow2 = (v) => { let p = 1; while (p * 2 <= v) p *= 2; return p; };

    const _elimDetail = (pCount) => {
      // Returns { totalMatches, playInMatches, mainMatches, playInParticipants, nextP2 }
      if (pCount < 2) return { totalMatches: 0, playInMatches: 0, mainMatches: 0, playInParticipants: 0, nextP2: 0 };
      if (_isPow2(pCount)) return { totalMatches: pCount - 1, playInMatches: 0, mainMatches: pCount - 1, playInParticipants: 0, nextP2: pCount };
      const next = _nextPow2(pCount);
      const playInNeeded = pCount - next / 2; // how many play-in matches to reduce to next/2
      // Actually: with N participants, next power = nextPow2(N). Excess = N - next/2.
      // PlayIn matches = excess (those excess players play to reduce field to next/2)
      // But that means 2*excess players participate in play-in, and excess winners join the rest
      // Wait — standard approach: excess = N - prevPow2(N). PlayIn = excess matches. 2*excess players play, excess advance.
      const prev = _prevPow2(pCount);
      const excess = pCount - prev; // number of play-in matches
      return {
        totalMatches: pCount - 1, // always N-1 for single elim
        playInMatches: excess,
        mainMatches: prev - 1,
        playInParticipants: excess * 2,
        nextP2: prev
      };
    };

    // Helper: calc time for a participant count considering play-in rounds
    const _calcTimeFor = (fmtKey, pCount) => {
      const matches = _calcMatchesFor(fmtKey, pCount);
      const rnds = Math.ceil(matches / courts);
      return rnds * slotTime;
    };

    // Helper: for elimination, calc time considering play-in as extra round(s)
    const _calcElimTimeDetailed = (pCount) => {
      const detail = _elimDetail(pCount);
      if (detail.playInMatches === 0) {
        const rnds = Math.ceil(detail.mainMatches / courts);
        return { total: rnds * slotTime, playInRounds: 0, mainRounds: rnds };
      }
      const playInRnds = Math.ceil(detail.playInMatches / courts);
      const mainRnds = Math.ceil(detail.mainMatches / courts);
      return { total: (playInRnds + mainRnds) * slotTime, playInRounds: playInRnds, mainRounds: mainRnds };
    };

    // Calculate available time
    let availableMin = 0;
    let hasTimeWindow = false;
    if (startStr && endStr) {
      const startDt = new Date(startStr);
      const endDt = new Date(endStr);
      availableMin = (endDt - startDt) / 60000;
      if (availableMin > 0) hasTimeWindow = true;
    }

    const warnEl = document.getElementById('duration-warning');
    const capEl = document.getElementById('capacity-warning');
    const sugEl = document.getElementById('suggestions-panel');
    warnEl.style.display = 'none';
    capEl.style.display = 'none';
    sugEl.style.display = 'none';
    sugEl.innerHTML = '';

    // Helper: format minutes to Xh Ymin
    const _fmtMin = (m) => {
      const h = Math.floor(m / 60); const mm = Math.round(m % 60);
      if (h > 0 && mm > 0) return h + 'h ' + mm + 'min';
      if (h > 0) return h + 'h';
      return mm + 'min';
    };

    // Helper: powers of 2 up to val (>= 4)
    const _nearPow2 = (val) => {
      const results = [];
      let p = 4;
      while (p <= 1024) {
        if (p <= val) results.push(p);
        p *= 2;
      }
      return results.slice(-3);
    };

    // Helper: calc max feasible for a given format key
    const _calcMaxForFmt = (fmtKey, totalSlots) => {
      if (totalSlots <= 0) return 0;
      if (fmtKey === 'elim_simples') return totalSlots + 1;
      if (fmtKey === 'elim_dupla') return Math.floor((totalSlots + 1) / 2);
      if (fmtKey === 'liga') return Math.floor((1 + Math.sqrt(1 + 8 * totalSlots)) / 2);
      if (fmtKey === 'grupos_mata') {
        const groups = parseInt(document.getElementById('grupos-count').value) || 4;
        const classified = parseInt(document.getElementById('grupos-classified').value) || 2;
        for (let test = totalSlots + 1; test >= 2; test--) {
          const pg = Math.ceil(test / groups);
          const gm = groups * (pg * (pg - 1) / 2);
          const km = groups * classified - 1;
          if (gm + km <= totalSlots) return test;
        }
        return 2;
      }
      return 0;
    };
    const _calcMaxFeasible = (totalSlots) => _calcMaxForFmt(fmt, totalSlots);

    // Helper: describe a participant option with match count + p2 info
    const _descOption = (fmtKey, pCount) => {
      const matches = _calcMatchesFor(fmtKey, pCount);
      const time = _calcTimeFor(fmtKey, pCount);
      let desc = '<strong>' + pCount + '</strong> inscritos → <strong>' + matches + ' jogos</strong> (~' + _fmtMin(time) + ')';
      if ((fmtKey === 'elim_simples' || fmtKey === 'elim_dupla') && !_isPow2(pCount) && pCount > 2) {
        const det = _elimDetail(pCount);
        desc += ' <span style="opacity:0.7;">[' + det.playInMatches + ' classificatória' + (det.playInMatches > 1 ? 's' : '') + ' + ' + det.mainMatches + ' chave principal]</span>';
      }
      return desc;
    };

    // Helper: for elimination, build power-of-2 options table within a slot budget
    const _buildP2Table = (maxSlots) => {
      const isElim = fmt === 'elim_simples' || fmt === 'elim_dupla';
      if (!isElim) return '';
      const pows = _nearPow2(_calcMaxFeasible(maxSlots));
      if (pows.length === 0) return '';
      let rows = pows.map(p => {
        const m = _calcMatchesFor(fmt, p);
        const t = _calcTimeFor(fmt, p);
        return '<div style="display:flex; justify-content:space-between; padding:2px 0; border-bottom:1px solid var(--sp-b-255-255-255-004,rgba(255,255,255,0.04));">' +
          '<span><strong>' + p + '</strong> ' + _t('create.enrollees') + '</span>' +
          '<span style="opacity:0.7;">' + _t('create.matchesTime', { matches: m, time: _fmtMin(t) }) + '</span></div>';
      }).join('');
      return '<div style="margin-top:4px; font-size:0.75rem;">' +
        '<div style="opacity:0.6; margin-bottom:2px;">' + _t('create.pow2TableHeader') + '</div>' + rows + '</div>';
    };

    // Helper: for non-p2, describe fastest resolution
    const _p2Resolution = (pCount) => {
      const isElim = fmt === 'elim_simples' || fmt === 'elim_dupla';
      if (!isElim || _isPow2(pCount) || pCount < 3) return '';
      const prev = _prevPow2(pCount);
      const next = _nextPow2(pCount);
      const excess = pCount - prev;
      const byes = next - pCount;

      // Option A: play-in to reduce to prev (excess matches)
      const playInTime = Math.ceil(excess / courts) * slotTime;
      // Option B: add BYEs to reach next (no extra matches, but bracket is next size)
      const matchesWithByes = (fmt === 'elim_simples') ? next - 1 : (next - 1) * 2 + 1;
      const matchesPlayIn = (fmt === 'elim_simples') ? pCount - 1 : (pCount - 1) * 2 + 1;
      const timeWithByes = Math.ceil(matchesWithByes / courts) * slotTime;
      const timePlayIn = _calcTimeFor(fmt, pCount);

      let html = '<div style="margin-top:6px; padding:6px 8px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.15); border-radius:6px; font-size:0.75rem;">';
      html += '<div style="font-weight:600; color:var(--sp-c-fbbf24,#fbbf24); margin-bottom:4px;">' + _t('create.notPow2Title', { n: pCount }) + '</div>';

      // Play-in
      html += '<div style="display:flex; justify-content:space-between; padding:3px 0; border-bottom:1px solid var(--sp-b-255-255-255-004,rgba(255,255,255,0.04));">' +
        '<span>' + _t('create.playinRow', { excess: excess, players: excess * 2, prev: prev }) + '</span>' +
        '<span style="opacity:0.7;">' + _t('create.matchesTime', { matches: matchesPlayIn, time: _fmtMin(timePlayIn) }) + '</span></div>';

      // BYEs
      html += '<div style="display:flex; justify-content:space-between; padding:3px 0;">' +
        '<span>' + _t('create.byeRow', { byes: byes, s: byes > 1 ? 's' : '', next: next }) + '</span>' +
        '<span style="opacity:0.7;">' + _t('create.matchesTime', { matches: matchesWithByes, time: _fmtMin(timeWithByes) }) + '</span></div>';

      // Recommendation
      if (timePlayIn <= timeWithByes) {
        html += '<div style="margin-top:4px; color:var(--sp-c-34d399,#34d399);">' + _t('create.playinFaster', { time: _fmtMin(timeWithByes - timePlayIn) }) + '</div>';
      } else {
        html += '<div style="margin-top:4px; color:var(--sp-c-34d399,#34d399);">' + _t('create.byeFaster', { time: _fmtMin(timePlayIn - timeWithByes) }) + '</div>';
      }
      html += '</div>';
      return html;
    };

    // Helper: build a suggestion card html
    const _sugCard = (icon, title, body, btnText, btnAction, btnData) => {
      return '<div style="padding:8px 10px; background:rgba(99,102,241,0.08); border:1px solid rgba(99,102,241,0.2); border-radius:8px; font-size:0.8rem; color:var(--text-main);">' +
        '<div style="display:flex; align-items:flex-start; gap:8px;">' +
        '<span style="font-size:1rem; flex-shrink:0;">' + icon + '</span>' +
        '<div style="flex:1;">' +
        '<div style="font-weight:600; color:var(--text-bright); margin-bottom:2px;">' + title + '</div>' +
        '<div style="color:var(--text-muted); line-height:1.4;">' + body + '</div>' +
        (btnText ? '<button onclick="' + btnAction + '" ' + (btnData || '') + ' style="margin-top:6px; padding:4px 12px; background:rgba(99,102,241,0.2); border:1px solid rgba(99,102,241,0.3); border-radius:6px; color:var(--sp-c-818cf8,#818cf8); font-size:0.75rem; font-weight:600; cursor:pointer; transition:all 0.15s;">' + btnText + '</button>' : '') +
        '</div></div></div>';
    };

    // Case 1: No participant count but we have a time window → suggest max participants
    if (n < 2 && hasTimeWindow) {
      const maxSlots = Math.floor(availableMin / slotTime) * courts;
      const maxFeasible = _calcMaxFeasible(maxSlots);

      box.style.display = 'block';
      document.getElementById('duration-estimate-text').textContent = _t('create.minPerMatch', { n: slotTime });
      _setInlineBadge(_t('create.minPerMatch', { n: slotTime }));
      document.getElementById('duration-estimate-detail').innerHTML =
        courts + ' ' + _t('create.court') + (courts > 1 ? 's' : '') + ' | ' + _t('create.timeAvailable') + ': ' + _fmtMin(availableMin);

      if (maxFeasible > 1) {
        capEl.style.display = 'block';
        capEl.style.background = 'rgba(16,185,129,0.1)';
        capEl.style.borderColor = 'rgba(16,185,129,0.25)';
        capEl.style.color = '#34d399';
        const matchesMax = _calcMatchesFor(fmt, maxFeasible);
        let capHtml = _t('create.capWith', { time: _fmtMin(availableMin), courts: courts + ' ' + _t('create.court') + (courts > 1 ? 's' : ''), desc: _descOption(fmt, maxFeasible) });
        capHtml += _buildP2Table(maxSlots);
        capEl.innerHTML = capHtml;
      }
      return;
    }

    // Case 2: No participant count and no time window → just show slot info
    if (n < 2) {
      box.style.display = 'block';
      document.getElementById('duration-estimate-text').textContent = _t('create.minPerMatch', { n: slotTime });
      _setInlineBadge(_t('create.minPerMatch', { n: slotTime }));
      document.getElementById('duration-estimate-detail').innerHTML = _t('create.durationDetail', { call: callTime, warmup: warmup, game: gameDur });
      return;
    }

    // Case 3: Have participant count → full calculation
    const numMatches = _calcMatches(n);
    const isElimFmt = fmt === 'elim_simples' || fmt === 'elim_dupla';
    let totalMinutes, roundCount;

    if (isElimFmt && !_isPow2(n)) {
      const det = _calcElimTimeDetailed(n);
      totalMinutes = det.total;
      roundCount = det.playInRounds + det.mainRounds;
    } else {
      roundCount = Math.ceil(numMatches / courts);
      totalMinutes = roundCount * slotTime;
    }

    let durationText = _fmtMin(totalMinutes);

    box.style.display = 'block';
    let mainEstimate = durationText + ' · ' + numMatches + ' ' + _t('create.matchCount');
    if (isElimFmt && !_isPow2(n) && n > 2) {
      const det = _elimDetail(n);
      mainEstimate += ' <span style="font-size:0.85rem; opacity:0.7;">(' + det.playInMatches + ' ' + _t('create.qualifier') + (det.playInMatches > 1 ? 's' : '') + ' + ' + det.mainMatches + ' ' + _t('create.bracket') + ')</span>';
    }
    document.getElementById('duration-estimate-text').innerHTML = mainEstimate;
    _setInlineBadge(durationText + ' · ' + numMatches + ' ' + _t('create.matchCount'));
    document.getElementById('duration-estimate-detail').innerHTML =
      courts + ' ' + _t('create.court') + (courts > 1 ? 's' : '') + ' | ' +
      slotTime + _t('create.minSlot') + ' | ' +
      roundCount + ' ' + _t('create.round') + (roundCount > 1 ? 's' : '') + ' ' + _t('create.sequential');

    if (hasTimeWindow) {
      const maxSlots = Math.floor(availableMin / slotTime) * courts;
      const maxFeasible = _calcMaxFeasible(maxSlots);
      const usage = availableMin > 0 ? totalMinutes / availableMin : 0;

      // ---- OVERFLOW: exceeds time ----
      if (totalMinutes > availableMin) {
        const overMin = totalMinutes - availableMin;
        warnEl.style.display = 'block';
        warnEl.innerHTML = _t('create.overflowWarning', { time: _fmtMin(overMin) });

        capEl.style.display = 'block';
        capEl.style.background = 'rgba(239,68,68,0.1)';
        capEl.style.borderColor = 'rgba(239,68,68,0.25)';
        capEl.style.color = '#f87171';
        let capHtml = 'Com <strong>' + _fmtMin(availableMin) + '</strong> e <strong>' + courts +
          ' ' + _t('create.court') + (courts > 1 ? 's' : '') + '</strong>, ' + _t('create.capacityMax') + _descOption(fmt, maxFeasible) + '.';
        capEl.innerHTML = capHtml;

        // P2 resolution info
        if (isElimFmt && !_isPow2(n) && n > 2) {
          capEl.innerHTML += _p2Resolution(n);
        }

        // Build smart suggestions
        const suggestions = [];

        // Suggestion 1: Limit enrollments — with p2 options for elimination
        if (isElimFmt) {
          const pows = _nearPow2(maxFeasible);
          let limBody = '';
          if (pows.length > 0) {
            limBody = pows.map(p => _descOption(fmt, p)).join('<br>');
            const bestPow = pows[pows.length - 1];
            suggestions.push(_sugCard('🔒', _t('create.limitEnrollPow2'),
              limBody,
              _t('create.applyN', { n: bestPow }),
              'document.getElementById(\\\'tourn-max-participants\\\').value=' + bestPow + '; window._recalcDuration()'));
          }
          // Also show non-p2 max as option
          if (!_isPow2(maxFeasible) && maxFeasible > 2) {
            suggestions.push(_sugCard('🔒', _t('create.limitEnrollWith', { n: maxFeasible }),
              _descOption(fmt, maxFeasible) + _p2Resolution(maxFeasible),
              _t('create.applyN', { n: maxFeasible }),
              'document.getElementById(\\\'tourn-max-participants\\\').value=' + maxFeasible + '; window._recalcDuration()'));
          }
        } else {
          suggestions.push(_sugCard('🔒', _t('create.limitEnroll', { n: maxFeasible }),
            _descOption(fmt, maxFeasible),
            _t('create.applyN', { n: maxFeasible }),
            'document.getElementById(\\\'tourn-max-participants\\\').value=' + maxFeasible + '; window._recalcDuration()'));
        }

        // Suggestion 2: Extend time
        const extraNeeded = totalMinutes - availableMin;
        const newEndDt = new Date(new Date(endStr).getTime() + extraNeeded * 60000);
        const newEndHHMM = window._formatHHMM(newEndDt);
        const newEndDate = window._formatYYYYMMDD(newEndDt);
        const endDateEl = document.getElementById('tourn-end-date').value || '';
        const sameDay = newEndDate === endDateEl;
        const extLabel = sameDay ? _t('create.closeAt', { time: newEndHHMM }) : _t('create.extendUntil', { date: newEndDate.split('-').reverse().join('/'), time: newEndHHMM });
        suggestions.push(_sugCard('⏰', _t('create.extendTime'),
          _t('create.extendTimeBody', { time: _fmtMin(extraNeeded), desc: _descOption(fmt, n) + ' ' + _t('create.fitsInTime') }) + (sameDay ? '' : _t('create.spansMultipleDays')),
          extLabel,
          'window._applySuggestedEnd(this)', 'data-end-date="' + newEndDate + '" data-end-time="' + newEndHHMM + '"'));

        // Suggestion 3: Add extra day
        const extraDayMin = availableMin + 480;
        const slotsExtraDay = Math.floor(extraDayMin / slotTime) * courts;
        const maxExtraDay = _calcMaxFeasible(slotsExtraDay);
        if (maxExtraDay > maxFeasible) {
          suggestions.push(_sugCard('📅', _t('create.addExtraDay'),
            _t('create.extraDayBody', { desc: _descOption(fmt, Math.min(n, maxExtraDay)) }) + (n <= maxExtraDay ? _t('create.fitsSuffix') : _t('create.maxSuffix', { max: _descOption(fmt, maxExtraDay) })),
            _t('create.addDay'),
            'window._addSuggestedDay()'));
        }

        // Suggestion 4: Change format
        const fmtOptions = [
          { key: 'elim_simples', label: 'Eliminatórias Simples', optVal: 'elim_simples' }
        ];
        fmtOptions.forEach(opt => {
          if (opt.key === fmt) return;
          const maxForAlt = _calcMaxForFmt(opt.key, maxSlots);
          if (maxForAlt > maxFeasible && maxForAlt >= n) {
            suggestions.push(_sugCard('🔄', _t('create.switchTo', { label: opt.label }),
              _descOption(opt.key, n) + _t('create.fitsTimeSuffix'),
              _t('create.changeFormat'),
              'document.getElementById(\\\'select-formato\\\').value=\\\'' + opt.optVal + '\\\'; window._onFormatoChange()'));
          }
        });

        if (suggestions.length > 0) {
          sugEl.style.display = 'flex';
          sugEl.innerHTML = '<div style="font-size:0.75rem; font-weight:600; color:var(--sp-c-818cf8,#818cf8); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:2px;">' + _t('create.systemSuggestions') + '</div>' + suggestions.join('');
        }

      // ---- NEAR LIMIT: >75% usage ----
      } else if (usage > 0.75) {
        capEl.style.display = 'block';
        capEl.style.background = 'rgba(245,158,11,0.1)';
        capEl.style.borderColor = 'rgba(245,158,11,0.25)';
        capEl.style.color = '#fbbf24';
        const remaining = maxFeasible - n;
        let capHtml = _t('create.nearLimitCap', { pct: Math.round(usage * 100), n: remaining, max: _descOption(fmt, maxFeasible) });

        if (isElimFmt && !_isPow2(n) && n > 2) {
          capHtml += _p2Resolution(n);
        }
        capHtml += _buildP2Table(maxSlots);
        capEl.innerHTML = capHtml;

        // Light suggestions
        const suggestions = [];
        if (isElimFmt) {
          const pows = _nearPow2(maxFeasible);
          const bestPow = pows.length > 0 ? pows[pows.length - 1] : null;
          if (bestPow && bestPow >= n) {
            suggestions.push(_sugCard('🔒', _t('create.closeEnrollAt', { n: bestPow }),
              _descOption(fmt, bestPow) + ' — ' + _t('create.noExtraQualifiers'),
              _t('create.applyN', { n: bestPow }),
              'document.getElementById(\\\'tourn-max-participants\\\').value=' + bestPow + '; window._recalcDuration()'));
          }
        } else {
          suggestions.push(_sugCard('🔒', _t('create.closeEnrollAt', { n: maxFeasible }),
            _descOption(fmt, maxFeasible),
            _t('create.applyN', { n: maxFeasible }),
            'document.getElementById(\\\'tourn-max-participants\\\').value=' + maxFeasible + '; window._recalcDuration()'));
        }
        if (suggestions.length > 0) {
          sugEl.style.display = 'flex';
          sugEl.innerHTML = '<div style="font-size:0.75rem; font-weight:600; color:var(--sp-c-818cf8,#818cf8); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:2px;">' + _t('create.systemSuggestions') + '</div>' + suggestions.join('');
        }

      // ---- OK: within limits ----
      } else {
        capEl.style.display = 'block';
        capEl.style.background = 'rgba(16,185,129,0.1)';
        capEl.style.borderColor = 'rgba(16,185,129,0.25)';
        capEl.style.color = '#34d399';
        let okHtml = _t('create.okCapacity', { desc: _descOption(fmt, maxFeasible), n: n });
        if (isElimFmt && !_isPow2(n) && n > 2) {
          okHtml += _p2Resolution(n);
        }
        capEl.innerHTML = okHtml;
      }
    } else if (isElimFmt && !_isPow2(n) && n > 2) {
      // No time window but show p2 resolution anyway
      capEl.style.display = 'block';
      capEl.style.background = 'rgba(245,158,11,0.08)';
      capEl.style.borderColor = 'rgba(245,158,11,0.2)';
      capEl.style.color = '#fbbf24';
      capEl.innerHTML = _p2Resolution(n);
    }
  };

  function editedTestSettings(editId) {
    var patch = {};
    if (!editId || !window._isDeveloperIdentity || !window._isDeveloperIdentity()) return patch;
    var test = document.getElementById('tourn-test-mode');
    if (!test || test.dataset.tournamentId !== String(editId)) return patch;
    if (test.dataset.initialChecked !== String(test.checked)) patch.testModeEnabled = test.checked;
    var preserve = document.getElementById('tourn-preserve-draw');
    if (preserve && preserve.dataset.tournamentId === String(editId) &&
        preserve.dataset.initialChecked !== String(preserve.checked)) patch.preserveDrawOnTestReset = preserve.checked;
    // Ao sair do teste, o servidor desliga a preservação no mesmo comando.
    // Não reenviar a opção como uma segunda intenção independente.
    if (patch.testModeEnabled === false) delete patch.preserveDrawOnTestReset;
    return patch;
  }

  window._syncTournamentTestMode = function (changedByUser) {
    var input = document.getElementById('tourn-test-mode');
    var state = document.getElementById('tourn-test-mode-state');
    var row = document.getElementById('tourn-test-mode-row');
    if (!input || !state || !row) return;
    state.textContent = input.checked ? 'Teste ativado' : 'Teste desativado · produção';
    state.style.color = input.checked ? '#4ade80' : 'var(--text-muted)';
    row.style.borderColor = input.checked ? 'rgba(34,197,94,.7)' : 'rgba(255,255,255,.15)';
    row.style.background = input.checked ? 'rgba(34,197,94,.13)' : 'transparent';
    var preserveInput = document.getElementById('tourn-preserve-draw');
    var preserveState = document.getElementById('tourn-preserve-draw-state');
    var preserveRow = document.getElementById('tourn-preserve-draw-row');
    if (preserveInput && preserveState && preserveRow) {
      if (!input.checked) preserveInput.checked = false;
      preserveInput.disabled = !input.checked;
      preserveState.textContent = preserveInput.checked
        ? 'Preservar sorteio · reset volta ao pós-sorteio' : 'Preservar sorteio';
      preserveState.style.color = preserveInput.checked && input.checked ? '#4ade80' : 'var(--text-muted)';
      preserveRow.style.opacity = input.checked ? '1' : '.55';
      preserveRow.style.cursor = input.checked ? 'pointer' : 'not-allowed';
      preserveRow.style.borderColor = preserveInput.checked && input.checked ? 'rgba(34,197,94,.7)' : 'rgba(255,255,255,.15)';
      preserveRow.style.background = preserveInput.checked && input.checked ? 'rgba(34,197,94,.13)' : 'transparent';
    }
    var visibility = document.getElementById('tourn-visibility');
    var visibilityRow = document.getElementById('tournament-visibility-mode');
    if (input.checked) {
      if (changedByUser && visibility && visibility.value !== 'organizers') input.dataset.visibilityBeforeTest = visibility.value;
      window._setVisibility('organizers');
    } else if (changedByUser && input.dataset.visibilityBeforeTest) {
      window._setVisibility(input.dataset.visibilityBeforeTest);
    }
    if (visibilityRow) visibilityRow.querySelectorAll('[data-visibility]').forEach(function (button) {
      button.disabled = input.checked && button.getAttribute('data-visibility') !== 'organizers';
    });
  };

  window.openEditTournamentModal = function (tId, skipNav, loadedTournament) {
    // A rota de edição carrega o documento canônico de forma assíncrona. Quando
    // o callback voltava a procurar pelo id, _findTournamentById podia devolver
    // um resumo duplicado (ou o objeto antigo) antes da substituição das listas.
    // Isso fazia o formulário abrir com defaults apesar da leitura do servidor
    // ter sido concluída. Use o objeto retornado pela leitura quando fornecido.
    const savedEditorDraft = loadedTournament && loadedTournament.editorDraftV1;
    const t = savedEditorDraft
      ? Object.assign({}, loadedTournament, savedEditorDraft.fields || {}, { fmt2:savedEditorDraft.fmt2 })
      : loadedTournament;
    if (!t) { window._tournamentEditDraftState = null; return false; }

    // v1.6.2-beta: defensive reinit — modal may not exist if setupCreateTournamentModal
    // was skipped at boot (script load race on iOS). Sentry #7475975789 (count=2).
    if (!document.getElementById('form-create-tournament') && typeof setupCreateTournamentModal === 'function') {
      setupCreateTournamentModal();
    }
    var _titleEl = document.getElementById('create-modal-title');
    if (!_titleEl) {
      window._warn('[openEditTournamentModal] create-modal-title not found — modal init failed');
      return false;
    }
    // A revisão de escrita pertence ao documento aberto, não ao resumo da lista.
    window._tournamentEditDraftState = {
      tournamentId:String(tId),
      revision:savedEditorDraft && savedEditorDraft.revision || null,
      loadedDraft:savedEditorDraft || null,
      scheduleWindow:t.scheduleWindow || null
    };
    _titleEl.innerText = _t('create.editTournament');
    var draftBanner = document.getElementById('tournament-editor-draft-banner');
    if (draftBanner) draftBanner.remove();
    document.getElementById('edit-tournament-id').value = tId;
    document.getElementById('tourn-name').value = t.name || '';
    var testModeRow = document.getElementById('tourn-test-mode-row');
    var testModeInput = document.getElementById('tourn-test-mode');
    var preserveDrawRow = document.getElementById('tourn-preserve-draw-row');
    var preserveDrawInput = document.getElementById('tourn-preserve-draw');
    var isDeveloper = window._isDeveloperIdentity && window._isDeveloperIdentity();
    if (testModeRow) testModeRow.style.display = isDeveloper ? 'flex' : 'none';
    if (preserveDrawRow) preserveDrawRow.style.display = isDeveloper ? 'flex' : 'none';
    if (testModeInput) {
      testModeInput.checked = t.testModeEnabled === true;
      testModeInput.dataset.initialChecked = String(testModeInput.checked);
      testModeInput.dataset.tournamentId = String(tId);
      var previousVisibility = t.testModeVisibilityBefore;
      testModeInput.dataset.visibilityBeforeTest = previousVisibility && previousVisibility.isPublic ? 'public' :
        previousVisibility && previousVisibility.membersOnly ? 'members' : 'organizers';
    }
    if (preserveDrawInput) {
      preserveDrawInput.checked = t.preserveDrawOnTestReset === true;
      preserveDrawInput.dataset.initialChecked = String(preserveDrawInput.checked);
      preserveDrawInput.dataset.tournamentId = String(tId);
    }
    window._syncTournamentTestMode();
    // Match sport option even if stored value lacks emoji prefix (legacy data)
    const sportSelect = document.getElementById('select-sport');
    const sportVal = t.sport || 'Beach Tennis';
    const sportOpt = Array.from(sportSelect.options).find(o => o.value === sportVal || o.value.includes(sportVal) || sportVal.includes(o.text.replace(/^[^\w]*/, '').trim()));
    sportSelect.value = sportOpt ? sportOpt.value : sportSelect.options[sportSelect.options.length - 1].value;

    // Determine format value and draw mode from stored data
    let fmtValue = 'elim_simples';
    var drawModeVal = t.drawMode || 'sorteio';
    if (t.format === 'Liga') fmtValue = 'liga';
    // Suíço legado é uma classificatória por rodadas. Não há mais opção
    // independente no select oculto; mapeá-lo para Liga mantém o formulário
    // coerente até que o FORMAT2 derive a configuração canônica das fases.
    else if (t.format === 'Suíço Clássico') fmtValue = 'liga';
    else if (t.format === 'Ranking') fmtValue = 'liga'; // Ranking unificado com Liga
    else if (t.format === 'Eliminatórias Simples') fmtValue = 'elim_simples';
    else if (t.format === 'Dupla Eliminatória') fmtValue = 'elim_dupla';
    else if (t.format === 'Fase de Grupos + Eliminatórias' && t.drawMode === 'rei_rainha') {
      // Modelo antigo do monarch standalone (pré-campanha kill-monarch-format): era
      // gravado como Grupos+Elim + drawMode rei_rainha. Mapear pra seleção standalone
      // (elim + 👑) — SEM isso, o form caía em grupos_mata, que esconde o botão 👑 e
      // auto-trocava pra Sorteio, stripando o monarch silenciosamente no save.
      fmtValue = 'elim_simples';
      drawModeVal = 'rei_rainha';
    }
    else if (t.format === 'Fase de Grupos + Eliminatórias') fmtValue = 'grupos_mata';
    // Liga draw mode
    if (fmtValue === 'liga' && t.ligaDrawMode === 'round_robin') {
      drawModeVal = 'round_robin';
    } else if (fmtValue === 'liga' && t.ligaRoundFormat === 'rei_rainha') {
      drawModeVal = 'rei_rainha';
    }
    document.getElementById('select-formato').value = fmtValue;
    document.getElementById('draw-mode').value = drawModeVal;
    // Monarch config
    if (drawModeVal === 'rei_rainha') {
      var _gbVal = (t.reiRainhaGroupsBy === 'ranking') ? 'ranking' : 'sorteio';
      var _gbBtn = document.querySelector('#monarch-groupsby-buttons .monarch-gb-btn[data-value="' + _gbVal + '"]');
      if (_gbBtn && window._selectMonarchGroupsBy) window._selectMonarchGroupsBy(_gbBtn);
    }
    // Sync draw mode buttons
    var dmBtns = document.querySelectorAll('#draw-mode-buttons .draw-mode-btn');
    dmBtns.forEach(function(b) {
      if (b.getAttribute('data-value') === drawModeVal) {
        b.classList.add('draw-mode-active');
        b.style.border = '2px solid #34d399'; b.style.background = 'rgba(16,185,129,0.15)'; b.style.color = '#34d399'; b.style.fontWeight = '600';
      } else {
        b.classList.remove('draw-mode-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))'; b.style.background = 'rgba(255,255,255,0.06)'; b.style.color = 'var(--text-main)'; b.style.fontWeight = '600';
      }
    });
    var dmDescEl = document.getElementById('draw-mode-desc');
    if (dmDescEl && typeof _drawModeDescs !== 'undefined') dmDescEl.textContent = _drawModeDescs[drawModeVal] || '';
    // Sync formato buttons with loaded value (v2.6.66: categoria, não valor cru).
    var fmtBtns = document.querySelectorAll('#formato-buttons .formato-btn');
    var _loadCat = fmtValue === 'liga' ? 'pontos'
                 : (fmtValue === 'grupos_mata') ? 'grupos' : 'elim';
    var _duplaTgl = document.getElementById('toggle-dupla-elim');
    if (_duplaTgl) _duplaTgl.checked = (fmtValue === 'elim_dupla');
    fmtBtns.forEach(function(b) {
      if (b.getAttribute('data-fmt') === _loadCat) {
        b.classList.add('formato-btn-active');
        b.style.border = '2px solid #3b82f6';
        b.style.background = 'rgba(59,130,246,0.15)';
        b.style.color = '#60a5fa';
        b.style.fontWeight = '600';
      } else {
        b.classList.remove('formato-btn-active');
        b.style.border = '2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))';
        b.style.background = 'rgba(255,255,255,0.06)';
        b.style.color = 'var(--text-main)';
        b.style.fontWeight = '500';
      }
    });
    var fmtDescEl = document.getElementById('formato-desc');
    if (fmtDescEl && typeof _formatoDescs !== 'undefined') fmtDescEl.textContent = _formatoDescs[fmtValue] || '';
    // Sincroniza visibilidade das seções (inclui dupla-elim-row) com o formato carregado.
    if (typeof window._onFormatoChange === 'function') window._onFormatoChange();

    // Split stored datetime values (YYYY-MM-DD or YYYY-MM-DDTHH:MM) into date + time fields
    const _splitDT = (v) => {
      if (!v) return ['', ''];
      if (v.includes('T')) { const parts = v.split('T'); return [parts[0], parts[1].substring(0, 5)]; }
      return [v, ''];
    };
    const [regOpenD, regOpenT] = _splitDT(t.registrationOpenAt);
    const [regD, regT] = _splitDT(t.registrationLimit);
    const [startD, startT] = _splitDT(t.startDate);
    const [endD, endT] = _splitDT(t.endDate);
    document.getElementById('tourn-reg-open-date').value = regOpenD;
    document.getElementById('tourn-reg-open-time').value = regOpenT;
    document.getElementById('tourn-reg-date').value = regD;
    document.getElementById('tourn-reg-time').value = regT;
    document.getElementById('tourn-start-date').value = startD;
    document.getElementById('tourn-start-time').value = startT;
    document.getElementById('tourn-end-date').value = endD;
    ['start', 'end'].forEach(function (kind) {
      document.getElementById('tourn-' + kind + '-date').required = false;
      var clear = document.getElementById('tourn-' + kind + '-clear');
      clear.hidden = false;
      clear.style.removeProperty('display');
    });
    document.getElementById('tourn-end-time').value = (t.endTimeEstimated === true ||
      (t.superEight === true && !Object.prototype.hasOwnProperty.call(t, 'endTimeEstimated') && endT === '23:59')) ? '' : endT;
    var scheduleLocked=typeof window._tournamentHasDraw === 'function' && window._tournamentHasDraw(t);
    window._estimatedGameHoursState = {
      saved:t.scheduleWindow || null, valuesByDay:{}, categoryByKey:{}, distributionByCategory:{}, touched:false,
      globalStartBaseline:startT || '', globalEndBaseline:(t.endTimeEstimated === true ? '23:59' : endT) || '23:59',
      locked:scheduleLocked,
      autoCourtPriority:window._categoryAgendaAutoOnEdit(t.scheduleWindow,scheduleLocked),
      isNew:false
    };
    window._phaseCallOrderState = {
      tournament:t, plan:t.scheduleWindow && t.scheduleWindow.interleavedPlan || null,
      day:t.scheduleWindow && t.scheduleWindow.days && t.scheduleWindow.days[0],
      tiles:window.ScoreplacePhaseGridPlan && t.scheduleWindow && t.scheduleWindow.interleavedPlan
        ? window.ScoreplacePhaseGridPlan.expand(t.scheduleWindow.interleavedPlan, t) : [],
      locked:typeof window._tournamentHasDraw === 'function' && window._tournamentHasDraw(t), touched:false
    };
    window._renderEstimatedGameHours();
    /* ⏱️ 2.1.98 — a divisão das rodadas da FASE ATUAL volta pro slider. Lê da fase (é onde
     * o cartão de progresso procura) e cai no campo do topo só na fase 0, pela mesma regra
     * do `_limitesDasRodadas`. `window._editingTournament` fica pro slider poder descobrir
     * quantas rodadas a fase REALMENTE tem quando o formulário não tem o campo (chave já
     * sorteada manda mais que configuração). */
    try {
      window._editingTournament = t;
      var _rbEl = document.getElementById('round-bounds');
      var _rbEnabled = document.getElementById('round-bounds-enabled');
      if (_rbEl) {
        // O campo pertence à fase classificatória (fase 0), mesmo depois de o
        // torneio ter avançado. A eliminatória usa o seu próprio controle no format2.
        var _fi = 0;
        var _f = (Array.isArray(t.phases) && t.phases[_fi]) || null;
        var _rb = (_f && _f.roundBounds) || (Array.isArray(t.roundBounds) ? t.roundBounds : null);
        _rbEl.value = (Array.isArray(_rb) && _rb.length) ? JSON.stringify(_rb) : '';
        // Compatibilidade: torneios anteriores sem o campo continuam exibindo a régua se
        // já tinham prazos manuais. Configurações novas nascem desligadas.
        if (_rbEnabled) _rbEnabled.checked = (typeof t.roundBoundsEditorEnabled === 'boolean')
          ? t.roundBoundsEditorEnabled : !!(Array.isArray(_rb) && _rb.length);
      }
      if (typeof window._rbFormRefresh === 'function') window._rbFormRefresh();
    } catch (e) {}
    var _enrollMode = t.enrollmentMode || 'individual';
    document.getElementById('select-inscricao').value = _enrollMode;
    // Sync enrollment mode toggles
    var _indivTgl = document.getElementById('enroll-toggle-individual');
    var _teamTgl = document.getElementById('enroll-toggle-team');
    if (_indivTgl && _teamTgl) {
      _indivTgl.checked = (_enrollMode === 'individual' || _enrollMode === 'misto');
      _teamTgl.checked = (_enrollMode === 'time' || _enrollMode === 'teams' || _enrollMode === 'misto');
      window._syncEnrollToggles();
    }
    // v2.2.46: restaura toggle de separação por origem (modo misto)
    var _mpTgl = document.getElementById('mixed-pairing-toggle');
    if (_mpTgl) {
      _mpTgl.checked = !!t.mixedPairingSeparated;
      if (typeof window._syncMixedPairing === 'function') window._syncMixedPairing();
    }
    // restaura toggle "participantes formam duplas"
    var _mpairTgl = document.getElementById('manual-pairing-toggle');
    if (_mpairTgl) {
      _mpairTgl.checked = (t.manualPairing === 'open');
      if (typeof window._syncManualPairing === 'function') window._syncManualPairing();
    }
    if (t.teamSize) document.getElementById('tourn-team-size').value = t.teamSize;

    // Restore game types (Simples/Duplas) via toggles
    var _gt = t.gameTypes || '';
    var _tgS = document.getElementById('game-toggle-simples');
    var _tgD = document.getElementById('game-toggle-duplas');
    if (_tgS && _tgD) {
      var hasSim = _gt.indexOf('simples') !== -1;
      var hasDup = _gt.indexOf('duplas') !== -1;
      // Fallback from legacy teamSize
      if (!hasSim && !hasDup) {
        hasDup = parseInt(t.teamSize) >= 2;
        hasSim = parseInt(t.teamSize) <= 1;
      }
      _tgS.checked = hasSim;
      _tgD.checked = hasDup;
      window._syncGameTypeToggles();
    }

    // Restore sport button
    var _sportBtns = document.querySelectorAll('#sport-buttons .sport-btn');
    _sportBtns.forEach(function(sb) {
      var sportText = sb.getAttribute('data-sport') || '';
      var sportCleanBtn = sportText.replace(/^[^\w\u00C0-\u024F]+/u, '').trim();
      if (sportCleanBtn === (t.sport || '').replace(/^[^\w\u00C0-\u024F]+/u, '').trim()) {
        sb.classList.add('sport-btn-active'); sb.style.border='2px solid #fbbf24'; sb.style.background='rgba(251,191,36,0.15)'; sb.style.color='#fbbf24';
      } else {
        sb.classList.remove('sport-btn-active'); sb.style.border='2px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18))'; sb.style.background='rgba(255,255,255,0.06)'; sb.style.color='var(--text-main)';
      }
    });

    // Restore ranking type (v3.1.34: render CANÔNICA — seta hidden + re-renderiza botões).
    if (typeof window._setPhaseRankingType === 'function') window._setPhaseRankingType(0, (t.elimRankingType || t.rankingType || 'individual'));
    document.getElementById('tourn-max-participants').value = t.maxParticipants || '';
    document.getElementById('tourn-auto-close').checked = !!t.autoCloseOnFull;
    // Sorteio de Vagas (read defensivo: ausente ⇒ 'cap', idêntico ao legado)
    var _elmEdit = t.enrollmentLimitMode || 'cap';
    var _elmToggle = document.getElementById('elm-mode-toggle');
    if (_elmToggle) _elmToggle.checked = _elmEdit === 'draw';
    var _slotsEl = document.getElementById('tourn-target-slots');
    if (_slotsEl) _slotsEl.value = t.targetSlots || '';
    var _cpEdit = t.callPolicy || 'present';
    var _cpPres = document.getElementById('cp-toggle-present');
    var _cpLock = document.getElementById('cp-toggle-locked');
    if (_cpPres) _cpPres.checked = _cpEdit === 'present';
    if (_cpLock) _cpLock.checked = _cpEdit === 'locked';
    if (typeof window._syncCallPolicy === 'function') window._syncCallPolicy();
    if (typeof window._syncEnrollLimitMode === 'function') window._syncEnrollLimitMode();
    window._setVisibility(t.organizerOnly === true ? 'organizers' : t.membersOnly === true ? 'members' : t.isPublic !== false ? 'public' : 'invite');
    window._syncTournamentTestMode();
    window._registrationSettingsTouched = false;
    var _regSettingsEdit = t.registrationSettings;
    window._registrationSettingsOriginal = _regSettingsEdit || null;
    window._setRegistrationSource(_regSettingsEdit && _regSettingsEdit.source === 'external' ? 'external' : 'scoreplace', false);
    var _regModeEdit = document.getElementById('tourn-registration-price-mode');
    if (_regModeEdit) _regModeEdit.value = _regSettingsEdit && _regSettingsEdit.pricing && _regSettingsEdit.pricing.mode === 'category' ? 'category' : 'single';
    var _regChoiceEdit = document.querySelector('input[name="tourn-registration-price-choice"][value="' + (_regModeEdit ? _regModeEdit.value : 'single') + '"]');
    if (_regChoiceEdit) _regChoiceEdit.checked = true;
    var _regMethodsEdit = _regSettingsEdit && _regSettingsEdit.paymentMethods || {};
    var _pixCheckEdit = document.getElementById('tourn-pay-organizer-pix');
    var _linkCheckEdit = document.getElementById('tourn-pay-organizer-link');
    var _pixKeyEdit = document.getElementById('tourn-organizer-pix-key');
    var _pixNameEdit = document.getElementById('tourn-organizer-pix-name');
    var _pixCityEdit = document.getElementById('tourn-organizer-pix-city');
    var _linkUrlEdit = document.getElementById('tourn-organizer-payment-url');
    if (_pixCheckEdit) _pixCheckEdit.checked = !!_regMethodsEdit.organizerPixKey;
    if (_linkCheckEdit) _linkCheckEdit.checked = !!_regMethodsEdit.organizerPaymentUrl;
    if (_pixKeyEdit) _pixKeyEdit.value = _regMethodsEdit.organizerPixKey || '';
    if (_pixNameEdit) _pixNameEdit.value = _regMethodsEdit.organizerPixName || '';
    if (_pixCityEdit) _pixCityEdit.value = _regMethodsEdit.organizerPixCity || '';
    if (_linkUrlEdit) _linkUrlEdit.value = _regMethodsEdit.organizerPaymentUrl || '';
    var _passServiceEdit = document.getElementById('registration-simulation-pass-service');
    if (_passServiceEdit) _passServiceEdit.checked = !!(_regSettingsEdit && _regSettingsEdit.passServiceFeeToParticipant);
    window._toggleRegistrationPaymentFields();
    window._renderRegistrationPrices(_regSettingsEdit && _regSettingsEdit.pricing);
    if (typeof window._tvEditorSetLayout === 'function') window._tvEditorSetLayout(t.tvLayout || null, 'load');
    if (typeof window._tvEditorSetScreens === 'function') window._tvEditorSetScreens(t.tvScreens || null, 'load');
    if (typeof window._tvEditorSetResultVisibility === 'function') window._tvEditorSetResultVisibility(t.tvResultVisibility, t);
    if (typeof window._tvEditorSetRotation === 'function') window._tvEditorSetRotation(t.tvRotation, t.id);
    if (typeof window._tvEditorSetActiveScreen === 'function') window._tvEditorSetActiveScreen(t.tvActiveScreen);
    // W.O. não é mais configuração: sempre inicia em individual; a organização escolhe
    // individual ou dupla inteira diretamente no card, com confirmação explícita.
    var _woEl = document.getElementById('wo-scope'); if (_woEl) _woEl.value = 'individual';
    // Late Enrollment (Fechadas + Novos Confrontos)
    var _lateEnroll = t.lateEnrollment || 'closed';
    // v1.3.x: "Novos Confrontos" é INDEPENDENTE de "Fechadas". Vem de t.newMatchups; compat: torneios
    // antigos só têm lateEnrollment ('expand' implicava Novos Confrontos ON).
    var _newMatch = (t.newMatchups != null) ? (t.newMatchups === true) : (_lateEnroll === 'expand');
    document.getElementById('late-enrollment').value = _lateEnroll;
    document.getElementById('late-toggle-closed').checked = _lateEnroll !== 'closed';
    document.getElementById('late-toggle-expand').checked = _newMatch;
    var _nmEl0 = document.getElementById('new-matchups'); if (_nmEl0) _nmEl0.value = _newMatch ? 'true' : 'false';
    window._syncLateEnrollment();
    // Lançamento de Resultados — v2.6.62: render canônica. Grava no hidden + re-renderiza botões.
    var _reVal = t.resultEntry || 'organizer';
    var _reArr = Array.isArray(_reVal) ? _reVal : [_reVal];
    if (!_reArr.length) _reArr = ['organizer'];
    var _reHidden = document.getElementById('select-result-entry');
    if (_reHidden) _reHidden.value = _reArr.length === 1 ? _reArr[0] : JSON.stringify(_reArr);
    var _reBox = document.getElementById('phase-re-buttons-0');
    if (_reBox && typeof window._resultEntryButtonsHtml === 'function') _reBox.outerHTML = window._resultEntryButtonsHtml(0);
    // Venue / Courts / Time
    document.getElementById('tourn-venue').value = t.venue || '';
    // L6.R2.1: legado (string) e novo (number) repovoam igual — o input é texto por
    // natureza; quem devolve o tipo canônico é a fronteira do save.
    ['city', 'state', 'country'].forEach(function (k) {
      var el = document.getElementById('tourn-venue-' + k);
      if (el) el.value = t['venue' + k.charAt(0).toUpperCase() + k.slice(1)] || '';
    });
    document.getElementById('tourn-venue-lat').value = t.venueLat || '';
    document.getElementById('tourn-venue-lon').value = t.venueLon || '';
    document.getElementById('tourn-venue-address').value = t.venueAddress || '';
    document.getElementById('tourn-venue-place-id').value = t.venuePlaceId || '';
    document.getElementById('tourn-venue-photo-url').value = '';
    window._applyVenuePhoto('');
    // v4.0.21: foto de fundo custom do torneio
    if (typeof window._applyCoverPhoto === 'function') {
      setTimeout(function() {
        var c1 = document.getElementById('tourn-cover-color'), c2 = document.getElementById('tourn-cover-gradient-color'), ge = document.getElementById('tourn-cover-gradient-enabled');
        if (c1 && /^#[0-9a-f]{6}$/i.test(t.coverColor || '')) c1.value = t.coverColor;
        if (c2 && /^#[0-9a-f]{6}$/i.test(t.coverGradientColor || '')) c2.value = t.coverGradientColor;
        var titleColorInput = document.getElementById('tourn-title-color');
        if (titleColorInput) titleColorInput.value = /^#[0-9a-f]{6}$/i.test(t.titleColor || '') ? t.titleColor : '#ffffff';
        if (typeof window._syncTitleColorFromPicker === 'function') window._syncTitleColorFromPicker();
        if (ge) ge.checked = t.coverGradientEnabled === true;
        if (typeof window._syncCoverColorFromPicker === 'function') window._syncCoverColorFromPicker();
        if (typeof window._syncCoverAngle === 'function') window._syncCoverAngle(t.coverGradientAngle != null ? t.coverGradientAngle : 135);
        if (typeof window._syncCoverBalance === 'function') window._syncCoverBalance(t.coverGradientBalance != null ? t.coverGradientBalance : 50);
        if (typeof window._syncCoverBlend === 'function') window._syncCoverBlend(t.coverGradientBlend != null ? t.coverGradientBlend : 30, t.coverGradientBlend != null);
        var hasCoverPhoto = window._tourUsesCoverPhoto ? window._tourUsesCoverPhoto(t) : !!window._tourCoverSrc(t);
        window._applyCoverPhoto(hasCoverPhoto ? (window._tourCoverSrc(t) || '') : '');
        if (!hasCoverPhoto && typeof window._setCoverMode === 'function') window._setCoverMode('color');
      }, 50);
    }
    if (typeof window._setTournamentDateColors === 'function') window._setTournamentDateColors(t.dateCardColors);
    // Show venue map if lat/lon available
    if (t.venueLat && t.venueLon) {
      setTimeout(function() { window._initVenueCreateMap(parseFloat(t.venueLat), parseFloat(t.venueLon), t.venue || ''); }, 300);
    }
    // Restore logo shape/radius BEFORE applying logo (preview usa esses inputs)
    var _isCircle = (t.logoShape === 'circle');
    var _radVal = (t.logoRadius != null && t.logoRadius !== '') ? t.logoRadius : 14;
    if (typeof window._setLogoFormaFromRadius === 'function') window._setLogoFormaFromRadius(_radVal, _isCircle);
    if (typeof window._setLogoAspect === 'function') window._setLogoAspect(t.logoAspect != null ? t.logoAspect : 1);
    // Restore logo.  The tournament card is allowed to paint from the Storage URL
    // before the shared image accessor is installed; the editor cannot depend on
    // that timing or it silently falls back to "Sem logo".  Read the canonical URL
    // directly as a defensive fallback (legacy base64 remains supported).
    window._logoRemovalRequested = false;
    window._coverModeChosenByUser = false;
    window._coverRemovalRequested = false;
    var _logoSrcEdit = (typeof window._tourLogoSrc === 'function')
      ? window._tourLogoSrc(t)
      : (t.logoUrl || t.logoData || '');
    document.getElementById('tourn-logo-data').value = _logoSrcEdit || '';
    var _lgEdit = _logoSrcEdit;
    if (_lgEdit) {
      window._applyTournamentLogo(_lgEdit);
    } else {
      window._clearTournamentLogo();
      // A summary snapshot can be sufficient for the card but omit image fields.
      // Fetch the canonical document in the background so opening Edit never loses
      // a logo merely because the summary arrived first.
      try {
        var _logoDb = window.FirestoreDB;
        if (_logoDb && typeof _logoDb.loadTournamentById === 'function' && !window._editLogoHydrating) {
          window._editLogoHydrating = String(tId);
          _logoDb.loadTournamentById(tId).then(function (_fullLogoTournament) {
            if (!_fullLogoTournament || window._logoRemovalRequested || String((document.getElementById('edit-tournament-id') || {}).value || '') !== String(tId)) return;
            var _fullLogo = (typeof window._tourLogoSrc === 'function')
              ? window._tourLogoSrc(_fullLogoTournament)
              : (_fullLogoTournament.logoUrl || _fullLogoTournament.logoData || '');
            if (!_fullLogo) return;
            var _logoInput = document.getElementById('tourn-logo-data');
            if (_logoInput) _logoInput.value = _fullLogo;
            if (typeof window._applyTournamentLogo === 'function') window._applyTournamentLogo(_fullLogo);
          }).catch(function () {}).then(function () { window._editLogoHydrating = ''; });
        }
      } catch (_logoHydrateErr) {}
    }
    // Restore lock state
    window._logoLocked = !!t.logoLocked;
    document.getElementById('tourn-logo-locked').value = t.logoLocked ? '1' : '';
    var lockBtn = document.getElementById('btn-logo-lock');
    if (lockBtn) {
      lockBtn.textContent = window._logoLocked ? '🔒' : '🔓';
      lockBtn.style.border = window._logoLocked ? '1px solid rgba(251,191,36,0.4)' : '1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1))';
      lockBtn.style.background = window._logoLocked ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.05)';
      lockBtn.style.color = window._logoLocked ? '#fbbf24' : 'var(--text-muted)';
    }
    const venueAccessStored = t.venueAccess || '';
    document.getElementById('tourn-venue-access').value = venueAccessStored;
    window._applyVenueAccessUI(venueAccessStored ? venueAccessStored.split(',') : []);
    // Show venue info with address and map link
    const infoEl = document.getElementById('venue-osm-info');
    if (infoEl && t.venue && t.venueLat && t.venueLon) {
      const mapsUrl = t.venuePlaceId
        ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(t.venue) + '&query_place_id=' + t.venuePlaceId
        : 'https://www.google.com/maps/search/?api=1&query=' + t.venueLat + ',' + t.venueLon;
      var addrText = t.venueAddress || t.venue;
      infoEl.style.display = 'flex';
      infoEl.innerHTML = '<span style="display:flex; flex-direction:column; gap:2px;">' +
        '<span style="font-weight:500; color:var(--sp-c-e2e8f0,#e2e8f0);">📍 ' + (t.venue || '') + '</span>' +
        '<span style="color:var(--sp-c-94a3b8,#94a3b8); font-size:0.7rem;">' + addrText + '</span>' +
        '</span>' +
        ' &nbsp;<a href="' + mapsUrl + '" target="_blank" title="Ver no mapa" style="color:var(--sp-c-818cf8,#818cf8); text-decoration:none; font-size:1.1rem; line-height:1; flex-shrink:0;">🗺️</a>';
    } else if (infoEl) {
      infoEl.style.display = 'none';
      infoEl.innerHTML = '';
    }
    document.getElementById('tourn-court-count').value = t.courtCount || 1;
    var _waitlistToggle = document.getElementById('waitlist-enabled');
    var _waitlistSize = document.getElementById('waitlist-capacity');
    if (_waitlistToggle) _waitlistToggle.checked = t.waitlistEnabled === undefined
      ? Number(t.waitlistCapacity) > 0 : !!t.waitlistEnabled;
    if (_waitlistSize && t.waitlistCapacity !== undefined && t.waitlistCapacity !== null) _waitlistSize.value = t.waitlistCapacity;
    if (typeof window._syncWaitlistConfig === 'function') window._syncWaitlistConfig();
    document.getElementById('tourn-court-names').value = t.courtNames ? t.courtNames.join(', ') : '';
    document.getElementById('tourn-call-time').value = t.callTime != null ? t.callTime : 5;
    document.getElementById('tourn-warmup-time').value = t.warmupTime != null ? t.warmupTime : 5;
    document.getElementById('setup-first-round-only').checked = (t.setupScope || t.superEightSetupScope || 'first_round') !== 'every_game';
    document.getElementById('tourn-game-duration').value = t.gameDuration || 30;
    window._onCourtCountChange();

    // GSM scoring config
    if (t.scoring) {
      document.getElementById('gsm-type').value = t.scoring.type || 'simple';
      document.getElementById('gsm-setsToWin').value = t.scoring.setsToWin || 1;
      document.getElementById('gsm-gamesPerSet').value = t.scoring.gamesPerSet || 6;
      document.getElementById('gsm-tiebreakEnabled').value = t.scoring.tiebreakEnabled || false;
      document.getElementById('gsm-tiebreakPoints').value = t.scoring.tiebreakPoints || 7;
      document.getElementById('gsm-tiebreakMargin').value = t.scoring.tiebreakMargin || 2;
      var legacyTwoPoint = t.scoring.tieRule === 'decider' ? false : (t.scoring.twoPointAdvantage !== undefined ? t.scoring.twoPointAdvantage : Number(t.scoring.tiebreakMargin || 2) >= 2);
      document.getElementById('gsm-twoPointAdvantage').value = t.scoring.twoPointAdvantage != null ? (t.scoring.twoPointAdvantage ? 'true' : 'false') : (legacyTwoPoint ? 'true' : 'false');
      document.getElementById('gsm-setTwoPointAdvantage').value = t.scoring.setTwoPointAdvantage != null ? (t.scoring.setTwoPointAdvantage ? 'true' : 'false') : (legacyTwoPoint ? 'true' : 'false');
      document.getElementById('gsm-tiebreakTwoPointAdvantage').value = t.scoring.tiebreakTwoPointAdvantage != null ? (t.scoring.tiebreakTwoPointAdvantage ? 'true' : 'false') : (legacyTwoPoint ? 'true' : 'false');
      document.getElementById('gsm-tiebreakAt').value = t.scoring.tiebreakAt || '';
      var _trEl = document.getElementById('gsm-tieRule');
      if (_trEl) _trEl.value = t.scoring.tieRule || '';
      document.getElementById('gsm-superTiebreak').value = t.scoring.superTiebreak || false;
      document.getElementById('gsm-superTiebreakPoints').value = t.scoring.superTiebreakPoints || 10;
      document.getElementById('gsm-countingType').value = t.scoring.countingType || 'numeric';
      document.getElementById('gsm-advantageRule').value = t.scoring.advantageRule || false;
      document.getElementById('gsm-fixedSet').value = t.scoring.fixedSet || false;
      document.getElementById('gsm-fixedSetGames').value = t.scoring.fixedSetGames || 6;
      document.getElementById('gsm-customRulesVersion').value = t.scoring.customRulesVersion === 1 ? '1' : '';
      // Update detailed summary display
      if (typeof window._updateGSMSummaryFromHidden === 'function') window._updateGSMSummaryFromHidden();
    }

    // Suíço
    if (t.swissRounds) document.getElementById('suico-rounds').value = t.swissRounds;
    // Suíço draw schedule
    if (t.drawFirstDate) document.getElementById('suico-first-draw-date').value = t.drawFirstDate;
    if (t.drawFirstTime) document.getElementById('suico-first-draw-time').value = t.drawFirstTime;
    if (t.drawIntervalDays) document.getElementById('suico-draw-interval').value = t.drawIntervalDays;
    if (t.drawManual) document.getElementById('suico-manual-draw').checked = t.drawManual;
    // L6.R2.1: agenda repovoada → reavalia o aviso com o estado REAL do torneio editado.
    try { if (typeof window._atualizarAvisoFuso === 'function') window._atualizarAvisoFuso(); } catch (_e) {}

    // Liga: desde a etapa 8, só o contrato `liga*` chega à interface.
    var _nps = t.ligaNewPlayerScore;
    var _inact = t.ligaInactivity;
    var _inactX = t.ligaInactivityX;
    var _season = t.ligaSeasonMonths;

    // NPS: activate correct button
    if (_nps) {
      var _npsBtn = document.querySelector('#liga-nps-buttons .liga-nps-btn[data-value="' + _nps + '"]');
      if (_npsBtn) window._selectLigaNps(_npsBtn);
    }
    // Inactivity: activate correct button
    if (_inact) {
      var _inactBtn = document.querySelector('#liga-inact-buttons .liga-inact-btn[data-value="' + _inact + '"]');
      if (_inactBtn) window._selectLigaInact(_inactBtn);
    }
    if (_inactX) document.getElementById('liga-inactivity-x').value = _inactX;
    // v2.6.56: toggle "Inscrições abertas durante a temporada" removido — ligaOpenEnrollment
    // agora vem de "Inscrições durante a fase" (derivado no save).
    // v2.6.29: liga-playoff-toggle removido (fase final → construtor de fases).

    // v0.14.52: Temporada + Equilibrado toggles
    var _seasonLoad = document.getElementById('liga-season-toggle');
    if (_seasonLoad) _seasonLoad.checked = (t.temporada !== false);
    var _balLoad = document.getElementById('liga-balanced-toggle');
    if (_balLoad) _balLoad.checked = (t.equilibrado !== false);
    // v2.7.38: permitir auto-desativação (default true).
    var _adLoad = window._allowSelfDeactEl();
    if (_adLoad) _adLoad.checked = (t.allowSelfDeactivation !== false);
    if (t.clusterSize) {
      var _clusterLoad = document.getElementById('liga-cluster-size');
      if (_clusterLoad) _clusterLoad.value = t.clusterSize;
    }
    // Proporção da FASE (fallback no topo). Torneio antigo sem nada gravado é RESOLVIDO pro
    // default 50/50 na pintura — não existe mais estado "sem regra". Ver _ctPaintRatio.
    (function () {
      var _rEl = document.getElementById('gender-ratio');
      if (!_rEl) return;
      var _cur = (typeof window._ratioStored === 'function') ? window._ratioStored(t, 0) : '';
      _rEl.value = _cur || '';
      var _en = document.getElementById('gender-ratio-enabled');
      if (_en) _en.checked = t.genderRatioDisabled !== true;
      var _lk = document.getElementById('gender-ratio-lock');
      if (_lk) _lk.checked = (typeof window._ratioIsLocked === 'function') ? window._ratioIsLocked(t) : true;
      // Editando: dá pra saber os gêneros de quem já entrou — é o que faz a seção sumir num
      // torneio só de mulheres. Na criação isto fica `null` e a seção aparece.
      window._ctRatioGeneros = (typeof window._ratioGenerosDoTorneio === 'function')
        ? window._ratioGenerosDoTorneio(t) : null;
      if (typeof window._ctPaintRatio === 'function') window._ctPaintRatio();
    })();
    if (t.balanceBy) {
      var _balBtn = document.querySelector('#liga-balance-buttons .liga-balance-btn[data-value="' + t.balanceBy + '"]');
      if (_balBtn) window._selectLigaBalance(_balBtn);
    }
    if (typeof window._onLigaBalancedToggle === 'function') window._onLigaBalancedToggle();

    // Agendamento (drawFirstDate/Time/IntervalDays/Manual): restaurado pelo format2 a partir
    // de t.fmt2 (_f2MountInEditForm) — os campos legados escondidos de Liga foram extirpados.
    // Liga round format (derive from drawMode, keep hidden field in sync)
    if (t.ligaRoundFormat) {
      var _rfEl = document.getElementById('liga-round-format');
      if (_rfEl) _rfEl.value = t.ligaRoundFormat;
    }
    // Restore round-robin mode and turno count
    if (t.ligaDrawMode === 'round_robin') {
      var _rrBtn = document.getElementById('btn-draw-mode-rr');
      if (_rrBtn) { _rrBtn.style.display = ''; window._selectDrawMode(_rrBtn); }
      var _turnosEl = document.getElementById('liga-turnos');
      if (_turnosEl && t.ligaTurnos) _turnosEl.value = t.ligaTurnos;
    }

    // Elim settings
    var _ertEl = document.getElementById('elim-ranking-type'); if (_ertEl) _ertEl.value = t.elimRankingType || 'individual';

    // Grupos
    if (t.gruposCount) document.getElementById('grupos-count').value = t.gruposCount;
    if (t.gruposClassified) document.getElementById('grupos-classified').value = t.gruposClassified;
    var _eqEl = document.getElementById('grupos-equal-only'); if (_eqEl) _eqEl.checked = !!t.gruposEqualOnly;
    var _svEl = document.getElementById('grupos-seed-vip'); if (_svEl) _svEl.checked = !!t.gruposSeedVip; // v3.1.11
    var _scEl = document.getElementById('grupos-seed-category'); if (_scEl) _scEl.checked = !!t.gruposSeedCategory; // v3.1.12

    // v4.4.x (Camada 2): a estrutura de fases é restaurada pelo format2 a partir de t.fmt2
    // (_f2MountInEditForm lê tourn.fmt2). Aqui só populamos o nome custom da Fase 1 (espelho
    // top-level) pra que um re-save não apague o nome.
    var _p0 = (Array.isArray(t.phases) && t.phases[0]) ? t.phases[0] : {};
    window._phase1Name = _p0.name || t.phase1Name || '';
    var _p1NameInput = document.getElementById('phase1-name');
    if (_p1NameInput) _p1NameInput.value = window._phase1Name || '';
    var _rankingPrimaryEl = document.getElementById('ranking-primary');
    if (_rankingPrimaryEl) window._setRankingPrimary(['games_diff', 'wins', 'points'].indexOf(t.rankingPrimary) >= 0 ? t.rankingPrimary : 'points');
    var _rankingStartedWarning = document.getElementById('ranking-started-warning');
    if (_rankingStartedWarning) _rankingStartedWarning.style.display = window._tournamentHasDraw(t) ? 'block' : 'none';

    // Restore tiebreaker order + excluded box (v2.2.47)
    {
      const tbList = document.getElementById('tiebreaker-list');
      const tbExcl = document.getElementById('tiebreaker-excluded-list');
      if (tbList && tbExcl) {
        // mapa de todos os <li> por chave (em qualquer um dos boxes)
        var _allTbItems = {};
        Array.prototype.slice.call(document.querySelectorAll('#tiebreaker-list li, #tiebreaker-excluded-list li')).forEach(function(li) {
          if (li.dataset.tb) _allTbItems[li.dataset.tb] = li;
        });
        // 1) ativos na ordem salva
        if (Array.isArray(t.tiebreakers)) {
          // [] significa nenhum critério; o HTML nasce com sugestões ativas.
          Object.keys(_allTbItems).forEach(function(key) {
            var item = _allTbItems[key];
            tbExcl.appendChild(item);
            if (window._tbUpdateRowControls) window._tbUpdateRowControls(item);
          });
          t.tiebreakers.forEach(function(tb) {
            var item = _allTbItems[tb];
            if (item) { tbList.appendChild(item); if (window._tbUpdateRowControls) window._tbUpdateRowControls(item); }
          });
        }
        // 2) excluídos salvos (se houver) pro box de não considerados
        if (Array.isArray(t.tiebreakersExcluded)) {
          t.tiebreakersExcluded.forEach(function(tb) {
            var item = _allTbItems[tb];
            if (item) { tbExcl.appendChild(item); if (window._tbUpdateRowControls) window._tbUpdateRowControls(item); }
          });
        }
        // 3) garante exclusividade idade (caso dados antigos tragam ambos ativos)
        if (tbList.querySelector('li[data-tb="antiguidade"]') && tbList.querySelector('li[data-tb="juventude"]') && window._tbNormalizeAge) {
          window._tbNormalizeAge('antiguidade');
        }
      }
    }

    // Restore Advanced Scoring config
    if (t.advancedScoring && t.advancedScoring.categories) {
      var _advEnEl = document.getElementById('adv-scoring-enabled');
      if (_advEnEl) {
        _advEnEl.checked = !!t.advancedScoring.enabled;
        window._onAdvScoringToggle();
      }
      // v2.3.12: restaura o toggle de placar ao vivo (default true)
      var _applyLiveLoad = document.getElementById('adv-apply-live');
      if (_applyLiveLoad) _applyLiveLoad.checked = (t.advancedScoring.applyLiveScoring !== false);
      // v2.3.13: reflete o estado do toggle mestre nos 2 toggles do Grupo B
      if (typeof window._onAdvApplyLiveToggle === 'function') window._onAdvApplyLiveToggle();
      Object.keys(t.advancedScoring.categories).forEach(function(key) {
        var row = document.querySelector('#adv-scoring-body .adv-row[data-adv-key="' + key + '"]');
        if (!row) return;
        var cfg = t.advancedScoring.categories[key] || {};
        var en = row.querySelector('.adv-enabled');
        var val = row.querySelector('.adv-value');
        if (en && typeof cfg.enabled === 'boolean') en.checked = cfg.enabled;
        if (val && typeof cfg.value === 'number') val.value = cfg.value;
      });
    }

    // v1.15.25: rigor da inscrição (default casual pra torneios antigos sem o campo)
    if (typeof window._setRigorFromValue === 'function') window._setRigorFromValue(window._enrollmentRigor?.(t) || t.rigor || 'casual', !!t.enrollmentRigor);
    // v1.15.31: informações exigidas
    var _rr = t.rigorRequire || {};
    [['rigor-req-gender', _rr.gender], ['rigor-req-category', _rr.category], ['rigor-req-age', _rr.age], ['rigor-req-history', _rr.history]].forEach(function (p) {
      var el = document.getElementById(p[0]); if (el) el.checked = !!p[1];
    });

    // Categorias (gênero + habilidade + idade)
    if (t.genderCategories && t.genderCategories.length > 0) {
      document.getElementById('tourn-gender-categories').value = t.genderCategories.join(',');
      window._applyGenderCatUI(t.genderCategories);
    }
    if (t.skillCategories && t.skillCategories.length > 0) {
      // v1.2.1-beta: use new pills+custom loader
      if (typeof window._loadSkillCategoriesFromArray === 'function') {
        window._loadSkillCategoriesFromArray(t.skillCategories);
      } else {
        // fallback (shouldn't trigger — helper is defined in same file)
        document.getElementById('tourn-skill-categories').value = t.skillCategories.join(', ');
      }
    }
    // v1.2.0-beta: load age categories
    if (t.ageCategories && t.ageCategories.length > 0) {
      var _ageHidden = document.getElementById('tourn-age-categories');
      if (_ageHidden) _ageHidden.value = t.ageCategories.join(',');
      if (typeof window._applyAgeCatUI === 'function') window._applyAgeCatUI(t.ageCategories);
    }
    // v2.1.80: load custom categories
    if (typeof window._loadCustomCategoriesFromArray === 'function') {
      window._loadCustomCategoriesFromArray(t.customCategories || []);
    }
    var _catCapEdit = document.getElementById('tourn-max-per-category');
    if (_catCapEdit && t.maxParticipantsPerCategory) _catCapEdit.value = t.maxParticipantsPerCategory;
    var _catMapEdit = document.getElementById('tourn-max-by-category');
    var _catCustomEdit = document.getElementById('tourn-custom-category-capacity');
    var _savedCatMap = t.maxParticipantsByCategory && typeof t.maxParticipantsByCategory === 'object' ? t.maxParticipantsByCategory : {};
    var _excludedCatEdit = document.getElementById('tourn-excluded-categories');
    var _savedExcludedCats = Array.isArray(t.excludedCategories) ? t.excludedCategories : [];
    if (_excludedCatEdit) _excludedCatEdit.value = JSON.stringify(_savedExcludedCats);
    if (_catMapEdit) _catMapEdit.value = JSON.stringify(_savedCatMap);
    if (_catCustomEdit) _catCustomEdit.checked = Object.keys(_savedCatMap).length > 0 || _savedExcludedCats.length > 0;
    window._categoryCapacityLoadGuard = { total: Number(t.maxParticipants) || 0, categories: (t.combinedCategories || []).slice() };
    window._updateCategoryPreview();
    // Legado com total exato ganha a leitura por categoria; se não for exato,
    // preserva-se o total antigo e pede-se uma decisão explícita do organizador.
    if (typeof window._syncCategoryCapacity === 'function') window._syncCategoryCapacity({ deriveFromTotal: true });
    window._renderRegistrationPrices(_regSettingsEdit && _regSettingsEdit.pricing);

    window._onFormatoChange();
    window._onLigaInactivityChange();
    window._updateRegDateVisibility();
    window._recalcDuration();
    // v1.3.13-beta: navega pra rota #novo-torneio. Pre-population já rolou
    // acima — renderCreateTournamentPage move .modal pro view-container
    // preservando valores. Post-init (GSM, places, venue map) roda lá.
    // v4.4.17: skipNav=true quando a repopulação vem do próprio render (refresh
    // com #novo-torneio/<tId>) — evita re-navegar/loopar.
    if (!skipNav) {
      if (typeof window._navigateToCreateTournament === 'function') {
        window._navigateToCreateTournament(tId);
      } else {
        openModal('modal-create-tournament');
      }
    }
    if (typeof window._refreshTemplateBtn === 'function') window._refreshTemplateBtn();
    window.ScoreplaceFormOverview?.refresh(document.getElementById('form-create-tournament'));
    window._captureTournamentEditorBaseline();
    window.ScoreplaceFormOverview?.capture(document.getElementById('form-create-tournament'));
    window._tournamentEditorBaselineNeedsFormat = true;
    return true;
  };

  // Leitura canônica compartilhada por todos os botões e por deep-link. O token
  // descarta respostas atrasadas depois que a pessoa sai da rota.
  window._openEditTournamentFresh = function (tId, options) {
    options = options || {};
    var id = String(tId || '');
    if (!id || typeof window._ensureTournamentLoaded !== 'function') return false;
    var target = '#novo-torneio/' + id;
    var sourceHash = window.location.hash || '#dashboard';
    var loading = '__loading__:' + id;
    if (window._editRouteFreshId === loading) return true;
    var token = (Number(window._editRouteLoadToken) || 0) + 1;
    window._editRouteLoadToken = token;
    window._editRouteFreshId = loading;
    window._editRouteLoadedTournament = null;
    window._activeEditRouteId = '';
    if (typeof window._showLoading === 'function') window._showLoading('Carregando configuração do torneio…');
    if (!options.fromRoute && typeof window.showNotification === 'function') {
      window.showNotification('Carregando torneio', 'Abrindo a edição com os dados completos…', 'info');
    }
    window._ensureTournamentLoaded(id, function (loaded) {
      if (window._editRouteLoadToken !== token || window._editRouteFreshId !== loading) return;
      if ((options.fromRoute && window.location.hash !== target) ||
          (!options.fromRoute && window.location.hash !== sourceHash && window.location.hash !== target)) {
        window._editRouteFreshId = '';
        window._editRouteLoadedTournament = null;
        if (typeof window._hideLoading === 'function') window._hideLoading();
        return;
      }
      if (!loaded || String(loaded.id || id) !== id) {
        window._editRouteFreshId = '';
        window._editRouteLoadedTournament = null;
        if (typeof window._hideLoading === 'function') window._hideLoading();
        if (options.container && options.container.isConnected) {
          options.container.innerHTML = '<div style="padding:3rem;text-align:center;color:var(--sp-c-f87171,#f87171);">Não foi possível carregar a configuração do torneio.</div>';
        }
        if (window._phaseGridCutEdit?.id===id) delete window._phaseGridCutEdit;
        if (typeof window.showNotification === 'function') window.showNotification('Não consegui abrir a edição', 'Atualize a página e tente de novo.', 'warning');
        return;
      }
      window._editRouteLoadedTournament = { id: id, tournament: loaded };
      window._editRouteFreshId = id;
      if (options.fromRoute) {
        if (typeof window.initRouter === 'function') window.initRouter();
      } else if (typeof window._navigateToCreateTournament === 'function') {
        window._navigateToCreateTournament(id);
      }
    }, true);
    return true;
  };

  if (!window._editRouteHashCleanupInstalled) {
    window._editRouteHashCleanupInstalled = true;
    window.addEventListener('hashchange', function () {
      var cutEdit=window._phaseGridCutEdit;
      if (cutEdit && window.location.hash!=='#novo-torneio/'+cutEdit.id) delete window._phaseGridCutEdit;
      var pending = window._editRouteLoadedTournament;
      var id = pending && pending.id || String(window._editRouteFreshId || '').replace(/^__loading__:/, '');
      if (!id || window.location.hash === '#novo-torneio/' + id) return;
      window._editRouteLoadToken = (Number(window._editRouteLoadToken) || 0) + 1;
      window._editRouteFreshId = '';
      window._editRouteLoadedTournament = null;
      window._activeEditRouteId = '';
      if (typeof window._hideLoading === 'function') window._hideLoading();
    });
  }

  // NOTE: btn-create-tournament não existe no HTML.
  // A criação é feita via btn-create-tournament-in-box (dashboard.js) → #escolher-preset → main.js.
  // Bloco de dead code removido em v0.2.4-alpha.

  // ── v2.4.11: Engine de reconciliação de edição — TROCA DE PONTUAÇÃO ──────────
  // Princípio do dono: editar config NUNCA bloqueia. Aceita, recalcula o derivado
  // e regrava como se sempre fosse assim, preservando o histórico (jogos jogados,
  // V/D, classificados). Antes de aplicar uma troca de pontuação num torneio que
  // já tem resultados, mostra "vai ficar assim" + Aplicar / Manter anterior.
  // (Standings já recalculam pontos ao vivo de m.winner — V/D/pontos preservados;
  // só o desempate por sets/games muda. Jogo sem sets contribui 0 nesses critérios,
  // sem corromper nem travar — verificado em bracket-logic _accumulateGSM.)
  window._scoringIsSets = function(s) { return !!(s && s.type && s.type !== 'simple'); };

  window._readScoringFromForm = function() {
    var g = function(id) { var e = document.getElementById(id); return e ? e.value : undefined; };
    if (g('gsm-type') === undefined) return null; // form de GSM não está no DOM
    return {
      type: g('gsm-type') || 'simple',
      setsToWin: parseInt(g('gsm-setsToWin')) || 1,
      gamesPerSet: parseInt(g('gsm-gamesPerSet')) || 6,
      tiebreakEnabled: g('gsm-tiebreakEnabled') === 'true',
      tiebreakPoints: parseInt(g('gsm-tiebreakPoints')) || 7,
      tiebreakMargin: parseInt(g('gsm-tiebreakMargin')) || 2,
      twoPointAdvantage: g('gsm-twoPointAdvantage') !== 'false',
      setTwoPointAdvantage: g('gsm-setTwoPointAdvantage') !== 'false',
      tiebreakTwoPointAdvantage: g('gsm-tiebreakTwoPointAdvantage') !== 'false',
      // regra do TB: 'g-1' (5-5→6-5) ou 'g' (6-6→7-6); vazio = default do esporte (_sportTiebreakAt)
      tiebreakAt: g('gsm-tiebreakAt') || undefined,
      tieRule: g('gsm-tieRule') || undefined,
      superTiebreak: g('gsm-superTiebreak') === 'true',
      superTiebreakPoints: parseInt(g('gsm-superTiebreakPoints')) || 10,
      countingType: g('gsm-countingType') || 'numeric',
      advantageRule: g('gsm-advantageRule') === 'true',
      fixedSet: g('gsm-fixedSet') === 'true',
      ...(g('gsm-customRulesVersion') === '1' ? { customRulesVersion: 1 } : {}),
    fixedSetGames: parseInt(g('gsm-fixedSetGames')) || 6
    };
  };

  window._writeScoringToForm = function(s) {
    if (!s) return;
    var set = function(id, v) { var e = document.getElementById(id); if (e) e.value = String(v); };
    set('gsm-type', s.type || 'simple');
    set('gsm-setsToWin', s.setsToWin != null ? s.setsToWin : 1);
    set('gsm-gamesPerSet', s.gamesPerSet != null ? s.gamesPerSet : 6);
    set('gsm-tiebreakEnabled', s.tiebreakEnabled ? 'true' : 'false');
    set('gsm-tiebreakPoints', s.tiebreakPoints != null ? s.tiebreakPoints : 7);
    set('gsm-tiebreakMargin', s.tiebreakMargin != null ? s.tiebreakMargin : 2);
    set('gsm-twoPointAdvantage', s.twoPointAdvantage != null ? (s.twoPointAdvantage ? 'true' : 'false') : (Number(s.tiebreakMargin) === 1 ? 'false' : 'true'));
    var legacyTwoPoint = s.twoPointAdvantage != null ? s.twoPointAdvantage : Number(s.tiebreakMargin) !== 1;
    set('gsm-setTwoPointAdvantage', s.setTwoPointAdvantage != null ? s.setTwoPointAdvantage : legacyTwoPoint);
    set('gsm-tiebreakTwoPointAdvantage', s.tiebreakTwoPointAdvantage != null ? s.tiebreakTwoPointAdvantage : legacyTwoPoint);
    set('gsm-superTiebreak', s.superTiebreak ? 'true' : 'false');
    set('gsm-superTiebreakPoints', s.superTiebreakPoints != null ? s.superTiebreakPoints : 10);
    set('gsm-countingType', s.countingType || 'numeric');
    set('gsm-advantageRule', s.advantageRule ? 'true' : 'false');
    set('gsm-fixedSet', s.fixedSet ? 'true' : 'false');
    set('gsm-fixedSetGames', s.fixedSetGames != null ? s.fixedSetGames : 6);
    set('gsm-customRulesVersion', s.customRulesVersion === 1 ? '1' : '');
    set('gsm-tiebreakAt', s.tiebreakAt || '');
    set('gsm-tieRule', s.tieRule || '');
  };

  window._scoringMeaningfullyChanged = function(o, n) {
    o = o || {}; n = n || {};
    // 2.0.2: 'tiebreakAt' e 'tieRule' entram na lista — sem eles a escolha do empate
    // (5-5/6-6/7-7 · prorrogar/tie-break) não viajava com o formato.
    var keys = ['type','setsToWin','gamesPerSet','tiebreakEnabled','tiebreakPoints','tiebreakMargin','twoPointAdvantage','setTwoPointAdvantage','tiebreakTwoPointAdvantage','superTiebreak','superTiebreakPoints','countingType','advantageRule','fixedSet','fixedSetGames','tiebreakAt','tieRule','customRulesVersion'];
    return keys.some(function(k) { return String(o[k] == null ? '' : o[k]) !== String(n[k] == null ? '' : n[k]); });
  };

  window._tournamentPlayedMatches = function(t) {
    var played = [];
    var scan = function(m) { if (m && m.winner && m.winner !== 'BYE' && !m.isBye && !m.isSitOut) played.push(m); };
    if (typeof window._collectAllMatches === 'function') {
      window._collectAllMatches(t).forEach(scan);
    } else {
      (t.matches || []).forEach(scan);
      (t.rounds || []).forEach(function(r) { (r.matches || []).forEach(scan); });
      (t.groups || []).forEach(function(g) { if (g && Array.isArray(g.matches)) g.matches.forEach(scan); });
    }
    return played;
  };

  window._scoringReconcileImpact = function(t, oldS, newS) {
    var played = window._tournamentPlayedMatches(t);
    var oldSets = window._scoringIsSets(oldS), newSets = window._scoringIsSets(newS);
    var noSetData = 0;
    if (newSets) {
      played.forEach(function(m) { if (!(Array.isArray(m.sets) && m.sets.length > 0)) noSetData++; });
    }
    return {
      playedCount: played.length,
      paradigm: (!oldSets && newSets) ? 'toSets' : (oldSets && !newSets ? 'toSimple' : 'same'),
      noSetDataCount: noSetData
    };
  };

  window._showScoringChangePreview = function(t, oldS, newS, impact, onApply, onRevert, onCancel) {
    var modalId = 'modal-scoring-reconcile';
    var old = document.getElementById(modalId); if (old) old.remove();
    var esc = window._safeHtml || function(x){ return x; };
    var lines = '';
    lines += '<li style="margin-bottom:6px;"><b>Vencedores, vitórias/derrotas e pontos não mudam.</b> O histórico dos ' + impact.playedCount + ' jogo(s) já disputado(s) é preservado.</li>';
    lines += '<li style="margin-bottom:6px;">Os critérios de <b>desempate</b> (saldo de sets/games) são recalculados pela nova regra.</li>';
    if (impact.paradigm === 'toSets' && impact.noSetDataCount > 0) {
      lines += '<li style="margin-bottom:6px;color:var(--sp-c-fbbf24,#fbbf24);">⚠️ ' + impact.noSetDataCount + ' jogo(s) foram lançados como <b>placar simples</b> (sem sets). Eles continuam contando o resultado, mas <b>não entram</b> nos critérios de desempate por sets/games. Não dá pra convertê-los em sets — ficam como estão.</li>';
    }
    var html =
      '<div class="modal-overlay active" id="' + modalId + '" style="display:flex;align-items:center;justify-content:center;z-index:10045;">' +
      '<div class="modal" style="max-width:440px;width:92%;background:var(--bg-card,#1a2235);color:var(--text-main,#fff);border-radius:15px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,0.45);box-sizing:border-box;">' +
        '<h2 style="margin:0 0 6px;font-size:1.12rem;">⚙️ Mudança no sistema de pontuação</h2>' +
        '<p style="margin:0 0 12px;opacity:0.82;font-size:0.9rem;">Vai ficar assim:</p>' +
        '<ul style="margin:0 0 16px;padding-left:1.1rem;font-size:0.88rem;line-height:1.5;">' + lines + '</ul>' +
        '<div style="display:flex;flex-direction:column;gap:9px;">' +
          '<button class="btn btn-primary" id="scoring-rec-apply" style="cursor:pointer;">Aplicar nova pontuação</button>' +
          '<button class="btn btn-outline" id="scoring-rec-revert" style="cursor:pointer;">Manter a pontuação anterior</button>' +
          '<button class="btn btn-ghost" id="scoring-rec-cancel" style="cursor:pointer;opacity:0.8;">Voltar a editar</button>' +
        '</div>' +
      '</div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
    var close = function() { var m = document.getElementById(modalId); if (m) m.remove(); };
    document.getElementById('scoring-rec-apply').addEventListener('click', function() { close(); onApply(); });
    document.getElementById('scoring-rec-revert').addEventListener('click', function() { close(); onRevert(); });
    document.getElementById('scoring-rec-cancel').addEventListener('click', function() { close(); if (onCancel) onCancel(); });
  };

  // Retorna true se mostrou o preview (e o save deve abortar e esperar a decisão).
  window._maybeShowScoringReconcile = function(t) {
    if (!t) return false;
    var newS = window._readScoringFromForm();
    if (!newS) return false;
    var oldS = t.scoring || { type: 'simple' };
    if (!window._scoringMeaningfullyChanged(oldS, newS)) return false;
    var impact = window._scoringReconcileImpact(t, oldS, newS);
    if (impact.playedCount === 0) return false; // sem resultados → nada a preservar, aplica direto
    window._showScoringChangePreview(t, oldS, newS, impact,
      function onApply() { window._scoringReconcileConfirmed = true; window._saveTournamentClickHandler(); },
      function onRevert() { window._writeScoringToForm(oldS); window._scoringReconcileConfirmed = true; window._saveTournamentClickHandler(); },
      function onCancel() { window._logoRemovalRequested = false; window._coverModeChosenByUser = false; window._coverRemovalRequested = false; }
    );
    return true;
  };

  // v4.4.56: _writeFormatToForm / _showFormatChangePreview / _maybeShowFormatReconcile
  // (o diálogo "🔀 Mudança de formato") REMOVIDOS — pedido do dono. A trava de fase do
  // format2 já garante que não há edição incompatível a reconciliar.

  // v1.4.20-beta: expose handler on window so _renderCreateTournamentHeader can
  // re-attach it after each host.innerHTML call (innerHTML destroys the old element
  // and its listener — the new btn-save-tournament needs a fresh attachment).
  // Sorteio automático COM data/hora futura marcada no formulário?
  /* ── L6.R2.1 · O AVISO DE FUSO INDETERMINADO ──────────────────────────────────────────
   * Só aparece quando o organizador LIGOU o sorteio automático (formato com agenda, toggle
   * manual desmarcado e data marcada) E nenhuma das fontes PERMITIDAS resolve o fuso.
   * ⛔ Não bloqueia nada: o sorteio manual segue disponível. ⛔ Não inventa fuso: nem do
   * aparelho, nem do servidor, nem UTC, nem −03:00. E, enquanto ele estiver aceso, a tela
   * NÃO afirma que o automático está agendado — porque não está.
   * A resposta vem do espelho de `agenda-core` em `_venueGeo` (ver a nota lá sobre por que
   * o espelho existe e qual gate o mantém honesto). */
  function _estadoDoFusoNoForm() {
    var v = function (id) { var e = document.getElementById(id); return e ? (e.value || '') : ''; };
    var t = {
      venueLat: (window._venueGeo ? window._venueGeo.latitude(v('tourn-venue-lat')) : null),
      venueLon: (window._venueGeo ? window._venueGeo.longitude(v('tourn-venue-lon')) : null),
      venueCity: v('tourn-venue-city'),
      venueAddress: v('tourn-venue-address'),
      venue: v('tourn-venue')
    };
    var cu = (window.AppStore && window.AppStore.currentUser) || null;
    var perfil = cu ? { timeZone: cu.timeZone, city: cu.city, cidade: cu.cidade, state: cu.state } : null;
    if (!window._venueGeo || typeof window._venueGeo.resolverFuso !== 'function') return { tz: null, indefinido: false };
    var r = window._venueGeo.resolverFuso(t, perfil);
    return { tz: r.tz || null, fonte: r.fonte || null, indefinido: !r.tz };
  }

  /* Recalcula sozinho quando qualquer coisa que ALIMENTA a decisão muda. Delegação no
   * documento (instalada uma vez) porque o formulário é re-renderizado: listener presigido
   * a elemento morreria no próximo render, e o aviso ficaria congelado — a armadilha de
   * [[feedback_montagem_preguicosa_mata_o_clique]]. */
  var _AVISO_IDS = ['suico-manual-draw', 'liga-draw-manual', 'suico-draw-manual',
    'suico-first-draw-date', 'liga-first-draw-date', 'suico-first-draw-time',
    'liga-first-draw-time', 'tourn-venue'];
  if (typeof document !== 'undefined' && !window._avisoFusoLigado) {
    window._avisoFusoLigado = true;
    ['change', 'input'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        var id = e && e.target && e.target.id;
        if (!id || _AVISO_IDS.indexOf(id) === -1) return;
        try { window._atualizarAvisoFuso(); } catch (_e) {}
      }, true);
    });
  }

  window._atualizarAvisoFuso = function () {
    var box = document.getElementById('aviso-fuso-indeterminado');
    if (!box) return false;
    var ligado = false;
    try { ligado = _autoDrawAgendadoNoForm(); } catch (e) { ligado = false; }
    var st = _estadoDoFusoNoForm();
    var mostrar = !!(ligado && st.indefinido);
    box.style.display = mostrar ? 'block' : 'none';
    return mostrar;
  };

  function _autoDrawAgendadoNoForm() {
    function val(id) { var e = document.getElementById(id); return e ? (e.value || '') : ''; }
    function chk(id) { var e = document.getElementById(id); return !!(e && e.checked); }
    // JÁ SORTEADO não pergunta nada (pedido do dono, 31/jul): a tela existe pro sorteio
    // que ainda VAI acontecer sozinho. Com chave na mesa, a escolha vira ajuste — e o
    // lugar dela é o toggle "Sorteio equilibrado" do próprio formulário.
    var _eid = (document.getElementById('edit-tournament-id') || {}).value || '';
    if (_eid && window.AppStore && Array.isArray(window.AppStore.tournaments)) {
      var _tj = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(_eid); });
      if (_tj && typeof window._tournamentHasDraw === 'function' && window._tournamentHasDraw(_tj)) return false;
    }
    var manual = chk('liga-draw-manual') || chk('suico-draw-manual') || chk('suico-manual-draw');
    if (manual) return false;
    var data = val('suico-first-draw-date') || val('liga-first-draw-date');
    if (!data) return false;
    var hora = val('suico-first-draw-time') || val('liga-first-draw-time') || '00:00';
    var partes = String(data).split('-'), hm = String(hora).split(':');
    if (partes.length < 3) return false;
    var quando = new Date(+partes[0], (+partes[1]) - 1, +partes[2], +(hm[0] || 0), +(hm[1] || 0));
    return quando.getTime() > Date.now();      // só quando o sorteio ainda vai acontecer
  }

  // A TELA É A APROVADA: "⚖️ Sorteio de duplas" (window._showDrawBalanceOverlay, em
  // tournaments-draw.js) — a MESMA do sorteio manual. Aqui ela abre no SALVAR só porque
  // o sorteio automático acontece sozinho na data marcada e não há outra hora de
  // perguntar. Uma decisão, uma tela: nunca criar outra pra isso.
  function _perguntarEquilibrio(depois) {
    var _seguir = function (equil) { window._drawBalanceChoice = !!equil; window._drawBalanceConfirmed = true; depois(); };
    if (typeof window._showDrawBalanceOverlay !== 'function') { _seguir(true); return; }
    var editId = (document.getElementById('edit-tournament-id') || {}).value || '';
    var t = (editId && window.AppStore && Array.isArray(window.AppStore.tournaments))
      ? window.AppStore.tournaments.find(function (x) { return String(x.id) === String(editId); }) : null;
    // abre no que já está marcado (toggle "Sorteio equilibrado" do formulário, ou o torneio)
    var _tgl = document.getElementById('liga-balanced-toggle');
    var _modo = (_tgl ? _tgl.checked : (!t || t.equilibrado !== false)) ? 'equilibrado' : 'livre';
    var _abrir = function (rows) {
      var currentCfg=window._f2GetConfig?.();
      var basis=Object.assign({},t || {},currentCfg?{fmt2:currentCfg}:{});
      if(window._genderDrawPools && !window._genderDrawPools(basis).length){_seguir(_modo==='equilibrado');return;}
      window._showDrawBalanceOverlay({
        rows: rows, mode: _modo,
        ratio: (t && typeof window._ratioStored === 'function' && window._ratioStored(t)) ||
               (window._GENDER_RATIO_DEFAULT || '25/75'),
        enabled: !t || t.genderRatioDisabled !== true,
        locked: (t && typeof window._ratioIsLocked === 'function') ? window._ratioIsLocked(t) : true,
        subtitle: 'O sorteio vai acontecer sozinho na data marcada — a escolha é agora. Dá pra mudar depois, editando o torneio.',
        emptyText: t ? 'Todos os inscritos já têm gênero definido. ✓'
                     : 'Ainda não há inscritos — a escolha já fica valendo pro sorteio.',
        onConfirm: function (mode, assigned, ratioOpts) {
          // persist:false — quem grava é o próprio salvar, logo em seguida
          if (t) window._applyDrawBalanceChoice(t, mode, assigned,
            { persist: false, ratio: (ratioOpts && ratioOpts.ratio), locked: (ratioOpts && ratioOpts.locked),
              enabled: (ratioOpts && ratioOpts.enabled) });
          _seguir(mode === 'equilibrado');
        },
        onCancel: function () { window._logoRemovalRequested = false; window._coverModeChosenByUser = false; window._coverRemovalRequested = false; }
        // Cancelar = fecha e não salva; o formulário fica como estava.
      });
    };
    // o gênero vem do PERFIL — hidrata antes pra tela só pedir quem realmente falta
    var _rows = function () {
      if (t && typeof window._drawBalanceRows === 'function') window._drawBalanceRows(t, _abrir);
      else _abrir([]);
    };
    if (t && typeof window._hydrateParticipantGenders === 'function') {
      Promise.resolve(window._hydrateParticipantGenders(t)).then(_rows).catch(_rows);
    } else { _rows(); }
  }

  // PROPORÇÃO DE GÊNERO no formulário (caixa dentro da fase).
// ⭐ 2.1: "Sem regra" DEIXOU DE EXISTIR. O dono flagrou que, com o campo vazio, o sorteio
// equilibrava mesmo assim — "estava em sem regra antes de eu mudar e funcionava, o que indica
// que funcionava por outra razão quando essa deveria ser a única razão". A outra razão era o
// _spreadMinorityGender, um segundo motor rodando por fora da proporção. Agora: o default do
// app é 50/50, o slider tem 3 paradas, e o espalhamento só roda no modo DESTRAVADO — a
// proporção passou a ser a única razão. [[project_group_identity_structural_anchor]]
window._ctSetRatio = function (r) {
  var h = document.getElementById('gender-ratio');
  if (h) h.value = r || '';
  // ⛔ NÃO repinta: repintar remontaria o HTML e o slider voltaria pro lugar no meio do arrasto.
  // Quem acompanha o dedo é _ratioSliderMove, no núcleo.
};
window._ctSetRatioLock = function (travada) {
  var c = document.getElementById('gender-ratio-lock');
  if (c) c.checked = !!travada;
};
window._ctSetRatioEnabled = function (enabled) {
  var c = document.getElementById('gender-ratio-enabled');
  if (c) c.checked = !!enabled;
};
// Guarda os gêneros de quem JÁ está inscrito (só existe no editar). `null` = criação;
// a seção só aparece quando a configuração confirma uma disputa mista.
window._ctRatioGeneros = null;
window._ctPaintRatio = function () {
  var mount = document.getElementById('gender-ratio-mount');
  if (!mount) return;
  // A regra de VISIBILIDADE é do núcleo, não daqui: a tela de sorteio precisa da mesma.
  var _gcEl = document.getElementById('tourn-gender-categories');
  var _fake = { genderCategories: String((_gcEl && _gcEl.value) || '').split(',').map(function (v) { return v.trim(); }).filter(Boolean) };
  var _gen = window._ctRatioGeneros;
  var _ver = (typeof window._ratioVisivel === 'function') ? window._ratioVisivel(_fake, null, _gen) : true;

  var h = document.getElementById('gender-ratio');
  if (!_ver) {
    // Categoria de gênero (ou pool de um gênero só) → o sorteio já roda homogêneo: não há
    // proporção a fazer, e gravar uma seria promessa que ninguém cumpre.
    if (h) h.value = '';
    mount.innerHTML = '';
    return;
  }
  // ⭐ Sem "Sem regra": o dono fechou que o default do app é 50/50 e o slider tem 3 paradas.
  // O valor vazio de torneio antigo é RESOLVIDO aqui e gravado — antes ele ficava vazio e o
  // equilíbrio acontecia por outro motor, que foi justamente o que ele flagrou.
  var cur = h ? String(h.value || '') : '';
  if (!cur) { cur = window._GENDER_RATIO_DEFAULT; if (h) h.value = cur; }
  var lk = document.getElementById('gender-ratio-lock');
  var enabledEl = document.getElementById('gender-ratio-enabled');
  mount.innerHTML = window._ratioSliderHtml({
    idp: 'grct', ratio: cur, locked: !lk || lk.checked !== false,
    enabled: !enabledEl || enabledEl.checked !== false,
    onRatio: 'window._ctSetRatio', onLock: 'window._ctSetRatioLock',
    onEnabled: 'window._ctSetRatioEnabled'
  });
};
window._readTournamentBrandingPatch = function(editId) {
  var t = window.AppStore && (window.AppStore.tournaments || []).find(function (item) { return String(item.id) === String(editId); });
  if (!t) return {};
  var patch = {}, read = function (id) { return document.getElementById(id); };
  if (typeof window._readTournamentDateColors === 'function' && window.ScorePlaceDateCard) {
    var dateCard = window.ScorePlaceDateCard;
    var currentColors = window._readTournamentDateColors();
    var normalizedColors = function(value) {
      var colors = dateCard.colors(value);
      colors.typography = colors.typography || Object.assign({}, dateCard.TYPOGRAPHY_DEFAULTS);
      return colors;
    };
    if (JSON.stringify(normalizedColors(currentColors)) !== JSON.stringify(normalizedColors(t.dateCardColors)))
      patch.dateCardColors = currentColors;
  }
  var logo = read('tourn-logo-data');
  var previousLogo = t.logoUrl || t.logoData || '';
  if (logo && logo.value && logo.value !== previousLogo) patch.logoData = logo.value;
  else if (logo && !logo.value && window._logoRemovalRequested && previousLogo) patch.logoData = '';
  var cover = read('tourn-cover-data'), previousCover = t.coverUrl || t.coverPhotoData || '';
  if (cover && cover.value && cover.value !== previousCover) patch.coverPhotoData = cover.value;
  var fields = [
    ['coverMode','tourn-cover-mode','color'], ['coverColor','tourn-cover-color','#1f2937'],
    ['coverGradientColor','tourn-cover-gradient-color','#0f172a'],
    ['coverGradientEnabled','tourn-cover-gradient-enabled',false],
    ['coverGradientAngle','tourn-cover-gradient-angle',135],
    ['coverGradientBalance','tourn-cover-gradient-balance',50],
    ['titleColor','tourn-title-color','#ffffff'], ['logoLocked','tourn-logo-locked',false],
    ['logoShape','tourn-logo-shape','square'], ['logoRadius','tourn-logo-radius',14],
    ['logoAspect','tourn-logo-aspect',1]
  ];
  fields.forEach(function (entry) {
    if (entry[0] === 'coverMode' && previousCover && !window._coverRemovalRequested && !((cover || {}).value || '')) return;
    var el = read(entry[1]); if (!el) return;
    if (!el.value && entry[0] !== 'coverGradientEnabled' && entry[0] !== 'logoLocked') return;
    var value = entry[0] === 'coverGradientEnabled' ? !!el.checked :
      entry[0] === 'logoLocked' ? el.value === '1' :
      ['coverGradientAngle','coverGradientBalance','logoRadius','logoAspect'].indexOf(entry[0]) >= 0 ? Number(el.value) : el.value;
    var old = t[entry[0]] === undefined ? entry[2] : t[entry[0]];
    if (JSON.stringify(value) !== JSON.stringify(old)) patch[entry[0]] = value;
  });
  if (typeof window._coverBlendValue === 'function') {
    var blend = window._coverBlendValue();
    if (blend !== (t.coverGradientBlend == null ? null : t.coverGradientBlend)) patch.coverGradientBlend = blend;
  }
  if (patch.coverMode === 'color' && previousCover && cover && !cover.value && window._coverRemovalRequested) {
    patch.coverPhotoData = '';
    patch._coverRemovalRequested = true;
  }
  return patch;
};
// A comparação usa os valores da ficha e a configuração esportiva normalizada.
// A personalização tem portas próprias e é coordenada depois da gravação principal.
window._tournamentEditorSnapshot = function() {
  var form = document.getElementById('form-create-tournament');
  if (!form) return null;
  var fields = Array.from(form.querySelectorAll('input, select, textarea')).filter(function(el) {
    return !el.closest('#tv-personalization') && el.id !== 'edit-tournament-id' &&
      el.id !== 'tourn-name' && !['button','submit','file'].includes(el.type);
  }).map(function(el) {
    return [el.id || el.name || '', el.type, el.value, /^(checkbox|radio)$/.test(el.type) ? el.checked : null];
  }).filter(function(row) { return !!row[0]; });
  var config = typeof window._f2GetConfig === 'function' ? window._f2GetConfig() : null;
  return JSON.stringify([fields, config]);
};
window._captureTournamentEditorBaseline = function() {
  window._tournamentEditorBaseline = window._tournamentEditorSnapshot();
};
window._tournamentEditorHasOtherChanges = function() {
  return window._tournamentEditorBaseline != null &&
    window._tournamentEditorBaseline !== window._tournamentEditorSnapshot();
};
window._saveTournamentClickHandler = async function(event) {
      var capacityRoot = window._createTournamentEditorRoot(event);
      var capacityField = function(id) { return window._createTournamentEditorField(capacityRoot,id); };
      var saveButton = event && event.currentTarget && event.currentTarget.id === 'btn-save-tournament'
        ? event.currentTarget : capacityField('btn-save-tournament');
      if (saveButton && saveButton.disabled) return;
      // Salvar pode incluir upload de imagem e a confirmação do servidor. O botão precisa
      // dizer que recebeu o comando durante toda a operação, não apenas ficar desabilitado.
      if (saveButton && typeof window._spinButton === 'function') window._spinButton(saveButton, 'Salvando…');
      else if (saveButton) saveButton.disabled = true;
      var createdId = null;
      window.ScoreplaceFormOverview?.report(document.getElementById('form-create-tournament'), '');
      try {
        const editId = document.getElementById('edit-tournament-id').value;
        var observedTournament = editId && typeof window._findTournamentById === 'function'
          ? window._findTournamentById(editId) : null;
        var mountedTournament = window._editingTournament;
        if (editId && (_isTournamentClosedForEditor(observedTournament) ||
            (mountedTournament && String(mountedTournament.id) === String(editId) &&
              _isTournamentClosedForEditor(mountedTournament)))) {
          showNotification('Torneio encerrado', 'A ficha está disponível para consulta.', 'warning');
          return;
        }
        var testSettingsPatch = editId ? editedTestSettings(editId) : {};
        var preserveControl = document.getElementById('tourn-preserve-draw');
        var testControl = document.getElementById('tourn-test-mode');
        if (testSettingsPatch.preserveDrawOnTestReset === true && testControl && !testControl.checked) {
          showAlertDialog('Preservar sorteio', 'Ative o modo de teste antes de preservar o sorteio.', null, { type:'warning' });
          return;
        }
        var testTournament = editId && window.AppStore.tournaments.find(function (item) { return String(item.id) === String(editId); });
        var publishedTestGames = testTournament && (Number(testTournament._nJogos || 0) > 0 ||
          Number(testTournament._nPartes && testTournament._nPartes.matches || 0) > 0 ||
          (Array.isArray(testTournament.matches) && testTournament.matches.length > 0) ||
          (Array.isArray(testTournament.rounds) && testTournament.rounds.length > 0) ||
          (Array.isArray(testTournament.groups) && testTournament.groups.length > 0));
        // Desativar o teste é um comando isolado: a ficha completa recompila a
        // grade já sorteada e o servidor a recusa antes de gravar a opção.
        if (publishedTestGames && testTournament.testModeEnabled === true &&
            testSettingsPatch.testModeEnabled === false) {
          await window.AppStore.addTournament({ id:editId, testModeEnabled:false });
          var productionTournament = window.AppStore.tournaments.find(function (item) {
            return String(item.id) === String(editId);
          });
          if (!productionTournament || productionTournament.testModeEnabled !== false)
            throw new Error('O servidor não confirmou a desativação do teste. Reabra a ficha antes de tentar novamente.');
          if (testControl) testControl.dataset.initialChecked = 'false';
          if (preserveControl) preserveControl.dataset.initialChecked = 'false';
          showNotification('Modo de produção salvo', 'O teste foi desativado. Outras alterações da ficha não foram salvas.', 'success');
          closeModal('modal-create-tournament');
          window.location.hash = '#tournaments/' + editId;
          return;
        }
        // Esta opção é um comando pós-sorteio. A ficha recompila fmt2/fases com
        // defaults históricos; reenviá-los bloquearia a grade oficial sem necessidade.
        if (publishedTestGames && testTournament.testModeEnabled === true &&
            Object.prototype.hasOwnProperty.call(testSettingsPatch, 'preserveDrawOnTestReset') &&
            !Object.prototype.hasOwnProperty.call(testSettingsPatch, 'testModeEnabled')) {
          await window.AppStore.addTournament({ id:editId, preserveDrawOnTestReset:testSettingsPatch.preserveDrawOnTestReset });
          var savedTestTournament = window.AppStore.tournaments.find(function (item) { return String(item.id) === String(editId); });
          if (!savedTestTournament || savedTestTournament.preserveDrawOnTestReset !== testSettingsPatch.preserveDrawOnTestReset)
            throw new Error('O servidor não confirmou a preservação do sorteio. Reabra a ficha antes de tentar novamente.');
          if (preserveControl) preserveControl.dataset.initialChecked = String(savedTestTournament.preserveDrawOnTestReset === true);
          showNotification('Preservação do sorteio salva', 'A opção de teste foi gravada. Outras alterações da ficha não foram salvas.', 'success');
          return;
        }
        // O Salvar do topo também serve a edição da TV. Gravar a ficha inteira
        // reenviava a grade publicada e recusava um layout visual válido.
        var brandingPatch = editId && typeof window._readTournamentBrandingPatch === 'function'
          ? window._readTournamentBrandingPatch(editId) : {};
        var tvDirty = editId && typeof window._tvEditorHasChanges === 'function' && window._tvEditorHasChanges();
        var otherChanges = !!(editId && window._tournamentEditorHasOtherChanges());
        if (editId && (tvDirty || Object.keys(brandingPatch).length) && !otherChanges) {
          var nameForBranding = ((document.getElementById('tourn-name') || {}).value || '').trim();
          var currentForBranding = window.AppStore.tournaments.find(function (item) { return String(item.id) === String(editId); });
          if (currentForBranding && nameForBranding && nameForBranding !== currentForBranding.name) brandingPatch.name = nameForBranding;
          var visualSteps = [];
          if (Object.keys(brandingPatch).length) visualSteps.push({ key: 'branding', run: function () {
            return window.AppStore.addTournament(Object.assign({ id:editId }, brandingPatch));
          } });
          if (tvDirty) visualSteps.push({ key: 'tv', run: function () {
            if (typeof window._tvEditorSaveChanges !== 'function') throw new Error('TV editor unavailable');
            return window._tvEditorSaveChanges();
          } });
          await window.ScoreplaceFormOverview.runSaveSteps(visualSteps);
          window._logoRemovalRequested = false;
          window._coverModeChosenByUser = false;
          window._coverRemovalRequested = false;
          showNotification('Personalização salva', 'Logo, cores, nome e tela No ar foram gravados quando alterados. Outras alterações da ficha não foram salvas.', 'success');
          return;
        }
        var pendingForm = document.getElementById('form-create-tournament');
        const dateClear = pendingForm?._dateClearEdit;
        if (editId && dateClear && !tvDirty && !Object.keys(brandingPatch).length &&
            !window._tournamentEditDraftState?.loadedDraft &&
            document.getElementById('tourn-name')?.value === pendingForm._backName &&
            dateClear.snapshot === window._tournamentEditorSnapshot()) {
          // Salvar só as datas evita reconstruir a grade de um torneio já sorteado.
          const patch = { id: editId };
          const changes = [];
          if (dateClear.fields.includes('start')) {
            patch.startDate = '';
            changes.push('data de início');
          }
          if (dateClear.fields.includes('end')) {
            patch.endDate = '';
            patch.endTimeEstimated = true;
            changes.push('data de término');
          }
          await window.AppStore.addTournament(patch);
          const fresh = window.AppStore.tournaments.find(item => String(item.id) === String(editId));
          if (fresh && !fresh.organizerOnly && window._notifyTournamentParticipants) {
            window._notifyTournamentParticipants(fresh, {
              type: 'tournament_updated',
              message: 'O torneio "' + fresh.name + '" foi atualizado: ' + changes.join(', ') + '.',
              level: 'important'
            }, fresh.creatorUid);
          }
          delete pendingForm._dateClearEdit;
          showNotification(window._t('create.tournamentUpdated'), '', 'success');
          closeModal('modal-create-tournament');
          window.location.hash = '#tournaments/' + editId;
          return;
        }
        if (!editId && pendingForm && pendingForm._pendingCreation) {
          createdId = await window.AppStore.addTournament(pendingForm._pendingCreation);
          delete pendingForm._pendingCreation;
          showNotification(window._t('create.tournamentCreated'), '', 'success');
          closeModal('modal-create-tournament');
          window.location.hash = '#tournaments/' + createdId;
          return;
        }
        const name = document.getElementById('tourn-name').value.trim();
        if (!name) {
          window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'tourn-name');
          showAlertDialog(window._t('create.nameRequired'), window._t('create.nameRequiredMsg'), null, { type: 'warning' });
          return;
        }

        // Impede nome duplicado (ignora o próprio torneio em edição)
        const editingTournament = editId && window.AppStore.tournaments.find(function(t) { return String(t.id) === String(editId); });
        const unchangedName = editingTournament && String(editingTournament.name || '').trim().toLowerCase() === name.toLowerCase();
        const nomeDuplicado = !unchangedName && window.AppStore.tournaments.some(function(t) {
          if (editId && String(t.id) === String(editId)) return false;
          return t.name && t.name.trim().toLowerCase() === name.toLowerCase();
        });
        if (nomeDuplicado) { showAlertDialog(window._t('create.nameDupe'), window._t('create.nameDupeMsg'), null, { type: 'warning' }); return; }

        // SORTEIO EQUILIBRADO OU LIVRE — PERGUNTADO NO SALVAR (pedido do dono, 31/jul/2026).
        // No sorteio MANUAL essa tela já aparece na hora de sortear. No AUTOMÁTICO não havia
        // hora nenhuma: o sorteio acontece sozinho na data marcada, e ninguém nunca escolheu.
        // Então a escolha passa a ser feita aqui, ao salvar, e fica gravada em `equilibrado`
        // — que é o que o motor lê (o mesmo motor que a CF autoDraw roda).
        if (!window._drawBalanceConfirmed && _autoDrawAgendadoNoForm()) {
          _perguntarEquilibrio(function () { window._saveTournamentClickHandler(); });
          return;
        }

        // v2.4.11: reconciliação de pontuação. Se o organizador trocou o sistema
        // de pontuação num torneio que JÁ tem resultados, mostra "vai ficar assim"
        // + Aplicar/Manter anterior antes de gravar. O flag _scoringReconcileConfirmed
        // é setado pelos botões do preview, que re-invocam este handler. Consumido
        // (zerado) imediatamente pra não vazar pro próximo save.
        if (editId && window._scoringReconcileConfirmed !== true && typeof window._maybeShowScoringReconcile === 'function') {
          var _tForScoring = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(editId); });
          if (_tForScoring && window._maybeShowScoringReconcile(_tForScoring)) {
            return;
          }
        }

        const formatValue = document.getElementById('select-formato').value;
        const drawModeValue = document.getElementById('draw-mode').value;
        const formatMap = {
          liga: 'Liga',
          elim_simples: 'Eliminatórias Simples',
          elim_dupla: 'Dupla Eliminatória',
          grupos_mata: 'Fase de Grupos + Eliminatórias'
        };
        // When draw mode is Rei/Rainha and format is compatible (eliminatórias
        // simples/dupla ou suíço), save as standalone Rei/Rainha format.
        // EXCLUSÕES (v0.17.75 — bug reportado pelo usuário 29-Abr-2026):
        //   - Liga: drawMode controla ligaRoundFormat (rei_rainha vs standard),
        //     mas o format permanece 'Liga'.
        //   - grupos_mata (Grupos + Eliminatórias): incompatível com Rei/Rainha
        //     conceitualmente — grupos têm round-robin, não rotação de parceiros.
        //     Antes, se o user mudasse format de Rei/Rainha pra Grupos+Elim
        //     SEM antes desabilitar drawMode='rei_rainha', o form auto-corrigia
        //     visualmente mas o save handler ainda gravava format='Rei/Rainha
        //     da Praia', criando torneio Grupos+Elim com matches Rei/Rainha
        //     (rotação de parceiros). Agora a save-handler é defensiva.
        var format;
        var monarchIncompatible = formatValue === 'liga' || formatValue === 'grupos_mata';
        var isMonarchStandalone = drawModeValue === 'rei_rainha' && !monarchIncompatible;
        if (isMonarchStandalone) {
          // Rei/Rainha NÃO é formato: é MODO de sorteio do PONTOS CORRIDOS (parceiro
          // rotativo, rodadas incrementais em t.rounds). Grava format='Liga' +
          // ligaRoundFormat='rei_rainha' (campanha project_kill_monarch_format_campaign;
          // antes gravava 'Fase de Grupos + Eliminatórias'). Torneio JÁ SORTEADO no modelo
          // antigo NÃO migra no save — mantém o format gravado (compat de leitura: o render
          // legado lê t.groups/t.matches) e evita o prompt de reconciliação de formato.
          format = 'Liga';
          if (editId && window.AppStore && Array.isArray(window.AppStore.tournaments)) {
            var _tMonOld = window.AppStore.tournaments.find(function(x) { return String(x.id) === String(editId); });
            if (_tMonOld && _tMonOld.format !== 'Liga' &&
                (typeof window._isMonarchFormat !== 'function' || window._isMonarchFormat(_tMonOld)) &&
                typeof window._tournamentHasDraw === 'function' && window._tournamentHasDraw(_tMonOld)) {
              format = _tMonOld.format; // sorteado no modelo antigo → não migra
            }
          }
        } else {
          format = formatMap[formatValue] || 'Eliminatórias Simples';
        }
        // true = monarch standalone gravando no modelo NOVO (Liga+rei_rainha) — liga os
        // campos mínimos de Liga abaixo e protege-os da limpeza de "não-Liga".
        var monarchAsLiga = isMonarchStandalone && format === 'Liga';

        // v4.4.56: reconciliação de FORMATO REMOVIDA (pedido do dono — "essa página eu nunca
        // pedi"). A trava de fase do format2 (classificatória trava ao sortear; eliminatória
        // editável até avançar) já impede edições incompatíveis: os controles incompatíveis
        // ficam travados/cinzas, então mexer na config da eliminatória antes de avançar é OK e
        // não há "mudança de formato" a reconciliar. A reconciliação de PONTUAÇÃO continua.
        window._scoringReconcileConfirmed = false;

        // Captura TODOS os valores do formulário antes de qualquer outra operação
        const sportRaw = document.getElementById('select-sport').value || '';
        const sportClean = sportRaw.replace(/^[^\w\u00C0-\u024F]+/u, '').trim();
        const startDateRaw = document.getElementById('tourn-start-date').value || '';
        const startTimeRaw = document.getElementById('tourn-start-time').value || '';
        const startDateVal = startDateRaw && startTimeRaw ? startDateRaw + 'T' + startTimeRaw : startDateRaw;
        const endDateRaw = document.getElementById('tourn-end-date').value || '';
        const endTimeRaw = document.getElementById('tourn-end-time').value || '';
        const endTimeEstimated = !endTimeRaw;
        // Sem hora de término explícita, o último dia vale até o fim do dia.
        // Assim um evento que começa às 08:00 e termina na mesma data não
        // ganha um fim implícito à meia-noite, antes do primeiro jogo.
        const endDateVal = endDateRaw && endTimeRaw ? endDateRaw + 'T' + endTimeRaw
          : (endDateRaw && window._estimatedGameHoursState && window._estimatedGameHoursState.mode === 'organizer'
            ? endDateRaw + 'T23:59' : endDateRaw);
        const estimatedGameHoursRead = window._readEstimatedGameHours();
        const phaseCallOrder = window._readPhaseCallOrder();
        const phaseGridPlanRead = typeof window._readPhaseGridPlan === 'function' ? window._readPhaseGridPlan() : null;
        const allocatedCategories=new Set((estimatedGameHoursRead?.categoryWindows || []).map(row => row.category));
        const incompleteAllocation=estimatedGameHoursRead?.mode==='organizer' && allocatedCategories.size>0 &&
          (window._getCreateFormCategoryData?.().combinedCategories || []).some(category => !allocatedCategories.has(category));
        const scheduleIssue = estimatedGameHoursRead?.error || phaseGridPlanRead?.error ||
          (incompleteAllocation ? 'Coloque todas as categorias na grade antes de sortear.' : '');
        const estimatedGameHours = estimatedGameHoursRead?.error ? null : estimatedGameHoursRead;
        const phaseGridPlan = phaseGridPlanRead?.error ? null : phaseGridPlanRead;
        const regOpenDateRaw = document.getElementById('tourn-reg-open-date').value || '';
        const regOpenTimeRaw = document.getElementById('tourn-reg-open-time').value || '';
        const regOpenDateVal = regOpenTimeRaw ? regOpenDateRaw + 'T' + regOpenTimeRaw : regOpenDateRaw;
        const regDateRaw = document.getElementById('tourn-reg-date').value || '';
        const regTimeRaw = document.getElementById('tourn-reg-time').value || '';
        const regDateVal = regTimeRaw ? regDateRaw + 'T' + regTimeRaw : regDateRaw;
        const enrollmentVal = document.getElementById('select-inscricao').value || 'individual';
        const teamSizeVal = parseInt(document.getElementById('tourn-team-size').value) || 1;
        let maxPartsVal = parseInt(capacityField('tourn-max-participants').value) || null;
        const maxPerCategoryVal = parseInt((capacityField('tourn-max-per-category') || {}).value, 10) || null;
        const customCategoryCapacity = !!((capacityField('tourn-custom-category-capacity') || {}).checked);
        const categoryDataForCapacity = ((window._getCreateFormCategoryData && window._getCreateFormCategoryData(capacityRoot)) || {});
        const capacityCategories = categoryDataForCapacity.combinedCategories || [];
        const allCapacityCategories = categoryDataForCapacity.allCombinedCategories || capacityCategories;
        let maxByCategoryVal = {};
        if (customCategoryCapacity) {
          try { maxByCategoryVal = JSON.parse((capacityField('tourn-max-by-category') || {}).value || '{}'); } catch (e) { maxByCategoryVal = {}; }
        }
        const normalizedExcluded = new Set((categoryDataForCapacity.excludedCategories || []).map(function(label) {
          return String(label || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
        }));
        const categoryCapacityInputs = customCategoryCapacity
          ? Array.from(capacityRoot.querySelectorAll('#category-capacity-grid input[data-category], [data-slider-capacity] input[data-category]')) : [];
        const validCategoryInputs = !customCategoryCapacity || (categoryCapacityInputs.length === allCapacityCategories.length &&
          categoryCapacityInputs.every(function(input) {
            const category = decodeURIComponent(input.getAttribute('data-category') || '');
            const value = Number(input.value);
            const excluded = normalizedExcluded.has(category.trim().normalize('NFKC').toLocaleLowerCase('pt-BR'));
            return input.value !== '' && Number.isSafeInteger(value) && value >= 0 &&
              (excluded ? value === 0 : value > 0 && maxByCategoryVal[category] === value);
          }));
        var _saveReadinessIssue = null, _saveReadinessTarget = null;
        function markReadinessIssue(issue, target) {
          if (!_saveReadinessIssue) { _saveReadinessIssue = issue; _saveReadinessTarget = target; }
        }
        if (allCapacityCategories.length && !capacityCategories.length) {
          if (editId) markReadinessIssue('format_incomplete', 'tournament-optional-categories');
          else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'tournament-optional-categories'); showAlertDialog('Vagas por categoria', 'Reative ao menos uma categoria com um número inteiro maior que zero antes de salvar.', null, { type: 'warning' }); return; }
        }
        if (capacityCategories.length) {
          const validGeneral = Number.isSafeInteger(maxPerCategoryVal) && maxPerCategoryVal > 0;
          const validMap = !customCategoryCapacity || (validCategoryInputs && maxByCategoryVal && typeof maxByCategoryVal === 'object' && !Array.isArray(maxByCategoryVal) &&
            Object.keys(maxByCategoryVal).length === capacityCategories.length &&
            capacityCategories.every(function(c) { return Number.isSafeInteger(maxByCategoryVal[c]) && maxByCategoryVal[c] > 0; }));
          const expectedCapacity = customCategoryCapacity
            ? capacityCategories.reduce(function(sum, c) { return sum + (maxByCategoryVal[c] || 0); }, 0)
            : maxPerCategoryVal * capacityCategories.length;
          const capacityGuard = window._categoryCapacityLoadGuard;
          const preservedLegacyTotal = capacityGuard && !customCategoryCapacity && maxPartsVal === capacityGuard.total &&
            capacityCategories.length === capacityGuard.categories.length &&
            capacityCategories.every(function(c) { return capacityGuard.categories.indexOf(c) >= 0; });
          if (customCategoryCapacity && validMap) maxPartsVal = expectedCapacity;
          if (!validMap || (!customCategoryCapacity && !validGeneral) || (!preservedLegacyTotal && expectedCapacity !== maxPartsVal)) {
            if (editId) markReadinessIssue('format_incomplete', 'tournament-optional-categories');
            else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'tournament-optional-categories'); showAlertDialog('Vagas por categoria', 'Defina números inteiros positivos para todas as categorias. O total deve ser a soma exata das vagas.', null, { type: 'warning' }); return; }
          }
        }
        const autoCloseVal = document.getElementById('tourn-auto-close').checked;
        // Sorteio de Vagas: modelo de inscrição + vagas + chamada da fila
        const enrollLimitModeVal = (document.getElementById('enrollment-limit-mode') || {}).value || 'cap';
        const targetSlotsVal = parseInt((document.getElementById('tourn-target-slots') || {}).value) || null;
        const callPolicyVal = (document.getElementById('call-policy') || {}).value || 'present';
        const isDrawMode = enrollLimitModeVal === 'draw';
        const capacityTournament = mountedTournament && String(mountedTournament.id) === String(editId)
          ? mountedTournament : observedTournament;
        if (capacityTournament && maxPartsVal && maxPartsVal !== Number(capacityTournament.maxParticipants)) {
          const activeSlots = window._countCompetitors?.({
            participants: capacityTournament.participants,
            placeholderReservations: capacityTournament.placeholderReservations
          })?.people || Number(capacityTournament._nPartes?.participants || capacityTournament._nInscritos || 0);
          if (maxPartsVal < activeSlots) {
            window.ScoreplaceFormOverview?.reveal(capacityRoot.querySelector('form') || capacityRoot, 'cap-max-container');
            showAlertDialog('Capacidade do torneio', 'A capacidade precisa comportar as inscrições atuais.', null, { type:'warning' });
            return;
          }
        }
        const waitlistEnabled = !isDrawMode && !!((document.getElementById('waitlist-enabled') || {}).checked);
        const waitlistCapacityVal = waitlistEnabled ? Number((document.getElementById('waitlist-capacity') || {}).value) : 0;
        if (waitlistEnabled && (!Number.isSafeInteger(waitlistCapacityVal) || waitlistCapacityVal < 1 || waitlistCapacityVal > 999 || !maxPartsVal)) {
          if (editId) markReadinessIssue('format_incomplete', 'waitlist-config-section');
          else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'waitlist-config-section'); showAlertDialog('Lista de espera', 'Defina as vagas do torneio e um tamanho válido para a lista de espera.', null, { type:'warning' }); return; }
        }
        var _reRaw = document.getElementById('select-result-entry').value || 'organizer';
        var resultEntryVal;
        try { resultEntryVal = JSON.parse(_reRaw); } catch(e) { resultEntryVal = _reRaw; }
        // Normalize single-element array to string for backward compat
        if (Array.isArray(resultEntryVal) && resultEntryVal.length === 1) resultEntryVal = resultEntryVal[0];
        const isPublicVal = document.getElementById('tourn-public').value === 'true';
        const visibilityVal = (document.getElementById('tourn-visibility') || {}).value || (isPublicVal ? 'public' : 'members');

        // Venue / Courts / Time
        const venueVal = document.getElementById('tourn-venue').value.trim();
        const venueAccessVal = document.getElementById('tourn-venue-access').value || '';
        const venueLatVal = document.getElementById('tourn-venue-lat').value || '';
        const venueLonVal = document.getElementById('tourn-venue-lon').value || '';
        const venueAddressVal = document.getElementById('tourn-venue-address').value || '';
        const venuePlaceIdVal = document.getElementById('tourn-venue-place-id').value || '';
        // Campo legado: torneios não herdam nem mantêm foto do local.
        const venuePhotoUrlVal = '';
        const coverPhotoDataVal = (document.getElementById('tourn-cover-data') || {}).value || '';
        // A URL publicada pode ainda não ter chegado ao campo enquanto o editor
        // hidrata a ficha. Campo vazio nesse intervalo não muda foto para cor.
        const preserveExistingCover = !!(editId && editingTournament && (editingTournament.coverUrl || editingTournament.coverPhotoData) &&
          !window._coverRemovalRequested && !coverPhotoDataVal);
        const coverModeVal = preserveExistingCover ? (editingTournament.coverMode || 'photo') : (((document.getElementById('tourn-cover-mode') || {}).value === 'photo' &&
          (coverPhotoDataVal || (editingTournament && (editingTournament.coverUrl || editingTournament.coverPhotoData)) || window._editLogoHydrating))
          ? 'photo' : 'color');
        // Em modo foto, campo vazio é uma imagem já publicada ainda não hidratada.
        // Só o modo cor carrega '' como comando explícito de remover a foto.
        const coverImagePatch = (editId && (preserveExistingCover || coverModeVal === 'photo') && !coverPhotoDataVal)
          ? {} : { coverPhotoData: coverPhotoDataVal, ...(editId && !coverPhotoDataVal && window._coverRemovalRequested ? { _coverRemovalRequested:true } : {}) };
        const coverColorVal = (document.getElementById('tourn-cover-color') || {}).value || '#1f2937';
        const titleColorVal = (document.getElementById('tourn-title-color') || {}).value || '#ffffff';
        const dateCardColorsVal = window._readTournamentDateColors();
        const coverGradientColorVal = (document.getElementById('tourn-cover-gradient-color') || {}).value || '#0f172a';
        const coverGradientEnabledVal = !!((document.getElementById('tourn-cover-gradient-enabled') || {}).checked);
        const coverAngleInput = Number((document.getElementById('tourn-cover-gradient-angle') || {}).value);
        const coverGradientAngleVal = Math.max(0, Math.min(360, Number.isFinite(coverAngleInput) ? coverAngleInput : 135));
        const coverGradientBalanceVal = Math.max(10, Math.min(90, Number((document.getElementById('tourn-cover-gradient-balance') || {}).value) || 50));
        const coverGradientBlendVal = typeof window._coverBlendValue === 'function' ? window._coverBlendValue() : null;
        const logoDataVal = document.getElementById('tourn-logo-data').value || '';
        const logoLockedVal = document.getElementById('tourn-logo-locked').value === '1';
        const logoShapeVal = (document.getElementById('tourn-logo-shape') || {}).value === 'circle' ? 'circle' : 'square';
        const logoRadiusVal = parseInt((document.getElementById('tourn-logo-radius') || {}).value, 10);
        const logoAspectVal = (typeof window._currentLogoAspect === 'function') ? window._currentLogoAspect() : 1;
        const courtCountVal = parseInt(document.getElementById('tourn-court-count').value) || 1;
        const courtNamesRaw = document.getElementById('tourn-court-names').value.trim();
        const courtNamesVal = courtNamesRaw ? courtNamesRaw.split(',').map(c => c.trim()).filter(c => c) : [];
        const callTimeVal = parseInt(document.getElementById('tourn-call-time').value) || 0;
        const warmupTimeVal = parseInt(document.getElementById('tourn-warmup-time').value) || 0;
        const gameDurationVal = parseInt(document.getElementById('tourn-game-duration').value) || 25;

        // Validação de datas
        if (startDateRaw && endDateRaw) {
          if (!window._isTournamentDateRangeValid(startDateRaw, startTimeRaw, endDateRaw, endTimeRaw)) {
            if (editId) markReadinessIssue('schedule_incomplete', 'phase-dates-box');
            else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'phase-dates-box'); showAlertDialog(window._t('create.datesInvalid'), window._t('create.datesInvalidMsg'), null, { type: 'warning' }); return; }
          }
        }
        // v2.1.21: Liga tem inscrições sempre abertas (temporada contínua) — o
        // prazo de inscrição NÃO se aplica. Não valida (e o campo fica oculto pra
        // Liga). Bug: ao trocar pra Liga, o prazo residual ainda era validado.
        if (regDateRaw && startDateRaw) {
          const _regD = new Date(regDateVal);
          const _startD2 = new Date(startDateVal);
          if (_regD >= _startD2) {
            if (editId) markReadinessIssue('schedule_incomplete', 'phase-dates-box');
            else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'phase-dates-box'); showAlertDialog(window._t('create.deadlineInvalid'), window._t('create.deadlineInvalidMsg'), null, { type: 'warning' }); return; }
          }
        }
        if (regOpenDateRaw && regDateRaw && new Date(regOpenDateVal) >= new Date(regDateVal)) {
          if (editId) markReadinessIssue('schedule_incomplete', 'registration-settings');
          else { window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'registration-settings'); showAlertDialog('Janela de inscrições inválida', 'A abertura deve ocorrer antes do fechamento das inscrições.', null, { type: 'warning' }); return; }
        }

        const tourData = {
          ...(!editId && document.getElementById('form-create-tournament')?.getAttribute('data-template-id')
            ? { _templatePresetId:document.getElementById('form-create-tournament').getAttribute('data-template-id') } : {}),
          // ⚠️ STORAGE CANÔNICO — ver o comentário gêmeo em js/main.js e
          // `_appendCanonicalColumn`. Torneio novo grava a fase classificatória em
          // `t.matches` taggeado; doc sem a marca é legado e não muda de lugar.
          storageCanonico: true,
          name,
          ...editedTestSettings(editId),
          isPublic: isPublicVal,
          membersOnly: visibilityVal === 'members',
          organizerOnly: visibilityVal === 'organizers',
          ...((function () {
            var layout = typeof window._tvEditorReadLayout === 'function' ? window._tvEditorReadLayout() : null;
            var screens = typeof window._tvEditorReadScreens === 'function' ? window._tvEditorReadScreens() : null;
            return layout ? {tvLayout:layout, tvScreens:screens} : {};
          })()),
          ...((function () {
            var value = typeof window._tvEditorReadResultVisibility === 'function' ? window._tvEditorReadResultVisibility() : undefined;
            return value ? {tvResultVisibility:value} : editId ? {} : {tvResultVisibility:window.ScoreplaceTvResultVisibility.empty()};
          })()),
          format,
          sport: sportClean,
          startDate: startDateVal,
          endDate: endDateVal,
          endTimeEstimated,
          ...((estimatedGameHours || phaseCallOrder || phaseGridPlan) ? { scheduleWindow:Object.assign({},
            window._editingTournament && window._editingTournament.scheduleWindow || {}, estimatedGameHours || {},
            phaseCallOrder ? { phaseCallOrder:phaseCallOrder } : {},
            phaseGridPlan ? {interleavedPlan:phaseGridPlan} : {}) } : {}),
          /* ⏱️ 2.1.98 — a divisão das rodadas que o organizador arrastou (N-1 datas).
           * VAZIO é o padrão e significa "dias iguais": não se grava um arranjo igual, senão
           * ele congelaria e deixaria de acompanhar uma mudança de data depois. A validação
           * é toda na LEITURA (`_rbNormaliza`), que devolve null se o arranjo não descrever
           * mais a fase — então um valor velho nunca vira estado inválido. */
          /* Os limites do topo pertencem EXCLUSIVAMENTE à fase 0. Ao editar uma
           * fase posterior, enviar roundBounds aqui regravava a classificatória com os
           * stops da eliminatória — a régua podia até desenhar certo e voltar errada após
           * salvar. Cada fase persiste somente a própria divisão. */
          ...(function () {
            try {
              var t0 = window._editingTournament;
              // Este input é exclusivamente da fase classificatória. A fase
              // eliminatória mantém seu próprio roundBounds dentro de fmt2.
              var bounds = _rbDoFormulario();
              return {
                roundBounds: bounds,
                roundBoundsEditorEnabled: window._estimatedGameHoursState && window._estimatedGameHoursState.mode === 'organizer'
                  ? false : !!((document.getElementById('round-bounds-enabled') || {}).checked)
              };
            } catch (e) { return {}; }
          })(),
          // v2.1.21: Liga ignora prazo de inscrição (sempre aberta) — limpa o residual.
          // A porta de inscrição avalia estes horários no servidor. Não depender de
          // um timer da página: a janela abre e fecha mesmo sem navegador aberto.
          registrationOpenAt: regOpenDateVal,
          registrationLimit: regDateVal,
          enrollmentMode: enrollmentVal,
          // v2.2.46: separar duplas formadas x sorteadas (só vale no modo misto)
          mixedPairingSeparated: enrollmentVal === 'misto' && (document.getElementById('mixed-pairing-separated') || {}).value === 'true',
          // Quem forma as duplas: 'organizer_only' (default) | 'open' (participantes também)
          manualPairing: (document.getElementById('manual-pairing') || {}).value === 'open' ? 'open' : 'organizer_only',
          teamSize: teamSizeVal,
          gameTypes: (document.getElementById('tourn-game-types') || {}).value || 'duplas',
          // No modo Vagas-por-sorteio nunca há corrida: zera limite/auto-close
          // pra que os gatilhos de fechamento automático fiquem inertes.
          maxParticipants: isDrawMode ? null : maxPartsVal,
          waitlistCapacity: waitlistCapacityVal,
          waitlistCallPolicy: waitlistEnabled ? 'enrollment_order' : null,
          // ⛔ Não aceitar um total independente quando este valor existe: a tela
          // recalcula `maxParticipants` a partir das categorias antes de chegar aqui.
          // Persistir a unidade deixa template/edição reconstituírem 16 × 6 = 96.
          maxParticipantsPerCategory: maxPerCategoryVal,
          maxParticipantsByCategory: maxByCategoryVal,
          autoCloseOnFull: isDrawMode ? false : autoCloseVal,
          enrollmentLimitMode: enrollLimitModeVal,
          targetSlots: isDrawMode ? targetSlotsVal : null,
          callPolicy: isDrawMode ? callPolicyVal : 'present',
          resultEntry: resultEntryVal,
          // Política fixa: a escolha individual/time acontece no card do jogo.
          woScope: 'individual',
          lateEnrollment: (document.getElementById('late-enrollment') || {}).value || 'closed',
          newMatchups: ((document.getElementById('late-enrollment') || {}).value !== 'closed' && (document.getElementById('new-matchups') || {}).value === 'true'),
          venue: venueVal,
          venueAccess: venueAccessVal,
          // L6.R2.1: entram CRUS aqui e saem normalizados pela fronteira, logo abaixo —
          // number|null, nunca string. Ver `_normalizarLocalDoPayload`.
          venueLat: venueLatVal,
          venueLon: venueLonVal,
          venueAddress: venueAddressVal,
          venuePlaceId: venuePlaceIdVal,
          venueCity: (document.getElementById('tourn-venue-city') || {}).value || '',
          venueState: (document.getElementById('tourn-venue-state') || {}).value || '',
          venueCountry: (document.getElementById('tourn-venue-country') || {}).value || '',
          venuePhotoUrl: venuePhotoUrlVal,
          ...coverImagePatch,
          coverMode: coverModeVal,
          coverColor: /^#[0-9a-f]{6}$/i.test(coverColorVal) ? coverColorVal : '#1f2937',
          titleColor: /^#[0-9a-f]{6}$/i.test(titleColorVal) ? titleColorVal : '#ffffff',
          dateCardColors: dateCardColorsVal,
          coverGradientColor: /^#[0-9a-f]{6}$/i.test(coverGradientColorVal) ? coverGradientColorVal : '#0f172a',
          coverGradientEnabled: coverGradientEnabledVal,
          coverGradientAngle: coverGradientAngleVal,
          coverGradientBalance: coverGradientBalanceVal,
          coverGradientBlend: coverGradientBlendVal,
          logoData: logoDataVal,
          logoLocked: logoLockedVal,
          logoShape: logoShapeVal,
          logoRadius: isNaN(logoRadiusVal) ? 14 : logoRadiusVal,
          logoAspect: logoAspectVal,
          courtCount: courtCountVal,
          courtNames: courtNamesVal,
          callTime: callTimeVal,
          warmupTime: warmupTimeVal,
          setupScope: (document.getElementById('setup-first-round-only') || {}).checked === false ? 'every_game' : 'first_round',
          gameDuration: gameDurationVal,
          // Formato da partida da FASE INICIAL = t.scoring (fonte única _gsmReadHidden).
          // A fase eliminatória tem o SEU (cfg.eliminatoria.scoring → phases[elim].scoring).
          scoring: window._gsmReadHidden(),
/* ⛔⛔ E-MAIL DO ORGANIZADOR NÃO É CAMPO DO DOCUMENTO (LGPD, 25/set/2026).
 * Medido: 76 dos 78 torneios são públicos e o documento é legível SEM LOGIN — o endereço ia junto.
 * Nenhuma Rule decide por ele e nenhuma Function autoriza por ele: só a tela usava, e a tela
 * agora recebe o endereço pela porta autenticada de contato, só para quem está inscrito.
 * Quem voltar a gravar aqui republica o dado. */
          creatorUid: window.AppStore.currentUser ? window.AppStore.currentUser.uid : '',
          coHosts: []
        };

        // Opt-out global do gênero: não materializa `false` em torneios legados que
        // não tinham o campo. Isso evita transformar um save de calendário em mudança
        // estrutural depois que a chave já existe.
        var _ratioEnabledForm = document.getElementById('gender-ratio-enabled');
        var _ratioOriginal = window._editingTournament;
        if (_ratioEnabledForm && !_ratioEnabledForm.checked) tourData.genderRatioDisabled = true;
        else if (_ratioOriginal && Object.prototype.hasOwnProperty.call(_ratioOriginal, 'genderRatioDisabled'))
          tourData.genderRatioDisabled = false;

        // Não existe mais um modo suíço persistível. Os controles visuais antigos
        // podem continuar montados enquanto há edições históricas, mas a escolha
        // atual é compilada abaixo como fase classificatória por rodadas, com
        // `phases[0].rounds` e `classification.pairing`. Gravar esses campos de
        // topo criaria um terceiro dialeto para o mesmo torneio.

        // Liga (unificado — inclui antigo Ranking)
        if (formatValue === 'liga') {
          // Novos toggles (v0.14.52): Temporada + Equilibrado
          var _seasonEl = document.getElementById('liga-season-toggle');
          var _balEl = document.getElementById('liga-balanced-toggle');
          tourData.temporada = _seasonEl ? !!_seasonEl.checked : true;
          tourData.equilibrado = _balEl ? !!_balEl.checked : true;
          var _clusterEl = document.getElementById('liga-cluster-size');
          tourData.clusterSize = _clusterEl ? (parseInt(_clusterEl.value) || 8) : 8;
          var _balByEl = document.getElementById('liga-balance-by');
          tourData.balanceBy = (_balByEl && _balByEl.value) ? _balByEl.value : 'individual';
          // PROPORÇÃO — escrita explícita dos dois lados. Hoje o vazio só acontece quando a
          // SEÇÃO INTEIRA some (categoria de gênero, ou disputa de um gênero só): aí gravar
          // `null` é o certo, porque prometer uma proporção que o sorteio não vai aplicar é
          // pior que não ter nenhuma. Escolha do organizador nunca chega aqui vazia.
          var _rEl2 = document.getElementById('gender-ratio');
          var _rVal = _rEl2 ? String(_rEl2.value || '') : '';
          tourData.genderRatio = (window._GENDER_RATIOS && window._GENDER_RATIOS[_rVal]) ? _rVal : null;
          var _lkEl2 = document.getElementById('gender-ratio-lock');
          if (_rVal) tourData.wlGroupBalance = (_lkEl2 && !_lkEl2.checked) ? 'livre' : 'equilibrado';
          // Configurações
          tourData.ligaNewPlayerScore = document.getElementById('liga-new-player-score').value;
          tourData.ligaInactivity = document.getElementById('liga-inactivity').value;
          tourData.ligaInactivityX = parseInt(document.getElementById('liga-inactivity-x').value) || 3;
          // v2.7.38: permitir auto-desativação (default true). Off → controle some + todos ativos.
          // v3.0.x: se o toggle NÃO está no DOM (save de um contexto que não renderizou a
          // config), PRESERVA o valor já gravado em vez de resetar pra true — senão a
          // config "se perdia" num save parcial. Só usa o default true se for criação nova.
          var _adEl = window._allowSelfDeactEl();
          if (_adEl) {
            tourData.allowSelfDeactivation = !!_adEl.checked;
          } else {
            var _adPrev = true;
            if (editId && window.AppStore && Array.isArray(window.AppStore.tournaments)) {
              var _adT = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(editId); });
              if (_adT && _adT.allowSelfDeactivation === false) _adPrev = false;
            }
            tourData.allowSelfDeactivation = _adPrev;
          }
          // v2.6.56: derivado de "Inscrições durante a fase" (Fechadas → inscrição fechada;
          // Aberta → aberta). O toggle dedicado foi removido por ser redundante.
          var _lateForLiga = (document.getElementById('late-enrollment') || {}).value || 'closed';
          tourData.ligaOpenEnrollment = (_lateForLiga !== 'closed');
          // v2.6.29: Fase Final de temporada não é mais marcada na criação. Agora é
          // uma fase do construtor de fases adicionada em sequência à Liga. Não
          // escrevemos playoffEnabled aqui — preserva o valor existente em ligas legadas.
          // Agendamento (drawFirstDate/Time/IntervalDays/Manual): DERIVADO do format2 via
          // Object.assign(tourData, _f2out.topLevel) mais abaixo — não se lê mais os campos
          // legados escondidos de Liga (extirpados; o configurador único é o format2).
          tourData.ligaRoundFormat = document.getElementById('liga-round-format').value || 'standard';
          // Todos contra todos (round-robin) mode
          if (drawModeValue === 'round_robin') {
            tourData.ligaDrawMode = 'round_robin';
            tourData.ligaTurnos = parseInt(document.getElementById('liga-turnos').value) || 1;
            tourData.ligaRoundFormat = 'rei_rainha'; // uses same display/match format
          } else {
            tourData.ligaDrawMode = 'standard';
            tourData.ligaTurnos = null;
            // Invalidate pre-generated schedule when mode changes
            tourData.ligaRRSchedule = null;
          }
          tourData.ligaSeasonMonths = null;
        }

        // Limpar campos exclusivos de Liga quando o formato NÃO é Liga.
        // Sem isso, ao editar um torneio que já foi Liga e mudar o formato,
        // drawFirstDate/drawIntervalDays etc. ficam no Firestore e o display
        // mostra "1º Sorteio" e "Intervalo" em torneios que não são mais Liga.
        if (formatValue !== 'liga' && !monarchAsLiga) {
          tourData.drawFirstDate = null;
          tourData.drawFirstTime = null;
          tourData.drawIntervalDays = null;
          tourData.drawManual = null;
          tourData.ligaRoundFormat = null;
          tourData.ligaNewPlayerScore = null;
          tourData.ligaInactivity = null;
          tourData.ligaInactivityX = null;
          tourData.ligaOpenEnrollment = null;
          tourData.ligaSeasonMonths = null;
          tourData.temporada = null;
          tourData.equilibrado = null;
          tourData.clusterSize = null;
          tourData.balanceBy = null;
        }
        // Campo transitório de documentos antigos. A projeção de leitura continua
        // entendendo-o, mas qualquer save atual o limpa: o número de rodadas mora
        // no contrato da fase compilada pelo FORMAT2, nunca num modo paralelo.
        tourData.swissRounds = null;

        // Eliminatórias
        if (formatValue === 'elim_simples' || formatValue === 'elim_dupla' || formatValue === 'grupos_mata') {
          tourData.elimRankingType = document.getElementById('elim-ranking-type').value;
        }

        // Fase de Grupos
        if (formatValue === 'grupos_mata') {
          tourData.gruposCount = parseInt(document.getElementById('grupos-count').value) || 4;
          tourData.gruposClassified = parseInt(document.getElementById('grupos-classified').value) || 2;
          tourData.gruposEqualOnly = !!(document.getElementById('grupos-equal-only') || {}).checked;
          tourData.gruposSeedVip = !!(document.getElementById('grupos-seed-vip') || {}).checked; // v3.1.11: cabeças de chave por VIP
          tourData.gruposSeedCategory = !!(document.getElementById('grupos-seed-category') || {}).checked; // v3.1.12: equilibrar por categoria
        }

        if (drawModeValue === 'rei_rainha' || drawModeValue === 'round_robin') {
          tourData.drawMode = 'rei_rainha'; // both use Rei/Rainha match format
          var _gbEl = document.getElementById('monarch-groupsby');
          tourData.reiRainhaGroupsBy = (_gbEl && _gbEl.value === 'ranking') ? 'ranking' : 'sorteio';
          // Liga: pontos corridos, sem fase eliminatória — não salvar classificados
          if (formatValue === 'liga') {
            tourData.ligaRoundFormat = 'rei_rainha';
            tourData.monarchAdvanceToElim = false;
          } else if (monarchAsLiga) {
            // Standalone (👑 com formato eliminatória no form): o torneio É Pontos Corridos
            // + modo rei/rainha, mas o form não renderizou os campos de Liga → config mínima
            // explícita: rodadas MANUAIS (Sortear + Rodada Extra; sem poller de auto-draw),
            // sem temporada. A Eliminatória entra pelo preset de 2 fases abaixo
            // (avanço via advanceMultiPhase — monarchAdvanceToElim legado fica false).
            tourData.ligaRoundFormat = 'rei_rainha';
            tourData.ligaDrawMode = 'standard';
            tourData.drawManual = true;
            tourData.drawFirstDate = null; tourData.drawFirstTime = null; tourData.drawIntervalDays = null;
            tourData.temporada = false;
            tourData.ligaOpenEnrollment = (((document.getElementById('late-enrollment') || {}).value || 'closed') !== 'closed');
            tourData.monarchAdvanceToElim = false;
          } else {
            tourData.monarchAdvanceToElim = true; // legado (write-only; avanço real é multi-fase)
          }
        } else {
          tourData.drawMode = 'sorteio';
        }

        // ── Formato via CONFIGURADOR ÚNICO (format2) ──
        // v4.4.x (Camada 2): o CONFIGURADOR ÚNICO (format2) é a FONTE ÚNICA de t.phases +
        // dos campos top-level de ESTRUTURA (format/drawMode/teamSize/grupos/liga/…). Está
        // sempre montado no form (_f2MountInEditForm no único ponto de render) → sempre
        // presente aqui. GSM, categorias, datas, W.O. e lançamento continuam do form (top-level).
        // SEM FALLBACK (decisão do dono): se a config não puder ser lida/compilada, ABORTA o
        // save (loud) — nada é gravado. É a garantia de que só o NOVO dirige.
        var _f2cfg = null;
        try { _f2cfg = (typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null; } catch (_) {}
        var _formatReadinessIssue = !_f2cfg || !window.FORMAT2 || typeof window.FORMAT2.compileToPhases !== 'function';
        if (_formatReadinessIssue && !editId) {
          if (typeof showNotification === 'function') showNotification('Formato não pôde ser lido', 'O configurador de formato não carregou. Recarregue a página — nada foi salvo.', 'error');
          if (window._warn) window._warn('[save] format2 indisponível (_f2GetConfig/FORMAT2 nulo) — save ABORTADO (sem fallback)');
          return;
        }
        if (!_f2cfg) _f2cfg=window._tournamentEditDraftState?.loadedDraft?.fmt2 || editingTournament?.fmt2 || {};
        async function _saveIncompleteEditorDraft(issue, hint, target) {
          window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), target || 'fase1-box');
          if (!editId || typeof window._callCF !== 'function') {
            showAlertDialog('Configuração pendente', window._safeHtml(hint), null, {type:'warning'});
            return;
          }
          var _draftState = window._tournamentEditDraftState;
          if (!_draftState || _draftState.tournamentId !== String(editId)) {
            var _freshDraftTour=window._editingTournament;
            if (!_freshDraftTour || String(_freshDraftTour.id)!==String(editId))
              throw new Error('A ficha aberta não corresponde ao torneio. Reabra a edição antes de salvar.');
            var _knownDraft=_freshDraftTour.editorDraftV1 || null;
            _draftState=window._tournamentEditDraftState={tournamentId:String(editId),
              revision:_knownDraft?.revision || null,loadedDraft:_knownDraft,scheduleWindow:_freshDraftTour.scheduleWindow || null};
          }
          // O servidor substitui fields por inteiro. Começar pelo rascunho lido
          // preserva campos cuja seção ainda não foi montada nesta visita.
          var _draftFields = Object.assign({}, _draftState.loadedDraft && _draftState.loadedDraft.fields || {});
          var _catNow = window._getCreateFormCategoryData ? window._getCreateFormCategoryData() : {};
          Object.assign(tourData, _catNow);
          var _phaseName = document.getElementById('phase1-name');
          if (_phaseName) tourData.phase1Name = _phaseName.value.trim();
          var _rawSchedule=typeof window._captureEstimatedGameHoursDraft==='function' ? window._captureEstimatedGameHoursDraft() : null;
          if (_rawSchedule) tourData.scheduleWindow=Object.assign({},tourData.scheduleWindow || {},_rawSchedule);
          var _placedDraft=new Set((_rawSchedule?.categoryWindows || []).map(function(row){return row.category;}));
          if(_rawSchedule?.mode==='organizer' && _placedDraft.size &&
              (_catNow.combinedCategories || []).some(function(category){return !_placedDraft.has(category);}) && tourData.scheduleWindow)
            delete tourData.scheduleWindow.interleavedPlan;
          if (tourData.scheduleWindow === undefined && _draftState.scheduleWindow) tourData.scheduleWindow = _draftState.scheduleWindow;
          ['name','sport','format','startDate','endDate','endTimeEstimated','roundBounds','maxParticipants','maxParticipantsPerCategory','maxParticipantsByCategory','waitlistCapacity','enrollmentLimitMode','venue','venueAddress','venueCity','venueState','venueCountry','courtCount','courtNames','courtOrder','callTime','warmupTime','gameDuration','categorySchedule','scheduleWindow','genderCategories','skillCategories','ageCategories','customCategories','combinedCategories','excludedCategories','groupFormation','teamCompetition','resultEntry','lateEnrollment','newMatchups','scoring','phase1Name','rankingPrimary','tiebreakers','tiebreakersExcluded','rigor','rigorRequire']
            .forEach(function(key) { if (tourData[key] !== undefined) _draftFields[key] = tourData[key]; });
          _draftFields.waitlistEnabled=!!((document.getElementById('waitlist-enabled') || {}).checked);
          var _rawWaitlist=(document.getElementById('waitlist-capacity') || {}).value || '';
          if (_draftFields.waitlistEnabled && (!_rawWaitlist || !Number.isSafeInteger(Number(_rawWaitlist)) ||
              Number(_rawWaitlist)<1 || Number(_rawWaitlist)>999)) _draftFields.waitlistCapacity=_rawWaitlist;
          var _saved = await window._callCF('saveTournamentEditorDraft', {
            tournamentId:String(editId), sandbox:false, action:'save',
            expectedRevision:_draftState.revision,
            fields:_draftFields, fmt2:_f2cfg, issues:[issue]
          }, 'Entre na sua conta para salvar o rascunho.');
          if (!_saved || !_saved.data || !_saved.data.draft) throw new Error('O servidor não confirmou o rascunho.');
          _draftState.revision = _saved.data.draft.revision;
          _draftState.loadedDraft = _saved.data.draft;
          _draftState.scheduleWindow = _saved.data.draft.fields && _saved.data.draft.fields.scheduleWindow || _draftState.scheduleWindow;
          var _oldDraftTour = window.AppStore.tournaments.find(function(item) { return String(item.id) === String(editId); });
          if (_oldDraftTour) _oldDraftTour.editorDraftV1 = _saved.data.draft;
          if (window._editingTournament && String(window._editingTournament.id) === String(editId)) window._editingTournament.editorDraftV1 = _saved.data.draft;
          if (window.AppStore._saveToCache) window.AppStore._saveToCache();
          if (typeof showNotification === 'function') showNotification('Alterações salvas', '', 'success');
        }
        if (_formatReadinessIssue || _saveReadinessIssue) {
          await _saveIncompleteEditorDraft(_saveReadinessIssue || 'format_incomplete', '', _saveReadinessTarget); return;
        }
        if (scheduleIssue) {
          await _saveIncompleteEditorDraft('schedule_incomplete', scheduleIssue); return;
        }
        var rotationError = window._f2RotationConfigError && window._f2RotationConfigError();
        if (rotationError) {
          var _groupHints = [];
          if (_f2cfg.eliminatoria && _f2cfg.eliminatoria.semeadura === 'grupos') {
            if (_f2cfg.classifAtiva === false) _groupHints.push('ative a fase classificatória');
            if (_f2cfg.disputa !== 'dupla') _groupHints.push('escolha disputa em duplas');
            if (!['rotation_groups','rotation_groups_8'].includes(_f2cfg.parceria)) _groupHints.push('forme os grupos com rodízio de parceiros');
            if (_f2cfg.classifScope !== 'per_group') _groupHints.push('classifique os atletas por grupo');
            if (_f2cfg.eliminatoria.ativa === false || _f2cfg.eliminatoria.dupla || Number(_f2cfg.eliminatoria.linhas || 1) !== 1)
              _groupHints.push('use uma chave de eliminação simples');
            if (_f2cfg.eliminatoria.formacao !== 'performance') _groupHints.push('forme as duplas pela colocação');
          }
          var _hint = _groupHints.length ? 'Para usar “Cruzar grupos”, ajuste: ' + _groupHints.join('; ') + '. Você também pode trocar explicitamente o tipo de sorteio para não cruzar grupos.' : rotationError;
          await _saveIncompleteEditorDraft('group_cross_incomplete', _hint); return;
        }
        if (_f2cfg.parceria === 'super_eight' && !_f2cfg.rodadas.drawManual && !_f2cfg.rodadas.drawFirstDate) {
          await _saveIncompleteEditorDraft('schedule_incomplete', 'Informe a data do primeiro sorteio ou ative “Sortear manualmente”.'); return;
        }
        if (_f2cfg.rodadas && _f2cfg.rodadas.modo === 'fixo' && _f2cfg.rodadas.n > 1 &&
            !_f2cfg.rodadas.drawManual &&
            !(_f2cfg.parceria === 'super_eight' && _f2cfg.superEightDrawMode === 'single') &&
            !(parseInt(_f2cfg.rodadas.drawIntervalDays, 10) >= 1)) {
          await _saveIncompleteEditorDraft('schedule_incomplete', 'Informe o intervalo entre sorteios ou escolha sorteio manual.'); return;
        }
        if (_f2cfg.parceria === 'super_eight' && _f2cfg.superEightDrawMode === 'rounds' &&
            !_f2cfg.rodadas.drawManual && _f2cfg.rodadas.drawFirstDate) {
          var _firstSuper8 = new Date(_f2cfg.rodadas.drawFirstDate + 'T' + (_f2cfg.rodadas.drawFirstTime || '19:00'));
          var _endSuper8Date = (document.getElementById('tourn-end-date') || {}).value || '';
          var _endSuper8Time = (document.getElementById('tourn-end-time') || {}).value || '23:59';
          var _endSuper8 = new Date(_endSuper8Date + 'T' + _endSuper8Time);
          var _intervalSuper8 = parseInt(_f2cfg.rodadas.drawIntervalDays, 10);
          if (!(_intervalSuper8 >= 1) || isNaN(_firstSuper8.getTime()) || isNaN(_endSuper8.getTime()) ||
              _firstSuper8.getTime() + Math.max(0, _f2cfg.rodadas.n - 1) * _intervalSuper8 * 86400000 >= _endSuper8.getTime()) {
            await _saveIncompleteEditorDraft('schedule_incomplete', _f2cfg.rodadas.n + ' sorteios automáticos exigem que o último aconteça antes do fim da fase. Para um torneio de um dia, escolha sorteio único ou marque “Sortear manualmente”.'); return;
          }
        }
        try {
          var _f2sport = (typeof window._currentSportName === 'function' && window._currentSportName()) || tourData.sport;
          var _f2categories = (window._getCreateFormCategoryData && window._getCreateFormCategoryData().combinedCategories) || tourData.combinedCategories || [];
          var _f2officialGroups = tourData.officialGroupsByCategory || window._editingTournament?.officialGroupsByCategory || {};
          var _f2officialCounts = Object.fromEntries(Object.entries(_f2officialGroups).map(function (entry) { return [entry[0], Array.isArray(entry[1]) ? entry[1].length : 0]; }));
          var _f2out = window.FORMAT2.compileToPhases(_f2cfg, { sport: _f2sport, categories: _f2categories, officialGroupCounts:_f2officialCounts, population:category=>window.ScoreplaceGroupAlternation.population(tourData,category), resultEntry: tourData.resultEntry, lateEnrollment: tourData.lateEnrollment, newMatchups: tourData.newMatchups });
          /* ⛔ A TRAVA DE "não muda depois do sorteio" MORA NO SERVIDOR, não aqui.
           * Eu a tinha escrito neste ponto, lendo `tourData` — que é o objeto NOVO do formulário, não
           * o torneio gravado. Ela nunca via que já existia chave, e ainda seria contornável: trava de
           * cliente não é trava. `politicaDaChave` entrou em `_CONFIG_ESTRUTURAL` no autodraw, e o
           * servidor recusa a alteração com a mesma mensagem dos outros campos estruturais. */
          Object.assign(tourData, _f2out.topLevel);
          if (_f2cfg.parceria === 'super_eight') tourData.allowSelfDeactivation = false;
          else if (window._editingTournament && window._editingTournament.superEight === true) {
            tourData.superEight = false;
            tourData.superEightDrawMode = null;
            tourData.superEightRounds = null;
          }
          tourData.phases = _f2out.phases;
          // O compilador recria phases[]. Preserva os limites que pertencem à
          // classificatória e aos controles próprios das fases posteriores.
          if (Array.isArray(tourData.roundBounds) && tourData.phases[0]) tourData.phases[0].roundBounds = tourData.roundBounds.slice();
          var _elimBounds = _f2cfg && _f2cfg.eliminatoria && _f2cfg.eliminatoria.roundBounds;
          if (Array.isArray(_elimBounds) && _elimBounds.length && tourData.phases.length > 1) {
            tourData.phases[tourData.phases.length - 1].roundBounds = _elimBounds.slice();
          }
          tourData.fmt2 = _f2cfg;
          tourData._allowConfigReset = true;
          if (tourData.format === 'Fase de Grupos') { tourData.ligaRoundFormat = 'standard'; tourData.ligaDrawMode = 'standard'; }
          if (window._log) window._log('[save] format2: ' + window.FORMAT2.summary(_f2cfg) + ' | phases=' + _f2out.phases.length);
        } catch (_f2e) {
          if (window._warn) window._warn('[save] format2 compile falhou: ' + _f2e);
          await _saveIncompleteEditorDraft('format_incomplete', 'O formato ainda não pode ser sorteado: ' + (_f2e && _f2e.message || 'confira as fases e suas regras.')); return;
        }
        // v2.6.49: nome custom da Fase 1 persiste SEMPRE. Gravado como espelho top-level
        // (as fases compiladas pelo format2 já trazem seus próprios nomes canônicos).
        var _p1NameAll = document.getElementById('phase1-name');
        tourData.phase1Name = (_p1NameAll && _p1NameAll.value.trim()) || '';

        // Tiebreakers (ordem configurada pelo organizador)
        var rankingPrimaryEl = document.getElementById('ranking-primary');
        tourData.rankingPrimary = rankingPrimaryEl && ['games_diff', 'wins', 'points'].indexOf(rankingPrimaryEl.value) >= 0 ? rankingPrimaryEl.value : 'games_diff';
        const tbList = document.getElementById('tiebreaker-list');
        if (tbList) {
          tourData.tiebreakers = Array.from(tbList.querySelectorAll('li')).map(li => li.dataset.tb).filter(Boolean);
        }
        // v2.2.47: critérios movidos pra "não considerados" (inclui antiguidade/juventude por padrão)
        const tbExcl = document.getElementById('tiebreaker-excluded-list');
        if (tbExcl) {
          tourData.tiebreakersExcluded = Array.from(tbExcl.querySelectorAll('li')).map(li => li.dataset.tb).filter(Boolean);
        }
        if (_f2cfg && _f2cfg.tieResolution === 'singles_then_draw') {
          tourData.tiebreakersExcluded = Array.from(new Set((tourData.tiebreakers || []).concat(tourData.tiebreakersExcluded || [])));
          tourData.tiebreakers = [];
        }
        // A lista vazia é uma escolha explícita: só o critério principal decide
        // a tabela; uma simples pode resolver a fronteira entre destinos.
        if (_f2cfg && _f2cfg.tieResolution === 'singles_draw_two') {
          // O sorteio dos dois atletas pertence ao método da simples, nunca à
          // ordem esportiva da classificação. Não o reintroduza no save.
          tourData.tiebreakers = (tourData.tiebreakers || []).filter(function (key) { return key !== 'sorteio'; });
          tourData.tiebreakersExcluded = Array.from(new Set((tourData.tiebreakersExcluded || []).concat('sorteio')));
        } else if (_f2cfg && _f2cfg.tieResolution && _f2cfg.tieResolution !== 'singles_then_draw' &&
            (!editId || (editingTournament && editingTournament.rulesContractVersion >= 2)) &&
            Array.isArray(tourData.tiebreakers) && tourData.tiebreakers.length) {
          tourData.tiebreakers = tourData.tiebreakers.filter(function (key) { return key !== 'sorteio'; });
          tourData.tiebreakers.push('sorteio');
          if (Array.isArray(tourData.tiebreakersExcluded)) {
            tourData.tiebreakersExcluded = tourData.tiebreakersExcluded.filter(function (key) { return key !== 'sorteio'; });
          }
        }

        // Sistema de Pontos Avançado: vale em qualquer CLASSIFICATÓRIA (tem tabela de pontos).
        // v4.4.59 (pedido do dono): antes só Liga/Suíço; agora também Fase de Grupos / Pontos
        // Corridos do format2 — o motor de classificação já aplica advancedScoring em qualquer
        // formato (bracket-logic). Gate pela config do format2 (classifAtiva), não pelo
        // #select-formato (que é legado/instável no fluxo format2). Sem classificatória
        // (eliminação direta) → sem pontos avançados.
        var _f2cForAdv = (typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null;
        var _advStandings = (formatValue === 'liga' || formatValue === 'suico') ||
                            (_f2cForAdv ? _f2cForAdv.classifAtiva === true : false);
        var _advEnabled = document.getElementById('adv-scoring-enabled');
        if (_advStandings && _advEnabled) {
          var _advCats = {};
          Array.from(document.querySelectorAll('#adv-scoring-body .adv-row')).forEach(function(row) {
            var key = row.dataset.advKey;
            if (!key) return;
            var en = row.querySelector('.adv-enabled');
            var val = row.querySelector('.adv-value');
            _advCats[key] = {
              enabled: !!(en && en.checked),
              value: val ? (parseInt(val.value, 10) || 0) : 0
            };
          });
          var _applyLiveEl = document.getElementById('adv-apply-live');
          tourData.advancedScoring = {
            enabled: !!_advEnabled.checked,
            categories: _advCats,
            // v2.3.12: default true (aplica); false = pontos de placar ao vivo não contam
            applyLiveScoring: _applyLiveEl ? !!_applyLiveEl.checked : true
          };
        } else {
          tourData.advancedScoring = null;
        }

        // Categorias (gênero + habilidade) — todos os formatos
        var catData = window._getCreateFormCategoryData ? window._getCreateFormCategoryData() : {};
        tourData.genderCategories = catData.genderCategories || [];
        tourData.skillCategories = catData.skillCategories || [];
        // v1.15.25: rigor da inscrição (casual/moderado/oficial) — política geral do torneio.
        if (!document.getElementById('rigor-section')?.disabled) {
          tourData.rigor = document.getElementById('tourn-rigor')?.value || 'casual';
          var _rchk = id => !!document.getElementById(id)?.checked;
          tourData.rigorRequire = { gender: _rchk('rigor-req-gender'), category: _rchk('rigor-req-category'), age: _rchk('rigor-req-age'), history: _rchk('rigor-req-history') };
        }
        tourData.ageCategories = catData.ageCategories || []; // v1.2.0
        tourData.customCategories = catData.customCategories || []; // v2.1.80
        tourData.combinedCategories = catData.combinedCategories || [];
        tourData.excludedCategories = catData.excludedCategories || [];
        // Ausente em torneio antigo não é sinônimo de "gratuito pelo app". Só
        // muda a origem quando o organizador escolher explicitamente; eventos
        // concluídos (como o Neon) não são regravados por esta novidade.
        if (!editId || window._registrationSettingsTouched || (window._editingTournament && window._editingTournament.registrationSettings)) {
          try { tourData.registrationSettings = window._readRegistrationSettings(); }
          catch (error) {
            window.ScoreplaceFormOverview?.reveal(document.getElementById('form-create-tournament'), 'registration-settings');
            var registrationDetails = document.getElementById('registration-settings');
            if (registrationDetails) registrationDetails.open = true;
            showAlertDialog('Valor da inscrição', error.message, null, { type:'warning' });
            return;
          }
        }

        // A ESCOLHA DA TELA VENCE, e vale pra QUALQUER formato — não só Liga. É ela que o
        // motor lê no sorteio, inclusive o automático (a CF autoDraw roda o mesmo motor).
        // Fica ANTES de gravar: payload sai pronto, sem depender de mutação pós-save.
        if (window._drawBalanceConfirmed && typeof window._drawBalanceChoice === 'boolean') {
          tourData.equilibrado = window._drawBalanceChoice;
        }
        window._drawBalanceConfirmed = false; window._drawBalanceChoice = undefined;

        /* ── L6.R2.1 · A FRONTEIRA DE TIPO DO LOCAL ────────────────────────────────────
         * ÚLTIMO ponto antes de gravar, e vale pros DOIS caminhos (criar e editar) — é o
         * que garante que `venueLat`/`venueLon` cheguem ao banco como number|null e nunca
         * como string. O bug de origem foi exatamente este: `latEl.value = place.location
         * .lat()` converte pra texto, e `agenda-core` só usa coordenada `typeof number`,
         * então a resolução de fuso por coordenada estava morta POR TIPO (L6.R2.P0).
         * ⛔ Aqui NÃO se deduz fuso: só se normaliza o LOCAL. */
        if (window._venueGeo && typeof window._venueGeo.normalizarLocal === 'function') {
          window._venueGeo.normalizarLocal(tourData);
        }

        if (editId) {
          tourData.id = editId;
          const idx = window.AppStore.tournaments.findIndex(tour => tour.id.toString() === editId.toString());
          if (idx === -1) throw new Error('Torneio não encontrado. Atualize a página.');
          if (idx !== -1) {
            const t = window.AppStore.tournaments[idx];
            // Detect meaningful changes to notify participants
            var _changes = [];
            var _checkFields = {
              name: _t('create.fieldName'), startDate: _t('create.fieldStartDate'), endDate: _t('create.fieldEndDate'),
              venue: _t('create.fieldVenue'), format: _t('create.fieldFormat'), maxParticipants: _t('create.fieldMaxParts'),
              enrollmentMode: _t('create.fieldEnrollMode'), registrationLimit: _t('create.fieldRegLimit')
            };
            Object.keys(_checkFields).forEach(function(k) {
              if (tourData[k] !== undefined && String(tourData[k] || '') !== String(t[k] || '')) {
                _changes.push(_checkFields[k]);
              }
            });
            // L7.P1.34: nenhuma alteração local é tratada como salva. A Function
            // valida a configuração contra o documento fresco e devolve o estado canônico.
            var hasPublishedGames = Number(t._nJogos || 0) > 0 ||
              Number(t._nPartes && t._nPartes.matches || 0) > 0 ||
              (Array.isArray(t.matches) && t.matches.length > 0) ||
              (Array.isArray(t.rounds) && t.rounds.length > 0) ||
              (Array.isArray(t.groups) && t.groups.length > 0);
            // Campo de imagem vazio durante a hidratação não é pedido de remoção.
            // Só o botão ✕ pode remover o logo; a capa só sai se o modo foi
            // explicitamente trocado de foto para cor.
            if (!tourData.logoData && !window._logoRemovalRequested) delete tourData.logoData;
            if (hasPublishedGames) {
              // A grade publicada é outro documento lógico. Editar datas, nome ou
              // outras opções da ficha nunca reenvia a proposta de sorteio.
              delete tourData.scheduleWindow;
              delete tourData.tvLayout;
              delete tourData.tvScreens;
              delete tourData.logoData;
              // Campos recompostos pelo formulário podem diferir em defaults
              // históricos. Depois do sorteio, nenhum deles é intenção de edição.
              ['advancedScoring', 'rankingPrimary', 'tiebreakers',
                'tiebreakersExcluded', 'rankingSitOutScoring'].forEach(function (key) {
                delete tourData[key];
              });
              // A capa pertence à personalização, não à grade publicada.
              // coverImagePatch já distingue foto nova, remoção pelo modo cor
              // e campo vazio enquanto uma foto existente ainda hidrata.
            }
            // Marca e TV têm comandos estreitos próprios. A ficha principal não
            // reenvia seus valores, inclusive defaults e imagens ainda em carga.
            ['dateCardColors','logoData','logoLocked','logoShape','logoRadius','logoAspect',
              'coverPhotoData','coverMode','coverColor','coverGradientColor','coverGradientEnabled',
              'coverGradientAngle','coverGradientBalance','coverGradientBlend','titleColor',
              'tvLayout','tvScreens','tvActiveScreen','tvResultVisibility','tvRotation'].forEach(function(key) {
              delete tourData[key];
            });
            var _promoteDraftState = window._tournamentEditDraftState;
            if (_promoteDraftState && _promoteDraftState.tournamentId === String(editId) && _promoteDraftState.revision)
              tourData._clearEditorDraftRevision = _promoteDraftState.revision;
            if (tvDirty || Object.keys(brandingPatch).length) {
              delete brandingPatch.name;
              var saveSteps = [{ key: 'form', run: function () { return window.AppStore.addTournament(tourData); } }];
              if (Object.keys(brandingPatch).length) saveSteps.push({ key: 'branding', run: function () {
                return window.AppStore.addTournament(Object.assign({ id:editId }, brandingPatch));
              } });
              if (tvDirty) saveSteps.push({ key: 'tv', run: function () {
                if (typeof window._tvEditorSaveChanges !== 'function') throw new Error('TV editor unavailable');
                return window._tvEditorSaveChanges();
              } });
              await window.ScoreplaceFormOverview.runSaveSteps(saveSteps);
            } else {
              await window.AppStore.addTournament(tourData);
            }
            if (_promoteDraftState && _promoteDraftState.tournamentId === String(editId)) window._tournamentEditDraftState = null;
            var _freshEdit = window.AppStore.tournaments.find(function (x) { return String(x.id) === String(editId); }) || t;
            // A presença é um comando próprio; só é sincronizada depois de a configuração
            // canônica ter sido aceita no servidor.
            try {
              var _cuEdit = window.AppStore && window.AppStore.currentUser;
              if (_cuEdit && _cuEdit.uid && typeof window._syncTournamentPresencePlan === 'function') window._syncTournamentPresencePlan(_freshEdit, _cuEdit);
            } catch (_se) {}
            if (_changes.length > 0 && _freshEdit.organizerOnly !== true && window._notifyTournamentParticipants) {
              var changeMsg = 'O torneio "' + name + '" foi atualizado: ' + _changes.join(', ') + '.';
              window._notifyTournamentParticipants(_freshEdit, {
                type: 'tournament_updated', message: changeMsg, level: 'important'
              }, _freshEdit.creatorUid);   // ⛔ exclui por UID: o e-mail saiu do documento (LGPD)
            }
          }
          showNotification(window._t('create.tournamentUpdated'), '', 'success');
        } else {
          // Feature gate: limite de torneios no plano Free
          if (!window._canCreateTournament()) {
            // v1.0.59-beta: GA4 — sinal forte de monetização
            try {
              if (typeof window._trackFreeTierLimitHit === 'function') window._trackFreeTierLimitHit('tournaments_active');
            } catch (_e) {}
            window._showUpgradeModal('tournaments');
            return;
          }
          var form = document.getElementById('form-create-tournament');
          if (window._tvEditorPrepareRotation) tourData._prepareTvRotation = window._tvEditorPrepareRotation();
          if (form) form._pendingCreation = form._pendingCreation || tourData;
          createdId = await window.AppStore.addTournament((form && form._pendingCreation) || tourData);
          if (form) delete form._pendingCreation;
          showNotification(window._t('create.tournamentCreated'), window._t('create.tournamentCreatedMsg', {name: name}), 'success');
          // v1.0.59-beta: GA4 — tournament_created
          try {
            if (typeof window._trackTournamentCreated === 'function') window._trackTournamentCreated(tourData);
          } catch (_e) {}
          // Trophy hook — tournament created milestone
          setTimeout(function() {
            try { if (typeof window._trophyOnTournamentCreated === 'function') window._trophyOnTournamentCreated(tourData); } catch(_te) {}
          }, 500);
        }

        // addTournament já persiste criação pela porta especializada e edição pela
        // transação fresca. Não sincronize o snapshot inteiro depois disso.

        // Autoenquadramento é uma Function: lê perfil e torneio canônicos, sem
        // alterar a cópia criada na tela antes da confirmação do servidor.
        var _autoAssignTid = editId || createdId;
        if (_autoAssignTid && window._autoAssignCategoriesAsync) {
          window._autoAssignCategoriesAsync(_autoAssignTid).then(function(n) {
            if (n > 0) showNotification(window._t('create.autoAssigned'), window._t('create.autoAssignedMsg', {n: n}), 'info');
          }).catch(function() {});
        }

        // Notify friends about new tournament (only for new, not edit)
        if (!editId && typeof window._sendUserNotification === 'function') {
          var _cu = window.AppStore.currentUser;
          var _newTour = window.AppStore.tournaments.find(function (t) { return String(t.id) === String(createdId); });
          if (_cu && _newTour && Array.isArray(_cu.friends) && _cu.friends.length > 0) {
            var _tFnCreate = window._t || function(k) { return k; };
            var _createMsg = _tFnCreate('notif.newTournamentByFriend').replace('{friend}', _cu.displayName || 'Um amigo').replace('{name}', _newTour.name || 'Torneio');
            // v0.17.8: dedup pra evitar duplicatas (email + uid pra mesma
            // pessoa) e self-notification (auto-amizade via bug histórico).
            var _ctFriends = (typeof window._dedupFriendsForNotify === 'function')
              ? window._dedupFriendsForNotify(_cu.friends, _cu.uid)
              : _cu.friends;
            _ctFriends.forEach(function(friendUid) {
              window._sendUserNotification(friendUid, {
                type: 'tournament_created',
                message: _createMsg,
                tournamentId: String(_newTour.id),
                tournamentName: _newTour.name || '',
                level: 'all'
              });
            });
          }
        }

        if (typeof window.updateViewModeVisibility === 'function') window.updateViewModeVisibility();
        // v1.3.13-beta: a navegação pra hash logo abaixo já tira o user da
        // rota #novo-torneio. closeModal continua sendo chamado pra cobrir
        // o caminho legacy (caso algum call-site ainda faça openModal).
        closeModal('modal-create-tournament');

        // Re-render: força atualização completa da view
        if (!editId) {
          const newId = createdId;
          window.location.hash = `#tournaments/${newId}`;
        } else {
          // v1.6.5-beta: navega de volta ao card do torneio após edição
          const cutReview=window._phaseGridCutEdit?.id===String(editId);
          if (cutReview) delete window._phaseGridCutEdit;
          window.location.hash = '#tournaments/' + editId;
          if (cutReview) window.requestAnimationFrame(function () {
            if (window.location.hash==='#tournaments/'+editId) window._openMonarchPreDrawReview?.(editId);
          });
        }
      } catch (err) {
        if (err && Array.isArray(err.receipt)) {
          var receiptMessage = window.ScoreplaceFormOverview.receiptText(err.receipt, window._t);
          window.ScoreplaceFormOverview.report(document.getElementById('form-create-tournament'), receiptMessage);
          showNotification(window._t('create.receipt.title'), receiptMessage, 'error');
          return;
        }
        window.ScoreplaceFormOverview?.report(document.getElementById('form-create-tournament'),
          String(err && err.message || err));
        // A ficha pode trazer valores antigos de quadras/duração junto com um nome
        // novo. Se a grade já foi publicada, salve só o nome após a recusa do
        // servidor; a proteção dos jogos continua intacta.
        var renameId = (document.getElementById('edit-tournament-id') || {}).value;
        var requestedName = ((document.getElementById('tourn-name') || {}).value || '').trim();
        var currentTournament = renameId && window.AppStore.tournaments.find(function (item) {
          return String(item.id) === String(renameId);
        });
        if (otherChanges && (tvDirty || Object.keys(brandingPatch || {}).length)) {
          window._error('Erro ao salvar ficha conjunta:', err);
          showNotification(window._t('auth.error'), String(err && err.message || err), 'error');
          return;
        }
        if (currentTournament && requestedName && requestedName !== currentTournament.name &&
            /A grade de jogos publicados não pode mudar depois do sorteio/.test(String(err && err.message || ''))) {
          try {
            await window.AppStore.addTournament({ id: renameId, name: requestedName });
            showNotification('Nome do torneio salvo', 'As demais alterações da ficha não foram salvas.', 'success');
            closeModal('modal-create-tournament');
            window.location.hash = '#tournaments/' + renameId;
            return;
          } catch (renameError) { err = renameError; }
        }
        // A ficha ampla pode reenviar insumos da grade publicada ao salvar só a
        // tela No ar. A TV tem uma porta de escrita própria: persiste apenas os
        // campos visuais, sem afrouxar a proteção da grade já sorteada.
        var tvEditId = (document.getElementById('edit-tournament-id') || {}).value;
        if (tvEditId && /A grade de jogos publicados não pode mudar depois do sorteio/.test(String(err && err.message || '')) &&
            typeof window._tvEditorHasChanges === 'function' && window._tvEditorHasChanges() &&
            typeof window._tvEditorSaveChanges === 'function') {
          try {
            await window._tvEditorSaveChanges();
            showNotification('Tela No ar salva', 'As alterações da tela foram publicadas. Outras alterações da ficha não foram salvas.', 'success');
            return;
          } catch (tvError) { err = tvError; }
        }
        window._error('Erro ao salvar torneio:', err);
        showNotification(window._t('auth.error'), window._t('create.saveError', {msg: err.message}), 'error');
      } finally {
        window._logoRemovalRequested = false;
        window._coverModeChosenByUser = false;
        window._coverRemovalRequested = false;
        if (saveButton && typeof window._spinButtonDone === 'function') window._spinButtonDone(saveButton);
        else if (saveButton) saveButton.disabled = false;
      }
  };
  const btnSave = document.getElementById('btn-save-tournament');
  if (btnSave) btnSave.addEventListener('click', window._saveTournamentClickHandler);
  window._registrationSettingsTouched = false;
  window._registrationSettingsOriginal = null;
  window._setRegistrationSource('scoreplace', false);
  window._renderRegistrationPrices();
  window._renderEstimatedGameHours();
  window._syncCoverAngle(135);
  window._syncCoverBalance(50);
  var readyForm = document.getElementById('form-create-tournament');
  if (readyForm) readyForm.dataset.editorReady = 'true';
}

// ─── v2.1.33: datas/horários NUNCA são sugeridos — ficam em branco por padrão.
// Limpa os 6 campos de data/hora. Chamado ao abrir torneio NOVO e ao aplicar
// template (templates não carregam datas — são específicas de cada evento).
window._blankTournamentDates = function() {
  window._estimatedGameHoursState = null;
  window._phaseCallOrderState = null;
  ['tourn-reg-open-date', 'tourn-reg-open-time', 'tourn-reg-date', 'tourn-reg-time', 'tourn-start-date', 'tourn-start-time', 'tourn-end-date', 'tourn-end-time'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.value = '';
  });
  window._estimatedGameHoursState = {saved:null,valuesByDay:{},categoryByKey:{},distributionByCategory:{},
    globalStartBaseline:'',globalEndBaseline:'23:59',touched:false,locked:false,isNew:true};
  window._renderEstimatedGameHours();
};

// ─── v2.1.32: Locais preferidos do organizador (1 clique no Criar Torneio) ──
// Se o usuário tem locais preferidos no perfil, mostra chips abaixo do campo de
// local — clicar preenche todos os campos do local de uma vez.
// v2.1.50: o container é SEMPRE renderizado no build do form (mesmo vazio); o
// conteúdo é preenchido por _hydrateVenuePrefChips() depois que o perfil carrega
// (preferredLocations pode chegar async → antes ficava vazio "pra sempre").
window._venuePrefChipsHtml = function() {
  return '<div id="venue-pref-chips" style="margin-bottom:8px;"></div>';
};
window._hydrateVenuePrefChips = function() {
  var box = document.getElementById('venue-pref-chips');
  if (!box) return;
  var cu = window.AppStore && window.AppStore.currentUser;
  var locs = (cu && Array.isArray(cu.preferredLocations)) ? cu.preferredLocations : [];
  if (!locs.length) { box.innerHTML = ''; return; }
  var _sh = window._safeHtml || function(s) { return String(s == null ? '' : s); };
  var chips = locs.map(function(loc, i) {
    var full = (loc && (loc.label || loc.name)) || ('Local ' + (i + 1));
    var nm = window._venueNameOnly(full); // v2.1.44: só o nome, sem endereço
    return '<button type="button" data-pref-chip="' + i + '" onclick="window._venuePickPreferred(' + i + ')" ' +
      'style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);color:var(--sp-c-34d399,#34d399);border-radius:999px;padding:5px 12px;font-size:0.76rem;font-weight:700;cursor:pointer;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;">⭐ ' + _sh(nm) + '</button>';
  }).join('');
  box.innerHTML = '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;max-width:100%;overflow:hidden;">' +
    '<span style="font-size:0.72rem;color:var(--text-muted);flex-shrink:0;">Preferidos:</span>' + chips +
  '</div>';
};
// v2.1.44: extrai só o NOME do local (descarta o endereço após " — "/" - ").
window._venueNameOnly = function(label) {
  var s = String(label == null ? '' : label).trim();
  var m = s.split(/\s+[—–-]\s+/);
  return (m && m[0] ? m[0] : s).trim();
};
// v2.1.59: detecta label tipo "−23.6021, −46.7124" (coordenadas) — o usuário
// prefere nome/endereço, então esses são substituídos no backfill.
window._looksLikeCoordsLabel = function(label) {
  var s = String(label == null ? '' : label).trim();
  if (!s) return true; // vazio também é candidato a receber nome
  return /^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(s);
};
// v2.1.44: extrai o ENDEREÇO (parte após o separador), se houver.
window._venueAddrOnly = function(label) {
  var s = String(label == null ? '' : label).trim();
  var idx = s.search(/\s+[—–-]\s+/);
  return idx >= 0 ? s.slice(idx).replace(/^\s+[—–-]\s+/, '').trim() : '';
};
window._venuePickPreferred = function(idx) {
  var cu = window.AppStore && window.AppStore.currentUser;
  var locs = (cu && Array.isArray(cu.preferredLocations)) ? cu.preferredLocations : [];
  var loc = locs[idx];
  if (!loc) return;
  var full = loc.label || loc.name || '';
  var name = window._venueNameOnly(full);
  var addr = loc.address || window._venueAddrOnly(full) || '';
  var lon = (loc.lng != null) ? loc.lng : (loc.lon != null ? loc.lon : '');
  var _set = function(id, v) { var el = document.getElementById(id); if (el) el.value = (v == null ? '' : v); };
  _set('tourn-venue', name);              // só o nome no campo
  _set('tourn-venue-lat', loc.lat != null ? loc.lat : '');
  _set('tourn-venue-lon', lon);
  _set('tourn-venue-address', addr);
  _set('tourn-venue-place-id', loc.placeId || '');
  var vEl = document.getElementById('tourn-venue');
  if (vEl) vEl._lastSelectedVenue = name;
  // realça o chip escolhido
  var chips = document.querySelectorAll('[data-pref-chip]');
  Array.prototype.forEach.call(chips, function(c) {
    var on = c.getAttribute('data-pref-chip') === String(idx);
    c.style.background = on ? 'rgba(16,185,129,0.28)' : 'rgba(16,185,129,0.08)';
    c.style.borderColor = on ? '#34d399' : 'rgba(16,185,129,0.25)';
  });
  if (typeof showNotification === 'function') showNotification('📍 Local definido', name, 'success');
  // puxa quadras + acesso do cadastro (resolve por placeId OU nome) e, se o
  // preferido estava sem placeId, grava de volta no perfil (corrige o banco).
  if (typeof window._pullRegisteredVenueData === 'function') window._pullRegisteredVenueData(loc.placeId || '', name, idx);
};

// v2.1.59: cache único da lista de venues (1 read por abertura do form).
window._allVenuesCache = null;
window._loadAllVenuesOnce = async function() {
  if (Array.isArray(window._allVenuesCache)) return window._allVenuesCache;
  if (!window.VenueDB || typeof window.VenueDB.listVenues !== 'function') { window._allVenuesCache = []; return []; }
  try { window._allVenuesCache = (await window.VenueDB.listVenues({}, { limit: 1000 })) || []; }
  catch (e) { window._allVenuesCache = []; }
  return window._allVenuesCache;
};

// v2.1.59: resolve o DOC do venve cadastrado por placeId OU por NOME (sem usar
// coordenadas). Cobre o caso em que o preferido do perfil não tem placeId mas o
// local está cadastrado na plataforma sob o placeId do Google (ou custom:slug).
window._resolveRegisteredVenueDoc = async function(placeId, name) {
  if (!window.VenueDB || typeof window.VenueDB.loadVenue !== 'function') return null;
  try {
    // 1) chave por placeId
    if (placeId && typeof window.VenueDB.venueKey === 'function') {
      var v = await window.VenueDB.loadVenue(window.VenueDB.venueKey(placeId, name || ''));
      if (v) return v;
    }
    // 2) chave por nome-slug (custom:<slug>)
    if (name && typeof window.VenueDB.venueKey === 'function') {
      var k = window.VenueDB.venueKey('', name);
      if (k) { var v2 = await window.VenueDB.loadVenue(k); if (v2) return v2; }
    }
    // 3) varredura por NOME limpo: exato primeiro, depois "contém" (com guarda
    //    de tamanho ≥6 pra evitar match frouxo).
    var target = (window._cleanVenueName ? window._cleanVenueName(name || '') : String(name || '')).trim().toLowerCase();
    if (target) {
      var all = await window._loadAllVenuesOnce();
      var _cn = function(v) { return (window._cleanVenueName ? window._cleanVenueName(v.name || '') : String(v.name || '')).trim().toLowerCase(); };
      for (var i = 0; i < all.length; i++) { if (_cn(all[i]) === target) return all[i]; }
      if (target.length >= 6) {
        for (var j = 0; j < all.length; j++) {
          var cn = _cn(all[j]);
          if (cn && cn.length >= 6 && (cn.indexOf(target) !== -1 || target.indexOf(cn) !== -1)) return all[j];
        }
      }
    }
  } catch (e) {}
  return null;
};

// Persiste preferredLocations corrigidos no perfil (Firestore).
window._persistPreferredLocations = async function() {
  var cu = window.AppStore && window.AppStore.currentUser;
  if (!cu || !cu.uid || !window.FirestoreDB) return;
  try {
    await window.FirestoreDB.savePreferredLocations(cu.preferredLocations || []);
  } catch (e) { window._warn && window._warn('[pref backfill] persist falhou:', e && e.message); }
};

// v2.1.59: se o local está cadastrado, puxa nº de quadras e acesso. Resolve por
// placeId OU nome. Se o preferido (prefIdx) estava sem placeId, grava o
// placeId/_id + endereço de volta no perfil — corrige o banco.
// v2.1.60: modalidade selecionada no form (sem o emoji do botão).
window._currentFormSport = function() {
  var active = document.querySelector('.sport-btn-active');
  var raw = active ? active.getAttribute('data-sport') : '';
  if (!raw) { var ss = document.getElementById('select-sport'); raw = (ss && ss.value) ? ss.value : ''; }
  return String(raw || '').replace(/^[^\wÀ-ɏ]+/u, '').trim();
};
// v2.1.62: nº de quadras do venve EXCLUSIVAMENTE da MODALIDADE escolhida.
// courts[] é um array de GRUPOS por modalidade, cada um com `count` (ex.: Beach
// Tennis=9, Tênis=14). Soma SÓ os grupos que incluem a modalidade. Se o local
// não oferece a modalidade, retorna 0 (NÃO usa total genérico — não se joga
// beach tennis em quadra de tênis).
window._venueCourtsForSport = function(v, sport) {
  var courts = Array.isArray(v && v.courts) ? v.courts : [];
  var sportLow = String(sport || '').trim().toLowerCase();
  if (!courts.length || !sportLow) return 0;
  var sumSport = 0;
  courts.forEach(function(c) {
    var sps = Array.isArray(c && c.sports) ? c.sports.map(function(s) { return String(s).trim().toLowerCase(); }) : [];
    if (sps.indexOf(sportLow) !== -1) { var cnt = parseInt(c && c.count, 10); sumSport += (isNaN(cnt) || cnt < 1) ? 1 : cnt; }
  });
  return sumSport;
};
// v2.1.62: re-puxa o nº de quadras (e reaplica acesso) do local atualmente
// selecionado no form, para a modalidade atual. Chamado ao trocar a modalidade.
window._refreshVenueCourtsForSport = async function() {
  var pidEl = document.getElementById('tourn-venue-place-id');
  var nameEl = document.getElementById('tourn-venue');
  var placeId = pidEl ? pidEl.value : '';
  var name = nameEl ? (nameEl._lastSelectedVenue || nameEl.value) : '';
  if (!placeId && !name) return;
  try {
    var v = await window._resolveRegisteredVenueDoc(placeId, name);
    if (!v) return;
    var sport = window._currentFormSport();
    var count = window._venueCourtsForSport(v, sport);
    var cc = document.getElementById('tourn-court-count');
    if (count > 0) {
      if (cc) { cc.value = count; if (window._onCourtCountChange) { try { window._onCourtCountChange(); } catch (e) {} } }
      if (typeof showNotification === 'function') showNotification('🏟️ ' + count + ' quadra(s) de ' + sport, 'No ' + (v.name || 'local') + '.', 'info');
    } else if (typeof showNotification === 'function') {
      showNotification('⚠️ Sem quadras de ' + sport, (v.name || 'Esse local') + ' não tem quadras dessa modalidade cadastradas — confira o nº de quadras.', 'warning');
    }
    // acesso não muda com a modalidade, mas reaplica pra garantir
    if (v.accessPolicy) {
      var arr = (v.accessPolicy === 'public') ? ['public'] : ['members'];
      var ae = document.getElementById('tourn-venue-access');
      if (ae) ae.value = arr.join(',');
      if (window._applyVenueAccessUI) { try { window._applyVenueAccessUI(arr); } catch (e) {} }
    }
  } catch (e) {}
};
window._pullRegisteredVenueData = async function(placeId, name, prefIdx) {
  try {
    var v = await window._resolveRegisteredVenueDoc(placeId, name);
    if (!v) return null;
    var count = window._venueCourtsForSport(v, window._currentFormSport());
    if (count > 0) {
      var ccEl = document.getElementById('tourn-court-count');
      if (ccEl) { ccEl.value = count; if (typeof window._onCourtCountChange === 'function') { try { window._onCourtCountChange(); } catch (e) {} } }
    }
    if (v.accessPolicy) {
      var arr = (v.accessPolicy === 'public') ? ['public'] : ['members'];
      var accessEl = document.getElementById('tourn-venue-access');
      if (accessEl) accessEl.value = arr.join(',');
      if (typeof window._applyVenueAccessUI === 'function') { try { window._applyVenueAccessUI(arr); } catch (e) {} }
    }
    if ((count > 0 || v.accessPolicy) && typeof showNotification === 'function') {
      showNotification('🏟️ Local cadastrado', (count > 0 ? count + ' quadra(s)' : '') + (v.accessPolicy ? (count > 0 ? ' · ' : '') + (v.accessPolicy === 'public' ? 'aberto' : 'restrito') : '') + ' — preenchido do cadastro.', 'info');
    }
    // backfill: grava placeId/_id + endereço no preferido que estava sem
    var realId = v.placeId || v._id || '';
    if (realId && (prefIdx != null) && !placeId) {
      var cu = window.AppStore && window.AppStore.currentUser;
      var loc = (cu && Array.isArray(cu.preferredLocations)) ? cu.preferredLocations[prefIdx] : null;
      if (loc && !loc.placeId) {
        loc.placeId = realId;
        if (v.address && !loc.address) loc.address = v.address;
        if (v.name && !loc.name) loc.name = v.name;
        if (v.name && window._looksLikeCoordsLabel(loc.label)) loc.label = v.name + (v.address ? ' — ' + v.address : '');
        var hid = document.getElementById('tourn-venue-place-id'); if (hid) hid.value = realId;
        await window._persistPreferredLocations();
      }
    }
    return v;
  } catch (e) { return null; }
};

// v2.1.59: percorre TODOS os preferidos do perfil; pra cada um sem placeId,
// resolve o venve cadastrado por nome e grava placeId/_id + endereço de volta
// (corrige o banco de uma vez). Roda ao abrir o form de criar/editar torneio.
window._backfillPreferredVenueIds = async function() {
  var cu = window.AppStore && window.AppStore.currentUser;
  if (!cu || !cu.uid || !Array.isArray(cu.preferredLocations) || !cu.preferredLocations.length) return;
  var changed = false;
  for (var i = 0; i < cu.preferredLocations.length; i++) {
    var loc = cu.preferredLocations[i];
    if (!loc || loc.placeId) continue; // já tem placeId
    var nm = window._venueNameOnly ? window._venueNameOnly(loc.label || loc.name || '') : (loc.name || loc.label || '');
    if (!nm) continue;
    var v = await window._resolveRegisteredVenueDoc('', nm);
    var realId = v && (v.placeId || v._id);
    if (realId) {
      loc.placeId = realId;
      if (v.address && !loc.address) loc.address = v.address;
      if (v.name && !loc.name) loc.name = v.name;
      if (v.name && window._looksLikeCoordsLabel(loc.label)) loc.label = v.name + (v.address ? ' — ' + v.address : '');
      changed = true;
    }
  }
  if (changed) {
    await window._persistPreferredLocations();
    if (typeof window._hydrateVenuePrefChips === 'function') window._hydrateVenuePrefChips();
  }
};

// ── GSM Config Modal and Functions ──
// FONTE ÚNICA de leitura dos campos ocultos #gsm-* → objeto `scoring` do torneio.
// Usada pelo SAVE (tourData.scoring) e pela seção "Formato da Partida" da fase ELIMINATÓRIA
// (que começa herdando exatamente o que a fase inicial tem). Antes o save montava esse objeto
// inline; duas cópias da mesma leitura divergiriam na primeira mudança de campo.
window._gsmReadHidden = function () {
  var g = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
  var out = {
    type: g('gsm-type') || 'simple',
    setsToWin: parseInt(g('gsm-setsToWin')) || 1,
    gamesPerSet: parseInt(g('gsm-gamesPerSet')) || 6,
    tiebreakEnabled: g('gsm-tiebreakEnabled') === 'true',
    tiebreakPoints: parseInt(g('gsm-tiebreakPoints')) || 7,
    tiebreakMargin: parseInt(g('gsm-tiebreakMargin')) || 2,
    twoPointAdvantage: g('gsm-twoPointAdvantage') !== 'false',
    setTwoPointAdvantage: g('gsm-setTwoPointAdvantage') !== 'false',
    tiebreakTwoPointAdvantage: g('gsm-tiebreakTwoPointAdvantage') !== 'false',
    superTiebreak: g('gsm-superTiebreak') === 'true',
    superTiebreakPoints: parseInt(g('gsm-superTiebreakPoints')) || 10,
    countingType: g('gsm-countingType') || 'numeric',
    // Vantagem (deuce) = derivada do esporte (só Tênis), nunca escolha manual.
    advantageRule: (typeof window._gsmGetAdvantageForSport === 'function') ? window._gsmGetAdvantageForSport() : (g('gsm-advantageRule') === 'true'),
    fixedSet: g('gsm-fixedSet') === 'true',
    ...(g('gsm-customRulesVersion') === '1' ? { customRulesVersion: 1 } : {}),
    fixedSetGames: parseInt(g('gsm-fixedSetGames')) || 6
  };
  // ⭐ 2.1: o gatilho do empate é GRAVADO mesmo se o organizador nunca abriu o painel de
  // formato. Isto era efeito colateral da seção solta que saiu; virou regra do SAVE, que é
  // onde deveria estar desde sempre. Sem ele o campo fica vazio e passa a ser re-derivado do
  // esporte a cada leitura: trocar o esporte do torneio (ou o default) vira o gatilho por
  // baixo de quem já viu "6-6" na tela. [[feedback_proof_lives_in_the_data_not_in_a_stamp]]
  if (g('gsm-tiebreakAt')) out.tiebreakAt = g('gsm-tiebreakAt');
  else if (out.tiebreakEnabled && typeof window._sportTiebreakAt === 'function') {
    out.tiebreakAt = window._sportTiebreakAt(
      (typeof window._currentSportName === 'function') ? window._currentSportName() : '');
  }
  if (g('gsm-tieRule')) out.tieRule = g('gsm-tieRule');
  return out;
};

// ─── Preset-based scoring format system ───────────────────────────────────
// Presets define common match formats. Each preset maps to hidden field values.
window._gsmPresets = {
  'set1': { label: '1 Set', icon: '⚡', setsToWin: 1, gamesPerSet: 6, tiebreakEnabled: true, tiebreakPoints: 7, tiebreakMargin: 2, superTiebreak: false, superTiebreakPoints: 10, countingType: 'tennis', advantageRule: false, fixedSet: false },
  'best3': { label: 'Melhor de 3', icon: '🏆', setsToWin: 2, gamesPerSet: 6, tiebreakEnabled: true, tiebreakPoints: 7, tiebreakMargin: 2, superTiebreak: true, superTiebreakPoints: 10, countingType: 'tennis', advantageRule: false, fixedSet: false },
  'best5': { label: 'Melhor de 5', icon: '🎯', setsToWin: 3, gamesPerSet: 6, tiebreakEnabled: true, tiebreakPoints: 7, tiebreakMargin: 2, superTiebreak: true, superTiebreakPoints: 10, countingType: 'tennis', advantageRule: false, fixedSet: false },
  'fixedGames': { label: 'Games totais fixos', icon: '🎾', setsToWin: 1, gamesPerSet: 6, tiebreakEnabled: true, tiebreakPoints: 7, tiebreakMargin: 1, superTiebreak: false, superTiebreakPoints: 10, countingType: 'tennis', advantageRule: false, fixedSet: true },
  'custom': { label: 'Personalizado', icon: '⚙️', setsToWin: 1, gamesPerSet: 6, tiebreakEnabled: true, tiebreakPoints: 7, tiebreakMargin: 2, superTiebreak: false, superTiebreakPoints: 10, countingType: 'tennis', advantageRule: false, fixedSet: false }
};

// Build dynamic description from config values
window._gsmBuildPresetDesc = function(key, cfg) {
  if (key === 'fixedGames') {
    var fixedGames = parseInt((document.getElementById('gsm-fixedSetGames') || {}).value, 10) ||
      parseInt((document.getElementById('gsm-gamesPerSet') || {}).value, 10) || cfg.gamesPerSet || 6;
    return fixedGames + ' games jogados; vence quem ganhar mais';
  }
  if (key === 'custom') {
    // Read current hidden field values for live description
    var hS = document.getElementById('gsm-setsToWin');
    var hG = document.getElementById('gsm-gamesPerSet');
    var hTb = document.getElementById('gsm-tiebreakEnabled');
    var hTbP = document.getElementById('gsm-tiebreakPoints');
    var hStb = document.getElementById('gsm-superTiebreak');
    var hStbP = document.getElementById('gsm-superTiebreakPoints');
    if (hS && hG) {
      var cs = parseInt(hS.value) || 1, cg = parseInt(hG.value) || 6;
      var ctb = hTb && hTb.value === 'true', ctbP = parseInt(hTbP ? hTbP.value : 7) || 7;
      var cstb = hStb && hStb.value === 'true', cstbP = parseInt(hStbP ? hStbP.value : 10) || 10;
      // Only show dynamic desc if selected
      if (window._gsmSelectedPreset === 'custom') {
        return window._gsmBuildDescFromValues(cs, cg, ctb, ctbP, cstb, cstbP, window._gsmTieAtAtual(), (document.getElementById('gsm-tieRule') || {}).value);
      }
    }
    return 'Configure manualmente';
  }
  // O preset diz quantos sets/games; o GATILHO do empate é escolha à parte, e vale pros dois.
  return window._gsmBuildDescFromValues(cfg.setsToWin, cfg.gamesPerSet, cfg.tiebreakEnabled, cfg.tiebreakPoints, cfg.superTiebreak, cfg.superTiebreakPoints, window._gsmTieAtAtual(), (document.getElementById('gsm-tieRule') || {}).value);
};

// ⭐ FONTE ÚNICA do texto do formato — o bloco da fase classificatória E o da eliminatória
// leem daqui (format2-ui chama esta mesma função). Ordem do dono (21/ago): "isso do tie/super
// deve funcionar sempre igual de forma canônica nas 2 fases".
//
// ⚠️ O TEXTO ANTIGO ESCONDIA UMA DAS DUAS REGRAS e foi por isso que pareceu contradição:
// com super tie-break ligado ele dizia só "2 sets de 6 games + Super TB 10 no 3º set" e
// NUNCA mencionava que os sets normais têm tie-break. O dono leu os dois controles ligados e
// entendeu que brigavam pelo mesmo jogo — "é um ou outro, não pode ser os 2".
// Não brigam, e agora o texto diz onde cada um vale:
//   • tie-break ......... nos sets NORMAIS, quando o set empata (ex. 5-5)
//   • super tie-break ... só quando os SETS empatam (1-1 no melhor de 3), no lugar do decisivo
window._gsmBuildDescFromValues = function(s, g, tb, tbP, stb, stbP, at, rule) {
  // ⭐ 2.1: o gatilho do tie-break vem da CONFIG, não de `g-1` cravado. O dono pediu que o
  // controle de 5-5 / 6-6 viva na seção do formato e "reflita nos botões e nas regras" — este
  // texto É o botão. Quem resolve o gatilho é _tbLoserGames, o MESMO que o lançamento de
  // placar usa; ler diferente aqui seria a tela prometer um set que o jogo não joga.
  var tie = (typeof window._tbLoserGames === 'function')
    ? window._tbLoserGames({ gamesPerSet: g, tiebreakEnabled: tb, tiebreakAt: at || '' },
        (typeof window._currentSportName === 'function') ? window._currentSportName() : '')
    : (g - 1);
  rule = rule || (tb ? 'tiebreak' : 'extend');
  var decision = rule === 'tiebreak' ? 'TB' + tbP + ' em ' + tie + '-' + tie
    : 'sem tie-break em ' + tie + '-' + tie;
  if (s === 1) return g + ' games · ' + decision;
  var totalSets = s * 2 - 1;
  var normalSets = totalSets - (stb ? 1 : 0);
  var base = normalSets + ' sets de ' + g + ' games (' + decision + ')';
  // "se ficar 1-1" diz QUANDO ele acontece; "no 3º set" dizia só ONDE, e ninguém lê um
  // número de set como "empate". O empate é sempre (s-1)-(s-1): 1-1 no melhor de 3, 2-2 no de 5.
  if (stb) return base + ' + Super TB ' + stbP + ' se ficar ' + (s - 1) + '-' + (s - 1);
  return base;
};

// Which sports lock noAd (no advantage)
// DERIVADOS da fonte única window.SPORT_RULES: AD só onde advantageRule é true (Tênis);
// "no-ad travado" = todas as modalidades sem vantagem. Mude a regra em sport-rules.js.
window._gsmNoAdLocked = window._gsmNoAdLockedMap();
window._gsmAdvantageDefault = window._gsmAdvantageDefaultMap();

// Currently selected preset
window._gsmSelectedPreset = 'set1';

// Render preset buttons into #gsm-presets container
window._gsmRenderPresets = function() {
  var container = document.getElementById('gsm-presets');
  if (!container) return;
  var presets = window._gsmPresets;
  var selected = window._gsmSelectedPreset || 'set1';
  var html = '';
  Object.keys(presets).filter(key=>key!=='fixedGames').forEach(function(key) {
    var p = presets[key];
    var isActive = key === selected || key==='custom' && selected==='fixedGames';
    html += '<button type="button" onclick="window._gsmSelectPreset(\'' + key + '\')" style="' +
      'display:flex;flex-direction:column;align-items:center;gap:4px;padding:12px 8px;border-radius:12px;cursor:pointer;transition:all 0.2s;' +
      'border:2px solid ' + window._spCor((isActive ? 'rgba(168,85,247,0.7)' : 'rgba(255,255,255,0.1)'), 'borda') + ';' +
      'background:' + window._spCor((isActive ? 'rgba(168,85,247,0.15)' : 'rgba(255,255,255,0.03)'), 'background') + ';' +
      'box-shadow:' + (isActive ? '0 0 12px rgba(168,85,247,0.2)' : 'none') + ';' +
      '">' +
      '<span style="font-size:1.3rem;">' + p.icon + '</span>' +
      '<span style="font-size:0.78rem;font-weight:700;color:' + window._spCor((isActive ? '#c084fc' : 'var(--text-bright)'), 'color') + ';">' + p.label + '</span>' +
      '<span style="font-size:0.65rem;color:var(--text-muted);text-align:center;line-height:1.3;">' + window._gsmBuildPresetDesc(key, p) + '</span>' +
    '</button>';
  });
  container.innerHTML = html;
  // O bloco do empate acompanha: mudar o preset muda os games, e o rótulo "5-5" vira "3-3".
  if (typeof window._gsmRenderTieAt === 'function') window._gsmRenderTieAt();
};

// Select a preset — apply its values to hidden fields
window._gsmSelectPreset = function(key) {
  var presets = window._gsmPresets;
  var p = presets[key];
  if (!p) return;
  if(key!=='custom' && (document.getElementById('gsm-customRulesVersion')||{}).value==='1' && window._gsmCustomRulesLocked(0))return;
  var currentGames = parseInt((document.getElementById('gsm-gamesPerSet') || {}).value, 10) || 6;
  var fixedGames = parseInt((document.getElementById('gsm-fixedSetGames') || {}).value, 10) || currentGames;
  var targetGames = key === 'fixedGames' ? fixedGames : p.gamesPerSet;
  if (targetGames !== currentGames && window._scoringPhaseHasResult && window._scoringPhaseHasResult(0)) {
    if (typeof showNotification !== 'undefined') showNotification('Regras da fase bloqueadas', 'A fase já tem resultado lançado; as regras de pontuação não podem mais mudar.', 'warning');
    return;
  }
  window._gsmSelectedPreset = key;
  // Clear forced custom when user explicitly picks a named preset
  if (key !== 'custom') window._gsmForcedCustom = false;

  if (key !== 'custom') {
    // Apply preset values to hidden fields
    document.getElementById('gsm-type').value = 'sets';
    document.getElementById('gsm-setsToWin').value = String(key === 'fixedGames' ? 1 : p.setsToWin);
    document.getElementById('gsm-gamesPerSet').value = String(targetGames);
    // O preset escolhe a quantidade de sets; a regra do empate é um controle da fase.
    var currentRule = (document.getElementById('gsm-tieRule') || {}).value;
    if (!currentRule && typeof window._scoringPhaseHasTiebreak === 'function' && window._scoringPhaseHasTiebreak(0)) {
      currentRule = (document.getElementById('gsm-tiebreakEnabled') || {}).value === 'false' ? 'extend' : 'tiebreak';
    }
    document.getElementById('gsm-tiebreakEnabled').value = currentRule
      ? (currentRule === 'tiebreak' ? 'true' : 'false')
      : (p.tiebreakEnabled ? 'true' : 'false');
    if (key === 'fixedGames' && targetGames % 2 === 0) {
      document.getElementById('gsm-tieRule').value = 'tiebreak';
      document.getElementById('gsm-tiebreakEnabled').value = 'true';
    }
    document.getElementById('gsm-tiebreakPoints').value = String(p.tiebreakPoints);
    document.getElementById('gsm-tiebreakMargin').value = String(key === 'fixedGames' ? 1 : p.tiebreakMargin);
    document.getElementById('gsm-twoPointAdvantage').value = 'true';
    document.getElementById('gsm-setTwoPointAdvantage').value = 'true';
    document.getElementById('gsm-tiebreakTwoPointAdvantage').value = 'true';
    document.getElementById('gsm-superTiebreak').value = key !== 'fixedGames' && p.superTiebreak ? 'true' : 'false';
    document.getElementById('gsm-superTiebreakPoints').value = String(p.superTiebreakPoints);
    document.getElementById('gsm-countingType').value = p.countingType;
    // Advantage: use sport-specific logic
    var advVal = window._gsmGetAdvantageForSport();
    document.getElementById('gsm-advantageRule').value = advVal ? 'true' : 'false';
    document.getElementById('gsm-fixedSet').value = key === 'fixedGames' ? 'true' : 'false';
    document.getElementById('gsm-fixedSetGames').value = key === 'fixedGames' ? String(targetGames) : '6';
  }

  // Re-render presets to show selection
  window._gsmRenderPresets();
  // Update advantage section visibility
  window._gsmUpdateAdvantageUI();
  // Update summary
  window._gsmUpdateMainSummary();

  // If custom, open config overlay
  if (key === 'custom') {
    window._openGSMConfig();
  }
};

// Get advantage value based on current sport
window._gsmGetAdvantageForSport = function() {
  var sportEl = document.getElementById('select-sport');
  if (!sportEl) return false;
  var sport = sportEl.options[sportEl.selectedIndex] ? sportEl.options[sportEl.selectedIndex].text.replace(/^[^\w\u00C0-\u024F]+/u, '').trim() : '';
  // Vantagem (deuce 40-40) é DERIVADA DO ESPORTE — não é mais escolha manual.
  // Só o Tênis tem AD (window._gsmAdvantageDefault); esportes travados e todos os
  // demais = sem vantagem. (O "ganhar por 2" do vôlei/futevôlei é set-level, outra coisa.)
  if (window._gsmNoAdLocked[sport]) return false;
  return !!window._gsmAdvantageDefault[sport];
};

// Update advantage UI based on sport
window._gsmUpdateAdvantageUI = function() {
  // Vantagem (deuce 40-40) deixou de ser escolha manual \u2014 deriva do esporte (s\u00F3 T\u00EAnis).
  // A se\u00E7\u00E3o do toggle fica SEMPRE oculta; aqui s\u00F3 sincronizamos o campo oculto que o save l\u00EA.
  var section = document.getElementById('gsm-advantage-section');
  if (section) section.style.display = 'none';
  var hidden = document.getElementById('gsm-advantageRule');
  if (hidden) hidden.value = window._gsmGetAdvantageForSport() ? 'true' : 'false';
};

window._gsmAdvantageChanged = function() {
  window._gsmAdvantageUserSet = true;
  var toggle = document.getElementById('gsm-advantage-toggle');
  document.getElementById('gsm-advantageRule').value = toggle && toggle.checked ? 'true' : 'false';
  window._gsmUpdateMainSummary();
};

// Update the inline summary below presets
window._gsmDescribeCustomRules=function(sc){
  var g=sc.fixedSet?Number(sc.fixedSetGames||sc.gamesPerSet):Number(sc.gamesPerSet);
  var text=(sc.setsToWin||1)+' set(s) para vencer · '+(sc.fixedSet?(sc.setTwoPointAdvantage!==false?'Mínimo de ':'Total de ')+g+' games':'Primeiro a '+g+' games');
  text+=sc.setTwoPointAdvantage!==false?' · exige 2 games de diferença':' · sem exigir 2 games de diferença';
  if(sc.tiebreakEnabled!==false && sc.tieRule!=='extend'){
    var at=window._tbLoserGames?window._tbLoserGames(sc,''):sc.tiebreakAt;
    text+=' · tie-break em '+at+'–'+at+', a '+sc.tiebreakPoints+' pontos (decide mesmo antes do total)';
  }else text+=' · tie-break desativado';
  text+=' · TB/STB '+(sc.tiebreakTwoPointAdvantage!==false?'com 2 pontos de diferença':'sem exigir 2 pontos de diferença');
  if(sc.superTiebreak)text+=' · super tie-break a '+sc.superTiebreakPoints+' pontos '+(Number(sc.setsToWin)===1?'substitui o único set':'no set decisivo');
  return text;
};
window._gsmUpdateMainSummary = function() {
  var summaryEl = document.getElementById('gsm-summary');
  if (!summaryEl) return;
  if((document.getElementById('gsm-customRulesVersion')||{}).value==='1'){summaryEl.style.display='block';summaryEl.textContent=window._gsmDescribeCustomRules(window._gsmReadHidden());return;}
  var s = parseInt(document.getElementById('gsm-setsToWin').value) || 1;
  var g = parseInt(document.getElementById('gsm-gamesPerSet').value) || 6;
  var tbOn = document.getElementById('gsm-tiebreakEnabled').value === 'true';
  var tbPts = document.getElementById('gsm-tiebreakPoints').value || '7';
  var stbOn = document.getElementById('gsm-superTiebreak').value === 'true';
  var stbPts = document.getElementById('gsm-superTiebreakPoints').value || '10';
  var counting = document.getElementById('gsm-countingType').value;
  var advOn = (typeof window._gsmGetAdvantageForSport === 'function') ? window._gsmGetAdvantageForSport() : (document.getElementById('gsm-advantageRule').value === 'true');
  var tbMargin = parseInt(document.getElementById('gsm-tiebreakMargin').value) || 2;
  var fsOn = document.getElementById('gsm-fixedSet').value === 'true';
  var fsGames = parseInt(document.getElementById('gsm-fixedSetGames').value) || 6;
  var rule = (document.getElementById('gsm-tieRule') || {}).value || (tbOn ? 'tiebreak' : 'extend');

  var lines = [];
  if (fsOn && counting !== 'numeric') {
    var half = Math.floor(fsGames / 2);
    var isEven = fsGames % 2 === 0;
    lines.push(isEven && tbOn ? _t('create.gsmFixedSetTb', { n: fsGames, pts: tbPts }) : _t('create.gsmFixedSet', { n: fsGames }));
  } else if (counting === 'numeric') {
    // REGRESSÃO: `setsToWin` e `gamesPerSet` são campos técnicos reutilizados pelos
    // esportes numéricos; traduzi-los como “1 pontos para vencer (6 min)” é falso.
    // A modalidade já define a regra de pontos, então não exibimos resumo inventado.
  } else {
    var tie = (typeof window._tbLoserGames === 'function')
      ? window._tbLoserGames({ gamesPerSet: g, tiebreakEnabled: tbOn, tiebreakAt: window._gsmTieAtAtual() }, '')
      : g - 1;
    if (s === 1) {
      lines.push(tbOn ? _t('create.gsm1SetTb', { g: g, pts: tbPts, tie: tie }) : _t('create.gsm1Set', { g: g }));
    } else {
      var totalSets = s * 2 - 1;
      lines.push(_t('create.gsmBestOf', { total: totalSets, s: s, g: g }));
      if (stbOn) lines.push(_t('create.gsmDeciderTb', { pts: stbPts }));
      else if (tbOn) lines.push(_t('create.gsmTb', { pts: tbPts, tie: tie }));
    }
    if (advOn) lines.push(_t('create.gsmAdvantage'));
    lines.push(document.getElementById('gsm-setTwoPointAdvantage').value === 'false' ? 'Set fecha ao atingir ' + g + ' games' : 'Set exige 2 games de diferença');
    if (tbOn) {
      var tbTwo = document.getElementById('gsm-cfg-tbTwoPoint')
        ? document.getElementById('gsm-cfg-tbTwoPoint').checked
        : document.getElementById('gsm-tiebreakTwoPointAdvantage').value !== 'false';
      lines.push('Tie-break: primeiro a ' + tbPts + (tbTwo ? ' com 2 pontos de diferença' : ' sem exigir 2 pontos'));
    }
  }

  summaryEl.style.display = lines.length > 0 ? 'block' : 'none';
  summaryEl.innerHTML = lines.join(' · ');
};

// Detect which preset matches current hidden field values
window._gsmDetectPreset = function() {
  // If user explicitly saved from Personalizado, keep it as custom
  if (window._gsmForcedCustom) return 'custom';
  var s = parseInt(document.getElementById('gsm-setsToWin').value) || 1;
  var g = parseInt(document.getElementById('gsm-gamesPerSet').value) || 6;
  var tbPts = parseInt(document.getElementById('gsm-tiebreakPoints').value) || 7;
  var tbMargin = parseInt(document.getElementById('gsm-tiebreakMargin').value) || 2;
  var stb = document.getElementById('gsm-superTiebreak').value === 'true';
  var stbPts = parseInt(document.getElementById('gsm-superTiebreakPoints').value) || 10;
  var fs = document.getElementById('gsm-fixedSet').value === 'true';
  if (fs) return 'fixedGames';
  var presets = window._gsmPresets;
  var keys = ['set1', 'best3', 'best5'];
  for (var i = 0; i < keys.length; i++) {
    var p = presets[keys[i]];
    if (p.setsToWin === s && p.gamesPerSet === g &&
        p.tiebreakPoints === tbPts && p.tiebreakMargin === tbMargin &&
        p.superTiebreak === stb && p.superTiebreakPoints === stbPts) {
      return keys[i];
    }
  }
  return 'custom';
};

// Initialize presets on form load
window._gsmInitPresets = function() {
  window._gsmSelectedPreset = window._gsmDetectPreset();
  window._gsmRenderPresets();
  window._gsmUpdateAdvantageUI();
  window._gsmUpdateMainSummary();
};

// Legacy-compatible _openGSMConfig — now opens "Personalizado" overlay
window._openGSMConfig = function(targetPhase) {
  window._gsmConfigTarget=targetPhase==='elim'?'elim':null;
  var base=window._gsmConfigTarget==='elim' && window._f2GetElimScoring ? window._f2GetElimScoring():null;
  base=JSON.parse(JSON.stringify(base || window._gsmReadHidden()));
  var old=document.getElementById('gsm-config-overlay');if(old)old.remove();
  var overlay=document.createElement('div');overlay.id='gsm-config-overlay';
  overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.85);backdrop-filter:blur(8px);z-index:100000;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:24px 12px';
  overlay._scoringDraft=base;
  overlay.innerHTML='<div style="background:var(--bg-card,#1e293b);width:94%;max-width:650px;border-radius:20px;margin:auto 0;max-height:90%;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--border-color)">'+
    '<div style="padding:16px;display:flex;align-items:center;justify-content:space-between;gap:8px"><h3 style="margin:0">⚙️ Personalizado</h3><div style="display:flex;gap:8px"><button type="button" class="btn btn-sm" onclick="window._gsmCloseConfig()">Cancelar</button><button type="button" class="btn btn-primary btn-sm" onclick="window._gsmSaveConfig()">Aplicar</button></div></div>'+
    '<div style="padding:0 16px 16px;overflow-y:auto"><div id="gsm-cfg-rules"></div><div id="gsm-summary-text" role="status" style="font-size:.82rem;margin-top:12px"></div></div></div>';
  document.body.appendChild(overlay);window._gsmRenderConfigRules();
};
window._gsmRenderConfigRules=function(){
  var ov=document.getElementById('gsm-config-overlay');if(!ov)return;
  var sc=ov._scoringDraft;
  document.getElementById('gsm-cfg-rules').innerHTML=window._tieAtToggleHtml({
    customRulesVersion:sc.customRulesVersion,pfx:'gsm-cfg',phaseIndex:window._gsmConfigTarget==='elim'?1:0,
    games:sc.fixedSet?sc.fixedSetGames||sc.gamesPerSet:sc.gamesPerSet,fixedGames:sc.fixedSet,
    countingType:sc.countingType,at:sc.tiebreakAt,rule:sc.tieRule || (sc.tiebreakEnabled?'tiebreak':'extend'),
    setTwoPointAdvantage:sc.setTwoPointAdvantage,tiebreakTwoPointAdvantage:sc.tiebreakTwoPointAdvantage,
    tiebreakPoints:sc.tiebreakPoints,setsToWin:sc.setsToWin,superTiebreak:sc.superTiebreak,superTiebreakPoints:sc.superTiebreakPoints,
    onMode:'window._gsmCfgMode',onGames:'window._gsmCfgGames',onRule:'window._gsmCfgRule',onTieAt:'window._gsmCfgTieAt',
    onSetTwoPoint:'window._gsmCfgSetTwo',onTbTwoPoint:'window._gsmCfgTbTwo',onOption:'window._gsmCfgOption'
  });
  window._gsmUpdateSummary();
};
window._gsmCfgPatch=function(patch,mark){
  var ov=document.getElementById('gsm-config-overlay');if(!ov)return;
  if(window._gsmCustomRulesLocked(window._gsmConfigTarget==='elim'?1:0)){window._gsmRenderConfigRules();return;}
  var base=mark===false?ov._scoringDraft:window._gsmControlsScoring(ov._scoringDraft);
  var changed=Object.keys(patch).some(function(k){return String(base[k])!==String(patch[k]);});
  if(mark===false || changed)ov._scoringDraft=Object.assign({},base,patch);
  if(mark!==false && changed)ov._scoringDraft.customRulesVersion=1;
  window._gsmRenderConfigRules();
};
window._gsmCfgMode=function(fixed){var ov=document.getElementById('gsm-config-overlay');if(!ov)return;var s=ov._scoringDraft,g=s.fixedSet?s.fixedSetGames||s.gamesPerSet:s.gamesPerSet;window._gsmCfgPatch(Object.assign({fixedSet:fixed,gamesPerSet:g},fixed?{fixedSetGames:g}:{}),false);};
window._gsmCfgGames=function(v){var n=Number(v),ov=document.getElementById('gsm-config-overlay');if(!ov||!Number.isInteger(n)||n<1)return;window._gsmCfgPatch(Object.assign({gamesPerSet:n},ov._scoringDraft.fixedSet?{fixedSetGames:n}:{}));};
window._gsmCfgTieAt=function(v){var n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=99)window._gsmCfgPatch({tiebreakAt:String(n)});};
window._gsmCfgRule=function(v){if(['extend','tiebreak'].indexOf(v)>=0)window._gsmCfgPatch({tieRule:v,tiebreakEnabled:v==='tiebreak'});};
window._gsmCfgSetTwo=function(v){window._gsmCfgPatch({setTwoPointAdvantage:!!v,twoPointAdvantage:!!v});};
window._gsmCfgTbTwo=function(v){window._gsmCfgPatch({tiebreakTwoPointAdvantage:!!v,tiebreakMargin:v?2:1});};
window._gsmCfgOption=function(key,value){
  if(['setsToWin','tiebreakPoints','superTiebreakPoints','superTiebreak'].indexOf(key)<0)return;
  if(key!=='superTiebreak'){value=Number(value);if(!Number.isInteger(value)||value<1||(key==='setsToWin'&&value>3))return;}
  var current=document.getElementById('gsm-config-overlay')?._scoringDraft;if(!current)return;
  if(key==='superTiebreak' && value && ![2,3].includes(Number(current.setsToWin)))return;
  var patch={};patch[key]=value;if(key==='setsToWin' && value===1)patch.superTiebreak=false;window._gsmCfgPatch(patch);
};
// Legacy: _gsmSetType always sets 'sets' now (simple/advanced toggle removed)
window._gsmSetType = function(type) {
  document.getElementById('gsm-type').value = 'sets';
  document.getElementById('gsm-sets-config').style.display = 'flex';
  window._gsmUpdateSummary();
};

window._gsmToggleFixedSet = function() { window._gsmRenderConfigRules();
};
window._gsmToggleTiebreak = function() { var el=document.getElementById('gsm-cfg-tiebreak');if(el)window._gsmCfgRule(el.checked?'tiebreak':'extend');
};
// Componente compartilhado pelas duas fases. Novas escolhas decidem em (N-1)-(N-1);
// o campo `at` mantém a visualização fiel dos torneios antigos gravados em N-N.
window._scoringPhaseHasResult = function (phaseIndex) {
  var idEl = document.getElementById('edit-tournament-id');
  var tid = idEl && idEl.value;
  var t = tid && window.AppStore && Array.isArray(window.AppStore.tournaments)
    ? window.AppStore.tournaments.find(function (item) { return String(item.id) === String(tid); })
    : window._editingTournament;
  if (!t) return false;
  var matches = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) : (t.matches || []);
  return matches.some(function (m) {
    return m && Number(m.phaseIndex || 0) === Number(phaseIndex || 0) && m.winner && m.winner !== 'BYE' && !m.isBye && !m.isSitOut;
  });
};

// Resultado comum bloqueia games para vencer; a regra do empate só congela
// quando há um tie-break registrado nos resultados desta fase.
window._scoringPhaseHasTiebreak = function (phaseIndex) {
  var idEl = document.getElementById('edit-tournament-id');
  var tid = idEl && idEl.value;
  var t = tid && window.AppStore && Array.isArray(window.AppStore.tournaments)
    ? window.AppStore.tournaments.find(function (item) { return String(item.id) === String(tid); })
    : window._editingTournament;
  if (!t) return false;
  var matches = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) : (t.matches || []);
  function hasTb(sets) {
    return Array.isArray(sets) && sets.some(function (set) {
      var tb = set && set.tiebreak;
      return !!tb && ['pointsP1', 'pointsP2', 'p1', 'p2'].some(function (key) {
        return tb[key] !== undefined && tb[key] !== null && tb[key] !== '' && Number.isFinite(Number(tb[key]));
      });
    });
  }
  return matches.some(function (m) {
    if (!m || Number(m.phaseIndex || 0) !== Number(phaseIndex || 0) || m.isBye || m.isSitOut) return false;
    var pending = m.pendingResult || m.result || {};
    return hasTb(m.sets) || hasTb(pending.sets) ||
      (m.isTieBreak === true && (m.resultAt || m.completedAt || m.winner || m.winnerKey));
  });
};

// Render the rules that old fixed-total engines actually applied, without migrating data.
window._gsmControlsScoring=function(sc){
  var out=Object.assign({},sc);
  if(out.fixedSet && out.customRulesVersion!==1){
    var n=Number(out.fixedSetGames||out.gamesPerSet)||6;
    out.setTwoPointAdvantage=false;out.twoPointAdvantage=false;out.superTiebreak=false;
    out.tiebreakEnabled=n%2===0 && out.tiebreakEnabled!==false;
    out.tieRule=out.tiebreakEnabled?'tiebreak':'extend';out.tiebreakAt=String(Math.max(1,Math.floor(n/2)));
  }
  return out;
};
// Shared by both phases and the Personalizado draft: rendering never writes rules.
window._tieAtToggleHtml = function (o) {
  o=o||{};
  o=Object.assign({},o,window._gsmControlsScoring(Object.assign({},o,{fixedSet:o.fixedGames,gamesPerSet:o.games,tiebreakEnabled:o.rule==='tiebreak'})));
  var g=Number(o.games)||6, fixed=!!o.fixedGames, pfx=o.pfx||'gsm';
  var phase=o.phaseIndex||0;
  var locked=!!o.locked || !!(window._scoringPhaseHasResult && window._scoringPhaseHasResult(phase));
  var tieLocked=locked || !!(window._scoringPhaseHasTiebreak && window._scoringPhaseHasTiebreak(phase));
  if(o.fixedGames && o.customRulesVersion!==1){o.at=o.tiebreakAt;o.rule=o.tieRule;}
  var tb=o.rule==='tiebreak', two=o.setTwoPointAdvantage!==false;
  var sets=Number(o.setsToWin)||1, stbEligible=sets===2 || sets===3, stb=stbEligible && !!o.superTiebreak;
  function shown(html,on) {return '<div'+(on?'':' hidden')+'>'+html+'</div>';}
  function fields(html) {return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px 16px;margin:8px 0">'+html+'</div>';}
  var at=typeof window._tbLoserGames==='function' ? window._tbLoserGames({gamesPerSet:g,tiebreakAt:o.at},'') :
    (Number(o.at)>0?Number(o.at):o.at==='g'?g:Math.max(1,g-1));
  var modalIds={'games-target':'gamesPerSet','tie-at':'tieAt','tb-points':'tbPoints','sets-target':'setsToWin','stb-points':'stbPoints'};
  var option=o.onOption || (phase?'window._f2ElimSetOption':'window._gsmSetCustomOption');
  function number(key,label,value,action,freeze,max) {
    return '<label style="display:flex;flex-direction:column;gap:6px;font-size:.82rem;margin:0">'+label+
      '<input type="number" inputmode="numeric" min="1" step="1"'+(max?' max="'+max+'"':'')+' id="'+pfx+'-'+(pfx==='gsm-cfg'?modalIds[key]||key:key)+'" aria-label="'+label+'" class="form-control" style="width:110px;max-width:100%;height:2rem;min-height:0;padding:4px 8px;font-size:.82rem;box-sizing:border-box" value="'+value+'"'+(freeze?' disabled':'')+' onchange="'+action+'"></label>';
  }
  function toggle(label,value,action,note) {
    return '<div class="toggle-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:5px 0;min-height:0"><div class="toggle-row-label" style="min-width:0;flex:1"><span style="font-size:.82rem;font-weight:600">'+label+'</span>'+
      (note?'<div style="font-size:.74rem;color:var(--text-muted);margin-top:4px">'+note+'</div>':'')+'</div><label class="toggle-switch toggle-sm"><input type="checkbox" '+(pfx==='gsm-cfg'?'id="gsm-cfg-'+({'Ativar tie-break no empate':'tiebreak','Exigir dois games de diferença no set':'setTwoPoint','Exigir dois pontos de diferença no tie-break':'tbTwoPoint','Super tie-break no set decisivo':'superTb'}[label])+'" ':'')+'aria-label="'+label+'" '+(value?'checked ':'')+(tieLocked?'disabled ':'')+'onchange="'+action+'"><span class="toggle-slider"></span></label></div>';
  }
  var modes=o.countingType==='numeric'?'':'<div role="group" aria-label="Como definir os games do set" style="display:flex;gap:8px;flex-wrap:wrap">'+[false,true].map(function(v){
    return '<button type="button" aria-pressed="'+(v===fixed)+'"'+(locked?' disabled':'')+' onclick="'+(o.onMode||(phase?'window._f2ElimSetGameMode':'window._gsmSetGameModeInline'))+'('+v+')" style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-color);background:'+(v===fixed?'var(--text-main)':'var(--bg-card)')+';color:'+(v===fixed?'var(--bg-card)':'var(--text-main)')+';font-size:.8rem">'+(v?'Games disputados no total':'Games ganhos para vencer o set')+'</button>';
  }).join('')+'</div>';
  var summary=fixed?(two?'O total é o mínimo de games: continua até abrir 2 games de diferença.':'Ao completar o total, vence quem tiver mais games. Se empatar sem tie-break, continua até desempatar.'):'Encerra ao atingir '+g+' games'+(two?' com 2 games de diferença.':'.');
  if(tb) summary+=' Tie-break em '+at+'–'+at+' decide o set, mesmo antes do total ou sem 2 games de diferença.';
  return '<div id="'+pfx+'-tieat-box" style="margin-top:8px;padding:10px;border-radius:10px;border:1px solid var(--border-color);max-width:800px">'+modes+
    fields(number('games-target',fixed?'Quantidade de games disputados no set':'Games ganhos para vencer o set',g,o.onGames+'(this.value)',locked)+
      number('sets-target','Sets para vencer',sets,option+"('setsToWin',this.value)",locked,3))+
    toggle('Ativar tie-break no empate',tb,o.onRule+"(this.checked ? 'tiebreak' : 'extend')")+
    shown(fields(number('tie-at','Empate que ativa o tie-break',at,o.onTieAt+'(this.value)',tieLocked,99)+
      number('tb-points','Pontos para vencer o tie-break',o.tiebreakPoints||7,option+"('tiebreakPoints',this.value)",tieLocked)),tb)+
    toggle('Exigir dois games de diferença no set',two,o.onSetTwoPoint+'(this.checked)')+
    shown(toggle('Super tie-break no set decisivo',!!o.superTiebreak,option+"('superTiebreak',this.checked)",'Substitui o último set quando ambos tiverem '+(sets-1)+' sets.'),stbEligible)+
    shown(fields(number('stb-points','Pontos para vencer o super tie-break',o.superTiebreakPoints||10,option+"('superTiebreakPoints',this.value)",tieLocked)),stb)+
    shown(toggle('Exigir dois pontos de diferença no tie-break',o.tiebreakTwoPointAdvantage!==false,o.onTbTwoPoint+'(this.checked)',tb && stb?'Vale também para o super tie-break.':''),tb || stb)+
    '<div role="status" style="font-size:.76rem;color:var(--text-muted);margin-top:6px">'+summary+'</div>'+
    (locked?'<small>Regras bloqueadas: já existe resultado nesta fase.</small>':'')+'</div>';
};
// O gatilho do ALVO aberto no ⚙️ Personalizado: a eliminatória tem o seu; sem formato próprio,
// ela HERDA o da fase inicial — que é exatamente o que o jogo vai usar.
window._gsmTieAtDoAlvo = function () {
  if (window._gsmConfigTarget === 'elim' && typeof window._f2GetElimScoring === 'function') {
    var e = window._f2GetElimScoring();
    if (e && e.tiebreakAt) return e.tiebreakAt;
  }
  return window._gsmTieAtAtual();
};
// O gatilho VIGENTE da fase inicial: o gravado, ou o padrão do esporte (nunca "vazio").
window._gsmTieAtAtual = function () {
  var g = parseInt((document.getElementById('gsm-gamesPerSet') || {}).value, 10) || 6;
  var at = g <= 1 ? '' : 'g-1';
  var h = document.getElementById('gsm-tiebreakAt');
  return h && h.value ? h.value : at;
};
// Desenha a regra do set DENTRO da seção de formato da fase inicial.
window._gsmRenderTieAt = function () {
  var box = document.getElementById('gsm-tieat-inline');
  if (!box) return;
  var g = parseInt((document.getElementById('gsm-gamesPerSet') || {}).value, 10) || 6;
  if((document.getElementById('gsm-fixedSet') || {}).value==='true') g=Number((document.getElementById('gsm-fixedSetGames') || {}).value) || g;
  var _cfg = { type: (document.getElementById('gsm-type') || {}).value || '',
               tiebreakEnabled: (document.getElementById('gsm-tiebreakEnabled') || {}).value === 'true',
               gamesPerSet: g };
  // O tipo legado "simple" também usa games quando a contagem é de tênis, inclusive sem TB.
  var ruleEl = document.getElementById('gsm-tieRule');
  var rule = (ruleEl && ruleEl.value) || (_cfg.tiebreakEnabled ? 'tiebreak' : 'extend');
  box.innerHTML = window._tieAtToggleHtml({
    customRulesVersion:window._gsmReadHidden().customRulesVersion,
    games: g, at: window._gsmTieAtAtual(), rule: rule, fixedGames: (document.getElementById('gsm-fixedSet') || {}).value === 'true', countingType:(document.getElementById('gsm-countingType') || {}).value, cor: '168,85,247', pfx: 'gsm',
    rule: rule,
    setsToWin: Number((document.getElementById('gsm-setsToWin')||{}).value)||1,
    tiebreakPoints: Number((document.getElementById('gsm-tiebreakPoints')||{}).value)||7,
    superTiebreak: (document.getElementById('gsm-superTiebreak')||{}).value==='true',
    superTiebreakPoints: Number((document.getElementById('gsm-superTiebreakPoints')||{}).value)||10,
    setTwoPointAdvantage: (document.getElementById('gsm-setTwoPointAdvantage') || {}).value !== 'false',
    tiebreakTwoPointAdvantage: (document.getElementById('gsm-tiebreakTwoPointAdvantage') || {}).value !== 'false',
    onGames: 'window._gsmSetGamesInline', onRule: 'window._gsmSetTieRuleInline', onTieAt: 'window._gsmSetTieAtInline',
    onSetTwoPoint: 'window._gsmSetSetTwoPointInline', onTbTwoPoint: 'window._gsmSetTbTwoPointInline', phaseIndex: 0
  });
};
window._gsmCustomRulesLocked=function(phase) {
  return !!((window._scoringPhaseHasResult && window._scoringPhaseHasResult(phase||0)) ||
    (window._scoringPhaseHasTiebreak && window._scoringPhaseHasTiebreak(phase||0)));
};
window._gsmMarkCustomRules=function() {
  var el=document.getElementById('gsm-customRulesVersion');
  if(!el) { el=document.createElement('input');el.type='hidden';el.id='gsm-customRulesVersion';
    var anchor=document.getElementById('gsm-fixedSet');if(!anchor)return;anchor.parentNode.appendChild(el); }
  el.value='1';
};
window._gsmApplyCustomRule=function(patch,mark) {
  if(window._gsmCustomRulesLocked(0)) {window._gsmRenderTieAt();return;}
  patch=Object.assign({type:'sets'},patch);
  if(mark!==false){
    var base=window._gsmControlsScoring(window._gsmReadHidden());
    if(base.fixedSet && base.customRulesVersion!==1)patch=Object.assign({setTwoPointAdvantage:base.setTwoPointAdvantage,twoPointAdvantage:base.twoPointAdvantage,superTiebreak:base.superTiebreak,tiebreakEnabled:base.tiebreakEnabled,tieRule:base.tieRule,tiebreakAt:base.tiebreakAt},patch);
    window._gsmMarkCustomRules();
  }
  Object.keys(patch).forEach(function(k){var el=document.getElementById('gsm-'+k);if(el)el.value=String(patch[k]);});
  window._gsmForcedCustom=true;window._gsmSelectedPreset='custom';
  window._gsmRenderPresets();window._gsmUpdateMainSummary();
  if(window._f2RefreshScoring)window._f2RefreshScoring();
};
window._gsmSetGameModeInline=function(fixed) {
  if(typeof fixed!=='boolean')return;
  var sc=window._gsmReadHidden(),g=sc.fixedSet?sc.fixedSetGames:sc.gamesPerSet;
  window._gsmApplyCustomRule(Object.assign({fixedSet:fixed,gamesPerSet:g},fixed?{fixedSetGames:g}:{}),false);
};
window._gsmSetGamesInline=function(raw) {
  var n=Number(raw);if(!Number.isInteger(n)||n<1){window._gsmRenderTieAt();return;}
  window._gsmApplyCustomRule(Object.assign({type:'sets',gamesPerSet:n},window._gsmReadHidden().fixedSet?{fixedSetGames:n}:{}));
};
window._gsmSetTieAtInline=function(raw) {
  var n=Number(raw);if(!Number.isInteger(n)||n<1||n>99){window._gsmRenderTieAt();return;}
  window._gsmApplyCustomRule({tiebreakAt:String(n)});
};
window._gsmSetTieRuleInline=function(rule) {
  if(['extend','tiebreak'].indexOf(rule)<0)return;
  window._gsmApplyCustomRule({tieRule:rule,tiebreakEnabled:rule==='tiebreak'});
};
window._gsmSetSetTwoPointInline=function(enabled) {window._gsmApplyCustomRule({setTwoPointAdvantage:!!enabled,twoPointAdvantage:!!enabled});};
window._gsmSetTbTwoPointInline=function(enabled) {window._gsmApplyCustomRule({tiebreakTwoPointAdvantage:!!enabled,tiebreakMargin:enabled?2:1});};
window._gsmSetCustomOption=function(key,value) {
  if(['setsToWin','tiebreakPoints','superTiebreakPoints','superTiebreak'].indexOf(key)<0)return;
  if(key!=='superTiebreak'){value=Number(value);if(!Number.isInteger(value)||value<1||(key==='setsToWin'&&value>3))return;}
  var current=window._gsmReadHidden();if(!current)return;
  if(key==='superTiebreak' && value && ![2,3].includes(Number(current.setsToWin)))return;
  var patch={};patch[key]=value;if(key==='setsToWin' && value===1)patch.superTiebreak=false;window._gsmApplyCustomRule(patch);
};

function _gsmSegBtn(ativo, onclick, titulo, sub) {
  return '<button type="button" onclick="' + onclick + '" style="flex:1;padding:8px 6px;border-radius:8px;font-size:0.8rem;font-weight:700;cursor:pointer;' +
    'border:2px solid ' + window._spCor((ativo ? '#a855f7' : 'rgba(255,255,255,0.12)'), 'borda') + ';background:' + window._spCor((ativo ? 'rgba(168,85,247,0.18)' : 'transparent'), 'background') + ';color:var(--text-bright,#f1f5f9);">' +
    titulo + '<span style="font-size:0.64rem;color:var(--text-muted);display:block;font-weight:600;margin-top:2px;">' + sub + '</span></button>';
}
function _gsmTieRuleBtn(valor, tbLigado, titulo, sub) {
  var atual = tbLigado ? 'tiebreak' : 'extend';
  return _gsmSegBtn(atual === valor, "window._gsmSetTieRule('" + valor + "')", titulo, sub);
}
// ⭐ 2.0.2 — PRORROGAR × TIE-BREAK. O motor (bracket-ui) já lia `scoring.tieRule` em torneio;
// ninguém escrevia. Aqui é onde passa a ser escrito. `tiebreakEnabled` vira ESPELHO, porque
// muito código ainda lê ele — mas a fonte da decisão é esta.
window._gsmSetTieRule = function (v) {
  var seg = document.getElementById('gsm-tierule-seg'); if (!seg) return;
  var phaseIndex = window._gsmConfigTarget === 'elim' ? 1 : 0;
  if (typeof window._scoringPhaseHasTiebreak === 'function' && window._scoringPhaseHasTiebreak(phaseIndex)) return;
  seg.dataset.tierule = v;
  var tb = (v === 'tiebreak');
  var chk = document.getElementById('gsm-cfg-tiebreak'); if (chk) chk.checked = tb;
  var det = document.getElementById('gsm-tb-details'); if (det) det.style.display = tb ? 'flex' : 'none';
  var botoes = seg.querySelectorAll('button');
  if (botoes[0]) { botoes[0].style.borderColor = tb ? 'rgba(255,255,255,0.12)' : '#a855f7'; botoes[0].style.background = tb ? 'transparent' : 'rgba(168,85,247,0.18)'; }
  if (botoes[1]) { botoes[1].style.borderColor = tb ? '#a855f7' : 'rgba(255,255,255,0.12)'; botoes[1].style.background = tb ? 'rgba(168,85,247,0.18)' : 'transparent'; }
  if (typeof window._gsmUpdateSummary === 'function') window._gsmUpdateSummary();
};

window._gsmToggleSuperTb = function() {
  var el=document.getElementById('gsm-cfg-superTb');if(el)window._gsmCfgOption('superTiebreak',el.checked);
};

window._gsmUpdateSummary = function() {
  var ov=document.getElementById('gsm-config-overlay'),el=document.getElementById('gsm-summary-text');
  if(!ov||!el)return;
  var sc=ov._scoringDraft,g=sc.fixedSet?sc.fixedSetGames||sc.gamesPerSet:sc.gamesPerSet;
  var text=(sc.setsToWin||1)+' set(s) para vencer. '+(sc.fixedSet?(sc.setTwoPointAdvantage!==false?'Mínimo de ':'Total de ')+g+' games.':'Primeiro a '+g+' games.');
  text+=sc.setTwoPointAdvantage!==false?' Exige dois games de diferença.':' Não exige dois games de diferença.';
  if(sc.tieRule==='tiebreak'||sc.tiebreakEnabled)text+=' Tie-break no empate configurado, a '+sc.tiebreakPoints+' pontos.';
  if(sc.superTiebreak)text+=' Super tie-break a '+sc.superTiebreakPoints+' pontos '+(Number(sc.setsToWin)===1?'substitui o único set.':'no set decisivo.');
  el.textContent=text;
};

window._gsmCloseConfig = function () {
  window._gsmConfigTargetPhase = null;
  window._gsmConfigTarget = null;
  var ov = document.getElementById('gsm-config-overlay');
  if (ov) ov.remove();
};

// Lê o modal "Personalizado" → objeto scoring (mesmo shape de _gsmReadHidden).
window._gsmReadConfigOverlay = function () {
  var ov=document.getElementById('gsm-config-overlay');
  if(!ov)return window._gsmReadHidden();
  return Object.assign(JSON.parse(JSON.stringify(ov._scoringDraft)),{type:'sets',countingType:'tennis'});
};

window._gsmSaveConfig = function() {
  // v1.9.111: quando o modal foi aberto PELA fase eliminatória, o "Personalizado" é DELA —
  // grava em cfg.eliminatoria.scoring e NÃO encosta nos campos ocultos do form (que são o
  // formato da fase inicial) nem nas preferências do esporte.
  if (window._gsmConfigTarget === 'elim') {
    var _elimOverlayConfig = window._gsmReadConfigOverlay();
    var _elimCurrentConfig = (typeof window._f2GetElimScoring === 'function' && window._f2GetElimScoring()) || window._gsmReadHidden();
    if (window._scoringPhaseHasResult && window._scoringPhaseHasResult(1) &&
        window._scoringMeaningfullyChanged(_elimCurrentConfig,_elimOverlayConfig)) {
      if (typeof showNotification !== 'undefined') showNotification('Regras da fase bloqueadas', 'A fase já tem resultado lançado; as regras de pontuação não podem mais mudar.', 'warning');
      window._gsmCloseConfig(); return;
    }
    if (typeof window._f2SetElimScoring === 'function') window._f2SetElimScoring(_elimOverlayConfig);
    window._gsmCloseConfig();
    if (typeof showNotification !== 'undefined') {
      showNotification('Formato da eliminatória', 'O formato próprio da fase eliminatória foi atualizado.', 'success');
    }
    return;
  }
  // Fase inicial (torneio): o modal grava nos campos globais.
  // Mark that user explicitly chose custom — preserved until a preset is clicked
  window._gsmForcedCustom = true;
  // Always save as type 'sets'
  document.getElementById('gsm-type').value = 'sets';
  document.getElementById('gsm-countingType').value = 'tennis';

  // MESMA leitura do modal usada pelo ramo da eliminatória (_gsmReadConfigOverlay) — uma
  // fonte só; o que muda é apenas ONDE o resultado é gravado.
  var _cfgOv = window._gsmReadConfigOverlay();
  if (window._scoringPhaseHasResult && window._scoringPhaseHasResult(0) &&
      window._scoringMeaningfullyChanged(window._gsmReadHidden(),_cfgOv)) {
    if (typeof showNotification !== 'undefined') showNotification('Regras da fase bloqueadas', 'A fase já tem resultado lançado; as regras de pontuação não podem mais mudar.', 'warning');
    window._gsmCloseConfig(); return;
  }
  var rulesVersionField=document.getElementById('gsm-customRulesVersion');
  if(rulesVersionField)rulesVersionField.value=_cfgOv.customRulesVersion===1?'1':'';
  document.getElementById('gsm-setsToWin').value = String(_cfgOv.setsToWin);
  document.getElementById('gsm-gamesPerSet').value = String(_cfgOv.gamesPerSet);
  document.getElementById('gsm-tiebreakEnabled').value = _cfgOv.tiebreakEnabled ? 'true' : 'false';
  document.getElementById('gsm-tiebreakPoints').value = String(_cfgOv.tiebreakPoints);
  document.getElementById('gsm-tiebreakMargin').value = String(_cfgOv.tiebreakMargin);
  document.getElementById('gsm-tiebreakTwoPointAdvantage').value = _cfgOv.tiebreakTwoPointAdvantage ? 'true' : 'false';
  document.getElementById('gsm-twoPointAdvantage').value = _cfgOv.twoPointAdvantage ? 'true' : 'false';
  document.getElementById('gsm-setTwoPointAdvantage').value = _cfgOv.setTwoPointAdvantage ? 'true' : 'false';
  document.getElementById('gsm-tiebreakAt').value = _cfgOv.tiebreakAt || '';
  document.getElementById('gsm-tieRule').value = _cfgOv.tieRule || '';
  document.getElementById('gsm-superTiebreak').value = _cfgOv.superTiebreak ? 'true' : 'false';
  document.getElementById('gsm-superTiebreakPoints').value = String(_cfgOv.superTiebreakPoints);
  document.getElementById('gsm-advantageRule').value = _cfgOv.advantageRule ? 'true' : 'false';
  document.getElementById('gsm-fixedSet').value = _cfgOv.fixedSet ? 'true' : 'false';
  document.getElementById('gsm-fixedSetGames').value = String(_cfgOv.fixedSetGames);

  // Update detailed summary in main form
  if (typeof window._updateGSMSummaryFromHidden === 'function') window._updateGSMSummaryFromHidden();

  // Save to user preferences for this sport
  var sportEl = document.getElementById('select-sport');
  if (sportEl && window.AppStore && window.AppStore.currentUser) {
    var sport = sportEl.options[sportEl.selectedIndex] ? sportEl.options[sportEl.selectedIndex].text.replace(/^[^\w\u00C0-\u024F]+/u, '').trim() : '';
    try {
      var prefs = JSON.parse(localStorage.getItem('scoreplace_gsm_prefs') || '{}');
      prefs[sport] = {
        type: document.getElementById('gsm-type') ? document.getElementById('gsm-type').value : 'sets',
        setsToWin: document.getElementById('gsm-setsToWin').value,
        gamesPerSet: document.getElementById('gsm-gamesPerSet').value,
        tiebreakEnabled: document.getElementById('gsm-tiebreakEnabled').value,
        tiebreakPoints: document.getElementById('gsm-tiebreakPoints').value,
        tiebreakMargin: document.getElementById('gsm-tiebreakMargin').value,
        tiebreakTwoPointAdvantage: document.getElementById('gsm-tiebreakTwoPointAdvantage').value,
        setTwoPointAdvantage: document.getElementById('gsm-setTwoPointAdvantage').value,
        twoPointAdvantage: document.getElementById('gsm-twoPointAdvantage').value,
        tiebreakAt: document.getElementById('gsm-tiebreakAt').value,
        tieRule: document.getElementById('gsm-tieRule').value,
        superTiebreak: document.getElementById('gsm-superTiebreak').value,
        superTiebreakPoints: document.getElementById('gsm-superTiebreakPoints').value,
        countingType: document.getElementById('gsm-countingType').value,
        advantageRule: ((typeof window._gsmGetAdvantageForSport === 'function') ? window._gsmGetAdvantageForSport() : (document.getElementById('gsm-advantageRule').value === 'true')) ? 'true' : 'false',
        fixedSet: document.getElementById('gsm-fixedSet').value,
        fixedSetGames: document.getElementById('gsm-fixedSetGames').value,
        customRulesVersion: (document.getElementById('gsm-customRulesVersion')||{}).value==='1'?1:undefined
      };
      localStorage.setItem('scoreplace_gsm_prefs', JSON.stringify(prefs));
    } catch(e) {}
  }

  // Close overlay
  window._gsmCloseConfig();

  // Refresh preset selection and summary
  window._gsmSelectedPreset = window._gsmDetectPreset ? window._gsmDetectPreset() : 'custom';
  if (typeof window._gsmRenderPresets === 'function') window._gsmRenderPresets();
  if (typeof window._gsmUpdateMainSummary === 'function') window._gsmUpdateMainSummary();

  if (typeof showNotification !== 'undefined') {
    showNotification(window._t('create.scoringConfigured'), window._t('create.scoringConfiguredMsg'), 'success');
  }
};

// Update GSM summary from hidden fields (no overlay needed) — now delegates to preset system
window._updateGSMSummaryFromHidden = function() {
  // Refresh preset detection and main summary
  if (typeof window._gsmDetectPreset === 'function') {
    window._gsmSelectedPreset = window._gsmDetectPreset();
  }
  if (typeof window._gsmRenderPresets === 'function') window._gsmRenderPresets();
  if (typeof window._gsmUpdateAdvantageUI === 'function') window._gsmUpdateAdvantageUI();
  if (typeof window._gsmUpdateMainSummary === 'function') window._gsmUpdateMainSummary();
};

// Auto-apply sport defaults when sport changes
window._onSportChange = window._onSportChange || function() {};
var _origOnSportChange = window._onSportChange;
window._onSportChange = function() {
  if (typeof _origOnSportChange === 'function') _origOnSportChange();
  var sportEl = document.getElementById('select-sport');
  if (!sportEl) return;
  var sport = sportEl.options[sportEl.selectedIndex] ? sportEl.options[sportEl.selectedIndex].text.replace(/^[^\w\u00C0-\u024F]+/u, '').trim() : '';

  // Check user preferences first, then sport defaults
  var config = null;
  try {
    var prefs = JSON.parse(localStorage.getItem('scoreplace_gsm_prefs') || '{}');
    if (prefs[sport]) config = prefs[sport];
  } catch(e) {}

  if (!config) {
    config = window._sportScoringDefaults[sport] || window._sportScoringDefaults['_default'];
  }

  var customRulesInput=document.getElementById('gsm-customRulesVersion');
  if(customRulesInput)customRulesInput.value=Number(config.customRulesVersion)===1?'1':'';
  // Apply to hidden fields (always use strings for .value)
  document.getElementById('gsm-type').value = config.type || 'simple';
  document.getElementById('gsm-setsToWin').value = String(config.setsToWin || 1);
  document.getElementById('gsm-gamesPerSet').value = String(config.gamesPerSet || 6);
  document.getElementById('gsm-tiebreakEnabled').value = config.tiebreakEnabled ? 'true' : 'false';
  document.getElementById('gsm-tiebreakPoints').value = String(config.tiebreakPoints || 7);
  document.getElementById('gsm-tiebreakMargin').value = String(config.tiebreakMargin || 2);
  document.getElementById('gsm-superTiebreak').value = config.superTiebreak ? 'true' : 'false';
  document.getElementById('gsm-superTiebreakPoints').value = String(config.superTiebreakPoints || 10);
  document.getElementById('gsm-countingType').value = config.countingType || 'numeric';
  document.getElementById('gsm-advantageRule').value = config.advantageRule ? 'true' : 'false';
  document.getElementById('gsm-tiebreakAt').value = config.tiebreakAt || 'g-1';
  document.getElementById('gsm-tieRule').value = config.tieRule || (config.tiebreakEnabled ? 'tiebreak' : 'extend');
  var _legacyTwoPoint = config.twoPointAdvantage != null ? !!config.twoPointAdvantage : Number(config.tiebreakMargin || 2) >= 2;
  document.getElementById('gsm-setTwoPointAdvantage').value = config.setTwoPointAdvantage != null ? (config.setTwoPointAdvantage ? 'true' : 'false') : (_legacyTwoPoint ? 'true' : 'false');
  document.getElementById('gsm-tiebreakTwoPointAdvantage').value = config.tiebreakTwoPointAdvantage != null ? (config.tiebreakTwoPointAdvantage ? 'true' : 'false') : (_legacyTwoPoint ? 'true' : 'false');
  document.getElementById('gsm-twoPointAdvantage').value = document.getElementById('gsm-setTwoPointAdvantage').value;

  // Reset advantage user choice on sport change so defaults apply
  window._gsmAdvantageUserSet = false;

  // Update detailed summary and presets
  if (typeof window._updateGSMSummaryFromHidden === 'function') window._updateGSMSummaryFromHidden();

  // v2.1.62: ao trocar a MODALIDADE, re-puxa o nº de quadras do local cadastrado
  // PARA ESSA modalidade (quadras são por modalidade — não se joga beach tennis
  // em quadra de tênis). Só roda se já há um local selecionado.
  if (typeof window._refreshVenueCourtsForSport === 'function') { try { window._refreshVenueCourtsForSport(); } catch (e) {} }

  // Garante que o campo oculto da vantagem fica coerente com o esporte (deriva — só Tênis).
  if (typeof window._gsmUpdateAdvantageUI === 'function') window._gsmUpdateAdvantageUI();
};

// A template carries format rules, never the dates or draw state of its source event.
// Keep this projection independent of the DOM so old templates are sanitized on read.
window._f2TemplateCopy = function(fmt2Bruto) {
  if (!fmt2Bruto || typeof fmt2Bruto !== 'object' || Array.isArray(fmt2Bruto)) return null;
  var raw;
  try { raw = JSON.parse(JSON.stringify(fmt2Bruto)); } catch (e) { return null; }
  var pick = function(source, keys) {
    var out = {};
    if (!source || typeof source !== 'object' || Array.isArray(source)) return out;
    keys.forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
    });
    return out;
  };
  var out = pick(raw, ['disputa', 'grupos', 'parceria', 'superEightDrawMode', 'superEightRounds', 'formacaoDupla', 'manualPairingOpen', 'manualPairingPolicy',
    'classifAtiva', 'classificados', 'classifScope', '_scoreBy', 'historicalSinglesOverride',
    'rankingRemainderPolicy', 'rankingSitOutScoring', 'tieResolution', 'tieSinglesPoints', 'tieSinglesMargin', 'titleRankingAwards', 'finalPairIndividualAwards',
    'groupFormation', 'groupCategoryRules', 'rotationCategoryRules', 'qualificationCategoryRules', 'rotationAllowRepeatPartners', 'rotationTable', 'classificationSliderMode']);
  if (raw.groupFormation) out.groupFormation = pick(raw.groupFormation, ['mode', 'value']);
  if (Array.isArray(raw.groupCategoryRules)) out.groupCategoryRules = raw.groupCategoryRules.map(function (rule) {
    var copied = pick(rule, ['category', 'gamesPerUnit', 'allowRepeat']);
    if (rule && rule.groupFormation) copied.groupFormation = pick(rule.groupFormation, ['mode', 'value']);
    return copied;
  });
  if (Array.isArray(raw.qualificationCategoryRules)) out.qualificationCategoryRules=raw.qualificationCategoryRules.map(rule=>pick(rule,['category','perGroup']));
  if (Array.isArray(raw.rotationCategoryRules)) out.rotationCategoryRules = raw.rotationCategoryRules.map(function (rule) {
    var row = pick(rule, ['category', 'rounds', 'destination', 'allowRepeatPartners']);
    if (rule && rule.groupFormation) row.groupFormation = pick(rule.groupFormation, ['mode','value']);
    return row;
  });
  if (raw.rodadas) {
    out.rodadas = pick(raw.rodadas, ['modo', 'turnos', 'n', 'drawFirstTime', 'drawIntervalDays',
      'drawManual', 'allowSelfDeactivation', '_intervalAuto']);
    out.rodadas.drawFirstDate = '';
  }
  if (raw.classificationPairing) out.classificationPairing = pick(raw.classificationPairing,
    ['strategy', 'clusterSize', 'rematchPolicy']);
  if (raw.classificationSchedule) out.classificationSchedule = pick(raw.classificationSchedule,
    ['gamesPerUnit', 'mode', 'allowRepeat']);
  if (raw.eliminatoria) {
    out.eliminatoria = pick(raw.eliminatoria, ['ativa', 'nome', 'dupla', 'linhas', 'nomes', 'origem',
      'formacao', 'qualifyAll', 'terceiro', 'grandFinal', 'lateEnrollment', 'newMatchups',
      'scoring', 'roundBoundsEditorEnabled', 'politicaDaChave', 'openReiRainha', 'reiRainhaCut',
      'lineAssignment', 'lineRankRanges', 'bestNextByGroup', 'semeadura',
      'finalSeriesBestOf', 'grandFinalReset', 'formationSliderMode', 'formationQualificationCategoryRules']);
    if (Array.isArray(raw.eliminatoria.formationQualificationCategoryRules)) out.eliminatoria.formationQualificationCategoryRules=raw.eliminatoria.formationQualificationCategoryRules.map(rule=>pick(rule,['category','perGroup']));
    if (Array.isArray(raw.eliminatoria.formationCategoryRules)) out.eliminatoria.formationCategoryRules = raw.eliminatoria.formationCategoryRules.map(function (rule) {
      var row = pick(rule, ['category','rounds','destination','allowRepeatPartners']);
      row.groupFormation = pick(rule.groupFormation,['mode','value']); return row;
    });
    out.eliminatoria.endDate = '';
    out.eliminatoria.endTime = '';
    out.eliminatoria.roundBounds = [];
  }
  if (raw.teamCompetition) {
    out.teamCompetition = pick(raw.teamCompetition, ['enabled', 'teamCount', 'teamNames', 'formation',
      'internalMatches', 'ranking', 'tiebreakers', 'aggregation', 'classificationUnit', 'rankingDecisionVersion', 'scoring']);
    if (raw.teamCompetition.schedule) {
      out.teamCompetition.schedule = pick(raw.teamCompetition.schedule,
        ['enabled', 'teamsPerGroup', 'gamesPerPair', 'gamesPerTeam', 'pairsPerTeamByCategory',
          'gamesPerPairByCategory', 'groupFormationByCategory', 'mode', 'modeConfirmed', 'modeChosen', 'originDayPolicy']);
    }
  }
  return out;
};

// ─── Pre-fill form from a saved template ──────────────────────────────────
window._prefillFromTemplate = function(tpl) {
  if (!tpl) return;

  // v2.1.33: template não traz datas — garante campos de data/hora em branco
  // (evita herdar datas de um torneio editado antes nesta mesma sessão).
  if (typeof window._blankTournamentDates === 'function') window._blankTournamentDates();

  // Sport
  var sportSel = document.getElementById('select-sport');
  if (sportSel && tpl.sport) {
    var opt = Array.from(sportSel.options).find(function(o) { return o.value === tpl.sport || o.text === tpl.sport; });
    if (opt) sportSel.value = opt.value;
    if (typeof window._onSportChange === 'function') window._onSportChange();
  }

  // Formato e seus controles usam os mesmos caminhos de seleção manual.
  if (tpl.format) {
    var formatKey = String(tpl.format).toLowerCase();
    var fmt = ['liga','pontos corridos','rei/rainha'].includes(formatKey) ? 'pontos'
      : ['grupos_mata','fase de grupos + eliminatórias'].includes(formatKey) ? 'grupos' : 'elim';
    var fmtBtn = Array.from(document.querySelectorAll('#formato-buttons .formato-btn'))
      .find(function(btn) { return btn.getAttribute('data-fmt') === fmt; });
    if (fmtBtn) fmtBtn.click();
    if (formatKey === 'elim_dupla' && typeof window._toggleDuplaElim === 'function') window._toggleDuplaElim(true);
  }

  // Enrollment mode
  var enrollSel = document.getElementById('select-inscricao');
  if (enrollSel && tpl.enrollmentMode) {
    enrollSel.value = tpl.enrollmentMode;
    window._selectEnrollMode(tpl.enrollmentMode);
  }
  // v2.2.46: separar duplas por origem (modo misto)
  var _mpTplTgl = document.getElementById('mixed-pairing-toggle');
  if (_mpTplTgl) {
    _mpTplTgl.checked = !!tpl.mixedPairingSeparated;
    if (typeof window._syncMixedPairing === 'function') window._syncMixedPairing();
  }

  // Max participants
  var maxP = document.getElementById('tourn-max-participants');
  if (maxP && tpl.maxParticipants) maxP.value = tpl.maxParticipants;
  var _templateWaitlist = document.getElementById('waitlist-enabled');
  var _templateWaitlistSize = document.getElementById('waitlist-capacity');
  if (_templateWaitlist) _templateWaitlist.checked = Number(tpl.waitlistCapacity) > 0;
  if (_templateWaitlistSize && Number(tpl.waitlistCapacity) > 0) _templateWaitlistSize.value = tpl.waitlistCapacity;
  if (typeof window._syncWaitlistConfig === 'function') window._syncWaitlistConfig();

  // Courts
  var courts = document.getElementById('tourn-court-count');
  if (courts && tpl.courtCount) courts.value = tpl.courtCount;

  // Game duration
  var dur = document.getElementById('tourn-game-duration');
  if (dur && tpl.gameDuration) dur.value = tpl.gameDuration;

  // Team size
  var ts = document.getElementById('tourn-team-size');
  if (ts && tpl.teamSize && tpl.teamSize > 1) ts.value = tpl.teamSize;

  // Venue
  var venueInput = document.getElementById('tourn-venue');
  if (venueInput && tpl.venue) venueInput.value = tpl.venue;

  // O modelo restaura a pontuação da fase inicial para qualquer formato de set.
  if (tpl.scoring && typeof window._writeScoringToForm === 'function') {
    window._writeScoringToForm(tpl.scoring);
  }

  // W.O. é uma ação por jogo; templates antigos não escolhem mais o seu escopo.
  var _tplWo = document.getElementById('wo-scope'); if (_tplWo) _tplWo.value = 'individual';

  // Late Enrollment (Fechadas + Novos Confrontos)
  if (tpl.lateEnrollment) {
    document.getElementById('late-enrollment').value = tpl.lateEnrollment;
    document.getElementById('late-toggle-closed').checked = tpl.lateEnrollment !== 'closed';
    var _tplNM = (tpl.newMatchups != null) ? (tpl.newMatchups === true) : (tpl.lateEnrollment === 'expand'); // v1.3.x independente
    document.getElementById('late-toggle-expand').checked = _tplNM;
    var _nmElT = document.getElementById('new-matchups'); if (_nmElT) _nmElT.value = _tplNM ? 'true' : 'false';
    if (typeof window._syncLateEnrollment === 'function') window._syncLateEnrollment();
  }

  // v2.1.32: restaura ABSOLUTAMENTE TODAS as configs salvas no template.
  var _setV = function(id, v) { var el = document.getElementById(id); if (el && v !== undefined && v !== null && v !== '') el.value = v; };
  var _setC = function(id, v) { var el = document.getElementById(id); if (el) el.checked = !!v; };
  if (tpl.roundBoundsEditorEnabled !== undefined) {
    _setC('round-bounds-enabled', tpl.roundBoundsEditorEnabled);
    if (typeof window._rbFormRefresh === 'function') window._rbFormRefresh(true);
  }

  // Modo de sorteio (Sorteio vs Rei/Rainha)
  if (tpl.drawMode) {
    _setV('draw-mode', tpl.drawMode);
    if (typeof window._selectDrawMode === 'function') {
      var drawBtn = Array.from(document.querySelectorAll('#draw-mode-buttons .draw-mode-btn'))
        .find(function(btn) { return btn.getAttribute('data-value') === tpl.drawMode; });
      if (drawBtn) window._selectDrawMode(drawBtn);
    }
  }
  // Público/privado
  if (tpl.isPublic !== undefined) {
    // Template, edição e toque manual devem passar pelo mesmo sincronizador;
    // gravar apenas o hidden regressa o texto/posição visual para “Público”.
    if (typeof window._setVisibility === 'function') window._setVisibility(tpl.organizerOnly ? 'organizers' : tpl.membersOnly ? 'members' : tpl.isPublic ? 'public' : (tpl.visibility === 'invite' ? 'invite' : 'members'));
  }
  if (tpl.tvLayout && typeof window._tvEditorSetLayout === 'function') window._tvEditorSetLayout(tpl.tvLayout, 'user');
  if (tpl.tvScreens && typeof window._tvEditorSetScreens === 'function') window._tvEditorSetScreens(tpl.tvScreens, 'user');
  if (typeof window._tvEditorSetResultVisibility === 'function')
    window._tvEditorSetResultVisibility(tpl.tvResultVisibility === undefined ? window.ScoreplaceTvResultVisibility.empty() : tpl.tvResultVisibility);
  // Tipo de jogo, lotação, lançamento de resultado, W.O. já tratado, encerrar ao lotar
  _setV('tourn-game-types', tpl.gameTypes);
  // Lançamento de Resultados — v2.6.62: hidden + render canônica.
  if (tpl.resultEntry != null) {
    var _tplRe = Array.isArray(tpl.resultEntry) ? tpl.resultEntry : [tpl.resultEntry];
    if (!_tplRe.length) _tplRe = ['organizer'];
    var _tplReH = document.getElementById('select-result-entry');
    if (_tplReH) _tplReH.value = _tplRe.length === 1 ? _tplRe[0] : JSON.stringify(_tplRe);
    var _tplReBox = document.getElementById('phase-re-buttons-0');
    if (_tplReBox && typeof window._resultEntryButtonsHtml === 'function') _tplReBox.outerHTML = window._resultEntryButtonsHtml(0);
  }
  if (tpl.autoCloseOnFull !== undefined) _setC('tourn-auto-close', tpl.autoCloseOnFull);
  // Sorteio de Vagas: modelo de inscrição + vagas + chamada da fila
  if (tpl.enrollmentLimitMode) {
    var _elmTpl = tpl.enrollmentLimitMode;
    _setC('elm-mode-toggle', _elmTpl === 'draw');
    _setV('tourn-target-slots', tpl.targetSlots);
    var _cpTpl = tpl.callPolicy || 'present';
    _setC('cp-toggle-present', _cpTpl === 'present');
    _setC('cp-toggle-locked', _cpTpl === 'locked');
    if (typeof window._syncCallPolicy === 'function') { try { window._syncCallPolicy(); } catch (e) {} }
    if (typeof window._syncEnrollLimitMode === 'function') { try { window._syncEnrollLimitMode(); } catch (e) {} }
  }
  // Tempos
  _setV('tourn-call-time', tpl.callTime);
  _setV('tourn-warmup-time', tpl.warmupTime);
  _setC('setup-first-round-only', (tpl.setupScope || tpl.superEightSetupScope || 'first_round') !== 'every_game');
  _setV('tourn-court-names', tpl.courtNames);
  // Local (todos os campos ocultos)
  _setV('tourn-venue-access', tpl.venueAccess);
  _setV('tourn-venue-lat', tpl.venueLat);
  _setV('tourn-venue-lon', tpl.venueLon);
  _setV('tourn-venue-address', tpl.venueAddress);
  _setV('tourn-venue-place-id', tpl.venuePlaceId);
  _setV('tourn-venue-city', tpl.venueCity);
  _setV('tourn-venue-state', tpl.venueState);
  _setV('tourn-venue-country', tpl.venueCountry);
  _setV('tourn-venue-photo-url', '');
  if (typeof window._applyCoverPhoto === 'function') {
    _setV('tourn-cover-color', tpl.coverColor || '#1f2937');
    _setV('tourn-title-color', /^#[0-9a-f]{6}$/i.test(tpl.titleColor || '') ? tpl.titleColor : '#ffffff');
    if (typeof window._setTournamentDateColors === 'function') window._setTournamentDateColors(tpl.dateCardColors);
    _setV('tourn-cover-gradient-color', tpl.coverGradientColor || '#0f172a');
    _setC('tourn-cover-gradient-enabled', !!tpl.coverGradientEnabled);
    if (typeof window._syncCoverColorFromPicker === 'function') window._syncCoverColorFromPicker();
    if (typeof window._syncCoverAngle === 'function') window._syncCoverAngle(tpl.coverGradientAngle != null ? tpl.coverGradientAngle : 135);
    if (typeof window._syncCoverBalance === 'function') window._syncCoverBalance(tpl.coverGradientBalance != null ? tpl.coverGradientBalance : 50);
    if (typeof window._syncCoverBlend === 'function') window._syncCoverBlend(tpl.coverGradientBlend != null ? tpl.coverGradientBlend : 30, tpl.coverGradientBlend != null);
    window._applyCoverPhoto(tpl.coverPhotoData || '');
    if (!tpl.coverPhotoData && typeof window._setCoverMode === 'function') window._setCoverMode('color');
  }
  // Logo
  if (typeof window._setLogoFormaFromRadius === 'function') { try { window._setLogoFormaFromRadius((tpl.logoRadius != null && tpl.logoRadius !== '') ? tpl.logoRadius : 14, tpl.logoShape === 'circle'); } catch (e) {} }
  if (typeof window._setLogoAspect === 'function') { try { window._setLogoAspect(tpl.logoAspect != null ? tpl.logoAspect : 1); } catch (e) {} }
  if (tpl.logoData) { _setV('tourn-logo-data', tpl.logoData); _setV('tourn-logo-locked', tpl.logoLocked ? '1' : '0'); if (typeof window._applyTournamentLogo === 'function') { try { window._applyTournamentLogo(tpl.logoData); } catch (e) {} } }
  // Liga / Suíço — formato de rodada, temporada, intervalo de sorteio, manual
  _setV('liga-round-format', tpl.ligaRoundFormat);
  _setV('liga-season-months', tpl.ligaSeasonMonths);
  _setV('liga-draw-interval', tpl.drawIntervalDays);
  _setV('suico-draw-interval', tpl.drawIntervalDays);
  if (tpl.drawManual !== undefined) { _setC('liga-draw-manual', tpl.drawManual); _setC('suico-draw-manual', tpl.drawManual); }

  // Um modelo sem categorias também deve limpar a seleção anterior.
  ['tourn-gender-categories', 'tourn-skill-categories', 'tourn-age-categories',
    'tourn-custom-categories', 'tourn-excluded-categories'].forEach(function(id) {
    var field = document.getElementById(id);
    if (field) field.value = '';
  });
  if (typeof window._applyGenderCatUI === 'function') window._applyGenderCatUI([]);
  if (typeof window._loadSkillCategoriesFromArray === 'function') window._loadSkillCategoriesFromArray([]);
  if (typeof window._applyAgeCatUI === 'function') window._applyAgeCatUI([]);
  if (typeof window._loadCustomCategoriesFromArray === 'function') window._loadCustomCategoriesFromArray([]);
  var categoryDetails = document.getElementById('tournament-optional-categories');
  if (categoryDetails) categoryDetails.open = ['genderCategories','skillCategories','ageCategories','customCategories'].some(function(key) {
    return Array.isArray(tpl[key]) && tpl[key].length > 0;
  });
  // Categorias do template — restaura TODAS as 4 dimensões (gênero, habilidade,
  // idade, personalizadas) nos hidden inputs E nos pills/chips, igual ao caminho
  // de edição de torneio. v2.1.81: antes só idade era restaurada — gênero e
  // habilidade do template eram silenciosamente perdidos (o save recomputava
  // combinedCategories sem eles). _templateCategories ficou só como snapshot.
  if ((tpl.genderCategories && tpl.genderCategories.length > 0) || (tpl.skillCategories && tpl.skillCategories.length > 0) || (tpl.ageCategories && tpl.ageCategories.length > 0) || (tpl.customCategories && tpl.customCategories.length > 0)) {
    window._templateCategories = {
      gender: tpl.genderCategories || [],
      skill: tpl.skillCategories || [],
      age: tpl.ageCategories || [],
      custom: tpl.customCategories || [],
      combined: tpl.combinedCategories || []
    };
    // Gênero: hidden + pills
    var _tplGender = tpl.genderCategories || [];
    _setV('tourn-gender-categories', _tplGender.join(','));
    if (typeof window._applyGenderCatUI === 'function') { try { window._applyGenderCatUI(_tplGender); } catch (e) {} }
    // Habilidade: hidden + pills (loader cuida de ambos)
    if (typeof window._loadSkillCategoriesFromArray === 'function') { try { window._loadSkillCategoriesFromArray(tpl.skillCategories || []); } catch (e) {} }
    // Idade: hidden + pills
    _setV('tourn-age-categories', (tpl.ageCategories || []).join(','));
    if (typeof window._applyAgeCatUI === 'function') { try { window._applyAgeCatUI(tpl.ageCategories || []); } catch (e) {} }
    // Personalizadas: hidden + chips
    if (typeof window._loadCustomCategoriesFromArray === 'function') { try { window._loadCustomCategoriesFromArray(tpl.customCategories || []); } catch (e) {} }
    var _tplExcluded = document.getElementById('tourn-excluded-categories');
    if (_tplExcluded) _tplExcluded.value = JSON.stringify(Array.isArray(tpl.excludedCategories) ? tpl.excludedCategories : []);
    // Recalcula o preview com tudo restaurado
    if (typeof window._updateCategoryPreview === 'function') { try { window._updateCategoryPreview(); } catch (e) {} }
  }
  var _tplCatCap = document.getElementById('tourn-max-per-category');
  if (_tplCatCap && tpl.maxParticipantsPerCategory) _tplCatCap.value = tpl.maxParticipantsPerCategory;
  var _tplCatMap = document.getElementById('tourn-max-by-category');
  var _tplCatCustom = document.getElementById('tourn-custom-category-capacity');
  var _tplMap = tpl.maxParticipantsByCategory && typeof tpl.maxParticipantsByCategory === 'object' ? tpl.maxParticipantsByCategory : {};
  var _tplExcluded = document.getElementById('tourn-excluded-categories');
  if (_tplExcluded) _tplExcluded.value = JSON.stringify(Array.isArray(tpl.excludedCategories) ? tpl.excludedCategories : []);
  if (_tplCatMap) _tplCatMap.value = JSON.stringify(_tplMap);
  if (_tplCatCustom) _tplCatCustom.checked = tpl.customCategoryCapacity === true || Object.keys(_tplMap).length > 0 || (Array.isArray(tpl.excludedCategories) && tpl.excludedCategories.length > 0);
  window._categoryCapacityLoadGuard = { total: Number(tpl.maxParticipants) || 0, categories: (tpl.combinedCategories || []).slice() };
  if (typeof window._syncCategoryCapacity === 'function') { try { window._syncCategoryCapacity({ deriveFromTotal: true }); } catch (e) {} }
  if (typeof window._updateCategoryPreview === 'function') { try { window._updateCategoryPreview({ skipCapacitySync:true }); } catch (e) {} }

  // v4.4.x (Camada 2): CONFIG DE FORMATO — restaura a config do configurador único (format2)
  // salva em tpl.fmt2. É a fonte única de t.phases. Setamos como config pendente e remontamos
  // o format2 pra ele iniciar a partir dela (torneio NOVO a partir de template = sem editId).
  if (tpl.fmt2) {
    window._f2PendingTemplateCfg = window._f2TemplateCopy(tpl.fmt2);
    var _fm = document.getElementById('f2-config-mount');
    if (_fm) {
      if (typeof window._f2StashExtSections !== 'function') throw new Error('Reabra o formulário para carregar o configurador antes de aplicar o modelo.');
      window._f2StashExtSections();
      _fm.remove();
    }
  }
  if (tpl.phase1Name != null) {
    window._phase1Name = tpl.phase1Name;
    var _p1nEl = document.getElementById('phase1-name');
    if (_p1nEl) _p1nEl.value = tpl.phase1Name;
  }
  if (tpl.gruposCount != null) _setV('grupos-count', tpl.gruposCount);
  if (tpl.gruposClassified != null) _setV('grupos-classified', tpl.gruposClassified);
  if (tpl.gruposEqualOnly !== undefined) _setC('grupos-equal-only', tpl.gruposEqualOnly);
  if (tpl.gruposSeedVip !== undefined) _setC('grupos-seed-vip', tpl.gruposSeedVip);
  if (tpl.gruposSeedCategory !== undefined) _setC('grupos-seed-category', tpl.gruposSeedCategory);
  if (tpl.allowSelfDeactivation !== undefined) { var _adTpl = window._allowSelfDeactEl(); if (_adTpl) _adTpl.checked = !!tpl.allowSelfDeactivation; }
  if (tpl.reiRainhaGroupsBy) _setV('reirainha-groups-by', tpl.reiRainhaGroupsBy);
  if (typeof window._f2MountInEditForm === 'function') { try { window._f2MountInEditForm(); } catch (e) {} }
  if (typeof window._renderGruposSuggestions === 'function') { try { window._renderGruposSuggestions(); } catch (e) {} }
};

// ─── Discard create/edit tournament ───────────────────────────────────────
// v1.3.13-beta: detecta rota — page-route vs modal-overlay.
// v1.6.5-beta: se estiver editando, volta ao card do torneio com toast
// "Alterações descartadas". Se for criação nova, vai pro dashboard.
window._discardCreateTournament = function() {
  var createForm = document.getElementById('form-create-tournament');
  if (typeof window._clearCreateTemplateSelection === 'function') window._clearCreateTemplateSelection(createForm);
  else if (createForm) createForm.removeAttribute('data-template-id');
  window._logoRemovalRequested = false;
  window._coverModeChosenByUser = false;
  window._coverRemovalRequested = false;
  var _t = window._t || function(k) { return k; };
  var editId = (document.getElementById('edit-tournament-id') || {}).value || '';
  // [[regression_back_from_edit_route_returns_to_tournament]] A edição usa
  // `#novo-torneio/<id>` para sobreviver a refresh. Comparar só a rota curta fazia
  // o botão cair no caminho de modal legado (que já não existe na page-route) e
  // aparentar não fazer nada. Tanto criação quanto edição são a mesma tela de rota.
  if (/^#novo-torneio(?:\/|$)/.test(window.location.hash || '')) {
    if (editId) {
      showNotification(_t('create.discarded'), '', 'info');
      window.location.hash = '#tournaments/' + editId;
    } else {
      const source = window._quickCreateEditorSource;
      window.location.hash = source?.uid === window.AppStore?.currentUser?.uid && source?.route || '#dashboard';
    }
    return;
  }
  // Legacy modal-overlay path
  if (editId) {
    showNotification(_t('create.discarded'), '', 'info');
    window.location.hash = '#tournaments/' + editId;
  } else {
    if (typeof closeModal === 'function') closeModal('modal-create-tournament');
    else {
      var modal = document.getElementById('modal-create-tournament');
      if (modal) modal.classList.remove('active');
    }
  }
};

// ─── Navigation helper + page renderer (v1.3.13-beta) ────────────────────
// Interações do formulário preservam a posição absoluta; rolagem manual e
// navegação explicitamente solicitada continuam livres.
(function _attachCreateFormScrollAnchor() {
  if (typeof document === 'undefined' || window._createFormAnchorAttached) return;
  window._createFormAnchorAttached = true;
  var pending = null;
  function _cancel() {
    if (!pending) return;
    cancelAnimationFrame(pending.frame);
    pending.styles.forEach(function(item) {
      if (item.value) item.el.style.setProperty('overflow-anchor', item.value, item.priority);
      else item.el.style.removeProperty('overflow-anchor');
    });
    pending = null;
  }
  function _onInteract(e) {
    var form = document.getElementById('form-create-tournament');
    if (!form || !e.target || !form.contains(e.target)) return;
    if (e.target.closest?.('[data-allow-auto-scroll]')) { _cancel(); return; }
    if (pending && pending.form !== form) _cancel();
    if (pending) return;
    var elements = [];
    for (var parent = e.target.parentElement; parent; parent = parent.parentElement) {
      var style = getComputedStyle(parent);
      if (/(auto|scroll|overlay)/.test(style.overflowX + ' ' + style.overflowY)) elements.push(parent);
    }
    if (document.scrollingElement && !elements.includes(document.scrollingElement)) elements.push(document.scrollingElement);
    var task = {form:form, x:window.scrollX, y:window.scrollY,
      positions:elements.map(function(el) { return {el:el, top:el.scrollTop, left:el.scrollLeft}; }),
      styles:elements.map(function(el) { return {el:el,
        value:el.style.getPropertyValue('overflow-anchor'), priority:el.style.getPropertyPriority('overflow-anchor')}; })};
    task.styles.forEach(function(item) { item.el.style.setProperty('overflow-anchor','none'); });
    pending = task;
    task.frame = requestAnimationFrame(function() {
      if (pending !== task) return;
      if (form.isConnected && document.getElementById('form-create-tournament') === form) {
        task.positions.forEach(function(item) {
          if (item.el.isConnected) item.el.scrollTo({top:item.top,left:item.left,behavior:'instant'});
        });
        window.scrollTo({top:task.y,left:task.x,behavior:'instant'});
      }
      _cancel();
    });
  }
  ['click','change','input'].forEach(function(type) { document.addEventListener(type,_onInteract,true); });
  ['wheel','touchmove'].forEach(function(type) { document.addEventListener(type,_cancel,{capture:true,passive:true}); });
  document.addEventListener('keydown',function(e) {
    var editable = e.target?.isContentEditable || e.target?.matches?.('textarea,select,input:not([type=button]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=submit])');
    if (!editable && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End',' '].includes(e.key)) _cancel();
  },true);
})();

// Padrão centralizado: criar/editar torneio é page-route #novo-torneio.
// Topbar visível, hamburger funcional, URL bookmarkable.
//
// Pre-população dos campos (form.reset, set sport, prefill venue, etc.)
// continua acontecendo nos call-sites ANTES da navegação — DOM moves
// preservam valores quando renderCreateTournamentPage move .modal pro
// view-container.
window._navigateToCreateTournament = function (editId) {
  // v4.4.17: editId vai NA URL (#novo-torneio/<tId>) — assim um refresh reabre o
  // MESMO torneio em edição em vez de cair num torneio novo sem nome.
  var target = editId ? ('#novo-torneio/' + editId) : '#novo-torneio';
  if (window.location.hash === target) {
    if (typeof window.initRouter === 'function') window.initRouter();
  } else {
    window.location.hash = target;
  }
};

function _isTournamentClosedForEditor(tournament) {
  return !!tournament && (tournament.status === 'finished' || tournament._finished === true);
}

window.renderCreateTournamentPage = function (container, editId) {
  if (!container) return;
  if (!editId) window._registrationSettingsOriginal = null;
  // O link direto chega antes do primeiro uso do modal sob demanda. O abridor
  // da edição nasce dentro do setup: instale-o pela porta única antes do guard
  // que decide se a configuração pode ser lida. A ficha continua oculta até
  // a leitura fresca confirmar o documento da rota.
  if (editId && typeof window._openEditTournamentFresh !== 'function' &&
      typeof window._garanteModal === 'function') {
    window._garanteModal('modal-create-tournament');
  }
  // A rota pode vir por deep-link, botão ou refresh; todos exigem o par exato
  // (marcador + documento fresco). Enquanto a leitura ocorre, não monte defaults.
  var _activeForm = document.getElementById('form-create-tournament');
  var _activeFormId = _activeForm && _activeForm.querySelector('#edit-tournament-id');
  var _sameMountedEdit = editId && window._activeEditRouteId === String(editId) &&
    String(_activeFormId && _activeFormId.value || '') === String(editId);
  var _freshPair = editId && window._editRouteFreshId === String(editId) &&
    window._editRouteLoadedTournament && window._editRouteLoadedTournament.id === String(editId);
  if (editId && !_freshPair && !_sameMountedEdit) {
    container.innerHTML = '<div aria-busy="true" role="status" style="min-height:60vh;display:flex;align-items:center;justify-content:center;">' +
      (typeof window._spLoaderBodyHtml === 'function'
        ? window._spLoaderBodyHtml('Carregando configuração do torneio…', { size:'4rem' })
        : 'Carregando configuração do torneio…') + '</div>';
    var _loadingRouteId = '__loading__:' + String(editId);
    if (window._editRouteFreshId !== _loadingRouteId &&
        (typeof window._openEditTournamentFresh !== 'function' ||
         !window._openEditTournamentFresh(editId, { fromRoute: true, container: container }))) {
      container.innerHTML = '<div style="padding:3rem;text-align:center;color:var(--sp-c-f87171,#f87171);">Não foi possível carregar a configuração do torneio.</div>';
    }
    return;
  }
  var _routeTournament = editId ? (_freshPair
    ? window._editRouteLoadedTournament.tournament
    : (_sameMountedEdit ? window._editingTournament : null)) : null;
  var _routeClosed = _isTournamentClosedForEditor(_routeTournament) ||
    !!(editId && _sameMountedEdit && typeof window._findTournamentById === 'function' &&
      _isTournamentClosedForEditor(window._findTournamentById(editId)));
  if (_routeClosed || (editId && _routeTournament &&
      (typeof window._isUserOrgOrCoHost !== 'function' ||
       !window._isUserOrgOrCoHost(_routeTournament, window.AppStore && window.AppStore.currentUser)))) {
    window._editRouteFreshId = '';
    window._editRouteLoadedTournament = null;
    window._activeEditRouteId = '';
    if (window._legacyFormatLinkTarget === String(editId)) window._legacyFormatLinkTarget = null;
    if (typeof window._hideLoading === 'function') window._hideLoading();
    container.innerHTML = _routeClosed
      ? '<div class="card" role="status" style="padding:1.5rem;text-align:center;"><p>Torneio encerrado.</p>' +
        '<a class="btn btn-secondary" href="#tournaments/' + encodeURIComponent(String(editId)) + '">Voltar ao torneio</a></div>'
      : '<div style="padding:3rem;text-align:center;color:var(--text-muted);">Só a organização pode editar este torneio.</div>';
    return;
  }
  var currentForm = document.getElementById('form-create-tournament');
  var currentId = currentForm && currentForm.querySelector('#edit-tournament-id');
  if (currentForm && String(currentId && currentId.value || '') !== String(editId || '')) {
    var oldPanel = currentForm.closest('.modal');
    var oldWrapper = currentForm.closest('#modal-create-tournament');
    (oldWrapper || oldPanel || currentForm).remove();
    currentForm = null;
  }
  if (!currentForm && typeof window.setupCreateTournamentModal === 'function') window.setupCreateTournamentModal();
  currentForm = document.getElementById('form-create-tournament');
  var modalInner = currentForm && currentForm.closest('.modal');
  var modalEl = currentForm && currentForm.closest('#modal-create-tournament');
  if (!modalInner) return;
  if (!editId) {
    var newTestRow = document.getElementById('tourn-test-mode-row');
    var newTestInput = document.getElementById('tourn-test-mode');
    var newPreserveRow = document.getElementById('tourn-preserve-draw-row');
    var newPreserveInput = document.getElementById('tourn-preserve-draw');
    if (newTestRow) newTestRow.style.display = 'none';
    if (newTestInput) newTestInput.checked = false;
    if (newPreserveRow) newPreserveRow.style.display = 'none';
    if (newPreserveInput) newPreserveInput.checked = false;
  }

  // Aplique o documento canônico somente depois que setupCreateTournamentModal
  // terminou de criar todos os campos. O código anterior tentava abrir antes
  // deste ponto e, em carga direta, a chamada era perdida; a tela então ficava
  // com logo/fundo/configuração padrão.
  var _pendingEdit = window._editRouteLoadedTournament;
  if (editId && _pendingEdit && _pendingEdit.id === String(editId)
      && typeof window.openEditTournamentModal === 'function') {
    var _hydrated = false;
    try { _hydrated = window.openEditTournamentModal(editId, true, _pendingEdit.tournament) === true; }
    catch (_hydrateErr) {
      if (typeof window._captureMessage === 'function') window._captureMessage(_hydrateErr, 'editor-hydration');
      if (typeof window._warn === 'function') window._warn('[editor] falha ao montar configuração', _hydrateErr);
    }
    if (!_hydrated) {
      window._editRouteFreshId = '';
      window._editRouteLoadedTournament = null;
      container.innerHTML = '<div style="padding:3rem;text-align:center;color:var(--sp-c-f87171,#f87171);">Não foi possível montar a configuração carregada.</div>';
      if (typeof window._hideLoading === 'function') window._hideLoading();
      return;
    }
    window._editRouteFreshId = '';
    window._editRouteLoadedTournament = null;
    window._activeEditRouteId = String(editId);
    modalEl = document.getElementById('modal-create-tournament');
    modalInner = modalEl ? modalEl.querySelector('.modal') : null;
    if (!modalInner) {
      if (typeof window._hideLoading === 'function') window._hideLoading();
      return;
    }
  }

  if (modalInner.parentNode !== container) {
    modalInner.remove();
    container.innerHTML = '';
    container.appendChild(modalInner);
  }
  if (modalEl && modalEl.parentNode === document.body) modalEl.remove();
  if (editId && typeof window._hideLoading === 'function') window._hideLoading();

  // Re-render header on every navigation so button labels/padding reflect actual
  // viewport (the CSS media query handles layout, but the DOM must exist in-situ).
  if (typeof window._renderCreateTournamentHeader === 'function') window._renderCreateTournamentHeader();

  // v4.4.17: monta o configurador format2 no ÚNICO ponto de render — garante que
  // TODO torneio (criar OU editar, navegação OU refresh) mostra o mesmo configurador
  // e nunca o construtor de fases antigo (que fica só escondido). Idempotente por editId.
  if (typeof window._f2MountInEditForm === 'function') { try { window._f2MountInEditForm(); } catch (e) {} }
  // Os controles de pontuação entram no snapshot inicial usado pelo botão Voltar.
  if (typeof window._gsmInitPresets === 'function') window._gsmInitPresets();
  else if (typeof window._updateGSMSummaryFromHidden === 'function') window._updateGSMSummaryFromHidden();
  const formSnapshot = document.getElementById('form-create-tournament');
  if (formSnapshot && formSnapshot._backBaseline === undefined) {
    formSnapshot._backBaseline = window._tournamentEditorSnapshot?.();
    formSnapshot._backName = document.getElementById('tourn-name')?.value;
  }
  if (editId && window._legacyFormatLinkTarget === String(editId)) {
    window._legacyFormatLinkTarget = null;
    setTimeout(function () {
      if (window.location.hash !== '#novo-torneio/' + editId) return;
      var formatMount = document.getElementById('f2-config-mount');
      if (formatMount && typeof formatMount.scrollIntoView === 'function') formatMount.scrollIntoView({ block: 'start' });
    }, 80);
  }

  // Re-rodar setup async que depende de DOM visível (places, venue map, GSM)
  setTimeout(function () {
    if (typeof window._f2MountInEditForm === 'function') { try { window._f2MountInEditForm(); } catch (e) {} }
    if (typeof window._renderTemplateShortcuts === 'function') window._renderTemplateShortcuts();
    if (typeof window._initPlacesAutocomplete === 'function') window._initPlacesAutocomplete();
    if (typeof window._autoShowVenueMap === 'function') window._autoShowVenueMap();
    if (typeof window._hydrateVenuePrefChips === 'function') window._hydrateVenuePrefChips();
    // Estimativa de tempo da fase: render inicial no open (create e edit). O wiring
    // de mudança (formato/sorteio/categoria/tempos) cobre depois; aqui é o 1º paint.
    if (typeof window._renderPhaseEstimate === 'function') { try { window._renderPhaseEstimate(); } catch (e) {} }
  }, 50);
  // v2.1.50: o perfil (preferredLocations) pode chegar async depois do render —
  // re-hidrata os chips de locais preferidos quando ele tiver carregado.
  // v2.1.59: e corrige no banco os preferidos sem placeId (match por nome com
  // os locais cadastrados na plataforma).
  setTimeout(function () {
    if (typeof window._hydrateVenuePrefChips === 'function') window._hydrateVenuePrefChips();
    if (typeof window._backfillPreferredVenueIds === 'function') { try { window._backfillPreferredVenueIds(); } catch (e) {} }
  }, 900);

  if (typeof window._reflowChrome === 'function') window._reflowChrome();
};

// Expor setupCreateTournamentModal pra que renderCreateTournamentPage possa
// rebuildar quando o user navega pra fora e volta (router clear destrói o
// .modal que estava no view-container).
window.setupCreateTournamentModal = setupCreateTournamentModal;

// ─── Render the sticky back-header for the create/edit tournament modal ──
// Uses the centralized window._renderBackHeader helper with action buttons
// (Carregar Template, Salvar Template, Descartar, Salvar) wired into the
// rightHtml slot. The Voltar button's onClickOverride closes the modal —
// equivalent to Descartar. This keeps ONE single back-header in the whole
// app (avoids the "2 Voltar" duplicate users reported).
window._renderCreateTournamentHeader = function() {
  var host = document.getElementById('create-tournament-header-host');
  if (!host || typeof window._renderBackHeader !== 'function') return;
  var _t = window._t || function(k) { return k; };

  var creatingTemplate = !!window._quickCreateEditorSource?.creatingTemplate;
  var editId = document.getElementById('edit-tournament-id')?.value;
  var saveLabel = creatingTemplate ? _t('quickCreate.saveTemplate') : editId ? _t('btn.save') : _t('quickCreate.createAction');
  var templateActions = creatingTemplate ? '' :
    '<details class="create-template-menu">' +
    '<summary class="btn btn-outline btn-sm">' + _t('quickCreate.templates') + '</summary>' +
    '<div class="create-template-menu-actions">' +
    '<button class="btn btn-secondary btn-sm" id="btn-load-template-create" type="button" ' +
    'onclick="this.closest(\'details\').open=false; window._showTemplatePickerInCreate()">' + _t('create.loadTemplate') + '</button>' +
    '<button class="btn btn-secondary btn-sm" id="btn-save-template-create" type="button" ' +
    'onclick="this.closest(\'details\').open=false; window._saveCurrentFormAsTemplate(this)">' + _t('create.saveTemplate') + '</button>' +
    '</div></details>';
  var actionsHtml = '<div class="create-hdr-actions">' + templateActions +
    '<button class="btn btn-primary btn-sm" id="btn-save-tournament" type="button">' + saveLabel + '</button></div>';

  host.innerHTML = window._renderBackHeader({
    href: '#dashboard',
    label: _t('btn.back') || 'Voltar',
    onClickOverride: function () {
      const form = document.getElementById('form-create-tournament');
      if (window.ScoreplaceFormOverview?.back?.(form)) return;
      const changed = form?._backBaseline != null && (
        form._backBaseline !== window._tournamentEditorSnapshot?.() ||
        form._backName !== document.getElementById('tourn-name')?.value);
      if (changed && typeof showConfirmDialog === 'function') {
        showConfirmDialog(_t('quickCreate.discardTitle'), _t('quickCreate.discardMessage'),
          window._discardCreateTournament, null, { confirmText: _t('btn.discard'), cancelText: _t('btn.cancel') });
      } else {
        window._discardCreateTournament();
      }
    },
    middleHtml: '<h1 class="qc-title">' + (creatingTemplate ? _t('quickCreate.createTemplate') : editId ? _t('create.editTournament') : _t('quickCreate.newFormTitle')) + '</h1>',
    rightHtml: actionsHtml
  });

  // v1.4.20-beta: innerHTML destroys the old btn-save-tournament and its listener.
  // Re-attach the save handler to the freshly created button every time.
  var _saveBtn = host.querySelector('#btn-save-tournament');
  if (_saveBtn) {
    if (creatingTemplate) _saveBtn.addEventListener('click', () => window._saveCurrentFormAsTemplate(_saveBtn));
    else if (typeof window._saveTournamentClickHandler === 'function') {
      _saveBtn.addEventListener('click', window._saveTournamentClickHandler);
    }
  }

  // Override header padding via JS (bypasses CSS specificity entirely — guaranteed to apply)
  var hdr = host.querySelector('.sticky-back-header');
  if (hdr) {
    hdr.style.setProperty('padding-left',  '12px', 'important');
    hdr.style.setProperty('padding-right', '12px', 'important');
    hdr.style.setProperty('padding-top',   '6px',  'important');
    hdr.style.setProperty('padding-bottom','6px',  'important');
  }

  // Responsive overrides via CSS media query — CSS always reflects actual viewport,
  // JS innerWidth at call time would be wrong when header is built at startup on desktop.
  // Always remove + recreate so the fix is never stuck behind a cached old version.
  var existingSt = document.getElementById('create-tournament-header-style');
  if (existingSt) existingSt.remove();
  var st = document.createElement('style');
  st.id = 'create-tournament-header-style';
  st.textContent =
    // Modal-context: keep header sticky when opened as overlay
    '#modal-create-tournament .sticky-back-header{position:sticky;top:0;' +
      'background:var(--bg-card);padding:0.5rem 0.75rem;' +
      'border-bottom:1px solid var(--border-color);z-index:10;}' +
    // Fix: responsive.css has .view-container .btn-primary{width:100%} at ≤767px.
    // Override for header buttons — they must size to content, never fill-width.
    '#create-tournament-header-host .btn-primary,' +
    '#create-tournament-header-host .btn-secondary{width:auto!important;}' +
    // Mobile: hide "Voltar" label + template labels, shrink paddings, tighten gap
    '@media (max-width:600px){' +
      '#create-tournament-header-host [data-back-nav]{padding-left:8px!important;padding-right:8px!important;}' +
      '#create-tournament-header-host .back-btn-label{display:none!important;}' +
      '#create-tournament-header-host .tpl-label{display:none!important;}' +
      '#create-tournament-header-host .create-hdr-actions{gap:4px!important;}' +
      '#create-tournament-header-host .btn-tool-amber,' +
      '#create-tournament-header-host .btn-tool-indigo{padding:4px 7px!important;font-size:0.72rem!important;}' +
      '#create-tournament-header-host #btn-discard-tournament,' +
      '#create-tournament-header-host #btn-save-tournament{padding:4px 8px!important;font-size:0.75rem!important;}' +
    '}';
  document.head.appendChild(st);
};

// ─── Hide/restore underlying sticky-back-headers when the modal is open ───
// The app keeps the view's Voltar at z-index 1001 (ABOVE modal at 1000) so
// Voltar is always clickable. But when a modal provides its own back header
// we must hide the underlying one to avoid a duplicate Voltar on-screen.
(function() {
  var KEY = '_ctSuspendedBackHeaders';
  function suspend() {
    var modal = document.getElementById('modal-create-tournament');
    if (!modal) return;
    var suspended = [];
    document.querySelectorAll('.sticky-back-header').forEach(function(h) {
      if (modal.contains(h)) return; // skip the modal's own back header
      suspended.push({ el: h, prev: h.style.display });
      h.style.display = 'none';
    });
    window[KEY] = suspended;
  }
  function restore() {
    var suspended = window[KEY] || [];
    suspended.forEach(function(s) { s.el.style.display = s.prev || ''; });
    window[KEY] = null;
  }
  var _oOpen = window.openModal;
  window.openModal = function(id) {
    if (typeof _oOpen === 'function') _oOpen(id);
    if (id === 'modal-create-tournament') suspend();
  };
  var _oClose = window.closeModal;
  window.closeModal = function(id) {
    if (id === 'modal-create-tournament') {
      window._logoRemovalRequested = false;
      restore();
    }
    if (typeof _oClose === 'function') _oClose(id);
  };
})();

// ─── Save current form as template ────────────────────────────────────────
// Reads the current create-tournament form values and saves them as a
// reusable template via window._saveTemplate.
window._saveCurrentFormAsTemplate = function(saveButton) {
  var _t = window._t || function(k) { return k; };
  if (!window.AppStore || !window.AppStore.currentUser || !window.AppStore.currentUser.uid) {
    if (typeof showNotification === 'function') showNotification(_t('template.loginRequired') || 'Faça login para salvar templates', '', 'warning');
    return;
  }
  var get = function(id) { var el = document.getElementById(id); return el ? el.value : ''; };
  var getChecked = function(id) { var el = document.getElementById(id); return el ? !!el.checked : false; };
  var name = (get('tourn-name') || '').trim();
  var defaultName = name || _t('create.newTournament') || 'Novo Torneio';
  var sportRaw = get('select-sport') || '';
  var sportClean = sportRaw.replace(/^[^\w\u00C0-\u024F]+/u, '').trim();
  var formatValue = get('select-formato');
  var fmt2 = null;
  try { fmt2 = window._f2TemplateCopy((typeof window._f2GetConfig === 'function') ? window._f2GetConfig() : null); } catch (e) {}
  if (!fmt2) {
    if (typeof showNotification === 'function') showNotification('Formato indisponível', 'Recarregue a ficha antes de salvar o template.', 'error');
    return;
  }
  var drawModeValue = get('draw-mode');
  var formatMap = { liga:'Liga', elim_simples:'Eliminatórias Simples', elim_dupla:'Dupla Eliminatória', grupos_mata:'Fase de Grupos + Eliminatórias' };
  var format;
  // Rei/Rainha é MODO do Pontos Corridos (campanha kill-monarch-format) → template
  // grava Liga + drawMode='rei_rainha' (mesma regra do save do torneio).
  if (drawModeValue === 'rei_rainha' && formatValue !== 'liga') format = 'Liga';
  else format = formatMap[formatValue] || 'Eliminatórias Simples';
  var genderCats = (get('tourn-gender-categories') || '').split(',').map(function(s){return s.trim();}).filter(Boolean);
  var skillCats = (get('tourn-skill-categories') || '').split(',').map(function(s){return s.trim();}).filter(Boolean);
  // v2.1.80: categorias personalizadas — "skill-like".
  var customCats = (get('tourn-custom-categories') || '').split(',').map(function(s){return s.trim();}).filter(Boolean);
  var skillLike = skillCats.concat(customCats);
  var combinedCats = [];
  if (genderCats.length && skillLike.length) {
    genderCats.forEach(function(g) { skillLike.forEach(function(s) { combinedCats.push(g + ' ' + s); }); });
  } else if (genderCats.length) combinedCats = genderCats.slice();
  else if (skillLike.length) combinedCats = skillLike.slice();
  var scoring = window._gsmReadHidden();
  // v2.1.32: o template grava ABSOLUTAMENTE TODAS as configs (menos dados de
  // instância: nome do torneio, datas, organizador, inscritos, logo gerada).
  var tvResultsForTemplate;
  try {
    tvResultsForTemplate = typeof window._tvEditorReadEffectiveResultVisibility === 'function'
      ? window._tvEditorReadEffectiveResultVisibility()
      : (typeof window._tvEditorReadResultVisibility === 'function' && window._tvEditorReadResultVisibility()) || window.ScoreplaceTvResultVisibility.empty();
  } catch (error) {
    if (typeof showNotification === 'function') showNotification('Modelo de torneio', 'Revise a seleção de resultados da TV antes de salvar o modelo.', 'error');
    return;
  }
  var ageCats = (get('tourn-age-categories') || '').split(',').map(function(s){return s.trim();}).filter(Boolean);
  var categorySnapshot = (window._getCreateFormCategoryData && window._getCreateFormCategoryData()) || {};
  if (typeof showInputDialog !== 'function') return;
  showInputDialog(_t('template.namePrompt') || 'Nome do template', defaultName, function(templateName) {
    if (!templateName || !templateName.trim()) return;
    var tname = templateName.trim();
    var template = {
      name: tname,
      sport: sportClean,
      format: format,
      drawMode: drawModeValue || 'sorteio',
      isPublic: get('tourn-public') === 'true',
      membersOnly: get('tourn-visibility') === 'members',
      organizerOnly: get('tourn-visibility') === 'organizers',
      ...((function () {
        var layout = typeof window._tvEditorReadLayout === 'function' ? window._tvEditorReadLayout() : null;
        var screens = typeof window._tvEditorReadScreens === 'function' ? window._tvEditorReadScreens() : null;
        return layout ? {tvLayout:layout, tvScreens:screens} : {};
      })()),
      tvResultVisibility: tvResultsForTemplate,
      scoring: scoring,
      genderCategories: genderCats,
      skillCategories: skillCats,
      ageCategories: ageCats,
      customCategories: customCats,
      combinedCategories: categorySnapshot.combinedCategories || combinedCats,
      excludedCategories: categorySnapshot.excludedCategories || [],
      enrollmentMode: get('select-inscricao') || 'individual',
      mixedPairingSeparated: get('mixed-pairing-separated') === 'true',
      teamSize: parseInt(get('tourn-team-size')) || 1,
      gameTypes: get('tourn-game-types') || 'duplas',
      maxParticipants: parseInt(get('tourn-max-participants')) || '',
      waitlistCapacity: getChecked('waitlist-enabled') ? (parseInt(get('waitlist-capacity')) || 0) : 0,
      waitlistCallPolicy: getChecked('waitlist-enabled') ? 'enrollment_order' : null,
      maxParticipantsPerCategory: parseInt(get('tourn-max-per-category')) || '',
      maxParticipantsByCategory: (function() { try { return getChecked('tourn-custom-category-capacity') ? JSON.parse(get('tourn-max-by-category') || '{}') : {}; } catch (e) { return {}; } })(),
      customCategoryCapacity: getChecked('tourn-custom-category-capacity'),
      autoCloseOnFull: getChecked('tourn-auto-close'),
      enrollmentLimitMode: get('enrollment-limit-mode') || 'cap',
      targetSlots: parseInt(get('tourn-target-slots')) || '',
      callPolicy: get('call-policy') || 'present',
      resultEntry: get('select-result-entry') || 'organizer',
      woScope: 'individual',
      lateEnrollment: get('late-enrollment') || 'closed',
      newMatchups: get('late-enrollment') !== 'closed' && get('new-matchups') === 'true',
      roundBoundsEditorEnabled: !(window._estimatedGameHoursState && window._estimatedGameHoursState.mode === 'organizer')
        && getChecked('round-bounds-enabled'),
      courtCount: parseInt(get('tourn-court-count')) || '',
      courtNames: (get('tourn-court-names') || '').trim(),
      callTime: parseInt(get('tourn-call-time')) || 0,
      warmupTime: parseInt(get('tourn-warmup-time')) || 0,
      setupScope: getChecked('setup-first-round-only') ? 'first_round' : 'every_game',
      gameDuration: parseInt(get('tourn-game-duration')) || '',
      venue: (get('tourn-venue') || '').trim(),
      venueAccess: get('tourn-venue-access') || '',
      // L6.R2.1: template NOVO já nasce com o contrato de tipo (number|null); o legado
      // continua sendo LIDO como está e é a fronteira do save que o normaliza.
      // L6.R2.1: number|null já no template NOVO (o legado segue legível — quem normaliza
      // de verdade é a fronteira do save do torneio).
      venueLat: (window._venueGeo ? window._venueGeo.latitude(get('tourn-venue-lat')) : (get('tourn-venue-lat') || null)),
      venueLon: (window._venueGeo ? window._venueGeo.longitude(get('tourn-venue-lon')) : (get('tourn-venue-lon') || null)),
      venueAddress: get('tourn-venue-address') || '',
      venuePlaceId: get('tourn-venue-place-id') || '',
      venueCity: get('tourn-venue-city') || '',
      venueState: get('tourn-venue-state') || '',
      venueCountry: get('tourn-venue-country') || '',
      venuePhotoUrl: '',
      coverPhotoData: (document.getElementById('tourn-cover-data') || {}).value || '',
      coverMode: (get('tourn-cover-mode') === 'photo' && get('tourn-cover-data')) ? 'photo' : 'color',
      coverColor: get('tourn-cover-color') || '#1f2937',
      titleColor: /^#[0-9a-f]{6}$/i.test(get('tourn-title-color')) ? get('tourn-title-color') : '#ffffff',
      dateCardColors: window._readTournamentDateColors(),
      coverGradientColor: get('tourn-cover-gradient-color') || '#0f172a',
      coverGradientEnabled: getChecked('tourn-cover-gradient-enabled'),
      coverGradientAngle: Number.isFinite(Number(get('tourn-cover-gradient-angle'))) ? Math.max(0, Math.min(360, Number(get('tourn-cover-gradient-angle')))) : 135,
      coverGradientBalance: Math.max(10, Math.min(90, Number(get('tourn-cover-gradient-balance')) || 50)),
      coverGradientBlend: typeof window._coverBlendValue === 'function' ? window._coverBlendValue() : null,
      logoData: get('tourn-logo-data') || '',
      logoLocked: get('tourn-logo-locked') === '1',
      logoShape: get('tourn-logo-shape') === 'circle' ? 'circle' : 'square',
      logoRadius: (function(){ var r = parseInt(get('tourn-logo-radius'), 10); return isNaN(r) ? 14 : r; })(),
      logoAspect: (typeof window._currentLogoAspect === 'function') ? window._currentLogoAspect() : 1,
      ligaRoundFormat: get('liga-round-format') || '',
      ligaSeasonMonths: get('liga-season-months') || '',
      drawIntervalDays: get('liga-draw-interval') || get('suico-draw-interval') || '',
      drawManual: getChecked('liga-draw-manual') || getChecked('suico-draw-manual'),
      // v4.4.x (Camada 2): CONFIG DE FORMATO COMPLETA = a config do configurador único
      // (format2). É a MESMA fonte que o save lê pra montar t.phases → guardar a config crua
      // round-trips 100%. Fase 1 (nome) + toggles top-level completam.
      fmt2: fmt2,
      phase1Name: (function () { var el = document.getElementById('phase1-name'); return el ? el.value.trim() : ''; })(),
      allowSelfDeactivation: (function () { var el = window._allowSelfDeactEl(); return el ? !!el.checked : true; })(),
      gruposCount: parseInt(get('grupos-count')) || 4,
      gruposClassified: parseInt(get('grupos-classified')) || 2,
      gruposEqualOnly: getChecked('grupos-equal-only'),
      gruposSeedVip: getChecked('grupos-seed-vip'),
      gruposSeedCategory: getChecked('grupos-seed-category'),
      reiRainhaGroupsBy: get('reirainha-groups-by') || ''
    };
    if (typeof window._saveTemplate !== 'function') return;
    var _doSave = function() {
      if (saveButton && typeof window._spinButton === 'function') window._spinButton(saveButton, 'Salvando…');
      else if (saveButton) saveButton.disabled = true;
      window._saveTemplate(template).then(function(result) {
        if (result === 'ok' || result === 'local') {
          if (typeof showNotification === 'function') showNotification(_t(result === 'local' ? 'quickCreate.localTemplates' : 'template.saved') || 'Template salvo', template.name, 'success');
          if (window._quickCreateEditorSource?.creatingTemplate && window.location.hash === '#novo-torneio') {
            window.location.hash = '#templates-torneio';
          } else if (typeof window._renderTemplateShortcuts === 'function') window._renderTemplateShortcuts();
        } else if (result === 'limit') {
          if (typeof showNotification === 'function') showNotification(_t('template.limitFree') || 'Limite de templates atingido', '', 'warning');
        } else {
          if (typeof showNotification === 'function') showNotification(_t('template.saveError') || 'Erro ao salvar', '', 'error');
        }
      }).catch(function() {
        if (typeof showNotification === 'function') showNotification(_t('template.saveError') || 'Erro ao salvar', '', 'error');
      }).finally(function() {
        if (saveButton && typeof window._spinButtonDone === 'function') window._spinButtonDone(saveButton);
        else if (saveButton) saveButton.disabled = false;
      });
    };
    // v2.1.33: nome duplicado → confirma substituir (atualiza por cima) ou cancela.
    var _existing = (typeof window._getTemplates === 'function' ? window._getTemplates() : []).find(function(x) {
      return x && (x.sport || 'Beach Tennis') === sportClean && (x.name || '').trim().toLowerCase() === tname.toLowerCase();
    });
    if (_existing) {
      var _overwrite = function() {
        // remove o antigo e grava o novo no lugar
        if (typeof window._deleteTemplate === 'function' && _existing._id) {
          var _p = window._deleteTemplate(_existing._id);
          if (_p && typeof _p.then === 'function') _p.then(deleted => {
            if (deleted) _doSave();
            else showNotification(_t('quickCreate.templateSyncError'), '', 'error');
          });
          else _doSave();
        } else { _doSave(); }
      };
      if (typeof showConfirmDialog === 'function') {
        showConfirmDialog(
          'Atualizar template?',
          'Já existe um template chamado "' + window._safeHtml(tname) + '". Deseja substituí-lo pelas configurações atuais?',
          _overwrite,
          { confirmText: 'Atualizar', cancelText: 'Cancelar', type: 'warning' }
        );
      } else if (window.confirm('Já existe um template "' + tname + '". Substituir?')) {
        _overwrite();
      }
      return;
    }
    _doSave();
  });
};

// ─── Template picker inside create-tournament modal ───────────────────────
// Show/hide the "Template" button based on template availability
window._refreshTemplateBtn = function() {
  if (typeof window._renderTemplateShortcuts === 'function') window._renderTemplateShortcuts();
};

window._renderTemplateShortcuts = function() {
  var host = document.getElementById('tournament-template-shortcuts');
  if (!host) return;
  if (window._templateCacheUid !== window.AppStore?.currentUser?.uid && typeof window._loadTemplates === 'function') {
    host.style.display = 'none';
    const uid = window.AppStore?.currentUser?.uid;
    if (!uid) return;
    window._loadTemplates().then(function() {
      if (window.AppStore?.currentUser?.uid === uid && window._templateCacheUid === uid) window._renderTemplateShortcuts();
    });
    return;
  }
  var sport = window._currentSportName?.() || 'Beach Tennis';
  var builtins = document.getElementById('edit-tournament-id')?.value ? '' : '<span style="flex-basis:100%;font-size:.78rem;font-weight:700;color:var(--text-bright);">' + window._t('create.templateQuickHeading') + '</span>' +
    '<button type="button" class="btn btn-sm" onclick="window._applySuper8Template(\'super8_individual\')">' + window._t('create.templateSuper8Individual') + '</button>' +
    '<button type="button" class="btn btn-sm" onclick="window._applySuper8Template(\'super8_doubles\')">' + window._t('create.templateSuper8Doubles') + '</button>';
  host.style.display = builtins && (window.FORMAT2?.defaultConfig(sport).disputa === 'dupla') ? 'flex' : 'none';
  host.innerHTML = builtins;
};

// Os modelos pagos ficam fora da interface até o fluxo de cobrança estar habilitado.
window._clearCreateTemplateSelection = function(form) {
  if (form && typeof form.removeAttribute === 'function') form.removeAttribute('data-template-id');
};

window._builtinTournamentPreset = function(id, sport) {
  if (!window.FORMAT2 || typeof window.FORMAT2.defaultConfig !== 'function') return null;
  if (['super8_individual','super8_doubles','elimination','elimination_32','ranking','rei_rainha'].indexOf(id) < 0) return null;
  sport = sport || 'Beach Tennis';
  var cfg = window.FORMAT2.defaultConfig(sport);
  var options = arguments[2] || {};
  var elimination = id === 'elimination' || id === 'elimination_32';
  var ranking = id === 'ranking', super8 = id === 'super8_individual' || id === 'super8_doubles';
  if (!ranking && !elimination) cfg.disputa = 'dupla';
  var opening = elimination && cfg.disputa === 'dupla' && (options.opening ?? id === 'elimination_32');
  var groupSize = options.groupSize ?? 4;
  var cut = options.cut ?? 2;
  cfg.parceria = ranking ? cfg.parceria : super8 && id === 'super8_individual' ? 'super_eight' : elimination || id === 'super8_doubles' ? 'fixa' : 'rei_rainha';
  if (id === 'super8_individual') cfg.superEightDrawMode = 'single';
  cfg.formacaoDupla = elimination || id === 'super8_doubles' ? 'manual' : 'sorteio';
  cfg.grupos = 1;
  if (super8) cfg.rodadas = Object.assign({}, cfg.rodadas, { modo:'fixo', turnos:'ida', n:7 });
  cfg.classifAtiva = !elimination;
  cfg.eliminatoria = Object.assign({}, cfg.eliminatoria, { ativa:elimination, dupla:false });
  if (super8) cfg.rotationAllowRepeatPartners = false;
  if (opening) {
    Object.assign(cfg.eliminatoria, { openReiRainha: true, openingGroupSource: 'draw', reiRainhaCut: cut === 4 ? 4 : 2 });
    if (groupSize !== 4 || (cut !== 2 && cut !== 4)) {
      Object.assign(cfg.eliminatoria, {
        formationCategoryRules: [{ category: '', groupFormation: { mode: 'size', value: groupSize },
          rounds: 3, allowRepeatPartners: false, destination: 'elimination' }],
        formationQualificationCategoryRules: [{ category: '', perGroup: cut }],
        formationSliderMode: 'common'
      });
    }
  }
  var count = options.count ?? (ranking ? null : id === 'elimination_32' ? 32 : elimination || id === 'super8_doubles' ? 16 : 8);
  return { name:ranking ? 'Ranking' : elimination ? (id === 'elimination_32' ? 'Eliminatória 32' : 'Eliminatória 16') : id === 'rei_rainha' ? 'Rei/Rainha' : id === 'super8_doubles' ? 'Super 8 Duplas' : 'Super 8',
    sport:sport, format:elimination ? 'elim_simples' : 'Liga', drawMode:id === 'rei_rainha' || (opening && groupSize === 4) ? 'rei_rainha' : 'sorteio', fmt2:cfg,
    maxParticipants:count, maxParticipantsPerCategory:'', combinedCategories:[], customCategories:[],
    visibility:'invite', isPublic:false, creationTemplateId:id, membersOnly:false, organizerOnly:false,
    enrollmentMode:(elimination && !opening && cfg.disputa === 'dupla') || id === 'super8_doubles' ? 'teams' : 'individual' };
};

window._applySuper8Template = function(id) {
  if (id !== 'super8_individual' && id !== 'super8_doubles') return;
  var sport = (typeof window._currentSportName === 'function' && window._currentSportName()) || 'Beach Tennis';
  var template = window._builtinTournamentPreset(id, sport);
  if (template) window._applyBuiltInTemplateInCreate(template);
};

window._applyBuiltInTemplateInCreate = function(template) {
  if (document.getElementById('edit-tournament-id')?.value) return;
  var form = document.getElementById('form-create-tournament');
  var nameField = form && form.querySelector('#tourn-name');
  var typedName = nameField ? nameField.value : '';
  if (form) form.reset();
  if (form && ['super8_individual', 'super8_doubles'].includes(template.creationTemplateId)) {
    form.setAttribute('data-template-id', template.creationTemplateId);
  } else if (form) {
    form.removeAttribute('data-template-id');
  }
  if (typeof window._prefillFromTemplate === 'function') window._prefillFromTemplate(template);
  if (nameField) nameField.value = typedName || template.name;
  var cap = document.getElementById('tourn-max-participants'); if (cap) cap.value = String(template.maxParticipants ?? '');
  var per = document.getElementById('tourn-max-per-category'); if (per) per.value = template.maxParticipantsPerCategory ? String(template.maxParticipantsPerCategory) : '';
  if (typeof window._syncCategoryCapacity === 'function') window._syncCategoryCapacity({userChanged:true});
  if (typeof window._setVisibility === 'function') window._setVisibility('invite');
  if (typeof window._refreshCoverPreview === 'function') window._refreshCoverPreview();
};

window._showTemplatePickerInCreate = function() {
  // If cache not loaded yet, load from Firestore first
  if (window._templateCacheUid !== window.AppStore?.currentUser?.uid && typeof window._loadTemplates === 'function') {
    const uid = window.AppStore?.currentUser?.uid;
    if (!uid) return;
    window._loadTemplates().then(function() {
      if (window.AppStore?.currentUser?.uid === uid && window._templateCacheUid === uid) window._showTemplatePickerInCreate();
    });
    return;
  }
  var templates = typeof window._getTemplates === 'function' ? window._getTemplates() : [];

  const sport = window._currentSportName?.() || 'Beach Tennis';
  const matchesSport = template => (template.sport || 'Beach Tennis') === sport;
  if (!templates.some(matchesSport)) {
    var emptyHtml = '<div style="padding:1.5rem;text-align:center;">' +
      '<p style="font-size:1.2rem;margin-bottom:8px;">📁</p>' +
      '<p style="color:var(--text-muted);font-size:0.9rem;margin-bottom:12px;">Nenhum template salvo.</p>' +
      '<p style="color:var(--text-muted);font-size:0.8rem;">Para salvar um template, abra um torneio existente e clique em <b>"💾 Salvar como Template"</b> nas Ferramentas do Organizador.</p>' +
    '</div>';
    if (typeof showAlertDialog === 'function') showAlertDialog('💾 Templates', emptyHtml);
    return;
  }

  var html = '<div style="max-height:300px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:1rem;">';
  html += '<h3 style="margin:0 0 8px;font-size:1rem;color:var(--text-bright);">Carregar Template</h3>';
  templates.forEach(function(tpl, i) {
    if (!matchesSport(tpl)) return;
    var sportIcon = tpl.sport ? tpl.sport.split(' ')[0] : '🏆';
    // v3.0.54: subtítulo reflete MULTIFASE. Antes mostrava só o formato da Fase 1
    // (ex.: "Liga") mesmo num torneio multifase. Agora, se há fases extras, lista
    // TODAS as fases pelo nome de exibição (Liga→Pontos Corridos etc.).
    // Template legado pode trazer `suico`; exibimos o conceito atual, sem
    // ressuscitar uma opção de formato que o novo configurador não oferece.
    var _fmtCodeMap = { liga:'Liga', suico:'Classificatória por rodadas', elim_simples:'Eliminatórias Simples', elim_dupla:'Dupla Eliminatória', grupos_mata:'Fase de Grupos + Eliminatórias' };
    var _disp = function(canon){ return (typeof window._formatDisplayName === 'function') ? (window._formatDisplayName(canon) || canon || '') : (canon || ''); };
    var _fmtLabel;
    if (Array.isArray(tpl.extraPhases) && tpl.extraPhases.length > 0) {
      var _phaseParts = [_disp(tpl.format || '')];
      tpl.extraPhases.forEach(function(ph){ _phaseParts.push(_disp(_fmtCodeMap[ph && ph.format] || (ph && ph.format) || '')); });
      _fmtLabel = '🧩 Multifase · ' + _phaseParts.filter(Boolean).join(' → ');
    } else {
      _fmtLabel = _disp(tpl.format || '');
    }
    html += '<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--sp-g-255-255-255-004,rgba(255,255,255,0.04));border:1px solid var(--border-color);border-radius:12px;cursor:pointer;transition:background 0.15s;" ' +
      'onmouseenter="this.style.background=\'rgba(99,102,241,0.15)\'" onmouseleave="this.style.background=\'rgba(255,255,255,0.04)\'" ' +
      'onclick="window._applyTemplateInCreate(' + i + ')">' +
      '<span style="font-size:1.4rem;">' + sportIcon + '</span>' +
      '<div style="flex:1;min-width:0;">' +
        '<div style="font-weight:700;font-size:0.9rem;color:var(--text-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + window._safeHtml(tpl.name) + '</div>' +
        '<div style="font-size:0.75rem;color:var(--text-muted);">' + window._safeHtml(_fmtLabel) +
          (tpl.venue ? ' · ' + window._safeHtml(tpl.venue) : '') + '</div>' +
      '</div>' +
      '<button type="button" class="cancel-x-btn" onclick="event.stopPropagation();window._deleteTemplateInCreate(\'' + window._safeHtml(tpl._id || String(i)) + '\')" title="Apagar" style="--cx-size:20px;">✕</button>' +
    '</div>';
  });
  html += '</div>';
  if (typeof showAlertDialog === 'function') showAlertDialog('💾 Templates', html);
};

window._applyTemplateInCreate = function(index) {
  var tpl = typeof window._applyTemplate === 'function' ? window._applyTemplate(index) : null;
  if (!tpl) return;
  // Close the alert dialog
  var overlay = document.querySelector('.alert-dialog-overlay');
  if (overlay) overlay.remove();
  var form = document.getElementById('form-create-tournament');
  var nameField = form && form.querySelector('#tourn-name');
  var typedName = nameField ? nameField.value : '';
  if (tpl.fmt2 && document.getElementById('f2-config-mount') && typeof window._f2StashExtSections !== 'function') {
    if (typeof showAlertDialog === 'function') showAlertDialog('Modelo de torneio', 'Reabra o formulário para carregar o configurador antes de aplicar o modelo.');
    return;
  }
  try { window.ScoreplaceTvResultVisibility.normalize(tpl.tvResultVisibility === undefined ? window.ScoreplaceTvResultVisibility.empty() : tpl.tvResultVisibility); }
  catch (error) {
    if (typeof showAlertDialog === 'function') showAlertDialog('Modelo de torneio', 'A seleção de resultados da TV é inválida. Revise o modelo antes de aplicar.');
    return;
  }
  if (form) form.reset();
  window._clearCreateTemplateSelection(form);
  if (nameField) nameField.value = typedName;
  try {
    if (typeof window._prefillFromTemplate === 'function') window._prefillFromTemplate(tpl);
  } finally {
    if (nameField) nameField.value = typedName;
    if (typeof window._refreshCoverPreview === 'function') window._refreshCoverPreview();
  }
  if (typeof showNotification === 'function') showNotification(window._t('create.templateApplied'), window._safeHtml(tpl.name), 'success');
  setTimeout(function() {
    if (typeof window._updateGSMSummaryFromHidden === 'function') window._updateGSMSummaryFromHidden();
  }, 100);
};

window._deleteTemplateInCreate = async function(templateId) {
  if (!await window._deleteTemplate?.(templateId)) {
    if (typeof showNotification === 'function') showNotification(window._t('quickCreate.templateSyncError'), '', 'error');
    return;
  }
  if (typeof showNotification === 'function') showNotification(window._t('create.templateDeleted'), '', 'info');
  // Refresh picker
  var overlay = document.querySelector('.alert-dialog-overlay');
  if (overlay) overlay.remove();
  window._showTemplatePickerInCreate();
  window._refreshTemplateBtn();
};

// v0.17.41: explicação detalhada dos critérios de desempate em layout rico
// — overlay próprio (não usa showAlertDialog estreito) com cabeçalho padrão
// (título + X), 5 seções em cards distribuídos verticalmente, max-width
// 640px. Pedido do usuário: "melhore a apresentação dos tooltip (distribua
// melhor na pagina e mantenha os cabecalhos padrao)".
window._showTiebreakInfo = function(criterion) {
  // Conteúdo estruturado em 5 seções: cada seção tem icon, title, body.
  const sections = (function() {
    if (criterion === 'buchholz') {
      return {
        icon: '📚',
        title: 'Força dos Adversários',
        subtitle: 'Buchholz',
        accent: '#3b82f6', // blue
        accentRgb: '59,130,246',
        sections: [
          {
            icon: '📖',
            title: 'O que é',
            body: 'Soma dos pontos de <b>TODOS</b> os adversários que você enfrentou no torneio.'
          },
          {
            icon: '🎯',
            title: 'Pra que serve',
            body: 'Recompensa quem teve adversários <b>fortes</b>. Se você empata em pontos com outro jogador mas seus adversários somaram mais pontos no torneio (ou seja, foram melhores), você fica à frente — porque seu caminho foi mais difícil.'
          },
          {
            icon: '🔢',
            title: 'Exemplo numérico',
            body: 'Você (8 pts) e João (8 pts) empataram.<br>Seus 5 adversários somaram <b>30 pts</b> no torneio.<br>Os adversários do João somaram <b>22 pts</b>.<br><br><b style="color:var(--sp-c-10b981,#10b981);">Buchholz seu = 30 → fica à frente.</b>'
          },
          {
            icon: '📜',
            title: 'De onde veio',
            body: 'Criado por <b>Bruno Buchholz</b> em <b>1932</b> pra torneios de xadrez no Sistema Suíço, onde jogadores não enfrentam todos os outros. Hoje é o critério <b>#1 da FIDE</b> pra desempate em Suíço.'
          },
          {
            icon: '🎲',
            title: 'Quando aplicar',
            body: 'Principalmente em <b>Sistema Suíço</b> (cada jogador enfrenta sub-conjuntos diferentes de adversários).<br><br>Em <b>Liga round-robin</b> todos enfrentam todos, então o Buchholz tende a ser parecido pra todos os empatados — menos discriminante.'
          }
        ]
      };
    } else if (criterion === 'sonneborn_berger') {
      return {
        icon: '🏅',
        title: 'Qualidade das Vitórias',
        subtitle: 'Sonneborn-Berger',
        accent: '#a855f7', // purple
        accentRgb: '168,85,247',
        sections: [
          {
            icon: '📖',
            title: 'O que é',
            body: 'Soma dos pontos dos adversários que você <b>venceu</b>, mais <b>metade</b> dos pontos dos adversários com quem você <b>empatou</b>.<br><br>Adversários que você <b>perdeu não contam</b>.'
          },
          {
            icon: '🎯',
            title: 'Pra que serve',
            body: 'Recompensa quem venceu adversários <b>fortes</b> — não só a quantidade de vitórias, mas a <b>qualidade</b> delas. Se você bateu jogadores que terminaram com alto pontos, vale mais que bater jogadores fracos.'
          },
          {
            icon: '🔢',
            title: 'Exemplo numérico',
            body: 'Você venceu 3 jogadores que somaram <b>20 pts</b> no torneio + empatou com 1 que fez <b>6 pts</b>.<br><b style="color:var(--sp-c-10b981,#10b981);">SB seu = 20 + (6 ÷ 2) = 23</b><br><br>João venceu 3 jogadores fracos que somaram <b>9 pts</b>.<br><b style="color:var(--sp-c-f87171,#f87171);">SB do João = 9</b><br><br>→ <b>Você fica à frente.</b>'
          },
          {
            icon: '📜',
            title: 'De onde veio',
            body: 'Criado por <b>William Sonneborn</b> e <b>Johann Berger</b> entre <b>1873-1886</b> pra torneios de xadrez round-robin. Originalmente chamado <i>"Neustadtl score"</i>.<br><br>É o critério <b>#2 da FIDE</b> pra desempate em Suíço e round-robin.'
          },
          {
            icon: '🎲',
            title: 'Quando aplicar',
            body: 'Útil quando <b>Buchholz</b> ainda empata (o que é raro).<br><br>Mais relevante em <b>torneios longos</b> onde a diferença entre vencer um adversário forte e vencer um fraco é significativa.'
          }
        ]
      };
    } else if (criterion === 'pontos_avancados') {
      return {
        icon: '💯',
        title: 'Pontos Avançados',
        subtitle: 'Sistema de pontuação por eventos',
        accent: '#fbbf24', // amber
        accentRgb: '251,191,36',
        sections: [
          {
            icon: '📖',
            title: 'O que é',
            body: 'Um sistema de pontuação por <b>eventos</b> que roda em paralelo ao placar. Em vez de só contar vitória/derrota, soma pontos por coisas que aconteceram em cada partida (participação, vitória, games ganhos/perdidos, etc.) com <b>valores que você configura</b>. O total vira o número usado pra desempatar.<br><br>Só funciona se você <b>ligar o "Sistema de Pontos Avançado"</b> logo acima, na criação do torneio.'
          },
          {
            icon: '🧮',
            title: 'Como é calculado',
            body: 'Pra cada jogador, somam-se os eventos de <b>todas as partidas</b> que ele jogou (ignora BYE e jogos sem resultado). Valores padrão (todos configuráveis):<br><br>• Participação: <b>+150</b> por jogo<br>• Vitória na partida: <b>+150</b><br>• Game ganho: <b>+50</b> cada<br>• Game perdido: <b>−20</b> cada<br>• Ponto de tie-break: <b>+2</b> cada<br><br><b>Requerem placar ao vivo</b> (ponto a ponto):<br>• Killing point: <b>+10</b> cada<br>• Ponto marcado: <b>+1</b> cada'
          },
          {
            icon: '🔢',
            title: 'Exemplo numérico',
            body: 'Beach Tennis, valores padrão. Você venceu por <b>6–4</b>:<br>Participação +150 · Vitória +150 · 6 games ×50 = +300 · 4 games ×(−20) = −80<br><br><b style="color:var(--sp-c-10b981,#10b981);">Total da partida = 520.</b><br>Somando todas as suas partidas, dá o número que aparece na coluna <b>💯 PA</b> da classificação (clicável pra ver o detalhamento).'
          },
          {
            icon: '🛡️',
            title: 'Piso de segurança',
            body: 'Nenhuma partida pode resultar em total <b>negativo</b>. Se os games perdidos (−20) superarem o que você ganhou num jogo, o resultado daquela partida trava em <b>0</b> — nunca puxa seu total geral pra baixo.'
          },
          {
            icon: '🎲',
            title: 'Quando aplicar',
            body: 'Ideal pra circuitos e rankings estilo Beach Tennis e tênis, onde se ganha pontos por participar e por desempenho. Disponível em <b>todos os formatos</b> (eliminatórias, grupos, Liga, Suíço e Rei/Rainha).<br><br>Como costuma ser bem granular, quando ativo normalmente vai pro <b>topo</b> da ordem de desempate.'
          }
        ]
      };
    }
    return null;
  })();

  if (!sections) return;

  // Remove overlay anterior se existir
  const prev = document.getElementById('tiebreak-info-overlay');
  if (prev) prev.remove();

  // Build sections HTML
  const sectionsHtml = sections.sections.map(s =>
    '<div style="background:var(--sp-g-255-255-255-004,rgba(255,255,255,0.04));border:1px solid var(--sp-b-255-255-255-008,rgba(255,255,255,0.08));border-radius:12px;padding:14px 16px;">' +
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">' +
        '<span style="font-size:1.1rem;">' + s.icon + '</span>' +
        '<h4 style="margin:0;font-size:0.85rem;font-weight:700;color:' + window._spCor(sections.accent, 'color') + ';text-transform:uppercase;letter-spacing:0.5px;">' + s.title + '</h4>' +
      '</div>' +
      '<div style="font-size:0.9rem;line-height:1.55;color:var(--text-main);">' + s.body + '</div>' +
    '</div>'
  ).join('');

  const overlay = document.createElement('div');
  overlay.id = 'tiebreak-info-overlay';
  overlay.style.cssText =
    'position:fixed;top:0;left:0;width:100%;height:100%;' +
    'background:rgba(0,0,0,0.78);backdrop-filter:blur(6px);' +
    'display:flex;align-items:flex-start;justify-content:center;' +
    'z-index:100020;padding:5vh 1rem;overflow-y:auto;';

  overlay.innerHTML =
    '<div style="background:var(--bg-card,#1c1c1e);border:1px solid var(--border-color,rgba(255,255,255,0.1));border-radius:18px;max-width:640px;width:100%;box-shadow:0 24px 80px rgba(0,0,0,0.6);overflow:hidden;">' +
      // Standard header: title left, X close right
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:1.25rem 1.5rem;border-bottom:1px solid var(--border-color,rgba(255,255,255,0.08));background:linear-gradient(135deg,rgba(' + (sections.accentRgb || '88,166,255') + ',0.12),rgba(255,255,255,0.02));">' +
        '<div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">' +
          '<span style="font-size:2rem;flex-shrink:0;">' + sections.icon + '</span>' +
          '<div style="min-width:0;">' +
            '<h3 style="margin:0;font-size:1.1rem;font-weight:700;color:var(--text-bright,#fff);line-height:1.2;">' + sections.title + '</h3>' +
            '<div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;font-weight:500;">' + sections.subtitle + '</div>' +
          '</div>' +
        '</div>' +
        '<button onclick="document.getElementById(\'tiebreak-info-overlay\').remove()" aria-label="Fechar" ' +
          'style="background:var(--sp-g-255-255-255-008,rgba(255,255,255,0.08));border:1px solid var(--sp-b-255-255-255-012,rgba(255,255,255,0.12));color:var(--text-bright,#fff);' +
          'width:36px;height:36px;border-radius:50%;font-size:1.2rem;font-weight:700;cursor:pointer;flex-shrink:0;' +
          'display:flex;align-items:center;justify-content:center;transition:background 0.2s;" ' +
          'onmouseover="this.style.background=\'rgba(255,255,255,0.16)\'" ' +
          'onmouseout="this.style.background=\'rgba(255,255,255,0.08)\'">×</button>' +
      '</div>' +
      // Body — sections distribuídas verticalmente
      '<div style="padding:1.25rem 1.5rem;display:flex;flex-direction:column;gap:12px;max-height:calc(90vh - 120px);overflow-y:auto;">' +
        sectionsHtml +
      '</div>' +
    '</div>';

  // Click backdrop to close
  overlay.addEventListener('click', function(e) {
    if (e.target === overlay) overlay.remove();
  });

  // ESC to close
  const escHandler = function(e) {
    if (e.key === 'Escape') {
      overlay.remove();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);

  document.body.appendChild(overlay);
};
