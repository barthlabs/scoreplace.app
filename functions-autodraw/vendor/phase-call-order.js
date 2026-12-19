// Ordem operacional das fases por categoria. Compartilhada entre navegador e CF.
(function (root) {
  'use strict';
  function key(stage) { return String(stage.kind) + '\u0000' + String(stage.category); }
  function valid(list) {
    if (!Array.isArray(list)) return false;
    var waves = new Map(), wave = -1;
    list.forEach(function (s, i) {
      if (!s.parallel || i === 0) wave++;
      waves.set(key(s), wave);
    });
    return list.every(function (s) {
      if (s.kind !== 'elimination') return true;
      var groupWave = waves.get(key({ kind:'groups', category:s.category }));
      return groupWave === undefined || groupWave < waves.get(key(s));
    });
  }
  function stages(t) {
    var windowConfig = t && t.scheduleWindow || {};
    var blocks = windowConfig.interleavedPlan && windowConfig.interleavedPlan.blocks;
    var available = [];
    if (Array.isArray(blocks)) blocks.forEach(function (b) {
      if (!b || (b.kind !== 'groups' && b.kind !== 'elimination') || !b.category) return;
      var found = available.find(function (s) { return key(s) === key(b); });
      var when = String(b.day || windowConfig.interleavedPlan.day || '') + 'T' + String(b.startTime || '');
      if (!found) available.push({ kind:b.kind, category:String(b.category), firstTime:when });
      else if (when < found.firstTime) found.firstTime = when;
    });
    if (!available.length) return [];
    var saved = windowConfig.phaseCallOrder;
    if (Array.isArray(saved) && saved.length === available.length &&
        new Set(saved.map(key)).size === available.length &&
        saved.every(function (s) { return available.some(function (a) { return key(a) === key(s); }); }) && valid(saved)) {
      return saved.map(function (s, i) { return { kind:s.kind, category:s.category, parallel:i > 0 && s.parallel === true }; });
    }
    // A grade existente tem Diamante e Ouro simultâneos às 13h. Prata só
    // começa depois da etapa de eliminação das duas categorias.
    available.sort(function (a, b) { return a.firstTime < b.firstTime ? -1 : a.firstTime > b.firstTime ? 1 : 0; });
    return available.map(function (s, i) { return { kind:s.kind, category:s.category,
      parallel:i > 0 && s.firstTime === available[i - 1].firstTime }; });
  }
  function expected(t, stage) {
    // Na grade concentrada Rei/Rainha, cada quadra de grupo contém os três
    // confrontos do quarteto; cada quadra eliminatória contém um confronto.
    var blocks = t && t.scheduleWindow && t.scheduleWindow.interleavedPlan && t.scheduleWindow.interleavedPlan.blocks || [];
    return blocks.filter(function (b) { return key(b) === key(stage); }).reduce(function (sum, b) {
      return sum + (Array.isArray(b.courts) ? b.courts.length : 0) * (stage.kind === 'groups' ? 3 : 1);
    }, 0);
  }
  function belongs(match, stage) {
    return !!match && String(match.category || '') === stage.category &&
      (Number(match.phaseIndex || 0) === 0 ? 'groups' : 'elimination') === stage.kind &&
      !match.isTieBreak;
  }
  function categoryTitle(value) {
    var title = String(value || '').trim().replace(/\s+/g, ' ');
    var gender = title.match(/^(Fem(?:inino)?|Masc(?:ulino)?)\s+/i);
    if (!gender) return title;
    var rest = title.slice(gender[0].length);
    var grades = Array.from(rest.matchAll(/(?:^|[^A-Z])([A-D](?:[+-])?|Inic(?:iante(?:s)?|\.)?)(?=$|[^A-Z])/gi), function (match) { return match[1]; });
    if (grades.length !== 2) return title;
    var order = { 'A+':0, 'A':1, 'A-':2, 'B+':3, 'B':4, 'B-':5,
      'C+':6, 'C':7, 'C-':8, 'D+':9, 'D':10, 'D-':11,
      'INIC':12, 'INIC.':12, 'INICIANTE':12, 'INICIANTES':12 };
    var token = function (grade) { return /^inic/i.test(grade) ? 'INIC.' : String(grade).toUpperCase(); };
    var first = token(grades[0]), second = token(grades[1]);
    if (order[first] == null || order[second] == null) return title;
    // A primeira faixa é sempre a mais baixa (menos habilidosa); a categoria vai
    // depois do gênero e as duas faixas ficam explícitas separadas por barra.
    var ordered = order[first] >= order[second] ? [first, second] : [second, first];
    return ordered[0] + ' ' + (gender[1].toLowerCase().indexOf('fem') === 0 ? 'Fem' : 'Masc') + ' ' + ordered[1];
  }
  function matchDay(match) {
    var candidates = match ? [match.requiredDay, match.scheduledAt, match.day] : [];
    for (var i = 0; i < candidates.length; i++) {
      var value = candidates[i];
      if (!value) continue;
      if (typeof value === 'string') {
        var iso = value.match(/^(\d{4}-\d{2}-\d{2})/);
        if (iso) return iso[1];
        var local = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (local) return local[3] + '-' + String(local[2]).padStart(2, '0') + '-' + String(local[1]).padStart(2, '0');
      }
      var date = value instanceof Date ? value :
        value && typeof value.toDate === 'function' ? value.toDate() : null;
      var time = date instanceof Date ? date.getTime() : Number(value && value.seconds != null ? value.seconds * 1000 : value);
      if (Number.isFinite(time) && time > 0) return new Date(time).toISOString().slice(0, 10);
    }
    return '';
  }
  function compareSuggested(t, matches, a, b, resolveSlot, finished) {
    if (!a || !b) return !a && !b ? 0 : !a ? 1 : -1;
    var configuredStages = t && t.scheduleWindow && t.scheduleWindow.phaseCallOrder;
    var explicitStageOrder = Array.isArray(configuredStages) && configuredStages.length > 0 && valid(configuredStages);
    var orderedStages = stages(t);
    if (explicitStageOrder) {
      var stageA = orderedStages.findIndex(function (stage) { return belongs(a, stage); });
      var stageB = orderedStages.findIndex(function (stage) { return belongs(b, stage); });
      if (stageA >= 0 && stageB >= 0 && stageA !== stageB) return stageA < stageB ? -1 : 1;
    }
    if (Number(a.phaseIndex || 0) === 0 && Number(b.phaseIndex || 0) === 0) {
      var priorityRows = t && t.scheduleWindow && t.scheduleWindow.categoryPriority || [];
      var dayA = matchDay(a), dayB = matchDay(b);
      var priorityA = (Array.isArray(priorityRows) ? priorityRows : []).find(function (row) {
        return row && (!dayA || String(row.day || '') === dayA);
      });
      var priorityB = (Array.isArray(priorityRows) ? priorityRows : []).find(function (row) {
        return row && (!dayB || String(row.day || '') === dayB);
      });
      var categoriesA = priorityA && Array.isArray(priorityA.categories) ? priorityA.categories : [];
      var categoriesB = priorityB && Array.isArray(priorityB.categories) ? priorityB.categories : [];
      var categoryA = categoriesA.indexOf(String(a.category || ''));
      var categoryB = categoriesB.indexOf(String(b.category || ''));
      // A prioridade só compara categorias dentro do mesmo dia. Aplicá-la
      // entre linhas de datas distintas fazia, por exemplo, a primeira
      // categoria de amanhã ultrapassar a última categoria de hoje.
      if (dayA && dayA === dayB && categoryA >= 0 && categoryB >= 0 && categoryA !== categoryB)
        return categoryA < categoryB ? -1 : 1;
    }
    if (!explicitStageOrder && (Number(a.phaseIndex || 0) !== 0 || Number(b.phaseIndex || 0) !== 0)) {
      var inferredA = orderedStages.findIndex(function (stage) { return belongs(a, stage); });
      var inferredB = orderedStages.findIndex(function (stage) { return belongs(b, stage); });
      if (inferredA >= 0 && inferredB >= 0 && inferredA !== inferredB) return inferredA < inferredB ? -1 : 1;
    }
    function effectiveSlot(match) {
      var slot = typeof resolveSlot === 'function' ? resolveSlot(t, match) || {} : {};
      if (slot.scheduledAt || match.scheduledAt) return slot;
      var group = Number(match.groupNumber || match.groupIdx != null && Number(match.groupIdx) + 1 ||
        match.monarchGroup != null && Number(match.monarchGroup) + 1 || 0);
      var plan = t && t.scheduleWindow && t.scheduleWindow.interleavedPlan || {};
      var assignment = (plan.groupAssignments || []).find(function (row) {
        return row && Number(row.phaseIndex || 0) === Number(match.phaseIndex || 0) &&
          String(row.category || '') === String(match.category || '') && Number(row.groupNumber) === group &&
          row.day && row.startTime;
      });
      if (assignment) return { scheduledAt:assignment.day + 'T' + assignment.startTime + ':00',
        court:(assignment.courts || [])[0] || null };
      var blocks = plan.blocks || [];
      var block = blocks.find(function (row) {
        return row && Number(row.phaseIndex || 0) === Number(match.phaseIndex || 0) &&
          String(row.category || '') === String(match.category || '') && row.startTime &&
          (row.groupStart == null || group >= Number(row.groupStart)) &&
          (row.groupEnd == null || group <= Number(row.groupEnd));
      });
      return block ? { scheduledAt:(block.day || plan.day || '') + 'T' + block.startTime + ':00',
        court:(block.courts || [])[0] || null } : slot;
    }
    function courtNumber(value) {
      var direct = Number(value);
      if (Number.isFinite(direct)) return direct;
      var match = String(value || '').match(/\d+/);
      return match ? Number(match[0]) : Infinity;
    }
    function unresolved(order, day) {
      return (matches || []).some(function (match) {
        return match && !match.isBye && !match.isSitOut && !match.isTieBreak &&
          Number(match.phaseIndex || 0) === 0 && String(match.category || '') === String(order.before || '') &&
          (!day || matchDay(match) === day) && !(typeof finished === 'function' && finished(match));
      });
    }
    function keyFor(match) {
      var slot = effectiveSlot(match);
      var day = matchDay(match) || matchDay({ scheduledAt:slot.scheduledAt });
      var dependency = 0;
      var orders = t && t.scheduleWindow && t.scheduleWindow.categoryTimingOrders || [];
      (Array.isArray(orders) ? orders : []).forEach(function (order) {
        if (!order || order.boundary !== 'after_end' || (order.day && day && String(order.day) !== day) ||
            !unresolved(order, day)) return;
        if (String(match.category || '') === String(order.after || '')) dependency = Math.max(dependency, 1);
      });
      var callOrder = Number(slot.callOrder), hasCallOrder = Number.isFinite(callOrder);
      var external = !!(t && t.externalOfficialDraw === true);
      var planned = Number(slot.scheduledGameNumber || match.scheduledGameNumber || match._gameNum || 0);
      var hasPlanned = !external && planned > 0;
      var at = Date.parse(slot.scheduledAt || match.scheduledAt || '');
      var fallback = Number(slot.scheduledGameNumber || match.officialCallOrder ||
        match.scheduledGameNumber || match._gameNum || match.matchNumber);
      // Ordem de etapa e prioridade das categorias são decisões operacionais.
      // O número técnico do jogo só desempata dentro dessa ordem; ele não pode
      // colocar uma categoria posterior à frente da anterior.
      return [day || '\uffff',dependency,hasCallOrder?0:1,hasCallOrder?callOrder:0,
        hasPlanned?0:1,hasPlanned?planned:0,Number.isFinite(at)?at:Infinity,
        courtNumber(slot.court || match.scheduledCourt || match.court),
        Number.isFinite(fallback)?fallback:Infinity,String(match.category || ''),String(match.id || '')];
    }
    var left = keyFor(a), right = keyFor(b);
    for (var i = 0; i < left.length; i++) {
      if (left[i] === right[i]) continue;
      return left[i] < right[i] ? -1 : 1;
    }
    return 0;
  }
  function knownSide(side) {
    var value = String(side || '').trim();
    return !!value && !/^(?:TBD|BYE|a definir|aguardando\b|classificad[oa]\b|(?:vencedor|vencedora|perdedor|perdedora) d[oea] (?:jogo|grupo)\b|(?:winner|loser) of (?:match|group)\b)/i.test(value);
  }
  function stageScheduledGamesDone(t, matches, stage, finished) {
    var ids = new Set();
    var games = matches.filter(function (m) {
      if (!belongs(m, stage) || m.isBye || m.isSitOut) return false;
      var id = String(m.id || '');
      if (id && ids.has(id)) return false;
      if (id) ids.add(id);
      return true;
    });
    return games.length >= expected(t, stage) && games.every(finished);
  }
  function stageGamesDone(t, matches, stage, finished) {
    if (!stageScheduledGamesDone(t, matches, stage, finished)) return false;
    if (stage.kind === 'groups') {
      var decisions = t.phaseTieDecisions && t.phaseTieDecisions['0'] || {};
      if (Object.keys(decisions).some(function (id) {
        var decision = decisions[id];
        return decision && String(decision.category || '') === stage.category &&
          (decision.status === 'pending' || decision.status === 'review');
      })) return false;
    }
    return true;
  }
  function stageDone(t, matches, stage, finished) {
    if (!stageGamesDone(t, matches, stage, finished)) return false;
    if (stage.kind === 'groups') {
      var hasElimination = stages(t).some(function (s) { return s.category === stage.category && s.kind === 'elimination'; });
      if (hasElimination && !(t.phaseCategoryMaterialized && t.phaseCategoryMaterialized[stage.category])) return false;
    }
    return true;
  }
  function current(t, matches, finished) {
    var list = stages(t);
    if (!list.length) return null;
    var wave = -1;
    for (var i = 0; i < list.length; i++) {
      if (!list[i].parallel || i === 0) wave++;
      if (!stageDone(t, matches, list[i], finished)) return { wave:wave, stages:list, index:i };
    }
    return { wave:wave + 1, stages:list, index:list.length };
  }
  function covers(t, match) {
    return stages(t).some(function (s) {
      return belongs(match, s) || (match && match.isTieBreak && s.kind === 'groups' &&
        s.category === String(match.category || ''));
    });
  }
  function allowed(t, matches, match, finished) {
    var plan = t && t.scheduleWindow && t.scheduleWindow.interleavedPlan;
    if (plan?.schema===2) {
      if (!match || match.isTieBreak) return true;
      var model=root.ScoreplacePhaseGridPlan;
      if (!model && typeof require==='function') model=require('./phase-grid-plan.js');
      if (!model) return false;
      var jobs=model.technicalPositions(t,matches,root), byId=new Map(matches.map(m=>[String(m.id),m]));
      if (plan.groupAssignments?.length) jobs=model.bindAssignments(jobs,plan.groupAssignments);
      var target=jobs.find(job=>job.matchIds.includes(String(match.id)));
      return !target || jobs.every(job=>!model.precedes(job,target) ||
        job.matchIds.every(id=>finished(byId.get(id))));
    }
    if (plan && plan.editorVersion === 2 && Array.isArray(plan.blocks)) {
      var intervals = {};
      plan.blocks.forEach(function (block) {
        if (!block || !block.category) return;
        var bits = String(block.startTime || '').split(':');
        var at = Date.parse(String(block.day || plan.day || '') + 'T00:00:00Z') / 60000 +
          Number(bits[0]) * 60 + Number(bits[1]);
        if (!Number.isFinite(at)) return;
        var duration = block.kind === 'groups' ? 3 * (Number(t.gameDuration) || 30) +
          (Number(t.callTime) || 0) + (Number(t.warmupTime) || 0) : Number(plan.eliminationMinutes);
        var id = key(block), interval = intervals[id] || (intervals[id] = {
          stage:{ kind:block.kind, category:String(block.category) }, first:at, last:at + duration
        });
        interval.first = Math.min(interval.first, at);
        interval.last = Math.max(interval.last, at + duration);
      });
      var targetStage = match && { kind:Number(match.phaseIndex || 0) === 0 ? 'groups' : 'elimination',
        category:String(match.category || '') };
      var target = targetStage && intervals[key(targetStage)];
      // Se a organização já chamou uma classificatória desta categoria, a
      // etapa começou de fato. Não bloquear os grupos seguintes por uma
      // eliminatória anterior ainda com placares pendentes em outras quadras.
      if (target && targetStage.kind === 'groups' && matches.some(function (m) {
        return belongs(m, targetStage) && !!m.courtCalledAt;
      })) return true;
      var sequence = stages(t);
      var targetIndex = targetStage ? sequence.findIndex(function (stage) { return key(stage) === key(targetStage); }) : -1;
      // Depois da primeira chamada oficial de uma eliminatória, a organização
      // já iniciou essa etapa. As demais partidas com duplas definidas podem
      // ocupar quadras livres sem depender de placares de outra categoria.
      if (target && targetStage.kind === 'elimination' && match.officialGroupBracket &&
          knownSide(match.p1) && knownSide(match.p2) && matches.some(function (m) {
            return belongs(m, targetStage) && m.officialGroupBracket && !!m.courtCalledAt;
          })) return true;
      if (target && targetStage.kind === 'elimination') {
        var ownGroups = intervals[key({ kind:'groups', category:targetStage.category })];
        if (ownGroups && (!knownSide(match.p1) || !knownSide(match.p2) ||
            (!match.officialGroupBracket && !stageScheduledGamesDone(t, matches, ownGroups.stage, finished)))) return false;
      }
      if (target) return Object.keys(intervals).every(function (id) {
        var predecessor = intervals[id];
        if (targetStage.kind === 'elimination' && predecessor.stage.kind === 'groups') {
          var predecessorIndex = sequence.findIndex(function (stage) { return key(stage) === id; });
          if (predecessorIndex < targetIndex) {
            // A chave já formada de uma categoria pode ocupar uma quadra enquanto
            // outra categoria termina seus grupos na grade intercalada.
            return predecessor.stage.category !== targetStage.category ||
              ((match.officialGroupBracket || stageScheduledGamesDone(t, matches, predecessor.stage, finished)) &&
                knownSide(match.p1) && knownSide(match.p2));
          }
          return true;
        }
        // Uma classificatória posterior não toma a vez das eliminatórias já
        // previstas antes dela, mesmo quando os horários da grade se sobrepõem.
        // Diamante/Ouro podem dividir quadras; Prata espera ambas terminarem.
        if (targetStage.kind === 'groups' && predecessor.stage.kind === 'elimination' &&
            sequence.findIndex(function (stage) { return key(stage) === id; }) < targetIndex)
          return stageDone(t, matches, predecessor.stage, finished);
        if (targetStage.kind === 'elimination' && predecessor.stage.kind === 'elimination') {
          var priorIndex = sequence.findIndex(function (stage) { return key(stage) === id; });
          if (priorIndex >= 0 && priorIndex < targetIndex && !sequence[targetIndex].parallel)
            return stageDone(t, matches, predecessor.stage, finished);
        }
        if (id === key(targetStage) || predecessor.first >= target.first ||
            predecessor.last > target.first) return true;
        // Só etapas que terminam antes desta começar são pré-requisitos.
        // Etapas com janelas sobrepostas dividem as quadras de propósito.
        return targetStage.kind === 'groups' && predecessor.stage.kind === 'groups'
          ? stageScheduledGamesDone(t, matches, predecessor.stage, finished)
          : stageDone(t, matches, predecessor.stage, finished);
      });
    }
    var state = current(t, matches, finished);
    if (!state) return true;
    var target = state.stages.findIndex(function (s) {
      return belongs(match, s) || (match && match.isTieBreak && s.kind === 'groups' &&
        s.category === String(match.category || ''));
    });
    if (target < 0) return true; // Outros formatos mantêm seu fluxo.
    var wave = -1;
    for (var i = 0; i <= target; i++) if (!state.stages[i].parallel || i === 0) wave++;
    return wave === state.wave;
  }
  var api = { stages:stages, current:current, allowed:allowed, covers:covers, expected:expected, key:key, valid:valid,
    categoryTitle:categoryTitle, compareSuggested:compareSuggested };
  root.ScoreplacePhaseCallOrder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
