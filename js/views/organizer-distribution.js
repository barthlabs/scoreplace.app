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
      b.baseGameNumber=b.matches.reduce(function(min,m){var n=Number(m.scheduledGameNumber || m._gameNum || 0);return n>0?Math.min(min,n):min;},Infinity);
      b.label = b.category + (b.groupNumber ? ' · Grupo ' + b.groupNumber : ' · Eliminatória') + (b.phaseIndex ? ' · Fase ' + (b.phaseIndex + 1) : '');
      return b;
    });
  }
  function blocksBeforeDraw(t) {
    var rows = [], plan = t.scheduleWindow && t.scheduleWindow.interleavedPlan;
    if (!plan) return rows;
    try {
      if (plan.schema === 2 && window.ScoreplacePhaseGridPlan) {
        window.ScoreplacePhaseGridPlan.expand(plan, t).forEach(function (tile) {
          if (tile.kind !== 'groups') return;
          var assignment = tile.assignment || {};
          var category = String(tile.category || assignment.category || '');
          var group = Number(assignment.groupNumber || tile.groupNumber || 0);
          var phase = Number(assignment.phaseIndex == null ? tile.phaseIndex || 0 : assignment.phaseIndex);
          var key = JSON.stringify([phase, 'groups', category, group]);
          rows.push({ key:key, phaseIndex:phase, category:category, groupNumber:group, kind:'groups', matches:[],
            baseStartAt:(tile.day || plan.day || '') + 'T' + String(tile.startTime || '00:00') + ':00', court:String(tile.court || '') ,
            label:category + ' · Grupo ' + group + (phase ? ' · Fase ' + (phase + 1) : '') });
        });
      } else if (plan.schema === 1) {
        (plan.blocks || []).forEach(function (tile, index) {
          if (tile.kind !== 'groups') return;
          var count = Math.max(1, Number(tile.courts && tile.courts.length) || 1);
          for (var i=0;i<count;i++) {
            var group=Number(tile.groupStart || 1)+i, category=String(tile.category || ''), phase=Number(tile.phaseIndex || 0);
            var key=JSON.stringify([phase,'groups',category,group]);
            rows.push({key:key,phaseIndex:phase,category:category,groupNumber:group,kind:'groups',matches:[],
              baseStartAt:(tile.day || plan.day || '')+'T'+String(tile.startTime || '00:00')+':00',court:String(tile.courts[i] || tile.courts[0] || ''),
              label:category+' · Grupo '+group+(phase?' · Fase '+(phase+1):'')});
          }
        });
      }
    } catch (e) { return []; }
    var seen=new Set();
    return rows.filter(function (r) { if (!r.key || seen.has(r.key)) return false; seen.add(r.key); return true; });
  }
  function revision(t) { return Number(t.organizerDistributionRevision || 0); }
  function error(message) { if (window._showToast) window._showToast(message, 'error'); else window.alert(message); }
  function success(message) { if (window._showToast) window._showToast(message, 'success'); }
  window._closeOrganizerDistribution = function () { var node=document.getElementById('sp-organizer-distribution'); if (node) node.remove(); };
  window._openOrganizerDistribution = function (tId) {
    var t = window._findTournamentById && window._findTournamentById(tId);
    if (!t || !window._souOrganizador || !window._souOrganizador(t)) { error('Somente a organização pode consultar esta distribuição.'); return; }
    if (typeof window._ensureTournamentLoaded === 'function') {
      window._ensureTournamentLoaded(String(tId), function (fresh) {
        if (!fresh) { error('Não consegui carregar a distribuição. Atualize o torneio e tente novamente.'); return; }
        render(fresh);
      }, true);
    } else render(t);
  };
  function render(t, draftSeed) {
    window._closeOrganizerDistribution();
    var hasDraw = drawn(t), rows = hasDraw ? blocksFromMatches(t) : blocksBeforeDraw(t);
    var override = t.organizerDistributionOverride || {}, overrides = new Map((override.blocks || []).map(function (b) { return [String(b.key),b]; }));
    rows.sort(function(a,b){var ta=Date.parse(a.baseStartAt||''),tb=Date.parse(b.baseStartAt||'');return Number(a.baseGameNumber||Infinity)-Number(b.baseGameNumber||Infinity)||(Number.isFinite(ta)?ta:Infinity)-(Number.isFinite(tb)?tb:Infinity)||a.label.localeCompare(b.label);});
    rows.forEach(function (row, index) {
      var saved=overrides.get(row.key) || {};
      var draft=draftSeed && draftSeed.get(row.key) || {};
      row.order=Number(saved.order == null ? index : saved.order);
      row.startAt=saved.startAt || row.baseStartAt;
      row.court=saved.court || row.court;
      if (draft.order != null) row.order=draft.order;
      if (draft.startAt) row.startAt=draft.startAt;
      if (draft.court) row.court=draft.court;
    });
    rows.sort(function (a,b) { return a.order-b.order || Date.parse(a.baseStartAt||'')-Date.parse(b.baseStartAt||'') || Number(a.baseGameNumber||Infinity)-Number(b.baseGameNumber||Infinity) || a.label.localeCompare(b.label); });
    var shell=document.createElement('div'); shell.id='sp-organizer-distribution';
    shell.style.cssText='position:fixed;inset:0;z-index:100000;background:rgba(2,6,23,.86);display:flex;align-items:center;justify-content:center;padding:20px;';
    var courts=Array.isArray(t.courtNames)&&t.courtNames.length?t.courtNames.map(String):Array.from({length:Math.max(1,Number(t.courtCount)||1)},function(_,i){return 'Quadra '+(i+1);});
    var rowHtml=rows.map(function (row,index) {
      var name=row.label+(row.matches.length?' · '+row.matches.length+' jogos':'');
      var courtControl=row.courts && row.courts.length>1 ? '<span data-court-preserve="'+index+'" title="Este grupo usa mais de uma quadra; a distribuição original das partidas será mantida">Quadras da grade mantidas</span>' : '<select data-court="'+index+'" style="max-width:140px"><option value="">Manter quadra</option>'+courts.map(function(c){return '<option value="'+esc(c)+'" '+(c===row.court?'selected':'')+'>'+esc(c)+'</option>';}).join('')+'</select>';
      var controls=hasDraw ? '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button type="button" class="btn btn-outline" data-move="up" data-index="'+index+'" aria-label="Subir '+esc(name)+'">↑</button><button type="button" class="btn btn-outline" data-move="down" data-index="'+index+'" aria-label="Descer '+esc(name)+'">↓</button><input type="datetime-local" data-start="'+index+'" value="'+esc(dateInput(row.startAt))+'" style="max-width:205px">'+courtControl+'</div>' : '<span>'+esc(row.startAt?new Date(row.startAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'Horário a definir')+' · '+esc(row.court||'Quadra a definir')+'</span>';
      return '<li data-block="'+index+'" style="display:flex;justify-content:space-between;gap:14px;align-items:center;border-bottom:1px solid rgba(148,163,184,.25);padding:10px 0"><strong>'+esc(name)+'</strong>'+controls+'</li>';
    }).join('');
    shell.innerHTML='<div style="width:min(1120px,96%);max-height:90%;overflow:auto;background:var(--bg-card,#172334);color:var(--text-color,#fff);border:1px solid #64748b;border-radius:16px;padding:22px;box-shadow:0 20px 70px #0009">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><h2 style="margin:0">Distribuição de grupos e jogos</h2><p style="margin:6px 0 14px;opacity:.8">'+esc(t.name||t.title||'Torneio')+' · '+(hasDraw?'Após o sorteio':'Prévia antes do sorteio')+'</p></div><button class="btn btn-outline" data-close>Fechar</button></div>'+
      (rows.length?'<ol style="padding:0 4px;list-style:none">'+rowHtml+'</ol>':'<div style="padding:24px;text-align:center">A distribuição de datas e quadras ainda não foi configurada.</div>')+
      (hasDraw?'<p style="font-size:.9rem;background:rgba(251,191,36,.12);padding:10px;border-radius:8px">As alterações mudam a ordem e os horários sugeridos para as próximas chamadas. Os números oficiais dos jogos permanecem iguais.</p><div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn btn-outline" data-restore '+(!override.blocks||!override.blocks.length?'disabled':'')+'>Restaurar ordem original do sorteio</button><button class="btn btn-primary" data-save>Salvar distribuição</button></div>':'<p style="opacity:.8">Para ajustar a grade antes do sorteio, use Editar torneio. Esta prévia mostra a programação que será usada para gerar os jogos.</p>')+
      '</div>';
    document.body.appendChild(shell);
    shell.querySelector('[data-close]').onclick=window._closeOrganizerDistribution;
    if (!hasDraw || !rows.length) return;
    shell.querySelectorAll('[data-move]').forEach(function(button){button.onclick=function(){var from=Number(button.dataset.index),to=from+(button.dataset.move==='up'?-1:1);if(to<0||to>=rows.length)return;var seed=new Map(getDraft().map(function(row){return [row.key,row];}));var moved=rows.splice(from,1)[0];rows.splice(to,0,moved);rows.forEach(function(r,i){r.order=i;});seed.forEach(function(row){var position=rows.findIndex(function(r){return r.key===row.key;});row.order=position;});render(t,seed);};});
    function getDraft() {
      return rows.map(function(row,index){var input=shell.querySelector('[data-start="'+index+'"]'),court=shell.querySelector('[data-court="'+index+'"]');return {key:row.key,order:index,startAt:input&&input.value?new Date(input.value).toISOString():null,baseStartAt:row.baseStartAt?new Date(row.baseStartAt).toISOString():null,court:court?court.value:'',matches:row.matches};});
    }
    function save(restore) {
      var warning='O sorteio já ocorreu. Esta mudança altera a ordem e os horários/categorias sugeridos para as próximas chamadas; os números oficiais dos jogos sorteados serão mantidos.';
      if (!window.confirm(warning+'\n\n'+(restore?'Restaurar a ordem original do sorteio?':'Confirmar alteração?'))) return;
      var draft=restore?[]:getDraft();
      if (!restore && draft.some(function(block){return !Number.isFinite(Date.parse(block.startAt || '')) || !Number.isFinite(Date.parse(block.baseStartAt || ''));})) {
        error('Informe uma data e um horário válidos para todos os grupos antes de salvar.');
        return;
      }
      draft.forEach(function(block){delete block.matches;});
      var db=window.FirestoreDB;
      if(!db||typeof db._callFn!=='function'){error('Conexão indisponível. A distribuição não foi salva.');return;}
      var button=shell.querySelector(restore?'[data-restore]':'[data-save]');button.disabled=true;button.textContent=restore?'Restaurando…':'Salvando…';
      var operationId=(window.crypto&&typeof window.crypto.randomUUID==='function')?window.crypto.randomUUID():([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,function(c){return(c^window.crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16);});
      db._callFn('setOrganizerDistribution',{tournamentId:String(t.id),sandbox:!!(db._ehSandbox&&db._ehSandbox(t.id)),operationId:operationId,expectedRevision:revision(t),restore:!!restore,blocks:draft})
        .then(function(){success(restore?'Ordem original do sorteio restaurada.':'Distribuição atualizada; a ordem sugerida de chamada foi ajustada.');window._closeOrganizerDistribution();if(window.renderBracket)window.renderBracket(t.id);})
        .catch(function(e){error(e&&e.message||'Não foi possível salvar a distribuição. Atualize o torneio e tente de novo.');button.disabled=false;button.textContent=restore?'Restaurar ordem original do sorteio':'Salvar distribuição';});
    }
    shell.querySelector('[data-save]').onclick=function(){save(false);};
    shell.querySelector('[data-restore]').onclick=function(){save(true);};
  }
}());
