(function () {
  'use strict';
  var esc = function (value) { return window._safeHtml ? window._safeHtml(String(value == null ? '' : value)) : String(value == null ? '' : value); };
  function matches(t) { return window._collectAllMatches ? window._collectAllMatches(t) : (t.matches || []); }
  function drawn(t) { return !!(t && (t.matches && t.matches.length || t._hasDrawnBracket)); }
  function groupNumber(m) {
    if (m.groupIdx != null && Number.isFinite(Number(m.groupIdx))) return Number(m.groupIdx) + 1;
    if (m.groupNumber != null && Number.isFinite(Number(m.groupNumber))) return Number(m.groupNumber);
    if (m.monarchGroup != null && Number.isFinite(Number(m.monarchGroup))) return Number(m.monarchGroup);
    return 0;
  }
  function blockKey(m) {
    return window.ScoreplaceEffectiveScheduleSlot.reservationKey(m);
  }
  function immutable(m) {
    return !!(window.ScoreplaceEffectiveScheduleSlot && window.ScoreplaceEffectiveScheduleSlot.immutable(m));
  }
  function dateInput(value) {
    var d = new Date(value || '');
    if (!Number.isFinite(d.getTime())) return '';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function blocksFromMatches(t) {
    var grouped = new Map();
    matches(t).filter(function (m) { return m && !m.isBye && !m.isSitOut; }).forEach(function (m) {
      var key = blockKey(m), group = grouped.get(key);
      if (!group) {
        group = { key:key, phaseIndex:Number(m.phaseIndex || 0), category:String(m.category || ''), groupNumber:groupNumber(m),
          kind:Number(m.phaseIndex || 0) === 0 ? 'groups' : 'elimination', matches:[], baseStartAt:m.scheduledAt || '', court:m.scheduledCourt || m.court || '' };
        grouped.set(key, group);
      }
      group.matches.push(m);
      if (m.scheduledAt && (!group.baseStartAt || Date.parse(m.scheduledAt) < Date.parse(group.baseStartAt))) group.baseStartAt=m.scheduledAt;
      if (!group.court) group.court=m.scheduledCourt || m.court || '';
    });
    return Array.from(grouped.values()).map(function (b) {
      b.matches.sort(function (a, c) { return (Number(a.scheduledGameNumber || a._gameNum || 0) - Number(c.scheduledGameNumber || c._gameNum || 0)) || String(a.id).localeCompare(String(c.id)); });
      b.courts=Array.from(new Set(b.matches.map(function(m){return String(m.scheduledCourt || m.court || '');}).filter(Boolean)));
      b.mutableMatches=b.matches.filter(function (m) { return !immutable(m); });
      b.baseGameNumber=b.matches.reduce(function(min,m){var n=Number(m.scheduledGameNumber || m._gameNum || 0);return n>0?Math.min(min,n):min;},Infinity);
      var starts=b.matches.map(function (m) { return Date.parse(m.scheduledAt || ''); }).filter(Number.isFinite);
      var pendingStarts=b.mutableMatches.map(function (m) { return Date.parse(m.scheduledAt || ''); }).filter(Number.isFinite);
      b.baseStartAt=starts.length ? new Date(Math.min.apply(null,starts)).toISOString() : b.baseStartAt;
      b.firstMutableAt=pendingStarts.length ? new Date(Math.min.apply(null,pendingStarts)).toISOString() : '';
      b.durationMinutes=Math.max(30, (Number(t.gameDuration)||30) + (Number(t.callTime)||0) + (Number(t.warmupTime)||0));
      b.durationMinutes=b.mutableMatches.reduce(function (max,m) {
        var at=Date.parse(m.scheduledAt || ''); return Number.isFinite(at) && b.firstMutableAt
          ? Math.max(max,Math.round((at-Date.parse(b.firstMutableAt))/60000)+b.durationMinutes) : max;
      },b.durationMinutes);
      b.label = b.category + (b.groupNumber ? ' · Grupo ' + b.groupNumber : ' · Eliminatória') + (b.phaseIndex ? ' · Fase ' + (b.phaseIndex + 1) : '');
      return b;
    });
  }
  function blocksBeforeDraw(t, courts) {
    var model = window.ScoreplacePhaseGridPlan;
    var plan = t.scheduleWindow && t.scheduleWindow.interleavedPlan;
    if (!model || !plan || (plan.schema !== 1 && plan.schema !== 2)) return {rows:[], omitted:0};
    try {
      var expanded = model.expand(plan, t);
      var reservations = expanded.filter(function (tile) {
        var day = new Date(tile.day + 'T00:00:00Z');
        return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === tile.day &&
          Number.isFinite(model.minutes(tile.startTime)) && Number.isFinite(tile.duration) && tile.duration > 0 &&
          (plan.schema === 1 || (Number.isSafeInteger(tile.games) && tile.games > 0));
      });
      var numbers = model.numbered(reservations, plan);
      var eliminationLabels = model.eliminationLabels(reservations.map(function (tile) {
        return Object.assign({}, tile, {category:JSON.stringify([tile.phaseIndex, tile.category]), round:Number(tile.round) || 0});
      }));
      var omitted = expanded.length - reservations.length;
      var rows = reservations.flatMap(function (tile) {
        var lane = Number.isInteger(tile.court) ? tile.court - 1 : courts.indexOf(tile.court);
        if (lane < 0 || lane >= courts.length) { omitted++; return []; }
        var category = String(tile.category || tile.assignment?.category || '');
        var phaseIndex = Number(tile.phaseIndex ?? (tile.kind === 'groups' ? 0 : 1));
        var group = tile.assignment?.label || model.groupLabel(tile);
        var stage = tile.kind === 'groups' ? (/^Grupo /.test(group) ? group : 'Grupo ' + group) :
          (plan.schema === 2 ? eliminationLabels[tile.id] : 'Eliminatória');
        var label = [category, stage, phaseIndex ? 'Fase ' + (phaseIndex + 1) : '',
          tile.kind === 'groups' && tile.round > 0 ? 'Rodada ' + tile.round : ''].filter(Boolean).join(' · ');
        var day = new Date(tile.day + 'T00:00:00Z');
        var start = model.minutes(tile.startTime);
        var remaining = tile.duration;
        var segments = [];
        while (remaining > 0) {
          var date = day.toISOString().slice(0,10);
          var duration = Math.min(remaining, 1440 - start);
          if (duration <= 0 || remaining - duration === remaining) { omitted++; return []; }
          segments.push({
            key:tile.id + ':' + date, phaseIndex:phaseIndex, category:category, kind:tile.kind,
            matches:[], baseGameNumber:numbers[tile.id], durationMinutes:duration, endTime:model.clock(start + duration),
            baseStartAt:date + 'T' + model.clock(start) + ':00', court:courts[lane], lane:lane,
            label:label + (segments.length ? ' · Continuação' : '')
          });
          remaining -= duration;
          start = 0;
          day.setUTCDate(day.getUTCDate() + 1);
        }
        return segments;
      });
      return {rows:rows, omitted:omitted};
    } catch (e) { return {rows:[], omitted:0}; }
  }
  function revision(t) { return Number(t.organizerDistributionRevision || 0); }
  function error(message) { if (window._showToast) window._showToast(message, 'error'); else window.alert(message); }
  function success(message) { if (window._showToast) window._showToast(message, 'success'); }
  var pendingOpen = null;
  var confirmation = null;
  function openDialog(dialog) {
    dialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab') return;
      var items = dialog.querySelectorAll('button:not(:disabled), [tabindex="0"]');
      var first = items[0], last = items[items.length - 1];
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    });
    document.body.appendChild(dialog);
    dialog.showModal();
  }
  function removeDialog(dialog) {
    if (!dialog) return;
    dialog.close();
    dialog.remove();
  }
  function closeConfirmation() {
    var dialog = confirmation;
    confirmation = null;
    removeDialog(dialog);
  }
  window._closeOrganizerDistribution = function () {
    pendingOpen = null;
    closeConfirmation();
    removeDialog(document.getElementById('sp-organizer-distribution'));
    ['_organizerDistributionSelectDay','_organizerDistributionDragStart','_organizerDistributionDragEnd',
      '_organizerDistributionDrop','_organizerDistributionDropDay','_organizerDistributionKey'].forEach(function (key) { delete window[key]; });
  };
  window._openOrganizerDistribution = function (tId) {
    var t = window._findTournamentById && window._findTournamentById(tId);
    if (!t || !window._souOrganizador || !window._souOrganizador(t)) { error('Somente a organização pode consultar esta distribuição.'); return; }
    if (typeof window._ensureTournamentLoaded === 'function') {
      var request = {};
      pendingOpen = request;
      window._ensureTournamentLoaded(String(tId), function (fresh) {
        if (pendingOpen !== request) return;
        pendingOpen = null;
        if (!fresh) { error('Não consegui carregar a distribuição. Atualize o torneio e tente novamente.'); return; }
        render(fresh);
      }, true);
    } else render(t);
  };
  function render(t, draftSeed) {
    window._closeOrganizerDistribution();
    var hasDraw = drawn(t);
    var names = Array.isArray(t.courtNames) ? t.courtNames : [];
    var courtCount = hasDraw && names.length ? names.length : Math.max(1, names.length, Number(t.courtCount) ||
      (!hasDraw && Number(t.scheduleWindow?.interleavedPlan?.courts)) || 1);
    var courts = hasDraw && names.length ? names.map(String) : Array.from({length:courtCount}, function (_, index) {
      return String(names[index] || 'Quadra ' + (index + 1));
    });
    var preview = hasDraw ? null : blocksBeforeDraw(t, courts);
    var rows = hasDraw ? blocksFromMatches(t) : preview.rows;
    var finished = t.status === 'finished' || t._finished === true ||
      (typeof window._tournamentResultsComplete === 'function' && window._tournamentResultsComplete(t));
    var editable = hasDraw && rows.length > 0 && !finished;
    var dropHandlers = editable ? ' ondragover="event.preventDefault()"' : '';
    var override = (hasDraw && t.organizerDistributionOverride) || {}, overrides = new Map((override.blocks || []).map(function (b) { return [String(b.key),b]; }));
    rows.sort(function(a,b){var ta=Date.parse(a.baseStartAt||''),tb=Date.parse(b.baseStartAt||'');return Number(a.baseGameNumber||Infinity)-Number(b.baseGameNumber||Infinity)||(Number.isFinite(ta)?ta:Infinity)-(Number.isFinite(tb)?tb:Infinity)||a.label.localeCompare(b.label);});
    rows.forEach(function (row, index) {
      var saved=overrides.get(row.key) || {};
      var draft=hasDraw && draftSeed && draftSeed.get(row.key) || {};
      row.order=Number(saved.order == null ? index : saved.order);
      row.startAt=saved.startAt || row.baseStartAt;
      row.court=saved.court || row.court;
      if (draft.order != null) row.order=draft.order;
      if (draft.startAt) row.startAt=draft.startAt;
      if (draft.court) row.court=draft.court;
    });
    rows.sort(function (a,b) { return a.order-b.order || Date.parse(a.baseStartAt||'')-Date.parse(b.baseStartAt||'') || Number(a.baseGameNumber||Infinity)-Number(b.baseGameNumber||Infinity) || a.label.localeCompare(b.label); });
    rows.forEach(function (row,index) { row.order=index; });
    var shell=document.createElement('dialog');
    shell.id='sp-organizer-distribution';
    shell.setAttribute('aria-labelledby','sp-organizer-distribution-title');
    shell.addEventListener('cancel', function (event) {
      event.preventDefault();
      window._closeOrganizerDistribution();
    });
    function currentStart(row) {
      var original=Date.parse(row.baseStartAt||''), selected=Date.parse(row.startAt||'');
      return Number.isFinite(original)&&Number.isFinite(selected)?selected:Date.parse(row.firstMutableAt||'');
    }
    function localDay(value) {
      var d=new Date(value); if(!Number.isFinite(d.getTime())) return '';
      return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    }
    function timeOf(value) { var d=new Date(value);return d.getHours()*60+d.getMinutes(); }
    // A grade histórica inclui os jogos já travados. A duração usada para
    // movimentar reservas futuras continua sendo calculada separadamente.
    function displayDuration(row) {
      if (!hasDraw || !row.mutableMatches || row.mutableMatches.length || row.matches.length < 2 ||
          row.courts.length !== 1 || row.court !== row.courts[0]) return row.durationMinutes;
      var gameMinutes = Number(t.gameDuration) || 30;
      var maxInterval = (gameMinutes + (Number(t.callTime) || 0) + (Number(t.warmupTime) || 0)) * 60000;
      if (!Number.isFinite(gameMinutes) || gameMinutes <= 0 || !Number.isFinite(maxInterval)) return row.durationMinutes;
      var starts = row.matches.map(function (match) { return Date.parse(match.scheduledAt || ''); })
        .sort(function (left, right) { return left - right; });
      var day = localDay(starts[0]);
      var contiguous = day && starts.every(function (start, index) {
        if (localDay(start) !== day) return false;
        if (!index) return true;
        var gap = start - starts[index - 1];
        return gap > 0 && gap <= maxInterval;
      });
      return contiguous ? (starts[starts.length - 1] - starts[0]) / 60000 + gameMinutes : row.durationMinutes;
    }
    function localIso(day,minutes) {
      var parts=String(day||'').split('-').map(Number),d=new Date(parts[0],parts[1]-1,parts[2],Math.floor(minutes/60),minutes%60,0,0);
      return Number.isFinite(d.getTime())?d.toISOString():'';
    }
    var days=Array.from(new Set(rows.map(function(row){return localDay(row.firstMutableAt||row.startAt||row.baseStartAt);}).filter(Boolean))).sort();
    var activeDay=hasDraw&&draftSeed&&draftSeed.activeDay&&days.includes(draftSeed.activeDay)?draftSeed.activeDay:days[0]||'';
    rows.forEach(function(row,index){row.order=Number.isFinite(Number(row.order))?Number(row.order):index;});
    function boardHtml() {
      var placed=rows.map(function(row,index){
        var at=currentStart(row), base=Date.parse(row.baseStartAt||''), first=Date.parse(row.firstMutableAt||row.baseStartAt||'');
        var futureAt=Number.isFinite(at)&&Number.isFinite(base)&&Number.isFinite(first)?at+(first-base):first;
        return {row:row,index:index,at:futureAt,day:localDay(futureAt),duration:displayDuration(row)};
      });
      var selected=placed.filter(function(item){return item.day&&item.day===activeDay;});
      var min=selected.length?Math.min.apply(null,selected.map(function(item){return timeOf(item.at);})):8*60;
      var max=selected.length?Math.max.apply(null,selected.map(function(item){return timeOf(item.at)+(Number(item.duration)||60);})):18*60;
      min=Math.max(0,Math.floor(min/60)*60);max=Math.min(1440,Math.ceil(max/60)*60);if(max-min<120)max=Math.min(1440,min+120);
      var pxPerMinute=2,height=Math.max(240,(max-min)*pxPerMinute),columns=Math.max(1,courts.length);
      var marks=[];for(var minute=min;minute<=max;minute+=60)marks.push(minute);
      var timeLabels=marks.map(function(minute){return '<span class="phase-grid-hour" style="top:'+Math.min(height-2,(minute-min)*pxPerMinute)+'px;transform:none">'+String(Math.floor(minute/60)).padStart(2,'0')+':00</span>';}).join('');
      var lines=marks.map(function(minute){return '<span class="phase-grid-time-line" style="top:'+((minute-min)*pxPerMinute)+'px"></span>';}).join('');
      var lanes=courts.map(function(court,lane){
        var tiles=selected.filter(function(item) {
          if (!hasDraw) return item.row.lane === lane;
          var assigned=item.row.courts&&item.row.courts.length>1?item.row.courts[0]:item.row.court;
          return (assigned||courts[0])===court;
        }).map(function(item){
          var row=item.row,remaining=(row.mutableMatches||[]).length,played=row.matches.length-remaining;
          var duration=hasDraw ? Math.max(35,Number(item.duration)||60) : item.duration;
          var top=(timeOf(item.at)-min)*pxPerMinute;
          var tileHeight=Math.min(height-top,duration*pxPerMinute)-3;
          var renderedHeight=hasDraw ? Math.max(58,tileHeight) : Math.max(1,tileHeight);
          if(top<0||top>height) return '';
          var isElimination = hasDraw ? !!row.phaseIndex : row.kind === 'elimination';
          var tileClass='phase-grid-tile '+(!hasDraw?'phase-grid-planned-tile ':'')+(isElimination?'phase-grid-elim':'phase-grid-group')+' phase-grid-cat-'+(rows.findIndex(function(r){return r.category===row.category;})%6);
          var start=new Date(item.at);
          var timeLabel=start.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
          var locked=!remaining;
          var progress=row.matches.length ? remaining+' de '+row.matches.length+' jogos por jogar' : '';
          if (locked && played) progress=played===1 ? '1 jogo realizado' : played+' jogos realizados';
          var tileRole = editable ? ' tabindex="0" role="button"' : ' role="group"';
          var displayTime = row.endTime ? timeLabel + '–' + row.endTime : timeLabel;
          var tileInteraction = !editable ? '' : (locked
            ? ' aria-disabled="true" title="Jogos desse bloco já realizados"'
            : ' draggable="true" ondragstart="window._organizerDistributionDragStart(event)" ondragend="window._organizerDistributionDragEnd()" onkeydown="window._organizerDistributionKey(event)"');
          return '<div class="'+tileClass+'" data-row="'+item.index+'"'+tileRole+' aria-label="'+esc([row.label,progress,displayTime,'quadra '+court].filter(Boolean).join(', '))+'"'+
            (!hasDraw?' title="'+esc(row.label + ' · ' + displayTime)+'"':'')+
            tileInteraction+
            ' style="top:'+top+'px;height:'+renderedHeight+'px;'+(locked&&editable?'opacity:.48;cursor:not-allowed;':'')+'">'+
            '<div class="phase-grid-tile-heading"><b class="phase-grid-game-number">'+(Number.isFinite(Number(row.baseGameNumber))?'JOGO '+row.baseGameNumber:'')+'</b>'+
            '<time datetime="'+start.toISOString()+'">'+esc(displayTime)+'</time></div>'+
            '<strong>'+esc(row.label)+'</strong>'+
            (progress?'<small class="phase-grid-tile-progress">'+esc(progress)+'</small>':'')+
            (row.courts&&row.courts.length>1?'<small>Quadras originais: '+esc(row.courts.join(', '))+'</small>':'')+
            '</div>';
        }).join('');
        return '<div class="phase-grid-lane" data-court="'+esc(court)+'" data-lane="'+lane+'" style="height:'+height+'px"'+dropHandlers+(editable?' ondrop="window._organizerDistributionDrop(event)"':'')+'>'+lines+tiles+'</div>';
      }).join('');
      return '<div class="phase-grid-days" aria-label="Data da grade">'+days.map(function(day){return '<button type="button" class="phase-grid-day '+(day===activeDay?'active':'')+'" data-day="'+day+'"'+dropHandlers+(editable?' ondrop="window._organizerDistributionDropDay(event)"':'')+' onclick="window._organizerDistributionSelectDay(\''+day+'\')">'+new Date(day+'T12:00:00').toLocaleDateString('pt-BR')+'</button>';}).join('')+'</div>'+
        '<div class="phase-grid-viewport" tabindex="0" role="region" aria-label="Grade de horários e quadras"><div class="phase-grid-head" style="--phase-grid-courts:'+columns+'"><span>Hora</span>'+courts.map(function(court){return '<span>'+esc(court)+'</span>';}).join('')+'</div><div class="phase-grid-body" style="height:'+height+'px;grid-template-columns:66px repeat('+columns+',minmax(180px,1fr))"><div class="phase-grid-times" style="height:'+height+'px">'+timeLabels+'</div>'+lanes+'</div></div>';
    }
    shell.innerHTML='<section class="phase-grid-editor phase-grid-fullscreen" style="width:100%;height:100%;background:var(--bg-card,#172334);color:var(--text-main,#fff);border:1px solid #64748b;border-radius:14px;padding:18px;box-shadow:0 20px 70px #0009">'+
      '<div class="phase-grid-toolbar"><div class="phase-grid-toolbar-main"><h2 id="sp-organizer-distribution-title">Distribuição de grupos e jogos</h2><p>'+esc(t.name||t.title||'Torneio')+' · '+(finished?'Torneio encerrado':(hasDraw?'Após o sorteio':'Prévia antes do sorteio'))+'</p></div><div class="phase-grid-toolbar-actions">'+
      (editable?'<button type="button" class="btn btn-outline" data-restore '+(!override.blocks||!override.blocks.length?'disabled':'')+'>Restaurar grade original do sorteio</button><button type="button" class="btn btn-primary" data-save>Salvar distribuição</button>':'')+
      '<button type="button" class="btn btn-outline" data-close autofocus>Fechar</button></div></div>'+
      (rows.length && preview?.omitted ? '<p class="phase-grid-error">Algumas reservas não puderam ser exibidas. Confira a programação em Editar torneio.</p>' : '')+
      (rows.length?(editable?'<div class="phase-grid-controls"><p class="phase-grid-drag-help">Arraste um bloco para outra quadra ou horário. Jogos já iniciados ou com resultado ficam fixos; só jogos futuros mudam.</p></div>':'')+'<div data-board style="display:flex;flex:1;min-height:0;flex-direction:column;gap:8px"></div>':'<div style="padding:24px;text-align:center">'+(hasDraw?'A distribuição de datas e quadras ainda não foi configurada.':'Nenhuma reserva da programação pôde ser exibida.')+'</div>')+
      (finished?'':(hasDraw?'<p style="font-size:.9rem;background:rgba(251,191,36,.12);padding:10px;border-radius:8px;margin:0">A ordem de chamada e os horários podem mudar. Os números oficiais dos jogos sorteados permanecem iguais. Restaurar a grade volta à distribuição original do pós-sorteio; jogos já realizados não são alterados.</p>':'<p style="opacity:.8">Para ajustar a grade antes do sorteio, use Editar torneio. Esta prévia mostra a programação que será usada para gerar os jogos.</p>'))+
      '</section>';
    shell.querySelector('[data-close]').onclick=window._closeOrganizerDistribution;
    var board=shell.querySelector('[data-board]');
    function redraw(seed){
      if(seed){rows.forEach(function(row){var draft=seed.get(row.key);if(draft){row.startAt=draft.startAt||row.startAt;row.court=draft.court||row.court;row.order=draft.order;}});activeDay=seed.activeDay||activeDay;}
      if(board)board.innerHTML=boardHtml();
      shell.querySelectorAll('.phase-grid-day').forEach(function(button){button.classList.toggle('active',button.dataset.day===activeDay);});
    }
    redraw();
    window._organizerDistributionSelectDay=function(day) {
      if (!days.includes(day)) return;
      activeDay=day;
      redraw();
      shell.querySelector('[data-day="'+day+'"]')?.focus({preventScroll:true});
    };
    openDialog(shell);
    if (!editable) return;
    var draggingIndex=-1;
    window._organizerDistributionDragStart=function(event){var tile=event.currentTarget;draggingIndex=Number(tile.dataset.row);if(tile.getAttribute('aria-disabled')==='true'){event.preventDefault();return;}event.dataTransfer?.setData('text/plain',String(draggingIndex));if(event.dataTransfer)event.dataTransfer.effectAllowed='move';};
    window._organizerDistributionDragEnd=function(){draggingIndex=-1;};
    function place(event,court,day){
      event.preventDefault();var index=draggingIndex>=0?draggingIndex:Number(event.dataTransfer?.getData('text/plain'));
      var row=rows[index];if(!row||(row.mutableMatches||[]).length===0)return;
      var targetDay=day||activeDay, dayMatches=rows.filter(function(item){return localDay(item.firstMutableAt||item.startAt||item.baseStartAt)===targetDay;});
      var min=dayMatches.length?Math.floor(Math.min.apply(null,dayMatches.map(function(item){return timeOf(currentStart(item));}))/60)*60:8*60;
      var max=dayMatches.length?Math.ceil(Math.max.apply(null,dayMatches.map(function(item){return timeOf(currentStart(item))+(Number(item.durationMinutes)||60);}))/60)*60:18*60;
      var lane=event.currentTarget.closest('.phase-grid-lane')||event.currentTarget;
      var rect=lane.getBoundingClientRect(),minute=Math.max(0,Math.round((min+Math.max(0,event.clientY-rect.top)/2)/5)*5);
      var first=Date.parse(row.firstMutableAt||row.baseStartAt||''),base=Date.parse(row.baseStartAt||''),desired=Date.parse(localIso(targetDay,Math.min(1435,minute)));
      if(!Number.isFinite(desired))return;
      var mutableOffset=Number.isFinite(first)&&Number.isFinite(base)?first-base:0;
      row.startAt=new Date(desired-mutableOffset).toISOString();
      if(court&&!(row.courts&&row.courts.length>1))row.court=court;
      activeDay=targetDay;
      rows.slice().sort(function(a,b){return currentStart(a)-currentStart(b)||String(a.court).localeCompare(String(b.court))||a.label.localeCompare(b.label);}).forEach(function(item,order){item.order=order;});
      draggingIndex=-1;redraw();
    }
    window._organizerDistributionDrop=function(event){var lane=event.currentTarget.closest('.phase-grid-lane');place(event,lane&&lane.dataset.court,activeDay);};
    window._organizerDistributionDropDay=function(event){
      event.preventDefault();var index=draggingIndex>=0?draggingIndex:Number(event.dataTransfer?.getData('text/plain'));
      var row=rows[index],day=event.currentTarget.dataset.day;if(!row||!days.includes(day)||(row.mutableMatches||[]).length===0)return;
      var clock=timeOf(currentStart(row)),first=Date.parse(row.firstMutableAt||row.baseStartAt||''),base=Date.parse(row.baseStartAt||''),desired=Date.parse(localIso(day,clock));
      if(!Number.isFinite(desired))return;
      row.startAt=new Date(desired-(Number.isFinite(first)&&Number.isFinite(base)?first-base:0)).toISOString();activeDay=day;
      rows.slice().sort(function(a,b){return currentStart(a)-currentStart(b)||String(a.court).localeCompare(String(b.court))||a.label.localeCompare(b.label);}).forEach(function(item,order){item.order=order;});
      draggingIndex=-1;redraw();
    };
    window._organizerDistributionKey=function(event){
      if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      var index=Number(event.currentTarget.dataset.row),row=rows[index];
      if(!row||(row.mutableMatches||[]).length===0) return;
      var start=currentStart(row),delta=event.key==='ArrowUp'?-15:event.key==='ArrowDown'?15:0;
      if(delta){
        var first=Date.parse(row.firstMutableAt||row.baseStartAt||''),base=Date.parse(row.baseStartAt||'');
        row.startAt=new Date(start+delta*60000-(first-base)).toISOString();
      } else if(!(row.courts&&row.courts.length>1)){
        var at=courts.indexOf(row.court);
        row.court=courts[Math.max(0,Math.min(courts.length-1,at+(event.key==='ArrowLeft'?-1:1)))];
      }
      redraw();
      var focusTarget=shell.querySelector('[data-row="'+index+'"]') || shell.querySelector('.phase-grid-day.active');
      focusTarget?.focus();
    };
    function getDraft() { return rows.map(function(row,index){return {key:row.key,order:Number(row.order==null?index:row.order),startAt:row.startAt?new Date(row.startAt).toISOString():null,baseStartAt:row.baseStartAt?new Date(row.baseStartAt).toISOString():null,court:row.court||'',matches:row.matches};}); }
    function commit(restore,button,dialog) {
      if (button.disabled || confirmation !== dialog) return;
      var feedback = dialog.querySelector('[data-confirm-error]');
      var originalLabel = button.textContent;
      function isCurrent() { return confirmation === dialog && shell.isConnected && dialog.isConnected; }
      function showFailure(message) {
        if (!isCurrent()) return;
        feedback.hidden = false;
        feedback.textContent = message;
        button.disabled = false;
        button.textContent = originalLabel;
        button.focus();
      }

      feedback.hidden = true;
      feedback.textContent = '';
      var draft=restore?[]:getDraft();
      if (!restore && draft.some(function(block){return !Number.isFinite(Date.parse(block.startAt || '')) || !Number.isFinite(Date.parse(block.baseStartAt || ''));})) {
        showFailure('Informe horários válidos antes de salvar.');
        return;
      }
      draft.forEach(function(block){delete block.matches;});
      var db=window.FirestoreDB;
      if (!db || typeof db._callFn !== 'function') {
        showFailure('Conexão indisponível. A distribuição não foi salva.');
        return;
      }

      button.disabled=true;
      button.textContent=restore?'Restaurando…':'Salvando…';
      var operationId=(window.crypto&&typeof window.crypto.randomUUID==='function')?window.crypto.randomUUID():([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,function(c){return(c^window.crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16);});
      db._callFn('setOrganizerDistribution',{tournamentId:String(t.id),sandbox:!!(db._ehSandbox&&db._ehSandbox(t.id)),operationId:operationId,expectedRevision:revision(t),restore:!!restore,blocks:draft})
        .then(function() {
          if (!isCurrent()) return;
          success(restore?'Grade original do sorteio restaurada.':'Distribuição atualizada; a ordem sugerida de chamada foi ajustada.');
          window._closeOrganizerDistribution();
          if (window.renderBracket) window.renderBracket(t.id);
        })
        .catch(function(e) {
          if (!isCurrent()) return;
          var actionable = /^functions\/(failed-precondition|aborted|invalid-argument|permission-denied|unauthenticated|not-found)$/.test(e?.code || '');
          var message = actionable && typeof e.message === 'string' ? e.message.trim() : '';
          if (message && e.code === 'functions/failed-precondition' && /horários sobrepostos|mesmo horário/.test(message)) {
            message += ' ' + (window._t?.('org.distributionResolveOverlap') || 'Cancele para voltar à grade e ajustar os horários.');
          }
          showFailure(message || 'Não foi possível salvar a distribuição. Tente novamente.');
        });
    }
    function askConfirmation(restore){
      closeConfirmation();
      var dialog=document.createElement('dialog');
      dialog.id='sp-organizer-confirmation';
      dialog.setAttribute('role','alertdialog');
      dialog.setAttribute('aria-labelledby','sp-distribution-confirm-title');
      dialog.innerHTML='<section style="max-width:580px;background:var(--bg-card,#172334);color:var(--text-main,#fff);border:1px solid #94a3b8;border-radius:14px;padding:22px;box-shadow:0 18px 60px #000a"><h3 id="sp-distribution-confirm-title">'+(restore?'Restaurar a grade original?':'Confirmar alteração da distribuição?')+'</h3><p>'+(restore?'A grade pós-sorteio será restaurada.':'Isso muda a ordem de chamada e os horários dos jogos que ainda não começaram. Os números oficiais sorteados permanecem iguais.')+' Jogos já iniciados ou com placar continuam intactos.</p><p class="phase-grid-error" data-confirm-error role="alert" hidden></p><div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap"><button type="button" class="btn btn-outline" data-cancel autofocus>Cancelar sem mudança</button><button type="button" class="btn btn-primary" data-confirm-yes>'+(restore?'Restaurar grade original':'Confirmar nova ordem')+'</button></div></section>';
      dialog.addEventListener('cancel', function (event) {
        event.preventDefault();
        event.stopPropagation();
        closeConfirmation();
      });
      dialog.querySelector('[data-cancel]').onclick=closeConfirmation;
      dialog.querySelector('[data-confirm-yes]').onclick=function(){commit(restore,this,dialog);};
      confirmation=dialog;
      openDialog(dialog);
    }
    shell.querySelector('[data-save]').onclick=function(){askConfirmation(false);};
    shell.querySelector('[data-restore]').onclick=function(){askConfirmation(true);};
  }
}());
