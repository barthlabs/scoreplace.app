// Saída de TV da chave: uma janela limpa, alimentada pelo torneio já
// acompanhado pelo listener canônico do app. Não escreve no torneio.
(function () {
  'use strict';
  var popup = null, tick = null, lastMarkup = '', wakeSentinel = null, wakePending = false;
  var popupCourtResizeObserver = null, popupCourtObservedSize = '';
  var selectedMonitor = null, pickerPending = false;
  var screenPickerCleanup = null;
  var popupTournamentId = '', popupGeneration = 0, lastHeartbeatAt = 0, lastHeartbeatVisible = false;
  var highestGenerationById = Object.create(null);
  var lastCompleteTournament = null, lastTournamentLogo = null, loadingTournament = false, lastLoadAttempt = 0;
  var liveMatchTournamentId = '', liveMatches = new Map(), liveMatchesUnsubscribe = null;
  var liveScoreTournamentId = '', liveScores = new Map(), liveScoresUnsubscribe = null;
  var liveDensity = null, liveDensityUnsubscribe = null;
  var clock = window.ScoreplaceMatchTiming;
  function tvClockText(state, now, courtClock) {
    return state.phase === 'game' ? (courtClock ? '' : 'Jogo ') + clock.elapsed(state.phaseStart, now) : clock.text(state, now);
  }
  var MOVEER_FINALS_ID = 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
  var MOVEER_TV_ASSETS = '/assets/moveer-2026/tv/';
  // A posição é a quadra física (índice 0 = Quadra 1), não a ordem de rotação.
  var MOVEER_SPONSORS = ['relaxmedic.png', 'arborea.png', 'movida.png', 'safra.png', 'serras.png', 'plie.png', 'event-logo-official.jpeg'];
  var moveerSponsorState = null;
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shownNumber(game) {
    return game && (game.officialNumber ?? game.source?.officialGameNumber ?? game.number);
  }
  var dayCore = window.ScoreplaceMatchDay;
  if (!dayCore || typeof dayCore.matchDay !== 'function') {
    window._tvLiveUnavailable = 'Módulo de datas indisponível. Recarregue o aplicativo.';
    return;
  }
  var timestamp = dayCore.timestamp;
  var localDay = dayCore.localDay;
  var eventZone = dayCore.eventZone;
  var matchDay = dayCore.matchDay;
  var dayTimeMs = dayCore.dayTimeMs;
  function groupGameDay(game, zone, testMode) {
    // No modo TESTE, a TV simula o dia operacional configurado. Chamadas e
    // resultados feitos agora não podem deslocar um grupo para a data real.
    if (testMode) return matchDay(game, zone);
    var actualAt = timestamp(game && (game.courtCalledAt || game.startedAt || game.resultAt || game.completedAt));
    var actualDay = actualAt ? localDay(actualAt, zone) : '';
    return actualDay || matchDay(game, zone);
  }
  function groupDayVisibility(games, day, clockMs, now, zone, isFinished, activeIds, keepPendingOfDay, testMode) {
    var dayGames = games.filter(function (game) { return groupGameDay(game, zone, testMode) === day; });
    var started = dayGames.some(function (game) { return isFinished(game) || !!(game.courtCalledAt || game.startedAt); });
    var finished = dayGames.length > 0 && dayGames.every(isFinished);
    var active = dayGames.some(function (game) { return activeIds.has(String(game.id)); });
    var times = dayGames.map(function (game) { return timestamp(game.scheduledAt); }).filter(function (value) { return value > 0; });
    var firstAt = times.length ? Math.min.apply(null, times) : null;
    var done = dayGames.filter(isFinished);
    var resultTimes = done.map(function (game) { return timestamp(game.resultAt || game.completedAt); });
    var lastResultAt = resultTimes.length ? Math.max.apply(null, resultTimes) : 0;
    var hasUndatedFinish = resultTimes.some(function (value) { return !value; });
    // Nas classificações de grupo, a presença depende do dia operacional.
    // Horário, atividade e idade do último resultado informam o estado, mas
    // nunca fazem um grupo sumir ou ocupar o lugar do próximo.
    var visible = dayGames.length > 0;
    return { days:dayGames.length ? [day] : [], started:started,
      finished:finished, active:active, firstAt:firstAt, sortAt:firstAt === null ? Infinity : firstAt,
      lastResultAt:lastResultAt, hasUndatedFinish:hasUndatedFinish, visible:visible };
  }
  function moveerCategoryOrder(t, matches, day, zone, extraCategories) {
    var key = function (value) { return String(value || '').trim().toLocaleLowerCase('pt-BR'); };
    var configured = typeof window._getTournamentCategories === 'function'
      ? window._getTournamentCategories(t) || [] : t.combinedCategories || [];
    if (typeof window._sortCategoriesBySkillOrder === 'function' && t.skillCategories?.length)
      configured = window._sortCategoriesBySkillOrder(configured, t.skillCategories);
    var categories = [], order = new Map();
    function add(value) {
      var normalized = key(value);
      if (normalized && !order.has(normalized)) {
        order.set(normalized, categories.length);
        categories.push(normalized);
      }
    }
    configured.forEach(add);
    (t.fmt2?.rotationCategoryRules || t.phases?.[0]?.classification?.rotationCategoryRules || []).forEach(function (rule) {
      add(rule.category);
    });
    (extraCategories || []).forEach(add);
    var firstEnteredAt = new Map(), firstScheduledAt = new Map();
    var testMode = t.testModeEnabled === true;
    (matches || []).forEach(function (game) {
      if (!game || (day && groupGameDay(game, zone, t.testModeEnabled === true) !== day)) return;
      var category = key(game.category);
      if (!category) return;
      add(game.category);
      var entered = timestamp(game.courtCalledAt || game.startedAt);
      if (entered && (!firstEnteredAt.has(category) || entered < firstEnteredAt.get(category))) firstEnteredAt.set(category, entered);
      var scheduled = timestamp(game.scheduledAt);
      if (scheduled && (!firstScheduledAt.has(category) || scheduled < firstScheduledAt.get(category))) firstScheduledAt.set(category, scheduled);
    });
    categories.sort(function (a, b) {
      // No modo TESTE, timestamps reais não podem reordenar as categorias
      // dentro do dia simulado; use a grade planejada e a ordem configurada.
      var enteredA = testMode ? 0 : (firstEnteredAt.get(a) || 0);
      var enteredB = testMode ? 0 : (firstEnteredAt.get(b) || 0);
      if (!!enteredA !== !!enteredB) return enteredA ? -1 : 1;
      if (enteredA && enteredB && enteredA !== enteredB) return enteredA - enteredB;
      var scheduledA = firstScheduledAt.get(a) || 0, scheduledB = firstScheduledAt.get(b) || 0;
      if (!!scheduledA !== !!scheduledB) return scheduledA ? -1 : 1;
      return scheduledA - scheduledB || order.get(a) - order.get(b);
    });
    return new Map(categories.map(function (category, index) { return [category, index]; }));
  }
  function sortMoveerGroupEntries(entries, categoryOrder, getCategory, getGroupNumber) {
    entries.sort(function (a, b) {
      var categoryA = String(getCategory(a) || '').trim().toLocaleLowerCase('pt-BR');
      var categoryB = String(getCategory(b) || '').trim().toLocaleLowerCase('pt-BR');
      return (categoryOrder.get(categoryA) ?? Number.MAX_SAFE_INTEGER) -
        (categoryOrder.get(categoryB) ?? Number.MAX_SAFE_INTEGER) ||
        Number(getGroupNumber(a) || 0) - Number(getGroupNumber(b) || 0);
    });
    return entries;
  }
  function completeTournament(t) {
    if (!t || t._resumo === true || t._doCache === true || t._faltamPesados === true) return false;
    var expected = Number(t._nJogos);
    if (expected > 0) {
      if (typeof window._collectAllMatches !== 'function') return false;
      var ids = new Set((window._collectAllMatches(t) || []).filter(Boolean).map(function (m) { return String(m.id || ''); }).filter(Boolean));
      if (ids.size < expected) return false;
    }
    if (typeof window._marcaPartesQueFaltam === 'function') {
      try { if (window._marcaPartesQueFaltam(t, true)) return false; } catch (e) { return false; }
    }
    return true;
  }
  window._tvLiveIsComplete = completeTournament;
  window._tvLiveEnsureFresh = function (id) {
    var now = Date.now();
    if (loadingTournament || now - lastLoadAttempt < 5000 || typeof window._ensureTournamentLoaded !== 'function') return;
    loadingTournament = true; lastLoadAttempt = now;
    window._ensureTournamentLoaded(id, function (fresh) {
      loadingTournament = false;
      if (completeTournament(fresh)) {
        lastCompleteTournament = fresh;
        if (typeof window._tvLiveRefresh === 'function') window._tvLiveRefresh();
      }
    }, true);
  };
  function gameScore(m, side, final) {
    var sets = Array.isArray(m.sets) ? m.sets : [];
    if (sets.length) {
      var shown = final ? sets : [sets[sets.length - 1]];
      return shown.map(function (set) {
        var value = set[side === 1 ? 'gamesP1' : 'gamesP2'];
        return value == null || value === '' ? '–' : String(value);
      }).join(' / ');
    }
    var value = m[side === 1 ? 'scoreP1' : 'scoreP2'];
    return value == null || value === '' ? '–' : String(value);
  }
  function livePointScore(t, match, occupancy) {
    var live = String(t && t.id || '') === liveScoreTournamentId ? liveScores.get(String(match && match.id || '')) : null;
    var local = window.ScoreplaceContingencyUI?.localActive(String(t?.id)) && match
      ? window.ScoreplaceContingencyUI.liveState(String(t.id),String(match.id)) : null;
    var state = live && live.status === 'live' && live.kind === 'tournament' &&
      String(live.tournamentId) === String(t && t.id || '') && String(live.matchId) === String(match && match.id || '') &&
      Number(live.lastActivityAt) > 0 && Date.now() - Number(live.lastActivityAt) < 60000 &&
      live.state && !live.state.isFinished && !(occupancy && occupancy.isFinished(match)) ? live.state : null;
    if (local && !local.isFinished && !(occupancy && occupancy.isFinished(match))) state = local;
    if (!state) return null;
    var scoring = typeof window._effectiveScoring === 'function' ? window._effectiveScoring(t, match) : (match.scoring || t.scoring || {});
    var format = typeof window._formatGamePoint === 'function' ? window._formatGamePoint : function (value) { return String(value); };
    var p1 = Number(state.currentGameP1) || 0, p2 = Number(state.currentGameP2) || 0;
    var config = { countingType: scoring.countingType, isFixedSet: !!scoring.fixedSet, deuceRule: scoring.deuceRule };
    var tieBreak = !!(state.isTiebreak || state.isSuperTiebreak);
    return { state:state, points:[format(p1, p2, tieBreak, config), format(p2, p1, tieBreak, config)] };
  }
  function courtsOf(t) {
    if (Array.isArray(t.courtNames) && t.courtNames.length) return t.courtNames.map(String);
    if (typeof t.courtNames === 'string' && t.courtNames.trim()) return t.courtNames.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var count = Math.max(0, Number(t.courtCount) || 0), out = [];
    for (var i = 1; i <= count; i++) out.push('Quadra ' + i);
    return out;
  }
  function teamFor(match, side, teams) {
    var id = String(match[side === 1 ? 'p1CompetitionTeamId' : 'p2CompetitionTeamId'] || '');
    var object = match[side === 1 ? 'team1Obj' : 'team2Obj'] || {};
    if (!id) id = String(object.competitionTeamId || '');
    var team = teams.find(function (item) { return String(item.id) === id; });
    var hue = team && Number(team.hue);
    return { name: team ? String(team.name || '') : '', color: Number.isFinite(hue) ? 'hsl(' + hue + ' 78% 56%)' : '#94a3b8' };
  }
  function sideName(t, match, slot) {
    var raw = String(match[slot] || '');
    if (!raw || /^(?:TBD|A definir)$/i.test(raw)) {
      var source = typeof window._directBracketSlotLabel === 'function'
        ? window._directBracketSlotLabel(t, match, slot) : '';
      return source || 'A definir';
    }
    if (typeof window._resolveSideLive !== 'function') return raw;
    var uids = typeof window._slotUidsPositional === 'function'
      ? window._slotUidsPositional(match, slot, t)
      : (match[slot === 'p1' ? 'team1Uids' : 'team2Uids'] || match[slot + 'Uid']);
    return String(window._resolveSideLive(t, raw, uids) || raw);
  }
  function sideUids(t, match, slot) {
    var uids = typeof window._slotUidsPositional === 'function'
      ? window._slotUidsPositional(match, slot, t)
      : (match[slot === 'p1' ? 'team1Uids' : 'team2Uids'] || match[slot + 'Uid']);
    return Array.isArray(uids) ? uids : (uids ? [uids] : []);
  }
  function independentRotation(t,match) {
    var phase=t.phases?.[Number(match?.phaseIndex || 0)];
    return t.scheduleWindow?.interleavedPlan?.schema===2 && !!match?.isMonarch && match.rotationSeries!==true &&
      !!(phase?.classification?.partnerRotation || phase?.superEight || (!match.phaseIndex && t.superEight));
  }
  function monarchSeries(t, current, matches, occupancy, teams, latestUpdateId) {
    if (independentRotation(t,current) || !current || current.isMonarch !== true || current.monarchGroup == null || current.round == null || !current.category) return null;
    var games = matches.filter(function (game) {
      return game && game.isMonarch === true && !game.isTieBreak &&
        String(game.category || '') === String(current.category) &&
        Number(game.phaseIndex || 0) === Number(current.phaseIndex || 0) &&
        String(game.round) === String(current.round) &&
        String(game.monarchGroup) === String(current.monarchGroup);
    });
    if (games.length !== 3 || !games.some(function (game) { return String(game.id) === String(current.id); })) return null;
    games.sort(function (a, b) {
      return Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0) ||
        timestamp(a.scheduledAt) - timestamp(b.scheduledAt);
    });
    return games.map(function (game, index) {
      var done = occupancy.isFinished(game);
      var active = String(game.id) === String(current.id);
      var liveScore = active ? livePointScore(t, game, occupancy) : null;
      var sideWinner = done && typeof window._matchWinnerSide === 'function' ? window._matchWinnerSide(game) : 0;
      var a = sideName(t, game, 'p1'), b = sideName(t, game, 'p2');
      return { id:String(game.id || ''), number: game._gameNum || game.scheduledGameNumber || game.matchNumber || '', officialNumber:game.officialGameNumber,
        seriesPosition:index + 1, seriesLength:games.length,
        a:a, b:b, aUids:sideUids(t, game, 'p1'), bUids:sideUids(t, game, 'p2'),
        ta: teamFor(game, 1, teams), tb: teamFor(game, 2, teams),
        scoreA: done || active ? (game.wo ? 'W.O.' : gameScore(game, 1, done)) : '',
        scoreB: done || active ? (game.wo ? 'W.O.' : gameScore(game, 2, done)) : '',
        livePoints:liveScore ? liveScore.points : null,
        status: done ? 'done' : active ? 'active' : 'waiting', winnerSide: sideWinner,
        timerStart:timestamp(game.courtClockBaseAt || game.courtCalledAt || game.startedAt),
        latestUpdate: String(game.id || '') === latestUpdateId };
    });
  }
  function monarchGroupName(t, match) {
    if (match.officialGroupLabel) return match.officialGroupLabel;
    var names = t.officialGroupNamesByCategory?.[match.category];
    var index = Number(match.monarchGroup);
    if (match.isMonarch === true && match.monarchGroup != null && Number.isInteger(index) && index >= 0 &&
        Array.isArray(names) && String(names[index] || '').trim()) return String(names[index]).trim();
    var phase = (t.phases || [])[Number(match.phaseIndex || 0)];
    if (match.isMonarch === true && match.monarchGroup != null && Number.isInteger(index) && index >= 0 &&
        phase && phase.classification && phase.classification.structure === 'groups' &&
        phase.classification.partnerRotation === 'groups' &&
        !t.superEight && !(phase && phase.superEight) && !match.superEightGroup) {
      var saved = String(match.groupName || '').replace(/^R\d+\s+/i, '').trim();
      return /^Grupo [1-9][0-9]*$/i.test(saved) ? saved : 'Grupo ' + (index + 1);
    }
    if (match.scheduledGroupLabel) return match.scheduledGroupLabel;
    var label = String(match.groupName || '').replace(/^R\d+\s+/i, '').trim();
    if (!label && match.monarchGroup != null) label = 'Grupo ' + String.fromCharCode(65 + Number(match.monarchGroup));
    if (!label || /\bGrupo\s+[A-Z]+\d+\b/i.test(label)) return label;
    var category = String(match.category || match.tierLabel || '');
    var tier = /diamante/i.test(category) ? 1 : /ouro/i.test(category) ? 2 : /prata/i.test(category) ? 3 : 0;
    return tier ? label.replace(/\bGrupo\s+([A-Z]+)\b/i, 'Grupo $1' + tier) : label;
  }
  function pendingRefereeDraw(t, phaseIndex, category, groupIndex, groupName, cutoff, standings) {
    var book = t && t.phaseTieDecisions && t.phaseTieDecisions[String(phaseIndex)] || {};
    var poolId = Number.isInteger(Number(groupIndex)) ? 'group-' + Number(groupIndex) : '';
    function normalizedGroup(value) {
      var label = String(value || '').trim();
      var categoryLabel = String(category || '').trim();
      if (categoryLabel && label.toLocaleLowerCase('pt-BR').indexOf(categoryLabel.toLocaleLowerCase('pt-BR') + ' · ') === 0)
        label = label.slice(categoryLabel.length + 3).trim();
      return label.replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
    }
    var expectedGroup = normalizedGroup(groupName);
    var standingKeys = new Set((Array.isArray(standings) ? standings : []).map(function (row) {
      return String(row && row.key || '');
    }).filter(Boolean));
    var matches = Object.keys(book).map(function (id) { return book[id]; }).filter(function (decision) {
      if (!(decision && decision.tieMode === 'referee_draw' &&
        (decision.reason === 'awaiting-referee-draw' || decision.reason === 'referee-in-person-choice') &&
        String(decision.category || '') === String(category || ''))) return false;
      var contenders = Array.isArray(decision.contenders) ? decision.contenders.map(String) : [];
      if (standingKeys.size && contenders.length > 1 && contenders.every(function (key) { return standingKeys.has(key); })) return true;
      return (poolId && String(decision.poolId || '') === poolId) ||
        (expectedGroup && normalizedGroup(decision.groupName) === expectedGroup);
    });
    if (Number.isFinite(Number(cutoff))) {
      var complete = matches.find(function (decision) {
        var rank = Number(decision.cutRank), count = Array.isArray(decision.contenders) ? decision.contenders.length : 0;
        return decision.status === 'complete' && decision.reason === 'referee-in-person-choice' &&
          count > 1 && rank > 0 && rank <= Number(cutoff) && rank + count - 1 > Number(cutoff);
      });
      if (complete) return complete;
    }
    return matches.find(function (decision) { return decision.status === 'pending'; }) || matches[0] || null;
  }
  function refereeChoiceBlock(standings, decision, cutoff) {
    var keys=decision&&Array.isArray(decision.contenders)?decision.contenders.map(String):[];
    var rank=Number(decision&&decision.cutRank)||0;
    var selectedKeys=decision&&Array.isArray(decision.selectedKeys)?decision.selectedKeys.map(String):
      [String(decision&&decision.selectedKey||'')];
    if (!decision || decision.status!=='complete' || decision.reason!=='referee-in-person-choice' ||
        keys.length<2 || new Set(keys).size!==keys.length ||
        selectedKeys.length!==Number(decision.qualifierSlots) || new Set(selectedKeys).size!==selectedKeys.length ||
        selectedKeys.some(function(key){return !key || !keys.includes(key);}) ||
        rank<=0 || rank+selectedKeys.length-1>Math.max(0,Number(cutoff)||0)) return null;
    var rows=Array.isArray(standings)?standings:[];
    function normalizedName(value) {
      return String(value||'').trim().normalize('NFKC').replace(/\s+/g,' ').toLocaleUpperCase('pt-BR');
    }
    function matchesKey(row,key) {
      if(String(row&&row.key||'')===key) return true;
      // Um sorteio pode ter sido salvo antes da migração do atleta para uma
      // identidade manual/UID. Nesses registros legados a chave `name:` ainda
      // representa a mesma pessoa; só reutilize-a quando o nome é inequívoco.
      return key.indexOf('name:')===0 && normalizedName(row&&row.name)===normalizedName(key.slice(5));
    }
    var resolved=keys.map(function(key){return rows.filter(function(row){return matchesKey(row,key);});});
    if(resolved.some(function(found){return found.length!==1;})) return null;
    var matched=resolved.map(function(found){return found[0];});
    if(new Set(matched).size!==keys.length) return null;
    var start=rank-1, block=rows.slice(start,start+keys.length);
    if(block.length!==keys.length || !block.every(function(row){return matched.includes(row);})) return null;
    var chosen=selectedKeys.map(function(key){return matched[keys.indexOf(key)];});
    if(chosen.some(function(row){return !row;})) return null;
    return {start:start,rank:rank,keys:keys,selectedKeys:selectedKeys,chosen:chosen,
      ordered:chosen.concat(block.filter(function(row){return !chosen.includes(row);}))};
  }
  function onAirChoiceOnly(standings, decision, cutoff) {
    var rows=(standings||[]).map(function(row){return Object.assign({},row);});
    var choice=refereeChoiceBlock(rows,decision,cutoff);
    if(!choice) return rows;
    var block=choice.ordered.map(function(row,index){
      var selected=index<choice.selectedKeys.length;
      return Object.assign({},row,{position:selected?choice.rank+index:choice.rank+choice.selectedKeys.length,tieRank:null,
        inAdvance:selected,selectedByDraw:selected});
    });
    rows.splice.apply(rows,[choice.start,block.length].concat(block));
    return rows;
  }
  function onAirTies(standings, t, pendingDecision, cutoff) {
    var criteria=Array.isArray(t && t.tiebreakers)?t.tiebreakers.filter(function(key){return key!=='sorteio';}):[];
    if(!criteria.length) criteria=['vitorias','saldo_games'];
    function metric(row,key){
      if(['wins','vitorias','victories'].includes(key)) return Number(row.wins||0);
      if(['games_diff','saldo_games','saldo'].includes(key)) return Number(row.gamesWon||0)-Number(row.gamesLost||0);
      if(['points','pontos'].includes(key)) return Number(row.points||0);
      if(['games_won','games_ganhos'].includes(key)) return Number(row.gamesWon||0);
      if(['games_lost','games_perdidos'].includes(key)) return Number(row.gamesLost||0);
      return null;
    }
    function equal(a,b){return criteria.every(function(key){var av=metric(a,key),bv=metric(b,key);return av!=null&&bv!=null&&av===bv;});}
    var rows=(standings||[]).map(function(row){return Object.assign({},row,{tieRank:null,position:null});});
    var ties=[];
    // Uma decisão pendente gravada pelo servidor é a fonte de verdade para a
    // fronteira. Não tente recalcular sua igualdade com um subconjunto de
    // critérios na TV: confronto direto, sets e outros critérios configuráveis
    // podem deixar as métricas simples diferentes mesmo quando o regulamento
    // exige manter o sorteio em aberto.
    var pendingKeys=pendingDecision&&Array.isArray(pendingDecision.contenders)
      ? pendingDecision.contenders.map(String) : [];
    var pendingRows=pendingKeys.length?rows.filter(function(row){return pendingKeys.indexOf(String(row.key||''))>=0;}):[];
    var advanceCount=Math.max(0,Number(cutoff)||0);
    var pendingRank=Number(pendingDecision&&pendingDecision.cutRank)||0;
    var settledBlock=refereeChoiceBlock(standings,pendingDecision,advanceCount);
    var settledChoice = !!settledBlock;
    var settledKeys = new Set();
    if (settledChoice) {
      var tieStart = settledBlock.start;
      rows.splice.apply(rows,[tieStart,settledBlock.ordered.length].concat(settledBlock.ordered.map(function(row,index){
        var selected=index<settledBlock.selectedKeys.length;
        return Object.assign({},row,{position:selected?pendingRank+index:pendingRank+settledBlock.selectedKeys.length,tieRank:null,
          selectedByDraw:selected,inAdvance:selected});
      })));
      settledBlock.ordered.forEach(function(row){settledKeys.add(String(row.key||''));});
    } else settledChoice = false;
    var pendingCrossesAdvance=!!(advanceCount&&pendingRank>0&&pendingRank<=advanceCount&&
      pendingRank+pendingKeys.length-1>advanceCount);
    var pendingMatched=!!(pendingDecision && pendingDecision.status==='pending' &&
      pendingDecision.reason==='awaiting-referee-draw' && pendingRows.length===pendingKeys.length &&
      pendingKeys.length>1 && pendingCrossesAdvance);
    if(pendingMatched){
      pendingRows.forEach(function(row){row.tieRank=pendingRank;row.position=pendingRank;});
      ties.push({rank:pendingRank,names:pendingRows.map(function(row){return row.name;}),
        pending:true,kind:pendingDecision.tieMode==='referee_draw'?'referee_draw':
          (pendingDecision.matches||[]).length?'extra_match':'direction',
        qualified:(pendingDecision.qualifiedPlayers||[]).map(function(player){return player.name;})});
    }
    var position=1;
    for(var start=0;start<rows.length;){
      var end=start+1;
      while(end<rows.length&&equal(rows[start],rows[end])) end++;
      if(end-start>1){
        var contenders=rows.slice(start,end), keys=contenders.map(function(row){return String(row.key||'');});
        var overlapsPending=contenders.some(function(row){
          var key=String(row.key||'');
          return (pendingMatched&&pendingKeys.indexOf(key)>=0)||(settledChoice&&settledKeys.has(key));
        });
        var crossesAdvance=advanceCount>0&&start<advanceCount&&end>advanceCount;
        if(!overlapsPending&&crossesAdvance){
          var rank=start+1;
          contenders.forEach(function(row){row.tieRank=rank;row.position=rank;});
          ties.push({rank:rank,names:contenders.map(function(row){return row.name;}),
            pending:false,kind:'',qualified:[]});
        }
        position=end+1;
      } else {
        if((!pendingMatched||pendingKeys.indexOf(String(rows[start].key||''))<0) && !settledKeys.has(String(rows[start].key||''))) rows[start].position=position;
        position++;
      }
      start=end;
    }
    return {standings:rows,ties:ties};
  }
  function rankingSections(t, matches, teams) {
    var core = window.ScoreplaceTeamCompetition;
    var configured = core && typeof core.configurationForTournament === 'function'
      ? core.configurationForTournament(t) : (t.teamCompetition || ((t.phases || [])[0] || {}).teamCompetition);
    if (!core) return generalRankingSections(t, matches);
    var cfg = typeof core.rankingConfigForTournament === 'function' ? core.rankingConfigForTournament(t) : core.normalize(configured);
    if (cfg && cfg.rankingDecisionError) return [{ title: 'Classificação indisponível', rows: [], ranking: 'points', colors: {} }];
    if (!cfg || cfg.enabled !== true) return generalRankingSections(t, matches);
    var pairs = Array.isArray(t.competitionPairs) ? t.competitionPairs : [];
    var categories = cfg.aggregation === 'per_category'
      ? Array.from(new Set(matches.map(function (m) { return String(m.category || ''); }).filter(Boolean)))
      : [''];
    return categories.map(function (category) {
      var selected = category ? matches.filter(function (m) { return String(m.category || '') === category; }) : matches;
      var rows = cfg.classificationUnit === 'pair'
        ? core.pairStandings(pairs, selected, cfg, category || undefined)
        : core.standings(teams, selected, cfg);
      return { title: category || (cfg.classificationUnit === 'pair' ? 'Duplas' : 'Times'), rows: rows, ranking: cfg.ranking,
        colors: teams.reduce(function (map, team) {
          var hue = Number(team.hue);
          if (team.id && Number.isFinite(hue)) map[String(team.id)] = 'hsl(' + hue + ' 78% 56%)';
          return map;
        }, {}) };
    });
  }
  function generalRankingSections(t, matches) {
    if (typeof window._computeStandings !== 'function') return [];
    var categories = Array.isArray(t.combinedCategories) && t.combinedCategories.length ? t.combinedCategories : [''];
    return categories.map(function (category) {
      var rows = [];
      try { rows = window._computeStandings(t, category || undefined) || []; } catch (e) { /* classificação parcial indisponível */ }
      return { title: category || 'Geral', ranking: 'points', colors: {}, rows: rows.slice(0, 12).map(function (row) {
        return { name: row.name || row.displayName || '', points: row.points == null ? row.wins || 0 : row.points,
          gamesWon: row.gamesWon || 0, gamesLost: row.gamesLost || 0, wins: row.wins || 0,
          losses: row.losses || 0, played: row.played || 0 };
      }).filter(function (row) { return row.name; }) };
    }).filter(function (section) { return section.rows.length; });
  }
  function onAirCategoryTitle(value) {
    if (window.ScoreplacePhaseCallOrder?.categoryTitle) return window.ScoreplacePhaseCallOrder.categoryTitle(value);
    var title = String(value || '').trim().replace(/\s+/g, ' ');
    var parts = title.match(/^(Fem(?:inino)?|Masc(?:ulino)?)\s+(.+?)\s+([A-D](?:[+-])?|Iniciantes?)$/i);
    if (!parts) return title;
    var first = parts[2].trim(), second = parts[3].trim();
    var grade = function (value) {
      var key = value.toLocaleUpperCase('pt-BR');
      return ({'A+':0,'A':1,'A-':2,'B+':3,'B':4,'B-':5,'C+':6,'C':7,'C-':8,
        'D+':9,'D':10,'D-':11,'INICIANTE':12,'INICIANTES':12})[key];
    };
    var firstGrade = grade(first), secondGrade = grade(second);
    if (firstGrade == null || secondGrade == null) return title;
    return parts[1] + ' ' + (firstGrade >= secondGrade ? first + '/' + second : second + '/' + first);
  }
  // A classificação central da TV acompanha a janela real de cada categoria:
  // não ocupa espaço antes dos jogos, permanece durante as finais e sai pouco
  // depois de encerrada a categoria. Resultados antigos seguem no painel próprio.
  function onAirRankingSections(t, matches, sections, now, isFinished) {
    return (sections || []).map(function (section) {
      return Object.assign({}, section, { displayTitle:onAirCategoryTitle(section.title) });
    });
  }
  function bracketSections(t, matches) {
    var categories = Array.isArray(t.combinedCategories) ? t.combinedCategories.map(String) : [];
    var actual = matches.filter(function (m) {
      return m && !m.isBye && !m.isSitOut && Number(m.phaseIndex || 0) > 0 &&
        (!Array.isArray(t.phases) || !t.phases[m.phaseIndex] ||
          (typeof window._isEliminationPhase === 'function' && window._isEliminationPhase(t, Number(m.phaseIndex))));
    });
    var projected = [];
    var eng = window._phasesEngine, next = Number(t.currentPhaseIndex || 0) + 1;
    if (eng && Array.isArray(t.phases) && t.phases[next] && typeof eng.projectPhaseCfg === 'function' &&
        typeof eng.buildCategorizedPhaseBrackets === 'function') {
      try {
        var groups = Number(t.currentPhaseIndex || 0) === 0 && typeof eng.prevPhaseGroups === 'function'
          ? eng.prevPhaseGroups(t) : typeof eng.bracketPhaseGroups === 'function'
            ? eng.bracketPhaseGroups(t, Number(t.currentPhaseIndex || 0)) : [];
        var cfg = eng.projectPhaseCfg(t.phases[next], t, next);
        if (groups && groups.length && cfg && cfg.kind === 'elimination') {
          var built = eng.buildCategorizedPhaseBrackets(t, groups, cfg, function (g) {
            if (typeof window._computeMonarchStandings === 'function' && (g.matches || []).some(function (m) { return m && m.isMonarch; }))
              return window._computeMonarchStandings(g, t, g.category) || [];
            return g.standings || (g.players || g.participants || []).map(function (p) {
              var name = typeof p === 'string' ? p : p && (p.displayName || p.name) || '';
              return { name: name, displayName: name };
            });
          }, 'tv-preview-' + next);
          if (!built.error) projected = (built.matches || []).filter(function (m) { return m && !m.isBye && !m.isSitOut; });
        }
      } catch (e) { if (window._warn) window._warn('Prévia das eliminatórias indisponível', e); }
    }
    // As categorias já existem na classificatória, antes de a eliminatória
    // ser publicada. O organizador precisa poder colocar essas chaves na TV.
    actual.concat(projected, matches).forEach(function (m) {
      if (!m || !m.category) return;
      var category = String(m.category);
      if (categories.indexOf(category) < 0) categories.push(category);
    });
    var occupancy = window.ScoreplaceCourtOccupancy || { isFinished:function (m) { return !!(m.resultAt || m.winner || m.wo); } };
    return categories.filter(function (category) {
      return !(eng && eng.categoryEndsInRanking && eng.categoryEndsInRanking(t, category));
    }).map(function (category) {
      var live = actual.filter(function (m) { return String(m.category || 'Geral') === category; });
      var games = live.length ? live : projected.filter(function (m) { return String(m.category || 'Geral') === category; });
      var rounds = Array.from(new Set(games.map(function (m) { return Number(m.round || 1); }))).sort(function (a, b) { return a - b; });
      var activeRound = rounds.find(function (round) { return games.some(function (m) { return Number(m.round || 1) === round && !occupancy.isFinished(m); }); });
      if (activeRound == null) activeRound = rounds[rounds.length - 1] || 1;
      return { category: category, provisional: !live.length, activeRound:activeRound, rounds:rounds,
        matches: games.map(function (m) {
        return { id: String(m.id || ''), round: Number(m.round || 1), number: m._gameNum || m.scheduledGameNumber || '',
          a: live.length ? sideName(t, m, 'p1') : String(m.p1 || ''),
          b: live.length ? sideName(t, m, 'p2') : String(m.p2 || ''),
          inCourt: !!(live.length && m.court && (m.courtCalledAt || m.startedAt) && !occupancy.isFinished(m)),
          done: occupancy.isFinished(m), third:!!m.isThirdPlace };
      }) };
    });
  }
  function isMonarchPairElimination(t) {
    var phases = t && t.phases;
    var group = phases && phases[0], elimination = phases && phases[1];
    var source = elimination && elimination.source;
    return !!(group && elimination && group.classification && group.classification.pairing &&
      group.classification.pairing.strategy === 'monarch_groups' &&
      elimination.kind === 'elimination' && elimination.fixedPairs === true &&
      source && source.type === 'previous_phase' && source.scope === 'per_group' &&
      Number(source.qualifyTopN || elimination.gruposClassified) === 2);
  }
  // Super8 is a configuration contract, independent of tournament names/IDs.
  function super8GroupRows(t, matches) {
    var rows = t.scheduleWindow?.interleavedPlan?.groupAssignments || [];
    return rows.map(function (source) {
      var row = Object.assign({}, source, { courts:(source.courts || []).slice().sort((a,b)=>a-b) });
      var phase = t.phases?.[row.phaseIndex];
      if (phase?.kind !== 'classification' || phase.classification?.partnerRotation !== 'groups' ||
          row.courts.length !== 2 || row.courts.some(c=>!Number.isInteger(c) || c<1) || row.courts[0]===row.courts[1]) return null;
      var games = matches.filter(function (game) {
        return Number(game.phaseIndex || 0) === Number(row.phaseIndex) && String(game.category || '') === row.category &&
          (game.groupIdx != null ? Number(game.groupIdx)+1 === row.groupNumber : game.scheduledGroupLabel === row.label) &&
          game.isMonarch && !game.isBye && !game.isSitOut && !game.isTieBreak;
      });
      var rule = (phase.classification.rotationCategoryRules || []).find(rule=>rule.category===row.category);
      var configured = rule?.groupFormation?.mode === 'size' && Number(rule.groupFormation.value) === 8 ||
        window.ScoreplaceGroupAlternation?.phaseEight(t,row);
      if (!configured) return null;
      var rounds = new Map();
      games.forEach(function(game) { var round=Number(game.round || 1); rounds.set(round,(rounds.get(round) || 0)+1); });
      // Structure chooses the board. Player account links never choose a format.
      var totalRounds=Number(rule.rounds || t.fmt2?.rodadas?.n || 7);
      var complete=games.length===totalRounds*2 && rounds.size===totalRounds && Array.from(rounds.values()).every(count=>count===2);
      return { row:row, games:games, complete:complete };
    }).filter(Boolean);
  }
  function hasEightGroupRule(t) {
    return (t.phases || []).some(function (phase) {
      return phase && phase.kind === 'classification' && phase.classification?.partnerRotation === 'groups' &&
        (phase.classification.rotationCategoryRules || []).some(function (rule) {
          return rule?.groupFormation?.mode === 'size' && Number(rule.groupFormation.value) === 8;
        });
    });
  }
  function completedGroupRounds(games, totalRounds, occupancy) {
    var perRound = totalRounds > 0 ? games.length / totalRounds : 0;
    if (!Number.isInteger(perRound) || perRound < 1) return 0;
    var completed = 0;
    for (var round = 1; round <= totalRounds; round++) {
      var roundGames = games.filter(function (game) { return Number(game.round) === round; });
      if (roundGames.length !== perRound || !roundGames.every(function (game) { return occupancy.isFinished(game); })) break;
      completed = round;
    }
    return completed;
  }
  function eventDayLayout(core) {
    var layout = core.defaults();
    var positions = {
      header:[0,0,98.5,6.5], courts:[0,7,67,89.5],
      results:[67,7,31.5,44], upcoming:[67,52,23.5,44.5], qr:[90.5,64,8,32.5]
    };
    Object.keys(layout.sections).forEach(function (id) {
      layout.sections[id].visible = !!positions[id];
      if (positions[id]) ['x','y','w','h'].forEach(function (key, index) {
        layout.sections[id][key] = positions[id][index];
      });
    });
    return core.normalize(layout);
  }
  function moveerOnAirLayout(core) {
    var layout = core ? eventDayLayout(core) : { version:1, background:'#0f172a', backgroundMode:'tournament',
      card:{court:true,number:true,category:true,teams:true,players:true,score:true,timer:true}, bracketBoxes:[], sections:{} };
    var positions = {header:[0,0,98.5,6.5],courts:[0,7,33,89.5],rankings:[33.6,7,32.8,89.5],
      results:[67,7,31.5,44],upcoming:[67,52,22.5,44.5],qr:[90.1,64,8.4,32.5]};
    ['header','courts','upcoming','rankings','results','qr','logo','live1','live2','live3','live4',
      'standing1','standing2','standing3','standing4'].forEach(function(id) {
      var p=positions[id];
      layout.sections[id]=p ? {visible:true,x:p[0],y:p[1],w:p[2],h:p[3]} :
        {visible:false,x:0,y:0,w:5,h:5};
    });
    layout.bracketBoxes=[];
    return core ? core.normalize(layout) : layout;
  }
  window._tvLiveBuildSnapshot = function (t, nowMs, options) {
    options=options || {};
    if (!t || !t.id) return null;
    if (typeof window._bracketEnsureCourtReleaseListener === 'function') window._bracketEnsureCourtReleaseListener(t.id);
    var released = typeof window._bracketCourtReleased === 'function' ? window._bracketCourtReleased(t.id) : {};
    // O listener recebe uma cópia nova. Use a numeração canônica da chave.
    if (typeof window._assignGlobalGameNumbers === 'function') window._assignGlobalGameNumbers(t);
    var matches = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) : (t.matches || []);
    function upcomingStage(m) {
      if (!m) return '';
      if (m.isTieBreak) return 'Desempate';
      if (m.officialGroupBracket && m.roundName) return String(m.roundName);
      var phase = Number(m.phaseIndex || 0);
      var cfg = Array.isArray(t.phases) ? t.phases[phase] : null;
      if (m.isMonarch || (cfg && cfg.kind === 'classification')) return 'Classificatória';
      if (m.isThirdPlace || m.bracket === 'thirdplace') return '3º lugar';
      if (phase === 0 && !(cfg && cfg.kind === 'elimination')) return '';
      var rounds = matches.filter(function (other) {
        return other && String(other.category || '') === String(m.category || '') &&
          Number(other.phaseIndex || 0) === phase &&
          String(other.bracket || 'main') === String(m.bracket || 'main') &&
          !other.isThirdPlace && Number.isInteger(Number(other.round));
      });
      var maxRound = Math.max.apply(null, rounds.map(function (other) { return Number(other.round); }));
      var remaining = maxRound - Number(m.round || 1);
      return remaining === 0 ? 'Final' : remaining === 1 ? 'Semifinal' :
        remaining === 2 ? 'Quartas de final' : remaining === 3 ? 'Oitavas de final' :
        remaining === 4 ? '16 avos de final' : 'Rodada ' + String(m.round || 1);
    }
    // O torneio completo pode continuar em memória enquanto a mesa grava uma
    // chamada numa parte externa. A janela acompanha a mesma subcoleção canônica
    // que loadTournamentById lê; cada jogo recém-gravado substitui só seu retrato.
    if (!window.ScoreplaceContingencyUI?.localActive(String(t.id)) &&
        String(t.id) === liveMatchTournamentId && liveMatches.size) {
      matches = matches.map(function (m) {
        var live = m && liveMatches.get(String(m.id));
        return live ? Object.assign({}, m, live, { _gameNum: live._gameNum || m._gameNum }) : m;
      });
    }
    var tieBook = t.phaseTieDecisions && t.phaseTieDecisions[String(t.currentPhaseIndex || 0)];
    var tieMatches = tieBook ? Object.keys(tieBook).sort().reduce(function (all, id) {
      var decision = tieBook[id];
      return all.concat(decision && decision.matches || []);
    }, []).map(function (m) {
      return { id: m.id, _gameNum: m.displayGameNumber, category: 'Desempate da classificatória',
        p1: String(m.p1 && m.p1.name || ''), p2: String(m.p2 && m.p2.name || ''),
        court: m.court, courtCalledAt: m.courtCalledAt, courtClockBaseAt:m.courtClockBaseAt,
        courtReleasedAt:m.courtReleasedAt, resultAt: m.resultAt,
        scoreP1:m.livePoints && m.livePoints.p1, scoreP2:m.livePoints && m.livePoints.p2,
        winner: m.winnerKey || null, wo:!!m.woWinnerKey, sets: (m.sets || []).map(function (set) {
          return { gamesP1: set.p1, gamesP2: set.p2 };
        }) };
    }) : [];
    var teams = Array.isArray(t.competitionTeams) ? t.competitionTeams : [];
    var courtNames = courtsOf(t);
    var timing = clock.config(t);
    var now = nowMs == null ? Date.now() : nowMs;
    var occupancy = window.ScoreplaceCourtOccupancy || { isFinished: function (m) { return !!(m.resultAt || m.winner != null || m.wo === true); } };
    var allActive = matches.concat(tieMatches).filter(function (m) {
      return m && !released[String(m.id)] && !m.courtReleasedAt && !occupancy.isFinished(m) && !m.isBye && !m.isSitOut && m.court && (m.courtCalledAt || m.startedAt);
    }).sort(function (a, b) { return timestamp(b.courtCalledAt || b.startedAt) - timestamp(a.courtCalledAt || a.startedAt); });
    if (!courtNames.length) courtNames = Array.from(new Set(allActive.map(function (m) { return String(m.court); })));
    // A borda anuncia a próxima oportunidade de chamar pelo microfone. Cada
    // transição automática compete com uma chamada nova pelo instante em que
    // ocorreu; não basta lembrar qual jogo recebeu OK por último.
    var latestPhaseId = '', latestTransitionAt = 0;
    var latestResult = matches.concat(tieMatches).filter(function (m) { return m && occupancy.isFinished(m) && timestamp(m.resultAt || m.completedAt) > 0 &&
      !m.wo && ((m.scoreP1 != null && m.scoreP2 != null) || (Array.isArray(m.sets) && m.sets.length)); })
      .sort(function (a, b) { return timestamp(b.resultAt || b.completedAt) - timestamp(a.resultAt || a.completedAt); })[0];
    var latestResultId = latestResult ? String(latestResult.id || '') : '';
    allActive.forEach(function (m) {
      var event = clock.phaseAt(timestamp(m.courtClockBaseAt || m.courtCalledAt || m.startedAt), timing, now);
      if (event.transitionAt > latestTransitionAt) {
        latestTransitionAt = event.transitionAt;
        latestPhaseId = String(m.id || '');
      }
    });
    var latestUpdateId = latestResult && timestamp(latestResult.resultAt || latestResult.completedAt) > latestTransitionAt
      ? latestResultId : latestPhaseId;
    function courtPhase(m) {
      if (m.isTieBreak || String(m.category || '').indexOf('Desempate') >= 0) return 'Desempate';
      if (m.isThirdPlace) return '3º lugar';
      if (m.officialGroupBracket && m.roundName) return String(m.roundName);
      if (m.isMonarch || m.monarchGroup != null) return 'Classificatória';
      var round = Number(m.round);
      var peers = matches.filter(function (item) { return item && !item.isBye && !item.isSitOut && !item.isThirdPlace &&
        String(item.category || '') === String(m.category || '') && Number(item.phaseIndex || 0) === Number(m.phaseIndex || 0) &&
        Number(item.round) === round && String(item.bracket || 'main') === String(m.bracket || 'main'); });
      if (peers.length === 1) return 'Final';
      if (peers.length === 2) return 'Semifinal';
      if (peers.length === 4) return 'Quartas de final';
      if (peers.length === 8) return 'Oitavas de final';
      return String(m.roundName || m.phaseName || 'Classificatória');
    }
    var courtCards = courtNames.map(function (name) {
      var m = allActive.find(function (item) { return String(item.court) === name; });
      if (!m) return { name: name };
      var a = sideName(t, m, 'p1'), b = sideName(t, m, 'p2');
      var phase = courtPhase(m);
      var groupSource = m.scheduledGroupLabel || m.groupName || m.monarchGroup == null ? m : matches.find(function (item) { return item && item.groupName &&
        Number(item.monarchGroup) === Number(m.monarchGroup) && Number(item.phaseIndex || 0) === Number(m.phaseIndex || 0) &&
        String(item.category || '') === String(m.category || ''); }) || m;
      var category = String(m.category || m.tierLabel || '');
      var groupLabel = monarchGroupName(t, groupSource);
      if (category && groupLabel.indexOf(category + ' · ') === 0) groupLabel = groupLabel.slice(category.length + 3);
      var matchSeries = monarchSeries(t, m, matches, occupancy, teams, latestUpdateId);
      var activeSeriesGame = Array.isArray(matchSeries) ? matchSeries.find(function (game) { return game.status === 'active'; }) : null;
      var liveScore = livePointScore(t, m, occupancy);
      return { name: name, number: m._gameNum || m.scheduledGameNumber || m.matchNumber || '', officialNumber:m.officialGameNumber, category: category, phase: phase + (phase === 'Classificatória' && groupLabel ? ' · ' + groupLabel : ''), phaseName: phase, groupName: groupLabel,
        seriesPosition:activeSeriesGame && activeSeriesGame.seriesPosition, seriesLength:activeSeriesGame && activeSeriesGame.seriesLength,
        livePoints:liveScore ? liveScore.points : null,
        latest: !!latestUpdateId && String(m.id || '') === latestUpdateId,
        series: matchSeries,
        a:a, b:b, aUids:sideUids(t, m, 'p1'), bUids:sideUids(t, m, 'p2'), ta: teamFor(m, 1, teams), tb: teamFor(m, 2, teams),
        scoreA: gameScore(m, 1) === '–' ? '0' : gameScore(m, 1),
        scoreB: gameScore(m, 2) === '–' ? '0' : gameScore(m, 2),
        timerStart: timestamp(m.courtClockBaseAt || m.courtCalledAt || m.startedAt) };
    });
    var courtOccurrences = new Map();
    courtCards.forEach(function (card) {
      var occurrence = courtOccurrences.get(card.name) || 0;
      if (occurrence) card.nameOccurrence = occurrence;
      courtOccurrences.set(card.name, occurrence + 1);
    });
    // Keep physical courts in the snapshot; only the presentation spans two lanes.
    var super8Rows=super8GroupRows(t,matches);
    // Keep a single canonical set for standings in every layout. A fast8 court
    // assignment can contain only the matches assigned to its lane; those are
    // sufficient to draw the court board, but not as a source for group ranks.
    var canonicalStandingGroups=typeof window._super8StandingsGroups==='function'
      ? window._super8StandingsGroups(t,matches) : [];
    function canonicalStandingGroupFor(row) {
      return canonicalStandingGroups.find(function(group) {
        return Number(group.phaseIndex)===Number(row.phaseIndex) &&
          String(group.category||'')===String(row.category||'') &&
          Number(group.groupIdx)+1===Number(row.groupNumber);
      }) || null;
    }
    var fast8=window.ScoreplaceGroupAlternation && window.ScoreplaceGroupAlternation.enabled(t)
      ? window.ScoreplaceGroupAlternation.selection(t,matches,released,{lastReleasedByCourt:(window._bracketCourtReleaseCache?.[String(t.id)] || {}).lastReleasedByCourt}) : null;
    var fast8Queue=!t.externalOfficialDraw && fast8;
    var quartetSessions = [];
    var quartetFormat = !!(window.ScoreplaceTvLayout?.quartetGroupVariant &&
      window.ScoreplaceTvLayout.quartetGroupVariant(t, window.ScoreplaceGroupAlternation));
    if (quartetFormat && typeof window._bracketOperationsGroup === 'function') {
      matches.filter(function (game) { return game && game.isMonarch && !game.isTieBreak &&
        Number(game.phaseIndex || 0) === 0 && window.ScoreplaceTvLayout.quartetGroupVariant(
          t, window.ScoreplaceGroupAlternation, game.category); }).forEach(function (game) {
        var group = window._bracketOperationsGroup(t, game, matches, true);
        if (!group || !group.roster || (group.roster.players || []).length !== 4 ||
            group.matches.length !== 3 ||
            quartetSessions.some(function (entry) { return entry.key === group.key; })) return;
        quartetSessions.push(group);
      });
    }
    var groupQuartetOnAir = quartetSessions.length > 0;
    var quartetSessionByGame = new Map();
    quartetSessions.forEach(function (group) {
      group.matches.forEach(function (game) { quartetSessionByGame.set(String(game.id), group); });
    });
    var calledSessionKeys = new Set(quartetSessions.filter(function (group) {
      return group.matches.some(function (game) {
        return !!(game.courtCalledAt || game.startedAt || game.courtReleasedAt || released[String(game.id)] ||
          occupancy.isFinished(game) || (occupancy.occupiesCourt && occupancy.occupiesCourt(game)));
      });
    }).map(function (group) { return group.key; }));
    function isCalledQuartetGame(game) {
      var group = game && quartetSessionByGame.get(String(game.id));
      return !!(group && calledSessionKeys.has(group.key));
    }
    function firstSessionGame(group) {
      return group && group.matches.slice().sort(function (a, b) {
        return Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0);
      })[0];
    }
    var tvLayout = null;
    if (window.ScoreplaceTvLayout) {
      var layoutCore = window.ScoreplaceTvLayout;
      var fallbackLayout = null, screens = null;
      try { if (t.tvLayout) fallbackLayout = layoutCore.normalize(t.tvLayout); } catch (e) { /* dado antigo inválido */ }
      try { if (t.tvScreens) screens = layoutCore.normalizeScreens(t.tvScreens); } catch (e) { /* usa o layout antigo */ }
      if (Number.isInteger(t.tvActiveScreen) && t.tvActiveScreen >= 0 &&
          screens && t.tvActiveScreen < screens.length) {
        tvLayout = t.tvActiveScreen === 0 ? (fallbackLayout || screens[0].layout) : screens[t.tvActiveScreen].layout;
      } else tvLayout = layoutCore.forPhase(screens, t.currentPhaseIndex || 0, fallbackLayout);
      // O painel aprovado para classificatória Rei/Rainha seguida de duplas
      // eliminatórias é um padrão do formato. Um layout salvo sempre prevalece.
      if (!tvLayout && (isMonarchPairElimination(t) || super8Rows.length || (!t.externalOfficialDraw && fast8))) tvLayout = layoutCore.eventDayPreset();
    }
    if (String(t.id) === MOVEER_FINALS_ID && options.moveerOnAir &&
        !(window.ScoreplaceTvLayout && window.ScoreplaceTvLayout.isGroupVariant(tvLayout)))
      tvLayout = window.ScoreplaceTvLayout ? window.ScoreplaceTvLayout.groupVariantPreset() : moveerOnAirLayout(null);
    if (groupQuartetOnAir && !t.tvLayout && !t.tvScreens && window.ScoreplaceTvLayout &&
        !window.ScoreplaceTvLayout.isGroupVariant(tvLayout))
      tvLayout = window.ScoreplaceTvLayout.groupVariantPreset();
    var groupVariant = !!((window.ScoreplaceTvLayout ? window.ScoreplaceTvLayout.isGroupVariant(tvLayout) :
      String(t.id) === MOVEER_FINALS_ID && options.moveerOnAir) &&
      (groupQuartetOnAir || super8Rows.length || (!t.externalOfficialDraw && fast8) || hasEightGroupRule(t)));
    var zoneForGroups = eventZone(t);
    var firstConfiguredDay = (t.scheduleWindow?.days || []).find(function (item) {
      return item && /^\d{4}-\d{2}-\d{2}$/.test(String(item.day || '').slice(0,10));
    });
    var operationalDay = t.testModeEnabled === true && firstConfiguredDay
      ? String(firstConfiguredDay.day).slice(0,10) : localDay(now, zoneForGroups);
    var operationalClockMs = now;
    if (t.testModeEnabled === true && firstConfiguredDay) {
      var localHour = '';
      try { localHour = new Intl.DateTimeFormat('en-GB', { timeZone:zoneForGroups, hour:'2-digit',
        minute:'2-digit', hourCycle:'h23' }).format(new Date(now)); } catch (e) { /* invalid time zone */ }
      if (localHour === '24:00') localHour = '00:00';
      operationalClockMs = dayTimeMs(operationalDay, localHour, zoneForGroups);
    }
    // A janela dos jogos usa o primeiro dia projetado no modo teste; a retenção
    // de resultados usa `now`, pois o resultado é registrado no instante real.
    var activeGroupIds = new Set(allActive.map(function (game) { return String(game.id); }));
    var fast8Visual=fast8 && (!t.externalOfficialDraw || groupVariant);
    var activePlayers = occupancy.activeMatches ? occupancy.activeMatches(matches,released,t) : allActive;
    var plannedCourts = {};
    if (super8Rows.length && typeof window._operationalSchedulePlan === 'function') {
      try { (window._operationalSchedulePlan(t)?.items || []).forEach(function(item) {
        plannedCourts[String(item.matchId)] = String(item.court || '');
      }); } catch (error) { /* the round order still determines the two lanes */ }
    }
    function belongsToRow(game,row) {
      return Number(game.phaseIndex || 0)===Number(row.phaseIndex) && String(game.category || '')===row.category &&
        (game.groupIdx!=null ? Number(game.groupIdx)+1===row.groupNumber : game.scheduledGroupLabel===row.label);
    }
    function rowPriority(entry) {
      if(allActive.some(game=>belongsToRow(game,entry.row))) return 0;
      if(entry.games.some(game=>!occupancy.isFinished(game))) return 1;
      return entry.games.length ? 3 : 2;
    }
    super8Rows.filter(entry=>!fast8Visual && Number(entry.row.phaseIndex)===Number(t.currentPhaseIndex || 0)).sort(function(a,b) {
      var priority=rowPriority(a)-rowPriority(b);
      var entryOrder=(Number(a.row.entry || 0)-Number(b.row.entry || 0))*(rowPriority(a)===3?-1:1);
      return priority || entryOrder || Number(a.row.phaseIndex)-Number(b.row.phaseIndex) ||
        a.row.category.localeCompare(b.row.category) || a.row.groupNumber-b.row.groupNumber;
    }).forEach(function(entry) {
      var row=entry.row;
      if(row.courts?.length!==2) return;
      function belongs(game) { return belongsToRow(game,row); }
      var games=entry.complete ? entry.games.slice() : [];
      var names=row.courts.map(c=>courtNames[c-1]);
      if(names.some(name=>!name) || new Set(names).size!==2 ||
          allActive.some(game=>names.includes(String(game.court)) && !belongs(game))) return;
      var cards=row.courts.map(c=>courtCards[c-1]);
      if(cards.some(card=>!card || card.super8Group || card.super8GroupMember)) return;
      var key=JSON.stringify([row.phaseIndex,row.category,row.groupNumber]);
      games.sort((a,b)=>Number(a.round || 1)-Number(b.round || 1) ||
        Number(a.scheduledGameNumber || a._gameNum || 0)-Number(b.scheduledGameNumber || b._gameNum || 0) || String(a.id).localeCompare(String(b.id)));
      var lanes=new Map(), rounds=new Map();
      games.forEach(function(game) {
        var round=Number(game.round || 1);
        if(!rounds.has(round)) rounds.set(round,[]);
        rounds.get(round).push(game);
      });
      rounds.forEach(function(roundGames) {
        var used=new Set();
        roundGames.forEach(function(game) {
          var lane=names.indexOf(String(game.court || plannedCourts[String(game.id)] || ''));
          if(lane>=0 && !used.has(lane)) { lanes.set(game,lane); used.add(lane); }
        });
        roundGames.forEach(function(game) {
          if(lanes.has(game)) return;
          var lane=used.has(0)?1:0;
          lanes.set(game,lane); used.add(lane);
        });
      });
      var activeIds=new Set(allActive.map(game=>String(game.id)));
      var standingsGroup = canonicalStandingGroupFor(row);
      var groupStandings = standingsGroup && typeof window._computeMonarchStandings === 'function'
        ? window._computeMonarchStandings(standingsGroup,t,row.category) : [];
      var groupRound = typeof window._monarchCompletedGroupRounds === 'function'
        ? window._monarchCompletedGroupRounds(standingsGroup ? standingsGroup.matches : entry.games, occupancy.isFinished) : 0;
      var groupMovement = standingsGroup && typeof window._monarchStandingMovement === 'function'
        ? window._monarchStandingMovement(standingsGroup,t,row.category,groupStandings,groupRound,occupancy.isFinished) : {};
      var cutoff = typeof window._phaseClassifiedCount === 'function' ? window._phaseClassifiedCount(t,groupStandings.length,row.category,row.phaseIndex) : 0;
      var refereeChoice=pendingRefereeDraw(t,row.phaseIndex,row.category,Number(row.groupNumber)-1,row.label,cutoff,groupStandings);
      var displayStandings=onAirChoiceOnly(groupStandings,refereeChoice,cutoff);
      cards[0].super8Group={key:key,label:row.label,category:row.category,loading:!entry.complete && entry.games.length>0,courts:cards.map(card=>({name:card.name,occurrence:card.nameOccurrence || 0,active:allActive.some(game=>String(game.court)===card.name && belongs(game))})),
        standings:displayStandings.map(r=>({key:r.key,name:r.name,wins:r.wins,losses:r.losses,played:r.played,gamesWon:r.gamesWon,gamesLost:r.gamesLost,
          change:groupMovement[r.key] || 0,position:r.position,inAdvance:r.inAdvance,selectedByDraw:r.selectedByDraw})), cutoff:cutoff,
        rounds:new Set(games.map(game=>Number(game.round || 1))).size,
        games:games.map(function(game) {
          var done=occupancy.isFinished(game),active=activeIds.has(String(game.id)),pending=!!(released[String(game.id)] || game.courtReleasedAt);
          return {number:game._gameNum || game.scheduledGameNumber || game.matchNumber || '',officialNumber:game.officialGameNumber,round:Number(game.round || 1),lane:lanes.get(game),
            a:sideName(t,game,'p1'),b:sideName(t,game,'p2'),aUids:sideUids(t,game,'p1'),bUids:sideUids(t,game,'p2'),
            scoreA:done || active ? (game.wo?'W.O.':gameScore(game,1,done)) : '',
            scoreB:done || active ? (game.wo?'W.O.':gameScore(game,2,done)) : '',
            latestUpdate:!!latestUpdateId && String(game.id || '')===latestUpdateId && (done || active),
            blocked:!done && !active && !pending && !!(window.ScoreplaceNextMatch && window.ScoreplaceNextMatch.conflictsWithActive(game,activePlayers)),
            status:done?'done':pending?'pending':active?'active':'waiting',winnerSide:done && typeof window._matchWinnerSide==='function'?window._matchWinnerSide(game):0,
            timerStart:active?timestamp(game.courtClockBaseAt || game.courtCalledAt || game.startedAt):0};
        })};
      cards[1].super8GroupMember=key;
    });
    if (fast8Visual && courtCards.length) {
      var boardGroups=super8Rows.map(entry=>Object.assign({},entry.row,{key:window.ScoreplaceGroupAlternation.groupKey(entry.row)}));
      var boardGroupFor=game=>window.ScoreplaceGroupAlternation.groupFor(game,boardGroups);
      courtCards.forEach(function(card) {
        delete card.series;
        var upcoming=fast8.byCourt[card.name]?.[0];
        card.nextOnCourt=upcoming?{number:upcoming.scheduledGameNumber || upcoming._gameNum || '',officialNumber:upcoming.officialGameNumber,round:Number(upcoming.round || 1),
          group:upcoming.officialGroupLabel || boardGroupFor(upcoming)?.label || upcoming.scheduledGroupLabel || '',
          rounds:new Set(matches.filter(m=>boardGroupFor(m)?.key===boardGroupFor(upcoming)?.key).map(m=>Number(m.round || 1))).size,
          a:sideName(t,upcoming,'p1'),b:sideName(t,upcoming,'p2')}:null;
        var game=allActive.find(m=>String(m.court)===card.name), group=game && boardGroupFor(game);
        if (group) {card.fast8Group=group.label;card.round=Number(game.round || 1);
          card.rounds=new Set(matches.filter(m=>boardGroupFor(m)?.key===group.key).map(m=>Number(m.round || 1))).size;}
      });
      courtCards[0].fast8Groups=boardGroups.map(function(group) {
        var games=matches.filter(m=>boardGroupFor(m)?.key===group.key);
        var rule=t.phases?.[group.phaseIndex]?.classification?.rotationCategoryRules?.find(r=>r.category===group.category);
        var totalRounds=Number(rule?.rounds || t.fmt2?.rodadas?.n || Math.max(0,...games.map(function(game){return Number(game.round)||0;})));
        var standingsGroup=canonicalStandingGroupFor(group);
        var standings=standingsGroup && typeof window._computeMonarchStandings==='function' ? window._computeMonarchStandings(standingsGroup,t,group.category) : [];
        var completedRound=completedGroupRounds(standingsGroup ? standingsGroup.matches : games,totalRounds,occupancy);
        var movement=standingsGroup && typeof window._monarchStandingMovement==='function'
          ? window._monarchStandingMovement(standingsGroup,t,group.category,standings,completedRound,occupancy.isFinished) : {};
        var cutoff=typeof window._phaseClassifiedCount==='function' ? window._phaseClassifiedCount(t,standings.length,group.category,group.phaseIndex) : 0;
        var refereeChoice=pendingRefereeDraw(t,group.phaseIndex,group.category,Number(group.groupNumber)-1,group.label,cutoff,standings);
        var displayStandings=onAirChoiceOnly(standings,refereeChoice,cutoff);
        return {label:group.label,category:group.category,completedRound:completedRound,rounds:totalRounds,cutoff:cutoff,
          standings:displayStandings.map(r=>({key:r.key,name:r.name,wins:r.wins,losses:r.losses,played:r.played,gamesWon:r.gamesWon,gamesLost:r.gamesLost,
            change:movement[r.key] || 0,position:r.position,inAdvance:r.inAdvance,selectedByDraw:r.selectedByDraw}))};
      });
    }
    var moveerCompletedCategories = new Set();
    var startedCategories = new Set();
    var moveerRows = [], moveerAt = now;
    if (groupVariant) {
      // A conclusão da categoria independe de haver quadra ou grupo visível.
      // Assim sua classificação final continua nos resultados mesmo após
      // a última rodada sair da vitrine central.
      startedCategories = new Set(matches.filter(function (game) {
        return game && (game.courtCalledAt || game.startedAt || occupancy.isFinished(game));
      }).map(function (game) { return String(game.category || ''); }));
      var rankingEnds = window._phasesEngine && window._phasesEngine.categoryEndsInRanking;
      var moveerCategories = Array.from(new Set(matches.map(function (game) { return String(game && game.category || ''); })
        .concat(super8Rows.map(function (entry) { return String(entry.row.category || ''); }))));
      moveerCategories.forEach(function (category) {
        if (!startedCategories.has(category)) return;
        var categoryGames = matches.filter(function (game) { return game && String(game.category || '') === category && !game.isBye && !game.isSitOut; });
        var finals = categoryGames.filter(function (game) { return Number(game.phaseIndex || 0) > 0 && !game.isTieBreak; });
        var endsInRanking = typeof rankingEnds === 'function' ? rankingEnds(t, category) : /^(?:Masc(?:ulina)?\b|Professores\b)/i.test(category);
        var tiePending = Object.keys(t.phaseTieDecisions || {}).some(function (phase) {
          var decisions = t.phaseTieDecisions[phase];
          if (!decisions || typeof decisions !== 'object') return false;
          return Object.keys(decisions).some(function (id) {
            var decision = decisions[id];
            return decision && decision.status === 'pending' && String(decision.category || '') === category;
          });
        });
        if (categoryGames.length > 0 && !tiePending && (endsInRanking
          ? categoryGames.every(function (game) { return occupancy.isFinished(game); })
          : finals.length > 0 && finals.every(function (game) { return occupancy.isFinished(game); }))) {
          moveerCompletedCategories.add(category);
        }
      });
    }
    if (groupVariant) {
      // A chamada continua sendo a fila operacional. Só a vitrine central muda:
      // mostra os grupos das categorias já iniciadas, inclusive a classificação
      // encerrada, para que o último placar não retire a tabela da tela.
      // A classificação vem dos jogos canônicos, como na chave CULT. O plano de
      // quadras é opcional e pode não existir após uma chamada ou remanejamento.
      var standingGroups = canonicalStandingGroups;
      var standingEntries = standingGroups.map(function (group) {
        var assignment = super8Rows.find(function (entry) {
          return Number(entry.row.phaseIndex) === Number(group.phaseIndex) &&
            entry.row.category === group.category && Number(entry.row.groupNumber) === Number(group.groupIdx) + 1;
        });
        var label = String(group.label || 'Grupo ' + (Number(group.groupIdx) + 1));
        if (group.category && label.indexOf(group.category + ' · ') === 0) label = label.slice(group.category.length + 3);
        var row = assignment ? Object.assign({}, assignment.row) : {};
        row.phaseIndex = group.phaseIndex;
        row.category = group.category;
        row.groupNumber = Number(group.groupIdx) + 1;
        row.label = assignment ? assignment.row.label : label;
        return { row:row, games:group.matches, canonicalGroup:group };
      });
      standingEntries.forEach(function (entry) {
        entry.dayVisibility = groupDayVisibility(entry.games, operationalDay, operationalClockMs,
          now, zoneForGroups, occupancy.isFinished, activeGroupIds, false, t.testModeEnabled === true);
      });
      var visibleStandingEntries = standingEntries.filter(function (entry) {
        return entry.dayVisibility.days.length > 0;
      });
      var categoryOrder = moveerCategoryOrder(t, matches, operationalDay, zoneForGroups,
        quartetSessions.map(function (group) { return group.matches[0]?.category; }));
      sortMoveerGroupEntries(visibleStandingEntries, categoryOrder,
        function (entry) { return entry.row.category; }, function (entry) { return entry.row.groupNumber; });
      moveerRows = visibleStandingEntries.map(function (entry) {
        var row = entry.row, games = entry.games, group = entry.canonicalGroup;
        var standings = group && typeof window._computeMonarchStandings === 'function'
          ? window._computeMonarchStandings(group, t, row.category) : [];
        var rule = t.phases?.[row.phaseIndex]?.classification?.rotationCategoryRules?.find(function (item) { return item.category === row.category; });
        var rounds = Number(rule?.rounds || 7);
        var movement = group && typeof window._monarchStandingMovement === 'function'
          ? window._monarchStandingMovement(group, t, row.category, standings,
            completedGroupRounds(games, rounds, occupancy), occupancy.isFinished) : {};
        var cutoff=typeof window._phaseClassifiedCount === 'function'
          ? window._phaseClassifiedCount(t, standings.length, row.category, row.phaseIndex) : 0;
        var tie=pendingRefereeDraw(t,row.phaseIndex,row.category,Number(row.groupNumber)-1,row.label,cutoff,standings);
        var tieInfo=onAirTies(standings,t,tie,cutoff);
        return { label:row.label, category:row.category, completedRound:completedGroupRounds(games, rounds, occupancy), rounds:rounds,
          active:entry.dayVisibility.active, started:entry.dayVisibility.started,
          finished:entry.dayVisibility.finished, visible:true,
          cutoff:cutoff,
          ties:tieInfo.ties,
          standings:tieInfo.standings.map(function (person) { return {key:person.key,name:person.name,wins:person.wins,losses:person.losses,
            played:person.played,gamesWon:person.gamesWon,gamesLost:person.gamesLost,change:movement[person.key] || 0,
            position:person.position,tieRank:person.tieRank,inAdvance:person.inAdvance,selectedByDraw:person.selectedByDraw}; }) };
      });
      if (courtCards.length) {
        courtCards[0].moveerGroups = moveerRows;
        courtCards[0].moveerAt = now;
      }
    }
    var eligibleGroups = null;
    if (groupQuartetOnAir && groupVariant) {
      var canonicalQuartetGroups = typeof window._super8StandingsGroups === 'function'
        ? window._super8StandingsGroups(t, matches) : [];
      eligibleGroups = quartetSessions.map(function (group) {
        var firstGame = group.matches[0] || {};
        var groupIdx = Number(firstGame.monarchGroup != null ? firstGame.monarchGroup : firstGame.groupIdx);
        var canonicalGroup = canonicalQuartetGroups.find(function (entry) {
          return Number(entry.phaseIndex) === Number(firstGame.phaseIndex || 0) &&
            String(entry.category) === String(firstGame.category || '') && Number(entry.groupIdx) === groupIdx;
        }) || group;
        var games = canonicalGroup.matches;
        var dayVisibility = groupDayVisibility(games, operationalDay, operationalClockMs,
          now, zoneForGroups, occupancy.isFinished, activeGroupIds, true, t.testModeEnabled === true);
        if (!dayVisibility.days.length) return null;
        return { group:Object.assign({}, group, { matches:games, groupIdx:groupIdx }),
          canonicalGroup:canonicalGroup, dayVisibility:dayVisibility };
      }).filter(Boolean);
      var quartetCategoryOrder = moveerCategoryOrder(t, matches, operationalDay, zoneForGroups,
        quartetSessions.map(function (group) { return group.matches[0]?.category; }));
      sortMoveerGroupEntries(eligibleGroups, quartetCategoryOrder,
        function (entry) { return entry.group.matches[0]?.category; },
        function (entry) { return Number(entry.group.groupIdx) + 1; });
      moveerRows = eligibleGroups.map(function (entry) {
        var group = entry.group;
        var category = String(group.matches[0].category || '');
        var movementGroup = Object.assign({}, group.roster || {}, { matches:group.matches });
        var standings = typeof window._computeMonarchStandings === 'function'
          ? window._computeMonarchStandings(movementGroup, t, category) || [] : [];
        var movement = typeof window._monarchStandingMovement === 'function'
          ? window._monarchStandingMovement(movementGroup, t, category, standings, 0, occupancy.isFinished) : {};
        var finished = group.matches.filter(function (game) { return occupancy.isFinished(game); }).length;
        var categoryRules = window.ScoreplaceGroupAlternation?.categoryRules?.(t,0) || [];
        var rule = categoryRules.find(function (item) {
          return item.category === category;
        });
        var phaseIndex=Number(group.matches[0].phaseIndex || 0);
        var groupIndex=Number(group.matches[0].monarchGroup);
        var cutoff=typeof window._phaseClassifiedCount === 'function'
          ? window._phaseClassifiedCount(t, standings.length, category, phaseIndex) : 0;
        var tie=pendingRefereeDraw(t,phaseIndex,category,groupIndex,group.name,cutoff,standings);
        var tieInfo=onAirTies(standings,t,tie,cutoff);
        return { label:group.name, category:category, active:entry.dayVisibility.active,
          started:entry.dayVisibility.started, finished:entry.dayVisibility.finished,
          visible:entry.dayVisibility.days.length > 0, days:entry.dayVisibility.days,
          firstAt:entry.dayVisibility.firstAt, sortAt:entry.dayVisibility.sortAt,
          lastResultAt:entry.dayVisibility.lastResultAt,
          hasUndatedFinish:entry.dayVisibility.hasUndatedFinish, completedRound:finished,
          rounds:Number(rule?.rounds) || group.matches.length,
          cutoff:cutoff,
          ties:tieInfo.ties,
          standings:tieInfo.standings.map(function (person) { return { key:person.key, name:person.name, wins:person.wins || 0,
            losses:person.losses || 0, played:person.played || 0, gamesWon:person.gamesWon || 0,
            gamesLost:person.gamesLost || 0, change:movement[person.key] || 0,
            position:person.position,tieRank:person.tieRank,inAdvance:person.inAdvance,selectedByDraw:person.selectedByDraw }; }) };
      });
      if (courtCards.length) courtCards[0].moveerGroups = moveerRows;
    }
    var visibleMoveerRows = groupQuartetOnAir ? moveerRows.filter(function (row) { return row.visible; }) : moveerRows;
    var nextSelection = typeof window._bracketOperationsSelect === 'function' ? window._bracketOperationsSelect(t) : null;
    var nextMatch = nextSelection ? nextSelection.next : null;
    var nextQueue = nextSelection && Array.isArray(nextSelection.queue) ? nextSelection.queue.slice() : [];
    if (!nextSelection) {
      var knownSide = window.ScoreplaceNextMatch.knownSide;
      var nextCandidates = matches.filter(function (m) {
        if (!m || occupancy.isFinished(m) || m.isBye || m.isSitOut || m.courtCalledAt || m.startedAt || !timestamp(m.scheduledAt)) return false;
        var a = m.p1 || (Array.isArray(m.team1) ? m.team1.join(' / ') : '');
        var b = m.p2 || (Array.isArray(m.team2) ? m.team2.join(' / ') : '');
        return knownSide(a) && knownSide(b);
      }).map(function (m) { return { item: { m: m, tId: t.id } }; });
      var officialCompare = t.externalOfficialDraw && window.ScoreplaceGroupAlternation?.compareOfficialQueue
        ? function (a, b) { return window.ScoreplaceGroupAlternation.compareOfficialQueue(t, a, b); }
        : t.externalOfficialDraw && window.ScoreplaceGroupAlternation?.compareQueue;
      nextCandidates.sort(officialCompare ? function (a, b) {
        return officialCompare(a.item.m, b.item.m);
      } : window._dashboardNextMatchCompare);
      nextQueue = nextCandidates.map(function (entry) { return entry.item.m; });
      if (t.externalOfficialDraw && !(window.ScoreplaceCourtOccupancy &&
          typeof window.ScoreplaceCourtOccupancy.occupiesCourt === 'function')) {
        nextMatch = null;
        nextQueue = [];
      } else nextMatch = t.externalOfficialDraw
        ? window.ScoreplaceNextMatch.firstAvailable(nextQueue, matches, released, t)
        : window.ScoreplaceNextMatch.firstPresentAvailable(nextQueue, matches, released, t);
      if (nextMatch) nextQueue = [nextMatch].concat(nextQueue.filter(function (m) { return String(m.id) !== String(nextMatch.id); }));
    }
    if (fast8Queue) {
      if (!(nextSelection && nextSelection.fast8)) {
        var fastPresent = fast8.eligible && !fast8.incomplete && window.ScoreplaceNextMatch.fullyPresent
          ? (fast8.available.length ? fast8.available : fast8.batch).find(function (m) {
            return fast8.check(m).ok && window.ScoreplaceNextMatch.fullyPresent(t, m);
          }) : null;
        nextMatch=fastPresent || (fast8.eligible && !fast8.incomplete ? fast8.waiting[0] || null : fast8.next);
        nextQueue=fast8.waiting.slice();
      }
      nextQueue=nextMatch ? [nextMatch].concat(nextQueue).filter((m,i,all)=>m && all.findIndex(other=>other && String(other.id)===String(m.id))===i) : [];
    }
    if (groupQuartetOnAir && groupVariant) {
      var eligibleSessionKeys = new Set((eligibleGroups || []).map(function (entry) { return entry.group.key; }));
      var operationalNext = nextMatch;
      function canAnnounceSession(group) {
        var first = group && firstSessionGame(group);
        return !!(first && eligibleSessionKeys.has(group.key) && !calledSessionKeys.has(group.key) &&
          (!window.ScoreplaceNextMatch?.fullyPresent || window.ScoreplaceNextMatch.fullyPresent(t, first)) &&
          (!window.ScoreplaceNextMatch?.conflictsWithActive || !window.ScoreplaceNextMatch.conflictsWithActive(first, activePlayers)));
      }
      function sessionOrder(a, b) {
        var firstA = firstSessionGame(a), firstB = firstSessionGame(b);
        return t.externalOfficialDraw && window.ScoreplaceGroupAlternation?.compareOfficialQueue
          ? window.ScoreplaceGroupAlternation.compareOfficialQueue(t, firstA, firstB)
          : timestamp(firstA.scheduledAt) - timestamp(firstB.scheduledAt) ||
            Number(firstA._gameNum || firstA.scheduledGameNumber || 0) - Number(firstB._gameNum || firstB.scheduledGameNumber || 0);
      }
      if (!nextMatch || isCalledQuartetGame(nextMatch) || Number(nextMatch.phaseIndex || 0) > 0) {
        var queuedSession = nextQueue.map(function (game) { return quartetSessionByGame.get(String(game.id)); })
          .find(canAnnounceSession);
        var fallbackSessions = quartetSessions.filter(canAnnounceSession).sort(sessionOrder);
        var previewSession = quartetSessions.filter(function (group) {
          return eligibleSessionKeys.has(group.key) && !calledSessionKeys.has(group.key) &&
            firstSessionGame(group) && !occupancy.isFinished(firstSessionGame(group));
        }).sort(sessionOrder)[0];
        var operationalEliminationReady = operationalNext && Number(operationalNext.phaseIndex || 0) > 0 &&
          window.ScoreplaceNextMatch?.knownSide(operationalNext.p1) &&
          window.ScoreplaceNextMatch.knownSide(operationalNext.p2);
        nextMatch = firstSessionGame(queuedSession || fallbackSessions[0] ||
          (!operationalEliminationReady && previewSession) || null) ||
          (operationalNext && Number(operationalNext.phaseIndex || 0) > 0 ? operationalNext : null);
      }
      nextQueue = (nextMatch ? [nextMatch] : []).concat(nextQueue).filter(function (game, index, list) {
        var group = game && quartetSessionByGame.get(String(game.id));
        return game && !isCalledQuartetGame(game) &&
          (!group || String(firstSessionGame(group).id) === String(game.id)) &&
          list.findIndex(function (other) {
          return other && String(other.id) === String(game.id);
        }) === index;
      });
    }
    var nextGame = nextMatch ? {
      number: nextMatch._gameNum || nextMatch.scheduledGameNumber || nextMatch.matchNumber || '', officialNumber:nextMatch.officialGameNumber,
      category: String(nextMatch.category || nextMatch.tierLabel || ''), stage:upcomingStage(nextMatch),
      a: sideName(t, nextMatch, 'p1'), b: sideName(t, nextMatch, 'p2'),
      ta: teamFor(nextMatch, 1, teams), tb: teamFor(nextMatch, 2, teams), source:nextMatch
    } : null;
    // Partidas extras decidem a rota, mas não pontuam na tabela da fase encerrada.
    // Elas ficam no livro de decisões; a TV anuncia a próxima mesmo sem quadra atribuída.
    var tieOverride = false;
    if (tieBook) {
      var tiePending = Object.keys(tieBook).sort().map(function (id) { return tieBook[id]; })
        .filter(function (decision) { return decision && decision.status === 'pending'; })
        .reduce(function (all, decision) { return all.concat(decision.matches || []); }, [])
        .find(function (match) { return match && !match.winnerKey && !match.courtCalledAt && !match.court; });
      // `next === null` com waitingForTie significa que a simples já foi
      // anunciada e está em quadra: não reapresentar nem antecipar a Ouro.
      if (tiePending && (!nextSelection || (nextSelection.next && nextSelection.next.isTieBreak))) { tieOverride = true;
        nextQueue = [];
        nextGame = { number: String(tiePending.displayGameNumber || 'EXTRA'),
        category: nextMatch && nextMatch.isTieBreak ? String(nextMatch.category || 'Desempate') + ' · Simples desempate' : 'Desempate da classificatória', stage:'Desempate',
        a: String(tiePending.p1 && tiePending.p1.name || ''), b: String(tiePending.p2 && tiePending.p2.name || ''),
        ta: { name: '', color: '#94a3b8' }, tb: { name: '', color: '#94a3b8' } }; }
    }
    // A faixa operacional pode oferecer só o confronto chamável neste instante.
    // A TV também anuncia os próximos grupos da grade, sem antecipar o segundo
    // ou terceiro jogo de uma série ainda não iniciada.
    var futureGroups = (tieOverride || (!nextMatch && !groupQuartetOnAir) || (nextSelection && nextSelection.waitingForTie)) ? [] : matches.filter(function (m) {
      if (!m || occupancy.isFinished(m) || m.isBye || m.isSitOut || m.courtCalledAt || m.startedAt) return false;
      if (groupQuartetOnAir && groupVariant) {
        if (isCalledQuartetGame(m)) return false;
        var quartet = quartetSessionByGame.get(String(m.id));
        if (quartet && String(firstSessionGame(quartet).id) !== String(m.id)) return false;
        if (!eligibleGroups || !eligibleGroups.some(function (entry) {
          return entry.group.matches.some(function (game) { return String(game.id) === String(m.id); });
        })) return false;
      } else if (String(m.category || '') !== String(nextMatch.category || '') ||
          Number(m.phaseIndex || 0) !== Number(nextMatch.phaseIndex || 0)) return false;
      var a = m.p1 || (Array.isArray(m.team1) ? m.team1.join(' / ') : '');
      var b = m.p2 || (Array.isArray(m.team2) ? m.team2.join(' / ') : '');
      if (!window.ScoreplaceNextMatch || !window.ScoreplaceNextMatch.knownSide(a) ||
          !window.ScoreplaceNextMatch.knownSide(b)) return false;
      if (groupQuartetOnAir && groupVariant && quartetSessionByGame.has(String(m.id))) return true;
      if (!m.isMonarch || m.monarchGroup == null || independentRotation(t,m)) return true;
      var peers = matches.filter(function (game) {
        return game && game.isMonarch && !game.isTieBreak &&
          String(game.category || '') === String(m.category || '') &&
          Number(game.phaseIndex || 0) === Number(m.phaseIndex || 0) &&
          String(game.round) === String(m.round) &&
          String(game.monarchGroup) === String(m.monarchGroup) && !occupancy.isFinished(game);
      }).sort(function (a, b) {
        return Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0);
      });
      return peers.length && String(peers[0].id) === String(m.id);
    }).sort(function (a, b) {
      return timestamp(a.scheduledAt) - timestamp(b.scheduledAt) ||
        Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0);
    });
    if (groupQuartetOnAir && groupVariant) nextQueue = nextQueue.concat(futureGroups.filter(function (m) {
      return !nextQueue.some(function (queued) { return String(queued.id) === String(m.id); });
    }));
    // A chave de uma categoria já fechada pode ser anunciada antes de chegar
    // sua vez de ocupar quadra. A autorização da chamada continua na operação.
    var publishedRoundByCategory = {};
    matches.forEach(function (m) {
      if (!m || Number(m.phaseIndex || 0) !== 1 || !m.courtCalledAt ||
          m.isThirdPlace || m.bracket === 'thirdplace') return;
      var category = String(m.category || '');
      publishedRoundByCategory[category] = Math.max(publishedRoundByCategory[category] || 1, Number(m.round || 1));
    });
    var publishedElimination = t.scheduleWindow && t.scheduleWindow.interleavedPlan
      ? matches.filter(function (m) {
        if (!m || Number(m.phaseIndex || 0) !== 1) return false;
        var currentRound = publishedRoundByCategory[String(m.category || '')] || 1;
        var round = Number(m.round || 1);
        if (round < currentRound || !(Number(m.scheduledGameNumber || m._gameNum || m.matchNumber) > 0) ||
            occupancy.isFinished(m) || m.isBye || m.isSitOut || m.courtCalledAt || m.startedAt) return false;
        return true;
      }).sort(function (a, b) {
        return timestamp(a.scheduledAt) - timestamp(b.scheduledAt) ||
          Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0);
      }) : [];
    nextQueue = (nextMatch ? [nextMatch] : []).concat(publishedElimination, nextQueue, futureGroups).filter(function (m, index, list) {
      return m && !(groupQuartetOnAir && groupVariant && isCalledQuartetGame(m)) &&
        list.findIndex(function (other) { return other && String(other.id) === String(m.id); }) === index;
    });
    // A previsão pública continua depois da âncora do controle, sem voltar
    // ao início da fila de outra quadra nem reanunciar jogos já chamados.
    var forwardCompare = window.ScoreplaceGroupAlternation && window.ScoreplaceGroupAlternation.compareQueue;
    if (fast8Queue && nextMatch && !nextMatch.isTieBreak && !tieOverride && typeof forwardCompare === 'function') {
      var operationalIssued = new Set([].concat(nextSelection && nextSelection.active || [], nextSelection && nextSelection.pending || [])
        .filter(Boolean).map(function (m) { return String(m.id); }));
      nextQueue = [nextMatch].concat(nextQueue.filter(function (m) {
        return m && String(m.id) !== String(nextMatch.id) && !operationalIssued.has(String(m.id)) &&
          !released[String(m.id)] && !m.courtReleasedAt && !occupancy.isFinished(m) &&
          !m.courtCalledAt && !m.startedAt && !(occupancy.occupiesCourt && occupancy.occupiesCourt(m)) &&
          forwardCompare(m,nextMatch)>0;
      }).sort(forwardCompare));
    } else if (fast8Queue && !nextMatch && !tieOverride) nextQueue = publishedElimination.slice();
    var nextGames = nextQueue.filter(function (m) {
      if (t.externalOfficialDraw && !(window.ScoreplaceCourtOccupancy &&
          typeof window.ScoreplaceCourtOccupancy.occupiesCourt === 'function')) return false;
      if (fast8Queue) return m && (!nextMatch || String(m.id)!==String(nextMatch.id));
      if (!m || (!tieOverride && nextMatch && String(m.id) === String(nextMatch.id))) return false;
      if (m.isMonarch && !independentRotation(t,m) && m.monarchGroup != null && !futureGroups.some(function (game) { return String(game.id) === String(m.id); })) return false;
      if (publishedElimination.indexOf(m) !== -1) return true;
      return (groupQuartetOnAir && groupVariant && futureGroups.some(function (game) { return String(game.id) === String(m.id); })) ||
        m.isTieBreak || !window.ScoreplaceNextMatch || typeof window.ScoreplaceNextMatch.firstAvailable !== 'function' ||
        window.ScoreplaceNextMatch.firstAvailable([m], matches, released, t) === m;
    })
      .map(function (m) { return { number: m._gameNum || m.scheduledGameNumber || m.matchNumber || '', officialNumber:m.officialGameNumber,
        category: String(m.category || m.tierLabel || ''), stage:upcomingStage(m), a: sideName(t, m, 'p1'), b: sideName(t, m, 'p2'),
        blocked:!!(window.ScoreplaceNextMatch && (!window.ScoreplaceNextMatch.knownSide(m.p1) || !window.ScoreplaceNextMatch.knownSide(m.p2))),
        ta: teamFor(m, 1, teams), tb: teamFor(m, 2, teams), source: m }; });
    if (nextGame) nextGames.unshift(nextGame);
    var announcedGroups = new Set();
    nextGames = nextGames.filter(function (game) {
      if (fast8Queue) return true;
      var source = game.source || (nextMatch && String(game.number) === String(nextGame && nextGame.number) ? nextMatch : null);
      if (!source || !source.isMonarch || source.monarchGroup == null || independentRotation(t,source)) return true;
      var groupKey = [source.category, source.phaseIndex || 0,
        groupQuartetOnAir && groupVariant && quartetSessionByGame.has(String(source.id)) ? '' : source.round,
        source.monarchGroup].join('|');
      if (announcedGroups.has(groupKey)) return false;
      announcedGroups.add(groupKey);
      return true;
    });
    // Enriquecer a fila antes de limitar a previsão pública às próximas chamadas.
    nextGames.forEach(function (game) {
      var source = game.source || (nextMatch && String(game.number) === String(nextGame && nextGame.number) ? nextMatch : null);
      if (fast8Queue && source) {
        var group=fast8.groupFor(source);
        game.fast8=true;game.plannedCourt=fast8.plannedCourt(source);game.groupName=source.officialGroupLabel || group && group.label || source.scheduledGroupLabel || '';
        game.round=Number(source.round || 1);
        game.rounds=group ? new Set(matches.filter(m=>fast8.groupFor(m)?.key===group.key).map(m=>Number(m.round || 1))).size : 0;
        game.blocked=!!game.blocked || fast8.check(source).reason==='fast8-player-busy' || !!(window.ScoreplaceNextMatch && window.ScoreplaceNextMatch.conflictsWithActive(source,activePlayers));
        return;
      }
      if (source?.isMonarch) game.groupName=monarchGroupName(t, source);
      else if (source?.officialGroupLabel || source?.scheduledGroupLabel) game.groupName=source.officialGroupLabel || source.scheduledGroupLabel;
      if (!source || !source.isMonarch || source.monarchGroup == null || independentRotation(t,source)) return;
      game.quartetDayGroup = !!(groupQuartetOnAir && groupVariant && eligibleGroups && eligibleGroups.some(function (entry) {
        return entry.group.matches.some(function (m) { return String(m.id) === String(source.id); });
      }));
      var session = groupQuartetOnAir && groupVariant && quartetSessionByGame.get(String(source.id));
      var peers = (session ? session.matches : matches).filter(function (m) { return m && m.isMonarch && !m.isTieBreak && !occupancy.isFinished(m) &&
        String(m.category || '') === String(source.category || '') &&
        Number(m.phaseIndex || 0) === Number(source.phaseIndex || 0) &&
        (session || String(m.round) === String(source.round)) &&
        String(m.monarchGroup) === String(source.monarchGroup); });
      if (!peers.length) return;
      game.groupName = monarchGroupName(t, source);
      game.series = peers.sort(function (a, b) { return Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0); })
        .map(function (m) { return { number:m._gameNum || m.scheduledGameNumber || m.matchNumber || '', officialNumber:m.officialGameNumber,
          a:sideName(t, m, 'p1'), b:sideName(t, m, 'p2') }; });
    });
    var hasFollowingElimination = Array.isArray(t.phases) && t.phases[0]?.kind === 'classification' &&
      t.phases.slice(1).some(function (phase) { return phase && phase.kind === 'elimination'; });
    var classificationToCall = hasFollowingElimination ? matches.filter(function (m) {
      return m && Number(m.phaseIndex || 0) === 0 && !m.isBye && !m.isSitOut &&
        !occupancy.isFinished(m) && !m.courtCalledAt && !m.startedAt &&
        !released[String(m.id)];
    }).length : 0;
    var moveerQueue = groupVariant;
    var showElimination = moveerQueue || !hasFollowingElimination || classificationToCall < 12;
    var eliminationPreview = showElimination && !tieOverride && !(nextSelection && nextSelection.waitingForTie)
      ? window.ScoreplaceScheduledEliminationPreview?.build(t, matches, nextGames) || [] : [];
    // A chave só ocupa vagas livres depois das próximas chamadas classificatórias.
    // O primeiro fixado e as séries agrupadas também consomem o mesmo limite.
    var isEliminationGame = function (game) {
      var source = game && game.source;
      return !!(source && Number(source.phaseIndex || 0) > 0 &&
        t.phases?.[Number(source.phaseIndex || 0)]?.kind === 'elimination');
    };
    var classificationGames = nextGames.filter(function (game) { return !isEliminationGame(game); });
    var eliminationGames = showElimination ? nextGames.filter(isEliminationGame).concat(eliminationPreview) : [];
    var officialQueueCompare = t.externalOfficialDraw && window.ScoreplaceGroupAlternation?.compareOfficialQueue
      ? function (a, b) {
        function key(game) {
          var source=game.source || game;
          var rawCourt=source.scheduledCourt || source.court;
          var court=typeof rawCourt === 'number' || /^\d+$/.test(String(rawCourt || ''))
            ? (courtNames[Number(rawCourt)-1] || 'Quadra ' + Number(rawCourt)) : rawCourt;
          var rawTime=source.scheduledAt;
          return {scheduledAt:typeof rawTime === 'number' && Number.isFinite(rawTime)
              ? new Date(rawTime).toISOString() : rawTime,
            scheduledCourt:court,
            scheduledGameNumber:source.scheduledGameNumber || source._gameNum || game.officialNumber || game.number,
            id:source.id || source.tileId || game.tileId || ''};
        }
        return window.ScoreplaceGroupAlternation.compareOfficialQueue(t,key(a),key(b));
      } : null;
    eliminationGames.sort(officialQueueCompare || function (a, b) { return Number(a.number || 0) - Number(b.number || 0); });
    if (moveerQueue) {
      // A política de chamada pode divergir da ordem temporal da grade. A
      // final entra somente na janela de duas posições por quadra.
      var pinned = nextGame && nextGames.find(function (game) { return game === nextGame || game.source === nextMatch; });
      nextGames = nextGames.concat(eliminationPreview).filter(function (game, index, list) {
        return game && list.findIndex(function (other) {
          return other && String(other.category || '') === String(game.category || '') &&
            Number(other.officialNumber || other.number) === Number(game.officialNumber || game.number);
        }) === index;
      }).sort(function (a, b) {
        if (officialQueueCompare) return officialQueueCompare(a,b);
        var aa=timestamp(a.source?.scheduledAt || a.scheduledAt) || Infinity;
        var bb=timestamp(b.source?.scheduledAt || b.scheduledAt) || Infinity;
        var courtOrder = function (game) {
          var court = game.source?.court || game.court || '';
          var named = courtNames.indexOf(String(court));
          return named >= 0 ? named : Number(String(court).match(/\d+/)?.[0]) || 0;
        };
        return aa-bb || courtOrder(a)-courtOrder(b) ||
          Number(a.officialNumber || a.number || Infinity)-Number(b.officialNumber || b.number || Infinity);
      });
      if (pinned) nextGames = [pinned].concat(nextGames.filter(function (game) { return game !== pinned; }));
    } else {
      var pinnedOutside = nextGame && nextGames.find(function (game) { return game === nextGame || game.source === nextMatch; });
      nextGames = classificationGames.concat(eliminationGames);
      if (officialQueueCompare) nextGames.sort(officialQueueCompare);
      if (pinnedOutside) nextGames = [pinnedOutside].concat(nextGames.filter(function (game) { return game !== pinnedOutside; }));
    }
    if (moveerQueue && !t.externalOfficialDraw && t.scheduleWindow?.officialCallPolicy?.schema === 1) {
      // A janela da TV contém as próximas chamadas oficiais, mesmo quando
      // uma partida posterior já tem horário anterior por conflito de atleta.
      var fixed=nextGame && nextGames.find(function (game) { return game === nextGame; });
      nextGames.sort(function (a,b) { return Number(a.officialNumber || a.number || Infinity) -
        Number(b.officialNumber || b.number || Infinity); });
      if (fixed) nextGames=[fixed].concat(nextGames.filter(function (game) { return game !== fixed; }));
    }
    if (groupQuartetOnAir && groupVariant) {
      // Na janela pública, cada quarteto ainda não chamado ocupa uma posição.
      // A chave prevista só entra depois desses grupos, quando houver vaga.
      // Isso não altera a autorização operacional para chamar a eliminatória.
      var quartetClassification = nextGames.filter(function (game) { return !isEliminationGame(game); });
      var quartetElimination = nextGames.filter(isEliminationGame);
      quartetClassification.sort(officialQueueCompare || function (a, b) {
        return timestamp(a.source?.scheduledAt) - timestamp(b.source?.scheduledAt) ||
          Number(a.number || 0) - Number(b.number || 0);
      });
      if (nextMatch && (Number(nextMatch.phaseIndex || 0) === 0 ||
          (window.ScoreplaceNextMatch?.knownSide(nextMatch.p1) &&
            window.ScoreplaceNextMatch.knownSide(nextMatch.p2)))) {
        var quartetPinned = quartetClassification.concat(quartetElimination).find(function (game) {
          return game.source === nextMatch;
        });
        if (quartetPinned) {
          quartetClassification = quartetClassification.filter(function (game) { return game !== quartetPinned; });
          quartetElimination = quartetElimination.filter(function (game) { return game !== quartetPinned; });
          quartetClassification.unshift(quartetPinned);
        }
      }
      nextGames = quartetClassification.concat(quartetElimination);
    }
    var upcomingSlots = 2 * Math.max(1, courtNames.length);
    nextGames = nextGames.reduce(function (visible, game) {
      if (upcomingSlots <= 0) return visible;
      if (Array.isArray(game.series) && game.series.length) {
        if (game.quartetDayGroup) {
          visible.push(game);
          upcomingSlots--;
          return visible;
        }
        var series = game.series.slice(0, upcomingSlots);
        visible.push(Object.assign({}, game, { series: series }));
        upcomingSlots -= series.length;
      } else {
        visible.push(game);
        upcomingSlots--;
      }
      return visible;
    }, []);
    nextGames.forEach(function (game) { delete game.source; });
    var zone = eventZone(t);
    var today = localDay(now, zone);
    // A TV acompanha o dia corrente. Antes do primeiro placar, não reutiliza os
    // resultados do dia anterior, que dariam a impressão de jogos concluídos hoje.
    var resultDay = today;
    var resultsPolicy = window.ScoreplaceTvResultVisibility.effective(t, groupVariant);
    var results = matches.concat(tieMatches).filter(function (m) { return m && occupancy.isFinished(m) && !m.isBye && !m.isSitOut &&
      matchDay(m, zone) === resultDay && window.ScoreplaceTvResultVisibility.visible(resultsPolicy, m); })
      .sort(function (a, b) { return timestamp(b.resultAt || b.completedAt || b.scheduledAt) - timestamp(a.resultAt || a.completedAt || a.scheduledAt); })
      .map(function (m) {
        var ended = timestamp(m.resultAt || m.completedAt);
        var gameStart = timestamp(m.startedAt);
        var estimatedMs = Number(m.estimatedDurationMs);
        var duration = !m.wo && estimatedMs >= 1000 && Number.isFinite(estimatedMs)
          ? '≈' + clock.elapsed(0, estimatedMs)
          : (!m.wo && ended > gameStart && gameStart > 0 ? clock.elapsed(gameStart, ended) : '');
        var series = m.isMonarch && !m.isTieBreak && !independentRotation(t,m) ? matches.filter(function (peer) {
          return peer && peer.isMonarch && !peer.isTieBreak &&
            String(peer.category || '') === String(m.category || '') &&
            Number(peer.phaseIndex || 0) === Number(m.phaseIndex || 0) &&
            String(peer.round) === String(m.round) &&
            String(peer.monarchGroup) === String(m.monarchGroup);
        }).sort(function (a, b) {
          return Number(a._gameNum || a.scheduledGameNumber || 0) - Number(b._gameNum || b.scheduledGameNumber || 0);
        }) : [];
        var seriesIndex = series.findIndex(function (peer) { return String(peer.id) === String(m.id); });
        var seriesPosition = series.length > 1 && seriesIndex >= 0 ? (seriesIndex + 1) + ' de ' + series.length : '';
        var resultTime = ended
          ? new Intl.DateTimeFormat('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ended))
          : 'Horário indisponível';
        var hasScore = !m.wo && ended > 0 && ((m.scoreP1 != null && m.scoreP2 != null) ||
          (Array.isArray(m.sets) && m.sets.some(function (set) { return set && set.gamesP1 != null && set.gamesP2 != null; })));
        var resultGroup = String(m.isMonarch ? monarchGroupName(t, m) : (m.officialGroupLabel || m.scheduledGroupLabel || '')).trim();
        if (/^[A-Z]\d*$/i.test(resultGroup)) resultGroup = 'Grupo ' + resultGroup.toUpperCase();
        return { id: String(m.id || ''), resultAt: ended, hasScore: hasScore, number: m._gameNum || m.scheduledGameNumber || m.matchNumber || '', officialNumber:m.officialGameNumber, phaseIndex:Number(m.phaseIndex || 0), time: resultTime, category: String(m.category || ''), stage: courtPhase(m), groupName: resultGroup, seriesPosition: seriesPosition, a: sideName(t, m, 'p1'), b: sideName(t, m, 'p2'),
          ta: teamFor(m, 1, teams), tb: teamFor(m, 2, teams), scoreA: m.wo ? 'W.O.' : gameScore(m, 1, true), scoreB: m.wo ? 'W.O.' : gameScore(m, 2, true), duration: duration };
      });
    // Uma decisão por W.O. pode entrar no histórico depois do placar mais
    // recente; o destaque é sempre do último jogo com placar efetivamente salvo.
    var latestScoreIndex = results.findIndex(function (result) { return result.hasScore; });
    if (latestScoreIndex > 0) results.unshift(results.splice(latestScoreIndex, 1)[0]);
    var site = String(window.SCOREPLACE_URL || 'https://scoreplace.app').replace(/\/$/, '');
    var publicId = /^tour_[0-9]{13}_[a-f0-9]{32}$/.test(String(t.id || '')) ? String(t.id) : '';
    var qrUrl = site + '/open.html' + (publicId ? '?t=' + encodeURIComponent(publicId) : '');
    var matchChoices = matches.filter(function (m) { return m && m.id && !m.isBye && !m.isSitOut; }).map(function (m) {
      var label = m.officialGameNumber != null
        ? ['JOGO ' + m.officialGameNumber, String(m.category || m.bracket || ''),
          String(m.isMonarch ? monarchGroupName(t, m) : (m.officialGroupLabel || m.scheduledGroupLabel || '')),
          m.isThirdPlace ? '3º lugar' : ''].filter(Boolean).join(' · ')
        : 'JOGO ' + (m._gameNum ?? m.scheduledGameNumber ?? m.matchNumber ?? '') +
          ' · ' + String(m.bracket || m.category || '') + (m.isThirdPlace ? ' · 3º lugar' : '');
      return { id: String(m.id), label: label };
    });
    var selectedMatches = {};
    if (tvLayout) ['live1', 'live2', 'live3', 'live4'].forEach(function (id) {
      var source = tvLayout.sections[id].source;
      var m = source && matches.find(function (item) { return item && String(item.id) === source; });
      if (!m) return;
      var scoring = typeof window._effectiveScoring === 'function' ? window._effectiveScoring(t, m) : (m.scoring || t.scoring || {});
      // O placar ponto a ponto do torneio é publicado em liveScores. O documento
      // canônico do jogo recebe o resultado apenas no encerramento da partida.
      var liveScore = livePointScore(t, m, occupancy);
      var liveState = liveScore && liveScore.state;
      var playedSets = liveState && Array.isArray(liveState.sets) ? liveState.sets :
        (Array.isArray(m.sets) ? m.sets : []);
      var plan = typeof window._matchSetPlan === 'function'
        ? window._matchSetPlan(scoring, m, { sets: playedSets }) : null;
      var setsToWin = Math.max(1, Number(scoring && scoring.setsToWin) || (playedSets.length > 1 ? 2 : 1));
      var bestOf = plan && plan.multi ? plan.bestOf : setsToWin * 2 - 1;
      var won = [0, 0];
      playedSets.forEach(function (set, index) {
        if (liveState && index === playedSets.length - 1) return;
        if (Number(set.gamesP1) > Number(set.gamesP2)) won[0]++;
        else if (Number(set.gamesP2) > Number(set.gamesP1)) won[1]++;
      });
      var setColumns = plan && plan.multi ? plan.columns.map(function (col) { return { label: col.label, set: col.set || null }; }) :
        Array.from({ length: Math.min(bestOf, Math.max(bestOf > 1 ? 2 : 1, playedSets.length + (won[0] && won[1] ? 1 : 0))) }, function (_, i) { return { label: String(i + 1), set: playedSets[i] || null }; });
      if (liveState && plan && plan.multi) setColumns.forEach(function (col, index) { col.set = playedSets[index] || null; });
      var livePoints = liveScore ? liveScore.points : null;
      selectedMatches[id] = { number: m._gameNum || m.scheduledGameNumber || m.matchNumber || '', officialNumber:m.officialGameNumber,
        category: String(m.category || m.tierLabel || ''), bracket: String(m.bracket || ''),
        third: !!m.isThirdPlace, a: sideName(t, m, 'p1'), b: sideName(t, m, 'p2'),
        scoreA: gameScore(m, 1, true), scoreB: gameScore(m, 2, true), livePoints:livePoints,
        bestOf: bestOf, headline: liveState ? 'AO VIVO · PONTOS ' + livePoints[0] + ' × ' + livePoints[1] :
          (plan && plan.multi ? plan.headline : 'MELHOR DE ' + bestOf + ' · ' + (m.winner ? won[0] + ' × ' + won[1] : 'SET ' + Math.min(bestOf, playedSets.length + 1))),
        setColumns: setColumns, scheduledAt: m.scheduledAt || '',
        winnerSide: typeof window._matchWinnerSide === 'function' ? window._matchWinnerSide(m) :
          (m.winner === 'p1' ? 1 : m.winner === 'p2' ? 2 : 0) };
    });
    var lineKeys = Array.from(new Set(matches.map(function (m) { return m && String(m.bracket || 'main'); }).filter(Boolean)));
    var lineChoices = lineKeys.map(function (key) {
      return { key: key, label: key === 'gold' ? 'Ouro' : key === 'silver' ? 'Prata' : key === 'main' ? 'Principal' : key };
    });
    var lineStandings = {};
    if (tvLayout) ['standing1', 'standing2', 'standing3', 'standing4'].forEach(function (id) {
      var key = tvLayout.sections[id].source;
      if (!key) return;
      var lm = matches.filter(function (m) { return m && String(m.bracket || 'main') === key; });
      var saved = t.classifFinalDaLinha && t.classifFinalDaLinha[key];
      var progressive = typeof window._classifEntriesFromMatches === 'function' ? window._classifEntriesFromMatches(t, lm) : [];
      var base = Array.isArray(saved) && saved.length ? saved : progressive;
      var rows = base.map(function (entry) { return { name: String(entry.name || ''), pos: Number(entry.pos || 0) }; })
        .filter(function (entry) { return entry.name && entry.pos > 0; });
      // Só os confrontos explicitamente escolhidos para a tela de finais
      // definem o pódio. A última rodada de uma liga não é uma final.
      var focusMatches = tvLayout ? ['live1', 'live2', 'live3', 'live4'].map(function (boxId) {
        var source = tvLayout.sections[boxId] && tvLayout.sections[boxId].source;
        return source && lm.find(function (m) { return m && String(m.id) === String(source); });
      }).filter(Boolean) : [];
      var finalMatch = focusMatches.find(function (m) { return !m.isThirdPlace && !m.isBye && !m.isSitOut; });
      var thirdMatch = focusMatches.find(function (m) { return m.isThirdPlace; });
      if (finalMatch) rows = rows.filter(function (entry) { return entry.pos !== 1 && entry.pos !== 2; });
      if (thirdMatch) rows = rows.filter(function (entry) { return entry.pos !== 3 && entry.pos !== 4; });
      [[finalMatch, 1], [thirdMatch, 3]].forEach(function (pair) {
        var m = pair[0], start = pair[1];
        if (!m || !m.winner) return;
        var side = typeof window._matchWinnerSide === 'function' ? window._matchWinnerSide(m) :
          (m.winner === 'p1' ? 1 : m.winner === 'p2' ? 2 : 0);
        if (side !== 1 && side !== 2) return;
        rows.push({ name: sideName(t, m, side === 1 ? 'p1' : 'p2'), pos:start });
        rows.push({ name: sideName(t, m, side === 1 ? 'p2' : 'p1'), pos:start + 1 });
      });
      lineStandings[id] = { key:key, title:(lineChoices.find(function (choice) { return choice.key === key; }) || {}).label || key,
        rows:rows.filter(function (entry) { return entry.name && entry.pos > 0; })
          .sort(function (a, b) { return a.pos - b.pos || a.name.localeCompare(b.name); }) };
    });
    var cover = typeof window._tournamentCoverBackground === 'function'
      ? window._tournamentCoverBackground(Object.assign({}, t, { coverMode: 'color' })) : null;
    var primary = /^#[0-9a-f]{6}$/i.test(String(t.coverColor || '')) ? t.coverColor : '#0d1b2e';
    var secondary = /^#[0-9a-f]{6}$/i.test(String(t.coverGradientColor || '')) ? t.coverGradientColor : primary;
    var title = /^#[0-9a-f]{6}$/i.test(String(t.titleColor || '')) ? t.titleColor : '#ffffff';
    var theme = { background: cover ? cover.css : '#060d1a', primary: primary, secondary: secondary, title: title };
    if (String(t.id) === MOVEER_FINALS_ID) theme = {
      background:'radial-gradient(ellipse at 8% 2%,#4a096d 0%,transparent 34%),radial-gradient(ellipse at 96% 96%,#064d65 0%,transparent 28%),#09001b',
      primary:'#5e16a3', secondary:'#00d5e9', title:'#ffffff'
    };
    var realGames = matches.filter(function (m) { return m && !m.isBye && !m.isSitOut && Number(m.scheduledGameNumber || m._gameNum || m.matchNumber) > 0; });
    var rankings = onAirRankingSections(t, matches, rankingSections(t, matches, teams), now,
      function (game) { return occupancy.isFinished(game); });
    var tournamentComplete = realGames.some(function (m) { return Number(m.phaseIndex || 0) > 0; }) &&
      realGames.every(occupancy.isFinished) && !allActive.length;
    return { id: String(t.id || ''), name: String(t.name || ''), logo: typeof window._tourLogoSrc === 'function' ? window._tourLogoSrc(t) : '',
      logoShape: t.logoShape === 'circle' ? 'circle' : 'square',
      logoRadius: typeof window._tournamentLogoRadius === 'function'
        ? window._tournamentLogoRadius(t) : (t.logoShape === 'circle' ? '50%' : '14%'),
      tvLayout: tvLayout, tvContentDensity: window.ScoreplaceTvContentDensity ? window.ScoreplaceTvContentDensity.normalize(options.contentDensity) : null,
      eventBoard: isMonarchPairElimination(t) || super8Rows.length > 0 || (!t.externalOfficialDraw && !!fast8) || groupVariant, theme: theme,
      qrUrl: qrUrl, qrImage: typeof window._qrCodeUrl === 'function' ? window._qrCodeUrl(qrUrl, 320, false) :
        'https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=' + encodeURIComponent(qrUrl) + '&bgcolor=ffffff&color=1a1e2e&margin=10',
      courts: courtCards, nextGame: nextGame, nextGames: nextGames, tournamentComplete:tournamentComplete, waitingForTie:!!(nextSelection && nextSelection.waitingForTie),
      rankings: rankings, results: results, resultDay: resultDay,
      resultsVisibilityError: !!resultsPolicy.error,
      finalPlacements: typeof window._categoryFinalPlacements === 'function'
        ? window._categoryFinalPlacements(t).filter(function (section) {
          return !groupVariant || moveerCompletedCategories.has(String(section.category || ''));
        }) : [],
      matchChoices: matchChoices, selectedMatches: selectedMatches, lineChoices: lineChoices, lineStandings: lineStandings,
      contingencyLabel: window.ScoreplaceContingencyUI?.tvLabel(String(t.id)) || '',
      brackets: bracketSections(t, matches), moveerEvent:String(t.id) === MOVEER_FINALS_ID,
      moveerOnAir:groupVariant, groupVariant:groupVariant, groupQuartetOnAir:groupQuartetOnAir,
      moveerRows:moveerRows, moveerAt:moveerAt, operationalDay:groupVariant ? operationalDay : '',
      operationalClockMs:groupVariant ? operationalClockMs : NaN,
      tvRotation:(function(){ try { return window.ScoreplaceTvLayout.normalizeRotation(t.tvRotation,t.id,t.tvRotation); } catch(e) { return null; } })(),
      moveerStarted:visibleMoveerRows.some(function (row) { return row.started || row.active || row.finished; }),
      moveerAllFinished:visibleMoveerRows.length > 0 && visibleMoveerRows.every(function (row) { return row.finished; }),
      timing: timing };
  };
  function playerRows(label, uids, series, opts) {
    var players = String(label || '').split(' / ').map(function (name) { return name.trim(); }).filter(Boolean);
    return players.map(function (name, index) {
      var uid = uids && uids[index] || '';
      var avatar = typeof window._personAvatarHtml === 'function'
        ? window._personAvatarHtml(uid, name, '', ' class="tv-player-photo" alt=""') : '';
      return '<span>' + avatar + (series ? '<b class="tv-series-player-name">' + esc(name) + '</b>' :
        opts && opts.wrapText ? '<span class="tv-player-text">' + esc(name) + '</span>' : esc(name)) + '</span>';
    }).join('');
  }
  function sideHtml(label, team, score, options, uids, mirror, livePoints) {
    team = team || { color: '#94a3b8', name: '' };
    return '<div class="tv-side' + (mirror ? ' tv-side-right' : '') + '" style="--team:' + esc(team.color) + '">' + (options.teams && team.name ? '<span class="tv-team-tag">' + esc(team.name) + '</span>' : '') +
      (options.players ? '<div class="tv-players">' + playerRows(label, uids, false, {wrapText:!!options.wrapText}) + '</div>' : '') +
      (options.score && score !== '' ? '<strong class="tv-score">' + esc(score) + '</strong>' +
        (Array.isArray(livePoints) && livePoints.length > 0 ? '<span class="tv-live-points"><small>PONTOS</small><b>' + esc(livePoints[mirror ? 1 : 0]) + '</b></span>' : '') : '') + '</div>';
  }
  function gamesPercent(row) {
    var rate=window.ScoreplaceSuperEight?.gamesRate;
    if(typeof rate!=='function') throw new Error('Atualize o aplicativo para ler o percentual de games.');
    return Math.round(rate(row)*100);
  }
  function movementHtml(change) {
    change = Number(change) || 0;
    if (!change) return '';
    var state = change > 0 ? 'up' : change < 0 ? 'down' : 'same';
    var label = change > 0 ? 'Subiu ' + change + ' posições' : change < 0 ? 'Desceu ' + Math.abs(change) + ' posições' : 'Manteve a posição';
    return '<span class="tv-standing-movement tv-standing-' + state + '" title="' + label + '" aria-label="' + label + '">' +
      (change > 0 ? '▲' + change : '▼' + Math.abs(change)) + '</span>';
  }
  function fast8StandingsHtml(groups, compactCategory) {
    return groups.map(function(group) {
      return '<section class="tv-fast8-standing"><header class="tv-fast8-standing-heading"><h3>Grupo '+esc(String(group.label).replace(/^Grupo\s+/i,''))+'</h3><small>'+(compactCategory ? '' : '· '+esc(onAirCategoryTitle(group.category))+' ')+
        '('+esc(group.completedRound)+'/'+esc(group.rounds)+')</small></header>'+
        '<table><thead><tr><th>#</th><th>Atleta</th><th title="Variação de posições desde a rodada anterior"><span class="tv-standing-arrows"><span>▲</span><span>▼</span></span></th><th>V</th><th>D</th><th title="Saldo de games">Saldo<br>games</th><th>%</th></tr></thead><tbody>'+
        group.standings.map(function(row,index) {
          var diff=Number(row.gamesWon || 0)-Number(row.gamesLost || 0),rate=gamesPercent(row);
          var tieRank=Number(row.tieRank), tied=Number.isInteger(tieRank)&&tieRank>0;
          var qualified=typeof row.inAdvance==='boolean'?row.inAdvance:index<group.cutoff;
          var classes=tied?['tv-fast8-tied']:(qualified?['tv-fast8-qualifying']:[]);
          if(row.selectedByDraw) classes.push('tv-fast8-draw-chosen');
          var rowClass=classes.join(' ');
          return '<tr'+(rowClass?' class="'+rowClass+'"':'')+'><td>'+(row.position||index+1)+'º</td><td><span class="tv-standing-name" title="'+esc(row.name)+'">'+esc(row.name)+'</span>'+
            '</td><td>'+movementHtml(row.change)+'</td><td>'+row.wins+'</td><td>'+row.losses+'</td><td>'+(diff>=0?'+':'')+diff+'</td><td>'+rate+'%</td></tr>';
        }).join('')+'</tbody></table><small>Faixa de avanço: '+group.cutoff+'</small></section>';
    }).join('');
  }
  var tvDrawChosenStyles='.tv-fast8-standing,.tv-super8-standing{--tv-draw-chosen-color:#86efac}.tv-fast8-standing tr.tv-fast8-draw-chosen,.tv-super8-standing tr.tv-super8-draw-chosen{background:#173b2a!important}.tv-fast8-standing tr.tv-fast8-draw-chosen .tv-standing-name,.tv-super8-standing tr.tv-super8-draw-chosen .tv-standing-name{color:var(--tv-draw-chosen-color)!important;font-weight:800}.tv-fast8-standing tr.tv-fast8-draw-chosen .tv-standing-name:after,.tv-super8-standing tr.tv-super8-draw-chosen .tv-standing-name:after{content:" ✓";font-size:.8em;font-weight:900}';
  function fast8CourtsHtml(cards,options) {
    options=options || {court:true,number:true,category:true,players:true,score:true,timer:true};
    var groups = cards[0].fast8Groups;
    function side(name,uids,score,right,livePoints) {
      return '<div class="tv-series-side'+(right?' tv-series-right':'')+'">'+
        (options.players?'<div class="tv-fast8-players">'+playerRows(name,uids,true).replace(/tv-series-player-name/g,'tv-fast8-player-name')+'</div>':'')+
        (options.score?'<strong class="tv-score">'+esc(score)+'</strong>'+
          (Array.isArray(livePoints)&&livePoints.length?'<span class="tv-live-points"><small>PONTOS</small><b>'+esc(livePoints[right?1:0])+'</b></span>':''):'')+'</div>';
    }
    function game(card) {
      var identity=' data-tv-court="'+esc(card.name)+'" data-court-occurrence="'+(card.nameOccurrence || 0)+'"';
      var active=!!(card.number || card.a || card.b);
      return '<article class="tv-fast8-court'+(active?' tv-fast8-active':'')+(card.latest?' tv-court-latest':'')+'"'+identity+'>'+
        '<header><h2>'+(options.court?esc(card.name):'')+(card.fast8Group?(options.court?' · ':'')+'Grupo '+esc(card.fast8Group):'')+'</h2>'+
        '</header><div class="tv-fast8-game-card">'+
        (active?(options.number?'<b class="tv-fast8-number">JOGO '+esc(shownNumber(card))+
          (card.rounds?' <span>('+card.round+'/'+card.rounds+')</span>':'')+'</b>':'')+(options.category?'<small>'+esc(onAirCategoryTitle(card.category))+'</small>':'')+'<div class="tv-fast8-match">'+
          side(card.a,card.aUids,card.scoreA,false,card.livePoints)+'<span class="tv-fast8-versus">VS</span>'+side(card.b,card.bUids,card.scoreB,true,card.livePoints)+'</div>'+
          (options.timer?'<footer><strong data-tv-start="'+card.timerStart+'" data-tv-court-clock>00:00:00</strong></footer>':''):
          '<p>Livre</p>')+'</div></article>';
    }
    return '<style>'+fast8Styles+tvDrawChosenStyles+'</style><div class="tv-fast8-board"><div class="tv-fast8-courts">'+cards.map(game).join('')+
      '</div><div class="tv-fast8-rankings">'+fast8StandingsHtml(groups)+'</div></div>';
  }
  function groupSponsorUrl(snapshot,target,offset) {
    if (snapshot.groupQuartetOnAir) return '';
    if (snapshot.moveerEvent) {
      if (target === 'standing') {
        var sponsorIndex=moveerStandingSponsorIndex(snapshot);
        return sponsorIndex < 0 ? '' : MOVEER_TV_ASSETS+MOVEER_SPONSORS[sponsorIndex];
      }
      var index = (offset || 1)-1;
      return index < 0 || index >= 6 ? '' : MOVEER_TV_ASSETS+MOVEER_SPONSORS[index];
    }
    var slides=snapshot.tvRotation && snapshot.tvRotation.enabled && snapshot.tvRotation.placement === 'group'
      ? snapshot.tvRotation.slides.filter(function(slide) { return slide.target === target && slide.assets.length; }) : [];
    if (slides.length) {
      var cycle=slides.reduce(function(total,slide) { return total+slide.durationSeconds; },0);
      var second=Math.floor((Number(snapshot.moveerAt || Date.now())+(snapshot.moveerEvent ? (offset || 0)*2500 : 0))/1000)%cycle;
      for (var i=0;i<slides.length;i++) {
        if (second < slides[i].durationSeconds) return slides[i].assets[(offset || 0)%slides[i].assets.length];
        second-=slides[i].durationSeconds;
      }
    }
    return target === 'standing' && snapshot.moveerRows && snapshot.moveerRows.length === 4
      ? '' : snapshot.logo || '';
  }
  function moveerBrandHtml(url,slot) {
    var eventMark=/event-logo-official\.jpeg(?:[?#].*)?$/.test(url);
    return '<span class="tv-moveer-brand'+(eventMark?' tv-moveer-brand-event':'')+'" data-tv-brand="'+esc(slot)+'">'+
      (eventMark ? '<span class="tv-moveer-event-mark" role="img" aria-label="Moveer Séries 2026 Finals"></span>' :
        '<img src="'+esc(url)+'" alt="'+(slot === 'event' ? 'Logo do torneio' : 'Patrocinador do torneio')+'">')+'</span>';
  }
  function courtsHtml(cards,options,moveerEvent,moveerAt,snapshot) {
    if (moveerEvent) return '<style>'+fast8Styles+'</style><div class="tv-fast8-courts tv-moveer-board tv-moveer-courts">'+
      cards.map(function(card,index) {
        var idle=!card.number && !card.a && !card.b;
        var asset=idle && !snapshot.groupQuartetOnAir ? groupSponsorUrl(snapshot,'idleCourt',1+index) : '';
        var cardOptions=snapshot.groupQuartetOnAir ? Object.assign({}, options || {court:true,number:true,category:true,teams:true,players:true,score:true,timer:true}, {singleActiveGame:true,wrapText:true}) : options;
        return cardHtml(card,cardOptions,asset,'court-'+index);
      }).join('')+'</div>';
    if (cards[0] && cards[0].fast8Groups) return fast8CourtsHtml(cards,options);
    var rendered=cards.map(function(card) {
      if(card.super8GroupMember) return '';
      if(!card.super8Group) return cardHtml(card,snapshot && snapshot.groupQuartetOnAir ? Object.assign({}, options || {court:true,number:true,category:true,teams:true,players:true,score:true,timer:true}, {singleActiveGame:true,wrapText:!!(snapshot && snapshot.groupQuartetOnAir)}) : options);
      options=options || {court:true,number:true,category:true,players:true,score:true,timer:true};
      var group=card.super8Group;
      var waitingLabel=typeof window._t==='function' ? window._t(group.loading?'tv.super8.loadingGames':'tv.super8.awaitingDraw') :
        (group.loading?'Carregando jogos':'Aguardando sorteio');
      var active=group.courts.map((court,lane)=>court.active && group.games.find(game=>game.lane===lane && game.status==='active'));
      var next=group.courts.map((court,lane)=>group.games.filter(game=>game.lane===lane && game.status==='waiting' &&
        (!active[lane] || game.round>active[lane].round)).sort((a,b)=>a.round-b.round || Number(a.number)-Number(b.number))[0]);
      var anchors=group.courts.map(function(c,i) {
        return '<span class="tv-super8-court-anchor" style="left:'+i*50+'%" data-tv-court="'+esc(c.name)+'" data-court-occurrence="'+c.occurrence+'"></span>';
      }).join('');
      function gameHtml(game) {
        if(!game)return '<div class="tv-super8-empty-slot" aria-hidden="true"></div>';
        function side(name,uids,score,n) {
          var result=game.status==='done' && game.winnerSide ? (game.winnerSide===n?' tv-series-win':' tv-series-loss') : '';
          return '<div class="tv-series-side'+(n===2?' tv-series-right':'')+result+'">'+(options.players?'<div class="tv-series-players">'+playerRows(name,uids,true)+'</div>':'')+
            (options.score?'<strong>'+esc(score===''?'–':score)+'</strong>':'')+'</div>';
        }
        return '<div class="tv-series-game tv-series-'+game.status+(game.latestUpdate?' tv-series-latest-update':'')+'" data-super8-round="'+esc(game.round)+'"><b>'+(options.number?'JOGO '+esc(shownNumber(game)):'')+'<small>('+game.round+'/'+group.rounds+')</small></b>'+
          side(game.a,game.aUids,game.scoreA,1)+'<span class="tv-series-versus">×</span>'+side(game.b,game.bUids,game.scoreB,2)+'</div>';
      }
      return '<div class="tv-super8-group" data-super8-group="'+esc(group.key)+'">'+
        '<article class="tv-court tv-court-series"><div class="tv-court-top"><h2>'+(options.court?esc(group.courts.map(c=>c.name).join(' e '))+' · ':'')+esc('Grupo '+group.label)+'</h2>'+
        (options.category?'<span>'+esc(onAirCategoryTitle(group.category))+'</span>':'')+'<b class="tv-court-phase">'+(group.games.length ? group.rounds+' rodadas · '+group.games.length+' jogos' : esc(waitingLabel))+'</b></div>'+
        '<div class="tv-super8-content"><div class="tv-super8-play">'+anchors+'<div class="tv-super8-headings">'+group.courts.map(function(court,lane) {
          return '<section class="tv-super8-lane"><div class="tv-super8-lane-header"><h3>'+esc(court.name)+'</h3>'+(
            options.timer && active[lane] && active[lane].timerStart ? '<strong data-tv-start="'+active[lane].timerStart+'" data-tv-court-clock>00:00:00</strong>' : '')+'</div></section>';
        }).join('')+'</div><div class="tv-super8-body"><div class="tv-super8-games">'+
        '<div class="tv-super8-round'+(active.every(Boolean) && active[0].round===active[1].round?' tv-super8-round-called':'')+'">'+
          group.courts.map((court,lane)=>active[lane]?gameHtml(active[lane]):'<p class="tv-super8-free-label">'+esc(court.active?waitingLabel:'Livre')+'</p>').join('')+'</div>'+
        '<div class="tv-super8-round tv-super8-next">'+next.map(game=>'<div class="tv-super8-next-slot"><span class="tv-super8-next-label">Próximo</span>'+gameHtml(game)+'</div>').join('')+'</div>'+
        '</div></div></div><section class="tv-super8-standing" aria-label="Classificação do grupo '+esc(group.label)+'">'+
        '<h3>Classificação parcial · Grupo '+esc(group.label)+'</h3><table><thead><tr><th>#</th><th>Atleta</th><th title="Variação de posições desde a rodada anterior"><span class="tv-standing-arrows"><span>▲</span><span>▼</span></span></th><th>V</th><th>D</th><th title="Saldo de games">Saldo<br>games</th><th>%</th></tr></thead><tbody>'+
        (group.standings || []).map(function(r,index) {
          var diff=Number(r.gamesWon || 0)-Number(r.gamesLost || 0), rate=gamesPercent(r);
          var qualified=typeof r.inAdvance==='boolean'?r.inAdvance:index<group.cutoff;
          var classes=qualified?['tv-super8-qualifying']:[];
          if(r.selectedByDraw) classes.push('tv-super8-draw-chosen');
          return '<tr'+(classes.length?' class="'+classes.join(' ')+'"':'')+'><td>'+(r.position||index+1)+'º</td><td><span class="tv-standing-name" title="'+esc(r.name)+'">'+esc(r.name)+'</span></td><td>'+movementHtml(r.change)+'</td><td>'+r.wins+'</td><td>'+r.losses+'</td><td>'+(diff>=0?'+':'')+diff+'</td><td>'+rate+'%</td></tr>';
        }).join('')+'</tbody></table><p>Faixa de avanço: '+group.cutoff+'</p></section></div></article></div>';
    }).join('');
    // Surviving TV windows can receive new markup from a refreshed controller.
    // Keep this layout's CSS attached to its markup as well as the new document head.
    return (cards.some(card=>card.super8Group)?'<style data-tv-super8-layout>'+super8Styles+tvDrawChosenStyles+'</style>':'')+rendered;
  }
  function cardHtml(card, options, moveerIdleLogo, moveerBrandSlot) {
    options = options || { court: true, number: true, category: true, teams: true, players: true, score: true, timer: true };
    var seriesPosition = card.seriesPosition || card.round;
    var seriesLength = card.seriesLength || card.rounds;
    var seriesSuffix = seriesPosition && seriesLength ? ' (' + esc(seriesPosition) + '/' + esc(seriesLength) + ')' : '';
    var gameHeading = options.number ? ' · JOGO ' + esc(shownNumber(card)) + seriesSuffix : '';
    var identity = ' data-tv-court="' + esc(card.name) + '" data-court-occurrence="' + (card.nameOccurrence || 0) + '"';
    if (!card.number && !card.a && !card.b) return '<article class="tv-court empty' + (moveerIdleLogo ? ' tv-moveer-idle-court' : '') + '"' + identity + '>' +
      (options.court ? '<div class="tv-court-top"><h2>' + esc(card.name) + '</h2></div>' : '') +
      (moveerIdleLogo ? moveerBrandHtml(moveerIdleLogo,moveerBrandSlot) : '') + '</article>';
    if (card.series && options.singleActiveGame) {
      var currentIndex = Math.max(0, card.series.findIndex(function (game) { return game.status === 'active'; }));
      var focusedGames = card.series.map(function (game, index) {
        return '<div class="tv-series-focus-panel" data-tv-series-panel="' + index + '" data-tv-game-number="' + esc(shownNumber(game)) + '"' + (index === currentIndex ? '' : ' hidden') + '>' +
          sideHtml(game.a, game.ta, game.scoreA, options, game.aUids, false, game.livePoints) + '<div class="tv-versus">VS</div>' +
          sideHtml(game.b, game.tb, game.scoreB, options, game.bUids, true, game.livePoints) +
          (options.timer && game.timerStart ? '<div class="tv-court-footer"><strong data-tv-start="' + game.timerStart + '" data-tv-court-clock>00:00:00</strong></div>' : '') + '</div>';
      }).join('');
      var selectedSeriesGame = card.series[currentIndex] || card.series[0];
      var seriesNav = '<strong class="tv-series-nav">JOGO ' + esc(shownNumber(selectedSeriesGame)) + ' (' + esc(selectedSeriesGame.seriesPosition) + '/' + esc(selectedSeriesGame.seriesLength) + ')</strong>';
      return '<article class="tv-court tv-court-active tv-court-series-focus' + (card.latest ? ' tv-court-latest' : '') + '"' + identity + '>' +
        '<div class="tv-court-top"><h2>' + (options.court ? esc(card.name) + ' · ' + seriesNav : '') + '</h2>' +
        '<b class="tv-court-phase">' + esc(card.phase || '') + '</b>' +
        (options.category ? '<span>' + esc(onAirCategoryTitle(card.category)) + '</span>' : '') +
        '</div><div class="tv-series-focus-games">' + focusedGames + '</div></article>';
    }
    if (card.series && !options.singleActiveGame) return '<article class="tv-court tv-court-series"' + identity + '><div class="tv-court-top"><h2>' + (options.court ? esc(card.name) + gameHeading : '') + '</h2><b class="tv-court-phase">' + esc(card.phase || '') + '</b>' + (options.category ? '<span>' + esc(onAirCategoryTitle(card.category)) + '</span>' : '') + '</div><div class="tv-series-games">' +
      card.series.map(function (game) {
        function side(label, uids, score, direction, outcome) {
          return '<div class="tv-series-side tv-series-' + direction + (outcome ? ' tv-series-' + outcome : '') + '"><div class="tv-series-players">' + playerRows(label, uids, true) + '</div>' +
            (options.score ? '<strong class="tv-score">' + esc(score === '' ? '–' : score) + '</strong>' +
              (Array.isArray(game.livePoints) && game.livePoints.length ? '<span class="tv-live-points"><small>PONTOS</small><b>' + esc(game.livePoints[direction === 'right' ? 1 : 0]) + '</b></span>' : '') : '') + '</div>';
        }
        var winnerSide = Number(game.winnerSide) || 0;
        if (game.status === 'done' && !winnerSide && !game.wo) {
          var a = Number(game.scoreA), b = Number(game.scoreB);
          if (game.scoreA !== '' && game.scoreB !== '' && Number.isFinite(a) && Number.isFinite(b) && a !== b) winnerSide = a > b ? 1 : 2;
        }
        return '<div class="tv-series-game tv-series-' + game.status + (game.latestUpdate ? ' tv-series-latest-update' : '') + '"><b>JOGO ' + esc(shownNumber(game)) + '<small>(' + esc(game.seriesPosition) + '/' + esc(game.seriesLength) + ')</small></b>' +
          side(game.a, game.aUids, game.scoreA, 'left', game.status === 'done' && winnerSide ? (winnerSide === 1 ? 'win' : 'loss') : '') + '<span class="tv-series-versus">×</span>' + side(game.b, game.bUids, game.scoreB, 'right', game.status === 'done' && winnerSide ? (winnerSide === 2 ? 'win' : 'loss') : '') + '</div>';
      }).join('') + '</div>' +
      (options.timer ? '<div class="tv-court-footer"><strong data-tv-start="' + card.timerStart + '" data-tv-court-clock>00:00:00</strong></div>' : '') + '</article>';
    if (moveerBrandSlot && !options.singleActiveGame) return '<article class="tv-court tv-court-active tv-moveer-active-court' + (card.latest ? ' tv-court-latest' : '') + '"' + identity + '>' +
      '<div class="tv-moveer-court-heading"><h2>' + (options.court ? esc(card.name) + gameHeading : '') + '</h2><b>' + esc(card.phaseName || String(card.phase || '').split(' · ')[0]) + '</b></div>' +
      '<div class="tv-moveer-game-box"><div class="tv-moveer-game-meta"><strong>' + (options.number ? 'JOGO ' + esc(shownNumber(card)) + seriesSuffix : '') + '</strong><span>' + esc(card.groupName || '') + '</span>' +
      (options.category ? '<em>' + esc(onAirCategoryTitle(card.category)) + '</em>' : '') + '</div>' +
      sideHtml(card.a, card.ta, card.scoreA, options, card.aUids, false, card.livePoints) + '<div class="tv-versus">VS</div>' + sideHtml(card.b, card.tb, card.scoreB, options, card.bUids, true, card.livePoints) +
      (options.timer ? '<div class="tv-court-footer"><strong data-tv-start="' + card.timerStart + '" data-tv-court-clock>00:00:00</strong></div>' : '') + '</div></article>';
    return '<article class="tv-court tv-court-active' + (card.latest ? ' tv-court-latest' : '') + '"' + identity + '><div class="tv-court-top"><h2>' + (options.court ? esc(card.name) + gameHeading : '') + '</h2><b class="tv-court-phase">' + esc(card.phase || '') + '</b>' + (options.category ? '<span>' + esc(onAirCategoryTitle(card.category)) + '</span>' : '') + '</div>' +
      sideHtml(card.a, card.ta, card.scoreA, options, card.aUids, false, card.livePoints) + '<div class="tv-versus">VS</div>' + sideHtml(card.b, card.tb, card.scoreB, options, card.bUids, true, card.livePoints) +
      (options.timer ? '<div class="tv-court-footer"><strong data-tv-start="' + card.timerStart + '" data-tv-court-clock>00:00:00</strong></div>' : '') + '</article>';
  }
  function rankingHtml(section, showTitle) {
    var byGames = section.ranking === 'games_diff';
    var title = section.displayTitle || section.title;
    return '<div class="tv-ranking-group" style="--tv-ranking-rows:' + section.rows.length + '">' + (showTitle ? '<h3>' + esc(title) + '</h3>' : '') + '<div class="tv-ranking-head"><span>#</span><span>' + (section.title === 'Duplas' ? 'DUPLA' : 'TIME') + '</span><span>' + (byGames ? 'SALDO' : 'PTS') + '</span><span>GAMES</span><span class="tv-win">V</span><span class="tv-loss">D</span><span>J</span></div>' + section.rows.map(function (row, index) {
      var value = section.ranking === 'games_diff' ? (row.gamesDiff >= 0 ? '+' : '') + row.gamesDiff : row.points;
      var color = section.colors[String(row.teamId || row.id)] || '#94a3b8';
      return '<div class="tv-ranking-row"><span>' + (index + 1) + '</span><strong class="tv-ranking-team" style="--team:' + esc(color) + '">' + esc(row.name) + '</strong><b>' + esc(value) + '</b><span>' + esc(row.gamesWon) + ' - ' + esc(row.gamesLost) + '</span><span class="tv-win">' + esc(row.wins) + '</span><span class="tv-loss">' + esc(row.losses) + '</span><span>' + esc(row.played) + '</span></div>';
    }).join('') + '</div>';
  }
  function resultHtml(result, index) {
    function players(label) {
      return String(label || '').split(' / ').map(function (name) { return '<span>' + esc(name.trim()) + '</span>'; }).join('');
    }
    var a = Number(result.scoreA), b = Number(result.scoreB);
    var scoreAClass = Number.isFinite(a) && Number.isFinite(b) && a !== b ? (a > b ? ' tv-result-win' : ' tv-result-loss') : '';
    var scoreBClass = Number.isFinite(a) && Number.isFinite(b) && a !== b ? (b > a ? ' tv-result-win' : ' tv-result-loss') : '';
    return '<div class="tv-result' + (index === 0 && result.hasScore ? ' tv-result-latest' : '') + '" data-result-id="' + esc(result.id || '') + '" data-result-at="' + esc(result.resultAt || 0) + '"><small>' + esc(result.time) + ' · JOGO ' + esc(shownNumber(result)) + (result.seriesPosition ? ' (' + esc(result.seriesPosition) + ')' : '') + ' · ' + esc(onAirCategoryTitle(result.category)) + (result.stage ? ' · ' + esc(result.stage) : '') + (result.groupName ? ' · ' + esc(result.groupName) : '') + (result.duration ? ' (' + esc(result.duration) + ')' : '') + '</small>' +
      '<div class="tv-result-match"><div class="tv-result-side tv-result-left" style="--team:' + esc(result.ta.color) + '">' + (result.ta.name ? '<span class="tv-result-team">' + esc(result.ta.name) + '</span>' : '') + '<div class="tv-result-players">' + players(result.a) + '</div><strong class="tv-result-side-score' + scoreAClass + '">' + esc(result.scoreA) + '</strong></div>' +
      '<div class="tv-result-versus">VS</div>' +
      '<div class="tv-result-side tv-result-right" style="--team:' + esc(result.tb.color) + '"><strong class="tv-result-side-score' + scoreBClass + '">' + esc(result.scoreB) + '</strong><div class="tv-result-players">' + players(result.b) + '</div>' + (result.tb.name ? '<span class="tv-result-team">' + esc(result.tb.name) + '</span>' : '') + '</div></div></div>';
  }
  function nextGameHtml(games, waitingForTie, tournamentComplete, pinFirst) {
    games = Array.isArray(games) ? games : games ? [games] : [];
    if (!games.length) return '<section class="tv-upcoming"><h2>PRÓXIMOS JOGOS</h2><p>' +
      (tournamentComplete ? 'Torneio encerrado' : waitingForTie ? 'Aguardando a definição do desempate' : 'Próximos jogos ainda não definidos') + '</p></section>';
    function players(label) {
      return String(label || '').split(' / ').map(function (name) { return '<span>' + esc(name.trim()) + '</span>'; }).join('');
    }
    function gameHtml(game, index) {
      var firstClass = (index === 0 ? ' tv-upcoming-first' : '');
      if (Array.isArray(game.series) && game.series.length) return '<article class="tv-upcoming-item tv-upcoming-group' + firstClass + '"><small>' +
        esc(game.groupName) + ' · <span class="tv-upcoming-category">' + esc(onAirCategoryTitle(game.category)) + '</span>' + (game.stage ? ' · <span class="tv-upcoming-stage">' + esc(game.stage) + '</span>' : '') + '</small><div class="tv-upcoming-series">' +
        game.series.map(function (item) { return '<div class="tv-upcoming-series-game"><b>JOGO ' + esc(shownNumber(item)) + '</b><span class="tv-upcoming-series-left">' + players(item.a) +
          '</span><i>×</i><span class="tv-upcoming-series-right">' + players(item.b) + '</span></div>'; }).join('') + '</div></article>';
      return '<article class="tv-upcoming-item' + firstClass + '"><small>JOGO ' + esc(shownNumber(game)) + (game.rounds?' ('+game.round+'/'+game.rounds+')':'') + (game.groupName ? ' · '+esc(game.groupName) : '') + ' · <span class="tv-upcoming-category">' + esc(onAirCategoryTitle(game.category)) + '</span>' + (game.stage ? ' · <span class="tv-upcoming-stage">' + esc(game.stage) + '</span>' : '') + (game.blocked ? ' · <span class="tv-upcoming-pending">Aguardando definição</span>' : '') + '</small>' +
      '<div class="tv-result-match"><div class="tv-result-side tv-result-left" style="--team:' + esc(game.ta.color) + '">' + (game.ta.name ? '<span class="tv-result-team">' + esc(game.ta.name) + '</span>' : '') + '<div class="tv-result-players">' + players(game.a) + '</div></div>' +
      '<div class="tv-result-versus">VS</div>' +
      '<div class="tv-result-side tv-result-right" style="--team:' + esc(game.tb.color) + '"><div class="tv-result-players">' + players(game.b) + '</div>' + (game.tb.name ? '<span class="tv-result-team">' + esc(game.tb.name) + '</span>' : '') + '</div></div></article>'; }
    if (pinFirst || games[0].fast8) return '<section class="tv-upcoming tv-upcoming-fast8"><h2>PRÓXIMOS JOGOS</h2><div class="tv-upcoming-pinned">'+gameHtml(games[0],0)+
      '</div><div class="tv-upcoming-list" data-tv-autoscroll="upcoming">'+games.slice(1).map((g,i)=>gameHtml(g,i+1)).join('')+'</div></section>';
    return '<section class="tv-upcoming"><h2>PRÓXIMOS JOGOS</h2><div class="tv-upcoming-list" data-tv-autoscroll="upcoming">' + games.map(gameHtml).join('') + '</div></section>';
  }
  function bracketsHtml(part) {
    var rounds = part.rounds || [];
    var maxRound = rounds[rounds.length - 1] || 1;
    function roundName(round) {
      var distance = maxRound - round;
      return distance === 0 ? 'Final' : distance === 1 ? 'Semifinais' : distance === 2 ? 'Quartas de final' :
        distance === 3 ? 'Oitavas de final' : 'Fase preliminar';
    }
    var rows = (part.matches || []).filter(function (m) { return m.round === part.activeRound; });
    return '<section class="tv-brackets"><h2>ELIMINATÓRIAS · ' + esc(onAirCategoryTitle(part.category)) + '</h2>' +
      '<div class="tv-bracket-rounds">' + rounds.map(function (round) {
        return '<span class="' + (round === part.activeRound ? 'tv-bracket-round-active' : '') + '">' + esc(roundName(round)) + '</span>';
      }).join('<b>›</b>') + '</div><small>' + (part.provisional ? 'Prévia · duplas em formação' : 'Chave publicada') + '</small>' +
      '<div class="tv-bracket-list" data-tv-autoscroll="bracket-' + esc(part.category) + '">' +
      (rows.length ? rows.map(function (m) {
        return '<div class="tv-bracket-match' + (m.inCourt ? ' tv-bracket-match-in-court' : '') + '"><span>' +
          (m.third ? '3º LUGAR' : m.number ? 'JOGO ' + esc(shownNumber(m)) : 'CONFRONTO') + '</span>' +
          '<strong>' + esc(m.a || 'A definir') + '</strong><b>×</b><strong>' + esc(m.b || 'A definir') + '</strong></div>';
      }).join('') : '<p>Duplas e confrontos em formação</p>') + '</div></section>';
  }
  function qrBrandHtml() {
    // Desenho embutido: o logo não depende do carregamento de uma segunda imagem
    // na janela da TV, que pode ficar aberta enquanto o Hosting muda de versão.
    return '<div class="tv-qr-brand"><svg class="tv-scoreplace-mark" viewBox="0 0 80 60" ' +
      'xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Logo Scoreplace">' +
      '<rect x="2" y="30" width="22" height="30" rx="3" fill="#CBD5E1"/>' +
      '<rect x="29" y="10" width="22" height="50" rx="3" fill="#F59E0B"/>' +
      '<rect x="56" y="40" width="22" height="20" rx="3" fill="#FB923C"/>' +
      '<path d="M 40 0 L 42 6 L 48 6 L 43 10 L 45 16 L 40 12 L 35 16 L 37 10 L 32 6 L 38 6 Z" fill="#F59E0B"/>' +
      '</svg><span>Abra no<br>Scoreplace</span></div>';
  }
  function isEventBoard(snapshot) {
    var s = snapshot.tvLayout && snapshot.tvLayout.sections;
    if (snapshot.groupVariant && s && s.header?.visible && s.courts?.visible &&
        s.rankings?.visible && s.results?.visible && s.upcoming?.visible && s.qr?.visible &&
        s.logo && !s.logo.visible && s.courts.x <= 1 && s.courts.w >= 30 &&
        s.rankings.x >= s.courts.x + s.courts.w - .1 &&
        s.results.x >= s.rankings.x + s.rankings.w - .1 &&
        s.upcoming.x >= s.rankings.x + s.rankings.w - .1 &&
        s.qr.x >= s.upcoming.x + s.upcoming.w - .1 && s.qr.w <= 12) return true;
    return !!(snapshot.eventBoard && s && s.header && s.header.visible && s.courts && s.courts.visible &&
      s.results && s.results.visible && s.upcoming && s.upcoming.visible &&
      s.qr && s.qr.visible && s.logo && !s.logo.visible &&
      s.courts.x <= 1 && s.courts.w >= 60 &&
      s.results.x >= s.courts.x + s.courts.w - .1 &&
      s.upcoming.x >= s.courts.x + s.courts.w - .1 &&
      s.qr.x >= s.upcoming.x + s.upcoming.w - .1 && s.qr.w <= 12);
  }
  function qrTournamentLogoHtml(snapshot) {
    if (!snapshot.logo) return '';
    if (isEventBoard(snapshot)) return '<span class="tv-qr-tournament-logo tv-qr-tournament-logo-event" role="img" aria-label="Logo do torneio"><img class="tv-qr-tournament-logo-event-image" src="' + esc(snapshot.logo) + '" alt=""></span>';
    return '<img class="tv-qr-tournament-logo" src="' + esc(snapshot.logo) + '" alt="Logo do torneio">';
  }
  function finalPlacementsHtml(snapshot) {
    var sections = (snapshot.finalPlacements || []).filter(function (s) { return s.entries && s.entries.length; });
    if (!sections.length) return '';
    return '<section class="tv-final-standings" aria-label="Classificação final definida"><h3>CLASSIFICAÇÃO FINAL · POSIÇÕES DEFINIDAS</h3>' +
      sections.map(function (section) {
        var heading = section.lineLabel ? section.category + ' · ' + section.lineLabel : section.category;
        // Após formar duplas, a posição pertence à dupla. Os atletas que não
        // avançaram continuam individuais depois das vagas da eliminatória.
        var entries=(section.displayEntries || section.entries).slice()
          .sort(function (a,b) { return a.pos-b.pos; }).slice(0,8);
        var headingName=entries.some(function (entry) { return entry.isPair; }) ? 'Dupla / Atleta' : 'Atleta';
        return '<div class="tv-final-category"><h4>' + esc(heading) + '</h4>' +
          '<div class="tv-final-head"><span>#</span><span>' + headingName + '</span><span>V</span><span>D</span><span>Saldo</span><span>%</span></div>'+
          entries.map(function (entry) {
            var stats=entry.stats || {}, diff=Number(stats.gamesWon || 0)-Number(stats.gamesLost || 0);
            return '<div class="tv-final-row"><b>' + esc(entry.pos) + 'º</b><span>' + esc(entry.name) + '</span><span>'+
              esc(stats.wins || 0)+'</span><span>'+esc(stats.losses || 0)+'</span><span>'+
              (diff>=0?'+':'')+esc(diff)+'</span><span>'+gamesPercent(stats)+'%</span></div>';
          }).join('') + '</div>';
      }).join('') + '</section>';
  }
  function resultsContentHtml(snapshot, reserve) {
    var style = reserve == null ? '' : ' style="padding-right:' + reserve + '%"';
    var day = ' data-result-day="' + esc(snapshot.resultDay) + '"';
    if (snapshot.resultsVisibilityError) return '<div class="tv-results-list"' + style + day +
      '><p role="alert">Seleção de resultados indisponível. A organização deve revisar a configuração da TV.</p></div>';
    var finals = snapshot.moveerEvent && snapshot.groupVariant ? snapshot.results.filter(function (result) {
      return result.phaseIndex > 0 && /^(?:Fem A|Fem B|Fem C)$/.test(result.category);
    }).sort(function (a,b) { return Number(b.number) - Number(a.number); }) : [];
    if (finals.length) {
      var otherResults = snapshot.tournamentComplete ? '' : snapshot.results.filter(function (result) {
        return !finals.some(function (finalResult) { return finalResult.id === result.id; });
      }).map(resultHtml).join('');
      return '<div class="tv-final-results"' + style + ' aria-label="Resultados das finais">' +
        finals.map(resultHtml).join('') + '</div><div class="tv-results-list"' + style + day + '>' +
        finalPlacementsHtml(snapshot) + otherResults + '</div>';
    }
    return '<div class="tv-results-list"' + style + day + '>' +
      snapshot.results.map(resultHtml).join('') + finalPlacementsHtml(snapshot) + '</div>';
  }
  function finalBoardHtml(snapshot) {
    var sections = (snapshot.finalPlacements || []).filter(function (section) { return section.entries && section.entries.length; });
    if (!sections.length) return '<section class="tv-final-board"><h2>CLASSIFICAÇÃO FINAL</h2><p>Classificação em apuração</p></section>';
    var byCategory = {};
    sections.forEach(function (section) {
      var category = String(section.category || 'Geral');
      (byCategory[category] || (byCategory[category] = [])).push(section);
    });
    return '<section class="tv-final-board" aria-label="Classificação final do torneio"><h2>CLASSIFICAÇÃO FINAL DO TORNEIO</h2><div class="tv-final-board-categories">' +
      Object.keys(byCategory).map(function (category) {
        return '<div class="tv-final-board-category"><h3>' + esc(category) + '</h3><div class="tv-final-board-rows">' +
          byCategory[category].map(function (section) {
            return (section.lineLabel ? '<h4>' + esc(section.lineLabel) + '</h4>' : '') +
              (section.displayEntries || section.entries).map(function (entry) {
                return '<div class="tv-final-board-row"><b>' + esc(entry.pos) + 'º</b><span>' + esc(entry.name) + '</span></div>';
              }).join('');
          }).join('') + '</div></div>';
      }).join('') + '</div></section>';
  }
  function bodyHtml(snapshot) {
    var theme = snapshot.theme || { background: '#060d1a', primary: '#0d1b2e', secondary: '#0d1b2e', title: '#ffffff' };
    var logoRadius = /^(?:[0-9]|[1-4][0-9]|50)%$/.test(String(snapshot.logoRadius || '')) ? snapshot.logoRadius : '14%';
    var canonicalQuartet = snapshot.groupVariant && window.ScoreplaceTvLayout?.isCanonicalGroupPreset?.(snapshot.tvLayout);
    var density = snapshot.tvContentDensity || {};
    var densityClasses = ['courts','rankings','results','upcoming'].map(function (key) {
      return density[key] && density[key] !== 'normal' ? ' tv-density-' + key + '-' + density[key] : '';
    }).join('');
    var frame = '<div class="tv-theme' + (snapshot.logoShape === 'circle' ? ' tv-logo-circle' : '') + (snapshot.moveerEvent ? ' tv-moveer-theme' : '') + (snapshot.groupVariant ? ' tv-group-variant' : '') + (snapshot.groupQuartetOnAir ? ' tv-quartet-variant' : '') + (canonicalQuartet ? ' tv-quartet-preset' : '') + densityClasses +
      '" style="--tv-logo-radius:' + logoRadius + ';--tv-primary:' + esc(theme.primary) + ';--tv-secondary:' + esc(theme.secondary) +
      ';--tv-title:' + esc(theme.title) + ';background:' + esc(theme.background) + '">';
    if (snapshot.contingencyLabel) frame += '<div role="status" style="position:fixed;top:8px;right:8px;z-index:20;padding:.4rem .7rem;background:#493100;color:#fff;border-radius:.25rem;font-size:1rem">' + esc(snapshot.contingencyLabel) + '</div>';
    if (snapshot.tvLayout) return frame + customBodyHtml(snapshot) + '</div>';
    return frame + '<header class="tv-header">' + (snapshot.moveerEvent ? '' : (snapshot.logo ? '<img src="' + esc(snapshot.logo) + '" alt="">' : '')) + '<h1>' + esc(snapshot.name) + '</h1><time id="tv-now"></time></header>' +
      '<main class="tv-board"><div class="tv-left"><section class="tv-courts" style="--tv-court-rows:' + Math.ceil(snapshot.courts.length / 2) + '">' + (snapshot.tournamentComplete && !snapshot.groupVariant ? finalBoardHtml(snapshot) : courtsHtml(snapshot.courts,undefined,snapshot.groupVariant,snapshot.moveerAt,snapshot)) + '</section>' + nextGameHtml(snapshot.nextGames || snapshot.nextGame, snapshot.waitingForTie, snapshot.tournamentComplete, snapshot.groupVariant) + '</div>' +
      '<aside class="tv-sidebar"><section class="tv-rankings"><h2>CLASSIFICAÇÃO</h2>' +
      (snapshot.rankings.length ? snapshot.rankings.map(function (section) { return rankingHtml(section, snapshot.rankings.length > 1); }).join('') : '<p>Classificação em formação</p>') +
      '</section><section class="tv-results"><div class="tv-results-main"><h2>ÚLTIMOS RESULTADOS</h2>' + resultsContentHtml(snapshot,null) +
      '</div><div class="tv-qr">' + qrTournamentLogoHtml(snapshot) + '<img class="tv-qr-code" src="' + esc(snapshot.qrImage) + '" alt="QR para escolher App Store, Google Play ou versão web">' + qrBrandHtml() + '</div>' +
      '</section></aside></main></div>';
  }
  function moveerStandingSponsorIndex(snapshot) {
    var fixedLogo=!!(snapshot.moveerRows && snapshot.moveerRows.length > 0 && snapshot.moveerRows.length <= 4);
    var occupied = (snapshot.courts || []).slice(0,6).map(function (card,index) {
      return card.number || card.a || card.b ? index : -1;
    }).filter(function (index) { return index >= 0; });
    if (!occupied.length) { moveerSponsorState = null; return fixedLogo ? -1 : 6; }
    var base = Number(snapshot.tvRotation && snapshot.tvRotation.mainDurationSeconds) || 30;
    var cycleLength=occupied.length+(fixedLogo ? 0 : 1);
    var interval = Math.max(3000, base * 1000 / cycleLength);
    var key = String(snapshot.id) + ':' + occupied.join(',') + ':' + base + ':' + fixedLogo;
    var at = Number(snapshot.moveerAt || Date.now());
    if (!moveerSponsorState || moveerSponsorState.key !== key || at < moveerSponsorState.since)
      moveerSponsorState = { key:key, since:at };
    var turn = Math.floor((at - moveerSponsorState.since) / interval) % cycleLength;
    return fixedLogo ? occupied[turn] : turn === 0 ? 6 : occupied[turn - 1];
  }
  function moveerSponsorHtml(snapshot) {
    var fixedLogo=!!(snapshot.moveerRows && snapshot.moveerRows.length > 0 && snapshot.moveerRows.length <= 4);
    var eventLogo=fixedLogo ? (snapshot.moveerEvent ? MOVEER_TV_ASSETS+MOVEER_SPONSORS[6] : snapshot.logo) : '';
    var url=groupSponsorUrl(snapshot,'standing',0);
    return (eventLogo ? '<div class="tv-moveer-standing-event" aria-label="Logo do torneio">'+
      moveerBrandHtml(eventLogo,'event')+'</div>' : '')+
      '<div class="tv-moveer-standing-brand" aria-label="Patrocinadores e marca do evento">'+
      (url ? moveerBrandHtml(url,'standing') : '')+'</div>';
  }
  function quartetRowsForScreen(snapshot) {
    var rows = snapshot.moveerRows || [];
    if (snapshot.groupQuartetOnAir && snapshot.groupVariant) rows = rows.filter(function (row) { return row.visible; });
    return rows;
  }
  function quartetCategoryHtml(rows) {
    var categories = [];
    rows.forEach(function (row) {
      var section = categories.find(function (item) { return item.category === row.category; });
      if (!section) { section = { category:row.category, rows:[] }; categories.push(section); }
      section.rows.push(row);
    });
    return categories.map(function (section) {
      var count = Math.ceil(section.rows.length / 2);
      var single = section.rows.length === 1;
      return '<section class="tv-standing-category'+(single?' tv-standing-category-single':'')+'" style="--tv-category-rows:'+count+'">'+
        '<h3 class="tv-standing-category-title">'+esc(onAirCategoryTitle(section.category))+(single?' · '+esc(section.rows[0].label):'')+
        ' · avançam '+esc(section.rows[0].cutoff)+'</h3>'+
        '<div class="tv-standing-category-grid">'+fast8StandingsHtml(section.rows,true)+'</div></section>';
    }).join('');
  }
  function customBodyHtml(snapshot) {
    var layout = snapshot.tvLayout;
    var eventBoard = isEventBoard(snapshot);
    if (eventBoard && !snapshot.moveerEvent && layout.sections.upcoming && layout.sections.qr &&
        layout.sections.upcoming.visible && layout.sections.qr.visible &&
        Math.abs(layout.sections.upcoming.x + layout.sections.upcoming.w - layout.sections.qr.x) < .1 &&
        layout.sections.upcoming.w >= 20 && layout.sections.qr.w <= 10) {
      var gained = 2.8;
      layout = Object.assign({}, layout, { sections:Object.assign({}, layout.sections, {
        upcoming:Object.assign({}, layout.sections.upcoming, { w:layout.sections.upcoming.w - gained }),
        qr:Object.assign({}, layout.sections.qr, { x:layout.sections.qr.x - gained, w:layout.sections.qr.w + gained })
      }) });
    }
    if (eventBoard && snapshot.moveerEvent && layout.sections.upcoming && layout.sections.qr &&
        layout.sections.upcoming.visible && layout.sections.qr.visible &&
        Math.abs(layout.sections.upcoming.x - 67) < .1 &&
        ((Math.abs(layout.sections.upcoming.w - 23.5) < .1 &&
          Math.abs(layout.sections.qr.x - 90.5) < .1 && Math.abs(layout.sections.qr.w - 8) < .1) ||
         (Math.abs(layout.sections.upcoming.w - 25.5) < .1 &&
          Math.abs(layout.sections.qr.x - 92.5) < .1 && Math.abs(layout.sections.qr.w - 6) < .1))) {
      layout = Object.assign({}, layout, { sections:Object.assign({}, layout.sections, {
        upcoming:Object.assign({}, layout.sections.upcoming, { w:22.5 }),
        qr:Object.assign({}, layout.sections.qr, { x:90.1, w:8.4 }),
        courts:Object.assign({}, layout.sections.courts, { w:33 }),
        rankings:Object.assign({}, layout.sections.rankings, { x:33.6, w:32.8 })
      }) });
    }
    var visibleBoxes = Object.keys(layout.sections).map(function (id) { return layout.sections[id]; }).filter(function (b) { return b && b.visible; });
    var rightEdge = Math.max.apply(null, visibleBoxes.map(function (b) { return b.x + b.w; }));
    var bottomEdge = Math.max.apply(null, visibleBoxes.map(function (b) { return b.y + b.h; }));
    // Um painel de operação com margem residual preenche a área útil na TV.
    var fillX = eventBoard && rightEdge >= 96 && rightEdge < 100 ? 100 / rightEdge : 1;
    var fillY = eventBoard && bottomEdge >= 94 && bottomEdge < 100 ? 100 / bottomEdge : 1;
    function box(id, inner, supplied) {
      var b = supplied || layout.sections[id];
      return b.visible ? '<div class="tv-custom-box tv-custom-' + id + '" style="left:' + (b.x * fillX) + '%;top:' + (b.y * fillY) + '%;width:' + (b.w * fillX) + '%;height:' + (b.h * fillY) + '%">' + inner + '</div>' : '';
    }
    var standingRows = quartetRowsForScreen(snapshot);
    var compactQuartet = !!snapshot.groupQuartetOnAir && !!snapshot.groupVariant &&
      standingRows.length > 0 && standingRows.length <= 16;
    var ranking = '<section class="tv-rankings' + (compactQuartet ? ' tv-quartet-compact' : '') + '"><h2>CLASSIFICAÇÃO</h2>' +
      (snapshot.groupQuartetOnAir ? '<div class="tv-rankings-scroll">' : '') +
      (snapshot.groupVariant ? '<div class="tv-moveer-standings-grid'+(!snapshot.groupQuartetOnAir && standingRows.length>5?' tv-standing-overflow':'')+'" style="--tv-standing-rows:'+Math.max(1,Math.ceil((standingRows.length+(snapshot.groupQuartetOnAir?0:1))/2))+'">'+(standingRows.length ?
        (snapshot.groupQuartetOnAir ? quartetCategoryHtml(standingRows) : fast8StandingsHtml(standingRows)) :
        '<p>'+(snapshot.moveerAllFinished ? 'Classificações encerradas — veja Últimos resultados' :
          snapshot.moveerStarted ? 'Classificação em andamento' : 'Classificação em formação')+'</p>')+
        (snapshot.groupQuartetOnAir ? '' : moveerSponsorHtml(snapshot))+'</div>' :
        (snapshot.rankings.length ? snapshot.rankings.map(function (s) { return rankingHtml(s, snapshot.rankings.length > 1); }).join('') : '<p>Classificação em formação</p>')) +
      (snapshot.groupQuartetOnAir ? '</div>' : '') + '</section>';
    var resultBox = layout.sections.results, qrBox = layout.sections.qr;
    // Aproveita o vão vertical acima do QR sem alterar o layout salvo nem cobrir
    // outra caixa. O logo oval do CAMIS precisa dessa altura para crescer inteiro.
    var qrDisplayBox = qrBox;
    var upcomingBox = layout.sections.upcoming;
    if (snapshot.groupQuartetOnAir && snapshot.groupVariant &&
        window.ScoreplaceTvLayout?.isCanonicalGroupPreset?.(snapshot.tvLayout) &&
        upcomingBox?.visible && qrBox.visible && upcomingBox.y < qrBox.y + qrBox.h &&
        (upcomingBox.x + upcomingBox.w <= qrBox.x || qrBox.x + qrBox.w <= upcomingBox.x)) {
      var alignedTop = Math.max(0, upcomingBox.y);
      qrDisplayBox = Object.assign({}, qrBox, { y:alignedTop, h:qrBox.h + qrBox.y - alignedTop });
    } else if (!snapshot.moveerEvent && snapshot.logo && qrBox.visible) {
      var boxes = Object.keys(layout.sections).filter(function (id) { return id !== 'qr'; }).map(function (id) { return layout.sections[id]; })
        .concat(layout.bracketBoxes || []);
      var highestOccupiedBottom = boxes.reduce(function (bottom, b) {
        if (!b || !b.visible || b.y + b.h > qrBox.y || b.x >= qrBox.x + qrBox.w || b.x + b.w <= qrBox.x) return bottom;
        return Math.max(bottom, b.y + b.h);
      }, 0);
      var expandedTop = Math.max(highestOccupiedBottom + .5, qrBox.y - (snapshot.groupQuartetOnAir ? 25 : 18), 0);
      if (expandedTop < qrBox.y - 2) qrDisplayBox = Object.assign({}, qrBox, { y:expandedTop, h:qrBox.h + qrBox.y - expandedTop });
    }
    var qrOverlap = resultBox.visible && qrBox.visible && qrBox.y < resultBox.y + resultBox.h && qrBox.y + qrBox.h > resultBox.y
      ? Math.max(0, Math.min(resultBox.x + resultBox.w, qrBox.x + qrBox.w) - Math.max(resultBox.x, qrBox.x)) : 0;
    var qrReserve = qrOverlap ? Math.min(45, Math.ceil(qrOverlap / resultBox.w * 100) + 2) : 0;
    var results = '<section class="tv-results"><div class="tv-results-main"><h2>ÚLTIMOS RESULTADOS</h2>' + resultsContentHtml(snapshot,qrReserve) + '</div></section>';
    var qr = '<div class="tv-qr' + (snapshot.logo ? ' tv-qr-has-logo' : '') + (eventBoard ? ' tv-qr-event' : '') + '">' + qrTournamentLogoHtml(snapshot) + '<img class="tv-qr-code" src="' + esc(snapshot.qrImage) + '" alt="QR para abrir o Scoreplace">' + qrBrandHtml() + '</div>';
    function liveGame(id) {
      var game = snapshot.selectedMatches && snapshot.selectedMatches[id];
      if (!game) return '<section class="tv-focus-card"><h2>Escolha a partida</h2></section>';
      var title = game.third ? '3º LUGAR' : 'FINAL';
      var tier = game.bracket === 'gold' ? 'gold' : game.bracket === 'silver' ? 'silver' : '';
      var tierLabel = tier === 'gold' ? 'OURO · ' : tier === 'silver' ? 'PRATA · ' : '';
      var columns = game.setColumns || [];
      var setHeader = '<div class="tv-focus-sets-head"><span>SETS</span>' + columns.map(function (col) { return '<b>' + esc(col.label) + '</b>'; }).join('') + '</div>';
      function setCell(col, side) {
        var set = col.set;
        var own = set && set[side === 1 ? 'gamesP1' : 'gamesP2'];
        var other = set && set[side === 1 ? 'gamesP2' : 'gamesP1'];
        var filled = own != null && own !== '' && other != null && other !== '';
        var color = filled && Number(own) !== Number(other) ? (Number(own) > Number(other) ? ' tv-focus-set-win' : ' tv-focus-set-loss') : '';
        return '<span class="tv-focus-set' + color + '">' + (own == null || own === '' ? '–' : esc(own)) + '</span>';
      }
      function side(name, winner, sideNumber) {
        var point = game.livePoints && game.livePoints[sideNumber - 1];
        return '<div class="tv-focus-side' + (winner ? ' tv-focus-winner' : '') + '"><div class="tv-focus-players">' +
          String(name || '').split(' / ').map(function (player) { return '<span>' + esc(player.trim()) + '</span>'; }).join('') +
          '</div><div class="tv-focus-set-scores">' + columns.map(function (col) { return setCell(col, sideNumber); }).join('') +
          (game.livePoints ? '<strong class="tv-focus-live-point" aria-label="Pontos do game">' + esc(point == null ? '0' : point) + '</strong>' : '') + '</div></div>';
      }
      var time = game.scheduledAt && !Number.isNaN(Date.parse(game.scheduledAt)) ?
        new Intl.DateTimeFormat('pt-BR', { hour:'2-digit', minute:'2-digit', timeZone:snapshot.timeZone || 'America/Sao_Paulo' }).format(new Date(game.scheduledAt)) : '';
      return '<section class="tv-focus-card' + (tier ? ' tv-focus-' + tier : '') + '"><h2 class="tv-focus-phase' + (game.third ? ' tv-focus-third' : '') + '">' + tierLabel + title + '</h2><div class="tv-focus-match' + (game.livePoints ? ' tv-focus-match-live' : '') + '" style="--tv-focus-count:' + columns.length + '">' +
        '<div class="tv-focus-match-head"><b class="tv-focus-game-number">JOGO ' + esc(shownNumber(game)) + '</b>' + (time ? '<time>' + esc(time) + '</time>' : '') + '</div>' +
        '<div class="tv-focus-set-line"><span>' + esc(game.headline || '') + '</span>' + setHeader.replace('</div>', (game.livePoints ? '<b class="tv-focus-live-label">PONTOS</b>' : '') + '</div>') + '</div>' +
        side(game.a, game.winnerSide === 1, 1) + '<div class="tv-focus-vs">VS</div>' +
        side(game.b, game.winnerSide === 2, 2) + '</div></section>';
    }
    function lineStanding(id) {
      var standing = snapshot.lineStandings && snapshot.lineStandings[id];
      if (!standing) return '<section class="tv-focus-standing"><h2>Escolha a classificação</h2></section>';
      var standingBox = layout.sections[id], qr = layout.sections.qr;
      var qrClearance = qr.visible && qr.y < standingBox.y + standingBox.h && qr.y + qr.h > standingBox.y &&
        qr.x < standingBox.x + standingBox.w && qr.x + qr.w > standingBox.x
        ? Math.max(0, standingBox.y + standingBox.h - qr.y) : 0;
      return '<section class="tv-focus-standing tv-focus-standing-' + esc(standing.key) + '"><h2>CLASSIFICAÇÃO · ' + esc(standing.title).toUpperCase() + '</h2>' +
        '<div class="tv-focus-standing-list" data-tv-autoscroll="' + esc(id) + '" style="--tv-qr-clearance:' + qrClearance + 'vh">' + (standing.rows.length ? standing.rows.map(function (row) {
          return '<div class="tv-focus-standing-row"><b>' + esc(row.pos) + 'º</b><span>' + esc(row.name) + '</span></div>';
        }).join('') : '<p>Classificação em andamento</p>') + '</div></section>';
    }
    var background = layout.backgroundMode === 'custom' ? layout.background : (snapshot.theme && snapshot.theme.background || '#060d1a');
    return '<main class="tv-custom-board' + (eventBoard ? ' tv-custom-board-event' : '') + '" style="background:' + esc(background) + '">' +
      box('header', '<header class="tv-header">' + (snapshot.moveerEvent ? '' : (snapshot.logo && !eventBoard && (!layout.sections.logo.visible || layout.sections.logo.y >= layout.sections.header.y + layout.sections.header.h) ? '<img src="' + esc(snapshot.logo) + '" alt="">' : '')) + '<h1>' + esc(snapshot.name) + '</h1><time id="tv-now"></time></header>') +
      box('courts', '<section class="tv-courts" data-tv-autoscroll="courts" style="--tv-court-rows:' + Math.ceil(snapshot.courts.length / 2) + '">' + (snapshot.tournamentComplete && !snapshot.groupVariant ? finalBoardHtml(snapshot) : courtsHtml(snapshot.courts,layout.card,snapshot.groupVariant,snapshot.moveerAt,snapshot)) + '</section>') +
      box('upcoming', nextGameHtml(snapshot.nextGames || snapshot.nextGame, snapshot.waitingForTie, snapshot.tournamentComplete, snapshot.groupVariant)) +
      box('rankings', snapshot.groupQuartetOnAir && compactQuartet ? ranking : snapshot.groupQuartetOnAir ?
        ranking.replace('class="tv-rankings-scroll"', 'class="tv-rankings-scroll" data-tv-autoscroll="rankings"') :
        ranking.replace('class="tv-rankings"', 'class="tv-rankings" data-tv-autoscroll="rankings"')) + box('results', results) +
      (layout.bracketBoxes || []).map(function (b, index) {
        var part = (snapshot.brackets || []).find(function (entry) { return entry.category === b.category; }) ||
          { category:b.category, rounds:[], matches:[], activeRound:1, provisional:true };
        return box('bracket-' + index, bracketsHtml(part), b);
      }).join('') +
      ['live1', 'live2', 'live3', 'live4'].map(function (id) { return box(id, liveGame(id)); }).join('') +
      ['standing1', 'standing2', 'standing3', 'standing4'].map(function (id) { return box(id, lineStanding(id)); }).join('') +
      (eventBoard ? '' : box('logo', snapshot.logo ? '<img class="tv-placed-logo" src="' + esc(snapshot.logo) + '" alt="Logo do torneio">' : '')) +
      box('qr', qr, qrDisplayBox) + '</main>';
  }
  // A janela continua viva durante o reload automático da aba principal. O
  // script nela mantém os relógios e volta a ler o estado assim que o opener
  // termina de carregar a versão nova.
  window._tvLiveBodyHtml = bodyHtml;
  function fitSeriesNames(doc) {
    doc = doc && typeof doc.querySelectorAll === 'function' ? doc : document;
    var sizes = new Map();
    doc.querySelectorAll('.tv-series-players').forEach(function (box) {
      var names = Array.prototype.slice.call(box.querySelectorAll(':scope > span'));
      if (!box.clientHeight || !names.length) return;
      names.forEach(function (el) {
        var label = el.querySelector('.tv-series-player-name');
        if (!label) return;
        var fullName = el.getAttribute('data-full-name') || label.textContent.trim().normalize('NFC');
        el.setAttribute('data-full-name', fullName);
        el.setAttribute('title', fullName);
        label.textContent = fullName;
        el.style.maxHeight = 'none';
      });
      function fits() {
        var total = 0;
        var good = names.every(function (el) {
          var label = el.querySelector('.tv-series-player-name');
          if (!label) return true;
          var lineHeight = parseFloat(doc.defaultView.getComputedStyle(label).lineHeight) || 13;
          total += Math.max(el.scrollHeight, el.querySelector('.tv-player-photo')?.getBoundingClientRect().height || 0);
          return label.scrollHeight <= 2 * lineHeight + 2 && label.scrollWidth <= label.clientWidth + 1;
        });
        return good && total <= box.clientHeight + 1;
      }
      var size = Math.min(16, parseFloat(doc.defaultView.getComputedStyle(names[0]).fontSize) || 16);
      for (; size >= 10; size -= .5) {
        names.forEach(function (el) { el.style.fontSize = size + 'px'; });
        if (fits()) break;
      }
      if (size < 10) {
        names.forEach(function (el) {
          var label = el.querySelector('.tv-series-player-name');
          if (!label) return;
          var parts = el.getAttribute('data-full-name').split(/\s+/);
          if (parts.length > 2) label.textContent = parts[0] + ' ' + parts.slice(1, -1).map(function (part) {
            return part.charAt(0) + '.';
          }).join(' ') + ' ' + parts[parts.length - 1];
        });
        for (size = 14; size >= 10; size -= .5) {
          names.forEach(function (el) { el.style.fontSize = size + 'px'; });
          if (fits()) break;
        }
      }
      size = Math.max(10, size);
      names.forEach(function (el) {
        var fullName = el.getAttribute('data-full-name');
        if (fullName) sizes.set(fullName, Math.min(sizes.has(fullName) ? sizes.get(fullName) : size, size));
      });
    });
    doc.querySelectorAll('.tv-series-players > span').forEach(function (el) {
      var size = sizes.get(el.getAttribute('data-full-name'));
      if (size) el.style.fontSize = size + 'px';
    });
  }
  window._tvFitSeriesNames = fitSeriesNames;
  var fitSeriesNamesSource = fitSeriesNames.toString() + ';';
  function fitSingleCourtNames(doc) {
    doc = doc && typeof doc.querySelectorAll === 'function' ? doc : document;
    doc.querySelectorAll('.tv-quartet-variant .tv-court-active').forEach(function (card) {
      var boxes = Array.from(card.querySelectorAll('.tv-players'));
      var names = boxes.flatMap(function (box) { return Array.from(box.querySelectorAll(':scope > span')); });
      var texts = names.map(function (name) { return name.querySelector('.tv-player-text'); }).filter(Boolean);
      names.forEach(function (name) {
        name.style.fontSize = ''; name.style.lineHeight = ''; name.style.whiteSpace = '';
        name.style.maxHeight = ''; name.style.overflow = '';
      });
      texts.forEach(function (text) {
        text.style.fontSize = ''; text.style.lineHeight = ''; text.style.whiteSpace = '';
        text.style.maxHeight = ''; text.style.overflow = '';
        text.classList.remove('tv-player-text-clamped');
      });
      if (!texts.length || boxes.some(function (box) { return !box.clientHeight; })) return;
      var base = Math.min(32, parseFloat(doc.defaultView.getComputedStyle(names[0]).fontSize) || 20);
      var chosen = new Map();
      try {
        texts.forEach(function (text) {
          text.style.maxHeight = 'none'; text.style.overflow = 'visible';
          text.style.lineHeight = '1.1';
        });
        var sample = texts[0];
        sample.style.fontSize = base + 'px'; sample.style.whiteSpace = 'nowrap';
        var oneLineHeight = sample.scrollHeight;
        texts.forEach(function (text) {
          var outer = text.parentElement;
          var picked = null;
          for (var size = base; size >= base * .75 - .01; size -= .5) {
            text.style.fontSize = size + 'px'; outer.style.fontSize = size + 'px';
            text.style.whiteSpace = 'nowrap';
            if (text.scrollHeight <= oneLineHeight + 2 && text.scrollWidth <= text.clientWidth + 2) {
              picked = { size:size, wrap:false, clamp:false }; break;
            }
          }
          if (!picked) {
            for (var wrappedSize = base * .75; wrappedSize >= base * .5 - .01; wrappedSize -= .5) {
              text.style.fontSize = wrappedSize + 'px'; outer.style.fontSize = wrappedSize + 'px';
              text.style.whiteSpace = 'normal';
              if (text.scrollHeight <= oneLineHeight * 1.2 + 1 &&
                  text.scrollHeight <= 2 * wrappedSize * 1.1 + 2 &&
                  text.scrollWidth <= text.clientWidth + 2) {
                picked = { size:wrappedSize, wrap:true, clamp:false }; break;
              }
            }
          }
          if (!picked) picked = { size:10, wrap:true, clamp:true };
          text.style.fontSize = picked.size + 'px'; outer.style.fontSize = picked.size + 'px';
          text.style.whiteSpace = picked.wrap ? 'normal' : 'nowrap';
          chosen.set(text, picked);
        });
        boxes.forEach(function (box) {
          var rows = Array.from(box.querySelectorAll(':scope > span'));
          function total() { return rows.reduce(function (height, row) { return height + row.scrollHeight; }, 0); }
          while (total() > box.clientHeight + 2 && rows.some(function (row) {
            var text = row.querySelector('.tv-player-text');
            return text && chosen.get(text).size > Math.max(10, base * .5);
          })) {
            rows.forEach(function (row) {
              var text = row.querySelector('.tv-player-text');
              if (!text) return;
              var picked = chosen.get(text);
              picked.size = Math.max(10, base * .5, picked.size - .5);
              text.style.fontSize = picked.size + 'px'; row.style.fontSize = picked.size + 'px';
            });
          }
          if (total() > box.clientHeight + 2) rows.forEach(function (row) {
            var text = row.querySelector('.tv-player-text');
            if (text) chosen.set(text, { size:10, wrap:true, clamp:true });
          });
        });
      } finally {
        names.forEach(function (name) {
          name.style.fontSize = ''; name.style.lineHeight = ''; name.style.whiteSpace = '';
          name.style.maxHeight = ''; name.style.overflow = '';
        });
        texts.forEach(function (text) {
          text.style.fontSize = ''; text.style.lineHeight = ''; text.style.whiteSpace = '';
          text.style.maxHeight = ''; text.style.overflow = '';
          text.classList.remove('tv-player-text-clamped');
        });
        chosen.forEach(function (picked, text) {
          text.parentElement.style.fontSize = picked.size + 'px';
          text.style.fontSize = picked.size + 'px';
          text.style.lineHeight = '1.1';
          text.style.whiteSpace = picked.wrap ? 'normal' : 'nowrap';
          if (picked.clamp) {
            text.classList.add('tv-player-text-clamped');
            text.title = text.textContent;
          } else text.removeAttribute('title');
        });
      }
    });
  }
  window._tvFitSingleCourtNames = fitSingleCourtNames;
  var fitSingleCourtNamesSource = fitSingleCourtNames.toString() + ';';
  function fitStandingNames(doc) {
    doc = doc && typeof doc.querySelectorAll === 'function' ? doc : document;
    var compactFits = true;
    doc.querySelectorAll('.tv-standing-name').forEach(function (name) {
      name.style.fontSize = '';
      name.style.transform = '';
      name.style.width = '';
      var computed = doc.defaultView.getComputedStyle(name);
      var base = parseFloat(computed.fontSize) || 12;
      var size = base;
      if (name.closest('.tv-rankings.tv-quartet-compact')) {
        var compactCell = name.parentElement;
        var compactStyle = doc.defaultView.getComputedStyle(compactCell);
        var compactWidth = compactCell.clientWidth - parseFloat(compactStyle.paddingLeft || 0) -
          parseFloat(compactStyle.paddingRight || 0);
        if (compactWidth <= 0) return;
        while (name.offsetWidth > compactWidth + 1 && size > 11) {
          size = Math.max(11, size - .25);
          name.style.fontSize = size + 'px';
        }
        var compactNameWidth = name.offsetWidth;
        if (compactNameWidth > compactWidth + 1) name.style.transform = 'scaleX(' + (compactWidth / compactNameWidth) + ')';
        return;
      }
      if (name.closest('.tv-quartet-variant')) {
        var cell = name.parentElement;
        var available = cell.clientWidth - parseFloat(doc.defaultView.getComputedStyle(cell).paddingLeft || 0) -
          parseFloat(doc.defaultView.getComputedStyle(cell).paddingRight || 0);
        if (available <= 0) return;
        while (name.getBoundingClientRect().width > available + 1 && size > 9) {
          size = Math.max(9, size - .25);
          name.style.fontSize = size + 'px';
        }
        var width = name.getBoundingClientRect().width;
        if (width > available + 1) name.style.transform = 'scaleX(' + (available / width) + ')';
        return;
      }
      var range = doc.createRange();
      range.selectNodeContents(name);
      // Duas linhas compactas preservam a altura da linha da tabela.
      while (range.getClientRects().length > 2 && size > base * .75) {
        size = Math.max(base * .75, size - .25);
        name.style.fontSize = size + 'px';
      }
    });
    return compactFits;
  }
  window._tvFitStandingNames = fitStandingNames;
  var fitStandingNamesSource = fitStandingNames.toString() + ';';
  function fitCompactRankings(doc) {
    doc = doc && typeof doc.querySelector === 'function' ? doc : document;
    var compact = doc.querySelector('.tv-rankings.tv-quartet-compact');
    var scroller = compact && compact.querySelector('.tv-rankings-scroll');
    var grid = scroller && scroller.querySelector('.tv-moveer-standings-grid');
    if (grid) {
      grid.style.transform = '';
      grid.style.width = '';
      scroller.scrollTop = 0;
    }
    fitStandingNames(doc);
    if (!grid || scroller.clientHeight <= 0 || scroller.clientWidth <= 0 || grid.offsetHeight <= 0) return;
    var available = scroller.clientHeight - 2;
    var scale = Math.min(1.35, available / grid.offsetHeight);
    for (var attempt = 0; attempt < 3; attempt++) {
      grid.style.width = (100 / scale) + '%';
      fitStandingNames(doc);
      if (grid.offsetHeight * scale <= available + .5) break;
      scale = Math.min(scale, available / grid.offsetHeight);
    }
    // Reduzir também abaixo de 1 quando o reflow da largura compensada exigir.
    if (grid.offsetHeight * scale > available) {
      scale = Math.min(scale, available / grid.offsetHeight);
      grid.style.width = (100 / scale) + '%';
      fitStandingNames(doc);
    }
    grid.style.transform = 'scale(' + scale + ')';
  }
  window._tvFitCompactRankings = fitCompactRankings;
  var fitCompactRankingsSource = fitCompactRankings.toString() + ';';
  function syncMoveerBrands(root,draft,tv) {
    var previous = new Map();
    root.querySelectorAll('[data-tv-brand]').forEach(function (node) {
      previous.set(node.getAttribute('data-tv-brand'),node);
    });
    draft.querySelectorAll('[data-tv-brand]').forEach(function (incoming) {
      var old = previous.get(incoming.getAttribute('data-tv-brand'));
      if (!old) return;
      var target = incoming.className + '|' + incoming.innerHTML;
      var current = old.className + '|' + old.innerHTML;
      if (target !== current && old._tvBrandTarget !== target) {
        if (old._tvBrandTimer) tv.clearTimeout(old._tvBrandTimer);
        if (old._tvBrandFrame) tv.cancelAnimationFrame(old._tvBrandFrame);
        old._tvBrandTarget = target;
        var reduce = tv.matchMedia && tv.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var swap = function () {
          old.className = incoming.className;
          old.innerHTML = incoming.innerHTML;
          old._tvBrandTarget = '';
          old._tvBrandTimer = null;
          tv.requestAnimationFrame(function () { old.style.opacity = '1'; });
        };
        if (reduce) swap();
        else old._tvBrandFrame = tv.requestAnimationFrame(function () {
          old._tvBrandFrame = null;
          old.style.opacity = '0';
          old._tvBrandTimer = tv.setTimeout(swap,700);
        });
      }
      incoming.replaceWith(old);
    });
  }
  var syncMoveerBrandsSource = syncMoveerBrands.toString() + ';';
  function childScript(tournamentId, generation) {
    var id = JSON.stringify(String(tournamentId || '')).replace(/</g, '\\u003c');
    var origin = JSON.stringify(window.location.origin).replace(/</g, '\\u003c');
    return '<script>(function(){"use strict";var id=' + id + ',gen=' + Number(generation) + ',origin=' + origin + ';window.__tvGeneration=gen;var timer,resultPosition=0,resultCycle=0,resultAt=Date.now(),lastFrameAt=0,highlightedResultId="",pinArmed=false,boxLoops={};' + fitSeriesNamesSource + fitSingleCourtNamesSource + fitStandingNamesSource + fitCompactRankingsSource + syncMoveerBrandsSource +
      'function fit(){if(typeof window.getComputedStyle!=="function")return;' +
      'document.querySelectorAll(".tv-team-tag,.tv-result-team,.tv-score").forEach(function(el){el.style.fontSize="";' +
      'var box=el.closest(".tv-side,.tv-result-side");if(!box||!box.clientHeight||!el.clientHeight)return;' +
      'var size=parseFloat(window.getComputedStyle(el).fontSize)||12,min=el.classList.contains("tv-team-tag")?7:el.classList.contains("tv-score")?12:7;' +
      'while(el.scrollHeight>el.clientHeight+1&&size>min){size=Math.max(min,size-.5);el.style.fontSize=size+"px";}});' +
      'document.querySelectorAll(".tv-upcoming .tv-result-players").forEach(function(box){var names=box.querySelectorAll("span");' +
      'names.forEach(function(el){el.style.fontSize="";});if(!box.clientHeight||!names.length)return;' +
      'var size=parseFloat(window.getComputedStyle(names[0]).fontSize)||12;' +
      'while(box.scrollHeight>box.clientHeight+1&&size>10){size=Math.max(10,size-.5);names.forEach(function(el){el.style.fontSize=size+"px";});}});fitSeriesNames();fitSingleCourtNames();' +
      'document.querySelectorAll(".tv-upcoming-series-game span span").forEach(function(name){name.style.fontSize="";if(!name.clientWidth)return;name.style.whiteSpace="nowrap";' +
      'var size=parseFloat(window.getComputedStyle(name).fontSize)||12;' +
      'while(name.scrollWidth>name.clientWidth+1&&size>10){size=Math.max(10,size-.5);name.style.fontSize=size+"px";}' +
      'if(name.scrollWidth>name.clientWidth+1)name.style.whiteSpace="normal";});' +
      'fitCompactRankings();}' +
      'function ensureCycle(){if(window.__tvGeneration!==gen)return;var list=document.querySelector(".tv-results-list");resultCycle=0;if(!list)return;' +
      'list.querySelectorAll("[data-tv-repeat]").forEach(function(node){node.remove();});' +
      'var originals=list.querySelectorAll(".tv-result,.tv-final-standings");if(!originals.length||list.scrollHeight-list.clientHeight<=2||' +
      '(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches))return;' +
      'originals.forEach(function(node){var copy=node.cloneNode(true);if(copy.classList)copy.classList.remove("tv-result-pinned");copy.setAttribute("data-tv-repeat","");copy.setAttribute("aria-hidden","true");' +
      'copy.querySelectorAll("[id]").forEach(function(child){child.removeAttribute("id");});list.appendChild(copy);});' +
      'var first=list.querySelector("[data-tv-repeat]");resultCycle=first?first.offsetTop-originals[0].offsetTop:0;' +
      'if(resultCycle<=0){list.querySelectorAll("[data-tv-repeat]").forEach(function(node){node.remove();});resultCycle=0;}}' +
      'function syncResultPin(){var list=document.querySelector(".tv-results-list"),first=list&&list.querySelector(".tv-result:not([data-tv-repeat])");' +
      'var current=first&&first.classList&&first.classList.contains("tv-result-latest")&&first.getAttribute("data-result-id")||"";' +
      'var savedAt=first&&Number(first.getAttribute("data-result-at"))||0,key=current?current+"@"+savedAt:"";' +
      'if(key!==highlightedResultId){highlightedResultId=key;' +
      'pinArmed=!!(current&&resultCycle&&savedAt&&Date.now()-savedAt>=0&&Date.now()-savedAt<30000);' +
      '}if(!resultCycle)pinArmed=false;if(first)first.classList.toggle("tv-result-pinned",pinArmed);}' +
      'function prepareBoxLoops(){var previous=boxLoops;boxLoops={};document.querySelectorAll("[data-tv-autoscroll]").forEach(function(node){' +
      'var key=node.getAttribute("data-tv-autoscroll"),old=previous[key];if(key==="courts"&&node.querySelector(".tv-super8-group"))return;if(old&&key.indexOf("super8:")===0&&old.node===node)old.position=node.scrollTop;node.querySelectorAll(":scope > [data-tv-loop-repeat]").forEach(function(copy){copy.remove();});' +
      'if(node.scrollHeight<=node.clientHeight+2||!node.children.length){node.scrollTop=0;return;}' +
      'var originals=Array.from(node.children).filter(function(child){return key!=="rankings"||child.tagName!=="H2";}),first=originals[0];if(!first)return;originals.forEach(function(child){var copy=child.cloneNode(true);copy.setAttribute("data-tv-loop-repeat","");copy.setAttribute("aria-hidden","true");node.appendChild(copy);});' +
      'var repeat=node.querySelector(":scope > [data-tv-loop-repeat]");var cycle=repeat&&first?repeat.offsetTop-first.offsetTop:0;' +
      'if(cycle<2){node.querySelectorAll(":scope > [data-tv-loop-repeat]").forEach(function(copy){copy.remove();});node.scrollTop=0;return;}var active=node.getAttribute("data-super8-active"),count=Number(node.getAttribute("data-super8-called-count"))||0,current=node.querySelector(".tv-super8-round-current");var preserve=old&&(old.active===active||(count>0&&count<old.count));var position=preserve?old.position%cycle:current?current.offsetTop-first.offsetTop:0;boxLoops[key]={node:node,cycle:cycle,position:position,active:active,count:count};node.scrollTop=position;boxLoops[key].written=node.scrollTop;});if(window.__tvCourtGridChanged)window.__tvCourtGridChanged();}' +
      'function reflow(){if(window.__tvGeneration!==gen)return;fit();ensureCycle();prepareBoxLoops();if(resultCycle){resultPosition=resultPosition%resultCycle;}' +
      'else resultPosition=0;var list=document.querySelector(".tv-results-list");if(list)list.scrollTop=resultPosition;syncResultPin();}' +
      'window.__tvFitLabels=fit;window.addEventListener("resize",reflow);window.addEventListener("load",reflow);' +
      'document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"){resultAt=Date.now();reflow();}});' +
      'if(document.fonts&&document.fonts.ready)document.fonts.ready.then(reflow);' +
      'window.__tvReplaceMarkup=function(html){Object.keys(boxLoops).forEach(function(key){if(key.indexOf("super8:")===0)boxLoops[key].position=boxLoops[key].node.scrollTop;});var root=document.getElementById("tv-root"),old=root&&root.querySelector(".tv-results-list");' +
      'var day=old&&old.getAttribute("data-result-day"),top=resultPosition;' +
      'if(!root)return;if(typeof document.createElement!=="function"){root.innerHTML=html;fit();ensureCycle();prepareBoxLoops();' +
      'var fallback=root.querySelector(".tv-results-list");resultPosition=fallback&&fallback.getAttribute("data-result-day")===day&&resultCycle?top%resultCycle:0;' +
      'if(fallback)fallback.scrollTop=resultPosition;syncResultPin();resultAt=Date.now();return;}' +
      'var draft=document.createElement("div");draft.innerHTML=html;' +
      'var logoSelectors=[".tv-qr img.tv-qr-tournament-logo-event-image",".tv-qr img.tv-qr-tournament-logo",".tv-header > img","img.tv-placed-logo"];' +
      'var logoPairs=logoSelectors.map(function(selector){return {old:root.querySelector(selector),incoming:draft.querySelector(selector)};});' +
      'syncMoveerBrands(root,draft,window);logoPairs.forEach(function(pair){if(pair.old&&pair.incoming&&pair.old.outerHTML===pair.incoming.outerHTML)pair.incoming.replaceWith(pair.old);});' +
      'var incoming=draft.querySelector(".tv-results-list"),same=!!(old&&incoming&&day===incoming.getAttribute("data-result-day")&&' +
      'Array.from(old.children).filter(function(n){return !n.hasAttribute("data-tv-repeat");}).map(function(n){return n.outerHTML.replace(/\\s+tv-result-pinned\\b/g,"");}).join("")===incoming.innerHTML);' +
      'if(same)incoming.replaceWith(old);root.replaceChildren.apply(root,Array.from(draft.childNodes));fit();prepareBoxLoops();' +
      'if(!same)ensureCycle();var list=root.querySelector(".tv-results-list");' +
      'if(!same){resultPosition=list&&list.getAttribute("data-result-day")===day&&resultCycle?top%resultCycle:0;' +
      'if(list)list.scrollTop=resultPosition;}syncResultPin();resultAt=Date.now();};' +
      'function advance(){if(window.__tvGeneration!==gen)return;var now=Date.now();if(now-lastFrameAt<32){window.requestAnimationFrame(advance);return;}lastFrameAt=now;var elapsed=Math.min(64,Math.max(0,now-resultAt));resultAt=now;' +
      'var list=document.querySelector(".tv-results-list");if(list&&resultCycle&&document.visibilityState==="visible"&&' +
      '!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)){' +
      'resultPosition+=elapsed*.022;var wrapped=resultPosition>=resultCycle;' +
      'if(wrapped)resultPosition%=resultCycle;list.scrollTop=resultPosition;' +
      'if(pinArmed&&wrapped){pinArmed=false;syncResultPin();}}' +
      'if(document.visibilityState==="visible"&&!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches))' +
      'Object.keys(boxLoops).forEach(function(key){var loop=boxLoops[key];if(key.indexOf("super8:")===0&&Math.abs(loop.node.scrollTop-loop.written)>.1)loop.position=loop.node.scrollTop%loop.cycle;loop.position=(loop.position+elapsed*(key==="upcoming"?.017:.022))%loop.cycle;loop.node.scrollTop=loop.position;loop.written=loop.node.scrollTop;});' +
      'window.requestAnimationFrame(advance);}window.requestAnimationFrame(advance);' +
      'function signal(type){try{var owner=window.opener||window.parent;if(owner&&owner!==window&&!owner.closed)owner.postMessage({type:type,id:id,gen:gen,visible:document.visibilityState==="visible"},origin==="null"?"*":origin);}catch(e){}}' +
      'function tick(){if(window.__tvGeneration!==gen){clearInterval(timer);return;}var now=Date.now();' +
      'if(now-(window.__tvParentBeat||0)>1800){try{var owner=window.opener||window.parent;' +
      'if(owner&&owner._tvLiveRefresh){owner._tvLiveRefresh();}' +
      'else{var t=owner&&owner._findTournamentById&&owner._findTournamentById(id);' +
      'if(owner&&owner._tvLiveEnsureFresh&&(!t||!owner._tvLiveIsComplete(t)))owner._tvLiveEnsureFresh(id);' +
      'if(t&&owner._tvLiveIsComplete&&owner._tvLiveIsComplete(t)&&owner._tvLiveBuildSnapshot&&owner._tvLiveBodyHtml){var snap=owner._tvLiveBuildSnapshot(t,now,{moveerOnAir:true,contentDensity:owner._tvLiveContentDensity});' +
      'var html=owner._tvLiveBodyHtml(snap);if(html!==window.__tvLastMarkup){window.__tvReplaceMarkup(html);window.__tvLastMarkup=html;}' +
      'window.__tvTiming=snap.timing;window.__tvLastSync=now;}}}catch(e){}}' +
      'var clock=window.ScoreplaceMatchTiming,timing=window.__tvTiming;' +
      'if(clock&&timing)document.querySelectorAll("[data-tv-start]").forEach(function(node){' +
      'var state=clock.phaseAt(Number(node.getAttribute("data-tv-start")),timing,now);' +
      'node.className="tv-phase-"+state.phase;node.title=clock.title(state.phase);node.textContent=state.phase==="game"?(node.hasAttribute("data-tv-court-clock")?"":"Jogo ")+clock.elapsed(state.phaseStart,now):clock.text(state,now);});' +
      'var current=document.getElementById("tv-now");if(current)current.textContent=new Date(now).toLocaleTimeString("pt-BR");' +
      'signal("scoreplace-tv-heartbeat");' +
      'var warning=document.getElementById("tv-connection");if(warning){var control=window.opener||(window.parent!==window&&window.parent);if(!control||control.closed){warning.textContent="Sem sinal do aparelho de controle";warning.hidden=false;}else warning.hidden=!!window.__tvLastSync&&now-window.__tvLastSync<10000;}' +
      '}' +
      'window.addEventListener("pagehide",function(){signal("scoreplace-tv-gone");});timer=setInterval(tick,1000);tick();})();</script>';
  }
  var fast8Styles='.tv-courts:has(>.tv-fast8-board){display:block;height:100%;overflow:hidden}.tv-fast8-board{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:.4vw;height:100%;min-height:0}.tv-fast8-courts,.tv-fast8-rankings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:.4vw;min-height:0}.tv-fast8-game-card,.tv-fast8-standing{min-width:0;min-height:0;background:#292724;border:2px solid #555;border-radius:.5vw;padding:.4vw;box-sizing:border-box;color:white}.tv-fast8-active>.tv-fast8-game-card{border-color:#4ade80}.tv-fast8-court{display:flex;flex-direction:column;gap:.35vw;min-width:0;min-height:0;color:white;border:0;outline:0;box-shadow:none}.tv-fast8-game-card{display:flex;flex-direction:column;flex:1;min-height:0;gap:.35vw}.tv-fast8-court header{display:flex;align-items:center;justify-content:space-between;gap:.3vw;flex-wrap:wrap}.tv-fast8-court h2,.tv-fast8-standing h3{margin:0;font-size:clamp(.85rem,.9vw,2rem)}.tv-fast8-court header strong{font-size:clamp(.7rem,.75vw,1.7rem);white-space:nowrap}.tv-fast8-court small,.tv-fast8-standing small{font-size:clamp(.65rem,.65vw,1.4rem)}.tv-fast8-number{text-align:left;font-size:clamp(.85rem,.85vw,1.8rem)}.tv-fast8-number span{font-size:1.1em}.tv-fast8-court p{text-align:center}.tv-fast8-match{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:.2vw;flex:1;min-height:0}.tv-fast8-match .tv-side{display:flex;flex-direction:column;justify-content:center;gap:.2vw;min-width:0}.tv-fast8-match .tv-players{font-size:clamp(.7rem,.8vw,1.8rem);overflow-wrap:anywhere;white-space:normal}.tv-fast8-match .tv-score{font-size:clamp(1rem,1.4vw,3rem)}.tv-fast8-standing{display:flex;flex-direction:column;gap:.15vw}.tv-fast8-standing table{width:100%;border-collapse:collapse;table-layout:fixed;flex:1;font-size:clamp(.65rem,.7vw,1.6rem)}.tv-fast8-standing th,.tv-fast8-standing td{text-align:center;padding:.16vw .08vw;overflow-wrap:anywhere;border-bottom:1px solid #555}.tv-fast8-standing th:nth-child(2),.tv-fast8-standing td:nth-child(2){width:45%;text-align:left}.tv-fast8-qualifying{color:#4ade80;background:#214032}.tv-upcoming-fast8 .tv-upcoming-pinned{position:relative;z-index:2;background:#353535;flex:none}.tv-upcoming-fast8 .tv-upcoming-list{min-height:0;flex:1}';
  fast8Styles+='.tv-fast8-standing .tv-fast8-tied{color:#fbbf24;background:#493814}';
  fast8Styles+='.tv-fast8-match .tv-series-side{display:flex;align-items:center;align-self:center;height:auto;min-width:0;gap:.15vw}.tv-fast8-match .tv-fast8-players{display:flex;flex-direction:column;justify-content:center;height:auto;gap:.6vw;flex:1;min-width:0;font-size:clamp(.75rem,.8vw,1.9rem)}.tv-fast8-match .tv-fast8-players>span{display:grid;grid-template-columns:.9em minmax(0,1fr);gap:.2em;align-items:center;font-size:inherit}.tv-fast8-match .tv-series-right .tv-fast8-players>span{grid-template-columns:minmax(0,1fr) .9em}.tv-fast8-match .tv-player-photo{width:.9em;height:.9em;flex:none}.tv-fast8-match .tv-fast8-player-name{font-size:inherit;white-space:normal;overflow-wrap:anywhere}.tv-fast8-standing th,.tv-fast8-standing td{white-space:nowrap}.tv-fast8-standing th:first-child{width:6%}.tv-fast8-standing th:nth-child(2),.tv-fast8-standing td:nth-child(2){width:40%;white-space:normal}.tv-fast8-standing th:nth-child(3),.tv-fast8-standing th:nth-child(4){width:6%}.tv-fast8-standing th:nth-child(5){width:17%}.tv-fast8-standing th:nth-child(6){width:17%}';
  fast8Styles+='.tv-fast8-court.tv-court-latest>.tv-fast8-game-card{outline:2px solid #fbbf24;outline-offset:-5px;box-shadow:inset 0 0 12px #fbbf2433}.tv-fast8-game-card footer>.tv-phase-call{color:#38bdf8}.tv-fast8-game-card footer>.tv-phase-warmup{color:#fbbf24}.tv-fast8-game-card footer>.tv-phase-game{color:#4ade80}.tv-fast8-game-card footer>.tv-phase-overdue{color:#f87171}';
  fast8Styles+='.tv-moveer-board{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)}.tv-moveer-board .tv-fast8-courts,.tv-moveer-board .tv-fast8-rankings{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(0,1fr)}.tv-moveer-board .tv-fast8-standing{background:#110527;border:1px solid #6a2ca1}.tv-moveer-board .tv-fast8-standing-heading{color:#fff}.tv-moveer-board .tv-fast8-qualifying{color:#38bdf8;background:#123651}.tv-moveer-event-logo{display:block;width:min(24vw,430px);height:100%;max-height:100%;overflow:hidden;flex:none}.tv-moveer-event-logo img{display:block;width:100%;height:auto;max-width:none;transform:translateY(-1.8%)}';
  fast8Styles+='.tv-moveer-board .tv-court{min-width:0;min-height:0;padding:.4vw;box-sizing:border-box}.tv-moveer-board .tv-court-top{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.12vw .3vw;min-height:0}.tv-moveer-board .tv-court-top h2{grid-column:1/-1;font-size:clamp(.78rem,1vw,1.4rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tv-moveer-board .tv-court-top .tv-court-phase{grid-column:1;min-width:0;font-size:clamp(.62rem,.7vw,1rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tv-moveer-board .tv-court-top>span{grid-column:2;white-space:nowrap;font-size:clamp(.62rem,.7vw,1rem)}.tv-moveer-board .tv-players{font-size:clamp(.7rem,.8vw,1.25rem)}.tv-moveer-board .tv-court-footer{font-size:clamp(.65rem,.75vw,1rem)}';
  fast8Styles+='.tv-fast8-match .tv-fast8-players>span{flex:0 0 auto;height:auto;min-height:1.1em;overflow:visible}.tv-fast8-match .tv-fast8-player-name{display:block;min-width:0;font:inherit;line-height:1.1;white-space:normal;overflow-wrap:anywhere}.tv-fast8-match .tv-series-right .tv-player-photo{grid-column:2;grid-row:1}.tv-fast8-match .tv-series-right .tv-fast8-player-name{grid-column:1;grid-row:1;text-align:right}';
  fast8Styles+='.tv-fast8-standing-heading{display:flex;align-items:baseline;gap:.25em;flex-wrap:wrap}.tv-fast8-standing-heading>h3,.tv-fast8-standing-heading>small{margin:0}';
  fast8Styles+='.tv-fast8-match>.tv-series-side{align-self:stretch;min-height:0;padding:.25vw .35vw;border-left:3px solid #38bdf8;border-radius:.3vw;background:#183f55;box-sizing:border-box}.tv-fast8-match .tv-fast8-players{font-size:clamp(.85rem,1vw,2.2rem);gap:.25vw}.tv-fast8-match>.tv-series-side>strong{flex:none;font-size:clamp(1.2rem,1.6vw,3.4rem)}.tv-fast8-versus{text-align:center;font-size:clamp(.7rem,.75vw,1.5rem);line-height:1}.tv-fast8-game-card footer{flex:none;min-height:1.2em}.tv-fast8-game-card footer>strong{font-size:clamp(.7rem,.8vw,1.7rem);white-space:nowrap}.tv-fast8-game-card>small{flex:none}.tv-fast8-number{flex:none;margin:0}';
  fast8Styles+='.tv-fast8-court.tv-court-latest,.tv-fast8-court.tv-fast8-active{border:0;outline:0;box-shadow:none}';
  fast8Styles+='.tv-fast8-standing th:nth-child(2),.tv-fast8-standing td:nth-child(2){width:38%}.tv-fast8-standing th:nth-child(3){width:8%}.tv-fast8-standing th:nth-child(4),.tv-fast8-standing th:nth-child(5){width:6%}.tv-fast8-standing th:nth-child(6),.tv-fast8-standing th:nth-child(7){width:17%}';
  var super8Styles = '.tv-courts:has(>.tv-super8-group){row-gap:.4vw}.tv-super8-group{grid-column:1/-1;position:relative;min-height:0;min-width:0;--tv-called:#4ade80}.tv-super8-group>.tv-court{height:100%;box-sizing:border-box}.tv-super8-court-anchor{position:absolute;top:0;width:50%;height:100%;pointer-events:none}.tv-super8-group .tv-court-top{flex:none}.tv-super8-content{display:grid;grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:.5vw;flex:1;min-height:0}.tv-super8-play{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}.tv-super8-headings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4vw;flex:none}.tv-super8-lane{min-width:0}.tv-super8-lane-header{display:flex;align-items:center;justify-content:space-between;gap:.2vw;min-width:0;margin:.1vw 0 .2vw;white-space:nowrap}.tv-super8-lane-header>h3{margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;color:#cbd5e1;font-size:clamp(.8rem,.9vw,1.8rem)}.tv-super8-lane-header>strong{flex:none;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:clamp(.65rem,.7vw,1.5rem);color:#fff}.tv-super8-lane-header>.tv-phase-call{color:#38bdf8}.tv-super8-lane-header>.tv-phase-warmup{color:#fbbf24}.tv-super8-lane-header>.tv-phase-game{color:#4ade80}.tv-super8-lane-header>.tv-phase-overdue{color:#f87171}.tv-super8-body{display:flex;flex:1;min-height:0}.tv-super8-games{display:grid;width:100%;grid-template-rows:repeat(2,minmax(0,1fr));gap:.2vw;min-height:0;padding:2px;box-sizing:border-box;overflow:hidden}.tv-super8-round{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4vw;min-width:0;min-height:0;border:2px solid transparent;border-radius:.35vw}.tv-super8-round.tv-super8-round-called{border-color:var(--tv-called)}.tv-super8-group .tv-series-active{outline:2px solid var(--tv-called);outline-offset:0}.tv-super8-round-called .tv-series-active{outline:none}.tv-super8-games .tv-series-game{grid-template-columns:3.7em minmax(0,1fr) .7em minmax(0,1fr);padding:.2vw;gap:.2vw;font-size:clamp(.65rem,.75vw,1.7rem);height:100%;box-sizing:border-box;min-height:0}.tv-super8-games .tv-series-player{gap:.2vw}.tv-super8-games .tv-series-player-name,.tv-super8-games .tv-series-players>span{font-size:inherit}.tv-super8-games .tv-series-players>span{grid-template-columns:1em minmax(0,1fr)}.tv-super8-games .tv-series-right .tv-series-players>span{grid-template-columns:minmax(0,1fr) 1em}.tv-super8-games .tv-player-photo{width:1em;height:1em}.tv-super8-games .tv-series-side{gap:.15vw}.tv-super8-games .tv-series-side>strong{font-size:1.1em}.tv-super8-games .tv-series-game>b{text-align:center;font-size:.85em}.tv-super8-games .tv-series-game>b>small{display:block;margin-top:.12vw;font-size:clamp(.8rem,.85vw,1.9rem);font-weight:800;line-height:1.1}.tv-super8-free-label{margin:0;display:flex;align-items:center;justify-content:center;color:#cbd5e1;font-size:clamp(1rem,1.2vw,2rem)}.tv-super8-next-slot{display:flex;flex-direction:column;min-width:0;min-height:0}.tv-super8-next-label{font-size:clamp(.65rem,.7vw,1.5rem);color:#fbbf24;line-height:1.1}.tv-super8-next .tv-series-game{flex:1;height:auto}.tv-super8-standing{min-width:0;min-height:0;display:flex;flex-direction:column}.tv-super8-standing h3{font-size:clamp(.7rem,.85vw,1.8rem);margin:.1vw 0 .2vw}.tv-super8-standing table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:clamp(.65rem,.8vw,1.7rem);font-variant-numeric:tabular-nums}.tv-super8-standing th,.tv-super8-standing td{padding:.09vw .12vw;text-align:center;line-height:1.2}.tv-super8-standing th:nth-child(2),.tv-super8-standing td:nth-child(2){width:49%;text-align:left;overflow-wrap:anywhere}.tv-super8-standing th:first-child{width:7%}.tv-super8-standing th:nth-child(3),.tv-super8-standing th:nth-child(4){width:6%}.tv-super8-standing tr{border-bottom:1px solid #555}.tv-super8-standing .tv-super8-qualifying{color:#4ade80;background:#214032}.tv-super8-standing p{font-size:clamp(.6rem,.65vw,1.3rem);margin:.2vw 0 0;color:#cbd5e1}[data-theme="light"] .tv-super8-group{--tv-called:#22c55e}';
  super8Styles+='.tv-super8-standing th:nth-child(2),.tv-super8-standing td:nth-child(2){width:44%}.tv-super8-standing th:nth-child(3){width:7%}.tv-super8-standing th:nth-child(4),.tv-super8-standing th:nth-child(5){width:6%}';
  var compactStandingStyles = '.tv-fast8-standing th:first-child,.tv-super8-standing th:first-child{width:7%}' +
    '.tv-fast8-standing th:nth-child(2),.tv-fast8-standing td:nth-child(2),.tv-super8-standing th:nth-child(2),.tv-super8-standing td:nth-child(2){width:47%}' +
    '.tv-fast8-standing th:nth-child(3),.tv-fast8-standing td:nth-child(3),.tv-super8-standing th:nth-child(3),.tv-super8-standing td:nth-child(3){width:10%;padding-left:0;padding-right:.3vw}' +
    '.tv-fast8-standing th:nth-child(4),.tv-super8-standing th:nth-child(4){width:7%}' +
    '.tv-fast8-standing th:nth-child(5),.tv-super8-standing th:nth-child(5){width:6%}' +
    '.tv-fast8-standing th:nth-child(6),.tv-super8-standing th:nth-child(6){width:11%;font-size:.8em;line-height:1.05}' +
    '.tv-fast8-standing th:nth-child(7),.tv-super8-standing th:nth-child(7){width:12%}' +
    '.tv-fast8-standing th:last-child,.tv-fast8-standing td:last-child,.tv-super8-standing th:last-child,.tv-super8-standing td:last-child{text-align:right;padding-right:.2vw}' +
    '.tv-fast8-standing .tv-standing-name,.tv-super8-standing .tv-standing-name{white-space:normal;overflow:visible;overflow-wrap:anywhere;word-break:normal;line-height:.82;max-height:1.85em}' +
    '.tv-standing-arrows{display:inline-flex;gap:0;letter-spacing:-.12em;font-size:.65em;white-space:nowrap}.tv-standing-arrows span:first-child{color:#4ade80}.tv-standing-arrows span:last-child{color:#f87171}' +
    '.tv-fast8-standing .tv-standing-movement,.tv-super8-standing .tv-standing-movement{font-size:.68em;letter-spacing:-.06em}';
  fast8Styles += compactStandingStyles;
  super8Styles += compactStandingStyles;
  var styles = '<style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#060d1a;color:#ffffff;font-family:Arial,Helvetica,sans-serif}.tv-header{height:9vh;min-height:62px;display:flex;align-items:center;gap:1.2vw;padding:1vh 2vw;border-bottom:2px solid #19314b}.tv-header img{height:100%;max-width:8vw;object-fit:contain;border-radius:var(--tv-logo-radius,14%)}.tv-header h1{flex:1;min-width:0;font-size:clamp(1.3rem,2.5vw,3rem);margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tv-header time{margin-left:auto;color:#67e8f9;font-size:1.25vw;white-space:nowrap}.tv-board{height:91vh;display:grid;grid-template-columns:1fr 1fr;gap:1vw;padding:1vw}.tv-courts{min-height:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(3,minmax(0,1fr));gap:.75vw}.tv-court,.tv-rankings,.tv-results{min-height:0;background:#0d1b2e;border:1px solid #1b3f61;border-radius:1vw;padding:.8vw}.tv-court{display:flex;flex-direction:column;overflow:hidden}.tv-court-top{display:flex;align-items:center;justify-content:space-between;gap:.5vw;color:#7dd3fc;min-height:1.5vw}.tv-court h2{font-size:clamp(.8rem,1.2vw,1.5rem);margin:0}.tv-court h2 small{font-size:.7em}.tv-court-top>span{color:#fbbf24;font-size:.85vw;font-weight:700}.tv-side{display:grid;grid-template-columns:1fr auto;grid-template-rows:auto auto;align-items:center;border-left:.35vw solid var(--team);background:#081321;margin-top:.35vw;padding:.3vw .55vw;min-height:0;flex:1}.tv-team{grid-column:1;font-size:1.2vw;font-weight:900;color:var(--team)}.tv-pair{grid-column:1;font-size:.7vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#cbd5e1}.tv-score{grid-column:2;grid-row:1/span 2;font-size:1.9vw}.tv-versus{text-align:center;color:#94a3b8;font-weight:900;line-height:1}.tv-timer{display:flex;justify-content:space-between;color:#34d399;font-size:.8vw;margin-top:.3vw}.tv-timer strong{font-variant-numeric:tabular-nums;font-size:1vw}.tv-court.empty .tv-court-top{align-self:stretch;width:100%}.tv-court.empty h2{color:#7dd3fc}.tv-sidebar{min-height:0;display:grid;grid-template-rows:1fr 1fr;gap:.75vw}.tv-rankings,.tv-results{overflow:hidden}.tv-sidebar h2{margin:0 0 .5vw;color:#fbbf24;font-size:1.3vw}.tv-ranking-group{overflow:auto;max-height:calc(100% - 2vw)}.tv-ranking-group h3{font-size:.9vw;margin:.4vw 0;color:#7dd3fc}.tv-ranking-row{display:grid;grid-template-columns:2vw 1fr 4vw;gap:.4vw;padding:.24vw;border-bottom:1px solid #1e3349;font-size:.9vw}.tv-ranking-row b{text-align:right;color:#fbbf24}.tv-result{border-bottom:1px solid #1e3349;padding:.4vw 0}.tv-result small{color:#7dd3fc;font-size:.7vw}.tv-result>div{display:grid;grid-template-columns:1fr auto 1fr;gap:.5vw;align-items:center;font-size:.8vw}.tv-result>div strong{text-align:center;font-size:1vw;color:#fff}.tv-result>div span:last-child{text-align:right}@media(orientation:portrait){.tv-header{height:7vh}.tv-header h1{font-size:3vw}.tv-header time{font-size:2vw}.tv-board{height:93vh;grid-template-columns:1fr;grid-template-rows:55% 45%;gap:1vh;padding:1vh}.tv-courts{gap:1vw}.tv-court{padding:1vw}.tv-court h2,.tv-sidebar h2{font-size:2vw}.tv-court-top>span,.tv-team,.tv-score{font-size:1.6vw}.tv-pair,.tv-timer,.tv-timer strong{font-size:1.2vw}.tv-sidebar{grid-template-rows:60% 40%;gap:1vh}.tv-ranking-row,.tv-result>div{font-size:1.3vw}.tv-ranking-group h3{font-size:1.5vw}.tv-result small{font-size:1vw}}</style>';
  styles = styles.replace('</style>',
    '.tv-sidebar h2{font-size:clamp(1.2rem,1.5vw,2rem)}' +
    '.tv-header time{font-size:clamp(1.5rem,2vw,3rem);font-weight:800;font-variant-numeric:tabular-nums}' +
    '.tv-win{color:#4ade80}.tv-loss{color:#f87171}' +
    '.tv-court-top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:.4vw;border-bottom:1px solid #314151;padding-bottom:.25vw}.tv-court-phase{justify-self:center;color:#fff;font-size:clamp(.65rem,.78vw,1rem);font-weight:800;white-space:nowrap}.tv-court-top h2{color:#38bdf8;font-size:clamp(.85rem,1.1vw,1.5rem);white-space:nowrap}.tv-court-top>span{color:#fbbf24;font-size:clamp(.65rem,.78vw,1rem);font-weight:800;text-align:right;justify-self:end}.tv-side{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-rows:1fr;align-items:stretch;gap:.55vw;border-left:0;border-radius:.45vw;min-width:0;padding:.35vw;background:#222}.tv-team-tag{display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;transform:rotate(180deg);padding:.25vw .15vw;border:1px solid var(--team);border-radius:999px;background:color-mix(in srgb,var(--team) 28%,#222);color:#fff;font-size:clamp(.65rem,.8vw,1rem);font-weight:900;white-space:nowrap}.tv-players{min-width:0;display:flex;flex-direction:column;justify-content:space-evenly;gap:.15vw}.tv-players span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#fff;font-size:clamp(.8rem,1vw,1.3rem);font-weight:750}.tv-score{grid-column:3;grid-row:1;align-self:center;min-width:2vw;padding:.1em .3em;border:1px solid #555;border-radius:.35em;background:#303030;text-align:center;font-size:clamp(1.4rem,2.3vw,3rem)}' +
    '.tv-versus{font-size:clamp(.7rem,.8vw,1rem);letter-spacing:.1em}.tv-court-footer{display:grid;justify-items:end;width:100%;min-width:0;margin-top:.35vw;color:#34d399;font-weight:800;text-align:right}.tv-court-footer strong{font-variant-numeric:tabular-nums;font-size:clamp(1rem,1.2vw,1.8rem);white-space:nowrap}.tv-court-footer strong.tv-phase-game{display:flex;justify-content:space-between;align-items:baseline;gap:.5em;width:100%;min-width:0}.tv-court-footer strong.tv-phase-game::before{content:"Jogo";flex:none}' +
    '.tv-sidebar{grid-template-rows:60% 40%}' +
    '.tv-rankings{display:flex;flex-direction:column}.tv-standing-name{display:block;width:100%;white-space:nowrap;line-height:1.2;overflow:visible}.tv-standing-movement{display:inline-block;white-space:nowrap;font-size:.85em;font-weight:900}.tv-standing-up{color:#4ade80}.tv-standing-down{color:#f87171}.tv-standing-same{color:#60a5fa}' +
    '.tv-ranking-group{overflow:hidden;max-height:none;min-height:0}' +
    '.tv-ranking-group h3{font-size:clamp(.9rem,1.05vw,1.35rem)}' +
    '.tv-ranking-head,.tv-ranking-row{display:grid;grid-template-columns:2vw minmax(0,1fr) 4vw 5.5vw repeat(3,2vw);gap:.35vw;align-items:center}' +
    '.tv-ranking-head{padding:.4vw .3vw;border-bottom:1px solid #45617b;color:#cbd5e1;font-size:clamp(.7rem,.75vw,1rem);font-weight:800}' +
    '.tv-ranking-row{min-height:0;padding:.16vw .3vw;border-bottom:1px solid #1e3349;font-size:clamp(.85rem,1.15vw,1.5rem);font-variant-numeric:tabular-nums}' +
    '.tv-rankings:has(>.tv-ranking-group:only-of-type) .tv-ranking-group{flex:1;min-height:0;max-height:none;display:grid;grid-template-rows:auto repeat(var(--tv-ranking-rows),minmax(0,1fr))}' +
    '.tv-ranking-row>span:not(:first-child),.tv-ranking-head>span:not(:nth-child(2)){text-align:center}' +
    '.tv-ranking-row b{text-align:center;color:#fbbf24;font-size:clamp(1.15rem,1.5vw,2rem)}' +
    '.tv-ranking-team{display:flex;align-items:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:.3em .55em;border:1px solid var(--team);border-left:.3em solid var(--team);border-radius:.5em;background:color-mix(in srgb,var(--team) 16%,#0d1b2e);color:#fff;font-size:clamp(1.1rem,1.4vw,1.85rem)}' +
    '.tv-result-match{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:.35vw;align-items:stretch}.tv-result-side{display:flex;align-items:center;gap:.35vw;min-width:0;border-radius:.4vw;background:#222;padding:.25vw;border:1px solid color-mix(in srgb,var(--team) 45%,#444)}.tv-result-left{border-left:.25vw solid var(--team)}.tv-result-right{border-right:.25vw solid var(--team);justify-content:flex-end}.tv-result-team{flex:none;padding:.2vw;border:1px solid var(--team);border-radius:999px;background:color-mix(in srgb,var(--team) 26%,#222);writing-mode:vertical-rl;transform:rotate(180deg);font-size:clamp(.55rem,.65vw,.9rem);font-weight:900}.tv-result-right .tv-result-team{transform:none}.tv-result-players{display:flex;flex-direction:column;justify-content:space-around;min-width:0;gap:.15vw}.tv-result-players span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:clamp(.7rem,.85vw,1.2rem);font-weight:750}.tv-result-score{display:flex;align-items:center;gap:.22vw;font-size:clamp(.8rem,1vw,1.4rem);font-weight:900}.tv-result-score strong{font-size:clamp(1rem,1.5vw,2rem);font-variant-numeric:tabular-nums}.tv-result-win{color:#4ade80}.tv-result-loss{color:#f87171}' +
    '.tv-results{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1vw}' +
    '.tv-results-main{display:flex;flex-direction:column;min-width:0;min-height:0}.tv-results-main>h2{flex:none}.tv-results-list{min-width:0;min-height:0;flex:1;overflow-y:auto;scrollbar-width:none;overscroll-behavior:contain;padding-right:.35vw}.tv-results-list::-webkit-scrollbar{display:none}' +
    '.tv-final-results{flex:none;min-width:0}.tv-final-results .tv-result{padding:.08vw 0 .12vw}.tv-final-results .tv-result>small{margin-bottom:.08vw}.tv-final-results .tv-result-side{min-height:3.3vw}' +
    '.tv-result.tv-result-latest{border:2px solid #fbbf24;border-radius:.55vw;background:#16253a;box-shadow:0 0 14px #fbbf2440;padding:.3vw .4vw;margin-bottom:.25vw}.tv-result.tv-result-pinned{position:sticky;top:0;z-index:2;box-shadow:0 3px 18px #000b,0 0 16px #fbbf2466}' +
    '.tv-court.tv-court-latest{border:3px solid #fbbf24;box-shadow:0 0 18px #fbbf2466}' +
    '.tv-court-footer strong.tv-phase-call{color:#38bdf8}.tv-court-footer strong.tv-phase-warmup{color:#fbbf24}.tv-court-footer strong.tv-phase-game{color:#4ade80}.tv-court-footer strong.tv-phase-overdue{color:#f87171}' +
    '.tv-fast8-game-card footer{min-width:0}.tv-fast8-game-card footer strong.tv-phase-game{display:flex;justify-content:space-between;align-items:baseline;gap:.5em;width:100%;min-width:0;color:#4ade80}.tv-fast8-game-card footer strong.tv-phase-game::before,.tv-super8-lane-header strong.tv-phase-game::before{content:"Jogo";flex:none}.tv-super8-lane-header strong.tv-phase-game{display:inline-flex;align-items:baseline;gap:.3em;min-width:0}' +
    '.tv-result-left .tv-result-players span{text-align:left}.tv-result>div.tv-result-match .tv-result-left .tv-result-players span{text-align:left}.tv-result-right .tv-result-players span{text-align:right}' +
    '.tv-result>div.tv-result-match .tv-result-score strong{font-size:clamp(1rem,1.5vw,2rem);font-variant-numeric:tabular-nums}.tv-result>div.tv-result-match .tv-result-score strong.tv-result-win{color:#4ade80}.tv-result>div.tv-result-match .tv-result-score strong.tv-result-loss{color:#f87171}' +
    '.tv-qr{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:.55vw;width:clamp(112px,9vw,190px)}' +
    '.tv-qr-tournament-logo{display:block;max-width:100%;max-height:38%;min-height:0;object-fit:contain;border-radius:0}' +
    '.tv-qr-code{display:block;width:100%;aspect-ratio:1;background:#fff;padding:.25vw;border-radius:.5vw;object-fit:contain}' +
    '.tv-qr-brand{display:flex;align-items:center;justify-content:center;gap:.3vw;width:100%;background:#fff;color:#111;font-size:clamp(.65rem,.75vw,1rem);font-weight:800;line-height:1.1}' +
    '.tv-scoreplace-mark{display:block;flex:none;width:2vw;min-width:26px;height:auto;aspect-ratio:1;background:#111827;border-radius:clamp(5px,.4vw,9px);padding:.16vw;box-sizing:border-box}' +
    '.tv-results-list>h2{margin:0 0 .18vw}.tv-result{padding:.22vw 0 .28vw}.tv-result>small{display:block;margin:0 0 .18vw;line-height:1.15;white-space:nowrap}.tv-result>div.tv-result-match{display:grid;grid-template-columns:minmax(0,1fr) 2.2vw minmax(0,1fr);gap:.3vw;align-items:stretch}.tv-result-side{min-height:4.8vw;padding:.25vw .35vw}.tv-result-players{flex:1;justify-content:center;gap:.1vw}.tv-result-players span{display:block;white-space:normal;overflow-wrap:anywhere;text-overflow:clip;line-height:1.1}.tv-result-left .tv-result-players{text-align:left}.tv-result-right .tv-result-players{text-align:right}.tv-result>div.tv-result-match strong.tv-result-side-score{flex:none;font-size:clamp(1.2rem,1.65vw,2.2rem);font-variant-numeric:tabular-nums}.tv-result>div.tv-result-match strong.tv-result-win{color:#4ade80}.tv-result>div.tv-result-match strong.tv-result-loss{color:#f87171}.tv-result-versus{display:flex;align-items:center;justify-content:center;color:#cbd5e1;font-size:clamp(.7rem,.8vw,1rem);font-weight:900}' +
    '.tv-court.tv-court-latest{border:3px solid #fbbf24;box-shadow:0 0 18px #fbbf2466}' +
    '.tv-left{min-height:0;display:grid;grid-template-rows:minmax(0,1fr) clamp(112px,13vh,170px);gap:.75vw}' +
    '.tv-upcoming{min-height:0;overflow:hidden;background:#0d1b2e;border:1px solid #1b3f61;border-radius:1vw;padding:.55vw .8vw}' +
    '.tv-upcoming h2{margin:0;color:#fbbf24;font-size:clamp(.9rem,1.2vw,1.5rem)}.tv-upcoming>small{display:block;margin:.15vw 0;color:#7dd3fc;font-size:clamp(.7rem,.8vw,1rem)}.tv-upcoming>p{color:#cbd5e1;margin:.35vw 0}' +
    '.tv-upcoming .tv-result-match{display:grid;grid-template-columns:minmax(0,1fr) 2.2vw minmax(0,1fr);gap:.3vw;align-items:stretch;height:calc(100% - 2.8vw)}' +
    '.tv-upcoming .tv-result-side{min-height:0}.tv-upcoming .tv-result-left .tv-result-players,.tv-upcoming .tv-result-left .tv-result-players span{text-align:left}.tv-upcoming .tv-result-right .tv-result-players,.tv-upcoming .tv-result-right .tv-result-players span{text-align:right}' +
    '.tv-side{grid-template-rows:minmax(0,1fr);overflow:hidden}.tv-side>.tv-team-tag{min-height:0;max-height:100%;overflow:hidden}.tv-side>.tv-players{min-height:0;overflow:hidden}.tv-side>.tv-score{min-height:0;max-height:100%;overflow:hidden;line-height:1.1}.tv-versus{flex:none;position:relative;z-index:1}' +
    '.tv-result-match,.tv-upcoming .tv-result-match{grid-template-rows:minmax(0,1fr);min-height:0}.tv-result-side{min-height:0;overflow:hidden}.tv-result-team{min-height:0;max-height:100%;overflow:hidden;white-space:nowrap}.tv-result-players{min-height:0;overflow:hidden}.tv-upcoming .tv-result-players span{font-size:clamp(.75rem,.95vw,1.3rem)}' +
    '@media(orientation:portrait){.tv-header time{font-size:clamp(1.2rem,2.8vw,2.4rem)}.tv-sidebar{grid-template-rows:70% 30%}.tv-ranking-head,.tv-ranking-row{grid-template-columns:3vw minmax(0,1fr) 7vw 10vw repeat(3,4vw);gap:.5vw;font-size:clamp(.75rem,1.4vw,1.2rem)}.tv-ranking-row{min-height:2.9vh}.tv-ranking-team{font-size:clamp(.8rem,1.6vw,1.25rem)}.tv-ranking-row b{font-size:clamp(.8rem,1.6vw,1.25rem)}.tv-qr{width:clamp(90px,17vw,180px)}.tv-scoreplace-mark{width:3vw}}' +
    '#tv-root,.tv-theme{width:100%;height:100%}.tv-theme .tv-header{background:color-mix(in srgb,var(--tv-primary) 24%,#07111f)}.tv-theme .tv-header h1{color:var(--tv-title)}.tv-theme .tv-court,.tv-theme .tv-rankings,.tv-theme .tv-results,.tv-theme .tv-upcoming{background:color-mix(in srgb,var(--tv-primary) 18%,#0d1b2e);border-color:color-mix(in srgb,var(--tv-secondary) 30%,#1b3f61)}.tv-theme .tv-side,.tv-theme .tv-result-side{background:color-mix(in srgb,var(--tv-secondary) 12%,#222)}' +
    '.tv-custom-board{position:relative;margin-left:.35vw;width:calc(100% - .8vw);height:100%;overflow:hidden}.tv-custom-box{position:absolute;min-width:0;min-height:0;overflow:hidden}.tv-custom-box>.tv-header,.tv-custom-box>.tv-courts,.tv-custom-box>.tv-upcoming,.tv-custom-box>.tv-rankings,.tv-custom-box>.tv-brackets,.tv-custom-box>.tv-results,.tv-custom-box>.tv-qr{width:100%;height:100%;min-height:0;overflow:hidden}.tv-custom-box>.tv-header{padding:.35vw .8vw}.tv-custom-box>.tv-courts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr))}.tv-custom-results .tv-results{display:flex}.tv-custom-results .tv-results-main{width:100%}.tv-custom-qr .tv-qr{justify-content:flex-end}.tv-custom-qr .tv-qr-code{max-height:75%;width:88%;height:auto;max-width:88%;box-sizing:border-box;transform:translateX(-.6vw)}.tv-custom-qr .tv-qr-brand{width:88%;max-width:88%;margin-inline:auto;transform:translateX(-.6vw)}.tv-custom-qr .tv-qr-event .tv-qr-code,.tv-custom-qr .tv-qr-event .tv-qr-brand{transform:translateX(-.6vw)}.tv-custom-qr .tv-qr.tv-qr-has-logo{display:grid;grid-template-rows:minmax(0,1fr) auto auto;justify-content:stretch;justify-items:center;align-items:center;gap:.25vw}.tv-custom-qr .tv-qr-has-logo .tv-qr-tournament-logo{width:100%;height:100%;max-height:100%;max-width:100%;align-self:center;justify-self:center;object-fit:contain}.tv-custom-qr .tv-qr-has-logo .tv-qr-tournament-logo-event{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;transform:translateX(-.6vw)}.tv-custom-qr .tv-qr-has-logo .tv-qr-code{max-height:none;justify-self:center}.tv-custom-logo{display:flex;align-items:center;justify-content:center}.tv-placed-logo{display:block;width:100%;height:100%;object-fit:contain;border-radius:var(--tv-logo-radius,14%)}.tv-logo-circle .tv-header img,.tv-logo-circle .tv-placed-logo{clip-path:circle(closest-side at center)}' +
    '.tv-brackets{display:flex;flex-direction:column;background:#0d1b2e;border:1px solid #1b3f61;border-radius:.7vw;padding:.55vw;overflow:hidden}.tv-brackets h2{flex:none;color:#fbbf24;font-size:clamp(.9rem,1.15vw,1.5rem);margin:0 0 .4vw}.tv-bracket-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12vw),1fr));gap:.5vw;min-height:0;overflow:auto}.tv-bracket-category{min-width:0;border:1px solid #315376;border-radius:.5vw;padding:.4vw;background:#10223a}.tv-bracket-category h3{margin:0;color:#7dd3fc;font-size:clamp(.9rem,1vw,1.3rem)}.tv-bracket-category small{display:block;color:#cbd5e1;margin:.15vw 0 .35vw;font-size:clamp(.65rem,.7vw,.9rem)}.tv-bracket-match{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:.2vw;padding:.2vw;border-top:1px solid #315376;align-items:center;font-size:clamp(.65rem,.75vw,1rem)}.tv-bracket-match>span{grid-column:1/-1;color:#7dd3fc;font-size:.8em}.tv-bracket-match strong{overflow-wrap:anywhere;min-width:0}.tv-bracket-match strong:last-child{text-align:right}.tv-bracket-match b{color:#fbbf24}.tv-series-game.tv-series-latest-result{outline:2px solid #fbbf24;box-shadow:0 0 12px #fbbf2466}' +
    '.tv-custom-courts>.tv-courts{grid-template-rows:none;grid-auto-rows:minmax(115px,auto);align-content:start;overflow-y:auto;scrollbar-width:none;width:calc(100% - .3vw)}.tv-custom-results>.tv-results,.tv-custom-upcoming>.tv-upcoming{width:calc(100% - .3vw);margin-left:.3vw}.tv-custom-results h2{margin-top:0}.tv-custom-courts>.tv-courts::-webkit-scrollbar,.tv-bracket-list::-webkit-scrollbar{display:none}.tv-custom-upcoming>.tv-upcoming,.tv-custom-rankings>.tv-rankings{overflow-y:auto;scrollbar-width:none}.tv-custom-rankings .tv-ranking-group{max-height:none;overflow:visible}.tv-brackets>.tv-bracket-rounds{display:flex;align-items:center;gap:.25vw;overflow:hidden;white-space:nowrap;color:#94a3b8;font-size:clamp(.6rem,.7vw,.95rem)}.tv-bracket-rounds span{overflow:hidden;text-overflow:ellipsis}.tv-bracket-rounds .tv-bracket-round-active{color:#fbbf24;font-weight:900}.tv-brackets>small{color:#cbd5e1;font-size:clamp(.65rem,.7vw,.9rem);margin:.2vw 0}.tv-bracket-list{flex:1;min-height:0;overflow-y:auto;scrollbar-width:none}.tv-bracket-match{border:1px solid #315376;border-radius:.3vw;margin-bottom:.25vw;background:#10223a}.tv-bracket-match-in-court{border:2px solid #4ade80;box-shadow:0 0 12px #4ade8066}.tv-series-game.tv-series-latest-result{outline:2px solid #fbbf24;box-shadow:0 0 12px #fbbf2466}' +
    '.tv-courts,.tv-custom-box>.tv-courts{grid-template-rows:repeat(var(--tv-court-rows,3),minmax(0,1fr))}.tv-custom-courts>.tv-courts{grid-template-rows:none;grid-auto-rows:minmax(115px,auto)}' +
    '.tv-court-series{padding:.35vw .55vw}.tv-court-series .tv-court-top{flex:none;min-height:0;padding-bottom:.12vw}.tv-court-series .tv-court-top h2{font-size:clamp(.9rem,1vw,1.35rem)}.tv-series-games{display:grid;grid-template-rows:repeat(3,minmax(0,1fr));flex:1;min-height:0;gap:.15vw}.tv-series-game{display:grid;grid-template-columns:4.2vw minmax(0,1fr) 1.2vw minmax(0,1fr);align-items:center;gap:.25vw;min-width:0;min-height:0;border-radius:.25vw;background:color-mix(in srgb,var(--tv-secondary) 15%,#16253a);padding:.1vw .3vw}.tv-series-game.tv-series-active{outline:1px solid #38bdf8;background:color-mix(in srgb,var(--tv-primary) 22%,#26394d)}.tv-series-game.tv-series-done{opacity:.88}.tv-series-game>b{color:#7dd3fc;font-size:clamp(.7rem,.75vw,1rem);white-space:nowrap}.tv-series-game>b>small{font-size:.82em;font-weight:750}.tv-series-side{display:flex;align-items:center;justify-content:space-between;gap:.2vw;min-width:0;min-height:0;border-radius:.2vw;padding:.1vw .2vw}.tv-series-side.tv-series-win{background:#123b2b}.tv-series-side.tv-series-loss{background:#4b2027}.tv-series-players{display:flex;flex:1 1 0;width:0;flex-direction:column;justify-content:center;min-width:0;min-height:0;line-height:1.05}.tv-series-players span{display:block;white-space:normal;overflow-wrap:anywhere;font-size:clamp(.68rem,.78vw,1.04rem);font-weight:750}.tv-series-right{flex-direction:row-reverse}.tv-series-right .tv-series-players{text-align:right}.tv-series-side strong{flex:none;color:#fff;font-size:clamp(.85rem,1vw,1.4rem);font-variant-numeric:tabular-nums}.tv-series-win strong{color:#4ade80}.tv-series-loss strong{color:#f87171}.tv-series-versus{text-align:center;color:#94a3b8;font-weight:900}.tv-court-series .tv-court-footer{flex:none;margin-top:.1vw}.tv-court-series .tv-court-footer strong{font-size:clamp(.8rem,.95vw,1.25rem)}' +
    '.tv-custom-courts>.tv-courts{grid-auto-rows:minmax(115px,1fr);align-content:stretch}.tv-custom-courts .tv-series-game>b{font-size:clamp(.8rem,.9vw,1.2rem)}.tv-custom-courts .tv-series-players span{font-size:clamp(.8rem,1.05vw,1.4rem)}.tv-custom-courts .tv-series-side strong{font-size:clamp(1rem,1.25vw,1.7rem)}.tv-custom-courts .tv-court-top h2{font-size:clamp(1rem,1.2vw,1.6rem)}' +

    '</style>');
  styles = styles.replace('</style>',
    '.tv-court-series-focus .tv-series-nav{display:inline-block;margin-left:.25em;color:#fff;white-space:nowrap}.tv-series-focus-games{display:flex;flex:1;min-height:0;flex-direction:column}.tv-series-focus-panel{display:flex;flex:1;min-height:0;flex-direction:column}.tv-series-focus-panel[hidden]{display:none}.tv-court-series-focus .tv-court-top{flex:none;flex-wrap:wrap}.tv-court-series-focus .tv-court-top h2{white-space:nowrap}.tv-court-series-focus .tv-court-phase{flex:1;min-width:0;text-align:right;font-size:clamp(.65rem,.9vw,1.1rem)}' +
    '.tv-side>.tv-score{grid-column:3;grid-row:1}.tv-side>.tv-live-points{grid-column:3;grid-row:2;justify-self:center;align-self:start}.tv-live-points{display:flex;align-items:center;gap:.22em;padding:.03em .22em;border:1px solid #d4a017;border-radius:.25em;background:#664b0b;color:#fff;line-height:1}.tv-live-points small{color:#fde68a;font-size:.42em;font-weight:800;letter-spacing:.03em}.tv-live-points b{font-size:.65em;font-variant-numeric:tabular-nums}.tv-series-side{position:relative}.tv-series-side>.tv-live-points{position:absolute;right:.1vw;bottom:.05vw;z-index:1;font-size:clamp(.52rem,.55vw,.8rem)}.tv-series-side.tv-series-right>.tv-live-points{right:auto;left:.1vw}' +
    '.tv-custom-qr{z-index:20}.tv-focus-card,.tv-focus-standing{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;padding:.7vw;background:color-mix(in srgb,var(--tv-primary) 18%,#0d1b2e);border:1px solid color-mix(in srgb,var(--tv-secondary) 30%,#1b3f61);border-radius:.7vw}' +
    '.tv-focus-card h2,.tv-focus-standing h2{flex:none;margin:0 0 .4vw;color:#7dd3fc;font-size:clamp(.85rem,1.1vw,1.5rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tv-focus-category{flex:none;margin:-.2vw 0 .4vw;color:#cbd5e1;font-size:clamp(.65rem,.8vw,1rem);font-weight:700}' +
    '.tv-focus-side{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.4vw;min-height:0;flex:1;padding:.2vw .5vw;background:#222;border-radius:.4vw}.tv-focus-winner{background:#123b2b}' +
    '.tv-focus-players{display:flex;flex-direction:column;justify-content:center;min-width:0;line-height:1.08}.tv-focus-players span{display:block;overflow-wrap:anywhere;font-size:clamp(.72rem,1vw,1.4rem);font-weight:750}' +
    '.tv-focus-side strong{font-size:clamp(1.1rem,1.8vw,2.5rem);font-variant-numeric:tabular-nums}.tv-focus-winner strong{color:#4ade80}.tv-focus-vs{flex:none;text-align:center;color:#94a3b8;font-size:clamp(.65rem,.75vw,1rem);font-weight:900}' +
    '.tv-focus-card h2.tv-focus-phase{color:#fff;margin:0 0 .45vw;padding-left:.45vw;border-left:3px solid #7dd3fc}.tv-focus-card h2.tv-focus-third{color:#f59e0b;border-left-color:#f59e0b}' +
    '.tv-focus-match{display:flex;flex:1;flex-direction:column;min-height:0;gap:.16vw;padding:.45vw;background:#2b2b2b;border-left:3px solid #cbd5e1;border-radius:.45vw}.tv-focus-match-head{display:flex;align-items:center;gap:.35vw;min-height:1.25vw}.tv-focus-game-number,.tv-focus-set-line>span{color:#38bdf8;font-size:clamp(.75rem,.93vw,1.3rem);font-weight:800}.tv-focus-match-head time{color:#7dd3fc;font-size:clamp(.68rem,.76vw,1rem)}' +
    '.tv-focus-set-line{display:flex;justify-content:space-between;align-items:end;gap:.25vw;padding-bottom:.25vw;border-bottom:1px solid #444;min-width:0}.tv-focus-set-line>span{font-size:clamp(.65rem,.77vw,1.05rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tv-focus-sets-head{display:grid;grid-template-columns:repeat(var(--tv-focus-count),minmax(1.65vw,2.1vw));justify-items:center;align-items:center;flex:none;color:#9ca3af;font-size:clamp(.62rem,.7vw,.95rem)}.tv-focus-sets-head>span{grid-column:1/-1;justify-self:start}.tv-focus-sets-head b{color:#38bdf8}.tv-focus-live-label{color:#fbbf24;font-size:clamp(.58rem,.68vw,.9rem);white-space:nowrap}.tv-focus-match-live .tv-focus-sets-head,.tv-focus-match-live .tv-focus-set-scores{grid-template-columns:repeat(var(--tv-focus-count),minmax(1.65vw,2.1vw)) minmax(2.8vw,4.2vw)}.tv-focus-match-live .tv-focus-live-point{display:block;min-width:2.8vw;padding:.15vw .12vw;text-align:center;color:#fff;background:#664b0b;border:1px solid #d4a017;border-radius:.25vw;font-size:clamp(.8rem,1.1vw,1.5rem);font-weight:900;font-variant-numeric:tabular-nums}' +
    '.tv-focus-match .tv-focus-side{background:#202020;border-left:3px solid #777;min-height:0;flex:1}.tv-focus-match .tv-focus-side.tv-focus-winner{background:#123b2b;border-left-color:#10b981}.tv-focus-set-scores{display:grid;grid-template-columns:repeat(var(--tv-focus-count),minmax(1.65vw,2.1vw));justify-items:center;align-items:center;flex:none}.tv-focus-live-point{display:none}.tv-focus-set{display:block;min-width:1.45vw;padding:.15vw .08vw;text-align:center;color:#aaa;background:#303030;border:1px solid #555;border-radius:.25vw;font-size:clamp(.85rem,1.2vw,1.65rem);font-weight:800;font-variant-numeric:tabular-nums}.tv-focus-set-win{color:#4ade80}.tv-focus-set-loss{color:#f87171}' +
    '.tv-theme .tv-court.tv-court-latest,.tv-series-game.tv-series-latest-update{border:2px solid #fbbf24;box-shadow:none}' +
    '.tv-focus-standing-list{flex:1;min-height:0;overflow:auto;scrollbar-width:none;padding-bottom:var(--tv-qr-clearance,2vw)}.tv-focus-standing-list::-webkit-scrollbar{display:none}.tv-focus-standing-row{display:grid;grid-template-columns:3vw minmax(0,1fr);column-gap:.8vw;align-items:center;min-height:2.3vw;padding:.2vw .4vw;font-size:clamp(.85rem,1.05vw,1.4rem)}.tv-focus-standing-row b{color:#fbbf24}.tv-focus-standing-row span{overflow-wrap:anywhere}' +
    '</style>');
  // A TV deriva as superfícies das cores da capa. No CAMIS, preto e branco
  // geram tons neutros, sem azul fixo no cabeçalho, quadras ou jogos.
  styles = styles.replace('</style>',
    '.tv-theme{--tv-panel:color-mix(in srgb,var(--tv-primary) 16%,#101010);--tv-row:color-mix(in srgb,var(--tv-secondary) 12%,#222);--tv-row-active:color-mix(in srgb,var(--tv-secondary) 20%,#282828);--tv-edge:color-mix(in srgb,var(--tv-secondary) 30%,#555)}' +
    '.tv-theme .tv-header{background:color-mix(in srgb,var(--tv-primary) 24%,#080808);border-bottom-color:var(--tv-edge)}' +
    '.tv-theme .tv-court,.tv-theme .tv-rankings,.tv-theme .tv-results,.tv-theme .tv-upcoming,.tv-theme .tv-brackets,.tv-theme .tv-focus-card,.tv-theme .tv-focus-standing{background:var(--tv-panel);border-color:var(--tv-edge)}' +
    '.tv-theme .tv-series-game,.tv-theme .tv-bracket-category,.tv-theme .tv-bracket-match{background:var(--tv-row);border-color:var(--tv-edge)}' +
    '.tv-theme .tv-series-game.tv-series-active{background:var(--tv-row-active);outline-color:var(--tv-edge)}' +
    '.tv-theme .tv-series-side.tv-series-win,.tv-theme .tv-series-side.tv-series-loss,.tv-theme .tv-side,.tv-theme .tv-result-side{background:var(--tv-row)}' +
    '.tv-theme .tv-header time,.tv-theme .tv-court-top h2,.tv-theme .tv-court.empty h2,.tv-theme .tv-series-game>b,.tv-theme .tv-result small,.tv-theme .tv-ranking-group h3,.tv-theme .tv-bracket-category h3,.tv-theme .tv-bracket-match>span,.tv-theme .tv-focus-card h2,.tv-theme .tv-focus-standing h2,.tv-theme .tv-court-footer strong.tv-phase-call{color:#ffffff}' +
    '.tv-moveer-theme .tv-header{background:linear-gradient(90deg,#16042c,#270949 55%,#082f47);border-bottom:2px solid #38bdf8}.tv-moveer-theme .tv-sidebar h2,.tv-moveer-theme .tv-upcoming h2{color:#38bdf8}.tv-moveer-theme .tv-fast8-court header h2{color:#ffffff}' +
    '.tv-group-variant .tv-custom-courts>.tv-courts{display:block;width:100%;height:100%;overflow:hidden}.tv-group-variant .tv-moveer-courts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:.5vw;width:100%;height:100%;overflow:hidden}.tv-group-variant .tv-moveer-courts>.tv-court{min-height:0;min-width:0}' +
    '.tv-group-variant .tv-custom-rankings>.tv-rankings{display:flex;flex-direction:column;gap:.5vw;overflow-y:auto}.tv-group-variant .tv-moveer-standings-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(25vh,1fr));grid-auto-rows:minmax(8vw,auto);gap:.5vw;min-height:calc(75vh + 1vw);overflow:visible}.tv-group-variant .tv-custom-rankings .tv-fast8-standing{min-height:0;background:var(--tv-panel);border:1px solid var(--tv-edge);padding:.45vw;overflow:hidden}.tv-group-variant .tv-custom-rankings .tv-fast8-standing table{flex:none;font-size:clamp(.62rem,.68vw,1rem)}.tv-group-variant .tv-custom-rankings .tv-fast8-standing h3{font-size:clamp(.75rem,.82vw,1.2rem)}.tv-group-variant .tv-custom-rankings .tv-fast8-qualifying{color:#38bdf8;background:var(--tv-row-active)}' +
    '.tv-group-variant .tv-moveer-standing-event,.tv-group-variant .tv-moveer-standing-brand{grid-row:3;display:flex;align-items:center;justify-content:center;min-width:0;min-height:0;overflow:hidden;padding:.5vw}.tv-group-variant .tv-moveer-standing-event{grid-column:1}.tv-group-variant .tv-moveer-standing-brand{grid-column:2}.tv-group-variant .tv-moveer-idle-court{gap:.2vw}.tv-group-variant .tv-moveer-idle-court .tv-moveer-brand{margin:auto}.tv-moveer-board .tv-side-right .tv-players>span{flex-direction:row;text-align:left}' +
    '.tv-group-variant .tv-moveer-brand{display:flex;align-items:center;justify-content:center;width:90%;height:60%;min-width:0;min-height:0;opacity:1;transition:opacity .7s ease}.tv-group-variant .tv-moveer-standing-brand .tv-moveer-brand,.tv-group-variant .tv-moveer-standing-event .tv-moveer-brand{width:100%;height:100%}.tv-group-variant .tv-moveer-brand img{display:block;width:100%;height:100%;object-fit:contain}.tv-group-variant .tv-moveer-event-mark{display:block;width:auto;height:100%;max-width:100%;max-height:100%;aspect-ratio:1;overflow:hidden;border-radius:10px;background:#fff url(/assets/moveer-2026/tv/event-logo-official.jpeg) center/contain no-repeat}.tv-group-variant .tv-moveer-brand-event{padding:0 2%;box-sizing:border-box}.tv-group-variant .tv-moveer-standing-event .tv-moveer-brand-event{height:100%;padding:0;align-items:center}.tv-group-variant .tv-moveer-standing-event .tv-moveer-event-mark{width:100%;height:100%;max-width:100%;max-height:100%;aspect-ratio:auto;flex:none}@media (prefers-reduced-motion:reduce){.tv-group-variant .tv-moveer-brand{transition:none}}' +
    '.tv-theme .tv-court-top,.tv-theme .tv-ranking-head,.tv-theme .tv-ranking-row,.tv-theme .tv-result,.tv-theme .tv-focus-standing-row{border-color:var(--tv-edge)}' +
    '.tv-theme .tv-result.tv-result-latest{background:var(--tv-row-active);border-color:#fbbf24}.tv-theme .tv-series-game.tv-series-latest-update,.tv-theme .tv-series-game.tv-series-latest-result{border:2px solid #fbbf24;outline:0;box-shadow:none}' +
    '.tv-theme .tv-bracket-match-in-court{border-color:#4ade80;box-shadow:none}' +
    '.tv-theme .tv-qr-brand{background:#fff;color:#111;border-radius:.3vw;padding:.18vw .3vw;box-sizing:border-box}' +
    '.tv-theme .tv-focus-card h2.tv-focus-third{color:#f59e0b}.tv-theme .tv-focus-card.tv-focus-gold h2.tv-focus-phase{color:#fbbf24;border-left-color:#fbbf24}.tv-theme .tv-focus-card.tv-focus-gold .tv-focus-match{border-left-color:#fbbf24}.tv-theme .tv-focus-standing-gold{border-color:#a16207}.tv-theme .tv-focus-standing-gold h2,.tv-theme .tv-focus-standing-gold .tv-focus-standing-row b{color:#fbbf24}.tv-theme .tv-focus-standing-silver{border-color:#94a3b8}.tv-theme .tv-focus-standing-silver h2,.tv-theme .tv-focus-standing-silver .tv-focus-standing-row b{color:#cbd5e1}' +
    '</style>');
  styles = styles.replace('</style>',
    '.tv-upcoming{display:flex;flex-direction:column}.tv-upcoming h2{flex:none}.tv-upcoming-list{flex:1;min-height:0;overflow-y:auto;scrollbar-width:none;overscroll-behavior:contain}.tv-upcoming-list::-webkit-scrollbar{display:none}' +
    '.tv-upcoming-item{display:flex;flex-direction:column;min-height:5.4vw;margin:.25vw 0 .4vw;padding:.3vw;border:0}.tv-upcoming-group{border:1px solid var(--tv-edge,#777);border-radius:.45vw;background:var(--tv-row,#333)}.tv-upcoming-item.tv-upcoming-first{border:2px solid #fbbf24;border-radius:.55vw;box-shadow:0 0 14px #fbbf2440;background:var(--tv-row-active,#16253a)}' +
    '.tv-upcoming-item>small{display:block;flex:none;margin:0 0 .2vw;color:#fff;font-size:clamp(.7rem,.8vw,1rem)}.tv-upcoming-category{color:#fbbf24;font-weight:700}.tv-upcoming-stage{color:inherit;font-weight:650}.tv-upcoming-pending{color:#94a3b8;font-weight:650}' +
    '.tv-upcoming-item .tv-result-match{height:auto;min-height:4.3vw;flex:1}.tv-upcoming-item .tv-result-side{min-height:4.3vw}' +
    '.tv-upcoming-series{display:grid;gap:.15vw}.tv-upcoming-series-game{display:grid;grid-template-columns:4.2vw minmax(0,1fr) 1vw minmax(0,1fr);gap:.25vw;align-items:center;min-height:2.25vw;color:#fff}.tv-upcoming-series-game>b{white-space:nowrap;font-size:clamp(.7rem,.75vw,1rem)}.tv-upcoming-series-game span{min-width:0}.tv-upcoming-series-game span span{display:block;overflow:visible;text-overflow:clip;white-space:normal;overflow-wrap:anywhere;font-size:clamp(.68rem,.74vw,.98rem);line-height:1.05;font-weight:750}.tv-upcoming-series-right{text-align:right}.tv-upcoming-series-game i{font-style:normal;text-align:center;color:#aaa}' +
    '.tv-results-main>h2{color:#fbbf24;font-size:clamp(.9rem,1.2vw,1.5rem);line-height:normal}' +
    '.tv-final-standings{border:1px solid #b78a25;border-radius:.5vw;background:#122238;padding:.55vw;margin:.65vw 0;color:#fff}.tv-final-standings h3{font-size:clamp(.85rem,1vw,1.35rem);color:#fbbf24;margin:0 0 .45vw}.tv-final-category h4{color:#7dd3fc;font-size:clamp(.75rem,.9vw,1.15rem);margin:.45vw 0 .2vw}.tv-final-row,.tv-final-head{display:grid;grid-template-columns:2vw minmax(0,1fr) 1.2vw 1.2vw 2.4vw 2.2vw;gap:.2vw;align-items:center;padding:.16vw 0;border-bottom:1px solid #315376;font-size:clamp(.66rem,.76vw,.95rem);white-space:nowrap}.tv-final-head{font-size:clamp(.58rem,.64vw,.82rem);color:#7dd3fc;font-weight:700}.tv-final-row b{color:#fbbf24}.tv-final-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis}.tv-final-row>span:nth-child(n+3),.tv-final-head>span:nth-child(n+3){text-align:center}' +
    '.tv-courts:has(>.tv-final-board){display:block}.tv-final-board{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;color:#fff;background:var(--tv-panel,#292724);border:2px solid var(--tv-edge,#555);border-radius:.5vw;padding:.7vw;box-sizing:border-box}.tv-final-board>h2{flex:none;margin:0 0 .5vw;color:#fbbf24;font-size:clamp(1.1rem,1.35vw,2.4rem)}.tv-final-board-categories{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65vw;flex:1;min-height:0}.tv-final-board-category{display:flex;flex-direction:column;min-height:0;min-width:0;border:1px solid var(--tv-edge,#555);border-radius:.4vw;padding:.5vw;background:var(--tv-row,#222)}.tv-final-board-category h3{flex:none;margin:0 0 .35vw;color:#7dd3fc;font-size:clamp(.9rem,1.05vw,1.8rem)}.tv-final-board-rows{min-height:0;overflow:auto;scrollbar-width:none}.tv-final-board-rows::-webkit-scrollbar{display:none}.tv-final-board-rows h4{margin:.5vw 0 .2vw;color:#fbbf24;font-size:clamp(.75rem,.8vw,1.35rem)}.tv-final-board-row{display:grid;grid-template-columns:2.2vw minmax(0,1fr);gap:.25vw;align-items:center;padding:.1vw .2vw;border-bottom:1px solid var(--tv-edge,#555);font-size:clamp(.8rem,.83vw,1.5rem);line-height:1.1}.tv-final-board-row b{color:#fbbf24}.tv-final-board-row span{overflow-wrap:anywhere}' +
    '.tv-results .tv-result-players span{font-size:clamp(.75rem,.95vw,1.3rem)}' +
    '.tv-custom-qr{container-type:inline-size}.tv-custom-qr .tv-qr-brand{gap:2px;font-size:clamp(8px,9cqw,16px);line-height:1.05;white-space:nowrap}.tv-custom-qr .tv-scoreplace-mark{width:clamp(14px,24cqw,32px);min-width:0}.tv-custom-qr .tv-qr{padding-bottom:.55vw}.tv-custom-results .tv-results{padding:.55vw .8vw}.tv-custom-results .tv-results-list{box-sizing:border-box}' +
    '.tv-series-game{grid-template-rows:minmax(0,1fr);overflow:hidden}.tv-series-side,.tv-series-players{height:100%;overflow:hidden}.tv-player-photo{display:block;flex:none;width:clamp(18px,1.5vw,32px);height:clamp(18px,1.5vw,32px);border-radius:50%;object-fit:cover}.tv-players>span{display:flex;align-items:center;gap:.3vw;min-width:0}.tv-side-right .tv-players>span{flex-direction:row-reverse;text-align:right}.tv-series-players{justify-content:center;gap:0}.tv-series-players>span{display:grid;flex:1 1 0;height:50%;max-height:50%;grid-template-columns:clamp(13px,1vw,22px) minmax(0,1fr);align-items:center;gap:.3vw;min-width:0;min-height:0;overflow:hidden;line-height:1.05}.tv-series-player-name{display:block;min-width:0;overflow-wrap:anywhere;white-space:normal;font:inherit;line-height:1.05}.tv-series-right .tv-series-players>span{grid-template-columns:minmax(0,1fr) clamp(13px,1vw,22px)}.tv-series-right .tv-series-player-name{grid-column:1;grid-row:1;text-align:right}.tv-series-right .tv-series-player-photo{grid-column:2;grid-row:1}.tv-series-players .tv-player-photo{width:clamp(13px,1vw,22px);height:clamp(13px,1vw,22px)}' +
    '.tv-custom-board-event{width:calc(100% - .35vw)}.tv-custom-board-event .tv-custom-results .tv-results{padding-right:.35vw}.tv-custom-board-event .tv-qr-event{padding-bottom:0}.tv-custom-board-event .tv-custom-qr .tv-qr-has-logo .tv-qr-tournament-logo-event{position:relative;display:block;overflow:hidden;width:calc(100% - 1.35vw);max-width:calc(100% - 1.35vw);height:100%;transform:none}.tv-custom-board-event .tv-qr-event .tv-qr-tournament-logo-event-image{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain}.tv-custom-board-event .tv-qr-event .tv-qr-code,.tv-custom-board-event .tv-qr-event .tv-qr-brand{width:calc(100% - 2.6vw);max-width:calc(100% - 2.6vw);transform:none;justify-self:center}' +
    '.tv-moveer-theme .tv-custom-board-event .tv-custom-qr .tv-qr{align-items:flex-end;padding-right:.2vw;box-sizing:border-box}.tv-moveer-theme .tv-custom-board-event .tv-custom-qr .tv-qr-code,.tv-moveer-theme .tv-custom-board-event .tv-custom-qr .tv-qr-brand{width:100%;max-width:100%;transform:none;justify-self:end}' +
    super8Styles + '</style>');
  styles = styles.replace('</style>',
    '.tv-rankings>h2{position:sticky;top:0;z-index:2;background:var(--tv-panel)}' +
    '.tv-quartet-variant .tv-court-series .tv-series-game{position:relative;grid-template-columns:minmax(0,1fr);grid-template-rows:auto repeat(2,minmax(0,1fr));gap:0;padding:.08vw .25vw}' +
    '.tv-quartet-variant .tv-court-series .tv-series-game>b{font-size:clamp(.55rem,.58vw,.75rem);line-height:1;align-self:start}' +
    '.tv-quartet-variant .tv-court-series .tv-series-side{width:100%;height:100%;box-sizing:border-box;padding:0 .1vw;gap:.15vw}' +
    '.tv-quartet-variant .tv-court-series .tv-series-right{flex-direction:row}.tv-quartet-variant .tv-court-series .tv-series-right .tv-series-players{text-align:left}.tv-quartet-variant .tv-court-series .tv-series-right .tv-series-players>span{grid-template-columns:clamp(13px,1vw,22px) minmax(0,1fr)}.tv-quartet-variant .tv-court-series .tv-series-right .tv-series-player-name{grid-column:2;text-align:left}.tv-quartet-variant .tv-court-series .tv-series-right .tv-series-player-photo{grid-column:1}' +
    '.tv-quartet-variant .tv-court-series .tv-series-players>span{font-size:clamp(.75rem,.86vw,1.1rem)}.tv-quartet-variant .tv-court-series .tv-series-versus{position:absolute;right:.3vw;top:.04vw;font-size:clamp(.55rem,.58vw,.75rem)}' +
    '.tv-quartet-variant .tv-court-top{grid-template-columns:minmax(0,1fr) auto}.tv-quartet-variant .tv-court-top h2{grid-column:1/-1;grid-row:1}.tv-quartet-variant .tv-court-top .tv-court-phase{grid-column:1;grid-row:2;justify-self:start}.tv-quartet-variant .tv-court-top>span{grid-column:2;grid-row:2}' +
    '.tv-quartet-variant .tv-court-active .tv-side{min-height:0;flex:1;padding:.35vw .45vw}.tv-quartet-variant .tv-court-active .tv-players{justify-content:space-evenly;gap:.1vw;min-height:0}.tv-quartet-variant .tv-court-active .tv-players>span{font-size:clamp(1rem,1.35vw,2rem);line-height:1.08;white-space:normal;overflow-wrap:anywhere;text-overflow:clip;max-height:none}.tv-quartet-variant .tv-court-active .tv-players .tv-player-text{display:block;min-width:0;flex:1;white-space:normal;overflow:hidden;overflow-wrap:anywhere;line-height:1.2;max-height:2.4em;text-overflow:clip}.tv-quartet-variant .tv-court-active .tv-players .tv-player-text-clamped{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}.tv-quartet-variant .tv-court-active .tv-score{font-size:clamp(1.35rem,2vw,2.8rem)}.tv-quartet-variant .tv-court-active .tv-versus{font-size:clamp(.85rem,1vw,1.5rem)}' +
    '</style>');
  styles = styles.replace('</style>',
    '.tv-group-variant .tv-moveer-active-court,.tv-group-variant .tv-moveer-active-court.tv-court-latest{padding:0;gap:.15vw;background:transparent;border:0;border-radius:0;box-shadow:none}.tv-group-variant .tv-moveer-court-heading{display:flex;justify-content:space-between;align-items:center;gap:.3vw;flex:none;min-height:1.2vw;padding:0 .3vw;color:#fff}.tv-group-variant .tv-moveer-court-heading h2,.tv-group-variant .tv-moveer-court-heading b{margin:0;font-size:clamp(.78rem,.9vw,1.35rem);line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tv-group-variant .tv-moveer-game-box{display:flex;flex-direction:column;flex:1;min-height:0;background:var(--tv-panel);border:1px solid var(--tv-edge);border-radius:.35vw;padding:.2vw .3vw;overflow:hidden}.tv-group-variant .tv-moveer-active-court.tv-court-latest>.tv-moveer-game-box{border:2px solid #fbbf24;box-shadow:0 0 18px #fbbf2466}.tv-group-variant .tv-moveer-game-meta{display:flex;align-items:center;gap:.3em;flex:none;min-height:1.1vw;border-bottom:1px solid var(--tv-edge);color:#fff;font-size:clamp(.68rem,.78vw,1.15rem);font-weight:800;line-height:1.1;white-space:nowrap}.tv-group-variant .tv-moveer-game-meta strong,.tv-group-variant .tv-moveer-game-meta span,.tv-group-variant .tv-moveer-game-meta em{font:inherit}.tv-group-variant .tv-moveer-game-meta em{margin-left:auto;color:#fbbf24}.tv-group-variant .tv-moveer-game-box .tv-side{margin-top:.18vw}.tv-group-variant .tv-moveer-game-box .tv-court-footer{margin-top:.12vw}' +
    '.tv-group-variant .tv-custom-rankings>.tv-rankings{padding:.35vw .4vw;gap:.25vw;overflow:hidden}.tv-group-variant .tv-custom-rankings>.tv-rankings>h2{flex:none;margin:0;line-height:1.05;font-size:clamp(1.2rem,1.2vw,2rem)}.tv-group-variant .tv-moveer-standings-grid{flex:1;min-height:0;height:auto;grid-template-rows:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:.35vw;overflow:hidden}.tv-group-variant .tv-moveer-standings-grid>p{font-size:clamp(1rem,1.1vw,1.5rem);line-height:1.2;margin:.4vw 0}.tv-group-variant .tv-custom-rankings .tv-fast8-standing{padding:.25vw;display:flex;flex-direction:column;gap:.1vw}.tv-group-variant .tv-custom-rankings .tv-fast8-standing table{flex:1;min-height:0}' +
    '</style>');
  styles = styles.replace('</style>',
    '.tv-group-variant:not(.tv-quartet-variant) .tv-custom-rankings>.tv-rankings:has(.tv-standing-overflow){overflow-y:auto}' +
    '.tv-group-variant:not(.tv-quartet-variant) .tv-moveer-standings-grid.tv-standing-overflow{flex:none;min-height:0;grid-template-rows:repeat(var(--tv-standing-rows),minmax(23vh,auto));grid-auto-rows:minmax(23vh,auto);overflow:visible}' +
    '.tv-quartet-variant .tv-moveer-standings-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;grid-template-rows:none!important;grid-auto-rows:minmax(0,1fr);gap:.18vw}' +
    '.tv-quartet-variant .tv-standing-category{grid-column:span 2;grid-row:span var(--tv-category-rows);display:flex;flex-direction:column;min-height:0;min-width:0;border:1px solid var(--tv-edge);border-radius:.35vw;padding:.1vw .15vw;overflow:hidden}' +
    '.tv-quartet-variant .tv-standing-category-single{grid-column:span 1}.tv-quartet-variant .tv-standing-category-single .tv-standing-category-grid{grid-template-columns:minmax(0,1fr)}.tv-quartet-variant .tv-standing-category-single .tv-fast8-standing-heading{display:none}' +
    '.tv-quartet-variant .tv-standing-category-title{flex:none;margin:0 0 .05vw;color:var(--tv-text,#fff);font-size:clamp(.82rem,.95vw,1.3rem);line-height:1.05}' +
    '.tv-quartet-variant .tv-standing-category-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(var(--tv-category-rows),minmax(0,1fr));gap:.12vw;flex:1;min-height:0}' +
    '.tv-quartet-variant .tv-standing-category-grid>.tv-fast8-standing{min-height:0;overflow:hidden}' +
    '.tv-quartet-variant .tv-standing-category-grid>.tv-fast8-standing>small{display:none}' +
    '.tv-quartet-variant .tv-custom-rankings .tv-fast8-standing{padding:.14vw;gap:0}' +
    '.tv-quartet-variant .tv-custom-rankings .tv-fast8-standing table{flex:none;height:auto;min-height:0;font-size:clamp(.6rem,.74vw,1rem)}' +
    '.tv-quartet-variant .tv-fast8-standing th:first-child{width:6%}.tv-quartet-variant .tv-fast8-standing th:nth-child(2),.tv-quartet-variant .tv-fast8-standing td:nth-child(2){width:48%}.tv-quartet-variant .tv-fast8-standing th:nth-child(3),.tv-quartet-variant .tv-fast8-standing td:nth-child(3){width:10%}.tv-quartet-variant .tv-fast8-standing th:nth-child(4){width:7%}.tv-quartet-variant .tv-fast8-standing th:nth-child(5){width:5%}.tv-quartet-variant .tv-fast8-standing th:nth-child(6){width:11%;font-size:.68em;line-height:1}.tv-quartet-variant .tv-fast8-standing th:nth-child(7){width:13%}' +
    '.tv-quartet-variant .tv-standing-dense .tv-fast8-standing table{font-size:clamp(.5rem,.58vw,.8rem)}.tv-quartet-variant .tv-standing-dense .tv-fast8-standing-heading{font-size:clamp(.5rem,.6vw,.8rem);line-height:1}.tv-quartet-variant .tv-standing-dense .tv-fast8-standing th,.tv-quartet-variant .tv-standing-dense .tv-fast8-standing td{padding:0;line-height:1}' +
    '.tv-quartet-variant .tv-fast8-standing th,.tv-quartet-variant .tv-fast8-standing td{padding:.06vw .02vw;line-height:1.06;border-bottom:0}' +
    '.tv-quartet-variant .tv-custom-rankings .tv-fast8-qualifying{color:#4ade80;background:#204131}' +
    '.tv-quartet-variant .tv-standing-name{display:inline-block;width:max-content;max-width:none;white-space:nowrap;line-height:1.06;transform-origin:left center}' +
    '.tv-quartet-variant .tv-custom-rankings>.tv-rankings{height:100%;min-height:0;max-height:100%;display:flex;flex-direction:column;overflow:hidden}' +
    '.tv-quartet-variant .tv-rankings>h2{position:static;flex:none;background:var(--tv-panel)}' +
    '.tv-quartet-variant .tv-rankings-scroll{flex:1;min-height:0;min-width:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-rankings-scroll{overflow:hidden}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-moveer-standings-grid{transform-origin:top left}' +
    '.tv-quartet-variant .tv-moveer-standings-grid{display:flex;flex:none;flex-direction:column;height:auto;min-height:0;overflow:visible;grid-template-columns:none!important;grid-template-rows:none!important;grid-auto-rows:auto}' +
    '.tv-quartet-variant .tv-standing-category{display:block;flex:none;grid-row:auto;overflow:visible}' +
    '.tv-quartet-variant .tv-standing-category-grid{display:grid;flex:none;grid-template-rows:none;grid-auto-rows:auto;overflow:visible}' +
    '.tv-quartet-variant .tv-standing-category-grid>.tv-fast8-standing{overflow:visible}' +
    '.tv-quartet-variant .tv-fast8-standing td:first-child{font-size:.78em}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing table{font-size:max(11px,min(.74vw,1.1vh))}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:first-child{width:5%}.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:nth-child(2),.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing td:nth-child(2){width:53%}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:nth-child(3),.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing td:nth-child(3){width:9%}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:nth-child(4){width:6%}.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:nth-child(6){width:10%}.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th:nth-child(7){width:12%}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing th,.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing td{padding-top:0;padding-bottom:0}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-standing-category{padding-top:0;padding-bottom:0}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-fast8-standing-heading{font-size:max(11px,min(.82vw,1.2vh));line-height:1}' +
    '.tv-quartet-variant .tv-quartet-compact .tv-standing-category-title{font-size:max(11px,min(.95vw,1.4vh));line-height:1}' +
    '.tv-quartet-variant .tv-custom-board-event .tv-qr-event .tv-qr-tournament-logo-event{width:100%;max-width:100%;justify-self:end}' +
    '.tv-quartet-variant .tv-qr-tournament-logo-event-image{object-position:right center}' +
    '.tv-quartet-variant .tv-custom-board-event .tv-qr-event .tv-qr-tournament-logo-event-image{height:auto;max-height:100%;aspect-ratio:1;object-fit:cover;border-radius:50%;clip-path:circle(50% at 50% 50%)}' +
    '.tv-quartet-preset .tv-custom-qr .tv-qr-has-logo .tv-qr-tournament-logo-event{align-self:start;overflow:hidden}.tv-quartet-preset .tv-custom-qr .tv-qr-has-logo .tv-qr-tournament-logo-event-image{max-height:100%}' +
    '.tv-quartet-preset .tv-custom-board,.tv-quartet-preset .tv-custom-board-event{margin-left:0;width:100%}' +
    '.tv-quartet-preset .tv-custom-header,.tv-quartet-variant .tv-custom-header{width:100%!important}' +
    '.tv-quartet-preset .tv-custom-box>.tv-header,.tv-quartet-variant .tv-custom-box>.tv-header{padding-left:0;padding-right:0}' +
    '.tv-quartet-preset .tv-custom-courts>.tv-courts{width:100%}' +
    '.tv-quartet-preset.tv-group-variant .tv-moveer-courts{gap:.4vw}' +
    '.tv-quartet-preset .tv-custom-results>.tv-results,.tv-quartet-preset .tv-custom-upcoming>.tv-upcoming{width:100%;margin-left:0}' +
    '.tv-quartet-preset .tv-custom-board-event .tv-qr-event .tv-qr-code,.tv-quartet-preset .tv-custom-board-event .tv-qr-event .tv-qr-brand{width:calc(100% - .4vw);max-width:calc(100% - .4vw);margin-left:0;margin-right:0;transform:none;justify-self:end}' +
    '.tv-density-courts-compact .tv-custom-courts .tv-series-players span{font-size:clamp(.72rem,.9vw,1.2rem)}.tv-density-courts-large .tv-custom-courts .tv-series-players span{font-size:clamp(1rem,1.35vw,1.8rem)}' +
    '.tv-density-courts-compact .tv-moveer-courts{gap:.25vw}.tv-density-courts-large .tv-moveer-courts{gap:.7vw}' +
    '.tv-density-rankings-compact .tv-quartet-compact .tv-fast8-standing table{font-size:max(10px,min(.66vw,1vh))}.tv-density-rankings-large .tv-quartet-compact .tv-fast8-standing table{font-size:max(12px,min(.86vw,1.3vh))}' +
    '.tv-density-rankings-compact .tv-standing-category-grid{gap:.1vw}.tv-density-rankings-large .tv-standing-category-grid{gap:.35vw}' +
    '.tv-density-results-compact .tv-result{padding:.18vw 0}.tv-density-results-large .tv-result{padding:.55vw 0}.tv-density-results-large .tv-result>div{font-size:max(12px,1vw)}' +
    '.tv-density-upcoming-compact .tv-upcoming .tv-result{padding:.16vw 0}.tv-density-upcoming-large .tv-upcoming .tv-result{padding:.55vw 0}.tv-density-upcoming-large .tv-upcoming .tv-result>div{font-size:max(12px,1vw)}' +
    '</style>');
  // O editor usa exatamente o HTML e o CSS da janela No ar. O iframe não
  // executa childScript: relógios e hora recebem o valor deste instante.
  window._tvLivePreviewDocument = function (snapshot) {
    if (!snapshot) return '';
    var now = Date.now();
    var markup = bodyHtml(snapshot)
      .replace('<time id="tv-now"></time>', '<time id="tv-now">' + esc(new Date(now).toLocaleTimeString('pt-BR')) + '</time>')
      .replace(/<strong data-tv-start="([^"]*)" data-tv-court-clock>00:00:00<\/strong>/g, function (whole, raw) {
        var start = Number(raw);
        if (!Number.isFinite(start) || !start || !clock) return whole;
        var phase = clock.phaseAt(start, snapshot.timing, now);
        return '<strong data-tv-start="' + esc(raw) + '" data-tv-court-clock class="tv-phase-' + esc(phase.phase) + '" title="' + esc(clock.title(phase.phase)) + '">' + esc(tvClockText(phase, now, true)) + '</strong>';
      });
    return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><base href="' + esc(window.location.href) + '">' + styles +
      '</head><body><div id="tv-root">' + markup + '</div></body></html>';
  };
  function isActive() {
    var current = window._currentBracketTournament;
    if (!popup || popup.closed || !current || String(current.id) !== popupTournamentId ||
        !lastHeartbeatVisible || !lastHeartbeatAt || Date.now() - lastHeartbeatAt > 10000) return false;
    try {
      return popup.document.visibilityState === 'visible' && !!popup.document.getElementById('tv-root');
    } catch (e) { return false; }
  }
  function syncButton() {
    var current = window._currentBracketTournament;
    var on = isActive();
    window._tvLiveWindow = on ? popup : null;
    document.querySelectorAll('[data-tv-live-button]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(on));
      button.style.background = on ? '#dc2626' : '#451a1a';
      button.style.boxShadow = on ? '0 0 16px rgba(239,68,68,.7)' : 'none';
    });
  }
  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin || !event.data ||
        (event.data.type !== 'scoreplace-tv-heartbeat' && event.data.type !== 'scoreplace-tv-gone')) return;
    var current = window._currentBracketTournament;
    if (!current || String(current.id) !== String(event.data.id)) return;
    var source = event.source, id = String(event.data.id), gen = Number(event.data.gen);
    if (!source || (event.data.type === 'scoreplace-tv-heartbeat' && source.closed) ||
        !Number.isFinite(gen) || gen <= 0) return;
    if (popup && source !== popup) return;
    if (!popup) {
      try { if (source.name !== 'scoreplace-live-tv-' + id) return; } catch (e) { return; }
    }
    if (event.data.type === 'scoreplace-tv-gone') {
      if (popup && source === popup && gen === popupGeneration) stop();
      return;
    }
    var highest = Number(highestGenerationById[id] || 0);
    if (gen < highest || (popup && popupGeneration && gen !== popupGeneration)) return;
    highestGenerationById[id] = Math.max(highest, gen);
    popup = source; popupTournamentId = id; popupGeneration = gen;
    lastHeartbeatAt = Date.now(); lastHeartbeatVisible = event.data.visible === true;
    syncButton();
  });
  var rotationPlayer = null;
  // Uma única camada fora da raiz do placar. As cópias de rolagem são
  // representações visuais da mesma quadra e nunca entram duas vezes na ordem.
  function sponsorCourtAnchor(tv, overlay, reconcile) {
    var doc = tv.document, section, clips = [], order = [], nodes = new Map(), key = '', frame = null;
    function rebuild() {
      section = doc.querySelector('#tv-root section.tv-courts');
      order = []; clips = []; nodes.clear();
      if (section) {
        for (var parent = section; parent; parent = parent.parentElement) {
          var style = tv.getComputedStyle(parent);
          if (parent === section || /(hidden|clip|auto|scroll)/.test(style.overflowX + ' ' + style.overflowY)) clips.push(parent);
        }
        Array.from(section.children).forEach(function (outer) {
          var physical=outer.hasAttribute('data-super8-group') ? Array.from(outer.querySelectorAll('[data-tv-court]')) : [outer];
          physical.forEach(function(node) {
            if (!node.hasAttribute('data-tv-court')) return;
            var id = JSON.stringify([node.dataset.tvCourt, node.dataset.courtOccurrence]);
            if (!nodes.has(id)) nodes.set(id, []);
            nodes.get(id).push(node);
            if (!outer.hasAttribute('data-tv-loop-repeat')) order.push(id);
          });
        });
      }
      reconcile();
    }
    function viewport() {
      var area = { left:0, top:0, right:tv.innerWidth, bottom:tv.innerHeight };
      clips.forEach(function (node) {
        var box = node.getBoundingClientRect();
        area.left = Math.max(area.left, box.left); area.right = Math.min(area.right, box.right);
        area.top = Math.max(area.top, box.top); area.bottom = Math.min(area.bottom, box.bottom);
      });
      return area;
    }
    function position(id, area) {
      var best = null, size = 0;
      (nodes.get(id) || []).forEach(function (node) {
        var box = node.getBoundingClientRect();
        var left = Math.max(box.left, area.left), top = Math.max(box.top, area.top);
        var right = Math.min(box.right, area.right), bottom = Math.min(box.bottom, area.bottom);
        var visible = Math.max(0, right - left) * Math.max(0, bottom - top);
        if (visible > size) { size = visible; best = { left:left, top:top, right:right, bottom:bottom, name:node.dataset.tvCourt }; }
      });
      if (!best) return false;
      Object.assign(overlay.style, { inset:'auto', left:best.left + 'px', top:best.top + 'px',
        width:(best.right-best.left) + 'px', height:(best.bottom-best.top) + 'px' });
      overlay.dataset.court = best.name; key = id;
      return true;
    }
    function onScroll(event) {
      if (event && event.type === 'scroll' && section && event.target !== doc &&
          event.target !== section && !(event.target.contains && event.target.contains(section))) return;
      if (frame === null) frame = tv.requestAnimationFrame(function () { frame = null; reconcile(); });
    }
    tv.__tvCourtGridChanged = rebuild;
    doc.addEventListener('scroll', onScroll, true);
    tv.addEventListener('resize', onScroll);
    rebuild();
    return {
      current:function () { return position(key, viewport()); },
      next:function () {
        var start = order.indexOf(key), area = viewport();
        for (var i = 1; i <= order.length; i++) {
          if (position(order[(start+i) % order.length], area)) return true;
        }
        return false;
      },
      dispose:function () {
        delete tv.__tvCourtGridChanged;
        doc.removeEventListener('scroll', onScroll, true); tv.removeEventListener('resize', onScroll);
        if (frame !== null) tv.cancelAnimationFrame(frame);
        overlay.removeAttribute('style'); delete overlay.dataset.court;
      }
    };
  }
  function rotationForWindow(tv) {
    var overlay = tv.document.getElementById('tv-sponsor');
    var signature = '', config = null, active = -1, timer = null, deadline = 0, waiting = false;
    var assets = new Map(), failed = new Set(), entries = [], anchor = null;
    function release(item, url) {
      tv.clearTimeout(item.timeout);
      item.image.onload = item.image.onerror = null;
      item.image.removeAttribute('src');
      assets.delete(url);
    }
    function reset() {
      if (anchor) { anchor.dispose(); anchor = null; }
      entries = [];
      if (timer !== null) tv.clearTimeout(timer);
      timer = null; waiting = false; active = -1; deadline = 0;
      assets.forEach(release);
      failed.clear();
      if (overlay && config) { overlay.hidden = true; overlay.replaceChildren(); delete overlay.dataset.slide; }
    }
    function draw() {
      if (active < 0) { overlay.hidden = true; overlay.replaceChildren(); delete overlay.dataset.slide; delete overlay.dataset.court; return; }
      var slide = entries[active];
      var images = Array.from(new Set(slide.assets)).filter(function (url) { return assets.has(url) && assets.get(url).state === 'ready'; })
        .map(function (url) { return assets.get(url).image; });
      overlay.style.gridTemplateColumns = 'repeat(' + Math.ceil(Math.sqrt(images.length)) + ',minmax(0,1fr))';
      overlay.replaceChildren.apply(overlay, images); overlay.dataset.slide = slide.id;
      overlay.setAttribute('aria-label', slide.name || 'Patrocinadores'); overlay.hidden = false;
    }
    function load(url) {
      if (assets.has(url)) return assets.get(url);
      var image = new tv.Image();
      var item = { image:image, state:'loading' };
      assets.set(url, item);
      function finish(state) {
        if (assets.get(url) !== item || item.state !== 'loading') return;
        if (state === 'failed') { failed.add(url); release(item, url); }
        else {
          tv.clearTimeout(item.timeout);
          item.state = state; image.onload = image.onerror = null;
        }
        if (active >= 0 && entries[active].assets.includes(url)) draw();
        if (waiting) advance();
        else warm();
      }
      image.alt = ''; image.onload = function () { finish('ready'); }; image.onerror = function () { finish('failed'); };
      item.timeout = tv.setTimeout(function () { finish('failed'); }, 12000);
      image.src = url;
      return item;
    }
    // Encontra a próxima tela com arte útil. Uma tela ainda baixando aguarda no placar.
    var lastSponsor = -1;
    function candidate() {
      var slides = entries, index = -1;
      for (var offset = 1; offset <= slides.length; offset++) {
        var next = (lastSponsor + offset) % slides.length;
        if (slides[next].assets.some(function (url) { return !failed.has(url); })) { index = next; break; }
      }
      var upcoming = index < 0 ? [] : slides[index].assets.filter(function (url) { return !failed.has(url); });
      var keep = new Set(upcoming.concat(active < 0 ? [] : slides[active].assets));
      assets.forEach(function (item, url) { if (!keep.has(url)) release(item, url); });
      if (index < 0) return null;
      var states = upcoming.map(function (url) { return load(url).state; });
      return { index:index, ready:states.includes('ready') };
    }
    function warm() { if (config && config.enabled) candidate(); }
    function show(index) {
      active = index; waiting = false;
      if (index >= 0) lastSponsor = index;
      draw();
      var seconds = index < 0 ? config.mainDurationSeconds : entries[index].durationSeconds;
      deadline = tv.performance.now() + seconds * 1000;
      timer = tv.setTimeout(onDeadline, seconds * 1000);
      warm();
    }
    function onDeadline() {
      var remaining = deadline - tv.performance.now();
      if (remaining > 0) { timer = tv.setTimeout(onDeadline, remaining); return; }
      timer = null; advance();
    }
    function advance() {
      var next = candidate();
      if (!next) { active = -1; waiting = false; draw(); return; }
      if (active >= 0 && (config.mode === 'interleaved' || (!anchor && next.index <= active))) { show(-1); return; }
      if (!next.ready || (anchor && !anchor.next())) { active = -1; waiting = true; draw(); warm(); return; }
      show(next.index);
    }
    function reposition() {
      if (!anchor) return;
      if (active < 0) { if (waiting) advance(); return; }
      if (anchor.current()) return;
      if (timer !== null) tv.clearTimeout(timer);
      timer = null; active = -1; draw();
      if (config.mode === 'interleaved') show(-1);
      else advance();
    }
    return {
      update:function (t) {
        if (!overlay) return;
        var value = t && t.tvRotation;
        var key = value && value.enabled ? JSON.stringify([value, t.tvActiveScreen]) : '';
        if (signature === key) return;
        signature = key; reset(); lastSponsor = -1; config = null;
        if (!key) return;
        try { config = window.ScoreplaceTvLayout.normalizeRotation(value, t.id, value); }
        catch (error) {
          if (typeof window.showToast === 'function') window.showToast('Atualize o aplicativo para exibir os patrocinadores deste torneio.');
          return;
        }
        if (config.placement === 'group') { config = null; return; }
        entries = config.slides;
        if (config.placement === 'court') {
          entries = config.slides.flatMap(function (slide) {
            return slide.assets.map(function (url) { return { id:slide.id, name:slide.name, durationSeconds:slide.durationSeconds, assets:[url] }; });
          });
          anchor = sponsorCourtAnchor(tv, overlay, reposition);
        }
        if (entries.some(function (slide) { return slide.assets.length; })) show(-1);
      },
      stop:reset
    };
  }
  function stop() {
    if (popupCourtResizeObserver) popupCourtResizeObserver.disconnect();
    popupCourtResizeObserver = null;
    popupCourtObservedSize = '';
    window._tvLiveControlFullscreenWatch = false;
    window._tvLiveControlFullscreenWarned = false;
    if (rotationPlayer) rotationPlayer.stop();
    rotationPlayer = null;
    if (screenPickerCleanup) screenPickerCleanup();
    screenPickerCleanup = null;
    dismissScreenPicker();
    if (liveMatchesUnsubscribe) liveMatchesUnsubscribe();
    liveMatchesUnsubscribe = null; liveMatches = new Map(); liveMatchTournamentId = '';
    if (liveScoresUnsubscribe) liveScoresUnsubscribe();
    liveScoresUnsubscribe = null; liveScores = new Map(); liveScoreTournamentId = '';
    if (liveDensityUnsubscribe) liveDensityUnsubscribe();
    liveDensityUnsubscribe = null; liveDensity = null; window._tvLiveContentDensity = null;
    if (wakeSentinel && typeof wakeSentinel.release === 'function') wakeSentinel.release().catch(function () {});
    wakeSentinel = null;
    if (tick) clearInterval(tick);
    tick = null; popup = null; pickerPending = false; popupTournamentId = ''; popupGeneration = 0;
    lastHeartbeatAt = 0; lastHeartbeatVisible = false;
    lastMarkup = ''; lastCompleteTournament = null; lastTournamentLogo = null; selectedMonitor = null; window._tvLiveRefresh = null; syncButton();
  }
  function dismissScreenPicker() {
    if (!popup || popup.closed) return;
    try {
      var doc = popup.document;
      var picker = doc.getElementById('tv-monitor-picker');
      if (picker) picker.remove();
      var style = doc.getElementById('tv-picker-style');
      if (style) style.remove();
    } catch (error) {}
  }
  function tvWindowOnScreen(tv, screen) {
    if (!screen) return true;
    var x = Number(tv.screenX), y = Number(tv.screenY);
    return Number.isFinite(x) && Number.isFinite(y) &&
      x >= screen.left && x < screen.left + screen.width &&
      y >= screen.top && y < screen.top + screen.height;
  }
  function tvWindowFullscreen(tv, screen) {
    return !!(tv && !tv.closed && screen && tvWindowOnScreen(tv, screen) &&
      (tv.document.fullscreenElement || Number(tv.outerWidth) >= Number(screen.width) - 24 &&
        Number(tv.outerHeight) >= Number(screen.height) - 24 &&
        Number(tv.innerWidth) >= Number(screen.width) - 24 &&
        Number(tv.innerHeight) >= Number(screen.height) - 24));
  }
  function returnFocusToControl() {
    // The TV opens in its own window. Chromium activates that new window when it
    // enters fullscreen, which can leave the operator looking at the TV instead
    // of the controls on the original display. Keep the TV rendering on its
    // selected screen, then put keyboard/mouse focus back on the control window.
    try { window.focus(); } catch (error) {}
  }
  function closePendingPicker() {
    var pending = popup;
    if (pending && !pending.closed) { try { pending.close(); } catch (error) {} }
    stop();
  }
  function showMonitorPicker(tournament) {
    var controlWasFullscreen = !!document.fullscreenElement;
    var nonce = window.crypto && typeof window.crypto.randomUUID === 'function' ?
      window.crypto.randomUUID() : String(Date.now()) + '-' + Math.random();
    var url = window.location.origin + '/tv-live.html?v=' +
      encodeURIComponent(window.SCOREPLACE_VERSION || '') + '#' + nonce;
    var tv = null;
    // Abrir diretamente a página própria no clique de NO AR. A escolha posterior
    // acontece dentro desta janela e fornece a ativação para requestFullscreen.
    try { tv = window.open(url, '_blank', 'popup,width=600,height=500,resizable=yes,scrollbars=no'); }
    catch (error) {}
    if (!tv) {
      if (typeof window.showToast === 'function') window.showToast('O Chrome bloqueou a janela da TV.');
      return;
    }
    if (popup && popup !== tv && !popup.closed) { try { popup.close(); } catch (error) {} }
    stop();
    popup = tv;
    pickerPending = true;
    var readyTimer = null, pendingInterval = null, selectedScreen = null;
    function cleanup() {
      clearTimeout(readyTimer);
      clearInterval(pendingInterval);
      window.removeEventListener('message', onMessage);
    }
    screenPickerCleanup = cleanup;
    function fail(message) {
      if (tv && !tv.closed) { try { tv.close(); } catch (error) {} }
      stop();
      if (typeof window.showNotification === 'function')
        window.showNotification('TV não aberta', message, 'warning');
      else if (typeof window.showToast === 'function') window.showToast(message);
    }
    function keepWindowedTv(message) {
      if (!tv || tv.closed) { fail(message); return; }
      var verifiedScreen = tvWindowOnScreen(tv, selectedScreen) ? selectedScreen : null;
      window._tvLiveControlFullscreenWatch = controlWasFullscreen;
      window._tvLiveControlFullscreenWarned = false;
      cleanup();
      startTv(tournament, verifiedScreen, true);
      if (popup === tv && typeof window.showNotification === 'function')
        window.showNotification('TV aberta sem tela cheia', message + ' A transmissão continua aberta.', 'warning');
      if (typeof window._syncTournamentControlFullscreen === 'function') window._syncTournamentControlFullscreen();
      returnFocusToControl();
    }
    function verify(attempt) {
      if (popup !== tv || tv.closed) return;
      if (tvWindowFullscreen(tv, selectedScreen)) {
        window._tvLiveControlFullscreenWatch = controlWasFullscreen;
        window._tvLiveControlFullscreenWarned = false;
        cleanup();
        startTv(tournament, selectedScreen);
        if (typeof window._syncTournamentControlFullscreen === 'function') window._syncTournamentControlFullscreen();
        returnFocusToControl();
      } else if (attempt < 12) setTimeout(function () { verify(attempt + 1); }, 150);
      else keepWindowedTv('O Chrome não confirmou a tela cheia na tela escolhida.');
    }
    function validScreen(screen) {
      return screen && ['left', 'top', 'width', 'height'].every(function (key) {
        return Number.isFinite(screen[key]);
      }) && screen.width > 0 && screen.height > 0;
    }
    function onMessage(event) {
      if (event.source !== tv || event.origin !== window.location.origin || !event.data ||
          event.data.nonce !== nonce || popup !== tv || tv.closed) return;
      if (event.data.type === 'scoreplace-tv-ready') {
        clearTimeout(readyTimer);
        if (event.data.capability !== 'picker-v1' || tv.location.pathname !== '/tv-live.html' ||
            tv.opener !== window || !tv.document.getElementById('tv-monitor-picker')) {
          fail('A página da TV está desatualizada. Recarregue o controle e tente novamente.');
          return;
        }
        tv.postMessage({ type:'scoreplace-tv-config', nonce:nonce,
          control:{ x:Number(window.screenX) + Number(window.outerWidth) / 2,
            y:Number(window.screenY) + Number(window.outerHeight) / 2 },
          controlFullscreen:controlWasFullscreen }, window.location.origin);
        return;
      }
      if (event.data.type !== 'scoreplace-tv-selection') return;
      if (event.data.status === 'cancel') { closePendingPicker(); return; }
      if (!validScreen(event.data.screen)) { fail('O Chrome não informou uma tela válida para a TV.'); return; }
      selectedScreen = event.data.screen;
      if (event.data.status === 'fullscreen') verify(0);
      else if (event.data.status === 'windowed')
        keepWindowedTv(event.data.reason || 'O Chrome bloqueou a tela cheia automática.');
    }
    window.addEventListener('message', onMessage);
    readyTimer = setTimeout(function () { if (popup === tv) fail('A página da TV não carregou.'); }, 8000);
    pendingInterval = setInterval(function () {
      if (pickerPending && popup === tv && tv.closed) stop();
    }, 500);
    syncButton();
  }
  window._tvLiveToggle = function () {
    if (popup && popup.closed) stop();
    if (pickerPending) { closePendingPicker(); return; }
    if (isActive()) { try { popup.close(); } catch (error) {} stop(); return; }
    var tournament = window._currentBracketTournament;
    if (tournament) showMonitorPicker(tournament);
  };
  function startTv(tournament, screen, allowWindowed) {
    var id = String(tournament.id || '');
    var tv = popup;
    if (!pickerPending || !tv || tv.closed) { closePendingPicker(); return; }
    selectedMonitor = screen || null;
    dismissScreenPicker();
    if (rotationPlayer) rotationPlayer.stop();
    rotationPlayer = null;
    var generation = Math.max(Date.now(), Number(highestGenerationById[id] || 0) + 1);
    lastHeartbeatAt = 0; lastHeartbeatVisible = false;
    syncButton();
    try {
      var doc = tv.document;
      if ((!allowWindowed && !tvWindowFullscreen(tv, screen)) ||
          (allowWindowed && !tvWindowOnScreen(tv, screen)) || tv.location.pathname !== '/tv-live.html' ||
          !doc.getElementById('tv-root')) throw new Error('A janela da TV não está pronta em tela cheia.');
      doc.title = 'TV · ' + tournament.name;
      doc.getElementById('tv-root').innerHTML = '<div class="tv-loading"><strong>' + esc(tournament.name || 'Scoreplace') + '</strong><span>Carregando jogos do servidor…</span></div>';
      doc.getElementById('tv-connection').hidden = false;
      doc.head.insertAdjacentHTML('beforeend', styles + '<style>#tv-sponsor{position:fixed;inset:0;z-index:10;background:#080c14;display:grid;grid-auto-rows:minmax(0,1fr);pointer-events:none}#tv-sponsor[hidden]{display:none}#tv-sponsor img{width:100%;height:100%;min-width:0;min-height:0;object-fit:contain}.tv-loading{min-height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:1rem;background:#080c14;color:#fff;font:clamp(24px,3vw,56px) Arial;text-align:center}.tv-loading span{font-size:.45em;color:#dbeafe}#tv-connection{position:fixed;right:1vw;bottom:1vw;z-index:20;padding:.4em .7em;border-radius:.5em;background:#7f1d1d;color:#fff;font-weight:800}#tv-connection[hidden]{display:none}</style>');
      var timingScript = doc.createElement('script');
      timingScript.src = window.location.origin + '/js/domain/match-timing.js?v=' + encodeURIComponent(window.SCOREPLACE_VERSION || '');
      doc.head.appendChild(timingScript);
      var childSource = childScript(tournament.id, generation);
      var childElement = doc.createElement('script');
      childElement.textContent = childSource.slice('<script>'.length, -'</script>'.length);
      doc.body.appendChild(childElement);
      pickerPending = false;
      popupTournamentId = id;
      popupGeneration = generation;
      highestGenerationById[id] = generation;
      tv.name = 'scoreplace-live-tv-' + id;
      if (tv.ResizeObserver) {
        if (popupCourtResizeObserver) popupCourtResizeObserver.disconnect();
        popupCourtObservedSize = '';
        popupCourtResizeObserver = new tv.ResizeObserver(function () {
          var root = doc.getElementById('tv-root');
          if (tv.closed || !root || !root.clientHeight) return;
          var size = root.clientWidth + 'x' + root.clientHeight;
          if (size === popupCourtObservedSize) return;
          popupCourtObservedSize = size;
          fitSingleCourtNames(doc);
        });
        popupCourtResizeObserver.observe(doc.getElementById('tv-root'));
      }
      rotationPlayer = rotationForWindow(tv);
    } catch (e) {
      try { tv.close(); } catch (closeError) {}
      stop();
      if (typeof window.showToast === 'function') window.showToast('Não foi possível abrir a janela da TV.');
      return;
    }
    function keepTvAwake() {
      try {
        if (!popup || popup.closed || popup.document.visibilityState !== 'visible' || wakeSentinel || wakePending) return;
        if (!popup.navigator.wakeLock || typeof popup.navigator.wakeLock.request !== 'function') return;
      } catch (e) { syncButton(); return; }
      wakePending = true;
      popup.navigator.wakeLock.request('screen').then(function (sentinel) {
        wakeSentinel = sentinel;
        sentinel.addEventListener('release', function () {
          if (wakeSentinel === sentinel) wakeSentinel = null;
          setTimeout(keepTvAwake, 5000);
        });
      }).catch(function () { wakeSentinel = null; }).finally(function () { wakePending = false; });
    }
    try {
      popup.document.addEventListener('visibilitychange', keepTvAwake);
      popup.document.addEventListener('fullscreenchange', keepTvAwake);
    } catch (e) { stop(); return; }
    keepTvAwake();
    lastMarkup = '';
    lastTournamentLogo = null;
    lastCompleteTournament = completeTournament(tournament) ? tournament : null;
    var venueLogo = '';
    var matchDb = window.FirestoreDB && window.FirestoreDB.db;
    if (liveDensityUnsubscribe) liveDensityUnsubscribe();
    liveDensity = null; window._tvLiveContentDensity = null;
    if (!id.startsWith('sb_') && window.FirestoreDB && typeof window.FirestoreDB.watchTvContentDensity === 'function') {
      liveDensityUnsubscribe = window.FirestoreDB.watchTvContentDensity(id, function (value) {
        try { liveDensity = window.ScoreplaceTvContentDensity.normalize(value); }
        catch (error) { liveDensity = window.ScoreplaceTvContentDensity.defaults(); }
        window._tvLiveContentDensity = liveDensity;
        if (typeof window._tvLiveRefresh === 'function') window._tvLiveRefresh();
      }, function (error) {
        if (typeof window._warn === 'function') window._warn('[tv-live] densidade indisponível', error);
        liveDensity = window.ScoreplaceTvContentDensity.defaults();
        window._tvLiveContentDensity = liveDensity;
        if (typeof window._tvLiveRefresh === 'function') window._tvLiveRefresh();
      });
    }
    if (liveMatchesUnsubscribe) liveMatchesUnsubscribe();
    liveMatches = new Map(); liveMatchTournamentId = id;
    if (matchDb) {
      liveMatchesUnsubscribe = matchDb.collection(id.startsWith('sb_') ? 'sandboxes' : 'tournaments')
        .doc(id).collection('matches').onSnapshot(function (snapshot) {
          snapshot.docChanges().forEach(function (change) {
            var matchId = String(change.doc.id);
            if (change.type === 'removed') liveMatches.delete(matchId);
            else {
              var match = (change.doc.data() || {}).jogo;
              if (match && String(match.id) === matchId) liveMatches.set(matchId, match);
            }
          });
          if (typeof window._tvLiveRefresh === 'function') window._tvLiveRefresh();
        }, function (error) {
          if (typeof window._warn === 'function') window._warn('[tv-live] jogos ao vivo indisponíveis', error);
          window._tvLiveEnsureFresh(id);
        });
    }
    if (liveScoresUnsubscribe) liveScoresUnsubscribe();
    liveScores = new Map(); liveScoreTournamentId = id;
    if (typeof window._liveNowSubscribe === 'function') {
      liveScoresUnsubscribe = window._liveNowSubscribe(function (scores) {
        if (liveScoreTournamentId !== id) return;
        liveScores = new Map((scores || []).filter(function (entry) {
          return entry && entry.kind === 'tournament' && String(entry.tournamentId) === id && entry.matchId;
        }).map(function (entry) { return [String(entry.matchId), entry]; }));
        if (typeof window._tvLiveRefresh === 'function') window._tvLiveRefresh();
      }, { tournamentId:id });
    }
    window._tvLiveEnsureFresh(tournament.id);
    function refresh() {
      if (!popup || popup.closed) { stop(); return; }
      try {
        var current = typeof window._findTournamentById === 'function' ? window._findTournamentById(tournament.id) : null;
        var tickNow = Date.now();
        if (completeTournament(current)) lastCompleteTournament = current;
        else window._tvLiveEnsureFresh(tournament.id);
        var sourceLogo = lastCompleteTournament && typeof window._tourLogoSrc === 'function'
          ? window._tourLogoSrc(lastCompleteTournament) : '';
        if (sourceLogo) lastTournamentLogo = { tournamentId:id, url:sourceLogo };
        var logoSrc = sourceLogo || (lastTournamentLogo && lastTournamentLogo.tournamentId === id ? lastTournamentLogo.url : '');
        var hasTournamentLogo = !!logoSrc;
        var displayTournament = lastCompleteTournament && !sourceLogo && logoSrc
          ? Object.assign({}, lastCompleteTournament, {logoUrl:logoSrc}) : lastCompleteTournament;
        if (displayTournament && venueLogo && !hasTournamentLogo)
          displayTournament = Object.assign({}, displayTournament, {logoUrl:venueLogo});
        var snapshot = window._tvLiveBuildSnapshot(displayTournament, tickNow, {moveerOnAir:true,contentDensity:liveDensity});
        if (!snapshot) { syncButton(); return; }
        var markup = bodyHtml(snapshot);
        var root = popup.document.getElementById('tv-root');
        if (!root) { syncButton(); return; }
        var styleVersion = String(window.SCOREPLACE_VERSION || '');
        var restyled = false;
        if (popup.__tvStyleVersion !== styleVersion) {
          var styleNode = popup.document.head && popup.document.head.querySelector('style');
          var start = styles.indexOf('>') + 1, end = styles.lastIndexOf('</style>');
          if (styleNode && start > 0 && end > start) {
            styleNode.textContent = styles.slice(start, end);
            popup.__tvStyleVersion = styleVersion;
            restyled = true;
          }
        }
        if (markup !== lastMarkup) {
          if (typeof popup.__tvReplaceMarkup === 'function') popup.__tvReplaceMarkup(markup);
          else { root.innerHTML = markup; if (popup.__tvCourtGridChanged) popup.__tvCourtGridChanged(); }
          fitSeriesNames(popup.document); fitSingleCourtNames(popup.document);
          lastMarkup = markup; popup.__tvLastMarkup = markup;
        } else if (restyled) { fitSeriesNames(popup.document); fitSingleCourtNames(popup.document); }
        if (rotationPlayer) rotationPlayer.update(lastCompleteTournament);
        popup.__tvTiming = snapshot.timing;
        popup.__tvLastSync = tickNow;
        popup.__tvParentBeat = tickNow;
        var warning = popup.document.getElementById('tv-connection');
        if (warning) warning.hidden = true;
        popup.document.querySelectorAll('[data-tv-start]').forEach(function (node) {
          var start = Number(node.getAttribute('data-tv-start'));
          var event = clock.phaseAt(start, snapshot.timing, tickNow);
          var phase = event.phase;
          node.className = 'tv-phase-' + phase;
          node.title = clock.title(phase);
          node.textContent = tvClockText(event, tickNow, node.hasAttribute('data-tv-court-clock'));
        });
        var now = popup.document.getElementById('tv-now');
        if (now) now.textContent = new Date().toLocaleTimeString('pt-BR');
        syncButton();
      } catch (e) {
        // Um erro de leitura/render não deve reabrir o documento da TV, o que
        // expulsaria o navegador do fullscreen. A próxima atualização tenta de novo.
        if (e && (e.name === 'SecurityError' || /SecurityError|cross-origin|permission denied/i.test(String(e.message || '')))) { stop(); return; }
        if (typeof window._warn === 'function') window._warn('[tv-live] atualização falhou', e);
      }
    }
    window._tvLiveRefresh = refresh;
    refresh();
    function loadVenueLogo(attemptsLeft) {
      if (popupTournamentId !== id || venueLogo || !tournament.venuePlaceId ||
          typeof window._venueLogoByPlaceId !== 'function') return;
      var currentVenue = typeof window._findTournamentById === 'function'
        ? window._findTournamentById(id) : tournament;
      // A TV pode abrir com o torneio completo recebido pelo chamador antes de
      // o AppStore disponibilizar o mesmo torneio para _findTournamentById.
      // Nesse caso, não descarte a busca do brasão: use o snapshot de abertura.
      if (!currentVenue) currentVenue = tournament;
      var currentPlaceId = String(currentVenue.venuePlaceId || '');
      var requestedPlaceId = String(tournament.venuePlaceId || '');
      // Só interrompe se um torneio já encontrado mudou explicitamente de local.
      if (currentPlaceId && currentPlaceId !== requestedPlaceId) return;
      if (typeof window._tourLogoSrc === 'function' && window._tourLogoSrc(currentVenue)) return;
      Promise.resolve(window._venueLogoByPlaceId(requestedPlaceId)).then(function (info) {
        if (popupTournamentId !== id) return;
        if (info && info.logoData) { venueLogo = info.logoData; refresh(); return; }
        // A TV pode abrir antes de VenueDB inicializar; o primeiro null não é cacheado.
        if (attemptsLeft > 0) setTimeout(function () { loadVenueLogo(attemptsLeft - 1); }, 800);
      }).catch(function () {
        if (attemptsLeft > 0) setTimeout(function () { loadVenueLogo(attemptsLeft - 1); }, 800);
      });
    }
    loadVenueLogo(20);
    if (!popup) return;
    if (tick) clearInterval(tick);
    tick = setInterval(refresh, 1000);
  };
  setInterval(syncButton, 1000);
  window.addEventListener('focus', syncButton);
  window.addEventListener('visibilitychange', syncButton);
})();
