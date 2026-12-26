/* Súmula operacional: PDF local, somente leitura. Não altera a grade nem inscrições. */
(function (root) {
  'use strict';

  function text(value) { return String(value == null ? '' : value).trim(); }
  function documentStamp(value) {
    var date = value instanceof Date ? value : new Date(value == null ? Date.now() : value);
    if (!Number.isFinite(date.getTime())) throw new Error('Data de geração inválida.');
    var parts = new Intl.DateTimeFormat('pt-BR', {
      timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', year:'numeric',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
    }).formatToParts(date);
    var fields = {};
    parts.forEach(function (part) { fields[part.type] = part.value; });
    return 'Gerado em ' + fields.day + '/' + fields.month + '/' + fields.year +
      ' às ' + fields.hour + ':' + fields.minute + ':' + fields.second + ' (Brasília)';
  }
  root._documentGenerationStamp = documentStamp;
  function categoryKey(value) {
    return text(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
  }
  function categoryCompare(order) {
    var ranks=new Map();
    (Array.isArray(order)?order:[]).forEach(function(label) {
      var key=categoryKey(label);if(key && !ranks.has(key)) ranks.set(key,ranks.size);
    });
    return function(a,b) {
      var ak=categoryKey(a),bk=categoryKey(b),ar=ranks.has(ak)?ranks.get(ak):Infinity,br=ranks.has(bk)?ranks.get(bk):Infinity;
      return ar<br?-1:ar>br?1:text(a).localeCompare(text(b),'pt-BR',{sensitivity:'base'});
    };
  }
  function timestamp(value) {
    if (value && typeof value.toMillis === 'function') return Number(value.toMillis());
    if (value && typeof value.seconds === 'number') return value.seconds * 1000 + Math.floor(Number(value.nanoseconds || 0) / 1000000);
    var ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : NaN;
  }
  function localDay(value) {
    var d = new Date(timestamp(value));
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function localTime(value) {
    var d = new Date(timestamp(value));
    return isNaN(d.getTime()) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function dayLabel(day) {
    var parts = day.split('-');
    return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : day;
  }
  function displaySide(t, m, slot) {
    var raw = text(m[slot]);
    var uids = m[slot === 'p1' ? 'team1Uids' : 'team2Uids'] || m[slot + 'Uid'] || '';
    var live = typeof root._resolveSideLive === 'function' ? root._resolveSideLive(t, raw, uids) : raw;
    return text(live) || 'A definir';
  }
  function teamName(t, m, slot) {
    if (typeof root._competitionTeamNameForMatch === 'function') return text(root._competitionTeamNameForMatch(t, m, slot));
    var obj = m[slot === 'p1' ? 'team1Obj' : 'team2Obj'] || {};
    var id = text(m[slot + 'CompetitionTeamId'] || obj.competitionTeamId);
    if (!id) return '';
    var team = (t.competitionTeams || []).find(function (item, i) { return text(item.id || item.teamId || 'team-' + (i + 1)) === id; });
    return team ? text(team.name || team.displayName) : '';
  }
  function members(name) {
    return text(name).split(/\s+\/\s+/).map(text).filter(function (part) {
      return part && !/^(?:A definir|TBD|BYE)$/i.test(part);
    });
  }
  function matchNumber(m) {
    var n = Number(m.scheduledGameNumber || m.number || m.matchNumber || m._gameNum);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function displayNumber(m, plannedNumber) {
    return Number(m.officialGameNumber) || Number(m.scheduledGameNumber) || plannedNumber || matchNumber(m);
  }
  function originGroupForSide(t, m, slot) {
    if (m && m[slot + 'GroupSource']) return 'Vencedor do Grupo ' + text(m[slot + 'GroupSource']);
    var side = slot === 'p1' ? 'team1Obj' : 'team2Obj';
    var team = m[side] || {};
    var raw = Array.isArray(team.participants) && team.participants.length
      ? team.participants : members(displaySide(t, m, slot));
    function personName(person) {
      return text(typeof person === 'string' ? person : person &&
        (person.displayName || person.name || person.fullName)).normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }
    var names = raw.map(personName).filter(Boolean);
    if (names.length !== 2) return '';
    var category = text(m.category || m.categoryName);
    var groups = (Array.isArray(t.groups) ? t.groups : []).filter(function (group) {
      if (category && text(group && (group.category || group.categoryName)) !== category) return false;
      var roster = group && (group.players || group.participants || group.standings) || [];
      var known = roster.map(personName);
      return names.every(function (name) { return known.indexOf(name) >= 0; });
    });
    return groups.length === 1 ? text(groups[0].name || groups[0].label) : '';
  }
  function scoringFor(t) {
    var defaults = typeof root._sportScoringDefaultsMap === 'function'
      ? root._sportScoringDefaultsMap() : {};
    var scoring = t.scoring || (t.phases && t.phases[0] && t.phases[0].scoring)
      || defaults[t.sport] || defaults._default || {};
    var setsToWin = Math.max(1, Math.min(3, parseInt(scoring.setsToWin, 10) || 1));
    return {
      slots: Math.min(5, 2 * setsToWin - 1),
      gamesPerSet: Math.max(1, parseInt(scoring.gamesPerSet, 10) || 6),
      type: text(scoring.type),
      ...(scoring.customRulesVersion===1?{customRulesVersion:1,fixedSet:!!scoring.fixedSet,fixedSetGames:Number(scoring.fixedSetGames||scoring.gamesPerSet)||6,setTwoPointAdvantage:scoring.setTwoPointAdvantage!==false,tiebreakEnabled:scoring.tiebreakEnabled!==false,tiebreakAt:text(scoring.tiebreakAt),superTiebreak:!!scoring.superTiebreak,superTiebreakPoints:Number(scoring.superTiebreakPoints)||10}: {})
    };
  }
  // A court hint is schedule data, never an account-link requirement.
  function nextCourtHints(t, real, originals) {
    var rows=t.scheduleWindow?.interleavedPlan?.groupAssignments || [];
    var roster=new Map();
    var identitySlots=root._identitySlotsForEntry || root.ScoreplaceParticipantIdentity?.participantSlots;
    if(typeof identitySlots==='function')
      ['participants','standby','waitlist'].forEach(function(pool) { (t[pool] || []).forEach(function(entry) {
        identitySlots(entry).forEach(function(slot) {
          var key=slot.uid?'uid:'+slot.uid:slot.manualParticipantId?'manual:'+slot.manualParticipantId:'';
          if(!key || !slot.name)return;
          if(!roster.has(slot.name))roster.set(slot.name,new Set());
          roster.get(slot.name).add(key);
        });
      }); });
    function keys(m,n) {
      return members(m['p'+n]).map(function(name,i) {
        var source=originals.get(m.id) || {}, slot=(source['team'+n+'SlotIds'] || [])[i];
        if(typeof slot==='string' && /^(manual|uid):.+/.test(slot))return slot;
        var uid=(source['team'+n+'Uids'] || [])[i] || (i===0?source['p'+n+'Uid']:'');
        if(uid)return 'uid:'+uid;
        var candidates=roster.get(name);return candidates?.size===1?Array.from(candidates)[0]:'';
      });
    }
    function assignment(m) {
      if (root.ScoreplaceGroupAlternation?.categoryEnabled(t,m.category,m.phaseIndex)) return null;
      var source=originals.get(m.id) || {};
      var eligible=rows.filter(function(row) {
        var phase=t.phases?.[row.phaseIndex],rule=(phase?.classification?.rotationCategoryRules || []).find(r=>r.category===row.category);
        return Number(row.phaseIndex)===m.phaseIndex && row.category===m.category &&
          (source.groupIdx!=null?Number(source.groupIdx)+1===row.groupNumber:m.groupLabel===row.label) &&
          phase?.kind==='classification' && phase.classification?.partnerRotation==='groups' &&
          (rule?.groupFormation?.mode==='size' && Number(rule.groupFormation.value)===8 || root.ScoreplaceGroupAlternation?.phaseEight(t,row)) &&
          row.courts?.length===2 && row.courts.every(c=>Number.isInteger(c)&&c>0) && row.courts[0]!==row.courts[1] && !m.elimination;
      });
      return eligible.length===1?eligible[0]:null;
    }
    function courtNumber(name) {
      var match=/^(?:Quadra\s*|Q)?(\d+)$/i.exec(name);
      if(match)return Number(match[1]);
      var courts=t.courtNames || [];
      return courts.indexOf(name)===courts.lastIndexOf(name)?courts.indexOf(name)+1:0;
    }
    var entries=real.map(function(m) {return {m:m,row:assignment(m),keys:[keys(m,1),keys(m,2)]};});
    entries.forEach(function(entry) {
      var m=entry.m,row=entry.row,current=courtNumber(m.court);
      if(!row || !current || !row.courts.includes(current) || !Number.isInteger(Number(m.round)) || Number(m.round)<1)return;
      [1,2].forEach(function(n) {
        m['nextCourts'+n]=entry.keys[n-1].map(function(key) {
          if(!key)return '';
          var next=entries.filter(e=>e.row===row && Number(e.m.round)===Number(m.round)+1 && e.keys.flat().includes(key));
          if(next.length!==1 || next[0].keys.flat().filter(k=>k===key).length!==1)return '';
          var destination=courtNumber(next[0].m.court);
          return destination && row.courts.includes(destination) && destination!==current?'Q'+destination:'';
        });
      });
    });
  }
  function collect(t, allMatches) {
    var configuredCategories = Array.isArray(t.categoryDefinitions) && t.categoryDefinitions.length
      ? t.categoryDefinitions.filter(function (def) { return def && def.enabled !== false; }).map(function (def) { return text(def.label); })
      : (Array.isArray(t.combinedCategories) ? t.combinedCategories.map(text) : []);
    var seenCategories=new Set();
    configuredCategories=configuredCategories.filter(function(label) {var key=categoryKey(label);if(!key || seenCategories.has(key))return false;seenCategories.add(key);return true;});
    var compareCategories=categoryCompare(configuredCategories);
    var fast8=!!(root.ScoreplaceGroupAlternation && root.ScoreplaceGroupAlternation.enabled(t));
    var alternateOrder=new Map(fast8 && root.ScoreplaceGroupAlternation ? root.ScoreplaceGroupAlternation.sequence(t,allMatches).map((entry,i)=>[text(entry.match.id),i]) : []);
    var seen = new Set();
    var plannedCourts = {}, plannedNumbers = {};
    if (typeof root._operationalSchedulePlan === 'function') {
      var plan = root._operationalSchedulePlan(t);
      (plan && plan.items || []).forEach(function (item) {
        plannedCourts[text(item.matchId)] = text(item.court);
        plannedNumbers[text(item.matchId)] = Number(item.scheduledGameNumber) || null;
      });
    }
    var real = (allMatches || []).filter(function (m) {
      if (!m || m.isBye || m.isSitOut || m.p1 === 'BYE' || m.p2 === 'BYE') return false;
      var dated = !!(m.scheduledAt && localDay(m.scheduledAt));
      var key = text(m.id) || (dated
        ? [m.scheduledAt, m.court, m.p1, m.p2].join('|')
        : [m.scheduledAt, m.court, m.p1, m.p2, m.phaseIndex || 0, m.category || m.categoryName || '', m.round || ''].join('|'));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(function (m) {
      var dated = !!(m.scheduledAt && localDay(m.scheduledAt));
      return {
        id: text(m.id), day: dated ? localDay(m.scheduledAt) : '', time: dated ? localTime(m.scheduledAt) : '',
        at: dated ? timestamp(m.scheduledAt) : NaN, phaseIndex:Number(m.phaseIndex) || 0,
        court: text(m.scheduledCourt) || text(m.court) || plannedCourts[text(m.id)] || '',
        number:Number(m.scheduledGameNumber) || plannedNumbers[text(m.id)] || matchNumber(m),
        displayNumber:displayNumber(m, plannedNumbers[text(m.id)]),
        category: text(m.category || m.categoryName),
        groupLabel:text(m.officialGroupLabel || (m.isMonarch && m.monarchGroup != null &&
          t.officialGroupNamesByCategory?.[m.category]?.[Number(m.monarchGroup)]) ||
          (function () {
            var index = Number(m.monarchGroup), phase = (t.phases || [])[Number(m.phaseIndex || 0)];
            if (m.isMonarch !== true || m.monarchGroup == null || !Number.isInteger(index) || index < 0 ||
                !phase || !phase.classification || phase.classification.structure !== 'groups' ||
                phase.classification.partnerRotation !== 'groups' ||
                t.superEight || (phase && phase.superEight) || m.superEightGroup) return '';
            var saved = String(m.groupName || '').replace(/^R\d+\s+/i, '').trim();
            return /^Grupo [1-9][0-9]*$/i.test(saved) ? saved : 'Grupo ' + (index + 1);
          })() || m.scheduledGroupLabel ||
          (t.scheduleWindow?.interleavedPlan?.groupAssignments?.length && m.groupName) || ''),
        round: m.round == null ? '' : String(m.round), bracket:text(m.bracket || 'main'),
        elimination: typeof root._isEliminationPhase === 'function' && root._isEliminationPhase(t, Number(m.phaseIndex) || 0),
        isThirdPlace:!!m.isThirdPlace, nextMatchId:text(m.nextMatchId), nextSlot:text(m.nextSlot),
        loserNextMatchId:text(m.loserNextMatchId), loserNextSlot:text(m.loserNextSlot),
        p1: displaySide(t, m, 'p1'), p2: displaySide(t, m, 'p2'),
        source1:originGroupForSide(t, m, 'p1'), source2:originGroupForSide(t, m, 'p2'),
        team1: teamName(t, m, 'p1'), team2: teamName(t, m, 'p2'),
        uids1: m.team1Uids || (m.p1Uid ? [m.p1Uid] : []), uids2: m.team2Uids || (m.p2Uid ? [m.p2Uid] : [])
      };
    });
    nextCourtHints(t,real,new Map((allMatches || []).filter(Boolean).map(m=>[text(m.id),m])));
    var matches = real.filter(function (m) { return !!m.day; }).sort(function (a, b) {
      if (fast8) return (alternateOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER)-(alternateOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER) || (a.number || 0)-(b.number || 0);
      return a.at - b.at || a.court.localeCompare(b.court, 'pt-BR', { numeric:true }) || (a.number || 0) - (b.number || 0) || a.id.localeCompare(b.id);
    });
    var undated = real.filter(function (m) { return !m.day; }).sort(function (a, b) {
      return a.phaseIndex - b.phaseIndex || compareCategories(a.category,b.category) ||
        Number(a.round || 0) - Number(b.round || 0) || (a.number || 0) - (b.number || 0);
    });
    var days = [];
    matches.forEach(function (m) { if (days.indexOf(m.day) < 0) days.push(m.day); });
    var future = null, pending = [];
    var next = (Number(t.currentPhaseIndex) || 0) + 1;
    if (Array.isArray(t.phases) && t.phases[next]) {
      if (typeof root._sumulaUpcomingBracket === 'function') future = root._sumulaUpcomingBracket(t, next);
      if (!future) pending.push('A estrutura da próxima fase ainda não está disponível.');
    }
    if (future && future.pending) pending.push(future.pending);
    if (future && future.categories) {
      var realNext = real.filter(function (m) { return m.phaseIndex === next; });
      if (future.categories.length > 1 && realNext.some(function (m) { return !m.category; })) {
        future.categories = [];
        pending.push('Jogos da próxima fase sem categoria: roteiro pendente.');
      } else future.categories = future.categories.filter(function (bucket) {
        var existing = realNext.filter(function (m) { return m.category === bucket.category; });
        if (!existing.length) return true;
        if (existing.length < bucket.matches.length) pending.push(bucket.category + ': ' +
          (bucket.matches.length - existing.length) + ' confronto(s) ainda não materializado(s).');
        return false;
      });
    }
    if (Array.isArray(t.phases) && t.phases.length > next + 1)
      pending.push('Fases posteriores à próxima serão definidas após os resultados.');
    var tiebreakGroups = [];
    if (typeof root._sorteioDaFaseEhReiRainha === 'function' &&
        root._sorteioDaFaseEhReiRainha(t, 0) &&
        t.fmt2 && t.fmt2.tieResolution === 'singles_then_draw' &&
        root._phasesEngine && typeof root._phasesEngine.prevPhaseGroups === 'function') {
      try { tiebreakGroups = (root._phasesEngine.prevPhaseGroups(t) || []).map(function (g, i) {
        var first = g && Array.isArray(g.matches) && g.matches[0];
        return { name:text(g && g.name) || 'Grupo ' + (i+1),
          category:text(g && (g.category || g.categoryName) || first && (first.category || first.categoryName)),
          court:text(first && (first.court || plannedCourts[text(first.id)])) };
      }); } catch (e) { tiebreakGroups = []; }
    }
    var groupStandings = Object.entries(t.officialGroupsByCategory || t.camisOfficialGroups || {}).flatMap(function (entry) {
      return (Array.isArray(entry[1]) ? entry[1] : []).map(function (group, index) {
        var names=Array.isArray(group)?group:group&&group.players;
        return { category:entry[0], name:'Grupo ' + (index + 1),
          athletes:Array.isArray(names) ? names.map(text).filter(Boolean) : [] };
      }).filter(function (group) { return group.athletes.length === 4; });
    });
    var renderedCategories = configuredCategories.length ? configuredCategories
      : real.map(function (m) { return m.category || 'Sem categoria'; });
    var showCategories = new Set(renderedCategories.filter(Boolean)).size > 1;
    return { tournament: text(t.name || t.title || 'Torneio'), superEight:t.superEight === true,
      fast8:fast8, showCategories:showCategories, categoryOrder:configuredCategories,
      matches: matches, undated: undated,
      days: days, future:future, pending:pending, tiebreakGroups:tiebreakGroups,
      groupStandings:groupStandings,
      tiePoints:Math.max(1, Math.min(99, Number(t.fmt2 && t.fmt2.tieSinglesPoints) || 5)),
      tieMargin:t.fmt2 && t.fmt2.tieSinglesMargin === 2 ? 2 : 1,
      scoring: scoringFor(t) };
  }
  function attendance(model, day) {
    var first = new Map();
    var present = new Set();
    model.matches.forEach(function (m) {
      [['p1', 'p2', 'team1', 'uids1'], ['p2', 'p1', 'team2', 'uids2']].forEach(function (side) {
        var people = members(m[side[0]]), partner = people.length === 2 ? people : [];
        var uids = Array.isArray(m[side[3]]) ? m[side[3]] : [];
        people.forEach(function (name, index) {
          var key = text(uids[index]) ? 'uid:' + text(uids[index]) : 'name:' + name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          if (!first.has(key)) first.set(key, {
            name:name, partner:partner.length === 2 ? partner[1 - index] : '',
            team:m[side[2]], opponents:m[side[1]], firstGame:m.number, firstDay:m.day
          });
          if (m.day === day) present.add(key);
        });
      });
    });
    return Array.from(present).map(function (key) { return first.get(key); })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'pt-BR', { sensitivity:'base' }) || a.partner.localeCompare(b.partner, 'pt-BR'); });
  }

  // PDF 1.4 vetorial mínimo. Helvetica/WinAnsi mantém os nomes portugueses selecionáveis
  // e o arquivo independente de CDN, servidor, login ou envio de dados pessoais.
  var unicode = { '\u2013':'-', '\u2014':'-', '\u2018':"'", '\u2019':"'", '\u201c':'"', '\u201d':'"', '\u2026':'...', '\u00a0':' ' };
  function latin(value) {
    return String(value).replace(/[\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u00a0]/g, function (c) { return unicode[c]; })
      .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  }
  function pdfString(value) {
    return '(' + latin(value).replace(/[\\()]/g, '\\$&').replace(/[\x80-\xff]/g, function (c) {
      return '\\' + c.charCodeAt(0).toString(8).padStart(3, '0');
    }) + ')';
  }
  function pdfPage(width, height) {
    var commands = [];
    function line(x1, y1, x2, y2, gray) {
      commands.push((gray == null ? '0.7' : gray) + ' G 0.6 w ' + x1 + ' ' + (height-y1) + ' m ' + x2 + ' ' + (height-y2) + ' l S');
    }
    function rect(x, y, w, h, fill) {
      commands.push((fill == null ? '0.95' : fill) + ' g ' + x + ' ' + (height-y-h) + ' ' + w + ' ' + h + ' re f');
    }
    function fillRect(x, y, w, h, rgb) {
      commands.push(rgb + ' rg ' + x + ' ' + (height-y-h) + ' ' + w + ' ' + h + ' re f');
    }
    function logo(x, y, size) {
      var scale = size / 36;
      commands.push('q ' + scale + ' 0 0 ' + scale + ' ' + x + ' ' + (height-y-size) + ' cm /OfficialLogo Do Q');
    }
    function box(x, y, w, h) {
      commands.push('0.3 G 0.7 w ' + x + ' ' + (height-y-h) + ' ' + w + ' ' + h + ' re S');
    }
    function write(value, x, y, size, bold, maxChars, rgb) {
      var str = latin(value);
      if (maxChars && str.length > maxChars) str = str.slice(0, maxChars - 3) + '...';
      commands.push((rgb || '0 0 0') + ' rg BT /F' + (bold ? '2' : '1') + ' ' + (size || 9) + ' Tf 1 0 0 1 ' + x + ' ' + (height-y) + ' Tm ' + pdfString(str) + ' Tj ET');
    }
    return { width:width, height:height, commands:commands, line:line, rect:rect,
      fillRect:fillRect, logo:logo, box:box, write:write };
  }
  // Forma vetorial gerada do pódio transparente oficial para fundo claro.
  // Gerar novamente com scripts/generate-sumula-logo.py se a marca mudar.
  // BEGIN OFFICIAL PDF LOGO
  var officialLogoSourceSha256 = 'b4237837f8cdc59600be69013efe3e48193089565437b448e21de9188eab6ca5';
  var officialLogoVector =
    'MSAwIDAgLTEgMCAzNiBjbQpxCjAuNjgyMzUzIDAuNzM3MjU1IDAuOCByZyAvYTAgZ3MKOSAxNy4yOTcgbSAxMy42NDEgMTcuMjk3' +
    'IGwgMTQuMDI3IDE3LjI5NyAxNC4zNDQgMTcuNjEzIDE0LjM0NCAxOCBjIDE0LjM0NAogMjcuODQ0IGwgMTQuMzQ0IDI4LjIzIDE0' +
    'LjAyNyAyOC41NDcgMTMuNjQxIDI4LjU0NyBjIDkgMjguNTQ3IGwgOC42MTMgMjguNTQ3CiA4LjI5NyAyOC4yMyA4LjI5NyAyNy44' +
    'NDQgYyA4LjI5NyAxOCBsIDguMjk3IDE3LjYxMyA4LjYxMyAxNy4yOTcgOSAxNy4yOTcKIGMgaAo5IDE3LjI5NyBtIGYKMSAwLjc3' +
    'MjU0OSAwIHJnIDE1LjY4IDEyLjc5NyBtIDIwLjMyIDEyLjc5NyBsIDIwLjcwNyAxMi43OTcgMjEuMDIzIDEzLjExMyAyMS4wMjMg' +
    'MTMuNSBjCiAyMS4wMjMgMjcuODQ0IGwgMjEuMDIzIDI4LjIzIDIwLjcwNyAyOC41NDcgMjAuMzIgMjguNTQ3IGMgMTUuNjggMjgu' +
    'NTQ3IApsIDE1LjI5MyAyOC41NDcgMTQuOTc3IDI4LjIzIDE0Ljk3NyAyNy44NDQgYyAxNC45NzcgMTMuNSBsIDE0Ljk3NyAxMy4x' +
    'MTMKIDE1LjI5MyAxMi43OTcgMTUuNjggMTIuNzk3IGMgaAoxNS42OCAxMi43OTcgbSBmCjAuOTAxOTYxIDAuNTQ1MDk4IDAuMTg0' +
    'MzE0IHJnIDIyLjQzIDIxLjE2NCBtIDI3LjA3IDIxLjE2NCBsIDI3LjQ1NyAyMS4xNjQgMjcuNzczIDIxLjQ4IDI3Ljc3MyAyMS44' +
    'NjcgCmMgMjcuNzczIDI3Ljg0NCBsIDI3Ljc3MyAyOC4yMyAyNy40NTcgMjguNTQ3IDI3LjA3IDI4LjU0NyBjIDIyLjQzIDI4LjU0' +
    'NwogbCAyMi4wNDMgMjguNTQ3IDIxLjcyNyAyOC4yMyAyMS43MjcgMjcuODQ0IGMgMjEuNzI3IDIxLjg2NyBsIDIxLjcyNyAyMS40' +
    'OAogMjIuMDQzIDIxLjE2NCAyMi40MyAyMS4xNjQgYyBoCjIyLjQzIDIxLjE2NCBtIGYKMSAwLjc3MjU0OSAwIHJnIDE4IDcuMDMx' +
    'IG0gMTguNzAzIDkuMTQxIGwgMjEuMDIzIDkuMTQxIGwgMTkuMTI1IDEwLjU0NyBsIDE5LjgyOCAxMi41ODYgCmwgMTggMTEuMjUg' +
    'bCAxNi4xNzIgMTIuNTg2IGwgMTYuODc1IDEwLjU0NyBsIDE0Ljk3NyA5LjE0MSBsIDE3LjI5NyA5LjE0MQogbCBoCjE4IDcuMDMx' +
    'IG0gZgpRCg==';
  // END OFFICIAL PDF LOGO
  function binaryFromBase64(value) {
    if (typeof atob === 'function') return atob(value);
    return Buffer.from(value, 'base64').toString('latin1');
  }
  function uniqueAthletes(matches) {
    var found = new Map(), records = [], uidsByName = new Map();
    matches.forEach(function (m) {
      [['p1','uids1'],['p2','uids2']].forEach(function (side) {
        // Preserve the original index so filtering placeholders never shifts UIDs.
        var names = text(m[side[0]]).split(/\s+\/\s+/), uids = m[side[1]] || [];
        names.forEach(function (rawName, i) {
          var name = text(rawName);
          if (!name || /^(?:A definir|TBD|BYE)$/i.test(name)) return;
          var normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
          var uid = text(uids[i]);
          records.push({name:name, normalized:normalized, uid:uid});
          if (uid) {
            if (!uidsByName.has(normalized)) uidsByName.set(normalized, new Set());
            uidsByName.get(normalized).add(uid);
          }
        });
      });
    });
    records.forEach(function (record) {
      var knownUids = uidsByName.get(record.normalized), uid = record.uid;
      // A missing UID may reuse a sole known UID for this name in the page.
      // If multiple UIDs share that name, keep the anonymous row separate.
      if (!uid && knownUids && knownUids.size === 1) uid = Array.from(knownUids)[0];
      var key = uid ? 'uid:' + uid : 'name:' + record.normalized;
      if (!found.has(key)) found.set(key, record.name);
    });
    return Array.from(found.values()).sort(function (a,b) { return a.localeCompare(b, 'pt-BR', { sensitivity:'base' }); });
  }
  function splitLabel(value, limit) {
    var label = text(value);
    if (label.length <= limit) return [label];
    var cut = label.lastIndexOf(' ', limit);
    if (cut < Math.floor(limit * 0.55)) cut = limit;
    var tail = label.slice(cut).trim();
    return [label.slice(0, cut).trim(), tail];
  }
  // Avanços da Helvetica-Bold do Adobe Core 14 AFM, em milésimos de em.
  // O alinhamento à direita precisa da largura real: a média fazia nomes
  // longos ultrapassarem a borda da coluna.
  var boldUpperWidths = [722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611];
  var boldLowerWidths = [556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500];
  function boldGlyphWidth(ch) {
    var plain = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    var code = plain.charCodeAt(0);
    if (code >= 65 && code <= 90) return boldUpperWidths[code - 65];
    if (code >= 97 && code <= 122) return boldLowerWidths[code - 97];
    if (code >= 48 && code <= 57) return 556;
    return ({' ':278,'.':278,',':278,'-':333,'/':278,'(':333,')':333,':':333,';':333,'+':584,'&':722,'!':333,'?':611})[ch] || 556;
  }
  // As demais legendas preservam a estimativa anterior; os nomes em negrito
  // usam os avanços exatos da fonte embutida no PDF.
  function labelWidth(value, size, bold) {
    return Array.from(latin(value)).reduce(function (sum, ch) {
      if (bold) return sum + boldGlyphWidth(ch);
      if (/[ilI1.,:;!'| ]/.test(ch)) return sum + (ch === ' ' ? 278 : 250);
      if (/[MW@%]/.test(ch)) return sum + (bold ? 944 : 889);
      if (/[mw]/.test(ch)) return sum + (bold ? 833 : 778);
      if (/[A-Z0-9]/.test(ch)) return sum + (bold ? 667 : 611);
      return sum + (bold ? 556 : 500);
    }, 0) * size / 1000;
  }
  function fitLabel(value, width, size, bold) {
    var label = text(value);
    if (labelWidth(label, size, bold) <= width) return label;
    while (label.length > 1 && labelWidth(label + '...', size, bold) > width) label = label.slice(0, -1).trimEnd();
    return label + '...';
  }
  function sideLines(value, width, size, bold) {
    var label = text(value);
    if (labelWidth(label, size, bold) <= width) return [label];
    var words = label.split(/\s+/);
    for (var cut=words.length-1;cut>0;cut--) {
      var first = words.slice(0, cut).join(' '), second = words.slice(cut).join(' ');
      if (labelWidth(first, size, bold) <= width && labelWidth(second, size, bold) <= width)
        return [first, second];
    }
    return null;
  }
  function sideWrite(p, label, x, y, width, size, bold, right, rgb) {
    var fitted = fitLabel(label, width - 6, size, bold);
    var position = right ? x + width - 3 - labelWidth(fitted, size, bold) : x + 3;
    p.write(fitted, position, y, size, bold, null, rgb);
  }
  function writeSide(p, team, names, x, top, width, portrait, right, dense, nextCourts) {
    var people = members(names);
    if (!people.length) people = [names];
    var playerSize = portrait ? 8.5 : 9.3;
    var compact = !portrait && people.some(function (name) {
      return labelWidth(name, playerSize, true) > width - 6;
    });
    sideWrite(p, team || '', x, top + (compact ? 7 : 8), width,
      portrait ? 7 : compact ? 6.4 : 7.2, false, right, '0.32 0.40 0.48');
    people.slice(0, 2).forEach(function (name, i) {
      var marker=nextCourts && nextCourts[i]?'('+nextCourts[i]+')':'';
      var plainName=name;
      if(marker) name=right?marker+' '+name:name+' '+marker;
      var size = compact ? 7.8 : playerSize, lines;
      while (size >= 6.8 && !(lines = sideLines(name, width - 6, size, true))) size -= 0.2;
      if (!lines) { size = 6.8;
        var clipped=fitLabel(plainName,width-6-(marker?labelWidth(marker+' ',size,true):0),size,true);
        lines=[marker?(right?marker+' '+clipped:clipped+' '+marker):clipped]; }
      var y = top + (dense ? 18 + 17*i : portrait ? 21 + 19*i : compact ? 15 + 14*i : 17 + 13*i);
      sideWrite(p, lines[0], x, y, width, size, true, right);
      if (lines[1]) sideWrite(p, lines[1], x, y + (portrait ? 8 : 7), width,
        Math.min(size, portrait ? 7.8 : 7.3), true, right);
    });
  }
  function categoriesLabel(categories, width, size) {
    var prefix = 'Categorias: ', shown = [];
    for (var i = 0; i < categories.length; i++) {
      var next = shown.concat(categories[i]);
      var remaining = categories.length - next.length;
      var candidate = prefix + next.join(', ') + (remaining ? ' +' + remaining : '');
      if (labelWidth(candidate, size, false) > width) break;
      shown = next;
    }
    if (!shown.length) return fitLabel(prefix + (categories[0] || 'Sem categoria'), width, size, false);
    return prefix + shown.join(', ') + (categories.length > shown.length ? ' +' + (categories.length - shown.length) : '');
  }
  // Quadras com 13 ou 14 jogos usam a altura da folha vertical sem perder placar ou assinaturas.
  function fullCategoryLines(value, width) {
    var result=[], line='';
    String(value || '').split(/\s+/).filter(Boolean).forEach(function(word) {
      if (line && labelWidth(line+' '+word,6.5,false)<=width) { line+=' '+word; return; }
      if (line) { result.push(line); line=''; }
      Array.from(word).forEach(function(character) {
        if (line && labelWidth(line+character,6.5,false)>width) { result.push(line); line=''; }
        line+=character;
      });
    });
    if (line) result.push(line);
    return result;
  }
  function scoreCategory(model,m) {
    var group=text(m.groupLabel);
    if (group && !/^Grupo\s+/i.test(group)) group='Grupo '+group;
    return [group,(model.fast8 || model.showCategories)?(m.category || 'Sem categoria'):''].filter(Boolean).join(' · ');
  }
  function scoreLayout(model,matches,orientation,dense) {
    var portrait=orientation==='portrait',width=portrait?595:842,height=portrait?842:595;
    var left=portrait?18:20,divider=portrait?397:559;
    var lines=model.fast8?matches.reduce(function(max,m) {
      return Math.max(max,fullCategoryLines(scoreCategory(model,m),divider-8-left-6).length);
    },1):1;
    var extra=model.fast8?(lines-1)*8:0;
    var offset=extra+(model.fast8 && !portrait?10:0);
    var rowHeight=(dense?50:portrait?54:38)+offset;
    var capacity=model.fast8?Math.min(dense?14:12,Math.floor((height-105-(portrait?37:34))/rowHeight)):(dense?14:12);
    if (capacity<1) throw new Error('A identificação do grupo e da categoria excede a área de uma folha.');
    return {rowHeight:rowHeight,capacity:capacity,offset:offset};
  }
  var SCORE_FOOTER_CLEARANCE = 36;
  function scoreLedgerHeight(matches) {
    // Dois blocos lado a lado mantêm a lista compacta e deixam espaço para
    // preencher à mão vitórias, saldo e assinatura.
    return 29 + Math.ceil(uniqueAthletes(matches).length / 2) * 14;
  }
  function scoreChunks(model,matches,orientation,dense,fixedLayout) {
    if (!matches.length) return [];
    var chunks=[], current=[];
    matches.forEach(function(match) {
      var candidate=current.concat(match);
      var layout=scoreLayout(model,candidate,orientation,dense);
      var used=105+candidate.length*(fixedLayout?fixedLayout.rowHeight:layout.rowHeight)+scoreLedgerHeight(candidate)+24;
      var pageHeight=orientation==='portrait'?842:595;
      if (current.length && used>pageHeight-SCORE_FOOTER_CLEARANCE) {
        chunks.push(current); current=[match];
      } else current=candidate;
    });
    if(current.length)chunks.push(current);
    return chunks;
  }
  function scorePage(model, day, courtLabel, matches, part, total, orientation, dense, layout) {
    var portrait = orientation === 'portrait';
    var p = portrait ? pdfPage(595, 842) : pdfPage(842, 595);
    var left = portrait ? 18 : 20, right = p.width - left;
    var contentRight = right - 3, top = 86, bodyTop = 105;
    layout=layout || scoreLayout(model,matches,orientation,dense);
    var rowHeight = layout.rowHeight;
    var bodyRows = layout.capacity;
    var slots = model.scoring && model.scoring.slots || 1;
    var gamesPerSet = model.scoring && model.scoring.gamesPerSet || 6;
    var gameLabel = slots === 1 ? '1 set de ' + gamesPerSet + ' games' : 'melhor de ' + slots + ' sets';
    if(model.scoring && model.scoring.customRulesVersion===1){
      var sc=model.scoring;
      gameLabel=(sc.fixedSet?(sc.setTwoPointAdvantage?'Mín. ':'Total ')+sc.fixedSetGames+' games':gameLabel)+(sc.setTwoPointAdvantage?' · dif. 2 games':' · sem dif. 2 games');
      if(sc.superTiebreak && slots===1)gameLabel='Super tie-break · '+sc.superTiebreakPoints+' pontos';
    }
    var headerWidth = right - 68 - left;
    var categories = Array.from(new Set(matches.map(function (m) {
      return model.showCategories ? (m.category || 'Sem categoria') : '';
    }).filter(Boolean)));
    p.fillRect(0, 0, p.width, 76, '0.071 0.133 0.220');
    p.write(fitLabel(model.tournament, headerWidth, portrait ? 11 : 13, true),
      left, 22, portrait ? 11 : 13, true, null, '1 1 1');
    p.write(fitLabel(dayLabel(day) + '  |  ' + gameLabel + '  |  Página ' + part + '/' + total,
      headerWidth, 8, false), left, 38, 8, false, null, '1 1 1');
    p.write(fitLabel(courtLabel, headerWidth, 8, true), left, 51, 8, true, null, '1 1 1');
    if (categories.length) p.write(categoriesLabel(categories, headerWidth, portrait ? 6.7 : 7.2),
      left, 65, portrait ? 6.7 : 7.2, false, null, '1 1 1');
    p.logo(right - 60, 4, 60);
    p.rect(left, top, contentRight-left, 19, 0.92);
    var hourX = left + (portrait ? 22 : 24);
    var courtX = left + (portrait ? 59 : 64);
    var namesX = left + (portrait ? 99 : 111);
    var scoreWidth = slots === 1 ? (portrait ? 61 : 69) : Math.min(154, slots*29 + 6);
    var sideWidth = (contentRight - namesX - scoreWidth) / 2;
    var scoreX = namesX + sideWidth, secondX = scoreX + scoreWidth;
    p.write('Nº', left+3, top+13, 7, true);
    p.write('Hora', hourX+3, top+13, 7, true);
    p.write('Quadra', courtX+3, top+13, 7, true);
    p.write('Placar', scoreX + (scoreWidth - labelWidth('Placar', 7, true))/2, top+13, 7, true);
    matches.forEach(function (m, i) {
      var y = bodyTop + i*rowHeight;
      if (!(i%2)) p.rect(left, y, contentRight-left, rowHeight, 0.97);
      p.line(left, y+rowHeight, contentRight, y+rowHeight, 0.75);
      p.write(String(m.displayNumber || '-'), left+3, y+rowHeight/2+3, 8, true);
      p.write(m.time, hourX+3, y+rowHeight/2+3, 7.5);
      var categoryWidth = namesX - courtX - 14;
      var categoryLabel = [m.groupLabel,model.showCategories ? (m.category || 'Sem categoria') : ''].filter(Boolean).join(' · ');
      var categoryLines = model.fast8?fullCategoryLines(scoreCategory(model,m),contentRight-left-6):categoryLabel ? (sideLines(categoryLabel, categoryWidth, 5.5, false)
        || [fitLabel(categoryLabel, categoryWidth, 5.5, false)]) : [];
      if (model.fast8) categoryLines.forEach(function(line,index) {p.write(line,left+3,y+8+index*8,6.5);});
      else {
        if (categoryLines[0]) p.write(categoryLines[0], courtX+3, y+10, 5.5);
        if (categoryLines[1]) p.write(categoryLines[1], courtX+3, y+17, 5.5);
      }
      p.line(courtX+7, y+rowHeight-10, namesX-10, y+rowHeight-10, 0.55);
      writeSide(p, model.fast8?'':m.team1, m.p1, namesX, y+layout.offset, sideWidth, portrait, false, dense, m.nextCourts1);
      writeSide(p, model.fast8?'':m.team2, m.p2, secondX, y+layout.offset, sideWidth, portrait, true, dense, m.nextCourts2);
      var cellWidth = scoreWidth / slots;
      for (var s=0;s<slots;s++) {
        var sx = scoreX + s*cellWidth, bw = slots === 1 ? 22 : Math.max(7, Math.floor((cellWidth-12)/2));
        var boxY = y + (rowHeight - 19)/2;
        if (slots > 1) p.write(String(s+1), sx+cellWidth/2-2, y+9, 6, true);
        p.box(sx+3, boxY, bw, 19);
        p.write('x', sx + (cellWidth-labelWidth('x', 7, true))/2, boxY+13, 7, true);
        p.box(sx+cellWidth-bw-3, boxY, bw, 19);
      }
    });
    var people = uniqueAthletes(matches);
    var ledgerTop=bodyTop+matches.length*rowHeight+14;
    var halfWidth=(contentRight-left-12)/2;
    var ledgerHead=ledgerTop+13;
    p.write('ASSINATURAS DOS ATLETAS  |  VITÓRIAS E SALDO',left,ledgerHead,7,true);
    for(var block=0;block<2;block++) {
      var bx=left+block*(halfWidth+12), nameWidth=Math.min(105,halfWidth*0.42);
      var winsX=bx+nameWidth+4, balanceX=winsX+34, signatureX=balanceX+48;
      p.write('ATLETA',bx,ledgerHead+13,5.5,true);
      p.write('VITÓRIAS',winsX,ledgerHead+13,5.5,true);
      p.write('SALDO GAMES',balanceX,ledgerHead+13,5.5,true);
      p.write('ASSINATURA',signatureX,ledgerHead+13,5.5,true);
    }
    people.forEach(function(name,i) {
      var block=Math.floor(i/Math.ceil(people.length/2));
      var row=i%Math.ceil(people.length/2), bx=left+block*(halfWidth+12);
      var nameWidth=Math.min(105,halfWidth*0.42), winsX=bx+nameWidth+4;
      var balanceX=winsX+34, signatureX=balanceX+48;
      var y=ledgerHead+26+row*14;
      p.write(fitLabel(name,nameWidth,6.1,false),bx,y,6.1,false);
      for(var mark=0;mark<3;mark++)p.box(winsX+mark*8,y-6,6,8);
      p.line(balanceX,y-2,balanceX+40,y-2,0.45);
      p.line(signatureX,y-2,block===0?left+halfWidth:contentRight,y-2,0.45);
    });
    var ledgerUsed=105+matches.length*rowHeight+scoreLedgerHeight(matches)+24;
    if (ledgerUsed>p.height-SCORE_FOOTER_CLEARANCE)
      throw new Error('O controle manual excede a área livre antes do rodapé.');
    p.write(model.fast8 ? 'Fast 8 | Fila prevista por quadra; a organização pode remanejar.' : 'scoreplace.app  |  Quadra prevista; anote mudança na coluna.',
      left, p.height-24, portrait ? 6 : 7);
    return p;
  }
  function attendancePage(model, day, rows, part, total) {
    var p = pdfPage(842, 595), x = 28;
    p.write('LISTA DE PRESENÇA', x, 35, 16, true);
    p.write(model.tournament + '   |   ' + dayLabel(day) + (total > 1 ? '   |   Folha ' + part + '/' + total : ''), x, 54, 9, false, 125);
    p.line(x, 63, 814, 63, 0.2);
    var cols = [x, x+180, x+323, x+426, x+696, 814];
    ['ATLETA', 'PARCEIRO(A)', 'EQUIPE', 'ADVERSÁRIOS NO 1º JOGO', 'PRESENÇA'].forEach(function (label, i) { p.write(label, cols[i]+3, 79, 7, true, 39); });
    p.line(x, 85, 814, 85);
    rows.forEach(function (r, i) {
      var y = 104 + i*20;
      if (i%2 === 0) p.rect(x, y-13, 786, 19, 0.97);
      p.write(r.name, cols[0]+3, y, 8, false, 34);
      p.write(r.partner, cols[1]+3, y, 8, false, 27);
      p.write(r.team, cols[2]+3, y, 8, false, 20);
      p.write(r.opponents, cols[3]+3, y, 8, false, 51);
      p.line(cols[4]+8, y+2, cols[5]-10, y+2, 0.55);
      p.line(x, y+6, 814, y+6, 0.85);
    });
    p.write('1º jogo = primeiro confronto cronológico da dupla no torneio. Assinatura ou visto na coluna Presença.', x, 566, 7);
    p.write('scoreplace.app  |  Gerado da grade publicada', x, 583, 7);
    return p;
  }
  function callList(model) {
    var compareCategories=categoryCompare(model.categoryOrder);
    var games = (model.matches || []).concat(model.undated || []);
    var knownIds = new Map(), entries = new Map(), skipped = new Map();
    function nameKey(category, name) {
      return (category || 'Sem categoria').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') + '|' +
        name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    }
    games.forEach(function (m) {
      [['p1','uids1'],['p2','uids2']].forEach(function (side) {
        var names = members(m[side[0]]), ids = m[side[1]];
        if (!Array.isArray(ids) || ids.length !== names.length) return;
        names.forEach(function (name, i) {
          var id = text(ids[i]), key = nameKey(m.category, name);
          if (id) {
            if (!knownIds.has(key)) knownIds.set(key, new Set());
            knownIds.get(key).add(id);
          }
        });
      });
    });
    games.forEach(function (m) {
      var category = m.category || 'Sem categoria';
      var sides = [members(m.p1), members(m.p2)];
      if (sides.some(function (people, i) {
        var raw = i ? m.p2 : m.p1;
        return !people.length || people.length > 2 ||
          /(?:^|\s)(?:A definir|TBD|BYE)(?:$|\s)/i.test(raw) ||
          /^(?:Vencedor|Perdedor|Classificado|Repescado)(?:\s|$)/i.test(text(raw));
      })) {
        if (!skipped.has(category)) skipped.set(category, []);
        skipped.get(category).push(m.number || m.id || 'sem número');
        return;
      }
      sides.forEach(function (people, sideIndex) {
        var ids = sideIndex ? m.uids2 : m.uids1;
        if (!Array.isArray(ids) || ids.length !== people.length) ids = [];
        people.forEach(function (name, i) {
          var base = nameKey(category, name), id = text(ids[i]);
          var matches = knownIds.get(base), resolved = id || (matches && matches.size === 1 ? Array.from(matches)[0] : 'sem-id');
          var key = base + '|' + resolved;
          if (!entries.has(key)) entries.set(key, { name:name, category:category, games:[] });
          entries.get(key).games.push({ number:m.displayNumber || m.id || '-', day:m.day, time:m.time,
            court:m.court || 'A definir', partner:people.length === 2 ? people[1-i] : '-',
            opponents:sides[1-sideIndex].join(' / '), at:m.at, phaseIndex:m.phaseIndex || 0, round:Number(m.round) || 0 });
        });
      });
    });
    var byCategory = new Map();
    entries.forEach(function (entry) {
      if (!byCategory.has(entry.category)) byCategory.set(entry.category, []);
      entry.games.sort(function (a,b) {
        var bothDated=Number.isFinite(a.at) && Number.isFinite(b.at);
        return (bothDated?a.at-b.at:0) || a.phaseIndex-b.phaseIndex || a.round-b.round ||
          (Number(a.number)-Number(b.number) || String(a.number).localeCompare(String(b.number),'pt-BR',{numeric:true}));
      });
      byCategory.get(entry.category).push(entry);
    });
    skipped.forEach(function (_, category) { if (!byCategory.has(category)) byCategory.set(category, []); });
    return Array.from(byCategory, function (pair) {
      pair[1].sort(function (a,b) { return a.name.localeCompare(b.name, 'pt-BR', { sensitivity:'base' }); });
      return { category:pair[0], athletes:pair[1], skipped:skipped.get(pair[0]) || [] };
    }).sort(function (a,b) { return compareCategories(a.category,b.category); });
  }
  function callListPage(model, category, rows, part, total, note) {
    var p = pdfPage(842, 595), x = [20, 160, 207, 303, 393, 530, 822];
    p.fillRect(0, 0, p.width, 77, '0.071 0.133 0.220');
    p.write(fitLabel(model.tournament, 680, 12, true), 20, 23, 12, true, null, '1 1 1');
    var heading = 'LISTA DE CHAMADA' + (model.showCategories ? '  |  ' + category : '') + '  |  Folha ' + part + '/' + total;
    p.write(fitLabel(heading, 680, 9, true),
      20, 48, 9, true, null, '1 1 1');
    p.logo(763, 8, 54);
    ['ATLETA', 'JOGO', 'DIA / HORA', 'QUADRA', 'PARCEIRO(A)', 'ADVERSÁRIOS'].forEach(function (label, i) {
      p.write(label, x[i]+3, 94, 7, true);
    });
    p.line(20, 101, 822, 101);
    rows.forEach(function (row, i) {
      var y = 117 + i*17;
      if (i%2 === 0) p.rect(20, y-12, 802, 16, 0.96);
      p.write(fitLabel(row.name, x[1]-x[0]-7, 7, true), x[0]+3, y, 7, true);
      p.write(String(row.game.number), x[1]+3, y, 7);
      p.write(row.game.day ? dayLabel(row.game.day).slice(0,5) + ' ' + row.game.time : 'A definir', x[2]+3, y, 7);
      p.write(fitLabel(row.game.court, x[4]-x[3]-6, 7), x[3]+3, y, 7);
      p.write(fitLabel(row.game.partner, x[5]-x[4]-6, 7), x[4]+3, y, 7);
      p.write(fitLabel(row.game.opponents, x[6]-x[5]-6, 7), x[5]+3, y, 7);
      p.line(20, y+4, 822, y+4, 0.85);
    });
    if (note) p.write(fitLabel(note, 795, 7, true), 22, 562, 7, true);
    p.write(model.fast8 ? 'Primeiro jogo de cada atleta. Acompanhe a chamada e a quadra no painel e pelo microfone.' : 'Primeiro jogo de cada atleta. Horários e quadras previstos podem mudar durante o evento.', 22, 581, 7);
    return p;
  }
  function makeCallListPages(model) {
    var pages = [];
    callList(model).forEach(function (bucket) {
      var rows = [];
      bucket.athletes.forEach(function (athlete) {
        var first=athlete.games[0];
        if(first) rows.push({ name:athlete.name, game:first });
      });
      var chunks = balancedChunks(rows, 26), total = chunks.length;
      var note = bucket.skipped.length ? 'Jogos sem participantes definidos: ' + bucket.skipped.join(', ') : '';
      for (var i=0;i<total;i++) pages.push(callListPage(model, bucket.category,
        chunks[i], i+1, total, i === total-1 ? note : ''));
    });
    return pages;
  }
  function structuralRows(bucket) {
    var matches = bucket.matches.slice().sort(function (a, b) {
      return Number(a.round || 0) - Number(b.round || 0) ||
        Number(a.isThirdPlace) - Number(b.isThirdPlace) || a.id.localeCompare(b.id, 'pt-BR', {numeric:true});
    });
    var refs = {}, incoming = {};
    var category = text(bucket.category).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    var suffix = /diamante/.test(category) ? '1' : /ouro/.test(category) ? '2' : /prata/.test(category) ? '3' : '';
    function originLabel(value) {
      var name = text(value).replace(/^R\d+\s+/i, '').replace(/^Grupo\s+/i, '');
      var letter = /^([A-Z]{1,2})(\d*)$/i.exec(name);
      if (letter) return letter[1].toUpperCase() + (letter[2] || suffix);
      var ordinal = /^(\d+)(?:\s+.*)?$/.exec(name);
      if (ordinal && Number(ordinal[1]) > 0) {
        var index = Number(ordinal[1]) - 1;
        return String.fromCharCode(65 + index % 26) + (suffix || String(Math.floor(index / 26) + 1));
      }
      return name;
    }
    var counts = {};
    matches.forEach(function (m) { if (!m.isThirdPlace) counts[m.round] = (counts[m.round] || 0) + 1; });
    var indexByRound = {};
    matches.forEach(function (m) {
      var count = counts[m.round] || 0, index = (indexByRound[m.round] || 0) + 1;
      if (!m.isThirdPlace) indexByRound[m.round] = index;
      var one = originLabel(m.source1), two = originLabel(m.source2);
      var stage = count === 1 && !m.nextMatchId ? 'FINAL' :
        count === 1 ? 'RODADA ' + m.round : count === 2 ? 'SEMIFINAL ' + index :
        count === 4 ? 'QUARTAS ' + index : count === 8 ? 'OITAVAS ' + index :
        'RODADA ' + m.round + ' · ' + index;
      refs[m.id] = m.number ? 'JOGO ' + m.number : m.isThirdPlace ? '3º LUGAR' :
        /^[A-Z]{1,2}\d+$/.test(one) && /^[A-Z]{1,2}\d+$/.test(two) ? one + ' × ' + two : stage;
    });
    function winnerLabel(ref) {
      return /^JOGO /i.test(ref) ? 'Vencedor do ' + ref :
        /^(?:FINAL|SEMIFINAL|QUARTAS|OITAVAS)/i.test(ref) ? 'Vencedor da ' + ref : 'Vencedor de ' + ref;
    }
    matches.forEach(function (m) {
      if (m.nextMatchId && m.nextSlot) {
        (incoming[m.nextMatchId] = incoming[m.nextMatchId] || {})[m.nextSlot] = winnerLabel(refs[m.id]);
      }
      if (m.loserNextMatchId && m.loserNextSlot) {
        (incoming[m.loserNextMatchId] = incoming[m.loserNextMatchId] || {})[m.loserNextSlot] =
          /^JOGO /i.test(refs[m.id]) ? 'Perdedor do ' + refs[m.id] : 'Perdedor de ' + refs[m.id];
      }
    });
    function printedOrigin(value, fromMatch) {
      if (fromMatch) return fromMatch;
      var label=text(value).replace(/^R\d+\s+/i,'');
      if (label && bucket.winnerGroupSources && !/^(?:Vencedor|Perdedor|Repescado|Classificado)\b/i.test(label))
        return 'Vencedor do Grupo '+label.replace(/^Grupo\s+/i,'');
      return label;
    }
    return matches.map(function (m) {
      var source = incoming[m.id] || {};
      (m.repFill || []).forEach(function (rep) {
        source[rep.slot] = 'Repescado da rodada ' + (Number(rep.srcRound || 0) + 1);
      });
      return { id:m.id, ref:refs[m.id], round:m.round,
        third:m.isThirdPlace, final:!m.isThirdPlace && !m.nextMatchId && counts[m.round] === 1,
        nextMatchId:m.nextMatchId, nextSlot:m.nextSlot,
        loserNextMatchId:m.loserNextMatchId, loserNextSlot:m.loserNextSlot,
        p1:m.p1 && m.p1 !== 'A definir' ? m.p1 : '',
        p2:m.p2 && m.p2 !== 'A definir' ? m.p2 : '',
        source1:source.p1 || originLabel(m.source1),
        source2:source.p2 || originLabel(m.source2),
        printedSource1:printedOrigin(m.source1,source.p1),
        printedSource2:printedOrigin(m.source2,source.p2) };
    });
  }
  // A primeira coluna identifica os jogos; as seguintes recebem só o atleta/dupla
  // que avançou e o placar desse avanço.
  function bracketPage(model, buckets, title) {
    var sections = buckets.map(function (bucket) {
      var rows = structuralRows(bucket);
      return { bucket:bucket, rows:rows, main:rows.filter(function (r) { return !r.third; }) };
    }).filter(function (section) { return section.main.length; });
    if (!sections.length) return null;
    // Reserve espaço real para cada confronto, inclusive os intervalos entre
    // cartões e os títulos de chaves quando há dois caminhos na categoria.
    var sectionGap = sections.length > 1 ? 20 : 0;
    var minimumSections = sections.map(function (section) {
        var first = Math.min.apply(null, section.main.map(function (r) { return Number(r.round) || 1; }));
        var count = section.main.filter(function (r) { return (Number(r.round) || 1) === first; }).length;
        return (sections.length > 1 ? 15 : 0) + 44 + count * 72 + Math.max(0, count - 1) * 5;
      });
    var minimumHeight = 107 + 51 + sectionGap * (sections.length - 1) +
      minimumSections.reduce(function (sum, height) { return sum + height; }, 0);
    var paper = [[595,842],[842,1191],[1191,1684],[1684,2384]].find(function (size) {
      return size[1] >= minimumHeight;
    }) || [1684, Math.ceil(minimumHeight / 100) * 100];
    var p = pdfPage(paper[0], paper[1]);
    var left = 18, right = p.width - 18, top = 107, bottom = p.height - 51;
    var usable = bottom - top - sectionGap * (sections.length - 1);
    var weights = sections.map(function (section) {
      var rounds = Array.from(new Set(section.main.map(function (r) { return Number(r.round) || 1; })));
      return Math.max(1, section.main.filter(function (r) { return (Number(r.round) || 1) === Math.min.apply(null, rounds); }).length);
    });
    var weightSum = weights.reduce(function (sum, n) { return sum + n; }, 0);
    var extraHeight = usable - minimumSections.reduce(function (sum, height) { return sum + height; }, 0);
    p.fillRect(0, 0, p.width, 76, '0.071 0.133 0.220');
    p.write(fitLabel(model.tournament, right-left-75, 12, true), left, 23, 12, true, null, '1 1 1');
    p.write(fitLabel('CHAVE ELIMINATÓRIA' + (model.showCategories ? '  |  ' + (buckets[0].category || 'Sem categoria') : ''),
      right-left-75, 10, true), left, 46, 10, true, null, '1 1 1');
    p.write(fitLabel(title + (buckets.some(function (b) { return b.partial; }) ? '  |  Estrutura parcial' : ''),
      right-left-75, 7.5), left, 64, 7.5, false, null, '1 1 1');
    p.logo(right-54, 8, 50);
    var sectionTop = top;
    sections.forEach(function (section, si) {
      var rows = section.rows, main = section.main;
      var sectionHeight = minimumSections[si] + extraHeight * weights[si] / weightSum;
      var rounds = Array.from(new Set(main.map(function (r) { return Number(r.round) || 1; }))).sort(function (a,b) { return a-b; });
      var byRound = rounds.map(function (round) {
        return main.filter(function (r) { return (Number(r.round) || 1) === round; });
      });
      var labelHeight = sections.length > 1 ? 15 : 0;
      if (labelHeight) p.write(fitLabel((section.bucket.bracket || 'Chave').toUpperCase(),
        right-left, 8, true), left, sectionTop + 9, 8, true);
      var yTop = sectionTop + labelHeight + 21, yBottom = sectionTop + sectionHeight - 23;
      var gap = 10, colWidth = (right-left-gap*(rounds.length-1))/rounds.length;
      var positions = {};
      var firstCount = byRound[0].length;
      // minimumSections reserva 72 pontos por confronto, também nas folhas
      // de continuação. As legendas das semifinais precisam dessa altura.
      var firstHeight = 72;
      var laterHeight = firstHeight;
      byRound.forEach(function (group, col) {
        var x = left + col*(colWidth+gap);
        p.fillRect(x, sectionTop+labelHeight, colWidth, 18, '0.90 0.94 0.97');
        p.write(group.some(function (r) { return r.final; }) ? 'FINAL' : 'RODADA ' + rounds[col],
          x+4, sectionTop+labelHeight+12, 7, true);
        group.forEach(function (row, index) {
          var sources = main.filter(function (candidate) { return candidate.nextMatchId === row.id && positions[candidate.id]; });
          var center = sources.length ? sources.reduce(function (sum, source) {
            return sum + positions[source.id].cy;
          }, 0) / sources.length : yTop + (yBottom-yTop)*(index+0.5)/group.length;
          positions[row.id] = { x:x, cy:center };
        });
        var h = col ? laterHeight : firstHeight;
        for (var gi=1;gi<group.length;gi++) {
          var previous = positions[group[gi-1].id], current = positions[group[gi].id];
          current.cy = Math.max(current.cy, previous.cy+h+5);
        }
        if (group.length) {
          var last = positions[group[group.length-1].id];
          var excess = last.cy + h/2 - yBottom;
          if (excess > 0) group.forEach(function (row) { positions[row.id].cy -= excess; });
          var first = positions[group[0].id];
          var deficit = yTop - (first.cy-h/2);
          if (deficit > 0) group.forEach(function (row) { positions[row.id].cy += deficit; });
        }
      });
      rows.forEach(function (row) {
        var from = positions[row.id], to = positions[row.nextMatchId];
        if (!from || !to) return;
        var mid = from.x + colWidth + gap/2;
        var entry = to.cy + (row.nextSlot === 'p2' ? laterHeight*0.2 : -laterHeight*0.2);
        p.line(from.x+colWidth, from.cy, mid, from.cy, 0.55);
        p.line(mid, from.cy, mid, entry, 0.55);
        p.line(mid, entry, to.x, entry, 0.55);
      });
      byRound.forEach(function (group, col) { group.forEach(function (row) {
        var pos = positions[row.id], h = col ? laterHeight : firstHeight;
        var y = pos.cy - h/2, x = pos.x;
        p.fillRect(x, y, colWidth, h, '0.97 0.98 0.99');
        p.box(x, y, colWidth, h);
        p.write(fitLabel(row.final ? 'FINAL' : row.ref, colWidth-8, 6.7, true), x+4, y+9, 6.7, true);
        if (row.final || group.length === 2) {
          var boxSize=14, scoreX=x+colWidth-boxSize-5;
          var baselines=[y+Math.max(23,h*.42),y+h-(row.final?8:14)];
          [0,1].forEach(function(side) {
            var yy=baselines[side];
            if(!row.final) {
              var names=members(side ? row.p2 : row.p1);
              if(names.length) p.write(fitLabel(names.slice(0,2).join(' / '),colWidth-boxSize-18,6.5,true),x+4,yy-2,6.5,true);
            }
            p.line(x+4,yy,x+colWidth-boxSize-10,yy,0.65);
            p.box(scoreX,yy-11,boxSize,boxSize);
            if(!row.final) {
              var origin=side?row.printedSource2:row.printedSource1;
              if(origin) {
                var originWidth=colWidth-boxSize-18,size=5.5,lines=sideLines(origin,originWidth,size,false);
                if(!lines) {size=5;lines=sideLines(origin,originWidth,size,false);}
                if(!lines) throw new Error('A origem da semifinal é extensa demais para a área de impressão: '+origin);
                lines.forEach(function(label,index) {p.write(label,x+4,yy+6+index*6,size,false);});
              }
            }
          });
          if(!row.final) p.write('X',scoreX+4.4,(baselines[0]+baselines[1])/2-1,6,true);
        } else if (!col) {
          var names = [members(row.p1), members(row.p2)];
          [0,1].forEach(function (side) {
            var yy = y + 19 + side*(h-18)/2;
            var source = side ? row.source2 : row.source1;
            var list = names[side];
            if (list.length) list.slice(0,2).forEach(function (name, i) {
              p.write(fitLabel(name, colWidth-8, 6.2, true), x+4, yy+i*7, 6.2, true);
            });
            else p.write(fitLabel(source || '________________', colWidth-8, 6.2, false), x+4, yy, 6.2);
          });
          p.line(x+4, y+h/2+4, x+colWidth-4, y+h/2+4, 0.82);
        } else {
          var slotHeight = (h-12)/2;
          [0,1].forEach(function (side) {
            var yy = y + 17 + side*slotHeight;
            var names = members(side ? row.p2 : row.p1);
            var label = names.length ? names.join(' / ') : '________________';
            p.write(fitLabel(label, colWidth-8, 6.4, false), x+4, yy, 6.4);
            p.write('___ x ___', x+4, yy+8, 5.7);
          });
        }
      }); });
      var final = main.find(function (r) { return r.final; });
      if (final && positions[final.id]) {
        var fx = positions[final.id].x, fy = Math.min(yBottom+7, sectionTop+sectionHeight-17);
        p.write('CAMPEÃO: __________________', fx, fy, 6.2, true);
      }
      var third = rows.find(function (r) { return r.third; });
      if (third) {
        var tx = left, ty = sectionTop+sectionHeight-13;
        p.write(fitLabel((third.ref === '3º LUGAR' ? '' : '3º LUGAR  ') + third.ref +
          '  __________________ x __________________  ___ x ___',
          right-left, 6.2, true), tx, ty, 6.2, true);
      }
      sectionTop += sectionHeight + sectionGap;
    });
    p.write('Em cada rodada, anote apenas quem avança e o placar no espaço da rodada seguinte.',
      left, p.height-18, 7);
    p.write('scoreplace.app', right-75, p.height-18, 7);
    return p;
  }
  function bracketPages(model, buckets, title) {
    var single = bracketPage(model, buckets, title);
    if (!single || single.width === 595) return single ? [single] : [];
    // Acima da capacidade de A4, cada folha mostra uma subchave com até oito
    // confrontos iniciais; a última reúne os vencedores até a final.
    var fragments = [];
    buckets.forEach(function (bucket) {
      var all = bucket.matches.filter(function (m) { return !m.isThirdPlace; });
      var third = bucket.matches.filter(function (m) { return m.isThirdPlace; });
      var firstRound = Math.min.apply(null, all.map(function (m) { return Number(m.round) || 1; }));
      var first = all.filter(function (m) { return (Number(m.round) || 1) === firstRound; })
        .sort(function (a,b) { return a.id.localeCompare(b.id, 'pt-BR', {numeric:true}); });
      if (first.length <= 8) {
        fragments.push({ bucket:bucket, matches:all.concat(third) });
        return;
      }
      var used = new Set();
      for (var start=0;start<first.length;start+=8) {
        var selected = new Set(first.slice(start,start+8).map(function (m) { return m.id; }));
        var changed = true;
        while (changed) {
          changed = false;
          all.forEach(function (m) {
            if (selected.has(m.id) || used.has(m.id)) return;
            var sources = all.filter(function (candidate) { return candidate.nextMatchId === m.id; });
            if (sources.length && sources.every(function (source) { return selected.has(source.id); })) {
              selected.add(m.id);
              changed = true;
            }
          });
        }
        selected.forEach(function (id) { used.add(id); });
        fragments.push({ bucket:bucket, matches:all.filter(function (m) { return selected.has(m.id); }) });
      }
      var remaining = all.filter(function (m) { return !used.has(m.id); });
      if (remaining.length || third.length)
        fragments.push({ bucket:bucket, matches:remaining.concat(third) });
    });
    var pageOf = new Map();
    fragments.forEach(function (fragment, index) {
      fragment.matches.forEach(function (m) { pageOf.set(m.id, index+1); });
    });
    return fragments.map(function (fragment, index) {
      var local = new Set(fragment.matches.map(function (m) { return m.id; }));
      var matches = fragment.matches.map(function (m) {
        var copy = Object.assign({}, m);
        buckets.forEach(function (bucket) { bucket.matches.forEach(function (source) {
          if (source.nextMatchId !== m.id || local.has(source.id) || !source.nextSlot) return;
          copy[source.nextSlot === 'p2' ? 'source2' : 'source1'] =
            'Vencedor da folha ' + pageOf.get(source.id);
        }); });
        return copy;
      });
      var page = bracketPage(model, [Object.assign({}, fragment.bucket, { matches:matches })],
        title + '  |  Folha ' + (index+1) + '/' + fragments.length);
      return page;
    });
  }
  function writingPage(model, title, subtitle, rows, part, total, orientation, kind) {
    var portrait = orientation === 'portrait', p = portrait ? pdfPage(595, 842) : pdfPage(842, 595);
    var left = 22, right = p.width - 22, top = 100;
    var step = kind === 'tiebreak'
      ? Math.min(portrait ? 150 : 110, Math.floor((p.height - 130) / Math.max(1, rows.length)))
      : portrait ? 68 : 57;
    p.fillRect(0, 0, p.width, 76, '0.071 0.133 0.220');
    p.write(fitLabel(model.tournament, right-left-70, portrait ? 11 : 13, true), left, 22,
      portrait ? 11 : 13, true, null, '1 1 1');
    p.write(fitLabel(title, right-left-70, 9, true), left, 44, 9, true, null, '1 1 1');
    p.write(fitLabel(subtitle + '  |  Folha ' + part + '/' + total, right-left-70, 7.5, false),
      left, 61, 7.5, false, null, '1 1 1');
    p.logo(right-58, 7, 56);
    rows.forEach(function (row, i) {
      var y = top + i*step;
      p.box(left, y-15, right-left, step-4);
      var label = kind === 'tiebreak' ? 'Desempate, se necessário  |  ' + (model.showCategories ? row.category + '  |  ' : '') + row.name +
        (row.court ? '  |  ' + row.court : '')
        : row.ref + '  |  ' + (row.third ? '3º lugar' : row.final ? 'Final' : 'Rodada ' + row.round);
      p.write(fitLabel(label, right-left-20, 8, true), left+8, y-2, 8, true);
      if (kind === 'tiebreak') {
        p.write('Atleta 1:', left+8, y+15, 7);
        p.line(left+52, y+17, left+(right-left)*0.47, y+17);
        p.write('Atleta 2:', left+(right-left)*0.5, y+15, 7);
        p.line(left+(right-left)*0.57, y+17, right-12, y+17);
        p.write('Simples até ' + model.tiePoints + ' pontos' +
          (model.tieMargin === 2 ? ', vantagem de 2' : ', vence quem chegar primeiro') +
          '  |  Placar: ____ x ____  |  Quadra: ______  Hora: ______',
          left+8, y+34, portrait ? 6.2 : 7);
      } else {
        var half = (right-left)/2;
        p.write(fitLabel(row.p1, half-18, portrait ? 6.8 : 7.2, false), left+8, y+14, portrait ? 6.8 : 7.2);
        p.write(fitLabel(row.p2, half-18, portrait ? 6.8 : 7.2, false), left+half+8, y+14, portrait ? 6.8 : 7.2);
        p.line(left+8, y+28, left+half-10, y+28);
        p.line(left+half+8, y+28, right-10, y+28);
        p.write('Nomes: __________________________    x    __________________________    Placar: __________',
          left+8, y+(portrait ? 43 : 35), portrait ? 6.2 : 7.2);
      }
    });
    p.write('Quadra e hora são preenchidas conforme a operação. Assinaturas: ______________________________',
      left, p.height-16, portrait ? 6.3 : 7);
    return p;
  }
  // Distribui o restante entre as folhas da mesma seção. Uma quadra com 15
  // jogos deixa de produzir 14+1; as duas folhas passam a ter 8+7 jogos.
  function balancedChunks(rows, capacity) {
    var count = Math.max(1, Math.ceil(rows.length / capacity));
    var base = Math.floor(rows.length / count), extra = rows.length % count;
    var start = 0, chunks = [];
    for (var i=0;i<count;i++) {
      var end = start + base + (i < extra ? 1 : 0);
      chunks.push(rows.slice(start, end));
      start = end;
    }
    return chunks;
  }
  function groupStandingPages(model, orientation) {
    var portrait = orientation === 'portrait', perPage = portrait ? 4 : 3;
    var groups = model.groupStandings || [], pages = [];
    if (!groups.length) return pages;
    balancedChunks(groups, perPage).forEach(function (chunk, pageIndex) {
      var p = portrait ? pdfPage(595, 842) : pdfPage(842, 595);
      var left = 24, right = p.width - 24, boxWidth = right - left;
      p.fillRect(0, 0, p.width, 76, '0.071 0.133 0.220');
      p.write(fitLabel(model.tournament, boxWidth - 70, 12, true), left, 24, 12, true, null, '1 1 1');
      p.write('CLASSIFICAÇÃO DOS GRUPOS  |  Folha ' + (pageIndex + 1) + '/' + Math.ceil(groups.length / perPage),
        left, 52, 8, true, null, '1 1 1');
      p.logo(right - 58, 7, 56);
      chunk.forEach(function (group, index) {
        var y = 100 + index * (portrait ? 174 : 154), head = y + 28, row = 27;
        p.box(left, y, boxWidth, 146);
        p.rect(left, y, boxWidth, 25, 0.91);
        p.write(fitLabel((model.showCategories ? group.category + '  |  ' : '') + group.name, boxWidth - 20, 9, true), left + 9, y + 17, 9, true);
        var cols = [left + 9, left + 61, right - 157, right - 109, right - 61];
        ['POSIÇÃO', 'ATLETA', 'VITÓRIAS', 'DERROTAS', 'SALDO'].forEach(function (label, i) {
          p.write(label, cols[i], head + 9, 7, true);
        });
        group.athletes.forEach(function (name, i) {
          var yy = head + 15 + i * row;
          if (!(i % 2)) p.rect(left + 1, yy, boxWidth - 2, row, 0.97);
          p.write(fitLabel(name, cols[2] - cols[1] - 12, 8, false), cols[1], yy + 17, 8);
          [cols[0],cols[2],cols[3],cols[4]].forEach(function (x, ci) {
            p.box(x, yy + 5, ci === 0 ? 29 : 29, 17);
          });
        });
      });
      p.write('V = vitórias  |  D = derrotas  |  Saldo = games ganhos menos games perdidos',
        left, p.height - 20, 7);
      pages.push(p);
    });
    return pages;
  }
  function makePages(model, options) {
    options = options || {};
    var orientation = options.orientation === 'portrait' ? 'portrait' : 'landscape';
    var pages = [];
    function appendScorePages(dated, undated) {
      var courts = Array.from(new Set(dated.map(function (m) {
        return m.court || 'Quadra a definir';
      }))).sort(function (a, b) {
        if (a === 'Quadra a definir') return b === a ? 0 : 1;
        if (b === 'Quadra a definir') return -1;
        return a.localeCompare(b, 'pt-BR', { numeric:true });
      });
      courts.forEach(function (courtLabel) {
        model.days.forEach(function (day) {
          var matches = dated.filter(function (m) {
            return m.day === day && (m.court || 'Quadra a definir') === courtLabel;
          });
          var sectionDense=model.fast8 && matches.length>12;
          var sectionOrientation=sectionDense?'portrait':orientation;
          var layout=model.fast8?scoreLayout(model,matches,sectionOrientation,sectionDense):null;
          var chunks = scoreChunks(model,matches,sectionOrientation,sectionDense,layout);
          var total = chunks.length;
          for (var i=0;i<total;i++) {
            var chunk = chunks[i], dense = model.fast8?sectionDense:chunk.length > 12;
            pages.push(scorePage(model, day, courtLabel, chunk,
              i+1, total, dense ? 'portrait' : orientation, dense,layout));
          }
        });
      });
      if (undated.length) {
        var undatedSectionDense=model.fast8 && undated.length>12;
        var undatedLayout=model.fast8?scoreLayout(model,undated,undatedSectionDense?'portrait':orientation,undatedSectionDense):null;
        var undatedChunks = scoreChunks(model,undated,undatedSectionDense?'portrait':orientation,undatedSectionDense,undatedLayout), totalUndated = undatedChunks.length;
        for (var u=0;u<totalUndated;u++) {
          var undatedChunk = undatedChunks[u], undatedDense = model.fast8?undatedSectionDense:undatedChunk.length > 12;
          pages.push(scorePage(model, 'Data a definir', 'Quadra prevista no jogo; anote mudanças',
            undatedChunk, u+1, totalUndated, undatedDense ? 'portrait' : orientation, undatedDense,undatedLayout));
        }
      }
    }
    var unscheduled = model.undated || [];
    // A chave vertical é a súmula da eliminatória: nela se anotam o vencedor e
    // o placar de cada avanço. Folhas de placar individuais duplicariam a fase.
    appendScorePages(model.matches.filter(function (m) { return !m.elimination; }),
      unscheduled.filter(function (m) { return !m.elimination; }));
    pages.push.apply(pages, groupStandingPages(model, orientation));
    var realBrackets = new Map();
    model.matches.concat(unscheduled).filter(function (m) { return m.elimination; }).forEach(function (m) {
      var key = [m.phaseIndex, m.category, m.bracket].join('|');
      if (!realBrackets.has(key)) realBrackets.set(key, { category:m.category, bracket:m.bracket, matches:[] });
      realBrackets.get(key).matches.push(m);
    });
    var futureBrackets = [];
    if (model.future && Array.isArray(model.future.categories)) model.future.categories.forEach(function (bucket) {
      var byBracket = new Map();
      bucket.matches.forEach(function (m) {
        var key = m.bracket || 'main';
        if (!byBracket.has(key)) byBracket.set(key, { category:bucket.category, bracket:key, partial:bucket.partial, winnerGroupSources:model.future.source==='official-plan', matches:[] });
        byBracket.get(key).matches.push(m);
      });
      byBracket.forEach(function (part) {
        futureBrackets.push(part);
      });
    });
    var reservesByCategory = new Map(), categoryOrder = [];
    function addCategory(category) {
      category = text(category);
      if (categoryOrder.indexOf(category) < 0) categoryOrder.push(category);
    }
    (model.tiebreakGroups || []).forEach(function (group) {
      var category = text(group.category);
      if (!reservesByCategory.has(category)) reservesByCategory.set(category, []);
      reservesByCategory.get(category).push(group);
      addCategory(category);
    });
    model.matches.concat(unscheduled).filter(function (m) { return m.elimination; })
      .forEach(function (m) { addCategory(m.category); });
    realBrackets.forEach(function (bucket) { addCategory(bucket.category); });
    futureBrackets.forEach(function (bucket) { addCategory(bucket.category); });
    categoryOrder.forEach(function (category) {
      var groups = reservesByCategory.get(category) || [];
      if (groups.length) {
        var slots = Math.max(1, Math.min(8, Math.ceil(groups.length / 2)));
        var rows = Array.from({ length:slots }, function () {
          return { category:category || 'Sem categoria', name:'Grupo: __________', court:'' };
        });
        pages.push(writingPage(model, 'RESERVA PARA DESEMPATES',
          (model.showCategories ? (category || 'Sem categoria') + '  |  ' : '') + 'preencher o grupo se houver empate',
          rows, 1, 1, orientation, 'tiebreak'));
      }
      var categoryBrackets = [];
      var hasRealBracket = false;
      realBrackets.forEach(function (bucket) {
        if (bucket.category === category) { categoryBrackets.push(bucket); hasRealBracket = true; }
      });
      futureBrackets.forEach(function (bucket) {
        if (bucket.category === category) categoryBrackets.push(bucket);
      });
      if (categoryBrackets.length) {
        var sheets = bracketPages(model, categoryBrackets,
          hasRealBracket ? 'Confrontos da fase em andamento' : 'ROTEIRO DA ' + (model.future.name || 'ELIMINATÓRIA'));
        pages.push.apply(pages, sheets);
      }
    });
    if (model.pending && model.pending.length) pages.push(writingPage(model, 'PENDÊNCIAS DA PROGRESSÃO',
      'Aguardando definição', model.pending.map(function (note, i) {
        return { ref:'P' + (i+1), round:'', p1:note, p2:'' };
      }), 1, 1, orientation, 'future'));
    pages.push.apply(pages, makeCallListPages(model));
    if (options.attendance) pages.push.apply(pages, makeAttendancePages(model));
    return pages;
  }
  function makeAttendancePages(model) {
    var pages = [];
    model.days.forEach(function (day) {
      var chunks = balancedChunks(attendance(model, day), 22), total = chunks.length;
      for (var i = 0; i < total; i++) pages.push(attendancePage(model, day, chunks[i], i + 1, total));
    });
    return pages;
  }
  function encodePdf(pages) {
    var objects = [null];
    function add(s) { objects.push(s); return objects.length-1; }
    var font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    var vector = binaryFromBase64(officialLogoVector);
    var officialLogo = add('<< /Type /XObject /Subtype /Form /FormType 1' +
      ' /BBox [0 0 36 36] /Resources << /ExtGState << /a0 << /CA 1 /ca 1 >> >> >>' +
      ' /Length ' + vector.length + ' >>\nstream\n' + vector + '\nendstream');
    var tree = add('');
    var pageIds = pages.map(function (page) {
      var stream = page.commands.join('\n') + '\n';
      var content = add('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
      return add('<< /Type /Page /Parent ' + tree + ' 0 R /MediaBox [0 0 ' + page.width + ' ' + page.height + '] /Resources << /Font << /F1 ' + font + ' 0 R /F2 ' + bold + ' 0 R >> /XObject << /OfficialLogo ' + officialLogo + ' 0 R >> >> /Contents ' + content + ' 0 R >>');
    });
    objects[tree] = '<< /Type /Pages /Kids [' + pageIds.map(function (id) { return id + ' 0 R'; }).join(' ') + '] /Count ' + pageIds.length + ' >>';
    var catalog = add('<< /Type /Catalog /Pages ' + tree + ' 0 R >>');
    var output = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offsets = [0];
    for (var i=1;i<objects.length;i++) {
      offsets[i] = output.length;
      output += i + ' 0 obj\n' + objects[i] + '\nendobj\n';
    }
    var start = output.length;
    output += 'xref\n0 ' + objects.length + '\n0000000000 65535 f \n';
    for (var k=1;k<objects.length;k++) output += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
    output += 'trailer\n<< /Size ' + objects.length + ' /Root ' + catalog + ' 0 R >>\nstartxref\n' + start + '\n%%EOF';
    var bytes = new Uint8Array(output.length);
    for (var b=0;b<output.length;b++) bytes[b] = output.charCodeAt(b) & 255;
    return bytes;
  }
  function stampPages(pages, generatedAt) {
    var label = documentStamp(generatedAt);
    pages.forEach(function (page) {
      page.write(label, 18, page.height - 7, 7, false, null, '0.25 0.25 0.25');
    });
    return pages;
  }
  function rosterHistoryPages(events, generatedAt) {
    if (!events.length) return [];
    var provenance = root.ScoreplaceRosterProvenance;
    var pages = [];
    for (var offset = 0; offset < events.length; offset += 24) {
      var page = pdfPage(595, 842);
      page.write('HISTÓRICO DO ELENCO', 26, 38, 16, true);
      page.write('Situação consultada em ' + documentStamp(generatedAt).replace(/^Gerado em /, ''), 26, 57, 9);
      events.slice(offset, offset + 24).forEach(function (event, index) {
        var y = 83 + index * 30;
        var kind = event.kind === 'substitution' ? 'Substituição' :
          event.kind === 'spelling' ? 'Correção de grafia' : 'Alteração de nome';
        page.write(kind + (event.group ? ' - Grupo ' + event.group : ''), 26, y, 9, true);
        page.write(event.fromName + ' para ' + event.toName, 26, y + 11, 9, false, 100);
        if (provenance) page.write(provenance.dateLabel(event.at), 26, y + 21, 7);
      });
      pages.push(page);
    }
    return pages;
  }
  function filename(model, orientation, onlyAttendance) {
    return (onlyAttendance ? 'presenca-' : 'sumula-') + model.tournament.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0,45) + (onlyAttendance ? '' : '-' + (orientation === 'portrait' ? 'vertical' : 'horizontal')) + '.pdf';
  }
  function zipFiles(files) {
    var encoder = new TextEncoder(), parts = [], directory = [], offset = 0;
    var table = Array.from({ length:256 }, function (_, n) {
      var crc = n;
      for (var i=0;i<8;i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
      return crc >>> 0;
    });
    function crc32(bytes) {
      var crc = 0xffffffff;
      for (var i=0;i<bytes.length;i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
      return (crc ^ 0xffffffff) >>> 0;
    }
    function header(length) { return new DataView(new ArrayBuffer(length)); }
    function bytesOf(view) { return new Uint8Array(view.buffer); }
    files.forEach(function (file) {
      var name = encoder.encode(file.name), data = file.bytes, crc = crc32(data);
      var local = header(30);
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
      parts.push(bytesOf(local), name, data);
      var central = header(46);
      central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true);
      central.setUint16(6, 20, true); central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true); central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true); central.setUint32(42, offset, true);
      directory.push(bytesOf(central), name);
      offset += 30 + name.length + data.length;
    });
    var directorySize = directory.reduce(function (n, part) { return n + part.length; }, 0);
    var end = header(22);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true); end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    var all = parts.concat(directory, [bytesOf(end)]), result = new Uint8Array(offset + directorySize + 22);
    var pos = 0;
    all.forEach(function (part) { result.set(part, pos); pos += part.length; });
    return result;
  }
  async function download(id, orientation, onlyAttendance) {
    var t = root._findTournamentById && root._findTournamentById(id);
    if (!t) return;
    var user = root.AppStore && root.AppStore.currentUser;
    var authorized = (typeof root._souOrganizador === 'function' ? root._souOrganizador(t)
      : !!(root.AppStore && typeof root.AppStore.isCreator === 'function' && root.AppStore.isCreator(t))) ||
      !!(user && user.uid && Array.isArray(t.arbitros) && t.arbitros.some(function (a) {
        return a && a.uid === user.uid && a.status === 'confirmed';
      }));
    if (!authorized) return;
    var list = typeof root._collectAllMatches === 'function' ? root._collectAllMatches(t) : (t.matches || []);
    var model = collect(t, list);
    if (!model.matches.length && !(model.undated || []).length &&
        !(model.future && model.future.categories && model.future.categories.some(function (b) { return b.matches.length; }))) {
      if (typeof root.showNotification === 'function') root.showNotification('Súmula indisponível', 'Não há jogos ou chave disponíveis.', 'warning');
      return;
    }
    // A chave usa sempre retrato; as demais folhas seguem a escolha do pacote.
    var both = orientation === 'both' && !onlyAttendance;
    orientation = orientation === 'portrait' ? 'portrait' : 'landscape';
    var generatedAt = new Date();
    var rosterEvents = [];
    if (root.ScoreplaceRosterProvenance) {
      try { rosterEvents = await root.ScoreplaceRosterProvenance.load(t.id, true); }
      catch (_error) {
        if (typeof root.showNotification === 'function') root.showNotification('Histórico indisponível', 'Não foi possível conferir as alterações do elenco. Tente novamente.', 'error');
        return;
      }
    }
    var makeStamped = function (direction) {
      var pages = onlyAttendance ? makeAttendancePages(model) : makePages(model, { orientation:direction });
      return encodePdf(stampPages(pages.concat(rosterHistoryPages(rosterEvents, generatedAt)), generatedAt));
    };
    var bytes = both ? zipFiles(['landscape','portrait'].map(function (direction) {
      return { name:filename(model, direction, false), bytes:makeStamped(direction) };
    })) : makeStamped(orientation);
    var name = both ? filename(model, 'landscape', false).replace(/-horizontal\.pdf$/, '-horizontal-vertical.zip')
      : filename(model, orientation, onlyAttendance);
    var url = URL.createObjectURL(new Blob([bytes], { type:both ? 'application/zip' : 'application/pdf' }));
    var anchor = document.createElement('a');
    anchor.href = url; anchor.download = name; anchor.style.display = 'none';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  root.ScoreplaceSumula = { displayNumber:displayNumber, collect:collect, attendance:attendance, callList:callList, makePages:makePages,
    makeCallListPages:makeCallListPages, makeAttendancePages:makeAttendancePages, stampPages:stampPages, encodePdf:encodePdf,
    filename:filename, zipFiles:zipFiles };
  root._downloadTournamentSumula = download;
})(typeof window !== 'undefined' ? window : globalThis);
