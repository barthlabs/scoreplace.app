// Editor visual da agenda de fases. Usa as mesmas reservas consumidas pelo sorteio.
(function () {
  'use strict';
  var model = window.ScoreplacePhaseGridPlan;
  var overlayOpen = false, previousBodyOverflow = '', previousFocus = null;
  var pixelsPerMinute=6, dragging=false, refreshPending=false;
  var preDrawPreviousState = null;
  function datedOrganizer(t) {
    var schedule=t?.scheduleWindow;
    return Array.isArray(schedule?.days) && schedule.days.length>0 && (!schedule.mode || schedule.mode==='organizer');
  }
  var priorReview=window._requiresMonarchPreDrawReview;
  if (typeof priorReview==='function' && !priorReview.phaseGridBaseReview) {
    window._requiresMonarchPreDrawReview=function (t) {
      if (!t || Number(t.currentPhaseIndex || 0)>0 || window._tournamentHasDraw?.(t)) return false;
      return datedOrganizer(t) || priorReview(t);
    };
    window._requiresMonarchPreDrawReview.phaseGridBaseReview=priorReview;
  }
  if (window._renderPhaseGridEditor?.datedGridInstalled) return;
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch];
  }); }
  function daysOf(state) {
    var staged = !state.preDrawId && typeof window._readEstimatedGameHours === 'function' ? window._readEstimatedGameHours() : null;
    if (staged && Array.isArray(staged.days) && staged.days.length) return staged.days;
    return state && state.tournament && state.tournament.scheduleWindow &&
      state.tournament.scheduleWindow.days || (state && state.day ? [state.day] : []);
  }
  function displayDays(state) { return model.displayDays(state.plan,state.tiles,daysOf(state)); }
  function dayOf(state) {
    var days = displayDays(state);
    return days.find(function (day) { return day.day === state.activeDay; }) || days[0];
  }
  function section() { return document.getElementById('phase-grid-predraw-mount') || document.getElementById('phase-call-order-editor'); }
  function overlay() { return document.getElementById('phase-grid-overlay'); }
  function gridRoot() { return overlayOpen ? overlay() : section(); }
  function showError(message) {
    var el = document.getElementById('phase-grid-message');
    if (el) { el.textContent = message || ''; el.hidden = !message; }
  }
  function label(tile) {
    var category = tile.category.replace(/^Fem\s+/i, 'Feminino ').replace(/^Masc\s+/i, 'Masculino ');
    return (tile.kind === 'groups' ? 'Classificatória' : 'Eliminatórias') + ' · ' + category;
  }
  function tr(key,fallback) {
    var full='phaseGrid.'+key, text=window._t?.(full);
    return text && text!==full ? text : fallback;
  }
  function assignmentPanel(state) {
    if (state.locked || state.plan.schema!==2 || !state.tiles.some(tile=>tile.kind==='groups')) return '';
    var btn=(action,name)=>'<button type="button" class="btn btn-secondary" onclick="window._phaseGridAssignments(\''+
      action+'\')">'+esc(name)+'</button>';
    if (!state.assignmentDraft) return btn('open',tr('distribute','Distribuir grupos nas quadras'));
    var days=daysOf(state);
    var rows=state.assignmentDraft.map(function (r,i) {
      var own=state.tiles.filter(tile=>tile.kind==='groups' && tile.phaseIndex===r.phaseIndex &&
        tile.category===r.category && tile.groupNumber===r.groupNumber);
      var first=own.length?own.reduce((best,tile)=>!best || tile.day+'T'+tile.startTime<best.day+'T'+best.startTime?tile:best,null):null;
      var finish=own.length?Math.max(...own.map(tile=>model.minutes(tile.startTime)+tile.duration)):0;
      return '<fieldset data-assignment="'+i+'"><legend>'+esc(tr('phase','Fase')+' '+(r.phaseIndex+1)+' · '+
        r.category+' · '+tr('group','Grupo')+' '+r.groupNumber)+'</legend><p class="phase-grid-assignment-preview">'+
        (first?'Projeção: '+esc(first.day)+' · '+esc(first.startTime)+'–'+esc(model.clock(finish)):'Sem projeção')+'</p><label>'+esc(tr('name','Nome do grupo'))+
        ' <input type="text" data-field="label" value="'+esc(r.label)+'"></label><label>'+esc(tr('entry','Entrada'))+
        ' <input type="number" data-field="entry" min="1" max="400" value="'+esc(r.entry)+'"></label>'+
        '<label>Dia <select data-field="day">'+days.map(day=>'<option value="'+esc(day.day)+'"'+
          ((r.day || first?.day || state.activeDay)===day.day?' selected':'')+'>'+esc(day.day)+'</option>').join('')+'</select></label>'+
        '<label>Início do grupo <input type="time" data-field="startTime" value="'+esc(r.startTime || '')+'"></label>'+
        '<small>Deixe a hora vazia para entrar quando a quadra estiver livre.</small><div>'+
        Array.from({length:state.plan.courts},function (_,c) {
          var label=state.tournament.courtNames?.[c] || tr('court','Quadra')+' '+(c+1);
          return '<button type="button" class="phase-grid-day" data-assignment-court="'+(c+1)+'" aria-pressed="'+
            r.courts.includes(c+1)+'">'+esc(label)+'</button>';
        }).join(' ')+'</div></fieldset>';
    });
    return '<div class="phase-grid-assignments"><div class="phase-grid-assignment-rows">'+rows.join('')+
      '</div>'+btn('apply',tr('apply','Aplicar distribuição'))+btn('cancel',tr('cancel','Cancelar'))+
      (state.plan.groupAssignments?.length?btn('remove',tr('remove','Remover distribuição')):'')+'</div>';
  }
  window._phaseGridAssignments=function (action) {
    var state=window._phaseCallOrderState;
    if (!state || state.locked || state.saving || state.plan?.schema!==2) return;
    if (action==='open') {
      state.assignmentDraft=state.plan.groupAssignments?.length ? JSON.parse(JSON.stringify(state.plan.groupAssignments)) :
        model.suggestedAssignments(state.tiles,state.plan.courts,state.tournament);
    } else if (action==='cancel') delete state.assignmentDraft;
    else if (action==='apply' || action==='remove') {
      if (!state.assignmentDraft) return;
      var result=model.applyAssignments(state.tiles,state.plan,daysOf(state),action==='remove'?[]:state.assignmentDraft);
      if (result.error) {showError(result.error);return;}
      state.plan=result.plan; state.tiles=result.tiles; state.touched=true; state.selectedId=null;
      delete state.assignmentDraft;
      if (!state.preDrawId && typeof window._recalcDuration==='function') window._recalcDuration();
    } else return;
    redraw(true);
  };
  function editAssignment(event) {
    var el=event.target, row=el.closest?.('[data-assignment]');
    if (!row) return;
    var state=window._phaseCallOrderState, rule=state?.assignmentDraft?.[Number(row.dataset.assignment)];
    if (!rule || state.locked || state.saving) return;
    if (event.type==='input' && el.dataset.field==='label') rule.label=el.value;
    if (event.type==='input' && el.dataset.field==='entry') rule.entry=Number(el.value);
    if ((event.type==='input' || event.type==='change') && el.dataset.field==='startTime') {
      if(el.value) {rule.day=row.querySelector('[data-field="day"]')?.value || state.activeDay;rule.startTime=el.value;}
      else {delete rule.day;delete rule.startTime;}
    }
    if(event.type==='change' && el.dataset.field==='day' && rule.startTime) rule.day=el.value;
    if (event.type==='click' && el.dataset.assignmentCourt) {
      var court=Number(el.dataset.assignmentCourt), active=rule.courts.includes(court);
      rule.courts=active?rule.courts.filter(c=>c!==court):rule.courts.concat(court);
      el.setAttribute('aria-pressed',String(!active));
    }
  }
  document.addEventListener('click',editAssignment);
  document.addEventListener('input',editAssignment);
  document.addEventListener('change',editAssignment);
  function timeMarks(tiles, tournament, start, last) {
    var blocks = new Set([start]);
    var games = new Set();
    tiles.forEach(function (tile) {
      blocks.add(model.minutes(tile.startTime));
      model.gameStarts(tile, tournament).forEach(function (time) { games.add(time); });
    });
    var selected = Array.from(blocks).sort(function (a, b) { return a - b; });
    Array.from(games).sort(function (a, b) { return a - b; }).forEach(function (time) {
      if (time >= start && time <= last && selected.every(function (mark) { return Math.abs(mark - time) >= 10; }))
        selected.push(time);
    });
    selected.sort(function (a, b) { return a - b; });
    if (last - selected[selected.length - 1] >= 10) selected.push(last);
    return selected;
  }
  function position(event, court) {
    var state = window._phaseCallOrderState;
    var lane=gridRoot()?.querySelector('.phase-grid-lane[data-court="'+Number(court)+'"]') || event.currentTarget;
    var y = event.clientY - lane.getBoundingClientRect().top;
    var at = model.minutes(dayOf(state).startTime) + Math.max(0, Math.round(y / (pixelsPerMinute*5)) * 5);
    return { court:court, startTime:model.clock(at) };
  }
  // Agrupamento de apresentação: nunca cria, remove ou altera uma reserva.
  function visualGroups(tiles) {
    var buckets=new Map(), result=[];
    tiles.filter(tile=>tile.kind==='groups' && tile.games===1).forEach(function(tile){
      var key=JSON.stringify([tile.phaseIndex,tile.category,tile.groupNumber,tile.day,tile.assignment?.alternating?tile.round:null]);
      if(!buckets.has(key)) buckets.set(key,[]); buckets.get(key).push(tile);
    });
    buckets.forEach(function(items){
      var courts=Array.from(new Set(items.map(tile=>tile.court))).sort((a,b)=>a-b);
      if(courts.length!==2 || courts[1]!==courts[0]+1) return;
      var rounds=Array.from(new Set(items.map(tile=>tile.round))).sort((a,b)=>a-b), end=null;
      for(var i=0;i<rounds.length;i++) {
        var pair=items.filter(tile=>tile.round===rounds[i]);
        if(pair.length!==2 || new Set(pair.map(tile=>tile.court)).size!==2 ||
          pair[0].startTime!==pair[1].startTime || pair[0].duration!==pair[1].duration ||
          pair[0].duration*pixelsPerMinute<132 || (i && rounds[i]!==rounds[i-1]+1)) return;
        var at=model.minutes(pair[0].startTime);
        if(at+pair[0].duration>1440) return;
        if(end!==null && end!==at) return; end=at+pair[0].duration;
      }
      result.push({tiles:items,courts:courts,rounds:rounds});
    });
    return result;
  }
  window._phaseGridVisualGroups=visualGroups;
  // Ilustração local: nunca entra no plano salvo nem representa o sorteio real.
  var illustrativeCache=new WeakMap();
  function illustrativeMatches(state,numbers) {
    var t=state.tournament, F=window.FORMAT2, core=window.ScoreplaceSuperEight;
    if(state.locked || t.sorteioDrawId || t.drawTimestamp || window._tournamentHasDraw?.(t) ||
      state.plan.schema!==2 || !F || !core || !t.fmt2) return {};
    var signature=JSON.stringify([t.fmt2,t.combinedCategories,t.maxParticipantsByCategory,t.maxParticipantsPerCategory,t.maxParticipants,
      state.tiles.map(tile=>[tile.id,tile.phaseIndex,tile.kind,tile.category,tile.groupNumber,tile.round,tile.sequence,tile.games]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
    var cached=illustrativeCache.get(state);
    if(cached?.signature===signature) return cached.matches;
    var matches={}, groups=new Map(), cycles=new Map();
    try {
      var categories=t.combinedCategories?.length?t.combinedCategories:[''];
      var phases=F.compileToPhases(t.fmt2,{sport:t.sport,categories:categories.filter(Boolean)}).phases;
      state.tiles.filter(tile=>tile.kind==='groups').forEach(function(tile){
        var key=JSON.stringify([tile.phaseIndex,tile.category,tile.groupNumber]);
        if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(tile);
      });
      var nextPlayer=1;
      Array.from(groups.values()).sort((a,b)=>Math.min(...a.map(tile=>numbers[tile.id]))-Math.min(...b.map(tile=>numbers[tile.id]))).forEach(function(tiles){
        var first=tiles[0], phase=phases[first.phaseIndex], structure=phase?.classification;
        if(!['groups','unique_8'].includes(structure?.partnerRotation)) return;
        var people=Number(t.maxParticipantsByCategory?.[first.category] || t.maxParticipantsPerCategory ||
          (categories.length===1?t.maxParticipants:0)) || core.categoryPopulation(t,first.category);
        var layout=F.groupPlanForCategory(phase,first.category,people,false);
        var sizes=layout.sizes || (structure.partnerRotation==='unique_8' && people%8===0 ? Array(people/8).fill(8):[]);
        var rule=F.rotationRuleForCategory(structure,first.category), rounds=Number(rule?.rounds || structure.rotationRounds || phase.rounds);
        if(layout.error || sizes[first.groupNumber-1]!==8 || rule?.allowRepeatPartners ||
          !Number.isInteger(rounds) || rounds<1 || rounds>7 || tiles.length!==rounds*2) return;
        for(var round=1;round<=rounds;round++) {
          var pair=tiles.filter(tile=>tile.round===round);
          if(pair.length!==2 || pair.some(tile=>tile.games!==1) ||
            !pair.some(tile=>tile.sequence===1) || !pair.some(tile=>tile.sequence===2)) return;
        }
        if(!cycles.has(rounds)) cycles.set(rounds,core.buildGroups([0,1,2,3,4,5,6,7],rounds,false).rounds);
        var cycle=cycles.get(rounds);
        var names=new Map();
        cycle[0].flat(2).forEach(function(id){names.set(id,'J'+nextPlayer++);});
        tiles.forEach(function(tile){matches[tile.id]=cycle[tile.round-1][tile.sequence-1].map(pair=>pair.map(id=>names.get(id)));});
      });
    } catch(_error) { matches={}; }
    illustrativeCache.set(state,{signature:signature,matches:matches});return matches;
  }
  function illustrativeHtml(example) {
    return example?'<span class="phase-grid-example">'+example.map(pair=>'<span>'+esc(pair.join(' / '))+'</span>').join('<span>×</span>')+'</span>':'';
  }
  function renderGroupPanels(root,state,visible,start,columns,numbers,examples) {
    if(state.plan.schema!==2) return;
    var body=root.querySelector('.phase-grid-body');
    var MIN_GROUP_GAME_HEIGHT=54; // Número, confronto, padding e bordas do cartão compacto.
    var candidates=visualGroups(visible.filter(tile=>tile.day===dayOf(state).day)).map(function(group){
      var first=group.tiles.slice().sort((a,b)=>a.round-b.round || a.court-b.court)[0];
      var finish=Math.max(...group.tiles.map(tile=>model.minutes(tile.startTime)+tile.duration));
      var panel=document.createElement('section'); panel.className='phase-grid-super-group';
      var alternated=first.assignment?.alternating===true, headerHeight=alternated?56:96;
      var totalRounds=Math.max(...state.tiles.filter(tile=>tile.phaseIndex===first.phaseIndex && tile.category===first.category && tile.groupNumber===first.groupNumber).map(tile=>tile.round));
      panel.style.cssText='top:'+((model.minutes(first.startTime)-start)*pixelsPerMinute)+'px;height:'+((finish-model.minutes(first.startTime))*pixelsPerMinute-3)+'px;left:calc(66px + (100% - 66px) * '+(group.courts[0]-1)+' / '+columns+');width:calc((100% - 66px) * 2 / '+columns+');';
      var heading=document.createElement('header');
      heading.style.height='auto';
      heading.style.minHeight=headerHeight+'px';
      heading.innerHTML=alternated?'<strong>Grupo '+esc(first.assignment.label)+' · Rodada '+first.round+'/'+totalRounds+'</strong><span>'+esc(label(first))+'</span>':
        '<strong>'+esc(label(first))+'</strong><span>Grupo '+esc(first.assignment?.label || model.groupLabel(first))+'</span>';
      panel.appendChild(heading);
      if(!state.locked) {
        panel.addEventListener('dragover',function(event){event.preventDefault();});
        panel.addEventListener('drop',function(event){var target=event.target.closest('[data-tile-id]');window._phaseGridDrop(event,Number(target?.dataset.court || group.courts[0]));});
      }
      body.appendChild(panel);
      return {group:group,first:first,panel:panel,heading:heading};
    });
    // Todos os cabeçalhos estão na largura real antes da leitura em lote.
    candidates.forEach(function(candidate){
      candidate.headerHeight=candidate.heading.offsetHeight;
      candidate.panelHeight=candidate.panel.clientHeight;
    });
    candidates.forEach(function(candidate){
      var group=candidate.group,first=candidate.first,panel=candidate.panel,headerHeight=candidate.headerHeight;
      if(headerHeight<=0 || headerHeight+MIN_GROUP_GAME_HEIGHT>Math.min(first.duration*pixelsPerMinute-3,candidate.panelHeight)) {
        panel.remove(); return; // Cartões continuam intactos nas lanes originais.
      }
      candidate.originals=[];
      group.tiles.forEach(function(tile){
        var el=Array.from(root.querySelectorAll('[data-tile-id]')).find(el=>el.dataset.tileId===String(tile.id));
        if(!el) return;
        var firstRound=tile.round===group.rounds[0], left=tile.court===group.courts[0];
        candidate.originals.push({el:el,parent:el.parentNode,style:el.style.cssText,html:el.innerHTML});
        el.dataset.court=String(tile.court);
        el.style.top=((model.minutes(tile.startTime)-model.minutes(first.startTime))*pixelsPerMinute+(firstRound?headerHeight:0))+'px';
        el.style.height=(tile.duration*pixelsPerMinute-(firstRound?headerHeight:0)-3)+'px';
        el.style.left=left?'3px':'calc(50% + 3px)';el.style.right=left?'calc(50% + 3px)':'3px';
        el.innerHTML='<b class="phase-grid-group-game">Jogo '+numbers[tile.id]+'</b>'+
          illustrativeHtml(examples[tile.id])+'<span class="phase-grid-single" hidden>JOGO '+numbers[tile.id]+'</span>';
        panel.appendChild(el);
      });
    });
    // Valida o conteúdo sem intercalar leituras com as escritas dos grupos.
    var compact=candidates.filter(function(candidate){
      return candidate.originals && candidate.originals.some(function(item){return item.el.scrollHeight>item.el.clientHeight+1;});
    });
    compact.forEach(function(candidate){
      candidate.originals.forEach(function(item){item.el.style.cssText=item.style;item.el.innerHTML=item.html;item.parent.appendChild(item.el);});
      candidate.panel.remove();
    });
  }
  function assignmentsCompatible(rows,jobs,courts) {
    var keys=new Set(jobs.filter(j=>j.kind==='groups').map(j=>JSON.stringify([j.phaseIndex,j.category,j.groupNumber])));
    return rows.length===keys.size && rows.every(row=>keys.has(JSON.stringify([row.phaseIndex,row.category,row.groupNumber])) &&
      row.courts?.length && row.courts.every(c=>Number.isInteger(c) && c>=1 && c<=courts));
  }
  window._phaseGridAssignmentsCompatible=assignmentsCompatible;
  function redraw(keepScroll) {
    var mount = section(), state = window._phaseCallOrderState;
    if (!mount) { if (overlayOpen) window._closePhaseGridEditor(); return; }
    if (overlayOpen && !overlay()) {
      overlayOpen = false;
      document.body.style.overflow = previousBodyOverflow;
      if (state) state.selectedId = null;
    }
    var scheduleState = state && state.preDrawId ? null : window._estimatedGameHoursState;
    if (scheduleState && scheduleState.mode === 'participants') {
      if (overlayOpen) window._closePhaseGridEditor();
      var dated=typeof window._estimatedGameDays==='function' && window._estimatedGameDays(true).length;
      mount.innerHTML = dated && !scheduleState.locked && !state?.locked
        ? '<button type="button" class="btn btn-secondary" onclick="window._phaseGridPrepareDated()">Definir horários e preparar grade de quadras</button>' : '';
      return;
    }
    if (!state || !state.plan || !model || !state.tiles.length) {
      // Depois do sorteio, a agenda já é a grade publicada. Não ofereça novamente
      // a ação de propor outra grade na tela de edição do torneio.
      if (state && state.locked) { mount.innerHTML = ''; return; }
      mount.innerHTML = '<div class="phase-grid-editor"><h3>Grade de fases e quadras</h3>' +
        '<p>Gere uma proposta com as vagas, quadras e durações configuradas. Depois ajuste os blocos na tela ampla.</p>' +
        '<div class="phase-grid-proposal"><button type="button" class="btn btn-secondary" onclick="window._phaseGridSuggest()">Gerar proposta de grade</button></div>' +
        '<p id="phase-grid-proposal-message" role="alert" hidden></p></div>';
      return;
    }
    var day = dayOf(state), start = model.minutes(day && day.startTime), end = model.minutes(day && day.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      mount.innerHTML = '<div class="phase-grid-editor"><h3>Grade de fases e quadras</h3><p>Defina primeiro o horário do dia.</p></div>';
      return;
    }
    mount.innerHTML = '<section class="phase-grid-editor phase-grid-launcher" aria-label="Grade de fases e quadras">' +
      '<div><h3>Grade de fases e quadras</h3><p>' + state.tiles.length + ' blocos em ' + displayDays(state).length +
      ' dia(s). ' + (state.touched ? 'Ajustes pendentes de salvar no torneio.' : 'Abra para conferir e ajustar a programação.') + '</p></div>' +
      (state.refreshNotice?'<p class="phase-grid-refresh-notice" role="status">'+esc(state.refreshNotice)+'</p>':'') +
      (!state.locked && !state.preDrawId ? '<button type="button" class="btn btn-secondary" onclick="window._phaseGridSuggest()">Gerar nova proposta</button><p id="phase-grid-proposal-message" role="alert" hidden></p>' : '') +
      '<button type="button" class="btn btn-secondary" onclick="window._openPhaseGridEditor()">Abrir grade em tela ampla</button></section>';
    if (!overlayOpen) return;
    var root = overlay();
    if (!root) return;
    var oldViewport = root.querySelector('.phase-grid-viewport');
    var scrollTop = keepScroll && oldViewport ? oldViewport.scrollTop : 0;
    var scrollLeft = keepScroll && oldViewport ? oldViewport.scrollLeft : 0;
    var dayOrigin=Date.parse(day.day+'T00:00:00Z')/60000;
    var visible = state.tiles.filter(function (tile) {
      var at=Date.parse((tile.day || state.plan.day)+'T00:00:00Z')/60000+model.minutes(tile.startTime);
      return at<dayOrigin+1440 && at+tile.duration>dayOrigin;
    });
    var last = visible.reduce(function (max, tile) { return Math.max(max, Math.min(1440,Date.parse(tile.day+'T00:00:00Z')/60000-dayOrigin+model.minutes(tile.startTime)+tile.duration)); }, end);
    var height = (last - start) * pixelsPerMinute, columns = Number(state.plan.courts);
    var numbers = model.numbered(state.tiles, state.plan);
    var descriptionKey=state.plan.inputSignature+'|'+JSON.stringify(state.plan.groupAssignments || []);
    if(!state.locked && state.descriptionKey!==descriptionKey && model.describeProjectedTiles && window.FORMAT2 && window._phasesEngine) {
      state.tiles=model.describeProjectedTiles(state.tournament,state.tiles,window);
      state.descriptionKey=descriptionKey;
    }
    var examples=illustrativeMatches(state,numbers);
    var eliminationNames = model.eliminationLabels(state.tiles);
    var overlapping = model.overlapIds(state.tiles, state.plan);
    var categories = Array.from(new Set(state.tiles.map(function (tile) { return tile.category; })));
    var marks = timeMarks(visible, state.tournament, start, last);
    var times = marks.map(function (time) {
      var firstHour = time === start, finalHour = time === last;
      return '<span class="phase-grid-hour" style="top:' + (firstHour ? 8 : finalHour ? height - 5 : (time - start) * pixelsPerMinute) +
        'px' + (firstHour ? ';transform:none' : '') + '">' + model.clock(time) + '</span>';
    });
    var lines = marks.map(function (time) {
      return '<span class="phase-grid-time-line" style="top:' + (time - start) * pixelsPerMinute + 'px"></span>';
    }).join('');
    var formedOpening=state.tournament?.fmt2?.eliminatoria?.openingGroupSource==='formed' ||
      (!state.tournament?.fmt2?.eliminatoria?.openingGroupSource && !!(state.tournament?.officialGroupsByCategory || state.tournament?.camisOfficialGroups));
    root.innerHTML = '<section class="phase-grid-editor phase-grid-fullscreen" role="dialog" aria-modal="true" aria-label="Programação visual das fases">' +
      '<div class="phase-grid-toolbar"><div class="phase-grid-toolbar-main"><h2>' + (state.preDrawId ? (formedOpening?'Revisar grupos formados e grade':'Revisar a grade antes do sorteio') : 'Fases na grade de quadras e horários') + '</h2>' +
      '<div class="phase-grid-days" aria-label="Data da grade">' + displayDays(state).map(function (d) {
        return '<button type="button" class="phase-grid-day' + (d.day === day.day ? ' active' : '') + '" onclick="window._phaseGridDay(\'' + esc(d.day) + '\')"' +
          (state.locked ? '' : ' ondragover="event.preventDefault()" ondrop="window._phaseGridDropDay(event,\'' + esc(d.day) + '\')"') +
          '>' + esc(new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR')) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="phase-grid-toolbar-actions">' + (state.preDrawId ?
        '<button type="button" class="btn btn-primary" id="phase-grid-draw-button" onclick="window._phaseGridSaveAndDraw()">'+(formedOpening?'Confirmar grupos e gerar jogos':'Salvar grade e sortear')+'</button>' : '') +
      '<button type="button" class="btn btn-secondary phase-grid-close" onclick="window._closePhaseGridEditor()">' + (state.preDrawId ? (formedOpening?'Voltar sem gerar jogos':'Voltar sem sortear') : 'Voltar à edição') + '</button></div></div>' +
      '<div class="phase-grid-controls">' +
      (state.locked ? '<p class="phase-grid-locked">O sorteio já publicou os jogos. A grade pode ser conferida; movê-la agora alteraria horários e números de jogos.</p>' :
      '<div class="phase-grid-presets"><button type="button" class="btn btn-secondary" onclick="window._phaseGridPreset(\'compact\')">Concentrar antes</button>' +
      '<button type="button" class="btn btn-secondary" onclick="window._phaseGridPreset(\'spread\')">Espalhar ao longo do torneio</button></div>' + assignmentPanel(state) +
      '<p class="phase-grid-drag-help">Arraste sobre outro bloco para trocar posições; solte numa vaga livre para mover.</p>') + '</div>' +
      (Object.keys(examples).length?'<p class="phase-grid-example-help">Exemplo de rodízio · J1, J2… são atletas hipotéticos.</p>':'')+
      (state.plan.alternatingCategories?.length?'<p class="phase-grid-example-help">Fast 8 · grupos alternados entre as rodadas. Os horários são uma previsão; a chamada segue a fila de cada quadra na súmula, com remanejamento manual pela organização.</p>':'')+
      '<p id="phase-grid-message" class="phase-grid-error" role="alert" hidden></p>' +
      (state.preDrawId && state.tournament.scheduleWindow?.categoryWindows?.length ? '<details class="phase-grid-category-review" open><summary>Conferir categorias, dias e horários configurados</summary>'+
        window._categoryAllocationGridHtml({categories:state.tournament.combinedCategories || categories,
          days:daysOf(state).map(function(row){return row.day;}),courtCount:Number(state.tournament.courtCount || 0),
          state:{saved:state.tournament.scheduleWindow,valuesByDay:{},categoryByKey:{},courtsByKey:{},distributionByCategory:{},
            globalStartBaseline:daysOf(state)[0]?.startTime,globalEndBaseline:daysOf(state)[0]?.endTime,locked:true}})+'</details>' : '')+
      '<div class="phase-grid-viewport"><div class="phase-grid-head" style="--phase-grid-courts:' + columns + '"><span>Hora</span>' +
      Array.from({ length:columns }, function (_, i) { return '<span>' + esc((state.tournament.courtNames || [])[i] || ('Quadra ' + (i + 1))) + '</span>'; }).join('') +
      '</div><div class="phase-grid-body" style="height:' + height + 'px;grid-template-columns:66px repeat(' + columns + ',minmax(180px,1fr))">' +
      '<div class="phase-grid-times" style="height:' + height + 'px">' + times.join('') + '</div>' +
      Array.from({ length:columns }, function (_, i) {
        var court = i + 1;
        return '<div class="phase-grid-lane" style="height:' + height + 'px" data-court="' + court + '"' +
          (state.locked ? '' : ' ondragover="event.preventDefault()" ondrop="window._phaseGridDrop(event,' + court + ')"') + '>' +
          lines +
          visible.filter(function (tile) { return tile.court === court; }).map(function (tile) {
            var at=Date.parse(tile.day+'T00:00:00Z')/60000-dayOrigin+model.minutes(tile.startTime);
            var carry=at<0, segmentStart=Math.max(0,at), segmentEnd=Math.min(1440,at+tile.duration);
            var top = (segmentStart - start) * pixelsPerMinute, tileHeight = (segmentEnd-segmentStart) * pixelsPerMinute - 3;
            var id = esc(tile.id), groupName = model.groupLabel(tile);
            var title = tile.kind === 'groups' ? label(tile) : eliminationNames[tile.id]+' · '+tile.category;
            var matchup=model.matchupLabel?.(tile,state.tiles,state.plan) || '';
            var series = tile.kind === 'groups' && (state.plan.schema === 1 || tile.games === 3);
            var short = tile.kind==='groups' ? 'Grupo '+(tile.assignment?.label || groupName)+(series?' · 3 jogos':'')+
              (tile.assignment?.alternating?' · Rodada '+tile.round:'') : '';

            var accent = 'phase-grid-cat-' + (categories.indexOf(tile.category) % 6);
            var overflow = carry || model.outsideWindow(tile, day), collision = overlapping.has(tile.id);
            return '<div class="phase-grid-tile ' + (tile.kind === 'groups' ? 'phase-grid-group' : 'phase-grid-elim') + ' ' + accent +
              (examples[tile.id] ? ' phase-grid-illustrative' : '') +
              (overflow || collision ? ' phase-grid-overflow' : '') +
              (state.selectedId === tile.id ? ' selected' : '') + '" style="top:' + top + 'px;height:' + tileHeight + 'px"' +
              ' data-tile-id="' + id + '" tabindex="0" role="button" aria-label="' + esc('Jogo '+numbers[tile.id]+', '+title + ', ' + short + ', quadra ' + court + ', ' + tile.startTime + (overflow ? ', ultrapassa o fim do dia' : '') + (collision ? ', sobreposto a outro bloco' : '')) + '"' +
              (state.locked || carry ? '' : ' draggable="' + (window.matchMedia && window.matchMedia('(pointer:fine)').matches ? 'true' : 'false') + '"' +
                ' ondragend="window._phaseGridDragEnd()" ondragstart="window._phaseGridDragStart(event,\'' + id + '\')" onkeydown="window._phaseGridKey(event,\'' + id + '\')"') + '>' +
              (examples[tile.id] ? '<strong class="phase-grid-example-category">'+esc(tile.category+' · Grupo '+(tile.assignment?.label || groupName))+'</strong>'+
                '<span class="phase-grid-single">JOGO '+numbers[tile.id]+'</span>'+illustrativeHtml(examples[tile.id]) :
              (tile.kind==='groups'?'':'<b class="phase-grid-game-number">JOGO '+numbers[tile.id]+'</b>') +
              '<strong>' + esc(title) + '</strong>'+(short?'<small>'+esc(short)+'</small>':'') +
              (matchup?'<small class="phase-grid-matchup">'+esc(matchup)+'</small>':'')+
              (series ? '<div class="phase-grid-series">' + [0,1,2].map(function (offset) {
                return '<span>JOGO ' + (numbers[tile.id] + offset) + ' <small>(' + (offset + 1) + '/3)</small></span>';
              }).join('') + '</div>' : '<span class="phase-grid-single"'+(tile.kind==='groups'?'':' hidden')+'>JOGO ' + numbers[tile.id] + '</span>') )+
              (overflow || collision ? '<small>' + (overflow ? 'Excede o horário' : '') + (overflow && collision ? ' · ' : '') + (collision ? 'Sobreposição' : '') + '</small>' : '') + '</div>';
          }).join('') + '</div>';
      }).join('') + '</div></div></section>';
    renderGroupPanels(root,state,visible,start,columns,numbers,examples);
    var viewport = root.querySelector('.phase-grid-viewport');
    if (state.preDrawId && viewport && typeof window._f2CategoryCutReview==='function') {
      var cutReview=window._f2CategoryCutReview(state.tournament,{jobs:state.tiles},function (category) {
        if (state.saving || state.preflightBusy || typeof window._openEditTournamentFresh!=='function') return;
        window._phaseGridCutEdit={id:state.preDrawId,category:category,focused:false};
        window._closePhaseGridEditor();
        if (!window._openEditTournamentFresh(state.preDrawId)) delete window._phaseGridCutEdit;
      });
      if (cutReview) {
        cutReview.classList.add('phase-grid-cut-review');
        viewport.before(cutReview);
      }
    }
    if (viewport) { viewport.scrollTop = scrollTop; viewport.scrollLeft = scrollLeft; }
    var capacity=state.plan.schedulePolicyVersion===1 ? model.assessCapacity(state.tiles,state.plan,daysOf(state),state.tournament) : null;
    if (capacity && !capacity.feasible) {
      var first=capacity.deficits[0], alternative=capacity.alternatives.find(function(row){return row.type==='add_courts';});
      showError(first.reason.startsWith('abertura-') ?
        'A abertura da categoria '+first.category+' não cabe no horário e nas quadras escolhidos em '+first.day+'. Revise as reservas de abertura antes de sortear.' :
        first.reason==='quadra-nao-permitida' ?
        'A categoria '+first.category+' está numa quadra não permitida em '+first.day+'. Ajuste a grade ou as quadras da categoria antes de sortear.' :
        first.reason.startsWith('alinhamento-') || first.reason.startsWith('ordem-') ?
        'A agenda não cumpre a relação entre '+first.category+' em '+first.day+'. Gere outra proposta ou revise as relações.' :
        'A agenda ainda não cabe: '+first.category+' em '+first.day+' precisa de '+first.minutes+
        ' minuto(s) de ajuste'+(first.neededEnd?' (término estimado '+first.neededEnd+')':'')+'.'+
        (alternative?' Outra opção calculada: '+alternative.courts+' quadras.':'')+' Revise a faixa antes de sortear.');
    } else if (state.tiles.some(function (tile) {
      var target = daysOf(state).find(function (d) { return d.day === (tile.day || state.plan.day); });
      return !target || model.outsideWindow(tile, target);
    })) showError(state.plan.allowOverflow ? 'A grade usa tempo adicional. Os blocos em vermelho e cinza excedem o horário previsto e podem ser salvos.' : 'Blocos listrados ultrapassam o horário do dia. Gere uma nova proposta para usar tempo adicional.');
    else if (overlapping.size) showError('Blocos listrados ocupam a mesma quadra no mesmo horário. Ajuste-os antes de salvar.');
    else if (state.gridWarning) showError(state.gridWarning + ' Ajuste a sequência antes de salvar.');
    else if(state.refreshNotice) showError(state.refreshNotice);
  }
  function applyMove(id, court, startTime, targetDay, targetId) {
    var state = window._phaseCallOrderState;
    if (!state || state.locked || state.saving || state.presetBusy) return;
    var destination = targetDay || dayOf(state).day;
    var result = model.move(state.tiles, id, court, startTime, state.plan, daysOf(state), destination, targetId);
    if (result.error) { showError(result.error); return; }
    state.tiles = result.tiles; state.touched = true; state.selectedId = id;
    state.activeDay = destination;
    state.gridWarning = result.warning || null;
    redraw(true);
  }
  window._renderPhaseGridEditor = redraw;
  redraw.datedGridInstalled=true;
  window._phaseGridPrepareDated=function () {
    window._setEstimatedScheduleMode('organizer');
    if (window._estimatedGameHoursState?.mode==='organizer') window._phaseGridSuggest();
  };
  // A ficha e o pré-sorteio compartilham scheduleWindow e o mesmo planejador.
  // Aqui a unidade arrastável é a categoria; no pré-sorteio, são os jogos projetados.
  function categoryRow(state, category, day) {
    var key=category+'\u0000'+day;
    if (Object.prototype.hasOwnProperty.call(state.categoryByKey || {},key)) return state.categoryByKey[key];
    return (state.saved?.categoryWindows || []).find(function(row){return row.category===category && row.day===day;}) || null;
  }
  function dayRow(state, day) {
    return state.valuesByDay?.[day] || (state.saved?.days || []).find(function(row){return row.day===day;}) ||
      {startTime:state.globalStartBaseline || '',endTime:state.globalEndBaseline || ''};
  }
  function estimate(category, day, previewTiles, startTime) {
    var tiles=(previewTiles || []).filter(function(tile){return tile.category===category && tile.day===day;});
    if (!tiles.length) return ['Início '+startTime];
    var cfg=window._f2GetConfig?.(),directMonarch=cfg?.classifAtiva===false && cfg?.eliminatoria?.openReiRainha===true;
    var indexes=Array.from(new Set(tiles.map(function(tile){return Number(tile.phaseIndex || 0);}))).sort(function(a,b){return a-b;});
    return indexes.map(function(index){
      var own=tiles.filter(function(tile){return Number(tile.phaseIndex || 0)===index;});
      var first=Math.min.apply(null,own.map(function(tile){return model.minutes(tile.startTime);}));
      var last=Math.max.apply(null,own.map(function(tile){return model.minutes(tile.startTime)+Number(tile.duration || 0);}));
      var clock=function(minute){return String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');};
      var games=own.reduce(function(sum,tile){return sum+Number(tile.games || 1);},0);
      var label=directMonarch && index===0?'Rei/Rainha':own[0].kind==='groups'?'Classificatória':'Eliminatória';
      return label+' · '+games+' jogos · '+clock(first)+'–'+clock(last);
    });
  }
  function categoryFinish(category,day,tiles) {
    var own=(tiles || []).filter(function(tile){return tile.category===category && tile.day===day;});
    return own.length ? Math.max.apply(null,own.map(function(tile){return model.minutes(tile.startTime)+Number(tile.duration || 0);})) : null;
  }
  function openingFinish(state,category,day,tiles) {
    var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
      state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
    if(!opening || opening.day!==day)return null;
    var first=(tiles || []).filter(function(tile){return tile.category===category && tile.day===day &&
      tile.startTime===opening.startTime && opening.courts.includes(tile.court);});
    return first.length ? Math.max.apply(null,first.map(function(tile){return model.minutes(tile.startTime)+Number(tile.duration || 0);})) : null;
  }
  function orderWouldCycle(orders,day,before,after){
    function reaches(from,target,seen){if(from===target)return true;if(seen.has(from))return false;seen.add(from);
      return orders.some(function(item){return item.day===day && item.before===from && reaches(item.after,target,seen);});}
    return reaches(after,before,new Set());
  }
  function clock(minute) {return String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');}
  function formatCategoryDay(value) {
    var parts=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    if(!parts)return value;
    var locale=document.documentElement?.lang || window.navigator?.language || 'pt-BR';
    return new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'})
      .format(new Date(Date.UTC(Number(parts[1]),Number(parts[2])-1,Number(parts[3]))));
  }
  var categoryPixelsPerMinute=1.6;
  function automaticCategoryCourts(state){return Object.prototype.hasOwnProperty.call(state,'autoCourtPriority') ?
    state.autoCourtPriority===true : state.saved?.autoCourtPriority===true || !!state.isNew && !state.saved;}
  function categoryPriorityForDay(state,day,categories){
    var placed=categories.filter(function(category){return !!categoryRow(state,category,day);});
    var stored=state.categoryPriorityByDay?.[day] || (state.saved?.categoryPriority || []).find(function(row){return row.day===day;})?.categories;
    if(!Array.isArray(stored))return placed;
    return stored.filter(function(category){return placed.includes(category);}).concat(placed.filter(function(category){return !stored.includes(category);}));
  }
  function categoryMode(state,category,day){
    return state.distributionByCategory?.[category] ||
      (state.saved?.categoryDistribution || []).find(function(row){return row.category===category;})?.mode ||
      (state.saved?.categoryAllocation || []).find(function(row){return row.day===day;})?.mode || 'compact';
  }
  function categorySeedDays(state,days,categories){
    if(days.length<2 || categories.length<2)return categories.map(function(){return days[0];});
    var byCategory={};try{byCategory=JSON.parse((document.getElementById('tourn-max-by-category') || {}).value || '{}');}catch(error){}
    var common=Number((document.getElementById('tourn-max-per-category') || {}).value);
    var saved=window._phaseCallOrderState?.tournament?.maxParticipantsByCategory || {};
    var weights=categories.map(function(category){return Math.max(1,Number(byCategory[category]) || Number(saved[category]) || common || 1);});
    var result=[],begin=0;
    for(var dayIndex=0;dayIndex<days.length;dayIndex++){
      if(begin>=categories.length)break;
      var left=days.length-dayIndex,limit=categories.length-(left-1);
      if(dayIndex===days.length-1){while(begin<categories.length){result.push(days[dayIndex]);begin++;}break;}
      var total=weights.slice(begin).reduce(function(sum,weight){return sum+weight;},0);
      var available=days.slice(dayIndex).map(function(day){var row=dayRow(state,day);return Math.max(1,model.minutes(row.endTime)-model.minutes(row.startTime));});
      var target=total*available[0]/available.reduce(function(sum,span){return sum+span;},0),cut=begin+1;
      for(var candidate=begin+1;candidate<=limit;candidate++){
        var current=weights.slice(begin,candidate).reduce(function(sum,weight){return sum+weight;},0);
        var best=weights.slice(begin,cut).reduce(function(sum,weight){return sum+weight;},0);
        if(Math.abs(current-target)<Math.abs(best-target))cut=candidate;
      }
      while(begin<cut){result.push(days[dayIndex]);begin++;}
    }
    return result;
  }
  function seedAutomaticCategories(state,days,categories){
    if(!automaticCategoryCourts(state) || state.locked || !days.length || !categories.length)return;
    state.autoSeededCategories=state.autoSeededCategories || {};
    var seedDays=categorySeedDays(state,days,categories);
    categories.forEach(function(category,index){
      if(state.autoSeededCategories[category] || days.some(function(day){return categoryRow(state,category,day);}))return;
      var day=seedDays[index],schedule=dayRow(state,day);
      state.categoryByKey=state.categoryByKey || {};
      state.categoryByKey[category+'\u0000'+day]={category:category,day:day,
        startTime:schedule.startTime || state.globalStartBaseline || '09:00',
        endTime:schedule.endTime || state.globalEndBaseline || '23:59'};
      state.autoSeededCategories[category]=true;
    });
  }
  function configuredCourtLimit(category,courtCount) {
    var format=window._f2GetConfig?.();
    if(format?.classifAtiva!==false || format?.eliminatoria?.openReiRainha!==true)return courtCount;
    var custom=(document.getElementById('tourn-custom-category-capacity') || {}).checked;
    var capacities={};try{capacities=JSON.parse((document.getElementById('tourn-max-by-category') || {}).value || '{}');}catch(error){}
    var size=Number(custom?capacities[category]:(document.getElementById('tourn-max-per-category') || {}).value);
    return size>0 ? Math.max(1,Math.min(courtCount,Math.ceil(size/4))) : courtCount;
  }
  function categoryCourtLimit(category,day,tiles,courtCount) {
    var own=(tiles || []).filter(function(tile){return tile.category===category && tile.day===day;});
    if(!own.length)return configuredCourtLimit(category,courtCount);
    var first=Math.min.apply(null,own.map(function(tile){return Number(tile.phaseIndex || 0);}));
    var opening=own.filter(function(tile){return Number(tile.phaseIndex || 0)===first;});
    if(opening[0]?.kind==='groups')return Math.min(courtCount,new Set(opening.map(function(tile){return tile.groupNumber;})).size);
    return Math.min(courtCount,opening.length);
  }
  function categoryCourtCap(state,category,maximum){
    var current=state.courtLimitsByCategory?.[category] ??
      (state.saved?.categoryCourtLimits || []).find(function(row){return row.category===category;})?.maxCourts;
    var value=Number(current);
    return Number.isSafeInteger(value) && value>=1 ? Math.min(maximum,value) : maximum;
  }
  function categoryCourtSelection(state,category,day,tiles,courtCount) {
    var key=category+'\u0000'+day;
    var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
      state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
    if(opening?.day===day && Array.isArray(opening.courts) && opening.courts.length)
      return opening.courts.slice().sort(function(a,b){return a-b;});
    var chosen=state.courtsByKey?.[key] || (state.saved?.categoryCourts || []).find(function(row){return row.category===category && row.day===day;})?.courts;
    if(Array.isArray(chosen) && chosen.length)return chosen.slice().sort(function(a,b){return a-b;});
    var own=(tiles || []).filter(function(tile){return tile.category===category && tile.day===day;});
    var used=Array.from(new Set(own.map(function(tile){return Number(tile.court);}).filter(function(court){return court>=1 && court<=courtCount;}))).sort(function(a,b){return a-b;});
    return used.length ? used : Array.from({length:Math.max(1,Math.min(courtCount,categoryCourtLimit(category,day,tiles,courtCount)))},function(_,index){return index+1;});
  }
  function categoryPhaseBlocks(tiles,day,start,courtCount,categories,state) {
    var names=model.eliminationLabels?.(tiles) || {},sets=new Map();
    (tiles || []).filter(function(tile){return tile.day===day && tile.court>=1 && tile.court<=courtCount &&
      !!categoryRow(state,tile.category,day);}).forEach(function(tile){
      var key=[tile.category,tile.phaseIndex,tile.kind,tile.round,tile.startTime,tile.duration].join('\u0000');
      if(!sets.has(key))sets.set(key,[]);
      sets.get(key).push(tile);
    });
    var runs=Array.from(sets.values()).flatMap(function(group){
      group.sort(function(a,b){return a.court-b.court;});
      var horizontal=[];group.forEach(function(tile){var run=horizontal.at(-1);
        if(run && run.at(-1).court+1===tile.court)run.push(tile);else horizontal.push([tile]);
      });
      return horizontal.map(function(run){
        var first=run[0],at=model.minutes(first.startTime),until=at+Number(first.duration || 0);
        var top=(at-start)*categoryPixelsPerMinute;
        if(top+(until-at)*categoryPixelsPerMinute<0)return null;
        var stages=Array.from(new Set(run.map(function(tile){return tile.display?.stage || names[tile.id] || 'Eliminatória';})));
        var phase=first.kind==='groups'?'Rei/Rainha':stages.length===2 && stages.includes('Final') && stages.includes('3º lugar')?
          'Final e 3º lugar':stages.length===1?stages[0]:stages.join(' e ');
        var games=run.reduce(function(total,tile){return total+Number(tile.games || 1);},0);
        return {run:run,first:first,at:at,until:until,top:top,stages:stages,phase:phase,games:games,
          court:run[0].court,courtCount:run.length,seq:'single',sequence:null};
      }).filter(Boolean);
    });
    var byTime=runs.slice().sort(function(a,b){
      return a.first.day.localeCompare(b.first.day) || a.first.category.localeCompare(b.first.category) ||
        a.court-b.court || a.at-b.at;
    });
    var sequences=[],previous=null;
    byTime.forEach(function(item){
      var first=item.first,eligible=(item.until-item.at)*categoryPixelsPerMinute>=41;
      var opening=first.kind==='groups' && item.at===Math.min.apply(null,tiles.filter(function(tile){
        return tile.category===first.category && tile.day===day && tile.kind==='groups';
      }).map(function(tile){return model.minutes(tile.startTime);}));
      var hasCourtControl=opening && !state.locked && automaticCategoryCourts(state);
      var same=previous && eligible && !hasCourtControl && previous.eligible && !previous.hasCourtControl &&
        previous.item.first.day===first.day && previous.item.first.category===first.category &&
        previous.item.first.phaseIndex===first.phaseIndex && previous.item.first.kind===first.kind &&
        previous.item.first.round===first.round && previous.item.court===item.court &&
        previous.item.courtCount===item.courtCount && previous.item.until===item.at &&
        (first.kind==='groups' || previous.item.stages.slice().sort().join('\u0000')===item.stages.slice().sort().join('\u0000'));
      if(same)sequences.at(-1).push(item);else sequences.push([item]);
      previous={item:item,eligible:eligible,hasCourtControl:hasCourtControl};
    });
    sequences.forEach(function(sequence){
      if(sequence.length<2)return;
      sequence.forEach(function(item,index){
        item.seq=index===0?'start':index===sequence.length-1?'end':'middle';item.sequence=sequence;
      });
    });
    return runs.map(function(item){
        var run=item.run,first=item.first,at=item.at,until=item.until,top=item.top;
        var width=run.length*100/courtCount;
        var total=item.sequence?item.sequence.reduce(function(sum,part){return sum+part.games;},0):item.games;
        var detail=item.seq==='start'?item.phase+' · '+total+' jogo'+(total===1?'':'s')+' · '+
          clock(item.sequence[0].at)+'–'+clock(item.sequence.at(-1).until):
          item.phase+' · '+item.games+' jogo'+(item.games===1?'':'s')+' · '+clock(at)+'–'+clock(until);
        var encoded=encodeURIComponent(first.category),title=first.category+' · '+detail;
        var maximum=categoryCourtLimit(first.category,day,tiles,courtCount);
        var cap=categoryCourtCap(state,first.category,maximum);
        var firstGroup=first.kind==='groups' && at===Math.min.apply(null,tiles.filter(function(tile){
          return tile.category===first.category && tile.day===day && tile.kind==='groups';
        }).map(function(tile){return model.minutes(tile.startTime);}));
        var courtControl=firstGroup && !state.locked && automaticCategoryCourts(state) ?
          '<label class="category-grid-block-courts" draggable="false" ondragstart="event.preventDefault();event.stopPropagation()" onclick="event.stopPropagation()">Quadras <select aria-label="Quadras simultâneas para '+esc(first.category)+'" data-category="'+encoded+'" onchange="window._categoryGridSetAutomaticCourtLimit(this)">'+
          Array.from({length:maximum},function(_,index){var count=index+1;return '<option value="'+count+'"'+(count===cap?' selected':'')+'>'+count+'</option>';}).join('')+
          '</select></label>' : '';
        return '<div class="category-grid-block'+(first.kind==='elimination'?' category-grid-block-elimination':'')+'" draggable="'+(!state.locked)+'"'+
          ' data-category="'+encoded+'" data-day="'+day+'" data-court="'+first.court+'" data-seq="'+item.seq+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" role="group"'+
          ' ondragstart="window._categoryGridDragStart(event)" ondragend="window._categoryGridDragEnd()"'+
          ' style="top:'+top+'px;left:'+((first.court-1)*100/courtCount)+'%;width:'+width+'%;height:'+Math.max(38,(until-at)*categoryPixelsPerMinute-3)+
          'px;--grid-hue:'+(190+(categories.indexOf(first.category)%7)*37)+'">'+
          '<strong>'+(item.seq==='middle'||item.seq==='end'?'':esc(first.category))+'</strong><span>'+
          (item.seq==='middle'||item.seq==='end'?'':esc(detail))+'</span>'+courtControl+
          (state.locked || automaticCategoryCourts(state) || item.seq==='middle' || item.seq==='end'?'':'<button type="button" class="cancel-x-btn category-grid-block-remove" draggable="false" title="Retirar '+esc(first.category)+' deste dia" aria-label="Retirar '+esc(first.category)+' deste dia" onclick="event.stopPropagation();window._categoryGridRemove(this)">×</button>')+'</div>';
    }).join('');
  }
  function categoryCard(state, category, day, courtCount, days, previewTiles, selectedCourts) {
    var row=categoryRow(state,category,day), encoded=encodeURIComponent(category), key=category+'\u0000'+day;
    var preference=Object.prototype.hasOwnProperty.call(state.distributionByCategory || {},category)
      ? state.distributionByCategory[category] : (state.saved?.categoryDistribution || []).find(function(item){return item.category===category;})?.mode || 'compact';
    var selected=Object.prototype.hasOwnProperty.call(state.courtsByKey || {},key) ? state.courtsByKey[key] :
      (state.saved?.categoryCourts || []).find(function(item){return item.category===category && item.day===day;})?.courts;
    var orders=state.timingOrders || state.saved?.categoryTimingOrders || [];
    var predecessor=orders.find(function(item){return item.day===day && item.after===category && item.boundary==='after_end';})?.before || '';
    var predecessors=days.length ? (window._getCreateFormCategoryData?.().combinedCategories || []).filter(function(other){return other!==category && !!categoryRow(state,other,day);}) : [];
    var groupTiles=previewTiles.filter(function(tile){return tile.category===category && tile.day===day && tile.kind==='groups';});
    var firstPhase=groupTiles.length?Math.min.apply(null,groupTiles.map(function(tile){return tile.phaseIndex;})):null;
    var openings=groupTiles.filter(function(tile){return tile.phaseIndex===firstPhase;}).sort(function(a,b){return a.startTime.localeCompare(b.startTime) || a.court-b.court;});
    return '<article class="category-grid-card" draggable="'+(!state.locked)+'" data-category="'+encoded+'" data-day="'+day+'" ondragstart="window._categoryGridDragStart(event)" ondragend="window._categoryGridDragEnd()" aria-label="'+esc(category)+' em '+day+'">'
      +'<div class="category-grid-card-head"><strong>⠿ '+esc(category)+'</strong>'
      +(state.locked?'':'<button type="button" class="cancel-x-btn category-grid-remove" title="Retirar deste dia" aria-label="Retirar '+esc(category)+' deste dia" onclick="window._categoryGridRemove(this)">×</button>')+'</div>'
      +'<div class="category-grid-phases">'+estimate(category,day,previewTiles,row.startTime).map(function(line){
        return '<div class="category-grid-phase'+(line.startsWith('Eliminatória')?' category-grid-phase-elimination':'')+'">'+esc(line)+'</div>';
      }).join('')+'</div>'
      +(openings.length?'<small class="category-grid-group-summary">'+openings.map(function(tile){return esc(tile.startTime+' · Grupo '+(tile.assignment?.label || model.groupLabel?.(tile) || tile.groupNumber)+' na quadra '+tile.court);}).join('<br>')+'</small>':
        '<small>'+(automaticCategoryCourts(state)?'Quadras distribuídas pela grade':'Quadras '+selectedCourts.join(', '))+'</small>')
      +(state.locked || automaticCategoryCourts(state)?'':'<label class="category-grid-court-count">Quadras simultâneas <input type="range" min="1" max="'+Math.max(selectedCourts.length,categoryCourtLimit(category,day,previewTiles,courtCount))+'" value="'+selectedCourts.length+'" data-category="'+encoded+'" data-day="'+day+'" aria-label="Quadras simultâneas para '+esc(category)+'" onchange="window._categoryGridSetCourtCount(this)"><output>'+selectedCourts.length+'</output></label><button type="button" class="category-grid-resize" title="Arraste para ajustar as quadras" aria-label="Arraste para ajustar as quadras de '+esc(category)+'" onpointerdown="window._categoryGridResizeStart(event)">⋮</button>')
      +(state.locked?'':'<details class="category-grid-settings"><summary>Ajustar categoria</summary>')
      +'<div class="category-grid-card-fields"><label>Dia <select class="form-control" data-field="day" onchange="window._categoryGridMoveControl(this)"'+(state.locked?' disabled':'')+'>'
      +days.map(function(value){return '<option value="'+value+'"'+(value===day?' selected':'')+'>'+value+'</option>';}).join('')+'</select></label>'
      +'<label>Início <input type="time" class="form-control" data-field="startTime" value="'+esc(row.startTime)+'" onchange="window._categoryGridMoveControl(this)"'+(state.locked?' disabled':'')+'></label>'
      +(automaticCategoryCourts(state)?'':'<label>Ordem <select class="form-control" data-field="afterCategory" onchange="window._categoryGridAfterControl(this)"'+(state.locked?' disabled':'')+'><option value="">Horário escolhido</option>'
      +predecessors.map(function(other){return '<option value="'+esc(other)+'"'+(other===predecessor?' selected':'')+'>Depois de '+esc(other)+'</option>';}).join('')+'</select></label>'
      +'<label>Distribuição <select class="form-control" data-category="'+encoded+'" onchange="window._setCategoryDistribution(this);window._categoryGridRefresh()"'+(state.locked?' disabled':'')+'>'
      +'<option value="compact"'+(preference==='compact'?' selected':'')+'>Concentrar</option><option value="spread"'+(preference==='spread'?' selected':'')+'>Espalhar</option></select></label>')+'</div>'
      +(!automaticCategoryCourts(state) && courtCount>1 && courtCount<=128?'<details class="estimated-games-category-courts" data-category="'+encoded+'" data-day="'+day+'"><summary>Quadras permitidas</summary>'
        +Array.from({length:courtCount},function(_,index){var court=index+1;return '<label><input type="checkbox" data-court="'+court+'" onchange="window._setCategoryCourts(this);window._categoryGridRefresh()"'
          +(!selected || selected.includes(court)?' checked':'')+(state.locked?' disabled':'')+'> Quadra '+court+'</label>';}).join('')+'</details>':'')
      +(state.locked?'':'</details>')+'</article>';
  }
  function categoryStackHtml(state,days,categories){
    return '<div class="category-grid-priority" aria-label="Categorias por data">'+days.map(function(day){
      return '<section class="category-grid-day-stack" data-day="'+day+'" ondragover="event.preventDefault()" ondrop="window._categoryGridPriorityDayDrop(event)"><h5>'+esc(formatCategoryDay(day))+'</h5>'+
        categoryPriorityForDay(state,day,categories).map(function(category){
        var mode=categoryMode(state,category,day),encoded=encodeURIComponent(category);
        return '<div class="category-grid-priority-item" data-category="'+encoded+'" data-day="'+day+'"'+
          ' draggable="'+(!state.locked)+'" tabindex="'+(state.locked?'-1':'0')+'"'+
          ' ondragstart="window._categoryGridDragStart(event)" ondragend="window._categoryGridDragEnd()"'+
          ' ondragover="event.preventDefault()" ondrop="window._categoryGridPriorityDrop(event)"'+
          ' onkeydown="window._categoryGridPriorityKey(event)"><strong>'+esc(category)+'</strong>'+
          '<label class="category-grid-category-mode">Concentrar <span class="toggle-switch toggle-sm">'+
          '<input type="checkbox" role="switch" data-category="'+encoded+'" data-day="'+day+'"'+
          ' onchange="window._categoryGridSetCategoryMode(this)" aria-label="Distribuir '+esc(category)+'"'+
          (mode==='spread'?' checked':'')+(state.locked?' disabled':'')+'><span class="toggle-slider"></span></span> Distribuir</label></div>';
      }).join('')+'</section>';
    }).join('')+'</div>';
  }
  window._categoryAllocationGridHtml=function(options) {
    var state=options.state,days=options.days,categories=options.categories,courtCount=options.courtCount;
    seedAutomaticCategories(state,days,categories);
    var placed=new Set(categories.filter(function(category){return days.some(function(day){return !!categoryRow(state,category,day);});}));
    var phaseState=window._phaseCallOrderState;
    var editId=(document.getElementById('edit-tournament-id') || {}).value || '';
    var sameTournament=!editId || !phaseState?.tournament?.id || String(phaseState.tournament.id)===String(editId);
    var loadedCategories=phaseState?.tournament?.combinedCategories;
    var sameCategories=!Array.isArray(loadedCategories) ||
      (loadedCategories.length===categories.length && loadedCategories.every(function(category){return categories.includes(category);}));
    var staleAutomaticPreview=automaticCategoryCourts(state) && phaseState?.tournament?.scheduleWindow?.autoCourtPriority!==true;
    var previewTiles=sameTournament && sameCategories && !staleAutomaticPreview ? (phaseState?.tiles || []).filter(function(tile){return placed.has(tile.category);}) : [];
    var previewMessage='';
    var drawn=phaseState?.locked || phaseState?.preDrawId || phaseState?.tournament?.sorteioDrawId ||
      (typeof window._tournamentHasDraw==='function' && window._tournamentHasDraw(phaseState?.tournament));
    if(placed.size && !previewTiles.length && !state.locked && !drawn && sameTournament && sameCategories && window._phaseGridSuggest){
      // O planejador lê o estado global. Executá-lo sobre uma cópia preserva a
      // agenda real durante esta prévia síncrona, inclusive baselines e touched.
      var original=window._estimatedGameHoursState;
      try {
        window._estimatedGameHoursState=JSON.parse(JSON.stringify(state));
        if(!automaticCategoryCourts(window._estimatedGameHoursState))balanceParallelCourts();
        if(Object.keys(window._estimatedGameHoursState.autoCourtsByKey || {}).length)
          window._estimatedGameHoursState.touched=true;
        var preview=window._phaseGridSuggest({quiet:true,previewOnly:true});
        if(preview?.tiles)previewTiles=preview.tiles.filter(function(tile){return placed.has(tile.category);});
        if(preview?.error)previewMessage=preview.error;
      } catch(error) {previewMessage=error.message || 'Não foi possível estimar os jogos.';}
      finally {window._estimatedGameHoursState=original;}
    } else if(!sameTournament || !sameCategories) previewMessage='Aguarde o carregamento das categorias deste torneio.';
    else if(drawn && !previewTiles.length) previewMessage='Confira a grade publicada no pré-sorteio.';
    // Falhas de prontidão esportiva pertencem à conferência do sorteio, não aos cartões da agenda.
    var capacityWarning=parallelCapacityError(state,days,categories,courtCount);
    var palette=categories.map(function(category){return '<button type="button" class="category-grid-source" draggable="'+(!state.locked)+'" data-category="'+encodeURIComponent(category)+'" ondragstart="window._categoryGridDragStart(event)" ondragend="window._categoryGridDragEnd()" onclick="window._categoryGridAdd(this)"'+(state.locked?' disabled':'')+'>⠿ '+esc(category)+'</button>';}).join('');
    var automatic=automaticCategoryCourts(state);
    return '<section class="category-grid'+(automatic?' category-grid-automatic':'')+'" aria-label="Grade de categorias por dia e horário"><h4>Grade de categorias</h4>'
      +(automatic?'':'<p>Arraste uma categoria para o dia e horário. O término é calculado pelos jogos e quadras. No pré-sorteio, confira esta mesma agenda antes de sortear.</p>')
      +(automatic?'':'<div class="category-grid-palette" aria-label="Categorias para alocar">'+palette+'</div>')
      +'<div id="category-grid-message" role="status">'+esc(capacityWarning)+'</div>'
      +(automatic?categoryStackHtml(state,days,categories):'')+'<div class="category-grid-days">'
      +days.map(function(day){
        var schedule=dayRow(state,day), start=model.minutes(schedule.startTime || '00:00'),end=model.minutes(schedule.endTime || '00:00');
        var span=Math.max(120,end-start),height=Math.max(220,span*categoryPixelsPerMinute), rows=categoryPriorityForDay(state,day,categories).map(function(category){
          var tiles=previewTiles.filter(function(tile){return tile.category===category && tile.day===day;});
          var first=tiles.length?Math.min.apply(null,tiles.map(function(tile){return model.minutes(tile.startTime);})) : null;
          var last=tiles.length?Math.max.apply(null,tiles.map(function(tile){return model.minutes(tile.startTime)+tile.duration;})) : null;
          return {category:category,row:categoryRow(state,category,day),prediction:first===null?'':clock(first)+'–'+clock(last)};
        });
        var markers=[];for(var minute=0;minute<=span;minute+=60) markers.push('<div class="category-grid-hour" data-time="'+String(Math.floor((start+minute)/60)).padStart(2,'0')+':'+String((start+minute)%60).padStart(2,'0')+'" style="top:'+minute*categoryPixelsPerMinute+'px">'+String(Math.floor((start+minute)/60)).padStart(2,'0')+':'+String((start+minute)%60).padStart(2,'0')+'</div>');
        return '<div class="category-grid-day"><h5>'+esc(formatCategoryDay(day))+' · '+esc(schedule.startTime || '—')+'–'+esc(schedule.endTime || '—')+'</h5>'
          +(automatic?'':'<details class="category-grid-scheduled-panel" data-day="'+day+'"'+(state.cardsExpandedByDay?.[day]?' open':'')+'><summary onclick="window._categoryGridToggleCards(this.parentElement,!this.parentElement.open)">'+rows.length+' categoria'+(rows.length===1?'':'s')+' na grade · '+(state.cardsExpandedByDay?.[day]?'Ocultar ajustes':'Mostrar ajustes')+'</summary><div class="category-grid-scheduled">'+rows.map(function(item){
            var selected=categoryCourtSelection(state,item.category,day,previewTiles,courtCount);
            return '<div class="category-grid-position">'+categoryCard(state,item.category,day,courtCount,days,previewTiles,selected)+'</div>';
          }).join('')+'</div></details>')
          +'<div class="category-grid-court-heads" style="--court-count:'+courtCount+'">'+Array.from({length:courtCount},function(_,index){return '<span>Quadra '+(index+1)+'</span>';}).join('')+'</div>'
          +'<div class="category-grid-lane" data-day="'+day+'" style="height:'+height+'px;--court-count:'+courtCount+'" ondragover="window._categoryGridDragOver(event)" ondragleave="window._categoryGridDragLeave(event)" ondrop="window._categoryGridDrop(event)">'
          +'<div class="category-grid-snap-guide" hidden></div>'+markers.join('')+
          categoryPhaseBlocks(previewTiles,day,start,courtCount,categories,state)+'</div></div>';
      }).join('')+'</div></section>';
  };
  function parallelCapacityError(state,days,categories,count) {
    if(automaticCategoryCourts(state))return '';
    for(var day of days) {
      var groups={};
      categories.forEach(function(category){var row=categoryRow(state,category,day);if(row)(groups[row.startTime] || (groups[row.startTime]=[])).push(category);});
      for(var time of Object.keys(groups)) {
        var names=groups[time];
        if(names.length>count) return names.length+' categorias começam às '+time+' em '+day+', mas há '+count+' quadra'+(count===1?'':'s')+'. Reduza as categorias simultâneas ou aumente as quadras.';
        var used=new Set(),unassigned=0;
        for(var category of names) {
          var key=category+'\u0000'+day;
          var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
            state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
          var selected=opening?.day===day && opening.startTime===time ? opening.courts :
            state.courtsByKey?.[key] || (state.saved?.categoryCourts || []).find(function(row){return row.category===category && row.day===day;})?.courts;
          if(!Array.isArray(selected)){unassigned++;continue;}
          for(var court of selected) {
            if(used.has(court))return 'A quadra '+court+' foi atribuída a mais de uma categoria às '+time+' em '+day+'. Ajuste as quadras antes do sorteio.';
            used.add(court);
          }
        }
        if(count-used.size<unassigned)return 'As quadras fixadas às '+time+' em '+day+' deixam '+unassigned+' categoria'+(unassigned===1?'':'s')+' sem quadra livre. Ajuste as quadras ou os horários.';
      }
    }
    return '';
  }
  window._categoryGridDragStart=function(event){
    if(window._estimatedGameHoursState?.locked)return;
    var card=event.target.closest('[data-category]');if(!card)return;
    window._categoryGridDragging={category:decodeURIComponent(card.dataset.category),day:card.dataset.day || ''};
    var preview=window._phaseGridSuggest?.({quiet:true,previewOnly:true});
    window._categoryGridDragTiles=preview?.tiles || window._phaseCallOrderState?.tiles || [];
    event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',JSON.stringify(window._categoryGridDragging));
    document.addEventListener?.('dragover',categoryGridTrackDrag,{passive:false});
  };
  window._categoryGridDragEnd=function(){window._categoryGridDragging=null;window._categoryGridDragTiles=null;
    document.removeEventListener?.('dragover',categoryGridTrackDrag);
    if(categoryGridScrollFrame)cancelAnimationFrame?.(categoryGridScrollFrame);
    categoryGridScrollFrame=0;categoryGridDragPoint=null;
    document.querySelectorAll?.('.category-grid-snap-guide').forEach(function(guide){guide.hidden=true;});};
  window._categoryGridToggleCards=function(panel,nextOpen){
    var state=window._estimatedGameHoursState;if(!state)return;
    state.cardsExpandedByDay=state.cardsExpandedByDay || {};
    state.cardsExpandedByDay[panel.dataset.day]=nextOpen;
    panel.querySelector('summary').textContent=panel.querySelectorAll('.category-grid-card').length+
      ' categoria'+(panel.querySelectorAll('.category-grid-card').length===1?'':'s')+' na grade · '+(nextOpen?'Ocultar ajustes':'Mostrar ajustes');
  };
  window._categoryGridSetAutomatic=function(input){
    var state=window._estimatedGameHoursState;if(!state || state.locked)return;
    state.autoCourtPriority=input.checked;state.touched=true;
    state.categoryPriorityByDay=state.categoryPriorityByDay || {};
    (window._estimatedGameDays?.() || []).forEach(function(day){
      if(!state.categoryPriorityByDay[day])state.categoryPriorityByDay[day]=categoryPriorityForDay(state,day,
        window._getCreateFormCategoryData?.().combinedCategories || []);
    });
    window._categoryGridRefresh();
  };
  function applyCategoryStackOrder(orders){
    var state=window._estimatedGameHoursState,days=window._estimatedGameDays?.() || [];
    if(!state || state.locked || !automaticCategoryCourts(state) || !days.length)return;
    var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
    var previous=new Map(categories.map(function(category){
      var day=days.find(function(value){return !!categoryRow(state,category,value);});
      return [category,{day:day,row:day?categoryRow(state,category,day):null}];
    }));
    state.categoryByKey=state.categoryByKey || {};
    state.categoryPriorityByDay=state.categoryPriorityByDay || {};
    days.forEach(function(day){
      var assigned=orders[day] || [];
      state.categoryPriorityByDay[day]=assigned;
      assigned.forEach(function(category){
        var old=previous.get(category),range=dayRow(state,day);
        if(old?.day && old.day!==day)state.categoryByKey[category+'\u0000'+old.day]=null;
        state.categoryByKey[category+'\u0000'+day]={category:category,day:day,
          startTime:old?.day===day ? old.row.startTime : range.startTime,
          endTime:range.endTime};
      });
    });
    state.touched=true;window._categoryGridRefresh();
  }
  window._categoryGridMovePriority=function(button,step){
    var state=window._estimatedGameHoursState,days=window._estimatedGameDays?.() || [];
    if(!state || state.locked || !automaticCategoryCourts(state))return;
    var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
    var day=button.dataset.day,order=categoryPriorityForDay(state,day,categories),category=decodeURIComponent(button.dataset.category);
    var at=order.indexOf(category),next=at+step;
    if(at<0 || next<0 || next>=order.length)return;
    order[at]=order[next];order[next]=category;
    var orders=Object.fromEntries(days.map(function(value){return [value,value===day?order:categoryPriorityForDay(state,value,categories)];}));
    applyCategoryStackOrder(orders);
  };
  window._categoryGridPriorityKey=function(event){
    if(event.target!==event.currentTarget || !['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();window._categoryGridMovePriority(event.currentTarget,event.key==='ArrowUp'?-1:1);
  };
  window._categoryGridSetCategoryMode=function(input){
    var state=window._estimatedGameHoursState;
    if(!state || state.locked || !automaticCategoryCourts(state))return;
    state.distributionByCategory=state.distributionByCategory || {};
    state.distributionByCategory[decodeURIComponent(input.dataset.category)]=input.checked?'spread':'compact';
    state.touched=true;window._categoryGridRefresh();
  };
  window._categoryGridSetAutomaticCourtLimit=function(input){
    var state=window._estimatedGameHoursState;
    if(!state || state.locked || !automaticCategoryCourts(state))return;
    var category=decodeURIComponent(input.dataset.category),limit=Number(input.value);
    var count=Number((document.getElementById('tourn-court-count') || {}).value || 0);
    if(!Number.isSafeInteger(limit) || limit<1 || limit>count)return;
    state.courtLimitsByCategory=state.courtLimitsByCategory || {};
    state.courtLimitsByCategory[category]=limit;
    state.touched=true;window._categoryGridRefresh();
  };
  window._categoryGridPriorityDay=function(input){
    var category=decodeURIComponent(input.dataset.category),day=input.dataset.day;
    var row=categoryRow(window._estimatedGameHoursState,category,day);
    putCategory(category,day,input.value,row?.startTime || dayRow(window._estimatedGameHoursState,input.value).startTime);
  };
  window._categoryGridPriorityDrop=function(event){
    event.preventDefault();
    var target=event.currentTarget,state=window._estimatedGameHoursState,source;
    if(!state || state.locked || !automaticCategoryCourts(state))return;
    try{source=JSON.parse(event.dataTransfer.getData('text/plain'));}catch(error){return;}
    var targetCategory=decodeURIComponent(target.dataset.category);
    if(!source?.category || source.category===targetCategory)return;
    var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
    var days=window._estimatedGameDays?.() || [],orders=Object.fromEntries(days.map(function(day){
      return [day,categoryPriorityForDay(state,day,categories).filter(function(category){return category!==source.category;})];
    }));
    var order=orders[target.dataset.day];if(!order)return;
    order.splice(order.indexOf(targetCategory),0,source.category);
    event.stopPropagation?.();window._categoryGridDragEnd();applyCategoryStackOrder(orders);
  };
  window._categoryGridPriorityDayDrop=function(event){
    event.preventDefault();
    if(event.target.closest?.('.category-grid-priority-item'))return;
    var state=window._estimatedGameHoursState,source;
    if(!state || state.locked || !automaticCategoryCourts(state))return;
    try{source=JSON.parse(event.dataTransfer.getData('text/plain'));}catch(error){return;}
    var days=window._estimatedGameDays?.() || [],day=event.currentTarget.dataset.day;
    if(!source?.category || !days.includes(day))return;
    var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
    var orders=Object.fromEntries(days.map(function(value){return [value,categoryPriorityForDay(state,value,categories).filter(function(category){return category!==source.category;})];}));
    orders[day].push(source.category);
    window._categoryGridDragEnd();applyCategoryStackOrder(orders);
  };
  window._categoryGridPriorityTime=function(input){
    var category=decodeURIComponent(input.dataset.category),day=input.dataset.day;
    putCategory(category,day,day,input.value);
  };
  var categoryGridDragPoint=null,categoryGridScrollFrame=0;
  function categoryGridScrollSpeed(position,min,max){
    var edge=72;
    return position<min+edge ? -Math.ceil((min+edge-position)/edge*22) :
      position>max-edge ? Math.ceil((position-(max-edge))/edge*22) : 0;
  }
  function categoryGridTrackDrag(event){
    if(!window._categoryGridDragging)return;
    categoryGridDragPoint={x:event.clientX,y:event.clientY};
    if(!categoryGridScrollFrame)categoryGridScrollFrame=requestAnimationFrame(categoryGridAutoScroll);
  }
  function categoryGridAutoScroll(){
    categoryGridScrollFrame=0;
    if(!window._categoryGridDragging || !categoryGridDragPoint)return;
    var point=categoryGridDragPoint,element=document.elementFromPoint(point.x,point.y),candidates=[];
    for(var node=element;node && node!==document.body;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight+2 && /auto|scroll/.test(getComputedStyle(node).overflowY))candidates.push(node);
    }
    var grid=document.querySelector('.category-grid');
    for(var node=grid?.parentElement;node && node!==document.body;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight+2 && /auto|scroll/.test(getComputedStyle(node).overflowY) && !candidates.includes(node))candidates.push(node);
    }
    var page=document.scrollingElement;
    if(page && page.scrollHeight>page.clientHeight+2)candidates.push(page);
    var moved=false;
    for(var scroller of candidates){
      var rect=scroller===page?{top:0,bottom:window.innerHeight}:scroller.getBoundingClientRect();
      if(point.y<rect.top-8 || point.y>rect.bottom+8)continue;
      var speed=categoryGridScrollSpeed(point.y,rect.top,rect.bottom),before=scroller.scrollTop;
      if(speed)scroller.scrollTop+=speed;
      if(scroller.scrollTop!==before){moved=true;break;}
    }
    var days=document.querySelector('.category-grid-days');
    if(days && days.scrollWidth>days.clientWidth+2){
      var rect=days.getBoundingClientRect();
      if(point.y>=rect.top && point.y<=rect.bottom){
        var speed=categoryGridScrollSpeed(point.x,rect.left,rect.right),before=days.scrollLeft;
        if(speed)days.scrollLeft+=speed;
        moved=moved || days.scrollLeft!==before;
      }
    }
    if(moved)categoryGridScrollFrame=requestAnimationFrame(categoryGridAutoScroll);
  }
  function categoryGridSnap(event,lane,source){
    var state=window._estimatedGameHoursState,day=lane.dataset.day,row=dayRow(state,day),base=model.minutes(row.startTime || '00:00');
    var raw=base+Math.max(0,Math.round((event.clientY-lane.getBoundingClientRect().top)/categoryPixelsPerMinute));
    var exact=event.target.closest?.('[data-time]')?.dataset.time;
    if(exact)raw=model.minutes(exact);
    var anchors=[{minute:base,label:'Início do dia',kind:'day'}],tiles=window._categoryGridDragTiles || window._phaseCallOrderState?.tiles || [];
    (window._getCreateFormCategoryData?.().combinedCategories || []).forEach(function(category){
      if(category===source.category)return;
      var other=categoryRow(state,category,day);if(!other)return;
      anchors.push({minute:model.minutes(other.startTime),label:'Junto com '+category,kind:'together',category:category});
      var finish=categoryFinish(category,day,tiles);
      if(finish!==null)anchors.push({minute:finish,label:'Depois de '+category,kind:'after',category:category});
    });
    var end=model.minutes(row.endTime || '00:00');
    anchors=anchors.filter(function(anchor){return anchor.minute>=base && anchor.minute<end;});
    anchors.sort(function(a,b){return Math.abs(a.minute-raw)-Math.abs(b.minute-raw) ||
      (a.kind==='day'?-1:a.kind==='after'?0:1)-(b.kind==='day'?-1:b.kind==='after'?0:1);});
    var chosen=anchors[0];
    return chosen && Math.abs(chosen.minute-raw)<=(automaticCategoryCourts(state)?4:20) ? chosen : {minute:raw,label:clock(raw),kind:'free'};
  }
  window._categoryGridDragOver=function(event){event.preventDefault();var lane=event.currentTarget,source=window._categoryGridDragging;
    if(!source)return;var snap=categoryGridSnap(event,lane,source),guide=lane.querySelector?.('.category-grid-snap-guide');
    if(!guide)return;guide.hidden=false;guide.style.top=(snap.minute-model.minutes(dayRow(window._estimatedGameHoursState,lane.dataset.day).startTime || '00:00'))*categoryPixelsPerMinute+'px';
    guide.textContent=snap.label+' · '+clock(snap.minute);
  };
  window._categoryGridDragLeave=function(event){if(event.currentTarget.contains?.(event.relatedTarget))return;
    var guide=event.currentTarget.querySelector?.('.category-grid-snap-guide');if(guide)guide.hidden=true;};
  function putCategory(category,fromDay,toDay,startTime,keepOrder,relative) {
    var state=window._estimatedGameHoursState;if(!state || state.locked || !toDay || !/^\d{2}:\d{2}$/.test(startTime))return;
    state.courtsByKey=state.courtsByKey || {};
    var target=dayRow(state,toDay),key=category+'\u0000'+toDay;
    if(fromDay && fromDay!==toDay){
      state.timingOrders=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(item){return !(item.day===fromDay && (item.before===category || item.after===category));});
      var oldKey=category+'\u0000'+fromDay;
      var ownCourts=state.courtsByKey?.[oldKey] || (state.saved?.categoryCourts || []).find(function(row){return row.category===category && row.day===fromDay;})?.courts;
      if(ownCourts?.length && !Object.prototype.hasOwnProperty.call(state.courtsByKey,key))state.courtsByKey[key]=ownCourts.slice();
      state.courtsByKey[oldKey]=null;
      if(state.autoCourtsByKey)delete state.autoCourtsByKey[oldKey];
      var opening=state.openingsByCategory?.[category] || (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
      if(opening?.day===fromDay){state.openingsByCategory=state.openingsByCategory || {};state.openingsByCategory[category]=Object.assign({},opening,{day:toDay});}
      state.categoryByKey[oldKey]=null;
    }
    state.categoryByKey[key]={category:category,day:toDay,startTime:startTime,endTime:target.endTime || state.globalEndBaseline};
    if(automaticCategoryCourts(state)){
      var names=window._getCreateFormCategoryData?.().combinedCategories || [];
      state.categoryPriorityByDay=state.categoryPriorityByDay || {};
      if(fromDay && fromDay!==toDay)state.categoryPriorityByDay[fromDay]=categoryPriorityForDay(state,fromDay,names).filter(function(name){return name!==category;});
      var current=categoryPriorityForDay(state,toDay,names).filter(function(name){return name!==category;});
      var at=relative && current.includes(relative.category) ? current.indexOf(relative.category)+(relative.after?1:0) :
        current.findIndex(function(name){return categoryRow(state,name,toDay).startTime>startTime;});
      current.splice(at<0?current.length:at,0,category);
      state.categoryPriorityByDay[toDay]=current;
    }
    var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
      state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
    if(opening && (!fromDay || opening.day===fromDay || opening.day===toDay)) {
      state.openingsByCategory=state.openingsByCategory || {};
      state.openingsByCategory[category]=Object.assign({},opening,{day:toDay,startTime:startTime});
    }
    if(!keepOrder)state.timingOrders=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(item){return !(item.after===category && item.boundary==='after_end');});
    state.touched=true;if(!automaticCategoryCourts(state))balanceParallelCourts();window._categoryGridRefresh();
  }
  window._categoryGridAfterControl=function(input) {
    var card=input.closest('.category-grid-card'),state=window._estimatedGameHoursState;
    if(!card || !state || state.locked)return;
    var category=decodeURIComponent(card.dataset.category),day=card.dataset.day,before=input.value;
    var orders=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(item){return !(item.after===category && item.boundary==='after_end');});
    if(!before){state.timingOrders=orders;state.touched=true;window._categoryGridRefresh();return;}
    if(orderWouldCycle(orders,day,before,category)){input.value='';var cycleMessage=document.getElementById('category-grid-message');if(cycleMessage)cycleMessage.textContent='Essa ordem cria um ciclo entre categorias.';return;}
    var preview=window._phaseGridSuggest?.({quiet:true,previewOnly:true});
    var finish=categoryFinish(before,day,preview?.tiles);
    if(finish===null)finish=categoryFinish(before,day,window._phaseCallOrderState?.tiles);
    var end=model.minutes(dayRow(state,day).endTime || '00:00');
    if(finish===null || finish>=end){input.value='';var message=document.getElementById('category-grid-message');if(message)message.textContent='Não há término calculado para '+before+' neste dia. Confira a configuração dos jogos e o horário final.';return;}
    state.timingOrders=orders.concat({day:day,before:before,after:category,boundary:'after_end'});
    putCategory(category,day,day,clock(finish),true);
  };
  function balanceParallelCourts() {
    var state=window._estimatedGameHoursState, count=Number((document.getElementById('tourn-court-count') || {}).value || 0);
    if(!state || automaticCategoryCourts(state) || count<2 || count>128)return;
    var auto=state.autoCourtsByKey || (state.autoCourtsByKey={});
    Object.keys(auto).forEach(function(key){delete state.courtsByKey[key];delete auto[key];});
    var categories=window._getCreateFormCategoryData?.().combinedCategories || [];
    var groups=[];
    (window._estimatedGameDays?.() || []).forEach(function(day){
      var intervals=categories.flatMap(function(category){var row=categoryRow(state,category,day);if(!row)return [];
        var first=model.minutes(row.startTime),projected=openingFinish(state,category,day,window._phaseCallOrderState?.tiles) ??
          categoryFinish(category,day,window._phaseCallOrderState?.tiles);
        var next=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(order){return order.day===day && order.before===category && order.boundary==='after_end';})
          .map(function(order){return categoryRow(state,order.after,day);}).filter(Boolean)
          .map(function(following){return model.minutes(following.startTime);});
        var fallback=next.length?Math.min(model.minutes(row.endTime),...next):model.minutes(row.endTime);
        return [{category:category,day:day,first:first,last:Math.max(first+1,projected ?? fallback)}];
      }).sort(function(a,b){return a.first-b.first || categories.indexOf(a.category)-categories.indexOf(b.category);});
      var current=[],last=0;
      intervals.forEach(function(row){if(current.length && row.first>=last){groups.push(current);current=[];}
        current.push(row);last=Math.max(last,row.last);
      });
      if(current.length)groups.push(current);
    });
    groups.forEach(function(rows){
      var reserved=new Set(),open=[];
      rows.forEach(function(row){var key=row.category+'\u0000'+row.day,opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},row.category) ?
        state.openingsByCategory[row.category] : (state.saved?.categoryOpenings || []).find(function(item){return item.category===row.category;});
        if(opening?.day===row.day && opening.startTime===clock(row.first)){
          opening.courts.forEach(function(court){reserved.add(court);});return;
        }
        var own=state.courtsByKey?.[key] ||
        (state.saved?.categoryCourts || []).find(function(item){return item.category===row.category && item.day===row.day;})?.courts;
        if(own?.length) own.forEach(function(court){reserved.add(court);});else open.push(row);
      });
      var available=Array.from({length:count},function(_,index){return index+1;}).filter(function(court){return !reserved.has(court);});
      if(!open.length)return;
      var shares=open.map(function(){return 0;});
      open.forEach(function(row,index){if(available.length>shares.reduce(function(sum,n){return sum+n;},0))shares[index]=1;});
      var remaining=available.length-shares.reduce(function(sum,n){return sum+n;},0);
      while(remaining>0){var eligible=open.map(function(row,index){return index;}).filter(function(index){return shares[index]<configuredCourtLimit(open[index].category,count);});
        if(!eligible.length)break;
        eligible.sort(function(a,b){return shares[a]-shares[b] || a-b;});shares[eligible[0]]++;remaining--;
      }
      open.forEach(function(row,index){var key=row.category+'\u0000'+row.day;
        state.courtsByKey[key]=available.splice(0,shares[index]);
        if(!state.courtsByKey[key].length) {delete state.courtsByKey[key];return;}
        if(state.courtsByKey[key].length===count){delete state.courtsByKey[key];return;}
        auto[key]=true;
      });
    });
  }
  window._categoryGridSetCourtCount=function(input) {
    var state=window._estimatedGameHoursState;if(!state || state.locked)return;
    var category=decodeURIComponent(input.dataset.category),day=input.dataset.day,key=category+'\u0000'+day;
    var count=Number(input.value),total=Number((document.getElementById('tourn-court-count') || {}).value || 0);
    if(!Number.isInteger(count) || count<1 || count>total)return;
    var peers=(window._getCreateFormCategoryData?.().combinedCategories || []).filter(function(other){
      return other!==category && categoryRow(state,other,day)?.startTime===categoryRow(state,category,day)?.startTime;
    });
    var occupied=new Set(peers.flatMap(function(other){var otherKey=other+'\u0000'+day;
      var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},other) ?
        state.openingsByCategory[other] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===other;});
      if(opening?.day===day && opening.startTime===categoryRow(state,other,day)?.startTime)return opening.courts;
      return state.autoCourtsByKey?.[otherKey] ? [] : state.courtsByKey?.[otherKey] ||
      (state.saved?.categoryCourts || []).find(function(row){return row.category===other && row.day===day;})?.courts || [];}));
    var available=Array.from({length:total},function(_,index){return index+1;}).filter(function(court){return !occupied.has(court);});
    if(available.length<count){input.value=String(Math.max(1,available.length));return;}
    state.courtsByKey=state.courtsByKey || {};
    var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
      state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
    state.courtsByKey[key]=count===total ? null : available.slice(0,count);
    if(opening?.day===day){state.openingsByCategory=state.openingsByCategory || {};
      state.openingsByCategory[category]=Object.assign({},opening,{courts:available.slice(0,count)});}
    if(state.autoCourtsByKey)delete state.autoCourtsByKey[key];
    state.touched=true;balanceParallelCourts();window._categoryGridRefresh();
  };
  window._categoryGridResizeStart=function(event) {
    if(window._estimatedGameHoursState?.locked)return;
    event.preventDefault();event.stopPropagation();
    var position=event.currentTarget.closest('.category-grid-position'),lane=event.currentTarget.closest('.category-grid-day')?.querySelector('.category-grid-lane');
    var input=position?.querySelector('.category-grid-court-count input');if(!lane || !input)return;
    var initial=Number(input.value),maximum=Number(input.max),courtWidth=lane.getBoundingClientRect().width/Number((document.getElementById('tourn-court-count') || {}).value || 1),startX=event.clientX;
    function move(pointer){var count=Math.max(1,Math.min(maximum,initial+Math.round((pointer.clientX-startX)/courtWidth)));
      input.value=String(count);input.nextElementSibling.textContent=String(count);
    }
    function finish(pointer){move(pointer);document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',finish);
      if(Number(input.value)!==initial)window._categoryGridSetCourtCount(input);
    }
    document.addEventListener('pointermove',move);document.addEventListener('pointerup',finish);
  };
  window._categoryGridDrop=function(event){
    event.preventDefault();var lane=event.currentTarget,source;
    if(window._estimatedGameHoursState?.locked)return;
    try{source=JSON.parse(event.dataTransfer.getData('text/plain'));}catch(error){return;}
    var state=window._estimatedGameHoursState,row=dayRow(state,lane.dataset.day),snap=categoryGridSnap(event,lane,source);
    if(snap.minute>=model.minutes(row.endTime || '00:00'))return;
    if(automaticCategoryCourts(state)){
      var targetBlock=event.target.closest?.('.category-grid-block');
      var targetCategory=targetBlock && decodeURIComponent(targetBlock.dataset.category);
      var relative=targetCategory && targetCategory!==source.category ?
        {category:targetCategory,after:event.clientY>=targetBlock.getBoundingClientRect().top+targetBlock.getBoundingClientRect().height/2} : null;
      window._categoryGridDragEnd();putCategory(source.category,source.day,lane.dataset.day,clock(snap.minute),false,relative);return;
    }
    var nextOrders=null;
    if(snap.kind==='after'){
      var orders=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(item){return !(item.after===source.category && item.boundary==='after_end');});
      if(orderWouldCycle(orders,lane.dataset.day,snap.category,source.category)){
        var message=document.getElementById('category-grid-message');if(message)message.textContent='Essa ordem cria um ciclo entre categorias.';
        window._categoryGridDragEnd();return;
      }
      nextOrders=orders.concat({day:lane.dataset.day,before:snap.category,after:source.category,boundary:'after_end'});
    }
    var total=Number((document.getElementById('tourn-court-count') || {}).value || 0);
    var rect=lane.getBoundingClientRect(),pointerX=Number.isFinite(event.clientX)?event.clientX:rect.left;
    var court=Math.max(1,Math.min(total,Math.floor((pointerX-rect.left)/rect.width*total)+1));
    var limit=Math.min(8,categoryCourtLimit(source.category,lane.dataset.day,window._categoryGridDragTiles || [],total));
    var peers=(window._getCreateFormCategoryData?.().combinedCategories || []).filter(function(category){
      return category!==source.category && categoryRow(state,category,lane.dataset.day)?.startTime===clock(snap.minute);
    });
    var occupied=new Set(peers.flatMap(function(category){
      var opening=Object.prototype.hasOwnProperty.call(state.openingsByCategory || {},category) ?
        state.openingsByCategory[category] : (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
      if(opening?.day===lane.dataset.day && opening.startTime===clock(snap.minute))return opening.courts;
      return state.courtsByKey?.[category+'\u0000'+lane.dataset.day] ||
        (state.saved?.categoryCourts || []).find(function(row){return row.category===category && row.day===lane.dataset.day;})?.courts || [];
    }));
    var selected=[];
    for(var candidate=court;candidate<=total && selected.length<limit && !occupied.has(candidate);candidate++)selected.push(candidate);
    if(!selected.length){
      var warning=document.getElementById('category-grid-message');if(warning)warning.textContent='A quadra '+court+' já está ocupada nesse horário. Solte a categoria numa quadra livre.';
      window._categoryGridDragEnd();return;
    }
    if(nextOrders)state.timingOrders=nextOrders;
    state.openingsByCategory=state.openingsByCategory || {};
    state.openingsByCategory[source.category]={category:source.category,day:lane.dataset.day,startTime:clock(snap.minute),courts:selected};
    state.courtsByKey=state.courtsByKey || {};
    state.courtsByKey[source.category+'\u0000'+lane.dataset.day]=selected.slice();
    if(state.autoCourtsByKey)delete state.autoCourtsByKey[source.category+'\u0000'+lane.dataset.day];
    window._categoryGridDragEnd();
    putCategory(source.category,source.day,lane.dataset.day,clock(snap.minute),snap.kind==='after');
  };
  window._categoryGridAdd=function(button){var state=window._estimatedGameHoursState,days=window._estimatedGameDays?.() || [];if(!days.length)return;var row=dayRow(state,days[0]);putCategory(decodeURIComponent(button.dataset.category),'',days[0],row.startTime);};
  window._categoryGridRemove=function(button){var card=button.closest('[data-category][data-day]'),state=window._estimatedGameHoursState;if(!card || !state || state.locked)return;var category=decodeURIComponent(card.dataset.category),day=card.dataset.day;state.categoryByKey[category+'\u0000'+day]=null;
    state.courtsByKey=state.courtsByKey || {};state.courtsByKey[category+'\u0000'+day]=null;
    if(state.autoCourtsByKey)delete state.autoCourtsByKey[category+'\u0000'+day];
    var opening=state.openingsByCategory?.[category] || (state.saved?.categoryOpenings || []).find(function(row){return row.category===category;});
    if(opening?.day===day){state.openingsByCategory=state.openingsByCategory || {};state.openingsByCategory[category]=null;}
    state.timingOrders=(state.timingOrders || state.saved?.categoryTimingOrders || []).filter(function(item){return !(item.day===day && (item.before===category || item.after===category));});
    if(state.categoryPriorityByDay?.[day])state.categoryPriorityByDay[day]=state.categoryPriorityByDay[day].filter(function(item){return item!==category;});
    state.touched=true;balanceParallelCourts();window._categoryGridRefresh();};
  window._categoryGridMoveControl=function(input){var card=input.closest('.category-grid-card');if(!card)return;var category=decodeURIComponent(card.dataset.category),day=card.dataset.day;putCategory(category,day,input.dataset.field==='day'?input.value:day,input.dataset.field==='startTime'?input.value:card.querySelector('input[data-field="startTime"]').value);};
  window._categoryGridInvalidateTiles=function(){
    var phase=window._phaseCallOrderState,editId=(document.getElementById('edit-tournament-id') || {}).value || '';
    if(!phase || phase.locked || phase.preDrawId || phase.tournament?.sorteioDrawId ||
        (typeof window._tournamentHasDraw==='function' && window._tournamentHasDraw(phase.tournament)) ||
        (editId && phase.tournament?.id && String(phase.tournament.id)!==String(editId)))return;
    phase.tiles=[];
  };
  window._categoryGridRefresh=function(){
    window._categoryGridInvalidateTiles();
    var result=window._phaseGridSuggest?.({quiet:true,categoryGrid:true});
    var state=window._estimatedGameHoursState,orders=(state?.timingOrders || state?.saved?.categoryTimingOrders || []).filter(function(row){return row.boundary==='after_end';});
    for(var pass=0;pass<6 && result?.tiles && orders.length;pass++){
      var changed=false;
      orders.forEach(function(order){var row=categoryRow(state,order.after,order.day),finish=categoryFinish(order.before,order.day,result.tiles);
        if(!row || finish===null)return;
        var end=model.minutes(dayRow(state,order.day).endTime || '00:00');
        if(finish>=end || row.startTime===clock(finish))return;
        state.categoryByKey[order.after+'\u0000'+order.day]=Object.assign({},row,{startTime:clock(finish)});
        changed=true;
      });
      if(!changed)break;
      state.touched=true;if(!automaticCategoryCourts(state))balanceParallelCourts();window._categoryGridInvalidateTiles();result=window._phaseGridSuggest?.({quiet:true,categoryGrid:true});
    }
    window._renderEstimatedGameHours?.();
    var message=document.getElementById('category-grid-message');
    if(message)message.textContent=parallelCapacityError(window._estimatedGameHoursState,window._estimatedGameDays?.() || [],window._getCreateFormCategoryData?.().combinedCategories || [],Number((document.getElementById('tourn-court-count') || {}).value || 0));
  };
  window._phaseGridSuggest = function (options) {
    options=options || {};
    var prior=window._phaseCallOrderState, failure=null;
    var message = document.getElementById('phase-grid-proposal-message');
    function fail(value) { failure={error:value}; if (message && !options.previewOnly) { message.hidden = false; message.textContent = value; } return failure; }
    var schedule = window._estimatedGameHoursState;
    if (!schedule || schedule.mode !== 'organizer') { return fail('Selecione jogos determinados pelo organizador.'); }
    var cfg = typeof window._f2GetConfig === 'function' ? window._f2GetConfig() : null;
    if (!cfg) { return fail('Defina o formato das fases.'); }
    var categoryNames = window._getCreateFormCategoryData && window._getCreateFormCategoryData().combinedCategories || [];
    var parallelError=parallelCapacityError(schedule,window._estimatedGameDays?.() || [],categoryNames,Number((document.getElementById('tourn-court-count') || {}).value || 0));
    if(parallelError)return fail(parallelError);
    var custom = !!(document.getElementById('tourn-custom-category-capacity') || {}).checked;
    var capacity = {};
    try { capacity = JSON.parse((document.getElementById('tourn-max-by-category') || {}).value || '{}'); } catch (e) {}
    var general = Number((document.getElementById('tourn-max-per-category') || {}).value);
    var dayKeys = typeof window._estimatedGameDays === 'function' ? window._estimatedGameDays() : [];
    var savedDays = schedule.saved && schedule.saved.days || [];
    var start = schedule.globalStartBaseline || '';
    var end = schedule.globalEndBaseline || '';
    var days = dayKeys.map(function (day) {
      var original = savedDays.find(function (row) { return row.day === day; }) || {};
      var changed = schedule.valuesByDay[day] || {};
      return { day:day, startTime:changed.startTime || original.startTime || start,
        endTime:changed.endTime || original.endTime || end };
    });
    var tournament = Object.assign({}, window._phaseCallOrderState && window._phaseCallOrderState.tournament || {}, {
      fmt2:cfg, combinedCategories:categoryNames, sport:(document.getElementById('select-sport') || {}).value,
      maxParticipantsByCategory:custom ? capacity : {}, maxParticipantsPerCategory:general,
      maxParticipants:Number((document.getElementById('tourn-max-participants') || {}).value),
      courtCount:Number((document.getElementById('tourn-court-count') || {}).value),
      setupScope:(document.getElementById('setup-first-round-only') || {}).checked === false ? 'every_game' : 'first_round',
      gameDuration:Number((document.getElementById('tourn-game-duration') || {}).value) || 25,
      callTime:Number((document.getElementById('tourn-call-time') || {}).value),
      warmupTime:Number((document.getElementById('tourn-warmup-time') || {}).value),
      courtNames:((document.getElementById('tourn-court-names') || {}).value || '').split(',').map(function (s) { return s.trim(); })
    });
    var result, notice=prior?.refreshNotice || '';
    try {
      var limits=Object.fromEntries((categoryNames.length?categoryNames:['']).map(function (name) {
        return [name, name ? (custom ? Number(capacity[name]) : general) : tournament.maxParticipants];
      }));
      var projection=typeof window._f2ProjectCurrentPhases==='function' ? window._f2ProjectCurrentPhases(limits) : null;
      if (projection) tournament=Object.assign({},tournament,projection.tournament,{phases:projection.phases});
      var staged=typeof window._readEstimatedGameHours==='function' ? window._readEstimatedGameHours() : null;
      if(!staged && automaticCategoryCourts(schedule) && typeof window._captureEstimatedGameHoursDraft==='function')
        staged=window._captureEstimatedGameHoursDraft();
      if (staged?.error) {return fail(staged.error);}
      tournament.scheduleWindow=Object.assign({},tournament.scheduleWindow || {},staged || {},{days:days});
      if(automaticCategoryCourts(schedule)){
        tournament.scheduleWindow.autoCourtPriority=true;
        tournament.scheduleWindow.categoryCourts=[];tournament.scheduleWindow.categoryOpenings=[];
        tournament.scheduleWindow.categoryTimingGroups=[];
        tournament.scheduleWindow.categoryTimingOrders=[];
        delete tournament.scheduleWindow.interleavedPlan;
      }
      if (staged?.days?.length) {days=staged.days;tournament.scheduleWindow.days=days;}
      if(!projection) projection=model.project(tournament,window);
      var placedCategories=categoryNames.filter(function(name){
        return days.some(function(day){return categoryRow(schedule,name,day.day);});
      });
      if(!placedCategories.length && (options.previewOnly || options.categoryGrid)){
        if(options.previewOnly)return {plan:null,tiles:[]};
        schedule.touched=true;
        window._phaseCallOrderState={tournament:tournament,plan:null,day:days[0],tiles:[],activeDay:days[0]?.day,
          locked:false,touched:true,refreshNotice:''};
        redraw(!!options.quiet);
        return {plan:null,tiles:[]};
      }
      if(placedCategories.length && placedCategories.length<categoryNames.length){
        if(!options.previewOnly){
          schedule.touched=true;
          window._phaseCallOrderState={tournament:tournament,plan:null,day:days[0],tiles:[],activeDay:days[0]?.day,
            locked:false,touched:true,refreshNotice:''};
          redraw(!!options.quiet);
          return {plan:null,tiles:[]};
        }
        var placedSet=new Set(placedCategories);
        projection=Object.assign({},projection,{
          jobs:projection.jobs.filter(function(job){return placedSet.has(job.category);}),
          capacities:projection.capacities.filter(function(_,index){return placedSet.has(categoryNames[index]);})
        });
        tournament.combinedCategories=placedCategories;
        tournament.scheduleWindow=Object.assign({},tournament.scheduleWindow,{
          categoryWindows:(tournament.scheduleWindow.categoryWindows || []).filter(function(row){return placedSet.has(row.category);}),
          categoryCourts:(tournament.scheduleWindow.categoryCourts || []).filter(function(row){return placedSet.has(row.category);}),
          categoryCourtLimits:(tournament.scheduleWindow.categoryCourtLimits || []).filter(function(row){return placedSet.has(row.category);}),
          categoryDistribution:(tournament.scheduleWindow.categoryDistribution || []).filter(function(row){return placedSet.has(row.category);}),
          categoryOpenings:(tournament.scheduleWindow.categoryOpenings || []).filter(function(row){return placedSet.has(row.category);}),
          categoryPriority:(tournament.scheduleWindow.categoryPriority || []).map(function(row){return {day:row.day,categories:row.categories.filter(function(category){return placedSet.has(category);})};}),
          categoryAllocation:(tournament.scheduleWindow.categoryAllocation || []).filter(function(row){return days.some(function(day){return day.day===row.day;});}),
          categoryTimingGroups:[],categoryTimingOrders:[]
        });
        delete tournament.scheduleWindow.interleavedPlan;
      }
      var activePlan=automaticCategoryCourts(schedule) || placedCategories.length && placedCategories.length<categoryNames.length ? null : window._phaseCallOrderState?.plan;
      if(options.onlyIfStale && activePlan?.schema===2 && activePlan.schedulePolicyVersion!==1) {
        try {model.assertPlan(tournament,model.toPlan(activePlan,prior.tiles),days,window);return null;}
        catch(error) {return fail('A grade histórica precisa de revisão. Peça uma nova proposta explicitamente para substituir os horários salvos. '+error.message);}
      }
      if(options.onlyIfStale && activePlan?.timingVersion===2) {
        try {model.assertPlan(tournament,model.toPlan(activePlan,prior.tiles),days,window);return null;} catch(error) {}
      }
      if (activePlan?.groupAssignments) {
        var jobs=projection?.jobs || model.project(tournament,window).jobs;
        if(activePlan.groupAssignments.length && !assignmentsCompatible(activePlan.groupAssignments,jobs,tournament.courtCount)) {
          delete tournament.scheduleWindow.interleavedPlan;
          notice='A configuração dos grupos mudou; a proposta foi recalculada e os ajustes anteriores de horários e quadras foram substituídos.';
        } else tournament.scheduleWindow.interleavedPlan=activePlan;
      }
      if(options.onlyIfStale && !notice) notice='Proposta atualizada; os ajustes anteriores de horários foram recalculados.';
      result=model.suggestProjected(tournament,days,window,projection);
    } catch(error) {return fail(error.message);}
    if (result.error) return fail(result.error);
    if (options.previewOnly) return result;
    schedule.touched = true;
    window._phaseCallOrderState = { tournament:tournament, plan:result.plan, day:days[0], tiles:result.tiles,
      activeDay:days[0].day, locked:false, touched:true,refreshNotice:notice };
    redraw(!!options.quiet);
    if(!options.quiet) window._openPhaseGridEditor();
    return result;
  };
  window._phaseGridCategoryAlternationChanged=function() {
    var state=window._phaseCallOrderState;
    if(!state?.locked) return window._phaseGridRefreshDraft(true);
    if(state.preDrawId || state.tournament?.sorteioDrawId || window._tournamentHasDraw?.(state.tournament)) return null;
    var t=state.tournament, limits=t.maxParticipantsByCategory || {};
    var projection=window._f2ProjectCurrentPhases?.(limits);
    if(!projection) return null;
    var effective=Object.assign({},t,{fmt2:projection.cfg || projection.tournament.fmt2,phases:projection.phases});
    var result=model.suggestProjected(effective,daysOf(state),window);
    if(result.error) {showError(result.error);return result;}
    state.tournament=effective;state.plan=result.plan;state.tiles=result.tiles;
    // A mudança de modo é salva pelo endpoint; os controles de geometria continuam bloqueados.
    state.touched=false;
    redraw(true);return result;
  };
  window._phaseGridRefreshDraft=function(force) {
    var state=window._phaseCallOrderState;
    if(window._estimatedGameHoursState?.mode!=='organizer') return null;
    if(!state?.plan || state.locked || state.preDrawId || state.tournament?.sorteioDrawId || window._tournamentHasDraw?.(state.tournament)) return null;
    if(dragging && !force){refreshPending=true;return null;}
    return window._phaseGridSuggest({quiet:true,onlyIfStale:true});
  };
  window._phaseGridDragEnd=function(){dragging=false;if(refreshPending){refreshPending=false;window._phaseGridRefreshDraft();}};
  window._openPhaseGridEditor = function () {
    var state = window._phaseCallOrderState;
    if (!state || !state.plan || !state.tiles.length) return;
    if (overlayOpen && overlay()) return;
    if (overlayOpen) window._closePhaseGridEditor();
    previousFocus = document.activeElement;
    previousBodyOverflow = document.body.style.overflow;
    var root = document.createElement('div');
    root.id = 'phase-grid-overlay';
    document.body.appendChild(root);
    document.body.style.overflow = 'hidden';
    overlayOpen = true;
    redraw(false);
    var close = root.querySelector('.phase-grid-close');
    if (close) close.focus({ preventScroll:true });
  };
  window._closePhaseGridEditor = function (resultReady) {
    window._phaseGridDragEnd();
    if (window._phaseCallOrderState && window._phaseCallOrderState.saving) return;
    var root = overlay(); if (root) root.remove();
    overlayOpen = false;
    document.body.style.overflow = previousBodyOverflow;
    var state = window._phaseCallOrderState; if (state) {state.selectedId = null;delete state.assignmentDraft;}
    if (state && state.preDrawId) {
      var mount = document.getElementById('phase-grid-predraw-mount'); if (mount) mount.remove();
      window._phaseCallOrderState = preDrawPreviousState;
      preDrawPreviousState = null;
    }
    if (!resultReady && previousFocus && previousFocus.isConnected) previousFocus.focus({ preventScroll:true });
  };
  window._openMonarchPreDrawReview = function (tId) {
    var tournament = typeof window._findTournamentById === 'function' && window._findTournamentById(tId);
    var plan = tournament && tournament.scheduleWindow && tournament.scheduleWindow.interleavedPlan;
    var days = tournament && tournament.scheduleWindow && tournament.scheduleWindow.days;
    if (!tournament || Number(tournament.currentPhaseIndex || 0)>0 || window._tournamentHasDraw?.(tournament)) return false;
    var configured=tournament.scheduleWindow?.categoryWindows || [];
    if(configured.length && (tournament.combinedCategories || []).some(function(category){
      return !configured.some(function(row){return row.category===category;});
    })){
      window.showAlertDialog?.('Conclua a grade antes do sorteio','Coloque todas as categorias na grade e salve a configuração.',null,{type:'warning'});
      return false;
    }
    if (tournament.editorDraftV1) {
      var issues=tournament.editorDraftV1.issues || [];
      var advice=issues.includes('group_cross_incomplete')
        ? 'Para “Cruzar grupos”, ative a classificatória em duplas com rodízio, classifique por grupo e use uma chave simples com duplas pela colocação; ou escolha outro tipo de sorteio.'
        : issues.includes('schedule_incomplete')
          ? 'Revise datas, horários, quadras e sorteios automáticos na edição do torneio.'
          : 'Revise as categorias, vagas e fases na edição do torneio.';
      window.showAlertDialog?.('Conclua a configuração antes do sorteio',advice+' Depois salve e volte a esta grade.',null,{type:'warning'});
      return false;
    }
    var draft;
    if (!plan && datedOrganizer(tournament)) {
      draft=model.suggestProjected(tournament,days,window);
      if (draft.error) {
        window.showAlertDialog?.('Confira a grade antes do sorteio',draft.error,null,{type:'warning'});
        return false;
      }
      plan=draft.plan;
    }
    if (!plan || !Array.isArray(plan.blocks) || !plan.blocks.length || !Array.isArray(days) || !days.length) {
      if (typeof window.showAlertDialog === 'function') window.showAlertDialog('Grade de jogos ausente',
        'Configure as categorias, vagas, quadras e horários na edição do torneio antes de sortear.', null, { type:'warning' });
      return false;
    }
    if (overlayOpen) window._closePhaseGridEditor();
    preDrawPreviousState = window._phaseCallOrderState;
    var mount = document.createElement('div'); mount.id = 'phase-grid-predraw-mount'; mount.hidden = true;
    document.body.appendChild(mount);
    window._phaseCallOrderState = { tournament:tournament, plan:plan, day:days[0], activeDay:days[0].day,
      tiles:draft ? draft.tiles : model.expand(plan,tournament), locked:false, touched:!!draft, preDrawId:String(tId) };
    window._openPhaseGridEditor();
    return true;
  };
  window._phaseGridSaveAndDraw = async function () {
    var state = window._phaseCallOrderState;
    if (!state || !state.preDrawId || state.saving || state.preflightBusy || state.presetBusy) return;
    if (state.tournament?.editorDraftV1) {
      showError('Há alterações de configuração pendentes. Conclua os ajustes na edição do torneio e salve antes de sortear.');
      return;
    }
    if (state.assignmentDraft) {showError(tr('pending','Aplique ou cancele a distribuição antes de sortear.'));return;}
    var reviews=model.categoryCutReview?.(state.tournament,{jobs:state.tiles}) || [];
    var reviewedPlan=state.touched ? model.toPlan(state.plan,state.tiles) : state.plan;
    var ambiguousIdentity=false;
    var reviewStamp=reviews.length ? model.categoryCutReviewStamp(state.tournament,reviewedPlan,window,
      function () { ambiguousIdentity=true; }) : null;
    if (reviews.length && !reviewStamp) {
      showError(ambiguousIdentity
        ? tr('cutDuplicateName','Há nomes repetidos no elenco. Identifique cada inscrição na mesma categoria antes de sortear.')
        : tr('cutRefresh','Recarregue o elenco e confira os classificados por categoria.'));
      return;
    }
    if (state.plan.schedulePolicyVersion===1) {
      var capacity=model.assessCapacity(state.tiles,state.plan,daysOf(state),state.tournament);
      if(!capacity.feasible) {showError('A agenda não cumpre as faixas ou o alinhamento escolhidos. Revise a proposta antes de sortear.');return;}
    }
    // Caso inequívoco: primeiro sorteio estrutural de torneio cobrado, ainda sem
    // cotação nem quitação. A regra final continua na Function; qualquer resposta
    // ambígua ou indisponível segue para ela, sem falso bloqueio no cliente.
    var button = document.getElementById('phase-grid-draw-button');
    state.drawButtonStyle = button ? { filter:button.style.filter, cursor:button.style.cursor,
      opacity:button.style.opacity, disabled:button.disabled } : null;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.style.filter = 'grayscale(0.9) brightness(0.82)';
      button.style.cursor = 'wait';
      button.style.opacity = '0.85';
    }
    var progress = document.getElementById('phase-grid-draw-progress');
    if (!progress) {
      progress = document.createElement('div');
      progress.id = 'phase-grid-draw-progress';
      progress.setAttribute('role', 'status'); progress.setAttribute('aria-live', 'polite');
      progress.innerHTML = '<span class="phase-grid-progress-spinner" aria-hidden="true"></span><strong data-phase-grid-progress-label>Sorteando…</strong>';
      document.body.appendChild(progress);
    }
    state.preflightBusy = true;
    try {
      var feeDb = window.FirestoreDB, feeResult = null, feeTimer;
      if (feeDb && typeof feeDb._callFn === 'function' &&
          !(typeof feeDb._ehSandbox === 'function' && feeDb._ehSandbox(state.preDrawId)) &&
          !(typeof window._tournamentHasDraw === 'function' && window._tournamentHasDraw(state.tournament))) {
        try {
          feeResult = await Promise.race([
            feeDb._callFn('getTournamentFeeStatus', { tournamentId:state.preDrawId }),
            new Promise(function (_, reject) { feeTimer = window.setTimeout(function () { reject(new Error('timeout')); }, 3500); })
          ]);
        } catch (_) { /* sem prévia financeira: o servidor decide */ }
        finally { if (feeTimer) window.clearTimeout(feeTimer); }
      }
      if (feeResult && !feeResult.sandbox && !feeResult.legacy && feeResult.contract?.schema === 1 &&
          feeResult.feeExempt === false && !feeResult.quote && !feeResult.settlement) {
        _phaseGridClearDrawIndicator(state);
        showError('Sorteio não iniciado: a taxa do torneio ainda não foi calculada nem quitada. Abra “Taxa do torneio” para regularizar.');
        var message = document.getElementById('phase-grid-message');
        if (message && typeof window._openTournamentFeeModal === 'function') {
          var feeButton = document.createElement('button');
          feeButton.type = 'button'; feeButton.className = 'btn btn-secondary';
          feeButton.textContent = 'Abrir Taxa do torneio';
          feeButton.onclick = function () { window._openTournamentFeeModal(state.preDrawId); };
          message.appendChild(document.createTextNode(' ')); message.appendChild(feeButton);
        }
        return;
      }
    } catch (cause) {
      _phaseGridClearDrawIndicator(state);
      showError('Sorteio não iniciado: ' + (cause && cause.message || String(cause)));
      return;
    } finally { state.preflightBusy = false; }
    state.saving = true;
    try {
      // Cede dois quadros para pintar o progresso, com saída em abas suspensas.
      if (typeof window.requestAnimationFrame === 'function') await new Promise(function (resolve) {
        var finished = false, fallback;
        var done = function () {
          if (finished) return;
          finished = true;
          if (fallback && typeof window.clearTimeout === 'function') window.clearTimeout(fallback);
          resolve();
        };
        if (typeof window.setTimeout === 'function') fallback = window.setTimeout(done, 150);
        window.requestAnimationFrame(function () { window.requestAnimationFrame(done); });
      });
      var error = model.validate(state.tiles, state.plan, daysOf(state));
      if (error) throw new Error(error);
      if (state.touched) {
        var plan = reviewedPlan;
        plan.editorVersion = state.plan.editorVersion || 2;
        var db = window.FirestoreDB;
        if (!db || typeof db._callFn !== 'function') throw new Error('Serviço de gravação indisponível.');
        var result = await db._callFn('updateTournamentConfiguration', {
          tournamentId:state.preDrawId, sandbox:db._ehSandbox(state.preDrawId),
          patch:{ scheduleWindow:{interleavedPlan:plan} }
        });
        if (!result || result.ok !== true) throw new Error(result && result.message || 'A grade não foi salva.');
        state.tournament.scheduleWindow.interleavedPlan = plan;
      }
      var id = state.preDrawId;
      window._monarchDrawReviewApproved = window._monarchDrawReviewApproved || {};
      window._monarchDrawReviewApproved[id] = reviewStamp || true;
      window.generateDrawFunction(id);
      // A função de sorteio cria o indicador global após as guardas. Preserve o
      // indicador da grade até a substituição para não deixar um intervalo vazio.
      if (document.getElementById('sp-global-loading')) {
        var drawProgress = document.getElementById('phase-grid-draw-progress');
        if (drawProgress) drawProgress.remove();
      }
    } catch (cause) {
      window._phaseGridDrawFinished(state.preDrawId, cause && cause.message || String(cause));
    }
  };
  function _phaseGridClearDrawIndicator(state) {
    var progress = document.getElementById('phase-grid-draw-progress');
    if (progress) progress.remove();
    var button = document.getElementById('phase-grid-draw-button');
    if (button) {
      button.removeAttribute('aria-busy');
      var style = state.drawButtonStyle || {};
      button.disabled = !!style.disabled;
      button.style.filter = style.filter || '';
      button.style.cursor = style.cursor || '';
      button.style.opacity = style.opacity || '';
    }
    state.drawButtonStyle = null;
  }
  window._phaseGridDrawFinished = function (tId, error) {
    var state = window._phaseCallOrderState;
    if (!state || String(state.preDrawId || '') !== String(tId)) return;
    _phaseGridClearDrawIndicator(state);
    if (!state.saving) return;
    state.saving = false;
    if (error) {
      showError('Sorteio não concluído: ' + error);
      return;
    }
    window._closePhaseGridEditor(true);
  };
  document.addEventListener('keydown', function (event) {
    if (overlayOpen && event.key === 'Escape') { event.preventDefault(); window._closePhaseGridEditor(); }
  });
  window._phaseGridDay = function (day) {
    var state = window._phaseCallOrderState; if (!state || !displayDays(state).some(function (d) { return d.day === day; })) return;
    state.activeDay = day; redraw(false);
  };
  window._phaseGridDragStart = function (event, id) {
    var state = window._phaseCallOrderState;
    if (!state || state.locked || !state.tiles.some(function (tile) { return tile.id === id; })) { event.preventDefault(); return; }
    dragging=true;
    event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move';
  };
  window._phaseGridDrop = function (event, court) {
    event.preventDefault(); event.stopPropagation();
    dragging=false;
    var state = window._phaseCallOrderState, id = event.dataTransfer.getData('text/plain');
    if (!state || !state.tiles.some(function (tile) { return tile.id === id; })) {window._phaseGridDragEnd();return;}
    var target = position(event, court);
    var hovered = event.target && event.target.closest && event.target.closest('[data-tile-id]');
    applyMove(id, target.court, target.startTime, null,
      hovered && hovered.getAttribute('data-tile-id') !== id ? hovered.getAttribute('data-tile-id') : null);
    window._phaseGridDragEnd();
  };
  window._phaseGridDropDay = function (event, destination) {
    event.preventDefault(); event.stopPropagation();
    dragging=false;
    var state = window._phaseCallOrderState, id = event.dataTransfer.getData('text/plain');
    var tile = state && state.tiles.find(function (candidate) { return candidate.id === id; });
    var day = state && displayDays(state).find(function (candidate) { return candidate.day === destination; });
    if (!tile || !day || state.locked) {window._phaseGridDragEnd();return;}
    var start = Math.max(model.minutes(tile.startTime), model.minutes(day.startTime));
    applyMove(id, tile.court, model.clock(start), destination);
    window._phaseGridDragEnd();
  };
  window._phaseGridKey = function (event, id) {
    var state = window._phaseCallOrderState, tile = state && state.tiles.find(function (t) { return t.id === id; });
    if (!tile) return;
    var step = { ArrowUp:[0,-5], ArrowDown:[0,5], ArrowLeft:[-1,0], ArrowRight:[1,0] }[event.key];
    if (!step) return;
    event.preventDefault();
    applyMove(id, tile.court + step[0], model.clock(model.minutes(tile.startTime) + step[1]));
    var focus = gridRoot().querySelector('[data-tile-id="' + id + '"]'); if (focus) focus.focus({ preventScroll:true });
  };
  window._phaseGridPreset = function (mode) {
    var state = window._phaseCallOrderState; if (!state || state.locked) return;
    var result = model.preset(state.tiles, state.plan, daysOf(state), mode);
    if (result.error) { showError(result.error); return; }
    state.tiles = result.tiles; state.touched = true; state.selectedId = null; state.gridWarning = null; redraw(true);
  };
  window._readPhaseGridPlan = function () {
    var state = window._phaseCallOrderState;
    if (!state || !state.touched || state.locked || !state.plan || window._estimatedGameHoursState?.mode!=='organizer') return null;
    var refreshed=window._phaseGridRefreshDraft(true);
    if(refreshed?.error) return refreshed;
    state = window._phaseCallOrderState;
    if (!state || !state.touched || state.locked || !state.plan) return null;
    var error = model.validate(state.tiles, state.plan, daysOf(state));
    if (error) return { error:error };
    var result = model.toPlan(state.plan, state.tiles);
    result.editorVersion = state.plan.editorVersion || 2;
    return result;
  };
})();
