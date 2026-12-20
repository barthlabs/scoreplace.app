/* Títulos são derivados da última fase decidida. O nome comercial do torneio
 * nunca escolhe uma regra. Este módulo roda no navegador e no servidor. */
(function (root) {
  'use strict';
  function namesOf(match, side) {
    var ids = side === 'p1' ? match.team1Uids : match.team2Uids;
    if (Array.isArray(ids) && ids.length) return ids.filter(Boolean).map(String);
    var id = side === 'p1' ? match.p1Uid : match.p2Uid;
    return id ? [String(id)] : [];
  }
  function awardFromMatch(match, scope, label) {
    if (!match || !match.winner) return null;
    var winner = String(match.winner);
    var wonIds = Array.isArray(match.winnerUids) ? match.winnerUids.filter(Boolean).map(String)
      : (match.winnerUid ? [String(match.winnerUid)] : []);
    var p1Ids = namesOf(match, 'p1'), p2Ids = namesOf(match, 'p2');
    var sameIds = function (ids) { return wonIds.length && ids.length === wonIds.length &&
      ids.every(function (id) { return wonIds.indexOf(id) !== -1; }); };
    var side = sameIds(p1Ids) ? 'p1' : sameIds(p2Ids) ? 'p2'
      : winner === 'p1' || (winner === String(match.p1) && winner !== String(match.p2)) ? 'p1'
      : winner === 'p2' || (winner === String(match.p2) && winner !== String(match.p1)) ? 'p2' : null;
    if (!side) return null;
    return { scope: scope, label: label || '', winnerName: String(match[side]),
      winnerUids: namesOf(match, side), sourceMatchId: String(match.id || '') };
  }
  function awardFromRow(row, scope, label) {
    if (!row) return null;
    var ids = [row.uid, row.p1Uid, row.p2Uid, row.p3Uid, row.p4Uid].filter(Boolean).map(String);
    return { scope: scope, label: label || '', winnerName: String(row.displayName || row.name || ''),
      winnerUids: ids, winnerId: row.id ? String(row.id) : '', sourceMatchId: '' };
  }
  function rankingAwards(t) {
    var configured = t && t.fmt2 && t.fmt2.titleRankingAwards;
    // Leitura histórica restrita: o documento antigo ainda não recebeu a
    // configuração equivalente. A política explícita prevalece em qualquer ID.
    return Array.isArray(configured) && configured.length
      ? configured.map(function (award) { return { rank: award.rank, titleName: award.titleName }; })
      : t && t.id === 'tour_1795032904592_b767e74d477070775d1086045c6bfe12'
        ? [{ rank: 1, titleName: 'Rei da Categoria' }, { rank: 2, titleName: 'Príncipe da Categoria' }]
      : [{ rank: 1, titleName: '' }];
  }
  function titleRowAfterTie(rows, poolId, phaseTies) {
    if (!Array.isArray(rows) || !rows.length) return { row: null };
    var keys = Object.keys(phaseTies || {}).filter(function (id) {
      return id.indexOf(poolId + ':0:') === 0;
    });
    if (!keys.length) return { row: rows[0] };
    if (keys.length !== 1) return { error: 'tie-order-invalid' };
    var decision = phaseTies[keys[0]];
    function keyOf(row) { return row.uid ? 'uid:' + String(row.uid) : 'name:' + String(row.name || ''); }
    if (decision && decision.status === 'complete' && decision.reason === 'referee-in-person-choice') {
      if (!Array.isArray(decision.contenders) || !decision.selectedKey ||
          decision.contenders.indexOf(decision.selectedKey) < 0) return { error:'tie-order-invalid' };
      var selected = rows.filter(function (row) { return keyOf(row) === decision.selectedKey; });
      return selected.length === 1 ? { row:selected[0] } : { error:'tie-order-invalid' };
    }
    if (!decision || decision.status !== 'complete' || !Array.isArray(decision.order) ||
        !Array.isArray(decision.contenders) || !decision.order.length ||
        decision.order.length !== decision.contenders.length ||
        new Set(decision.order).size !== decision.order.length ||
        decision.order.some(function (key) { return decision.contenders.indexOf(key) < 0; })) {
      return { error: 'tie-order-invalid' };
    }
    var rowKeys = rows.map(keyOf);
    if (decision.contenders.some(function (key) { return rowKeys.indexOf(key) < 0; })) {
      return { error: 'tie-order-invalid' };
    }
    var first = rows.filter(function (row) { return keyOf(row) === decision.order[0]; });
    return first.length === 1 ? { row: first[0] } : { error: 'tie-order-invalid' };
  }
  function orderedRowsAfterTies(rows, poolId, phaseTies) {
    if (!Array.isArray(rows) || !rows.length) return { rows: [] };
    var ordered = rows.slice(), rankById = {};
    var prefix = poolId + ':';
    var decisions = Object.keys(phaseTies || {}).filter(function (id) {
      return id.indexOf(prefix) === 0 && /^\d+:\d+$/.test(id.slice(prefix.length));
    }).sort(function (left, right) {
      return Number(left.slice(prefix.length).split(':')[0]) - Number(right.slice(prefix.length).split(':')[0]);
    });
    function keyOf(row) { return row.uid ? 'uid:' + String(row.uid) : 'name:' + String(row.name || ''); }
    for (var id of decisions) {
      var bounds = id.slice(prefix.length).split(':').map(Number);
      var from = bounds[0], to = bounds[1], decision = phaseTies[id];
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to >= ordered.length || from > to ||
          !decision || decision.status !== 'complete' || !Array.isArray(decision.contenders))
        return { error: 'tie-order-invalid' };
      var block = ordered.slice(from, to + 1);
      var byKey = new Map(block.map(function (row) { return [keyOf(row), row]; }));
      if (byKey.size !== block.length || decision.contenders.length !== block.length ||
          new Set(decision.contenders).size !== decision.contenders.length ||
          decision.contenders.some(function (key) { return !byKey.has(key); }))
        return { error: 'tie-order-invalid' };
      if (decision.reason === 'referee-in-person-choice') {
        var selectedKeys = Array.isArray(decision.selectedKeys) ? decision.selectedKeys : [decision.selectedKey];
        if (selectedKeys.length !== Number(decision.qualifierSlots) ||
            new Set(selectedKeys).size !== selectedKeys.length ||
            selectedKeys.some(function (key) { return !byKey.has(key); })) return { error:'tie-order-invalid' };
        var selectedSet = new Set(selectedKeys);
        var remaining = decision.contenders.filter(function (key) { return !selectedSet.has(key); });
        ordered.splice.apply(ordered, [from, block.length].concat(selectedKeys.concat(remaining).map(function (key) { return byKey.get(key); })));
        selectedKeys.forEach(function (key, index) { rankById[key] = from + index + 1; });
        remaining.forEach(function (key) { rankById[key] = from + selectedKeys.length + 1; });
      } else {
        if (!Array.isArray(decision.order) || decision.order.length !== block.length ||
            new Set(decision.order).size !== decision.order.length ||
            decision.order.some(function (key) { return !byKey.has(key); })) return { error:'tie-order-invalid' };
        ordered.splice.apply(ordered, [from, block.length].concat(decision.order.map(function (key) { return byKey.get(key); })));
      }
    }
    ordered.forEach(function (row, index) { var key = keyOf(row); if (rankById[key] == null) rankById[key] = index + 1; });
    ordered.sort(function (a, b) { return rankById[keyOf(a)] - rankById[keyOf(b)]; });
    return { rows: ordered, rankById:rankById };
  }
  function phaseMatches(t, index) {
    var out = [], seen = {};
    function add(m) {
      if (!m) return;
      var key = m.id != null ? String(m.id) : '';
      if (key && seen[key]) return;
      if (key) seen[key] = true;
      out.push(m);
    }
    (t.matches || []).forEach(function (m) { if ((m.phaseIndex || 0) === index) add(m); });
    if (index === 0) {
      (t.rounds || []).forEach(function (r) {
        (r && r.matches || []).forEach(add);
        (r && r.monarchGroups || []).forEach(function (g) { (g && g.matches || []).forEach(add); });
      });
      (t.groups || []).forEach(function (g) { (g && g.matches || []).forEach(add); });
    }
    var slot = t.phaseRounds && t.phaseRounds[index];
    (slot && slot.rounds || []).forEach(function (r) { (r && r.matches || []).forEach(add); });
    return out;
  }
  function resolve(t, deps) {
    deps = deps || {};
    var phases = Array.isArray(t && t.phases) ? t.phases : [];
    if (!phases.length) return { ok: false, reason: 'no-phases', titles: [] };
    var index = t.currentPhaseIndex || 0;
    if (index !== phases.length - 1) return { ok: false, reason: 'more-phases', titles: [] };
    var phase = phases[index], matches = phaseMatches(t, index);
    var complete = deps.engine && typeof deps.engine.phaseComplete === 'function' && deps.engine.phaseComplete(t);
    if (!complete && phase.kind === 'elimination' && index === 0) {
      complete = matches.length > 0 && matches.every(function (m) {
        return m.isBye || (m.winner && m.p1 && m.p1 !== 'TBD' && m.p2 && m.p2 !== 'TBD');
      });
    }
    if (!complete) {
      return { ok: false, reason: 'phase-incomplete', titles: [] };
    }
    // Uma simples/triangular extra não integra a lista comum de jogos da fase.
    // Sua decisão só vale depois da revisão e confirmação pela organização.
    var phaseTies = t.phaseTieDecisions && t.phaseTieDecisions[String(index)];
    if (phaseTies && Object.keys(phaseTies).some(function (key) {
      var decision = phaseTies[key];
      return decision && decision.status !== 'complete';
    })) return { ok: false, reason: 'tie-pending', titles: [] };
    var teamCore = deps.teamCore;
    var teamConfig = phase.kind === 'classification' && teamCore && teamCore.rankingConfigForTournament &&
      teamCore.rankingConfigForTournament(t);
    if (teamConfig && teamConfig.rankingDecisionError) {
      return { ok: false, reason: 'ranking-decision-invalid', titles: [] };
    }
    var titles = [];
    var categoryRanking = phases[0].classification && phases[0].classification.rotationCategoryRules;
    if (categoryRanking) {
      var rankings = deps.engine.rotationRankingPools(t);
      for (var pool of rankings) {
        if (pool.titleTie && t.fmt2 && t.fmt2.tieResolution && !deps.rotationTiesChecked &&
            !Object.keys(phaseTies || {}).some(function (id) { return id.indexOf(pool.id + ':0:') === 0; }))
          return { ok:false, reason:'tie-pending', titles:[] };
        var orderedRanking = orderedRowsAfterTies(pool.rows, pool.id, phaseTies);
        if (orderedRanking.error || !orderedRanking.rows.length)
          return { ok:false, reason:orderedRanking.error || 'standings-unavailable', titles:[] };
        var awards = rankingAwards(t);
        for (var spec of awards) {
          var awardRow = orderedRanking.rows[spec.rank - 1];
          if (orderedRanking.rankById) {
            var rowsAtRank = orderedRanking.rows.filter(function (row) {
              var rowKey = row.uid ? 'uid:' + String(row.uid) : 'name:' + String(row.name || '');
              return orderedRanking.rankById[rowKey] === Number(spec.rank);
            });
            awardRow = rowsAtRank.length === 1 ? rowsAtRank[0] : null;
          }
          var earned = awardFromRow(awardRow, pool.group.category ? 'category' : 'overall', pool.group.category);
          if (!earned) continue;
          if (spec.rank > 1 || Array.isArray(t.fmt2 && t.fmt2.titleRankingAwards)) earned.rank = spec.rank;
          if (spec.titleName) earned.titleName = spec.titleName;
          titles.push(earned);
        }
      }
      if (phase.kind === 'classification' && rankings.length) return { ok:true, titles:titles };
    }
    if (phase.kind === 'elimination') {
      var grandMatches = matches.filter(function (m) { return m.bracket === 'grandfinal' || m.bracket === 'grand'; });
      var gf = grandMatches.filter(function (m) { return m.winner; }).sort(function (a, b) {
        return Number(b.seriesGameNumber || (b.isExtra ? 2 : 1)) - Number(a.seriesGameNumber || (a.isExtra ? 2 : 1));
      })[0] || grandMatches[0];
      if (gf) {
        var global = awardFromMatch(gf, 'overall', '');
        if (global) titles.push(global);
      } else {
        var byLine = {};
        var categories = new Set(matches.filter(function (m) { return m && !m.isThirdPlace; })
          .map(function (m) { return String(m.category || ''); }));
        var multipleCategories = categories.size > 1 || titles.length > 0;
        matches.forEach(function (m) {
          if (!m || m.isThirdPlace || m.bracket === 'thirdplace' || m.bracket === 'finalstage') return;
          var key = String(m.category || '') + '\u0000' + String(m.bracket || 'main');
          (byLine[key] || (byLine[key] = [])).push(m);
        });
        Object.keys(byLine).forEach(function (key) {
          var finals = byLine[key].filter(function (m) { return !m.nextMatchId && m.winner &&
            (!m.isBye || byLine[key].length === 1); });
          var roots = new Set(finals.map(function (m) { return String(m.seriesRootId || m.id); }));
          if (roots.size !== 1) return;
          finals.sort(function (a, b) { return Number(b.seriesGameNumber || 1) - Number(a.seriesGameNumber || 1); });
          var classicDouble = phase.elimination && phase.elimination.bracketType === 'double';
          var bracket = String(finals[0].bracket || 'main');
          var lineLabel = classicDouble && bracket === 'upper' ? 'Chave superior'
            : classicDouble && bracket === 'lower' ? 'Chave inferior' : finals[0].tierLabel || '';
          var label = [finals[0].category || '', lineLabel].filter(Boolean).join(' · ');
          var scope = multipleCategories ? 'category' : Object.keys(byLine).length > 1 ? 'line' : 'overall';
          var title = awardFromMatch(finals[0], scope, label);
          if (title) titles.push(title);
        });
      }
    } else if (phase.kind === 'classification') {
      if (teamConfig && teamConfig.enabled) {
        if (typeof teamCore.hasUnresolvedTopTie !== 'function') {
          return { ok: false, reason: 'standings-unavailable', titles: [] };
        }
        var pairs = t.competitionPairs || [];
        var grouped = phase.classification && phase.classification.structure === 'groups' &&
          Number(phase.gruposCount || t.gruposCount || 1) > 1;
        if (grouped && (!deps.engine || typeof deps.engine.prevPhaseGroups !== 'function')) {
          return { ok: false, reason: 'standings-unavailable', titles: [] };
        }
        var pools = grouped ? deps.engine.prevPhaseGroups(t).map(function (g, index) {
          var games = (g.matches || []).concat((g.rounds || []).reduce(function (all, round) {
            return all.concat((round && round.matches) || []);
          }, []));
          return { label: String(g.name || 'Grupo ' + (index + 1)), matches: games };
        }) : [{ label: '', matches: matches }];
        if (grouped && pools.length !== Number(phase.gruposCount || t.gruposCount)) {
          return { ok: false, reason: 'standings-unavailable', titles: [] };
        }
        var incompleteGroup = false, unresolvedTeamTie = false;
        pools.forEach(function (pool) {
          var categories = teamConfig.aggregation === 'per_category'
            ? Array.from(new Set(pool.matches.map(function (m) { return m.category; }).filter(Boolean))).sort() : [null];
          categories.forEach(function (category) {
            var chosen = category ? pool.matches.filter(function (m) { return m.category === category; }) : pool.matches;
            var ids = {};
            if (grouped) chosen.forEach(function (m) {
              if (m.isBye || m.isSitOut) return;
              ['p1', 'p2'].forEach(function (side) {
                var teamId = m[side + 'CompetitionTeamId'] ||
                  (m[side === 'p1' ? 'team1Obj' : 'team2Obj'] || {}).competitionTeamId;
                if (teamId) ids[String(teamId)] = true;
                else if (teamConfig.classificationUnit !== 'pair') incompleteGroup = true;
              });
            });
            var eligibleTeams = grouped ? (t.competitionTeams || []).filter(function (team) {
              return ids[String(team.id || '')];
            }) : (t.competitionTeams || []);
            // Em grupos, os próprios jogos fornecem as duplas elegíveis e seus IDs.
            // A lista global incluiria inscritas que nunca disputaram este grupo.
            var poolConfig = teamConfig;
            if (grouped && Array.isArray(teamConfig.tieDrawOrder) && teamConfig.classificationUnit !== 'pair') {
              var eligibleIds = eligibleTeams.map(function (team) { return String(team.id || ''); });
              poolConfig = Object.assign({}, teamConfig, { tieDrawOrder: teamConfig.tieDrawOrder.filter(function (id) {
                return eligibleIds.indexOf(String(id)) >= 0;
              }) });
            }
            if (grouped && Array.isArray(teamConfig.tieDrawOrder) && teamConfig.classificationUnit === 'pair') {
              var groupPairIds = teamCore.pairStandings([], chosen,
                Object.assign({}, teamConfig, { tieDrawOrder: [] }), category || undefined)
                .map(function (row) { return String(row.id); });
              poolConfig = Object.assign({}, teamConfig, { tieDrawOrder: teamConfig.tieDrawOrder.filter(function (id) {
                return groupPairIds.indexOf(String(id)) >= 0;
              }) });
            }
            var rows = teamConfig.classificationUnit === 'pair'
              ? teamCore.pairStandings(grouped ? [] : pairs, chosen, poolConfig, category || undefined)
              : teamCore.standings(eligibleTeams, chosen, poolConfig);
            if (grouped && !rows.length) { incompleteGroup = true; return; }
            if (teamCore.hasUnresolvedTopTie(rows, poolConfig)) {
              unresolvedTeamTie = true; return;
            }
            var label = [pool.label, category].filter(Boolean).join(' · ');
            var title = awardFromRow(rows[0], grouped ? 'group' : category ? 'category' : 'overall', label);
            if (title) titles.push(title);
          });
        });
        if (incompleteGroup) return { ok: false, reason: 'standings-unavailable', titles: [] };
        if (unresolvedTeamTie) return { ok: false, reason: 'team-tie-unresolved', titles: [] };
      } else if (phase.classification && phase.classification.structure === 'groups' &&
          Number(phase.gruposCount || t.gruposCount || 1) > 1) {
        if (!deps.engine || typeof deps.engine.prevPhaseGroups !== 'function' ||
            typeof deps.engine.groupTeamStandings !== 'function') {
          return { ok: false, reason: 'standings-unavailable', titles: [] };
        }
        var groups = deps.engine.prevPhaseGroups(t);
        var invalidGroupTie = false;
        groups.forEach(function (g, i) {
          var rows = deps.engine.groupTeamStandings(g, { tiebreakers: t.tiebreakers });
          var chosen = titleRowAfterTie(rows, 'group-' + i, phaseTies);
          if (chosen.error) { invalidGroupTie = true; return; }
          var title = awardFromRow(chosen.row, 'group', String(g.name || 'Grupo ' + (i + 1)));
          if (title) titles.push(title);
        });
        if (invalidGroupTie) return { ok: false, reason: 'tie-order-invalid', titles: [] };
      } else if (typeof deps.standings === 'function') {
        var ranking = deps.standings(t);
        var chosenOverall = titleRowAfterTie(ranking, 'overall', phaseTies);
        if (chosenOverall.error) return { ok: false, reason: chosenOverall.error, titles: [] };
        var leader = awardFromRow(chosenOverall.row, 'overall', '');
        if (leader) titles.push(leader);
      }
    }
    var finalPairPolicy = t.fmt2 && t.fmt2.finalPairIndividualAwards;
    var legacyFinalPairPolicy = !Array.isArray(finalPairPolicy) &&
      t.id === 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
    if ((Array.isArray(finalPairPolicy) || legacyFinalPairPolicy) &&
        deps.engine && typeof deps.engine.prevPhaseGroups === 'function' &&
        typeof deps.engine.standingsDaFaseAnterior === 'function') {
      var sourceGroups = deps.engine.prevPhaseGroups(t);
      var femaleAwards = [];
      for (var award of titles) {
        var selectedPolicy = Array.isArray(finalPairPolicy)
          ? finalPairPolicy.find(function (rule) { return rule.category === award.label; })
          : legacyFinalPairPolicy && /^Feminina\b/i.test(String(award.label || ''))
            ? { firstTitle: 'Rainha da Categoria', secondTitle: 'Princesa da Categoria' } : null;
        if (!selectedPolicy || !award.sourceMatchId) {
          femaleAwards.push(award); continue;
        }
        var keepPair = function (reason) {
          femaleAwards.push(Object.assign({}, award, { individualConversionSkipped: reason }));
        };
        if (award.winnerUids.length !== 2) {
          if (legacyFinalPairPolicy) { femaleAwards.push(award); continue; }
          keepPair('winner-identity-unavailable'); continue;
        }
        var foundGroup = -1;
        for (var groupIndex = 0; groupIndex < sourceGroups.length; groupIndex++) {
          var sourceGroup = sourceGroups[groupIndex];
          if (String(sourceGroup.category || '') !== String(award.label)) continue;
          var groupUids = new Set((sourceGroup.matches || []).flatMap(function (match) {
            return (match.team1Uids || []).concat(match.team2Uids || []);
          }));
          if (award.winnerUids.every(function (uid) { return groupUids.has(uid); })) { foundGroup = groupIndex; break; }
        }
        if (foundGroup < 0) {
          if (legacyFinalPairPolicy) return { ok:false, reason:'standings-unavailable', titles:[] };
          keepPair('source-group-unavailable'); continue;
        }
        var femaleRows = deps.engine.standingsDaFaseAnterior(sourceGroups[foundGroup], t, {}, true);
        var femaleOrder = orderedRowsAfterTies(femaleRows, 'group-' + foundGroup,
          (t.phaseTieDecisions || {})['0'] || {});
        if (femaleOrder.error || femaleOrder.rows.length < 2 ||
            !award.winnerUids.includes(femaleOrder.rows[0].uid) ||
            !award.winnerUids.includes(femaleOrder.rows[1].uid)) {
          if (legacyFinalPairPolicy) return { ok:false, reason:femaleOrder.error || 'standings-unavailable', titles:[] };
          keepPair(femaleOrder.error ? 'tie-order-invalid' : 'winning-pair-not-top-two'); continue;
        }
        [selectedPolicy.firstTitle, selectedPolicy.secondTitle].forEach(function (name, rank) {
          var individual = awardFromRow(femaleOrder.rows[rank], 'category', award.label);
          individual.titleName = name;
          individual.rank = rank + 1;
          individual.sourceMatchId = award.sourceMatchId;
          femaleAwards.push(individual);
        });
      }
      titles = femaleAwards;
    }
    return titles.length ? { ok: true, titles: titles } : { ok: false, reason: 'no-title', titles: [] };
  }
  var api = { resolve: resolve, phaseMatches: phaseMatches, orderedRowsAfterTies: orderedRowsAfterTies,
    rankingAwards: rankingAwards };
  root.ScoreplaceTournamentTitles = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
