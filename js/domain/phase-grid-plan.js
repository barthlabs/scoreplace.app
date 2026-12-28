// Grade editável das reservas de quadra por fase. Uma reserva pode conter uma
// partida ou a série oficial de três combinações do mesmo quarteto.
(function (root) {
  'use strict';
  function minutes(value) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''))) return NaN;
    var parts = value.split(':'); return Number(parts[0]) * 60 + Number(parts[1]);
  }
  function clock(value) { return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0'); }
  function duration(tile, tournament, plan) {
    return tile.kind === 'groups' ? 3 * (Number(tournament.gameDuration) || 30) +
      (Number(tournament.callTime) || 0) + (Number(tournament.warmupTime) || 0) : Number(plan.eliminationMinutes);
  }
  function daysOf(plan, fallback) {
    var days = Array.isArray(fallback) ? fallback : (fallback ? [fallback] : []);
    if (days.length) return days;
    return plan && Array.isArray(plan.days) ? plan.days : [];
  }
  function civilDay(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value+'T00:00:00Z')) &&
      new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  }
  function absoluteDay(value) { return Date.parse(value+'T00:00:00Z')/60000; }
  function overflowDay(key,plan,days) {
    var last=days.slice().sort((a,b)=>a.day.localeCompare(b.day)).at(-1);
    if (!plan?.allowOverflow || !last || !civilDay(key) || key<=last.day || absoluteDay(key)>absoluteDay(last.day)+400*1440) return null;
    return {day:key,startTime:'00:00',endTime:'23:59',overflow:true};
  }
  function displayDays(plan,tiles,days) {
    var result=days.slice(), last=days.slice().sort((a,b)=>a.day.localeCompare(b.day)).at(-1);
    if (!plan?.allowOverflow || !last) return result;
    var end=tiles.reduce((max,t)=>Math.max(max,absoluteDay(t.day)+minutes(t.startTime)+t.duration-1),absoluteDay(last.day));
    for(var at=absoluteDay(last.day)+1440;at<=end && result.length<days.length+400;at+=1440) {
      var key=new Date(at*60000).toISOString().slice(0,10);result.push(overflowDay(key,plan,days));
    }
    return result;
  }
  function dayOf(tile, plan, days) {
    var key = tile && tile.day || plan && plan.day;
    return days.find(function (day) { return day && day.day === key; }) || overflowDay(key,plan,days);
  }
  function ordinal(tile, plan) { return String(tile.day || plan.day || '') + 'T' + tile.startTime; }
  function categoryWindowsFor(tournament,category,days) {
    var own=(tournament?.scheduleWindow?.categoryWindows || []).filter(row=>row.category===category);
    var slots=(tournament?.categorySchedule?.slots || []).filter(row=>row.category===category);
    if(!slots.length) return own;
    var selected=new Set(slots.map(row=>row.day));
    var ranges=own.length ? own.filter(row=>selected.has(row.day)) :
      (days || tournament?.scheduleWindow?.days || []).filter(day=>selected.has(day.day));
    return ranges.length ? ranges : [{day:'0000-00-00',startTime:'00:00',endTime:'00:00'}];
  }
  function categoryCourts(tournament) {
    if(tournament?.scheduleWindow?.autoCourtPriority===true)return [];
    return (tournament?.scheduleWindow?.categoryCourts || []).slice().sort((a,b)=>
      a.category<b.category ? -1 : a.category>b.category ? 1 : a.day<b.day ? -1 : a.day>b.day ? 1 : 0);
  }
  function allowedCategoryCourts(tournament,category,day) {
    return categoryCourts(tournament).find(row=>row.category===category && row.day===day)?.courts || null;
  }
  function categoryOpenings(tournament) {
    if(tournament?.scheduleWindow?.autoCourtPriority===true)return [];
    return (tournament?.scheduleWindow?.categoryOpenings || []).slice().sort((a,b)=>
      a.category<b.category ? -1 : a.category>b.category ? 1 : a.day<b.day ? -1 : a.day>b.day ? 1 : 0);
  }
  function openingPositions(jobs,opening) {
    var own=(jobs || []).filter(job=>job.category===opening.category && job.games>0 && job.optional!==true);
    if(!own.length) return [];
    var phase=Math.min(...own.map(job=>Number(job.phaseIndex || 0)));
    own=own.filter(job=>Number(job.phaseIndex || 0)===phase);
    var wave=Math.min(...own.map(job=>Number(job.wave || 0)));
    return own.filter(job=>Number(job.wave || 0)===wave).sort((a,b)=>
      Number(a.groupNumber || 0)-Number(b.groupNumber || 0) || Number(a.round || 0)-Number(b.round || 0) ||
      Number(a.sequence || 0)-Number(b.sequence || 0) || positionKey(a).localeCompare(positionKey(b)));
  }
  function openingViolations(tiles,tournament) {
    return categoryOpenings(tournament).flatMap(opening=>{
      var threshold=absoluteDay(opening.day)+minutes(opening.startTime);
      if((tiles || []).some(tile=>tile.category===opening.category &&
          absoluteDay(tile.day)+minutes(tile.startTime)<threshold))
        return [{opening:opening,reason:'antes-da-abertura'}];
      var positions=openingPositions(tiles,opening);
      if(positions.length<opening.courts.length) return [{opening:opening,reason:'sem-reservas'}];
      return positions.slice(0,opening.courts.length).flatMap((tile,index)=>
        tile.day===opening.day && tile.startTime===opening.startTime && tile.court===opening.courts[index] ? [] :
          [{opening:opening,reason:'horario-ou-quadra',position:positionKey(tile)}]);
    });
  }
  function expand(plan, tournament) {
    if (!plan || !Array.isArray(plan.blocks)) return [];
    if (plan.schema===2) {
      var alternating=alternatingKeys(plan.alternatingCategories);
      return bindAssignments(plan.blocks.map(function (block,i) {
      var tile=Object.assign({},block,{id:'p'+i,court:block.courts[0],duration:v2Duration(block,tournament || {},plan,alternating)});
      delete tile.courts;
      tile.windows=plan.schedulePolicyVersion===1 ? categoryWindowsFor(tournament,block.category,plan.days) :
        (plan.categoryPlacement==='grid' ? [] : tournament?.scheduleWindow?.categoryWindows || []).filter(row=>row.category===block.category);
      if(plan.schedulePolicyVersion===1) tile.courtPools=categoryCourts(tournament).filter(row=>row.category===block.category);
      return tile;
    }),plan.groupAssignments,plan.alternatingCategories);
    }
    var tiles = [];
    plan.blocks.forEach(function (block, bi) {
      (block.courts || []).forEach(function (court, ci) {
        var tile = { id:'b' + bi + 'c' + ci, kind:block.kind, category:block.category,
          day:block.day || plan.day, startTime:block.startTime, court:Number(court), round:Number(block.round) || 0,
          groupNumber:block.kind === 'groups' ? Number(block.groupStart) + ci : 0 };
        tile.duration = duration(tile, tournament || {}, plan);
        tiles.push(tile);
      });
    });
    return tiles;
  }
  function stageKey(tile) { return tile.kind + '\u0000' + tile.category; }
  function expectedSignatures(categories) {
    var result = [];
    (categories || []).forEach(function (cat) {
      var count = Number(cat.groups), size = 1;
      for (var group = 1; group <= count; group++) result.push('groups|' + cat.name + '|0|' + group);
      while (size * 2 <= count) size *= 2;
      var rounds = [];
      if (count > size) rounds.push(count - size);
      for (var pairs = size / 2; pairs >= 2; pairs /= 2) rounds.push(pairs);
      rounds.push(count >= 4 ? 2 : 1);
      rounds.forEach(function (matches, index) {
        for (var match = 0; match < matches; match++) result.push('elimination|' + cat.name + '|' + (index + 1) + '|0');
      });
    });
    return result.sort();
  }
  function signatures(tiles) {
    return tiles.map(function (tile) { return [tile.kind, tile.category, tile.round, tile.groupNumber].join('|'); }).sort();
  }
  function groupLabel(tile) {
    if (tile.kind !== 'groups') return '';
    var number = Number(tile.groupNumber), letter = String.fromCharCode(64 + number);
    var tier = /diamante/i.test(tile.category) ? '1' : /ouro/i.test(tile.category) ? '2' : /prata/i.test(tile.category) ? '3' : '';
    return number >= 1 && number <= 26 ? letter + tier : 'Grupo ' + number;
  }
  function numbered(tiles, plan) {
    var result = {}, next = 1;
    // Na grade de categorias, o número técnico fecha todos os grupos e a chave
    // da categoria antes de avançar para a próxima. O horário pode continuar
    // intercalado entre quadras sem quebrar a sequência dos jogos.
    var byCategory = plan && plan.schema === 2 && plan.categoryPlacement === 'grid';
    var categories = new Map();
    if (byCategory) (plan.blocks || []).forEach(function (block) {
      if (block.category && !categories.has(block.category)) categories.set(block.category, categories.size);
    });
    tiles.slice().sort(function (a, b) {
      if (byCategory) {
        var category = (categories.get(a.category) ?? Infinity) - (categories.get(b.category) ?? Infinity);
        if (category) return category;
        var stage = (a.kind === 'groups' ? 0 : 1) - (b.kind === 'groups' ? 0 : 1);
        if (stage) return stage;
        if (a.kind === 'groups') {
          var group = Number(a.groupNumber || 0) - Number(b.groupNumber || 0);
          if (group) return group;
        } else {
          var round = Number(a.round || 0) - Number(b.round || 0);
          if (round) return round;
          var third = Number(!!b.isThirdPlace || b.bracket === 'thirdplace') -
            Number(!!a.isThirdPlace || a.bracket === 'thirdplace');
          if (third) return third;
        }
      }
      return ordinal(a, plan).localeCompare(ordinal(b, plan)) || a.court - b.court || a.id.localeCompare(b.id);
    }).forEach(function (tile) {
      result[tile.id] = next;
      next += plan.schema===2 ? tile.games : tile.kind === 'groups' ? 3 : 1;
    });
    return result;
  }
  function gameStarts(tile, tournament) {
    var first = minutes(tile.startTime);
    if (tile.games===1 || tile.kind !== 'groups') return [first];
    if (tile.games === 3) {
      var playMinutes=matchMinutes(tournament,tile.phaseIndex), setup=tile.duration - 3 * playMinutes;
      return [first,first+setup+playMinutes,first+setup+2*playMinutes];
    }
    var play = Number(tournament.gameDuration) || 30;
    var preparation = (Number(tournament.callTime) || 0) + (Number(tournament.warmupTime) || 0);
    return [first, first + preparation + play, first + preparation + 2 * play];
  }
  function eliminationLabels(tiles) {
    var result = {}, categories = {};
    tiles.filter(function (tile) { return tile.kind === 'elimination'; }).forEach(function (tile) {
      var rounds = categories[tile.category] || (categories[tile.category] = {});
      (rounds[tile.round] || (rounds[tile.round] = [])).push(tile);
    });
    Object.keys(categories).forEach(function (category) {
      var rounds = categories[category], order = Object.keys(rounds).map(Number).sort(function (a, b) { return a - b; });
      order.forEach(function (round, index) {
        var remaining = order.length - index - 1;
        var name = remaining === 1 ? 'Semifinais' : remaining === 2 ? 'Quartas de final' :
          remaining === 3 ? 'Oitavas de final' : remaining === 4 ? '16 avos de final' : 'Eliminatórias';
        rounds[round].sort(function (a, b) {
          return a.day.localeCompare(b.day) || minutes(a.startTime) - minutes(b.startTime) ||
            a.court - b.court || a.id.localeCompare(b.id);
        }).forEach(function (tile, matchIndex) {
          result[tile.id] = remaining === 0 ? (matchIndex === 0 ? 'Final' :
            matchIndex === 1 ? '3º lugar' : 'Decisão') : name;
        });
      });
    });
    tiles.forEach(function(tile){if(tile.display?.stage) result[tile.id]=tile.display.stage;});
    return result;
  }
  function describeProjectedTiles(t,tiles,context) {
    var descriptions=new Map(project(t,context).jobs.map(job=>[positionKey(job),job.display]));
    return tiles.map(tile=>Object.assign({},tile,{display:descriptions.get(positionKey(tile))}));
  }
  function matchupSides(tile,tiles,plan) {
    if(!tile.display?.sources?.some(Boolean)) return [];
    var byPosition=new Map(tiles.map(other=>[positionKey(other),other]));
    var numbers=plan ? numbered(tiles,plan) : {};
    function sourceLabel(source) {
      if(!source) return 'A definir';
      if(source.groupNumber) {
        var row=tiles.find(other=>other.kind==='groups' && other.phaseIndex===tile.phaseIndex-1 && other.category===tile.category && other.groupNumber===source.groupNumber);
        var code=row?.assignment?.label || groupCode(tile.category,source.groupNumber);
        if(source.ranks.join(',')==='1,2') return 'Vencedor do grupo '+code;
        if(source.ranks.join(',')==='3,4') return '3º/4º do grupo '+code;
        return source.ranks.map(rank=>rank+'º').join('+')+' · '+code;
      }
      var previous=byPosition.get(source.position);
      if(previous && numbers[previous.id]) return (source.outcome==='winner'?'Vencedor':'Perdedor')+' do jogo '+numbers[previous.id];
      return (source.outcome==='winner'?'Vencedor':'Perdedor')+' da '+(previous?.display?.stage || 'partida')+' '+(previous?.sequence || '');
    }
    return tile.display.sources.map(sourceLabel);
  }
  function matchupLabel(tile,tiles,plan) {
    return matchupSides(tile,tiles,plan).join(' × ');
  }
  function groupCode(category,number) {
    var code=String(category || '').match(/(?:^|[\s(\[])([A-Za-z])(?:[)\]]|$)$/);
    return (code ? code[1].toUpperCase() : (category || 'Grupo')+' ')+number;
  }
  function outsideWindow(tile, day) {
    var at = minutes(tile && tile.startTime), start = minutes(day && day.startTime), end = minutes(day && day.endTime);
    return !!day?.overflow || !Number.isFinite(at) || !Number.isFinite(start) || !Number.isFinite(end) ||
      at < start || at + Number(tile.duration) > end;
  }
  function overlapIds(tiles, plan) {
    var ids = new Set(), lanes = {};
    tiles.forEach(function (tile) {
      var key = tile.court;
      var lane = lanes[key] || (lanes[key] = []);
      var start = absoluteDay(tile.day || plan.day)+minutes(tile.startTime), end = start + tile.duration;
      lane.forEach(function (other) {
        if (start < other.end && end > other.start) { ids.add(tile.id); ids.add(other.id); }
      });
      lane.push({ id:tile.id, start:start, end:end });
    });
    return ids;
  }
  function validate(tiles, plan, day, options) {
    if (!Array.isArray(tiles) || !tiles.length || !plan) return 'Grade vazia.';
    var days = daysOf(plan, day);
    if (!days.length || days.some(function (d) {
      return !/^\d{4}-\d{2}-\d{2}$/.test(d.day || '') || !Number.isFinite(minutes(d.startTime)) ||
        !Number.isFinite(minutes(d.endTime)) || minutes(d.endTime) <= minutes(d.startTime);
    })) return 'Defina os dias de jogo com início e fim válidos.';
    if (plan.schema===2) return validateReservations(tiles,plan,days);
    var byCourt = {}, byStage = {}, groupNumbers = {};
    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i], dayForTile = dayOf(tile, plan, days), at = minutes(tile.startTime), finish = at + tile.duration;
      var start = minutes(dayForTile && dayForTile.startTime), end = minutes(dayForTile && dayForTile.endTime);
      if (!Number.isInteger(tile.court) || tile.court < 1 || tile.court > Number(plan.courts) ||
          !dayForTile || !Number.isFinite(at) || at < start ||
          ((!options || options.allowOverflow !== true) && finish > end) ||
          !Number.isFinite(tile.duration) || tile.duration <= 0)
        return 'Um bloco está fora do horário ou da quadra disponível.';
      var occupied = byCourt[dayForTile.day + ':' + tile.court] || (byCourt[dayForTile.day + ':' + tile.court] = []);
      if (occupied.some(function (slot) { return at < slot.end && finish > slot.start; }))
        return 'Dois blocos ocupam a mesma quadra no mesmo horário.';
      occupied.push({ start:at, end:finish });
      var abs = Date.parse(dayForTile.day + 'T00:00:00Z') / 60000 + at;
      var key = stageKey(tile), stage = byStage[key] || (byStage[key] = { first:abs, last:abs + tile.duration, rounds:{} });
      stage.first = Math.min(stage.first, abs); stage.last = Math.max(stage.last, abs + tile.duration);
      if (tile.kind === 'groups') {
        if (!Number.isInteger(tile.groupNumber) || tile.groupNumber < 1 || groupNumbers[key + tile.groupNumber])
          return 'Há grupo repetido ou ausente na grade.';
        groupNumbers[key + tile.groupNumber] = true;
      } else {
        if (!Number.isInteger(tile.round) || tile.round < 1) return 'Rodada eliminatória inválida.';
        var round = stage.rounds[tile.round] || (stage.rounds[tile.round] = { first:abs, last:abs + tile.duration });
        round.first = Math.min(round.first, abs); round.last = Math.max(round.last, abs + tile.duration);
      }
    }
    for (var sk in byStage) {
      var stage = byStage[sk];
      if (!sk.startsWith('elimination\u0000')) continue;
      var cat = sk.slice('elimination\u0000'.length), groups = byStage['groups\u0000' + cat];
      if (groups && groups.last > stage.first) return 'A eliminatória começa antes de concluir a classificatória da categoria.';
      var rounds = Object.keys(stage.rounds).map(Number).sort(function (a, b) { return a - b; });
      for (var ri = 1; ri < rounds.length; ri++) if (stage.rounds[rounds[ri - 1]].last > stage.rounds[rounds[ri]].first)
        return 'Uma rodada eliminatória começa antes de terminar a anterior.';
    }
    return null;
  }
  function move(tiles, id, court, startTime, plan, day, targetDay, targetId) {
    var next = tiles.map(function (tile) { return Object.assign({}, tile, { court:Number(tile.court) }); });
    var target = next.find(function (tile) { return tile.id === id; });
    if (!target) return { error:'Bloco não encontrado.' };
    var days = daysOf(plan, day), destination = targetDay || target.day || plan.day;
    var at = minutes(startTime);
    if (!Number.isInteger(Number(court)) || Number(court) < 1 || Number(court) > Number(plan.courts) ||
        !Number.isFinite(at) || !dayOf({day:destination},plan,days) || at<minutes(dayOf({day:destination},plan,days).startTime))
      return { error:'Escolha uma quadra e um horário válidos.' };
    var original = { court:target.court, startTime:target.startTime, day:target.day || plan.day };
    var lane = next.filter(function (tile) { return tile.id !== id && (tile.day || plan.day) === destination && Number(tile.court) === Number(court); });
    var occupant = targetId ? lane.find(function (tile) { return tile.id === targetId; }) : null;
    if (targetId && !occupant) return { error:'Solte sobre um bloco da quadra escolhida.' };
    if (!occupant) occupant = lane.find(function (tile) {
      var start = minutes(tile.startTime);
      return at >= start && at < start + tile.duration;
    });
    if (!occupant) {
      var overlapping = lane.filter(function (tile) {
        var start = minutes(tile.startTime);
        return at < start + tile.duration && at + target.duration > start;
      });
      if (overlapping.length === 1) occupant = overlapping[0];
    }
    if (occupant) {
      target.court = occupant.court; target.startTime = occupant.startTime; target.day = occupant.day || plan.day;
      occupant.court = original.court; occupant.startTime = original.startTime; occupant.day = original.day;
    } else {
      target.court = Number(court); target.startTime = startTime; target.day = destination;
    }
    var error = validate(next, plan, days);
    if (error) return { error:'Posição não aplicada: ' + error + ' Solte em outra vaga válida.' };
    return { tiles:next, swapped:occupant && occupant.id || null, shifted:[] };
  }
  function toPlan(plan, tiles) {
    var next = Object.assign({}, plan);
    next.blocks = tiles.slice().sort(function (a, b) {
      return ordinal(a, plan).localeCompare(ordinal(b, plan)) || a.court - b.court || a.id.localeCompare(b.id);
    }).map(function (tile) {
      if (plan.schema===2) {
        var position=Object.assign({},tile,{courts:[tile.court]});
      ['id','court','duration','matchIds','windows','assignment','display','preferredAt','exactAt','timingLimits','allowedCourts','courtPools','openingAt','openingCourt','notBeforeOpeningAt','schedulePriority','maxConcurrentCourts'].forEach(k=>delete position[k]);
        return position;
      }
      var block = { kind:tile.kind, category:tile.category, day:tile.day || plan.day,
        startTime:tile.startTime, courts:[tile.court] };
      if (tile.kind === 'groups') block.groupStart = tile.groupNumber;
      else block.round = tile.round;
      return block;
    });
    return next;
  }
  function preset(tiles, plan, day, mode) {
    if (mode !== 'compact' && mode !== 'spread') return { error:'Modo de distribuição inválido.' };
    var days = daysOf(plan, day).slice().sort(function (a, b) { return a.day.localeCompare(b.day); });
    if (!days.length) return { error:'Defina os dias do torneio.' };
    if (plan.schema===2) return arrange(tiles,days,plan.courts,mode==='spread',plan.allowOverflow===true);
    function absolute(tile) {
      var key = tile.day || plan.day;
      return Date.parse(key + 'T00:00:00Z') / 60000 + minutes(tile.startTime);
    }
    var original = tiles.map(function (tile) { return Object.assign({}, tile); });
    var keys = [], ranges = {}, baseline = {}, dependencies = {};
    original.forEach(function (tile) {
      var key = stageKey(tile), at = absolute(tile), finish = at + tile.duration;
      if (!ranges[key]) { keys.push(key); ranges[key] = { first:at, last:finish }; }
      ranges[key].first = Math.min(ranges[key].first, at);
      ranges[key].last = Math.max(ranges[key].last, finish);
    });
    (plan.blocks || []).forEach(function (block, index) {
      var tile = original.find(function (candidate) { return candidate.id === 'b' + index + 'c0'; });
      if (!tile) return;
      var key = stageKey(tile), at = Date.parse((block.day || plan.day) + 'T00:00:00Z') / 60000 + minutes(block.startTime);
      if (!baseline[key]) baseline[key] = { first:at, last:at + tile.duration };
      baseline[key].first = Math.min(baseline[key].first, at);
      baseline[key].last = Math.max(baseline[key].last, at + tile.duration);
    });
    keys.sort(function (a, b) {
      return (baseline[a] || ranges[a]).first - (baseline[b] || ranges[b]).first || a.localeCompare(b);
    });
    keys.forEach(function (key) {
      // Concentrar recupera a ordem das etapas da grade salva. Espalhar
      // alterna categorias, mas nunca inicia a eliminatória antes da
      // classificatória da própria categoria.
      dependencies[key] = mode === 'compact' ? keys.filter(function (other) {
        return other !== key && (baseline[other] || ranges[other]).last <= (baseline[key] || ranges[key]).first;
      }) : key.startsWith('elimination\u0000') && ranges['groups\u0000' + key.slice('elimination\u0000'.length)] ?
        ['groups\u0000' + key.slice('elimination\u0000'.length)] : [];
    });
    var pending = original.slice().sort(function (a, b) {
      return keys.indexOf(stageKey(a)) - keys.indexOf(stageKey(b)) || a.round - b.round ||
        a.groupNumber - b.groupNumber || a.court - b.court || a.id.localeCompare(b.id);
    });
    var placed = [], courtUntil = {};
    var spreadCursor = 0;
    for (var di = 0; di < days.length && pending.length; di++) {
      var currentDay = days[di], origin = Date.parse(currentDay.day + 'T00:00:00Z') / 60000;
      var start = minutes(currentDay.startTime), end = minutes(currentDay.endTime);
      for (var minute = start; minute < end && pending.length; minute += 5) {
        var at = origin + minute;
        for (var court = 1; court <= Number(plan.courts); court++) {
          var courtKey = currentDay.day + ':' + court;
          if ((courtUntil[courtKey] || origin + start) > at) continue;
          var ready = pending.filter(function (tile) {
            var key = stageKey(tile);
            if (minute + tile.duration > end) return false;
            if (dependencies[key].some(function (before) {
              return pending.some(function (p) { return stageKey(p) === before; }) ||
                placed.some(function (p) { return stageKey(p) === before && p.finish > at; });
            })) return false;
            if (tile.kind === 'elimination' && placed.some(function (p) {
              return stageKey(p) === key && p.round < tile.round && p.finish > at;
            })) return false;
            return tile.kind !== 'elimination' || !pending.some(function (p) {
              return stageKey(p) === key && p.round < tile.round;
            });
          });
          if (!ready.length) continue;
          var chosen;
          if (mode === 'spread') {
            var availableKeys = keys.filter(function (key) { return ready.some(function (tile) { return stageKey(tile) === key; }); });
            var chosenKey = availableKeys[spreadCursor % availableKeys.length];
            chosen = ready.find(function (tile) { return stageKey(tile) === chosenKey; });
            spreadCursor++;
          } else chosen = ready[0];
          chosen.day = currentDay.day; chosen.court = court; chosen.startTime = clock(minute);
          placed.push(Object.assign({ finish:at + chosen.duration }, chosen));
          courtUntil[courtKey] = at + chosen.duration;
          pending.splice(pending.indexOf(chosen), 1);
        }
      }
    }
    if (pending.length) return { error:'Esta distribuição ultrapassa os dias disponíveis. Amplie o horário ou reorganize a grade.' };
    var result = placed.map(function (tile) { delete tile.finish; return tile; });
    var error = validate(result, plan, days);
    return error ? { error:error } : { tiles:result };
  }
  // Proposta para Rei/Rainha: quatro atletas por grupo, três jogos na mesma quadra.
  // A agenda é montada em passos de cinco minutos, respeitando quadras e fases.
  function suggest(spec) {
    var days = (spec.days || []).slice().sort(function (a, b) { return a.day.localeCompare(b.day); });
    var courts = Number(spec.courts), play = Number(spec.gameDuration),
      call = Number(spec.callTime), warmup = Number(spec.warmupTime), eliminationPlay = Number(spec.eliminationPlayMinutes);
    if (!days.length || !Number.isInteger(courts) || courts < 1 || !Number.isInteger(play) || play < 1 ||
        !Number.isInteger(call) || call < 0 || !Number.isInteger(warmup) || warmup < 0 ||
        !Number.isInteger(eliminationPlay) || eliminationPlay < 1)
      return { error:'Defina dias, quadras e durações válidos antes de gerar a grade.' };
    var categories = spec.categories || [];
    if (!categories.length || categories.some(function (cat) {
      return !cat.name || !Number.isInteger(cat.groups) || cat.groups < 2 || cat.groups > 32;
    })) return { error:'Informe vagas de quatro atletas por grupo, com ao menos dois grupos por categoria.' };
    var groupDuration = 3 * play + call + warmup, eliminationDuration = eliminationPlay + call + warmup;
    var jobs = [], stages = {}, stageOrder = [];
    function addStage(key, kind, category, round, count, priority) {
      var stage = { key:key, kind:kind, category:category, round:round, count:count,
        remaining:count, finish:0, priority:priority };
      stages[key] = stage; stageOrder.push(stage);
      for (var i = 0; i < count; i++) jobs.push({ id:key + ':' + i, stage:key, index:i,
        kind:kind, category:category, round:round, groupNumber:kind === 'groups' ? i + 1 : 0,
        duration:kind === 'groups' ? groupDuration : eliminationDuration });
    }
    categories.forEach(function (cat, ci) {
      addStage('g' + ci, 'groups', cat.name, 0, cat.groups, ci < 2 ? ci : 100 + ci);
      var size = 1; while (size * 2 <= cat.groups) size *= 2;
      var counts = [];
      if (cat.groups > size) counts.push(cat.groups - size);
      for (var pairs = size / 2; pairs >= 2; pairs /= 2) counts.push(pairs);
      counts.push(cat.groups >= 4 ? 2 : 1); // final e 3º lugar, se houver quatro duplas
      counts.forEach(function (count, roundIndex) {
        addStage('e' + ci + ':' + (roundIndex + 1), 'elimination', cat.name,
          roundIndex + 1, count, ci < 2 ? 10 + ci : 200 + ci);
      });
    });
    function ready(job, at) {
      var ci = categories.findIndex(function (cat) { return cat.name === job.category; });
      if (job.kind === 'groups') {
        if (ci === 0) return true;
        var prev = stages['g' + (ci - 1)];
        if (prev.remaining || prev.finish > at) return false;
        if (ci >= 2) {
          // A categoria seguinte entra quando a primeira rodada eliminatória
          // das anteriores liberou quadras; as demais decisões podem coexistir.
          for (var prior = 0; prior < ci; prior++) {
            var firstElimination = stages['e' + prior + ':1'];
            if (firstElimination && (firstElimination.remaining || firstElimination.finish > at)) return false;
          }
        }
        return true;
      }
      var groups = stages['g' + ci];
      if (groups.remaining || groups.finish > at) return false;
      if (ci < 2 && categories.length > 1) {
        var second = stages.g1;
        if (second.remaining || second.finish > at) return false;
      }
      if (job.round === 1) return true;
      var previous = stages['e' + ci + ':' + (job.round - 1)];
      return previous.remaining === 0 && previous.finish <= at;
    }
    var tiles = [], busy = {};
    days.forEach(function (day) {
      var start = minutes(day.startTime), end = minutes(day.endTime);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
      var dayBase = Date.parse(day.day + 'T00:00:00Z') / 60000;
      for (var minute = start; minute < end && jobs.length; minute += 5) {
        var at = dayBase + minute;
        for (var court = 1; court <= courts; court++) {
          var lane = day.day + ':' + court;
          if ((busy[lane] || 0) > at) continue;
          var available = jobs.filter(function (job) {
            return minute + job.duration <= end && ready(job, at);
          }).sort(function (a, b) {
            return stages[a.stage].priority - stages[b.stage].priority ||
              a.round - b.round || a.index - b.index;
          });
          if (!available.length) continue;
          var job = available[0], stage = stages[job.stage];
          jobs.splice(jobs.indexOf(job), 1);
          stage.remaining--; stage.finish = Math.max(stage.finish, at + job.duration);
          busy[lane] = at + job.duration;
          tiles.push({ id:job.id, kind:job.kind, category:job.category, round:job.round,
            groupNumber:job.groupNumber, day:day.day, court:court, startTime:clock(minute), duration:job.duration });
        }
      }
    });
    if (jobs.length) return { error:'A programação precisa de mais tempo ou mais quadras: faltam ' +
      jobs.length + ' blocos. Amplie a janela de jogos para gerar uma proposta sem sobreposição.' };
    var plan = { schema:1, day:days[0].day, days:days, courts:courts,
      eliminationMinutes:eliminationDuration, eliminationPlayMinutes:eliminationPlay,
      totalGames:tiles.reduce(function (sum, tile) { return sum + (tile.kind === 'groups' ? 3 : 1); }, 0) };
    var error = validate(tiles, plan, days);
    return error ? { error:error } : { plan:toPlan(plan, tiles), tiles:tiles };
  }
  // A posição de uma reserva vem dos eixos esportivos. IDs, nomes e o resultado
  // hipotético da projeção nunca são parte da configuração gravada.
  function positionKey(tile) {
    return JSON.stringify([tile.phaseIndex,tile.category,tile.bracket,tile.groupNumber,tile.round,tile.sequence,tile.requiredDay || '']);
  }
  function memberKeys(match) {
    var keys = [];
    [1,2].forEach(function (side) {
      var names=match['team'+side] || [], ids=match['team'+side+'Uids'] || [], slots=match['team'+side+'SlotIds'] || [];
      if (!names.length && !ids.length && !slots.length) {
        var person=match['p'+side+'Uid'] || match['p'+side];
        if(person && person!=='TBD' && person!=='BYE') keys.push(String(person));
      }
      for (var i=0;i<Math.max(names.length,ids.length,slots.length);i++)
        if (ids[i] || slots[i] || names[i]) keys.push(String(ids[i] || slots[i] || names[i]));
    });
    return keys;
  }
  function technicalPositions(t, list, context, origins) {
    var groups=new Map(), byId=new Map(), jobs=[], fields=new Map();
    var real=(list || []).filter(function (m) {
      if (!m || m.id == null || m.isSitOut || m.isTieBreak || m.isBye || (context._isByeMatch && context._isByeMatch(m)) || byId.has(m.id)) return false;
      byId.set(m.id,m);return true;
    });
    var wave=new Map(), predecessors=new Map();
    real.forEach(m=>[m.nextMatchId,m.loserMatchId,m.loserNextMatchId].filter(Boolean).forEach(id=>{
      if (!predecessors.has(id)) predecessors.set(id,[]);
      predecessors.get(id).push(m.id);
    }));
    real.filter(m=>m.isExtra && m.bracket==='grand').forEach(m=>{
      var previous=real.find(other=>other.bracket==='grand' && !other.isExtra && String(other.id)+'-EXTRA'===String(m.id));
      if (previous) predecessors.set(m.id,[previous.id]);
    });
    function depth(id,visiting) {
      if (wave.has(id)) return wave.get(id);
      if (visiting.has(id)) throw new Error('A chave contém uma dependência circular.');
      visiting.add(id);
      var d=1+(predecessors.get(id)||[]).reduce((n,p)=>Math.max(n,depth(p,visiting)),0);
      visiting.delete(id);wave.set(id,d);return d;
    }
    real.forEach(function (m) {
      var phaseIndex=Number(m.phaseIndex) || 0, phase=t.phases[phaseIndex], isGroup=phase?.kind==='classification';
      var category=String(m.category || m.team1Obj?.category || (t.combinedCategories?.length===1 ? t.combinedCategories[0] : '') || '');
      var bracket=m.bracket || (isGroup ? 'league' : 'main');
      var groupNumber=isGroup ? 1+Number(m.groupIdx ?? m.monarchGroup ?? 0) : 0;
      // No rodízio independente o monarchGroup operacional identifica a partida.
      // O grupo esportivo e a rodada vêm de groupIdx/round.
      if (m.isMonarch && phase?.classification?.partnerRotation !== 'groups' && m.groupIdx==null &&
          (t.superEight || phase.superEight)) groupNumber=1;
      var round=Math.max(1,Number(m.round) || Number(m.roundIndex || 0)+1);
      var stage=isGroup ? round : Math.max(depth(m.id,new Set()),round);
      var field={phaseIndex:phaseIndex,kind:isGroup?'groups':'elimination',category:category,groupNumber:groupNumber,
        bracket:bracket,round:round,wave:stage};
      var key=JSON.stringify([phaseIndex,category,bracket,groupNumber,round,m.requiredDay || '']);
      fields.set(key,field);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(m);
    });
    groups.forEach(function (items,key) {
      var base=fields.get(key);
      items.sort((a,b)=>String(a.id).localeCompare(String(b.id),'en',{numeric:true}));
      var quartet=items.length===3 && items.every(m=>m.isMonarch && (m.rotationSeries || !t.phases[base.phaseIndex]?.classification?.partnerRotation));
      if (quartet) {
        var roster=memberKeys(items[0]).sort().join('\0');
        var partitions=new Set(items.map(m=>{
          var members=memberKeys(m);
          return JSON.stringify([members.slice(0,2).sort(),members.slice(2).sort()].sort());
        }));
        quartet=new Set(memberKeys(items[0])).size===4 && partitions.size===3 && items.every(m=>memberKeys(m).sort().join('\0')===roster);
      }
      var waves=[];
      (quartet?[items]:items.map(m=>[m])).forEach(function (part,sequence) {
        var job=Object.assign({},base,{sequence:sequence+1,games:part.length,matchIds:part.map(m=>String(m.id))});
        if (base.kind!=='groups') job.wave=Math.max(depth(part[0].id,new Set()),job.round);
        if (base.kind==='groups') {
          var people=memberKeys(part[0]);
          var batch=waves.findIndex(used=>people.every(person=>!used.has(person)));
          if (batch<0) {batch=waves.length;waves.push(new Set());}
          people.forEach(person=>waves[batch].add(person));
          job.wave=base.wave;
          if (batch) job.wave+=batch/(items.length+1);
        }
        if (base.phaseIndex>0 && canInterleave(t)) job.categoryAdvance=true;
        if (part[0].requiredDay) job.requiredDay=part[0].requiredDay;
        if (part.every(m=>m.condicional===true || m.conditional===true || (m.bracket==='grand' && m.isExtra))) job.optional=true;
        jobs.push(job);
      });
    });
    var jobByMatch=new Map();
    jobs.forEach(job=>job.matchIds.forEach(id=>jobByMatch.set(id,job)));
    jobs.filter(job=>job.kind==='elimination').forEach(function(job) {
      var m=byId.get(job.matchIds[0]);
      var peers=jobs.filter(other=>other.phaseIndex===job.phaseIndex && other.category===job.category && other.bracket===job.bracket);
      var last=Math.max(...peers.map(other=>other.round));
      var stage=m.isThirdPlace ? '3º lugar' : job.round===last ? 'Final' :
        job.round===last-1 ? 'Semifinal' : job.round===last-2 ? 'Quartas de final' : 'Eliminatória';
      job.display={stage:stage,sources:[null,null]};
      [1,2].forEach(function(side) {
        var team=m['team'+side+'Obj'];
        var ids=m['team'+side+'Uids'] || team?.participants?.map(p=>p.uid) || [];
        var rows=ids.map(id=>origins?.get(JSON.stringify([job.category,String(id)]))).filter(Boolean);
        if(rows.length===ids.length && rows.length && rows.every(row=>row.groupNumber===rows[0].groupNumber))
          job.display.sources[side-1]={category:job.category,groupNumber:rows[0].groupNumber,ranks:rows.map(row=>row.rank).sort((a,b)=>a-b)};
        if(job.display.sources[side-1]) return;
        var slot='p'+side;
        var before=real.find(other=>other.nextMatchId===m.id && other.nextSlot===slot ||
          (other.loserNextMatchId || other.loserMatchId)===m.id && (other.loserNextSlot || other.loserSlot)===slot);
        var previous=before && jobByMatch.get(String(before.id));
        if(previous) job.display.sources[side-1]={outcome:before.nextMatchId===m.id?'winner':'loser',position:positionKey(previous)};
      });
    });
    return jobs;
  }
  function project(tournament,context) {
    var ctx=context || root, engine=ctx._phasesEngine, format=ctx.FORMAT2;
    if (!engine || !format || !tournament) throw new Error('Defina o formato da fase antes de gerar a grade.');
    var cats=tournament.combinedCategories?.length ? tournament.combinedCategories.slice() : [''];
    var fmt=tournament.fmt2 || format.configFromTournament(tournament,tournament.sport);
    var compiled=format.compileToPhases(fmt,{sport:tournament.sport,categories:cats.filter(Boolean),population:category=>ctx.ScoreplaceSuperEight?.categoryPopulation(tournament,category) || Number(tournament.maxParticipantsByCategory?.[category] || tournament.maxParticipantsPerCategory || tournament.maxParticipants) || 0});
    var phases=compiled.phases.map(function (phase,i) {
      var saved=tournament.phases?.[i];
      if (!saved || saved.kind!==phase.kind) return phase;
      return Object.assign({},phase,{scoring:phase.scoring || saved.scoring,gameDuration:saved.gameDuration});
    }), first=phases[0], roster=[], units=[], capacities=[];
    var t=Object.assign({},tournament,compiled.topLevel,{phases:phases,fmt2:compiled.cfg,combinedCategories:cats.filter(Boolean),
      scheduleWindow:{interleavedPlan:{schema:2}},participants:roster,rounds:[],groups:[],matches:[],standings:[],checkedIn:{},absent:{},
      currentPhaseIndex:0,status:'closed',phaseCategoryMaterialized:{},_phaseMaterialized:0});
    var tc=compiled.cfg.teamCompetition, pairDays=new Map((tc?.schedule?.pairDayAssignments || []).map(row=>[row.fixedPairId,row.day]));
    function completeBracket(built, phaseIndex) {
      if (built.needsDoubleElim && ctx._buildDoubleElimBracket) {
        var parts=phaseIndex && cats.length>1 ? (built.categoryBuilds || []).filter(part=>part.built?.needsDoubleElim) : [];
        if (parts.length) parts.forEach(part=>ctx._buildDoubleElimBracket(t,{phaseIndex,category:part.category}));
        else ctx._buildDoubleElimBracket(t,{phaseIndex});
      }
      if (built.needsRepechageDoubleElim && ctx._buildRepechageDoubleElim) {
        var metas=built.repMetaByCat?.length ? built.repMetaByCat : [built.repMeta];
        metas.forEach(meta=>ctx._buildRepechageDoubleElim(t,meta,{phaseIndex}));
      }
    }
    cats.forEach(function (cat,ci) {
      var n=Number(tournament.maxParticipantsByCategory?.[cat] || tournament.maxParticipantsPerCategory ||
          (cats.length===1 ? tournament.maxParticipants : 0)) || ctx.ScoreplaceSuperEight?.categoryPopulation(tournament,cat);
      if (!Number.isSafeInteger(n) || n<2 || n>2048) throw new Error('Informe a quantidade de pessoas de '+(cat || 'classificação geral')+'.');
      if (roster.length+n>4096) throw new Error('A grade ultrapassa o limite de 400 posições.');
      var fixed=fmt.disputa==='dupla' && (first.kind==='elimination' || first.fixedPairs) && !first.reiRainha && !first.superEight;
      if (fixed && n%2) throw new Error('O número de pessoas precisa formar duplas completas em '+(cat||'classificação geral')+'.');
      capacities.push(n);
      var categoryId=(tournament.categoryDefinitions || []).find(d=>d.label===cat)?.id;
      var datedPairs=(tc?.schedule?.rosterSnapshot || []).filter(row=>row.categoryId===categoryId);
      var dayCounts=new Map();
      for (var i=0;i<n;i++) {
        var name='Vaga '+ci+'-'+i,person={uid:'grid-'+ci+'-'+i,name:name,displayName:name,category:cat,categories:cat?[cat]:[],ligaActive:true};
        roster.push(person);
        if (!fixed) units.push(person);
        else if (i%2) {
          var p=roster[roster.length-2];
          var team={name:p.name+' / '+name,displayName:p.name+' / '+name,p1Name:p.name,p2Name:name,p1Uid:p.uid,p2Uid:person.uid,
            category:cat,categories:cat?[cat]:[],participants:[p,person]};
          if (tc?.enabled && tc.teamCount) {
            var position=Math.floor(i/2), pair=datedPairs[position], day=pairDays.get(pair?.fixedPairId);
            if (day) {
              team.competitionPlayDay=day;
              position=dayCounts.get(day)||0;dayCounts.set(day,position+1);
            }
            team.fixedPairId='grid-pair-'+ci+'-'+i;
            team.competitionTeamId='team-'+(position%tc.teamCount);
          }
          units.push(team);
        }
      }
    });
    var officialGroups = first.kind==='classification' && (first.reiRainha || first.classification?.partnerRotation==='groups')
      ? ctx._officialOpeningGroups?.(t) : null;
    if (officialGroups && Object.keys(officialGroups).length) {
      // A projeção usa vagas sintéticas. O sorteio real continua validando os
      // nomes do elenco oficial; aqui preservamos as posições dos quartetos.
      Object.keys(officialGroups).forEach(function (category) {
        if (!cats.includes(category)) throw new Error('Categoria oficial sem vagas na grade: '+category+'.');
      });
      t.officialGroupsByCategory = Object.fromEntries(cats.map(function (category) {
        var rows = officialGroups[category];
        var people = roster.filter(person=>person.category===category);
        if (!Array.isArray(rows) || rows.some(group=>group.length!==4) || rows.length*4!==people.length) {
          throw new Error('Confira os quartetos oficiais e as vagas de '+(category || 'Classificação geral')+'.');
        }
        return [category,rows.map((group,index)=>group.map((_,position)=>people[index*4+position].displayName))];
      }));
    }
    t.participants=units;
    var cfg=ctx._buildPhase0Cfg(t);
    cfg.maxDrawOperations=400;
    if (cfg.classification?.structure==='groups' && !tc?.enabled) {
      var initialMatches=cats.reduce(function (sum,cat) {
        var size=units.filter(person=>person.category===cat).length;
        return sum+format.groupPlanForCategory(cfg,cat,size,false).matches;
      },0);
      if (initialMatches>1200) throw new Error('A grade ultrapassa o limite de 400 posições.');
    }
    var built=engine.generatePhase(units,cfg,{t:t,phaseIndex:0,ordered:true,idPrefix:'grid0',catOf:p=>p.category || ''});
    if (!built.appliedToT) {
      var stored=engine.storePhase(t,0,built);
      if (!stored.ok) throw new Error('A formação não produziu partidas oficiais para a grade.');
      completeBracket(built,0);
    }
    function gamesOfPhase(index) {
      var result=(t.matches || []).filter(m=>(m.phaseIndex || 0)===index);
      var rounds=index ? t.phaseRounds?.[index]?.rounds : t.rounds;
      (rounds || []).forEach(r=>(r.matches || []).forEach(m=>{m.phaseIndex=index;result.push(m);}));
      return result;
    }
    var jobs=[], origins=new Map();
    for (var index=0;index<phases.length;index++) {
      var nativeRounds=index ? t.phaseRounds?.[index]?.rounds : t.rounds;
      var requested=Number(phases[index].rounds || (index===0 ? fmt.rodadas?.n : 0)) || 1;
      if (index && t.phaseRounds?.[index] && !nativeRounds?.length) {
        ctx._phaseGenNextLeagueRound(t,index,{rnd:()=>0.37});
        nativeRounds=t.phaseRounds[index].rounds;
      }
      if (nativeRounds?.length) {
        var latestRound=()=>Math.max(...nativeRounds.map(r=>Number(r.round) || 1));
        while (latestRound()<requested) {
          nativeRounds.filter(r=>r.status!=='finished').forEach(function (round) {
            (round.matches || []).forEach(m=>{if (!m.winner) {m.winner=m.p1;m.scoreP1=4;m.scoreP2=3;}});
            round.status='finished';
          });
          var count=nativeRounds.length;
          if (index) ctx._phaseGenNextLeagueRound(t,index,{rnd:()=>0.37}); else ctx._generateNextRound(t);
          if (nativeRounds.length===count) throw new Error('A fase não conseguiu formar a rodada seguinte.');
          if (nativeRounds.length>400) throw new Error('A grade ultrapassa o limite de 400 posições.');
        }
      }
      var games=gamesOfPhase(index);
      if (phases[index].grandFinalReset===true) {
        games.filter(m=>m.bracket==='grand' && !m.isExtra).forEach(function (m) {
          var reset=ctx._grandFinalResetMatch(m);
          if (!games.some(other=>other.id===reset.id)) games.push(reset);
        });
      }
      var section=technicalPositions(t,games,ctx,origins);
      jobs.push.apply(jobs,section);
      if (jobs.length>400) throw new Error('A grade ultrapassa o limite de 400 posições.');
      if (index+1===phases.length) break;
      games.forEach(m=>{if(!m.winner){m.winner=m.p1;m.winnerUids=m.team1Uids || [];m.scoreP1=4;m.scoreP2=3;}});
      var ind=phases[index].reiRainha || phases[index].superEight || !!phases[index].classification?.partnerRotation;
      origins=new Map();
      var sourceGroups=index===0 ? engine.prevPhaseGroups(t) : engine.bracketPhaseGroups(t,index);
      (sourceGroups || []).forEach(function(group) {
        var category=String(group.category || '');
        engine.standingsDaFaseAnterior(group,t,{},ind,index).forEach(function(row,rank) {
          if(row.uid) origins.set(JSON.stringify([category,String(row.uid)]),{groupNumber:Number(group.groupIdx || 0)+1,rank:rank+1});
        });
      });
      var next=engine.materializeNextPhase(t,g=>engine.standingsDaFaseAnterior(g,t,{},ind,index),'grid'+(index+1),
        {agoraIso:'2000-01-01T00:00:00Z',rnd:()=>0.37});
      if (!next.ok) throw new Error('Confira os classificados da fase '+(index+1)+' ('+next.error+').');
      completeBracket(next.built || {},index+1);
    }
    if (!jobs.length) throw new Error('A configuração não produz partidas para agendar.');
    return {jobs:jobs,capacities:capacities,phases:phases,people:capacities.reduce((a,b)=>a+b,0)};
  }
  function matchMinutes(t,phase) {
    var cfg=t.phases?.[phase], scoring=cfg?.scoring || t.scoring;
    var sets=root._setsEsperadosDe?.(scoring?.setsToWin) || root._setsEsperadosDaFase?.(t,cfg) || 1;
    return Math.max(1,Math.round((Number(cfg?.gameDuration || t.gameDuration) || 30)*sets));
  }
  function alternatingKeys(rows) {
    return new Set((rows || []).map(row=>JSON.stringify([Number(row.phaseIndex || 0),String(row.category || '')])));
  }
  function v2Duration(job,t,plan,alternating) {
    var play=matchMinutes(t,job.phaseIndex),first=t.setupScope==='first_round' || t.superEightSetupScope==='first_round';
    var timing=plan ? Number(plan.timingVersion || 1) : 2;
    var prepared=first && job.round>1 && (timing<2 || job.kind==='groups') && !(timing>=3 && job.kind==='groups' && alternating?.has(JSON.stringify([Number(job.phaseIndex || 0),String(job.category || '')])));
    return play*job.games+(prepared ? 0 : (Number(t.callTime)||0)+(Number(t.warmupTime)||0));
  }
  function canInterleave(t) {
    var phases=t.phases || [], next=phases[1];
    return phases.length===2 && phases[0].kind==='classification' && next.kind==='elimination' &&
      (t.combinedCategories || []).length>1 && next.source?.scope==='per_group' && next.source.flatOverall!==true;
  }
  function groupKey(row) {
    return JSON.stringify([row.phaseIndex,row.category,row.groupNumber]);
  }

  function sportGroups(tiles) {
    var groups=new Map();
    for (var tile of tiles) {
      if (tile.kind!=='groups') continue;
      var key=groupKey(tile);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(tile);
    }
    return groups;
  }

  function suggestedAssignments(tiles, courts, tournament) {
    var phases=new Map(), result=[], categories=tournament?.combinedCategories || [];
    for (var list of sportGroups(tiles).values()) {
      var first=list[0], waves=new Map();
      list.forEach(tile=>waves.set(tile.wave,(waves.get(tile.wave)||0)+1));
      var code=String(first.category || '').match(/(?:^|[\s(\[])([A-Za-z])(?:[)\]]|$)$/);
      var group={phaseIndex:first.phaseIndex,category:first.category,groupNumber:first.groupNumber,
        label:groupCode(first.category,first.groupNumber),
        demand:Math.min(courts,Math.max(...waves.values()))};
      if (!phases.has(first.phaseIndex)) phases.set(first.phaseIndex,[]);
      phases.get(first.phaseIndex).push(group);
    }
    for (var groups of phases.values()) {
      groups.sort((a,b)=>categories.indexOf(a.category)-categories.indexOf(b.category) ||
        a.category.localeCompare(b.category) || a.groupNumber-b.groupNumber);
      var count=Math.ceil(groups.reduce((n,g)=>n+g.demand,0)/courts), filled=[];
      for (var group of groups) {
        var siblings=groups.filter(g=>g.category===group.category);
        var entry=Math.floor(siblings.indexOf(group)*count/siblings.length);
        while ((filled[entry] || 0)+group.demand>courts) entry++;
        var start=filled[entry] || 0;
        filled[entry]=start+group.demand;
        result.push({phaseIndex:group.phaseIndex,category:group.category,groupNumber:group.groupNumber,
          label:group.label,entry:entry+1,courts:Array.from({length:group.demand},(_,i)=>start+i+1)});
      }
    }
    return result;
  }

  function canonicalGroupLabel(value) {
    if (typeof value!=='string') return '';
    var label=value.replace(/[\p{Zs}\t\n\r\u2028\u2029]+/gu,' ').trim().normalize('NFC');
    return /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(label) ||
      Array.from(label).length>48 ? '' : label;
  }

  function validatedAssignments(tiles,rows,courts,editorVersion,days) {
    if (!Array.isArray(rows) || rows.length>400) throw new Error('Distribuição de grupos inválida.');
    if (!rows.length) return [];
    var groups=sportGroups(tiles), names=new Set(), reservations=new Set(), entries=new Map();
    var normalized=rows.map(function (row) {
      var keys=row && Object.keys(row).sort().join(',');
      var timed=keys==='category,courts,day,entry,groupNumber,label,phaseIndex,startTime';
      if (!row || (keys!=='category,courts,entry,groupNumber,label,phaseIndex' && !(editorVersion>=3 && timed)) ||
          !groups.delete(groupKey(row))) throw new Error('Confira a fase, a categoria e o grupo de cada distribuição.');
      var name=canonicalGroupLabel(row.label);
      var nameKey=JSON.stringify([row.phaseIndex,row.category,name.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')]);
      if (!name || names.has(nameKey)) throw new Error('Use nomes distintos de até 48 caracteres para os grupos de cada categoria.');
      names.add(nameKey);
      if (!Number.isSafeInteger(row.entry) || row.entry<1 || row.entry>400 ||
          !Array.isArray(row.courts) || !row.courts.length || row.courts.length>courts)
        throw new Error('Escolha uma entrada e pelo menos uma quadra para cada grupo.');
      if (!entries.has(row.phaseIndex)) entries.set(row.phaseIndex,new Set());
      entries.get(row.phaseIndex).add(row.entry);
      if(timed) {
        var range=(days || []).find(day=>day.day===row.day);
        if(!range || !Number.isFinite(minutes(row.startTime)) || minutes(row.startTime)<minutes(range.startTime) ||
            minutes(row.startTime)>=minutes(range.endTime))
          throw new Error('Escolha para o grupo '+name+' um dia e horário dentro da janela de jogos.');
      }
      for (var court of row.courts) {
        var key=JSON.stringify(timed?[row.day,row.startTime,court]:[row.phaseIndex,row.entry,court]);
        if (!Number.isSafeInteger(court) || court<1 || court>courts || reservations.has(key))
          throw new Error('A quadra '+court+' foi atribuída a mais de um grupo no mesmo horário ou entrada.');
        reservations.add(key);
      }
      return Object.assign({},row,{label:name,courts:row.courts.slice().sort((a,b)=>a-b)});
    });
    if (groups.size) throw new Error('Distribua todos os grupos classificatórios desta grade.');
    for (var set of entries.values()) if (set.size!==Math.max(...set))
      throw new Error('Numere as entradas consecutivamente, começando em 1.');
    return normalized;
  }

  function alternatingPolicy(t,projection) {
    var rules=t.fmt2?.rotationCategoryRules || [], phases=projection?.phases || t.phases || [];
    if(!rules.some(rule=>rule.groupAlternation===true) && !phases.some(p=>p.classification?.rotationCategoryRules?.some(rule=>rule.groupAlternation===true))) return [];
    var core=root.ScoreplaceGroupAlternation;
    if(!core && typeof require==='function') core=require('./group-alternation.js');
    if(!core) throw new Error('Atualize o aplicativo para configurar a alternância por categoria.');
    var effective=Object.assign({},t,{phases:phases}), result=[];
    phases.forEach(function(phase,index) {
      if(phase.kind!=='classification') return;
      core.categoryRules(effective,index).forEach(function(rule) {
        if(core.categoryEnabled(effective,rule.category,index)) result.push({phaseIndex:index,category:String(rule.category || '')});
      });
    });
    return result.sort((a,b)=>a.phaseIndex-b.phaseIndex || (a.category<b.category?-1:a.category>b.category?1:0));
  }
  function bindAssignments(tiles,rows,policy) {
    var active=new Set((policy || []).map(row=>JSON.stringify([row.phaseIndex,row.category])));
    var firstEntries=new Map();
    (rows || []).forEach(function(row) {
      if(active.has(JSON.stringify([row.phaseIndex,row.category])))
        firstEntries.set(row.phaseIndex,Math.min(firstEntries.get(row.phaseIndex) || Infinity,row.entry));
    });
    var assignments=new Map((rows || []).map(function(row) {
      var value=Object.assign({},row);
      if(active.has(JSON.stringify([row.phaseIndex,row.category]))) {
        value.alternating=true;value.firstAlternatingEntry=firstEntries.get(row.phaseIndex);
      }
      return [groupKey(row),value];
    }));
    var firstWaves=new Map(),openingIndices=new Map();
    for(var tile of tiles) if(tile.kind==='groups') {
      var group=groupKey(tile),wave=firstWaves.get(group);
      if(wave===undefined || Number(tile.wave)<wave) firstWaves.set(group,Number(tile.wave));
    }
    return tiles.map(function (tile) {
      var copy=Object.assign({},tile);
      delete copy.assignment;
      if (copy.kind==='groups' && assignments.has(groupKey(copy))) {
        var key=groupKey(copy),assignment=assignments.get(key);
        copy.assignment=assignment;
        if(assignment.day && assignment.startTime) {
          var openingAt=absoluteDay(assignment.day)+minutes(assignment.startTime);
          copy.notBeforeOpeningAt=openingAt;
          if(Number(copy.wave)===firstWaves.get(key)) {
            var index=openingIndices.get(key) || 0;
            openingIndices.set(key,index+1);
            if(index<assignment.courts.length) {
              copy.openingAt=openingAt;
              copy.openingCourt=assignment.courts[index];
            }
          }
        }
      }
      return copy;
    });
  }

  function applyAssignments(tiles,plan,days,rows) {
    try {
      var version=rows.some(row=>row?.day || row?.startTime) ? 3 : Number(plan.editorVersion || 2);
      var assignments=validatedAssignments(tiles,rows,plan.courts,version,days);
      var nextPlan=Object.assign({},plan,{editorVersion:version,groupAssignments:assignments});
      var result=arrange(bindAssignments(tiles,assignments,plan.alternatingCategories),days,plan.courts,false,plan.allowOverflow===true);
      if (result.error) return result;
      var error=validateReservations(result.tiles,nextPlan,days);
      return error ? {error:error} : {tiles:result.tiles,plan:toPlan(nextPlan,result.tiles)};
    } catch(error) { return {error:error.message}; }
  }

  function precedes(a,b) {
    if (a.phaseIndex!==b.phaseIndex) return a.phaseIndex<b.phaseIndex && (!b.categoryAdvance || a.category===b.category);
    if (a.assignment && b.assignment) {
      if(a.assignment.alternating || b.assignment.alternating)
        return !!(a.assignment.alternating && b.assignment.alternating && groupKey(a)===groupKey(b) && a.round<b.round);
      if(a.assignment.day && a.assignment.startTime && b.assignment.day && b.assignment.startTime &&
          groupKey(a)!==groupKey(b)) return false;
      if (a.assignment.entry!==b.assignment.entry) return a.assignment.entry<b.assignment.entry;
      if (a.groupNumber!==b.groupNumber || a.category!==b.category) return false;
    }
    if (a.category!==b.category) return false;
    return (a.kind!=='groups' || a.groupNumber===b.groupNumber || a.bracket==='league') && a.wave<b.wave;
  }
  function issuedBefore(a,b) {
    return a.phaseIndex===b.phaseIndex && a.assignment?.alternating===true && b.assignment?.alternating===true &&
      (a.round<b.round || a.round===b.round && a.assignment.entry<b.assignment.entry);
  }
  function courtAllowed(job,court,day) {
    return (!job.assignment || job.assignment.courts.includes(court)) &&
      (!job.allowedCourts || job.allowedCourts.includes(court)) &&
      (!job.openingCourt || job.openingCourt===court) &&
      (!job.courtPools?.some(row=>row.day===day) || job.courtPools.some(row=>row.day===day && row.courts.includes(court)));
  }
  function waveStartFloor(job,placed) {
    return placed.reduce(function(at,tile) {
      return issuedBefore(tile,job)?Math.max(at,absoluteDay(tile.day)+minutes(tile.startTime)):at;
    },0);
  }
  function windowAllows(tile, day, start, allowOverflow) {
    if(Number.isFinite(tile.notBeforeOpeningAt) && absoluteDay(day)+start<tile.notBeforeOpeningAt) return false;
    if(Number.isFinite(tile.openingAt) && absoluteDay(day)+start!==tile.openingAt) return false;
    if(Number.isFinite(tile.exactAt) && absoluteDay(day)+start!==tile.exactAt) return false;
    if(tile.timingLimits?.some(limit=>limit.day===day &&
      (Number.isFinite(limit.min) && absoluteDay(day)+start<limit.min ||
       Number.isFinite(limit.max) && absoluteDay(day)+start+tile.duration>limit.max))) return false;
    if(Number.isFinite(tile.preferredAt) && absoluteDay(day)+start<tile.preferredAt) return false;
    if(allowOverflow) {
      var at=absoluteDay(day)+start;
      if(tile.requiredDay && at<absoluteDay(tile.requiredDay)) return false;
      if((!tile.requiredDay || tile.requiredDay===day) && (!tile.windows?.length || tile.windows.some(row=>row.day===day && start>=minutes(row.startTime)))) return true;
      var last=tile.windows?.slice().sort((a,b)=>a.day.localeCompare(b.day) || a.endTime.localeCompare(b.endTime)).at(-1);
      return last ? at>=absoluteDay(last.day)+minutes(last.endTime) : !!tile.requiredDay && at>=absoluteDay(tile.requiredDay)+1440;
    }
    return (!tile.requiredDay || tile.requiredDay===day) && (!tile.windows?.length ||
      tile.windows.some(row=>row.day===day && start>=minutes(row.startTime) && start+tile.duration<=minutes(row.endTime)));
  }
  function arrange(jobs,days,courts,spread,allowOverflow,finishPlacedCategories,allocationByDay) {
    var categories=Array.from(new Set(jobs.map(job=>job.category))).sort((a,b)=>{
      var first=jobs.find(job=>job.category===a),second=jobs.find(job=>job.category===b);
      return (first?.schedulePriority ?? Infinity)-(second?.schedulePriority ?? Infinity);
    });
    // Em fases independentes por categoria, a eliminatória pronta precisa
    // disputar a próxima quadra com as outras categorias. Priorizar a fase
    // globalmente deixava todas as preliminares terminarem antes da primeira
    // eliminatória, mesmo após o Rei/Rainha da própria categoria acabar.
    var pending=jobs.slice().sort((a,b)=>(finishPlacedCategories ? categories.indexOf(a.category)-categories.indexOf(b.category) : 0) ||
      a.phaseIndex-b.phaseIndex || a.wave-b.wave || categories.indexOf(a.category)-categories.indexOf(b.category) ||
      a.groupNumber-b.groupNumber || a.sequence-b.sequence);
    var anchors=[];
    for(var openingJob of jobs.filter(job=>Number.isFinite(job.openingAt))) {
      var openingDay=new Date(openingJob.openingAt*60000).toISOString().slice(0,10);
      var openingTime=clock(openingJob.openingAt%1440);
      var openingRange=days.find(day=>day.day===openingDay);
      if(!openingRange || !Number.isSafeInteger(openingJob.openingCourt) ||
          openingJob.openingCourt<1 || openingJob.openingCourt>courts ||
          !courtAllowed(openingJob,openingJob.openingCourt,openingDay) ||
          !windowAllows(openingJob,openingDay,minutes(openingTime),false) ||
          minutes(openingTime)+openingJob.duration>minutes(openingRange.endTime) ||
          anchors.some(tile=>tile.court===openingJob.openingCourt && tile.day===openingDay &&
            minutes(openingTime)<minutes(tile.startTime)+tile.duration &&
            minutes(openingTime)+openingJob.duration>minutes(tile.startTime)))
        return {error:'As reservas de abertura da categoria '+openingJob.category+' não cabem nas quadras e horários configurados.'};
      anchors.push(Object.assign({},openingJob,{day:openingDay,startTime:openingTime,court:openingJob.openingCourt}));
    }
    var anchored=new Set(anchors.map(tile=>jobs.find(job=>job.id===tile.id)));
    pending=pending.filter(job=>!anchored.has(job));
    var placed=anchors.slice(),cursor=0;
    var remaining=new Map(), successors=new Map(), readyAt=new Map();
    jobs.forEach(function (job) {
      remaining.set(job,0); successors.set(job,[]); readyAt.set(job,0);
    });
    jobs.forEach(function (before) {
      jobs.forEach(function (after) {
        if (!precedes(before,after)) return;
        successors.get(before).push(after);
        remaining.set(after,remaining.get(after)+1);
      });
    });
    anchors.forEach(function(tile) {
      var job=jobs.find(row=>row.id===tile.id), finish=absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration;
      successors.get(job).forEach(function(after) {
        remaining.set(after,remaining.get(after)-1);
        readyAt.set(after,Math.max(readyAt.get(after),finish));
      });
    });
    function reserved(court,at,duration) {
      return anchors.some(tile=>tile.court===court && at<absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration &&
        at+duration>absoluteDay(tile.day)+minutes(tile.startTime));
    }
    function categoryHasCapacity(job,at){
      if(!Number.isSafeInteger(job.maxConcurrentCourts))return true;
      return placed.filter(tile=>tile.category===job.category &&
        absoluteDay(tile.day)+minutes(tile.startTime)<=at &&
        absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration>at).length<job.maxConcurrentCourts;
    }
    function keepCourtAffinity(job,court,at,day,lanes){
      if(!Number.isFinite(job.schedulePriority))return true;
      var used=new Set(placed.filter(tile=>tile.category===job.category && tile.kind==='groups' &&
        tile.phaseIndex===job.phaseIndex && tile.day===day).map(tile=>tile.court));
      if(!used.size || used.has(court))return true;
      return !Array.from(used).some(previous=>previous!==court && lanes[previous-1]<=at &&
        courtAllowed(job,previous,day) && !reserved(previous,at,job.duration));
    }
    for (var day of days) {
      var origin=Date.parse(day.day+'T00:00:00Z')/60000;
      var end=origin+minutes(day.endTime), start=origin+minutes(day.startTime);
      var lanes=Array(courts).fill(start);
      for (var at=start; at<end && pending.length;) {
        for (var court=0;court<courts && pending.length;court++) {
          if (lanes[court]>at) continue;
          var ready=pending.filter(job=>categoryHasCapacity(job,at) && courtAllowed(job,court+1,day.day) && !reserved(court+1,at,job.duration) &&
            keepCourtAffinity(job,court+1,at,day.day,lanes) &&
            windowAllows(job,day.day,at-origin) && at+job.duration<=end &&
            remaining.get(job)===0 && readyAt.get(job)<=at && waveStartFloor(job,placed)<=at &&
            !pending.some(other=>other!==job && issuedBefore(other,job)));
          if (!ready.length) continue;
          var daily=allocationByDay?.get(day.day),distributing=false;
          if(daily){
            var dayCategories=daily.categories || categories,occupied=new Map();
            var head=ready.slice().sort((a,b)=>dayCategories.indexOf(a.category)-dayCategories.indexOf(b.category))[0];
            distributing=(daily.byCategory?.get(head.category) || daily.mode)==='spread';
            placed.forEach(tile=>{
              if(tile.day===day.day && absoluteDay(tile.day)+minutes(tile.startTime)<=at &&
                  absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration>at)
                occupied.set(tile.category,(occupied.get(tile.category) || 0)+1);
            });
            ready.sort((a,b)=>Number.isFinite(b.openingAt)-Number.isFinite(a.openingAt) ||
              Number.isFinite(b.exactAt)-Number.isFinite(a.exactAt) ||
              (distributing ? (occupied.get(a.category) || 0)-(occupied.get(b.category) || 0) : 0) ||
              dayCategories.indexOf(a.category)-dayCategories.indexOf(b.category) ||
              a.phaseIndex-b.phaseIndex || a.wave-b.wave || a.groupNumber-b.groupNumber || a.sequence-b.sequence);
          } else if(ready.some(job=>Number.isFinite(job.exactAt) || Number.isFinite(job.openingAt))) {
            ready.sort((a,b)=>Number.isFinite(b.openingAt)-Number.isFinite(a.openingAt) ||
              Number.isFinite(b.exactAt)-Number.isFinite(a.exactAt));
          }
          var item=ready[distributing ? 0 : spread ? (cursor++ % ready.length) : 0];
          pending.splice(pending.indexOf(item),1);
          var finish=at+item.duration;
          lanes[court]=finish;
          placed.push(Object.assign({},item,{day:day.day,court:court+1,startTime:clock(at-origin)}));
          successors.get(item).forEach(function (after) {
            remaining.set(after,remaining.get(after)-1);
            readyAt.set(after,Math.max(readyAt.get(after),finish));
          });
        }
        var openings=pending.flatMap(job=>(job.windows || []).filter(row=>row.day===day.day).map(row=>origin+minutes(row.startTime))
          .concat(Number.isFinite(job.preferredAt) && new Date(job.preferredAt*60000).toISOString().slice(0,10)===day.day ? [job.preferredAt] : [],
            Number.isFinite(job.exactAt) && new Date(job.exactAt*60000).toISOString().slice(0,10)===day.day ? [job.exactAt] : [],
            Number.isFinite(job.openingAt) && new Date(job.openingAt*60000).toISOString().slice(0,10)===day.day ? [job.openingAt] : [],
            (job.timingLimits || []).filter(limit=>limit.day===day.day && Number.isFinite(limit.min)).map(limit=>limit.min)));
        var reservations=anchors.flatMap(tile=>tile.day===day.day ?
          [origin+minutes(tile.startTime),origin+minutes(tile.startTime)+tile.duration] : []);
        var next=Math.min(...lanes.concat(openings,reservations).filter(finish=>finish>at));
        if (!Number.isFinite(next)) break;
        at=next;
      }
    }
    // O fim proposto é uma referência visual: complete as reservas sem alterar
    // durações, quadras, entradas ou precedência esportiva.
    if(allowOverflow && pending.length) {
      var laneEnds=Array(courts).fill(0), lastDay=days.at(-1);
      placed.forEach(tile=>laneEnds[tile.court-1]=Math.max(laneEnds[tile.court-1],absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration));
      var horizon=absoluteDay(lastDay.day)+1440+Math.min(400*1440,jobs.reduce((n,j)=>n+j.duration,0)+1440);
      while(pending.length) {
        var candidates=[];
        pending.forEach(function(job) {
          if(remaining.get(job)!==0 || pending.some(other=>other!==job && issuedBefore(other,job))) return;
          var eligible=days.filter(day=>(!job.requiredDay || day.day===job.requiredDay) && (!job.windows?.length || job.windows.some(w=>w.day===day.day)));
          var base=eligible.at(-1);if(!base) return;
          for(var lane=0;lane<courts;lane++) {
            if(!courtAllowed(job,lane+1,base.day)) continue;
            var start=Math.max(absoluteDay(base.day)+minutes(base.startTime),laneEnds[lane],readyAt.get(job),waveStartFloor(job,placed));
            if(Number.isSafeInteger(job.maxConcurrentCourts)){
              while(!categoryHasCapacity(job,start)){
                var next=placed.filter(tile=>tile.category===job.category &&
                  absoluteDay(tile.day)+minutes(tile.startTime)<=start &&
                  absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration>start)
                  .map(tile=>absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration);
                if(!next.length)break;
                start=Math.min(...next);
              }
            }
            if((!Number.isFinite(job.exactAt) || start===job.exactAt) &&
               (!Number.isFinite(job.openingAt) || start===job.openingAt)) candidates.push({job:job,lane:lane,at:start});
          }
        });
        candidates.sort((a,b)=>a.at-b.at || pending.indexOf(a.job)-pending.indexOf(b.job) || a.lane-b.lane);
        var chosen=candidates[0];
        if(!chosen || chosen.at+chosen.job.duration>horizon) return {error:'A distribuição contém dependências ou durações inválidas. Confira as fases e as quadras.'};
        var item=chosen.job,finish=chosen.at+item.duration;
        pending.splice(pending.indexOf(item),1);laneEnds[chosen.lane]=finish;
        placed.push(Object.assign({},item,{day:new Date(chosen.at*60000).toISOString().slice(0,10),court:chosen.lane+1,startTime:clock(chosen.at%1440)}));
        successors.get(item).forEach(function(after) {remaining.set(after,remaining.get(after)-1);readyAt.set(after,Math.max(readyAt.get(after),finish));});
      }
    }
    if(pending.length) return {error:'A janela de jogos não comporta '+pending.length+' reservas. Amplie o horário ou a quantidade de quadras.'};
    return {tiles:placed};
  }
  function timingGroups(tournament) {
    return (tournament?.scheduleWindow?.categoryTimingGroups || []).slice().sort((a,b)=>
      a.day.localeCompare(b.day) || a.align.localeCompare(b.align) ||
      a.categories.join('\u0000').localeCompare(b.categories.join('\u0000')));
  }
  function timingBounds(tiles,group) {
    return group.categories.map(category=>{
      var own=(tiles || []).filter(tile=>tile.day===group.day && tile.category===category);
      if(!own.length) return {category:category,missing:true};
      var first=Math.min(...own.map(tile=>minutes(tile.startTime)));
      var last=Math.max(...own.map(tile=>minutes(tile.startTime)+tile.duration));
      return {category:category,start:first,end:last};
    });
  }
  function timingViolations(tiles,tournament) {
    return timingGroups(tournament).flatMap(group=>{
      var bounds=timingBounds(tiles,group),missing=bounds.some(row=>row.missing);
      if(missing) return [{group:group,boundary:'missing',bounds:bounds}];
      return (group.align==='both' ? ['start','end'] : [group.align]).flatMap(boundary=>
        new Set(bounds.map(row=>row[boundary])).size===1 ? [] :
          [{group:group,boundary:boundary,bounds:bounds}]);
    });
  }
  function timingOrders(tournament) {
    return (tournament?.scheduleWindow?.categoryTimingOrders || []).slice().sort((a,b)=>
      a.day.localeCompare(b.day) || a.boundary.localeCompare(b.boundary) ||
      a.before.localeCompare(b.before) || a.after.localeCompare(b.after));
  }
  function orderViolations(tiles,tournament) {
    return timingOrders(tournament).flatMap(order=>{
      var bounds=timingBounds(tiles,{day:order.day,categories:[order.before,order.after]});
      var invalid=order.boundary==='after_end' ? bounds[0].end>bounds[1].start :
        bounds[0][order.boundary]>=bounds[1][order.boundary];
      return bounds.some(row=>row.missing) || invalid ?
        [{order:order,bounds:bounds}] : [];
    });
  }
  function arrangeOrdered(jobs,days,courts,tournament,initial) {
    var current=initial,orders=timingOrders(tournament),limits=[],attempts=0;
    for(var order of orders) {
      if(!orderViolations(current.tiles,{scheduleWindow:{categoryTimingOrders:[order]}}).length) continue;
      var bounds=timingBounds(current.tiles,{day:order.day,categories:[order.before,order.after]});
      if(bounds.some(row=>row.missing)) return {error:'Busca inconclusiva: a categoria escolhida não recebeu jogos no dia da relação de ordem.'};
      var target=order.boundary==='start' ? bounds[0].start+1 : bounds[0].end;
      var found=false;
      for(var step=0;step<32 && attempts<256;step++,attempts++) {
        var proposedLimits=limits.concat({category:order.after,day:order.day,
          min:absoluteDay(order.day)+target+5*step,max:null});
        var trial=arrange(jobs.map(job=>Object.assign({},job,{timingLimits:
          (job.timingLimits || []).concat(proposedLimits.filter(limit=>limit.category===job.category))})),
          days,courts,false,false);
        if(trial.error || timingViolations(trial.tiles,tournament).length ||
            orderViolations(trial.tiles,{scheduleWindow:{categoryTimingOrders:orders.slice(0,orders.indexOf(order)+1)}}).length) continue;
        current=trial;limits=proposedLimits;found=true;break;
      }
      if(!found) return {error:'Busca inconclusiva: nenhuma proposta testada cumpre a ordem de '+order.before+' antes de '+order.after+' em '+order.day+'. Isso não prova impossibilidade.'};
    }
    if(timingViolations(current.tiles,tournament).length || orderViolations(current.tiles,tournament).length)
      return {error:'Busca inconclusiva: nenhuma proposta testada cumpre todas as relações entre categorias.'};
    return {tiles:current.tiles.map(tile=>{var copy=Object.assign({},tile);delete copy.timingLimits;return copy;})};
  }
  function arrangeDedicated(jobs,days,courts,tournament,budget) {
    var groups=timingGroups(tournament);
    var categories=Array.from(new Set(groups.flatMap(group=>group.categories))).sort();
    if(!groups.length || categories.length>courts || budget<1) return null;
    var lanes=new Map(categories.map((category,index)=>[category,index+1]));
    var openings=groups.map(group=>{
      var day=(days || []).find(row=>row.day===group.day);
      var ranges=group.categories.map(category=>{
        var own=categoryWindowsFor(tournament,category,days);
        return own.length ? own.find(row=>row.day===group.day) : day;
      });
      return ranges.every(Boolean) ? Math.max(...ranges.map(row=>minutes(row.startTime))) : NaN;
    });
    if(openings.some(value=>!Number.isFinite(value))) return null;
    for(var step=0;step<Math.min(32,budget);step++) {
      var limited=jobs.map(job=>{
        var copy=Object.assign({},job);
        if(lanes.has(job.category)) copy.allowedCourts=[lanes.get(job.category)];
        copy.timingLimits=(job.timingLimits || []).concat(groups.flatMap((group,index)=>
          group.categories.includes(job.category) && group.align!=='end' ?
            [{day:group.day,min:absoluteDay(group.day)+openings[index]+5*step,max:null}] : []));
        return copy;
      });
      var result=arrange(limited,days,courts,false,false);
      if(result.error || timingViolations(result.tiles,tournament).length) continue;
      var candidate={schema:2,courts:courts,day:days[0].day,days:days,allowOverflow:false,
        schedulePolicyVersion:1};
      if(validate(result.tiles,candidate,days) || !assessCapacity(result.tiles,candidate,days,tournament).feasible) continue;
      return {tiles:result.tiles.map(tile=>{
        var copy=Object.assign({},tile);
        delete copy.allowedCourts;delete copy.timingLimits;
        return copy;
      }),attempts:step+1};
    }
    return null;
  }
  function arrangeAligned(jobs,days,courts,tournament) {
    var current=arrange(jobs,days,courts,false,true),groups=timingGroups(tournament);
    if(!groups.length) return current;
    if(current.error) {
      var firstDedicated=arrangeDedicated(jobs,days,courts,tournament,256);
      return firstDedicated ? {tiles:firstDedicated.tiles} : current;
    }
    if(!timingViolations(current.tiles,tournament).length) return current;
    var fixed=new Map(),limits=[],attempts=0;
    function inconclusive(group) {
      var dedicated=arrangeDedicated(jobs,days,courts,tournament,256-attempts);
      return dedicated ? {tiles:dedicated.tiles} :
        {error:group ? 'Busca inconclusiva: não foi encontrada agenda para alinhar '+group.categories.join(', ')+' em '+group.day+' entre as opções testadas. Isso não prova impossibilidade.' :
          'Busca inconclusiva: nenhuma proposta testada cumpre todos os alinhamentos. Isso não prova impossibilidade.'};
    }
    for(var group of groups) {
      if(!timingViolations(current.tiles,{scheduleWindow:{categoryTimingGroups:[group]}}).length) continue;
      var bounds=timingBounds(current.tiles,group);
      if(bounds.some(row=>row.missing)) return inconclusive(group);
      var anchors=[];
      for(var category of group.categories) {
        var own=current.tiles.filter(tile=>tile.day===group.day && tile.category===category);
        if(group.align!=='end') anchors.push({tile:own.reduce((a,b)=>minutes(a.startTime)<=minutes(b.startTime)?a:b),boundary:'start'});
        if(group.align!=='start') anchors.push({tile:own.reduce((a,b)=>minutes(a.startTime)+a.duration>=minutes(b.startTime)+b.duration?a:b),boundary:'end'});
      }
      var start=Math.max(...bounds.map(row=>row.start)),end=Math.max(...bounds.map(row=>row.end));
      var accepted=false;
      for(var step=0;step<32 && attempts<256;step++,attempts++) {
        var next=new Map(fixed),conflict=false;
        var nextLimits=limits.slice();
        for(var category of group.categories) nextLimits.push({category:category,day:group.day,
          min:group.align!=='end' ? absoluteDay(group.day)+start+5*step : null,
          max:group.align!=='start' ? absoluteDay(group.day)+end+5*step : null});
        for(var anchor of anchors) {
          var exact=absoluteDay(group.day)+(anchor.boundary==='start'?start+5*step:end+5*step-anchor.tile.duration);
          if(next.has(anchor.tile.id) && next.get(anchor.tile.id)!==exact) {conflict=true;break;}
          next.set(anchor.tile.id,exact);
        }
        if(conflict) continue;
        var trial=arrange(jobs.map(job=>Object.assign({},job,
          next.has(job.id)?{exactAt:next.get(job.id)}:{},
          {timingLimits:nextLimits.filter(limit=>limit.category===job.category)})),days,courts,false,false);
        if(trial.error || timingViolations(trial.tiles,{scheduleWindow:{categoryTimingGroups:groups.slice(0,groups.indexOf(group)+1)}}).length) continue;
        current=trial;fixed=next;limits=nextLimits;accepted=true;break;
      }
      if(!accepted) return inconclusive(group);
    }
    if(timingViolations(current.tiles,tournament).length)
      return inconclusive();
    return current;
  }
  function assessCapacity(tiles,plan,days,tournament) {
    var byDay=new Map((days || []).map(day=>[day.day,day]));
    var configured=Array.from(new Set((tiles || []).map(tile=>tile.category))).flatMap(category=>
      categoryWindowsFor(tournament,category,days).map(row=>Object.assign({category:category},row)));
    var categoriesWithWindows=new Set(configured.map(row=>row.category));
    var deficits=new Map();
    (tiles || []).forEach(function(tile) {
      var day=byDay.get(tile.day), at=minutes(tile.startTime), end=at+Number(tile.duration);
      var specific=categoriesWithWindows.has(tile.category);
      var range=specific ? configured.find(row=>row.category===tile.category && row.day===tile.day) : day;
      var start=range ? minutes(range.startTime) : NaN, limit=range ? minutes(range.endTime) : NaN;
      var reason=!range ? 'dia-sem-faixa' : !Number.isFinite(at) || at<start ? 'inicio-antecipado' :
        end>limit ? 'fim-excedido' : '';
      if(!reason && day && (at<minutes(day.startTime) || end>minutes(day.endTime))) reason='dia-geral-excedido';
      if(!reason && !day) reason='dia-fora-do-evento';
      if(!reason) return;
      var key=JSON.stringify([tile.category,tile.day,reason]);
      var minutesMissing=reason==='fim-excedido' || reason==='dia-geral-excedido' ?
        Math.max(1,end-(reason==='fim-excedido' ? limit : minutes(day.endTime))) :
        reason==='inicio-antecipado' ? Math.max(1,start-at) : Math.max(1,Number(tile.duration)||1);
      var old=deficits.get(key);
      if(!old || minutesMissing>old.minutes) deficits.set(key,{category:tile.category,day:tile.day,
        reason:reason,minutes:minutesMissing,neededEnd:reason==='fim-excedido' || reason==='dia-geral-excedido' ?
          new Date((absoluteDay(tile.day)+end)*60000).toISOString().slice(0,16).replace('T',' ') : null});
    });
    var rows=Array.from(deficits.values()), alternatives=rows.map(row=>({
      type:row.reason==='fim-excedido' || row.reason==='dia-geral-excedido' ? 'extend_window' : 'adjust_window',
      category:row.category,day:row.day,minutes:row.minutes,neededEnd:row.neededEnd
    }));
    if(plan?.schedulePolicyVersion===1) (tiles || []).forEach(tile=>{
      var permitted=allowedCategoryCourts(tournament,tile.category,tile.day);
      if(permitted && !permitted.includes(tile.court)) rows.push({category:tile.category,day:tile.day,
        reason:'quadra-nao-permitida',minutes:0,neededEnd:null});
    });
    var alignmentFailures=plan?.schedulePolicyVersion===1 ? timingViolations(tiles,tournament) : [];
    alignmentFailures.forEach(violation=>{
      rows.push({category:violation.group.categories.join(', '),day:violation.group.day,
        reason:'alinhamento-'+violation.boundary,minutes:0,neededEnd:null});
    });
    var orderFailures=plan?.schedulePolicyVersion===1 ? orderViolations(tiles,tournament) : [];
    orderFailures.forEach(violation=>{
      rows.push({category:violation.order.before+' → '+violation.order.after,day:violation.order.day,
        reason:'ordem-'+violation.order.boundary,minutes:0,neededEnd:null});
    });
    var openingFailures=plan?.schedulePolicyVersion===1 ? openingViolations(tiles,tournament) : [];
    openingFailures.forEach(violation=>{
      rows.push({category:violation.opening.category,day:violation.opening.day,
        reason:'abertura-'+violation.reason,minutes:0,neededEnd:null});
    });
    if(deficits.size && !alignmentFailures.length && !orderFailures.length && !openingFailures.length && plan?.courts && Array.isArray(tiles) && tiles.length<=400) {
      var jobs=tiles.map(tile=>{var copy=Object.assign({},tile);delete copy.preferredAt;return copy;});
      for(var courts=plan.courts+1;courts<=Math.min(128,plan.courts+3);courts++) {
        var trial=arrange(jobs,days,courts,false,false);
        if(!trial.error && !assessCapacityWithoutSimulation(trial.tiles,days,configured) &&
            !trial.tiles.some(tile=>{var permitted=allowedCategoryCourts(tournament,tile.category,tile.day);
              return permitted && !permitted.includes(tile.court);}) &&
            !timingViolations(trial.tiles,tournament).length && !orderViolations(trial.tiles,tournament).length &&
            !openingViolations(trial.tiles,tournament).length) {
          alternatives.push({type:'add_courts',courts:courts,additional:courts-plan.courts});break;
        }
      }
    }
    return {feasible:rows.length===0,deficits:rows,alternatives:alternatives};
  }
  function assessCapacityWithoutSimulation(tiles,days,configured) {
    var known=new Map(days.map(day=>[day.day,day]));
    var restricted=new Set(configured.map(row=>row.category));
    return tiles.some(tile=>{
      var day=known.get(tile.day),range=restricted.has(tile.category) ?
        configured.find(row=>row.category===tile.category && row.day===tile.day) : day;
      return !day || !range || minutes(tile.startTime)<minutes(range.startTime) ||
        minutes(tile.startTime)+tile.duration>minutes(range.endTime) ||
        minutes(tile.startTime)+tile.duration>minutes(day.endTime);
    });
  }
  function suggestProjected(t,days,context,projection) {
    try {
      projection=projection || project(t,context);
      var courts=Number(t.courtCount);
      if (!Number.isSafeInteger(courts) || courts<1 || courts>128 || !days.length) throw new Error('Informe os dias e as quadras disponíveis.');
      var policy=alternatingPolicy(t,projection);
      var total=projection.jobs.reduce((n,j)=>n+j.games,0);
      var plan={schema:2,editorVersion:2,timingVersion:policy.length?3:2,allowOverflow:true,categoryPlacement:'grid',day:days[0].day,days:days.map(d=>({day:d.day,startTime:d.startTime,endTime:d.endTime})),courts:courts,totalGames:total,capacities:projection.capacities};
      if(policy.length) plan.alternatingCategories=policy;
      var alternating=alternatingKeys(policy);
      var jobs=projection.jobs.map((job,i)=>{var tile=Object.assign({},job,{id:'p'+i,duration:v2Duration(job,Object.assign({},t,{phases:projection.phases}),plan,alternating)});delete tile.matchIds;return tile;});
      var configuredWindows=t.scheduleWindow?.categoryWindows || [];
      var automatic=t.scheduleWindow?.autoCourtPriority===true;
      var allocationByDay=automatic ? new Map(days.map(day=>{
        var mode=(t.scheduleWindow?.categoryAllocation || []).find(row=>row.day===day.day)?.mode || 'compact';
        var order=(t.scheduleWindow?.categoryPriority || []).find(row=>row.day===day.day)?.categories || [];
        var rest=projection.jobs.map(job=>job.category).filter(category=>!order.includes(category));
        var byCategory=new Map((t.scheduleWindow?.categoryDistribution || []).map(row=>[row.category,row.mode]));
        return [day.day,{mode:mode,byCategory:byCategory,categories:order.concat(Array.from(new Set(rest)))}];
      })) : null;
      var configuredCourts=automatic?[]:categoryCourts(t);
      var distribution=automatic?[]:t.scheduleWindow?.categoryDistribution || [];
      var aligned=automatic?[]:timingGroups(t);
      var ordered=automatic?[]:timingOrders(t);
      var openings=automatic?[]:categoryOpenings(t);
      var categorySlots=t.categorySchedule?.slots || [];
      plan.schedulePolicyVersion=1;
      jobs.forEach(job=>{job.windows=categoryWindowsFor(t,job.category,days);
        job.courtPools=configuredCourts.filter(row=>row.category===job.category);});
      if(automatic){
        var courtLimits=new Map((t.scheduleWindow?.categoryCourtLimits || []).map(row=>[row.category,Number(row.maxCourts)]));
        jobs.forEach(job=>{var limit=courtLimits.get(job.category);
          if(Number.isSafeInteger(limit) && limit>=1 && limit<=courts)job.maxConcurrentCourts=limit;});
        var preferred=t.scheduleWindow?.categoryPriority || [];
        var priority=new Map();
        preferred.slice().sort((a,b)=>a.day.localeCompare(b.day)).forEach(row=>(row.categories || []).forEach(category=>{
          if(!priority.has(category))priority.set(category,priority.size);
        }));
        (t.scheduleWindow?.categoryWindows || []).slice().sort((a,b)=>a.day.localeCompare(b.day) ||
          a.startTime.localeCompare(b.startTime)).forEach(row=>{
          if(!priority.has(row.category))priority.set(row.category,priority.size);
        });
        jobs.forEach(job=>{job.schedulePriority=priority.get(job.category) ?? priority.size;});
      }
      for(var opening of openings) {
        var first=openingPositions(jobs,opening);
        if(first.length<opening.courts.length)
          return {error:'A categoria '+opening.category+' não tem reservas suficientes na primeira onda para a abertura configurada.'};
        jobs.filter(job=>job.category===opening.category).forEach(job=>{
          job.notBeforeOpeningAt=absoluteDay(opening.day)+minutes(opening.startTime);
        });
        first.slice(0,opening.courts.length).forEach((job,index)=>{
          job.openingAt=absoluteDay(opening.day)+minutes(opening.startTime);
          job.openingCourt=opening.courts[index];
        });
      }
      if(jobs.some(job=>job.windows.some(row=>row.day==='0000-00-00')))
        return {error:'A categoria foi escolhida para um dia sem faixa compatível. Ajuste os dias ou horários da categoria.'};
      var spreadCategories=new Set(distribution.filter(row=>row.mode==='spread').map(row=>row.category));
      for(var category of spreadCategories) {
        var sequence=jobs.filter(job=>job.category===category).sort((a,b)=>a.phaseIndex-b.phaseIndex || a.wave-b.wave ||
          a.groupNumber-b.groupNumber || a.sequence-b.sequence);
        var windows=categoryWindowsFor(t,category,days);
        var ranges=(windows.length ? windows : days).slice().sort((a,b)=>a.day.localeCompare(b.day) || a.startTime.localeCompare(b.startTime));
        if(sequence.length<2 || !ranges.length) continue;
        var first=absoluteDay(ranges[0].day)+minutes(ranges[0].startTime);
        var last=absoluteDay(ranges.at(-1).day)+minutes(ranges.at(-1).endTime);
        sequence.forEach((job,i)=>{job.preferredAt=Math.max(first,Math.floor(first+(last-first-job.duration)*i/(sequence.length-1)));});
      }
      plan.inputSignature=signatureOf(t,projection,plan);
      var saved=automatic?null:t.scheduleWindow?.interleavedPlan;
      if (saved && Object.hasOwn(saved,'groupAssignments')) {
        var assigned=applyAssignments(jobs,plan,days,saved.groupAssignments);
        if(assigned.error || !aligned.length && !ordered.length) return assigned;
        return timingViolations(assigned.tiles,t).length || orderViolations(assigned.tiles,t).length ?
          {error:'A distribuição das quadras não cumpre as relações entre categorias. Revise a grade.'} : assigned;
      }
      if(configuredWindows.length || configuredCourts.length || distribution.length || aligned.length || ordered.length || openings.length || categorySlots.length) {
        var constrained=aligned.length ? arrangeAligned(jobs,days,courts,t) : arrange(jobs,days,courts,false,true,configuredWindows.length>0,allocationByDay);
        if(constrained.error) return constrained;
        if(ordered.length) constrained=arrangeOrdered(jobs,days,courts,t,constrained);
        if(constrained.error) return constrained;
        var assessed=assessCapacity(constrained.tiles,plan,days,t);
        if(!assessed.feasible && spreadCategories.size && !aligned.length && !ordered.length && !openings.length) {
          jobs.forEach(job=>{delete job.preferredAt;});
          var fallback=arrange(jobs,days,courts,false,true,configuredWindows.length>0,allocationByDay);
          if(!fallback.error && assessCapacity(fallback.tiles,plan,days,t).feasible) constrained=fallback;
        }
        if(openings.length) {
          var reservationError=validate(constrained.tiles,plan,days);
          if(reservationError) return {error:'A abertura configurada conflita com a sequência das fases: '+reservationError};
        }
        return {tiles:constrained.tiles,plan:toPlan(plan,constrained.tiles),capacity:assessCapacity(constrained.tiles,plan,days,t)};
      }
      var defaults=suggestedAssignments(jobs,courts,t);
      if(defaults.length) return applyAssignments(jobs,plan,days,defaults);
      var result=arrange(jobs,days,courts,false,true);
      return result.error ? result : {tiles:result.tiles,plan:toPlan(plan,result.tiles)};
    } catch(error) {return {error:error.message};}
  }
  function validateReservations(tiles,plan,days) {
    var keys=new Set(),placed=[];
    var lastDay=days.slice().sort((a,b)=>a.day.localeCompare(b.day)).at(-1);
    var horizon=absoluteDay(lastDay.day)+1440+Math.min(400*1440,tiles.reduce((n,t)=>n+t.duration,0)+1440);
    for(var tile of tiles) {
      var day=dayOf(tile,plan,days), at=minutes(tile.startTime);
      if (!courtAllowed(tile,tile.court,tile.day)) return 'A quadra escolhida não está permitida para esta categoria ou grupo.';
      if (!day || !civilDay(tile.day) || !Number.isFinite(at) || at<minutes(day.startTime) || (!plan.allowOverflow && outsideWindow(tile,day)) || (plan.allowOverflow && absoluteDay(tile.day)+at+tile.duration>horizon) || !Number.isInteger(tile.court) ||
          tile.court<1 || tile.court>plan.courts || !Number.isInteger(tile.duration) || tile.duration<=0 ||
          !windowAllows(tile,tile.day,at,plan.allowOverflow===true)) return 'Confira o dia, horário e a quadra de cada partida.';
      var key=positionKey(tile);
      if (keys.has(key)) return 'Há uma posição de jogo duplicada na grade.';
      keys.add(key);
      var start=Date.parse(tile.day+'T00:00:00Z')/60000+at,end=start+tile.duration;
      for(var other of placed) {
        if (tile.court===other.tile.court && start<other.end && end>other.start) return 'Conflito na quadra '+tile.court+': '+other.tile.category+
          (other.tile.groupNumber?' grupo '+other.tile.groupNumber:'')+' às '+other.tile.startTime+' conflita com '+tile.category+
          (tile.groupNumber?' grupo '+tile.groupNumber:'')+' às '+tile.startTime+'.';
        if (precedes(other.tile,tile) && other.end>start || precedes(tile,other.tile) && end>other.start)
          return 'Uma partida começa antes de terminar a fase ou rodada que a precede.';
        if(issuedBefore(other.tile,tile) && other.start>start || issuedBefore(tile,other.tile) && start>other.start)
          return 'A chamada de uma entrada não pode começar antes dos jogos da entrada anterior.';
      }
      placed.push({tile:tile,start:start,end:end});
    }
    return null;
  }
  function signatureOf(t,projected,plan) {
    var values=[projected.capacities,(plan?.schedulePolicyVersion===1 ? t.scheduleWindow?.categoryWindows || [] :
      plan?.categoryPlacement==='grid' ? [] : t.scheduleWindow?.categoryWindows || []).map(r=>[r.category,r.day,r.startTime,r.endTime]),
      projected.phases.map(p=>[p.kind,p.formatCode,p.classification,p.elimination,p.groupFormation,p.gruposCount,p.source,
        p.gameDuration,p.scoring?.setsToWin,p.rounds,p.fixedPairs,p.grandFinalPolicy,p.grandFinalReset,p.finalSeriesBestOf,
        p.teamCompetition?.schedule,p.teamCompetition?.teamCount]),
      t.scoring?.setsToWin || 0,t.gameDuration || 30,t.callTime || 0,t.warmupTime || 0,t.setupScope || t.superEightSetupScope || '',
      projected.jobs.map(j=>[positionKey(j),j.wave,j.games,j.optional || false,j.requiredDay || '']).sort()];
    if(plan?.timingVersion) values.push(['timingVersion',plan.timingVersion]);
    if(plan?.schedulePolicyVersion===1) values.push(['schedulePolicyVersion',1],
      ['categoryDistribution',(t.scheduleWindow?.categoryDistribution || []).map(r=>[r.category,r.mode])],
      ['categorySchedule',(t.categorySchedule?.slots || []).map(r=>[r.category,r.day,r.order])]);
    if(t.scheduleWindow?.autoCourtPriority===true) values.push(['autoCourtPriority',true],
      ['categoryPriority',(t.scheduleWindow.categoryPriority || []).map(r=>[r.day,r.categories])],
      ['categoryCourtLimits',(t.scheduleWindow.categoryCourtLimits || []).map(r=>[r.category,r.maxCourts])],
      ['categoryAllocation',(t.scheduleWindow.categoryAllocation || []).map(r=>[r.day,r.mode])]);
    if(plan?.schedulePolicyVersion===1 && timingGroups(t).length)
      values.push(['categoryTimingGroups',timingGroups(t).map(r=>[r.day,r.align,r.categories])]);
    if(plan?.schedulePolicyVersion===1 && timingOrders(t).length)
      values.push(['categoryTimingOrders',timingOrders(t).map(r=>[r.day,r.boundary,r.before,r.after])]);
    if(plan?.schedulePolicyVersion===1 && categoryCourts(t).length)
      values.push(['categoryCourts',categoryCourts(t).map(r=>[r.category,r.day,r.courts])]);
    if(plan?.schedulePolicyVersion===1 && categoryOpenings(t).length)
      values.push(['categoryOpenings',categoryOpenings(t).map(r=>[r.category,r.day,r.startTime,r.courts])]);
    if(plan?.alternatingCategories?.length) values.push(['alternatingCategories',plan.alternatingCategories]);
    if(projected.phases.some(p=>p.groupCrossSeeding)) values.push(['groupCrossSeeding',projected.phases.map(p=>p.groupCrossSeeding===true)]);
    var raw=JSON.stringify(values,function (_,v) {
      if (!v || typeof v!=='object' || Array.isArray(v)) return v;
      return Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]));
    }), hash=2166136261;
    for (var i=0;i<raw.length;i++) hash=Math.imul(hash^raw.charCodeAt(i),16777619);
    return (hash>>>0).toString(16);
  }
  function assertPlan(t,plan,days,ctx) {
    function reject(msg) {throw new Error(msg);}
    function closed(o,keys) {return o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).every(k=>keys.includes(k));}
    if (!closed(plan,['schema','editorVersion','timingVersion','day','days','courts','totalGames','capacities','inputSignature','blocks','groupAssignments','allowOverflow','categoryPlacement','alternatingCategories','schedulePolicyVersion']) ||
        plan.schema!==2 || ![2,3].includes(plan.editorVersion) || (Object.hasOwn(plan,'timingVersion') && plan.timingVersion!==2 && plan.timingVersion!==3) || (Object.hasOwn(plan,'schedulePolicyVersion') && plan.schedulePolicyVersion!==1) || (Object.hasOwn(plan,'allowOverflow') && plan.allowOverflow!==true) || (Object.hasOwn(plan,'categoryPlacement') && plan.categoryPlacement!=='grid') || !Array.isArray(plan.blocks) || !plan.blocks.length || plan.blocks.length>400 ||
        !Number.isSafeInteger(plan.courts) || Number(t.courtCount)!==plan.courts || Number(plan.courts)<1 ||
        !Array.isArray(days) || !days.length || plan.day!==days[0].day || !Array.isArray(plan.days) || plan.days.length!==days.length ||
        !plan.days.every((d,i)=>closed(d,['day','startTime','endTime']) && ['day','startTime','endTime'].every(k=>d[k]===days[i][k])) ||
        JSON.stringify(plan).length>256*1024) reject('Grade inválida, excessiva ou incompatível com a janela de jogos.');
    if(categoryCourts(t).length && plan.schedulePolicyVersion!==1)
      reject('Gere uma nova proposta de grade para aplicar as quadras por categoria.');
    if(categoryOpenings(t).length && plan.schedulePolicyVersion!==1)
      reject('Gere uma nova proposta de grade para aplicar as reservas de abertura.');
    var projected=project(t,ctx), expected=new Map(projected.jobs.map(j=>[positionKey(j),j]));
    if(plan.schedulePolicyVersion===1 && projected.jobs.some(job=>
        categoryWindowsFor(t,job.category,days).some(row=>row.day==='0000-00-00')))
      reject('A categoria foi escolhida para um dia sem faixa compatível. Ajuste os dias ou horários da categoria.');
    var policy=alternatingPolicy(t,projected);
    if(JSON.stringify(plan.alternatingCategories || [])!==JSON.stringify(policy) ||
      Object.hasOwn(plan,'alternatingCategories') && !policy.length)
      reject('Atualize a proposta da grade para refletir a alternância de cada categoria.');
    if (plan.blocks.length!==expected.size || plan.totalGames!==projected.jobs.reduce((n,j)=>n+j.games,0) ||
        JSON.stringify(plan.capacities)!==JSON.stringify(projected.capacities) || plan.inputSignature!==signatureOf(t,projected,plan))
      reject('A grade está desatualizada para as regras e o elenco desta edição. Gere a proposta novamente.');
    if (Object.hasOwn(plan,'groupAssignments')) {
      var assignments=validatedAssignments(projected.jobs,plan.groupAssignments,plan.courts,plan.editorVersion,days);
      if (assignments.some((row,i)=>row.label!==plan.groupAssignments[i].label)) reject('Confira os nomes dos grupos na distribuição.');
    }
    for (var block of plan.blocks) {
      if (!closed(block,['phaseIndex','kind','category','bracket','round','wave','groupNumber','sequence','games','requiredDay','optional','categoryAdvance','day','startTime','courts']) ||
          !Array.isArray(block.courts) || block.courts.length!==1 || !Number.isSafeInteger(block.courts[0])) reject('Reserva de quadra inválida.');
      var key=positionKey(block),job=expected.get(key);
      if (!job || job.games!==block.games || job.wave!==block.wave || job.kind!==block.kind ||
          job.optional!==block.optional || job.categoryAdvance!==block.categoryAdvance || job.requiredDay!==block.requiredDay) reject('A grade diverge das posições reais da fase.');
      expected.delete(key);
    }
    var error=validate(expand(plan,Object.assign({},t,{phases:projected.phases})),plan,days);
    if(error) reject(error);
    if(t.scheduleWindow?.autoCourtPriority===true){
      var caps=new Map((t.scheduleWindow.categoryCourtLimits || []).map(row=>[row.category,Number(row.maxCourts)]));
      var blocks=plan.blocks;
      if(blocks.some(block=>{var cap=caps.get(block.category);if(!Number.isSafeInteger(cap))return false;
        var start=absoluteDay(block.day)+minutes(block.startTime);
        return blocks.filter(other=>other.category===block.category &&
          absoluteDay(other.day)+minutes(other.startTime)<=start &&
          absoluteDay(other.day)+minutes(other.startTime)+duration(other,t,plan)>start).length>cap;
      }))reject('A categoria usa mais quadras simultâneas que o limite escolhido.');
    }
    if(plan.schedulePolicyVersion===1 && assessCapacity(expand(plan,Object.assign({},t,{phases:projected.phases})),plan,days,t).deficits.some(row=>row.reason==='quadra-nao-permitida'))
      reject('A grade usa quadra não permitida para uma categoria. Gere outra proposta.');
    if(plan.schedulePolicyVersion===1 && timingViolations(expand(plan,Object.assign({},t,{phases:projected.phases})),t).length)
      reject('A grade não cumpre o alinhamento de horários das categorias. Gere outra proposta.');
    if(plan.schedulePolicyVersion===1 && orderViolations(expand(plan,Object.assign({},t,{phases:projected.phases})),t).length)
      reject('A grade não cumpre a ordem de início ou término das categorias. Gere outra proposta.');
    if(plan.schedulePolicyVersion===1 && openingViolations(expand(plan,Object.assign({},t,{phases:projected.phases})),t).length)
      reject('A grade não cumpre as reservas de abertura das categorias. Gere outra proposta.');
  }
  // Recompõe somente a fase ainda não sorteada. Todas as reservas publicadas
  // permanecem obstáculos fixos, inclusive quando categorias se intercalam.
  function rebuildFuture(before, after, context) {
    var saved=before.scheduleWindow && before.scheduleWindow.interleavedPlan;
    if (!saved || saved.schema!==2) return null;
    var days=before.scheduleWindow.days, current=Number(before.currentPhaseIndex || 0);
    assertPlan(before,saved,days,context);
    var alternating=alternatingKeys(saved.alternatingCategories);
    var projection=project(after,context), jobs=projection.jobs.map(function (job,i) {
      var copy=Object.assign({},job,{id:'future-'+i,duration:v2Duration(job,Object.assign({},after,{phases:projection.phases}),saved,alternating)});
      delete copy.matchIds;
      copy.windows=saved.schedulePolicyVersion===1 ? categoryWindowsFor(after,job.category,days) : [];
      if(saved.schedulePolicyVersion===1) copy.courtPools=categoryCourts(after).filter(row=>row.category===job.category);
      return copy;
    });
    if(saved.schedulePolicyVersion===1) for(var opening of categoryOpenings(after)) {
      var first=openingPositions(jobs,opening);
      if(first.length<opening.courts.length) throw new Error('A fase futura não tem reservas suficientes para a abertura configurada.');
      jobs.filter(job=>job.category===opening.category).forEach(job=>{
        job.notBeforeOpeningAt=absoluteDay(opening.day)+minutes(opening.startTime);
      });
      first.slice(0,opening.courts.length).forEach((job,index)=>{
        job.openingAt=absoluteDay(opening.day)+minutes(opening.startTime);
        job.openingCourt=opening.courts[index];
      });
    }
    var expected=new Map(jobs.map(job=>[positionKey(job),job]));
    var oldTiles=expand(saved,before), fixed=oldTiles.filter(tile=>Number(tile.phaseIndex || 0)<=current);
    fixed=fixed.map(function (tile) {
      var job=expected.get(positionKey(tile));
      if (!job || job.games!==tile.games || job.duration!==tile.duration || job.wave!==tile.wave)
        throw new Error('A alteração modificaria reservas de uma fase já sorteada.');
      return Object.assign({},job,{id:tile.id,day:tile.day,court:tile.court,startTime:tile.startTime});
    });
    if (jobs.filter(job=>Number(job.phaseIndex || 0)<=current).length!==fixed.length)
      throw new Error('A alteração modificaria jogos da fase em andamento.');
    if(saved.schedulePolicyVersion===1 && fixed.some(tile=>!courtAllowed(tile,tile.court,tile.day)))
      throw new Error('As quadras configuradas conflitam com jogos já publicados.');
    if(saved.schedulePolicyVersion===1 && timingOrders(after).length) {
      var fixedCategories=new Set(fixed.map(tile=>tile.category));
      var unfinishedCategories=new Set(jobs.filter(job=>Number(job.phaseIndex || 0)>current).map(job=>job.category));
      var fixedOrders=timingOrders(after).filter(order=>fixedCategories.has(order.before) &&
        fixedCategories.has(order.after) && !unfinishedCategories.has(order.before) &&
        !unfinishedCategories.has(order.after));
      if(fixedOrders.length && orderViolations(fixed,{scheduleWindow:{categoryTimingOrders:fixedOrders}}).length)
        throw new Error('A ordem configurada conflita com horários já publicados.');
    }
    var pending=jobs.filter(job=>Number(job.phaseIndex || 0)>current), placed=fixed.slice();
    var horizon=absoluteDay(days.at(-1).day)+1440+Math.min(400*1440,jobs.reduce((n,j)=>n+j.duration,0)+1440);
    function endOf(tile) { return absoluteDay(tile.day)+minutes(tile.startTime)+tile.duration; }
    while (pending.length) {
      var choices=[];
      pending.forEach(function (job,index) {
        if (pending.some(other=>other!==job && precedes(other,job))) return;
        var ready=placed.reduce((at,other)=>precedes(other,job)?Math.max(at,endOf(other)):at,0);
        days.forEach(function (day) {
          if (job.requiredDay && job.requiredDay!==day.day) return;
          var intervals=saved.schedulePolicyVersion===1 && job.windows?.length ?
            job.windows.filter(row=>row.day===day.day) : [day];
          for (var interval of intervals) for (var lane=1;lane<=saved.courts;lane++) {
            if(!courtAllowed(job,lane,day.day)) continue;
            var at=Math.max(ready,absoluteDay(day.day)+minutes(interval.startTime),job.openingAt || 0,job.notBeforeOpeningAt || 0);
            var limit=saved.allowOverflow && saved.schedulePolicyVersion!==1 ? horizon :
              absoluteDay(day.day)+minutes(interval.endTime);
            var obstacles=placed.filter(tile=>tile.court===lane).sort((a,b)=>endOf(a)-endOf(b));
            for (var tile of obstacles) {
              var start=absoluteDay(tile.day)+minutes(tile.startTime);
              if (at<endOf(tile) && at+job.duration>start) at=endOf(tile);
            }
            if (at+job.duration<=limit && (saved.schedulePolicyVersion!==1 ||
                windowAllows(job,day.day,at-absoluteDay(day.day),false)))
              choices.push({job:job,index:index,court:lane,at:at});
          }
        });
      });
      choices.sort((a,b)=>a.at-b.at || a.index-b.index || a.court-b.court);
      var chosen=choices[0];
      if (!chosen) throw new Error('A fase futura não cabe na agenda preservando os jogos publicados.');
      placed.push(Object.assign({},chosen.job,{court:chosen.court,
        day:new Date(chosen.at*60000).toISOString().slice(0,10),startTime:clock(chosen.at%1440)}));
      pending.splice(pending.indexOf(chosen.job),1);
    }
    var plan=Object.assign({},saved,{totalGames:jobs.reduce((n,j)=>n+j.games,0),capacities:projection.capacities});
    plan.inputSignature=signatureOf(after,projection,plan);
    var rebuilt=toPlan(plan,placed);
    // Reutiliza os objetos publicados: nem horário, quadra, ordem ou metadado é reescrito.
    rebuilt.blocks=saved.blocks.filter(block=>Number(block.phaseIndex || 0)<=current).concat(
      rebuilt.blocks.filter(block=>Number(block.phaseIndex || 0)>current));
    assertPlan(after,rebuilt,days,context);
    return rebuilt;
  }
  function openingCuts(t) {
    var format=t?.fmt2, elimination=format?.eliminatoria;
    if (format?.classifAtiva!==false || !elimination?.ativa || !elimination.openReiRainha ||
        format.teamCompetition?.enabled || !t.combinedCategories?.length) return null;
    var categories=t.combinedCategories;
    var rules=elimination.formationQualificationCategoryRules || [];
    return {categories:categories,rules:rules,defaultCut:Number(elimination.reiRainhaCut),
      incomplete:!!rules.length && (rules.length!==categories.length ||
        categories.some(category=>rules.filter(rule=>rule.category===category).length!==1))};
  }
  function categoryCutOption(t,category,perGroup,context) {
    var ctx=context || root, cuts=openingCuts(t);
    if (!cuts || !cuts.categories.includes(category) || ![2,4].includes(perGroup))
      return {error:'Classificação por grupo indisponível para esta categoria.'};
    var current=t.fmt2.eliminatoria;
    if (perGroup===4 && (Object.hasOwn(current.officialGroupBracketGroupOrder || {},category) ||
        t.externalOfficialDraw?.finalReservations?.some(reservation=>reservation.category===category))) {
      return {error:'Revise a ordem de cruzamento ou a reserva de final desta categoria.'};
    }
    var rules=cuts.categories.map(name=>({category:name,perGroup:name===category?perGroup:
      cuts.rules.find(rule=>rule.category===name)?.perGroup ?? cuts.defaultCut}));
    var fmt2=Object.assign({},t.fmt2,{eliminatoria:Object.assign({},current,{formationQualificationCategoryRules:rules})});
    var population=name=>Number(t.maxParticipantsByCategory?.[name] || t.maxParticipantsPerCategory ||
      (cuts.categories.length===1?t.maxParticipants:0)) || ctx.ScoreplaceSuperEight?.categoryPopulation(t,name) || 0;
    try {
      var error=ctx.FORMAT2.qualificationError(fmt2,cuts.categories,population,t.sport);
      if (error) return {error:error};
      var projection=project(Object.assign({},t,{fmt2:fmt2}),ctx);
      var games=projection.jobs.filter(job=>job.category===category && job.kind==='elimination');
      return {fmt2:fmt2,perGroup:perGroup,games:games.reduce((n,job)=>n+job.games,0),
        firstStage:games[0]?.display?.stage,thirdPlace:games.some(job=>job.display?.stage==='3º lugar')};
    } catch (error) {
      return {error:error.message};
    }
  }
  function categoryCutReview(t,projection) {
    var cuts=openingCuts(t);
    if (!cuts || !projection?.jobs) return [];
    var groups=new Map(cuts.categories.map(category=>[category,new Set()]));
    projection.jobs.forEach(function (job) {
      if (job.phaseIndex===0 && job.kind==='groups') groups.get(job.category)?.add(job.groupNumber);
    });
    var frequencies=new Map();
    groups.forEach(group=>{
      if (group.size) frequencies.set(group.size,(frequencies.get(group.size) || 0)+1);
    });
    var counts=Array.from(frequencies.entries()).sort((a,b)=>b[1]-a[1]);
    var commonCount=counts[0]?.[1]!==counts[1]?.[1] ? counts[0]?.[0] : undefined;
    return cuts.categories.map(function (category) {
      var count=groups.get(category).size;
      var perGroup=cuts.rules.find(rule=>rule.category===category)?.perGroup ?? cuts.defaultCut;
      var games=projection.jobs.filter(job=>job.category===category && job.kind==='elimination');
      return {category:category,groups:count,perGroup:perGroup,incomplete:cuts.incomplete,
        games:games.reduce((n,job)=>n+job.games,0),firstStage:games[0]?.display?.stage};
    }).filter(row=>row.groups>0 && row.games>0 &&
      (row.incomplete || row.perGroup!==cuts.defaultCut || row.groups!==commonCount || row.firstStage==='Final'));
  }

  function categoryCutReviewStamp(t,plan,context,onAmbiguousIdentity) {
    var ctx=context || root, cuts=openingCuts(t);
    var roster=ctx.ScoreplaceSuperEight?.rotationRoster(t) || [];
    if (!cuts || plan?.schema!==2 || !plan.inputSignature || !roster.length) return null;
    var nameKey=name=>String(name || '').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
    var entrants=roster.map(function (person) {
      var id=person.uid || person.userId || person.manualParticipantId || person.manualId || person.id;
      var name=nameKey(person.displayName || person.name);
      var key=id ? 'id:'+id : name ? 'legacy:'+name : '';
      return key ? [key,String(person.categories?.[0] || person.category || '')] : null;
    });
    if (entrants.some(entrant=>!entrant)) return null;
    if (new Set(entrants.map(entrant=>JSON.stringify(entrant))).size!==entrants.length) {
      onAmbiguousIdentity?.();
      return null;
    }
    var populations=new Map();
    entrants.forEach(entrant=>populations.set(entrant[1],(populations.get(entrant[1]) || 0)+1));
    if (!plan.capacities || plan.capacities.length!==cuts.categories.length ||
        cuts.categories.some((category,index)=>populations.get(category)!==plan.capacities[index])) return null;
    var officialGroups=ctx._officialOpeningGroups?.(t);
    var groupSlots=[];
    if (officialGroups) {
      var ids=new Map();
      roster.forEach(function (person,index) {
        var key=JSON.stringify([entrants[index][1],nameKey(person.displayName || person.name)]);
        ids.set(key,ids.has(key) ? null : entrants[index][0]);
      });
      groupSlots=cuts.categories.map(category=>(officialGroups[category] || []).map(group=>
        group.map(name=>ids.get(JSON.stringify([category,nameKey(name)])))));
      var assignedIds=groupSlots.flat(2);
      if (assignedIds.includes(null)) {
        onAmbiguousIdentity?.();
        return null;
      }
      if (assignedIds.includes(undefined)) return null;
    }
    return JSON.stringify([
      cuts.categories.map(category=>[category,cuts.rules.find(rule=>rule.category===category)?.perGroup ?? cuts.defaultCut]),
      plan.inputSignature,
      (plan.blocks || []).map(block=>[positionKey(block),block.day,block.startTime,block.courts]),
      (plan.groupAssignments || []).map(row=>
        [row.category,row.phaseIndex,row.groupNumber,row.label,row.entry,row.day,row.startTime,row.courts]),
      groupSlots,entrants.map(entrant=>JSON.stringify(entrant)).sort()
    ]);
  }

  var operationEstimates=new WeakMap();
  function estimateOperation(t,context) {
    if(!t?.fmt2 || t.fmt2.teamCompetition?.enabled) return null;
    var ctx=context || root, saved=t.scheduleWindow?.interleavedPlan;
    var drawn=!!(t.sorteioDrawId || t.drawTimestamp || ctx._tournamentHasDraw?.(t));
    var key=JSON.stringify([t.fmt2,t.phases,t.combinedCategories,t.maxParticipantsByCategory,t.maxParticipantsPerCategory,t.maxParticipants,
      t.courtCount,t.gameDuration,t.callTime,t.warmupTime,t.setupScope,t.superEightSetupScope,t.scoring,t.scheduleWindow,drawn]);
    var cached=operationEstimates.get(t);if(cached?.key===key) return cached.value;
    var value;
    try {
      var projection=project(t,ctx), first=projection.phases[0];
      // A previsão pública deve seguir todas as fases materializadas, inclusive
      // torneios cuja primeira partida já pertence à eliminatória.
      if(first?.kind!=='elimination' &&
         (first?.kind!=='classification' ||
          (first.classification?.structure!=='groups' && !first.reiRainha && !first.superEight))) return null;
      var days=t.scheduleWindow?.days?.length ? t.scheduleWindow.days : [{day:'2000-01-01',startTime:'00:00',endTime:'23:59'}];
      var effective=Object.assign({},t,{phases:projection.phases});
      var tiles,plan;
      if(saved?.schema===2 && (drawn || saved.timingVersion===2 || saved.timingVersion===3)) {
        try {assertPlan(effective,saved,days,ctx);plan=saved;tiles=expand(saved,effective);}catch(error){if(drawn) throw error;}
      }
      if(!tiles) {var proposed=suggestProjected(effective,days,ctx,projection);if(proposed.error) throw new Error(proposed.error);plan=proposed.plan;tiles=proposed.tiles;}
      var spans=new Map(), lastEnd=-Infinity;
      tiles.forEach(function(tile){
        var at=absoluteDay(tile.day)+minutes(tile.startTime),end=at+tile.duration;
        lastEnd=Math.max(lastEnd,end);
        // A reservation spanning midnight contributes each visible segment to its civil day.
        for(var day=Math.floor(at/1440)*1440;day<end;day+=1440) {
          var lo=Math.max(day,at),hi=Math.min(day+1440,end),span=spans.get(day);
          spans.set(day,{lo:span?Math.min(span.lo,lo):lo,hi:span?Math.max(span.hi,hi):hi});
        }
      });
      var rotation=first.classification?.partnerRotation==='groups' || !!first.reiRainha || !!first.superEight;
      var openingReiRainha=t.fmt2?.classifAtiva===false && t.fmt2?.eliminatoria?.openReiRainha===true;
      var teamSize=rotation?1:Math.max(1,Number(t.teamSize)|| (t.fmt2.disputa==='dupla'?2:1));
      var phaseMatches=projection.phases.map(function(phase,index){
        return {label:phase.reiRainha || index===0 && openingReiRainha?'Rei/Rainha':phase.kind==='elimination'?'Eliminatória':'Classificatória',
          matches:projection.jobs.filter(job=>job.phaseIndex===index).reduce((n,job)=>n+job.games,0)};
      }).filter(row=>row.matches>0);
      value={realCount:projection.people,unitCount:Math.floor(projection.people/teamSize),pairCount:teamSize===2?Math.floor(projection.people/2):0,rotation:rotation,
        matches:projection.jobs.reduce((n,job)=>n+job.games,0),minutes:Array.from(spans.values()).reduce((n,span)=>n+span.hi-span.lo,0),
        phaseMatches:phaseMatches,
        categories:projection.capacities.length,
        format:first.kind==='elimination' ? 'Eliminatórias Simples' :
          first.reiRainha || openingReiRainha ? 'Rei/Rainha + Eliminatórias' : 'Fase de Grupos',
        timingVersion:plan.timingVersion || 1,
        endAtLocal:Number.isFinite(lastEnd)?new Date(lastEnd*60000).toISOString().slice(0,16):null};
    }catch(error){value={error:error.message};}
    operationEstimates.set(t,{key:key,value:value});return value;
  }
  var api = {categoryCutReview:categoryCutReview,categoryCutOption:categoryCutOption,categoryCutReviewStamp:categoryCutReviewStamp,rebuildFuture:rebuildFuture,estimateOperation:estimateOperation,displayDays:displayDays, suggestedAssignments:suggestedAssignments,applyAssignments:applyAssignments,bindAssignments:bindAssignments,precedes:precedes,v2Duration:v2Duration,canInterleave:canInterleave,assertPlan:assertPlan,project:project,technicalPositions:technicalPositions,positionKey:positionKey,suggestProjected:suggestProjected,assessCapacity:assessCapacity,timingViolations:timingViolations,orderViolations:orderViolations, minutes:minutes, clock:clock, duration:duration, expand:expand, validate:validate,
    move:move, toPlan:toPlan, preset:preset, stageKey:stageKey, groupLabel:groupLabel, numbered:numbered,
    gameStarts:gameStarts, eliminationLabels:eliminationLabels,describeProjectedTiles:describeProjectedTiles,matchupSides:matchupSides,matchupLabel:matchupLabel, suggest:suggest,
    expectedSignatures:expectedSignatures, signatures:signatures,
    outsideWindow:outsideWindow, overlapIds:overlapIds, daysOf:daysOf, dayOf:dayOf };
  root.ScoreplacePhaseGridPlan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
